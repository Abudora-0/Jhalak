// A thumbnail is made when it is asked for, so only what is near the screen asks, a few at a time.
const MOST = 3;

const loading = new Map<HTMLImageElement, () => void>();
const waiting = new Map<HTMLImageElement, string>();
const observers = new WeakMap<Element, IntersectionObserver>();

function next() {
  for (const [img, url] of waiting) {
    if (loading.size >= MOST) return;
    if (!img.dataset.near) continue;
    waiting.delete(img);
    const done = () => {
      if (loading.delete(img)) next();
    };
    loading.set(img, done);
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
    img.src = url;
  }
}

function observerFor(scroller: Element) {
  let observer = observers.get(scroller);
  if (!observer) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const img = target as HTMLImageElement;
          if (isIntersecting) img.dataset.near = 'yes';
          else delete img.dataset.near;
        }
        next();
      },
      { root: scroller, rootMargin: '300px 0px' },
    );
    observers.set(scroller, observer);
  }
  return observer;
}

/** For an <img> with no src, inside a scrolling <main>. */
export function thumb(url: string) {
  return (img: HTMLImageElement) => {
    const observer = observerFor(img.closest('main')!);
    waiting.set(img, url);
    observer.observe(img);
    return () => {
      observer.unobserve(img);
      waiting.delete(img);
      loading.get(img)?.(); // a removed picture must not keep its turn
    };
  };
}

/** For a marker at the end of a long list: calls [more] each time it comes close. */
export function nearEnd(more: () => void) {
  return (marker: HTMLElement) => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && more(), {
      root: marker.closest('main'),
      rootMargin: '800px 0px',
    });
    observer.observe(marker);
    return () => observer.disconnect();
  };
}
