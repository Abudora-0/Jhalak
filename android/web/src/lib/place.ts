// Remembers how far each document was read
import type { Doc } from './native';

const key = (doc: Doc) => `place:${doc.name}:${doc.size}`;

// How much of a file was read, for the lists. Known by path, as the recents are.
export const readKey = (doc: Doc) => doc.path ?? `${doc.name}:${doc.size}`;
export const progressOf = (id: string) => Number(localStorage.getItem(`done:${id}`)) || 0;
export const setProgress = (doc: Doc, part: number) => localStorage.setItem(`done:${readKey(doc)}`, Math.min(1, part).toFixed(3));

/** Attachment for the view's scroller. */
export const remember = (doc: Doc) => (element: Element) => {
  const keep = () => {
    if (element.scrollHeight <= element.clientHeight) return;
    localStorage.setItem(key(doc), String(element.scrollTop / element.scrollHeight));
    setProgress(doc, (element.scrollTop + element.clientHeight) / element.scrollHeight);
  };
  element.addEventListener('scroll', keep, { passive: true });
  return () => element.removeEventListener('scroll', keep);
};

/** Call once the content is on the page. */
export function resume(doc: Doc, element: Element) {
  const at = Number(localStorage.getItem(key(doc)));
  if (at > 0) requestAnimationFrame(() => (element.scrollTop = at * element.scrollHeight));
}
