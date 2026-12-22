export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

const codecs: Record<string, string> = {
  h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', prores: 'ProRes', mjpeg: 'MJPEG',
};
/** "1080p HEVC". Wide films are named after the width they were made for. */
export function describe(w: number, h: number, codec: string): string {
  const lines = Math.max(Math.min(w, h), (Math.max(w, h) * 9) / 16);
  const named = [4320, 2160, 1440, 1080, 720, 576, 480, 360, 240].find((n) => lines >= n * 0.96);
  const size = named === 2160 ? '4K' : named === 4320 ? '8K' : `${named ?? Math.round(lines)}p`;
  return `${size} ${codecs[codec] ?? codec.toUpperCase()}`.trim();
}

export interface Track { id: number; type: 'video' | 'audio' | 'sub'; title?: string; lang?: string; selected?: boolean; external?: boolean; codec?: string }

const languages = new Intl.DisplayNames(['en'], { type: 'language' });
export function trackName(t: Track, n: number): string {
  let lang = '';
  if (t.lang && t.lang !== 'und') {
    try { lang = languages.of(t.lang) ?? t.lang; } catch { lang = t.lang; }
  }
  return [lang, t.title].filter(Boolean).join(', ') || `Track ${n}`;
}

/** Where to continue, or null when the file was barely started or nearly finished. */
export function resumeAt(time: number, duration: number): number | null {
  return time > 10 && duration - time > Math.max(15, duration * 0.03) ? time : null;
}

/** How far subtitles or audio are moved, in words. */
export function shift(seconds: number): string {
  if (!seconds) return 'In step';
  return `${Math.abs(seconds).toFixed(1)} s ${seconds < 0 ? 'earlier' : 'later'}`;
}
