export interface Adjust { brightness: number; contrast: number; saturation: number; warmth: number }
export const neutral: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

/**
 * Folds the four sliders (-100 to 100) into one 3x4 colour matrix, rows R G B, last column an offset.
 * The preview filter and the Rust exporter both apply this matrix, so they cannot drift apart.
 */
export function matrix(a: Adjust): number[] {
  const warm = (a.warmth / 100) * 0.25;
  const bright = 1 + a.brightness / 200;
  const gain = [bright * (1 + warm), bright, bright * (1 - warm)];
  const contrast = a.contrast < 0 ? 1 + a.contrast / 125 : 1 + a.contrast / 100;
  const offset = 0.5 - 0.5 * contrast;
  const sat = 1 + a.saturation / 100;
  const luma = [0.2126, 0.7152, 0.0722];

  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const s = luma[col] * (1 - sat) + (row === col ? sat : 0);
      out.push(s * contrast * gain[col]);
    }
    // Saturation rows add up to 1, so the contrast offset passes through unchanged
    out.push(offset);
  }
  return out;
}

export const isNeutral = (a: Adjust) => !a.brightness && !a.contrast && !a.saturation && !a.warmth;

/** The same matrix in the 4x5 form that feColorMatrix takes. */
export function filterValues(m: number[]): string {
  const row = (i: number) => [m[i], m[i + 1], m[i + 2], 0, m[i + 3]].join(' ');
  return `${row(0)} ${row(4)} ${row(8)} 0 0 0 1 0`;
}
