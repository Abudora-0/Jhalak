//! Pictures that neither the page nor the `image` crate can read. Windows brings its own decoders.

use crate::shell::Com;
use image::{DynamicImage, RgbaImage};
use std::path::Path;
use windows::core::HSTRING;
use windows::Win32::Foundation::GENERIC_READ;
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat32bppRGBA, IWICBitmapDecoder,
    IWICBitmapFrameDecode, IWICImagingFactory, WICColorContextProfile, WICConvertBitmapSource,
    WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};

const MOST_PIXELS: u64 = 250_000_000;

pub struct Decoded {
    pub image: DynamicImage,
    pub profile: Option<Vec<u8>>,
}

fn decoder(path: &Path) -> windows::core::Result<(IWICImagingFactory, IWICBitmapDecoder)> {
    unsafe {
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let decoder = factory.CreateDecoderFromFilename(
            &HSTRING::from(path),
            None,
            GENERIC_READ,
            WICDecodeMetadataCacheOnDemand,
        )?;
        Ok((factory, decoder))
    }
}

/// The first picture in the file.
pub fn decode(path: &Path) -> Result<Decoded, String> {
    let _com = Com::start();
    let read = || -> windows::core::Result<Option<Decoded>> {
        let (factory, decoder) = decoder(path)?;
        unsafe {
            let frame = decoder.GetFrame(0)?;
            let (mut width, mut height) = (0, 0);
            frame.GetSize(&mut width, &mut height)?;
            if u64::from(width) * u64::from(height) > MOST_PIXELS {
                return Ok(None);
            }
            let source = WICConvertBitmapSource(&GUID_WICPixelFormat32bppRGBA, &frame)?;
            let mut pixels = vec![0; width as usize * height as usize * 4];
            source.CopyPixels(std::ptr::null(), width * 4, &mut pixels)?;
            let opaque = pixels.chunks_exact(4).all(|p| p[3] == 255);
            let image = RgbaImage::from_raw(width, height, pixels).map(DynamicImage::from);
            Ok(image.map(|image| Decoded {
                image: if opaque { image.into_rgb8().into() } else { image },
                profile: profile(&factory, &frame),
            }))
        }
    };
    match read() {
        Ok(Some(decoded)) => Ok(decoded),
        Ok(None) => Err("This picture is too large".into()),
        Err(e) => Err(format!("Windows could not read this picture. {}", e.message())),
    }
}

unsafe fn profile(factory: &IWICImagingFactory, frame: &IWICBitmapFrameDecode) -> Option<Vec<u8>> {
    let mut count = 0;
    frame.GetColorContexts(&mut [], &mut count).ok()?;
    let mut contexts: Vec<_> = (0..count).map(|_| factory.CreateColorContext().ok()).collect();
    frame.GetColorContexts(&mut contexts, &mut count).ok()?;
    contexts.iter().flatten().find_map(|context| {
        if context.GetType().ok()? != WICColorContextProfile {
            return None;
        }
        let mut size = 0;
        // Asking without a buffer only reports the size
        let _ = context.GetProfileBytes(&mut [], &mut size);
        let mut bytes = vec![0; size as usize];
        context.GetProfileBytes(&mut bytes, &mut size).ok()?;
        (!bytes.is_empty()).then_some(bytes)
    })
}

/// How many pictures the file holds. A scanned TIFF often has one for each sheet.
pub fn count(path: &Path) -> Option<u32> {
    let _com = Com::start();
    let (_, decoder) = decoder(path).ok()?;
    unsafe { decoder.GetFrameCount() }.ok()
}
