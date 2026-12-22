export interface Look { width: number; height: number; turns: number; flipped: boolean }

const LONGEST = 2400; // an SVG has no pixels of its own

/** The picture as it is on screen, turned and flipped, at full size. */
export async function asShown(url: string, look: Look, vector: boolean, background?: string): Promise<Blob> {
  // Reading the file first keeps the canvas readable, which it is not for another origin
  const reply = await fetch(url);
  if (!reply.ok) throw new Error('The file could not be read.');
  const local = URL.createObjectURL(await reply.blob());
  try {
    const picture = new Image();
    picture.src = local;
    await picture.decode();
    const grow = vector ? LONGEST / Math.max(look.width, look.height) : 1;
    const [w, h] = [Math.round(look.width * grow), Math.round(look.height * grow)];
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = look.turns % 2 ? [h, w] : [w, h];
    const c = canvas.getContext('2d')!;
    if (background) { c.fillStyle = background; c.fillRect(0, 0, canvas.width, canvas.height); }
    c.translate(canvas.width / 2, canvas.height / 2);
    c.scale(look.flipped ? -1 : 1, 1);
    c.rotate((look.turns * Math.PI) / 2);
    c.drawImage(picture, -w / 2, -h / 2, w, h);
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture is too large.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(local);
  }
}
