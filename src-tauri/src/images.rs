use image::codecs::{bmp::BmpEncoder, jpeg::JpegEncoder, png::PngEncoder, webp::WebPEncoder};
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageReader, Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct Info {
    bytes: u64,
    taken: Option<String>,
}

#[derive(Deserialize)]
pub struct Rect {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}

#[derive(Deserialize)]
pub struct Size {
    w: u32,
    h: u32,
}

/// Steps in the order they apply: turn, mirror, crop, resize, colour.
#[derive(Deserialize)]
pub struct Edit {
    turns: u8,
    flipped: bool,
    crop: Rect,
    size: Size,
    matrix: Option<[f32; 12]>,
}

/// Date, camera and exposure of the original. Its location and its thumbnail, which would
/// still show what was cropped away, are left out on purpose.
fn camera_data(raw: Vec<u8>) -> Option<Vec<u8>> {
    use exif::Tag;
    const KEEP: [Tag; 14] = [
        Tag::Make, Tag::Model, Tag::LensModel, Tag::Artist, Tag::Copyright, Tag::DateTimeOriginal,
        Tag::DateTimeDigitized, Tag::OffsetTimeOriginal, Tag::SubSecTimeOriginal, Tag::ExposureTime,
        Tag::FNumber, Tag::PhotographicSensitivity, Tag::FocalLength, Tag::FocalLengthIn35mmFilm,
    ];
    let data = exif::Reader::new().read_raw(raw).ok()?;
    let mut writer = exif::experimental::Writer::new();
    let kept = data.fields().filter(|f| f.ifd_num == exif::In::PRIMARY && KEEP.contains(&f.tag));
    let mut any = false;
    for field in kept {
        writer.push_field(field);
        any = true;
    }
    let mut out = std::io::Cursor::new(Vec::new());
    writer.write(&mut out, data.little_endian()).ok()?;
    any.then(|| out.into_inner())
}

fn taken(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    let data = exif::Reader::new()
        .read_from_container(&mut BufReader::new(file))
        .ok()?;
    let field = data.get_field(exif::Tag::DateTimeOriginal, exif::In::PRIMARY)?;
    let exif::Value::Ascii(ref text) = field.value else {
        return None;
    };
    let date = exif::DateTime::from_ascii(text.first()?).ok()?;
    let month = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ]
    .get((date.month as usize).checked_sub(1)?)?;
    Some(format!("{} {} {}", date.day, month, date.year))
}

#[tauri::command(async)]
pub fn image_info(path: PathBuf) -> Result<Info, String> {
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    Ok(Info {
        bytes: meta.len(),
        taken: taken(&path),
    })
}

fn apply_matrix(image: DynamicImage, m: &[f32; 12]) -> DynamicImage {
    let mut pixels = image.into_rgba8();
    for p in pixels.pixels_mut() {
        let [r, g, b, _] = p.0.map(f32::from);
        for c in 0..3 {
            let row = &m[c * 4..c * 4 + 4];
            let v = r * row[0] + g * row[1] + b * row[2] + row[3] * 255.0;
            p.0[c] = v.round().clamp(0.0, 255.0) as u8;
        }
    }
    pixels.into()
}

/// JPEG and BMP cannot be see-through, so put the picture on white.
fn on_white(image: DynamicImage) -> RgbImage {
    if !image.color().has_alpha() {
        return image.into_rgb8();
    }
    let source = image.into_rgba8();
    RgbImage::from_fn(source.width(), source.height(), |x, y| {
        let p = source.get_pixel(x, y).0;
        let a = p[3] as u32;
        Rgb([0, 1, 2].map(|i| ((p[i] as u32 * a + 255 * (255 - a)) / 255) as u8))
    })
}

/// What a saved copy keeps besides the picture.
struct Extras {
    profile: Option<Vec<u8>>,
    exif: Option<Vec<u8>>,
}

