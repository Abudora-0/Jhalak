/** Finds the printed line under a click, and the colours it is printed in. */

export interface Line { text: string; left: number; top: number; right: number; bottom: number }

/** `spans` are the pieces of the text layer. A line is the ones that touch, side by side. */
export function lineAt(span: HTMLElement, spans: HTMLElement[]): Line | null {
  const at = span.getBoundingClientRect();
  const middle = at.top + at.height / 2;
  const row = spans
    .filter((s) => s.textContent?.trim())
    .map((s) => ({ s, r: s.getBoundingClientRect() }))
    .filter(({ r }) => r.top < middle && r.bottom > middle)
    .sort((a, b) => a.r.left - b.r.left);
  let from = row.findIndex((p) => p.s === span);
  if (from < 0) return null;
  let to = from;
  // A wide gap is the space between two columns
  while (from > 0 && row[from].r.left - row[from - 1].r.right < at.height) from--;
  while (to < row.length - 1 && row[to + 1].r.left - row[to].r.right < at.height) to++;
  const part = row.slice(from, to + 1);
  const text = part.reduce((all, { s, r }, i) => {
    const gap = i > 0 && r.left - part[i - 1].r.right > at.height * 0.15 && !/\s$/.test(all);
    return all + (gap ? ' ' : '') + s.textContent;
  }, '');
  return {
    text: text.trimEnd(),
    left: Math.min(...part.map((p) => p.r.left)),
    top: Math.min(...part.map((p) => p.r.top)),
    right: Math.max(...part.map((p) => p.r.right)),
    bottom: Math.max(...part.map((p) => p.r.bottom)),
  };
}

const hex = (rgb: number[]) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

/** The commonest colour is the paper. The ink is the one furthest from it. */
export function colours(pixels: Uint8ClampedArray): { paper: string; ink: string } {
  const count = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const split = (key: number) => [key >> 16, (key >> 8) & 255, key & 255];
  let paper = [255, 255, 255];
  let most = 0;
  for (const [key, n] of count) if (n > most) [paper, most] = [split(key), n];
  let ink = [0, 0, 0];
  let far = 60; // less than this is the same colour
  for (const key of count.keys()) {
    const c = split(key);
    const away = Math.hypot(c[0] - paper[0], c[1] - paper[1], c[2] - paper[2]);
    if (away > far) [ink, far] = [c, away];
  }
  return { paper: hex(paper), ink: hex(ink) };
}
