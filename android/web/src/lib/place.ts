// Remembers how far each document was read
import type { Doc } from './native';

const key = (doc: Doc) => `place:${doc.name}:${doc.size}`;

// How much of a file was read, for the lists. Known by path, as the recents are.
export const readKey = (doc: Doc) => doc.path ?? `${doc.name}:${doc.size}`;
export const progressOf = (id: string) => Number(localStorage.getItem(`done:${id}`)) || 0;
export const setProgress = (doc: Doc, part: number) => localStorage.setItem(`done:${readKey(doc)}`, Math.min(1, part).toFixed(3));

/** Runs `write` a moment after the last of many calls, with what that call gave it, or at once with `now`. */
export function later<T extends unknown[]>(write: (...given: T) => void, wait = 300) {
  let timer = 0;
  let last: T;
  const now = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = 0;
    write(...last);
  };
  return Object.assign((...given: T) => {
    last = given;
    clearTimeout(timer);
    timer = window.setTimeout(now, wait);
  }, { now });
}

/** Attachment for the view's scroller. */
export const remember = (doc: Doc) => (element: Element) => {
  const write = later((at: number, done: number) => {
    localStorage.setItem(key(doc), String(at));
    setProgress(doc, done);
  });
  const keep = () => {
    const { scrollTop, scrollHeight, clientHeight } = element;
    if (scrollHeight > clientHeight) write(scrollTop / scrollHeight, (scrollTop + clientHeight) / scrollHeight);
  };
  element.addEventListener('scroll', keep, { passive: true });
  return () => {
    write.now();
    element.removeEventListener('scroll', keep);
  };
};

/** Call once the content is on the page. */
export function resume(doc: Doc, element: Element) {
  const at = Number(localStorage.getItem(key(doc)));
  if (at > 0) requestAnimationFrame(() => (element.scrollTop = at * element.scrollHeight));
}