fn edit_image(path: &Path, edit: &Edit) -> Result<(DynamicImage, Extras), String> {
    let mut decoder = ImageReader::open(path)
        .and_then(|r| r.with_guessed_format())
        .map_err(|e| e.to_string())?
        .into_decoder()
        .map_err(|e| e.to_string())?;
    let extras = Extras {
        profile: decoder.icc_profile().ok().flatten(),
        exif: decoder.exif_metadata().ok().flatten().and_then(camera_data),
    };
    let orientation = decoder.orientation().map_err(|e| e.to_string())?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    image.apply_orientation(orientation);

    image = match edit.turns % 4 {
        1 => image.rotate90(),
        2 => image.rotate180(),
        3 => image.rotate270(),
        _ => image,
    };
    if edit.flipped {
        image = image.fliph();
    }

    let Rect { x, y, w, h } = edit.crop;
    let inside = |start: u32, len: u32, whole: u32| {
        len > 0 && start.checked_add(len).is_some_and(|end| end <= whole)
    };
    if !inside(x, w, image.width()) || !inside(y, h, image.height()) {
        return Err("The crop is outside the image".into());
    }
    if (w, h) != (image.width(), image.height()) {
        image = image.crop_imm(x, y, w, h);
    }

    let Size { w, h } = edit.size;
    if w == 0 || h == 0 || w > 30_000 || h > 30_000 {
        return Err("That size is not supported".into());
    }
    if (w, h) != (image.width(), image.height()) {
        image = image.resize_exact(w, h, FilterType::Lanczos3);
    }
    if let Some(m) = &edit.matrix {
        image = apply_matrix(image, m);
    }
    Ok((image, extras))
}

fn write_as(
    image: DynamicImage,
    extras: Extras,
    ext: &str,
    out: &mut impl Write,
) -> Result<(), String> {
    fn finish(
        mut encoder: impl ImageEncoder,
        extras: Extras,
        image: &DynamicImage,
    ) -> Result<(), String> {
        // Not every format can hold these
        if let Some(profile) = extras.profile {
            let _ = encoder.set_icc_profile(profile);
        }
        if let Some(exif) = extras.exif {
            let _ = encoder.set_exif_metadata(exif);
        }
        image.write_with_encoder(encoder).map_err(|e| e.to_string())
    }
    match ext {
        "jpg" | "jpeg" => finish(
            JpegEncoder::new_with_quality(out, 92),
            extras,
            &on_white(image).into(),
        ),
        "png" => finish(PngEncoder::new(out), extras, &image),
        // The encoder takes 8-bit colour only
        "webp" => finish(
            WebPEncoder::new_lossless(out),
            extras,
            &image.into_rgba8().into(),
        ),
        "bmp" => on_white(image)
            .write_with_encoder(BmpEncoder::new(out))
            .map_err(|e| e.to_string()),
        _ => Err("Save the copy as JPG, PNG, WebP or BMP".into()),
    }
}

/// Runs `write` on a temporary file beside `dest`, then renames it into place.
pub fn write_safely(
    dest: &Path,
    write: impl FnOnce(&mut BufWriter<File>) -> Result<(), String>,
) -> Result<(), String> {
    let name = dest.file_name().ok_or("That is not a file name")?;
    let temp = dest.with_file_name(format!(
        ".{}.{}.tmp",
        name.to_string_lossy(),
        std::process::id()
    ));
    let result = (|| {
        let mut out = BufWriter::new(File::create(&temp).map_err(|e| e.to_string())?);
        write(&mut out)?;
        let file = out.into_inner().map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        drop(file);
        std::fs::rename(&temp, dest).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

#[tauri::command(async)]
pub fn save_image_copy(path: PathBuf, dest: PathBuf, edit: Edit) -> Result<(), String> {
    if let (Ok(a), Ok(b)) = (path.canonicalize(), dest.canonicalize()) {
        if a == b {
            return Err("Pick another name. Jhalak never replaces the original photo.".into());
        }
    }
    let ext = dest
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let (image, extras) = edit_image(&path, &edit)?;
    write_safely(&dest, |out| write_as(image, extras, &ext, out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgba, RgbaImage};

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jhalak-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// 4x2 with a red pixel at the top left and a blue one at the bottom right.
    fn sample(dir: &Path) -> PathBuf {
        let mut img = RgbaImage::from_pixel(4, 2, Rgba([255, 255, 255, 255]));
        img.put_pixel(0, 0, Rgba([255, 0, 0, 255]));
        img.put_pixel(3, 1, Rgba([0, 0, 255, 255]));
        let path = dir.join("in.png");
        img.save(&path).unwrap();
        path
    }

    fn edit(turns: u8, flipped: bool, crop: [u32; 4], size: [u32; 2]) -> Edit {
        let [x, y, w, h] = crop;
        Edit {
            turns,
            flipped,
            crop: Rect { x, y, w, h },
            size: Size { w: size[0], h: size[1] },
            matrix: None,
        }
    }

    #[test]
    fn turns_then_mirrors_then_crops() {
        let dir = folder("order");
        let input = sample(&dir);
        let out = dir.join("out.png");
        let before = std::fs::read(&input).unwrap();

        // A clockwise turn puts red at the top right, the mirror brings it back to the left
        save_image_copy(input.clone(), out.clone(), edit(1, true, [0, 0, 2, 4], [2, 4])).unwrap();
        let img = image::open(&out).unwrap().into_rgba8();
        assert_eq!(img.dimensions(), (2, 4));
        assert_eq!(img.get_pixel(0, 0).0, [255, 0, 0, 255]);
        assert_eq!(img.get_pixel(1, 3).0, [0, 0, 255, 255]);

        save_image_copy(input.clone(), out.clone(), edit(0, false, [3, 1, 1, 1], [1, 1])).unwrap();
        assert_eq!(image::open(&out).unwrap().into_rgba8().get_pixel(0, 0).0, [0, 0, 255, 255]);
        assert_eq!(std::fs::read(&input).unwrap(), before);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_the_original_and_leaves_no_temp_files() {
        let dir = folder("safe");
        let input = sample(&dir);
        let full = || edit(0, false, [0, 0, 4, 2], [4, 2]);
        assert!(save_image_copy(input.clone(), input.clone(), full()).is_err());
        assert!(save_image_copy(input.clone(), dir.join("IN.PNG"), full()).is_err());
        assert!(save_image_copy(input.clone(), dir.join("x.tiff"), full()).is_err());
        assert!(save_image_copy(input, dir.join("y.png"), edit(0, false, [3, 0, 4, 2], [4, 2])).is_err());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn writes_every_format_at_the_new_size() {
        let dir = folder("formats");
        let input = sample(&dir);
        for ext in ["jpg", "jpeg", "png", "webp", "bmp"] {
            let out = dir.join(format!("out.{ext}"));
            save_image_copy(input.clone(), out.clone(), edit(0, false, [0, 0, 4, 2], [40, 20])).unwrap();
            assert_eq!(image::image_dimensions(&out).unwrap(), (40, 20), "{ext}");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn copies_keep_the_date_but_not_the_place_or_thumbnail() {
        use exif::{Field, In, Rational, Tag, Value};
        let ascii = |s: &str| Value::Ascii(vec![s.as_bytes().to_vec()]);
        let field = |tag, value| Field { tag, ifd_num: In::PRIMARY, value };
        let fields = [
            field(Tag::Model, ascii("Camera X")),
            field(Tag::DateTimeOriginal, ascii("2026:12:14 08:30:00")),
            field(Tag::Orientation, Value::Short(vec![6])),
            field(Tag::GPSLatitude, Value::Rational(vec![Rational { num: 36, denom: 1 }; 3])),
        ];
        let mut writer = exif::experimental::Writer::new();
        fields.iter().for_each(|f| writer.push_field(f));
        writer.set_jpeg(b"SECRET THUMBNAIL", In::THUMBNAIL);
        let mut raw = std::io::Cursor::new(Vec::new());
        writer.write(&mut raw, true).unwrap();

        let dir = folder("exif");
        let input = dir.join("in.jpg");
        let mut encoder = JpegEncoder::new(File::create(&input).unwrap());
        encoder.set_exif_metadata(raw.into_inner()).unwrap();
        DynamicImage::new_rgb8(4, 2).write_with_encoder(encoder).unwrap();

        for ext in ["jpg", "png", "webp"] {
            let out = dir.join(format!("out.{ext}"));
            // The camera was held sideways, so the picture stands 2 wide and 4 tall
            save_image_copy(input.clone(), out.clone(), edit(0, false, [0, 0, 2, 4], [2, 4])).unwrap();
            assert_eq!(taken(&out).as_deref(), Some("14 Dec 2026"), "{ext}");
            let bytes = std::fs::read(&out).unwrap();
            assert!(!bytes.windows(6).any(|w| w == b"SECRET"), "{ext}");
            let data = exif::Reader::new().read_from_container(&mut BufReader::new(File::open(&out).unwrap())).unwrap();
            assert!(data.get_field(Tag::GPSLatitude, In::PRIMARY).is_none());
            assert!(data.get_field(Tag::Orientation, In::PRIMARY).is_none());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn matrix_offsets_and_clamps() {
        let img = RgbaImage::from_pixel(1, 1, Rgba([100, 100, 200, 77]));
        let m = [1.0, 0.0, 0.0, 0.1, 0.0, 0.5, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0];
        let out = apply_matrix(img.into(), &m).into_rgba8();
        assert_eq!(out.get_pixel(0, 0).0, [126, 50, 255, 77]);
    }
}
