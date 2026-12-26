export interface Zoom {
  get(): number;
  set(zoom: number): void | Promise<void>;
  min?: number;
  max?: number;
}

/** Two fingers zoom the first child of a scrolling box. One finger still scrolls. */
export const pinch = (zoom: Zoom) => (box: HTMLElement) => {
  let start: { distance: number; x: number; y: number; factor: number } | null = null;
  const content = () => box.firstElementChild as HTMLElement | null;
  const distance = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  function down(e: TouchEvent) {
    const page = content();
    if (e.touches.length !== 2 || !page) return;
    const frame = box.getBoundingClientRect();
    const x = (e.touches[0].clientX + e.touches[1].clientX) / 2 - frame.left;
    const y = (e.touches[0].clientY + e.touches[1].clientY) / 2 - frame.top;
    start = { distance: distance(e.touches), x, y, factor: 1 };
    const inner = page.getBoundingClientRect();
    page.style.transformOrigin = `${frame.left + x - inner.left}px ${frame.top + y - inner.top}px`;
  }

  // While the fingers move the page is only scaled. It is laid out again once they lift.
  function move(e: TouchEvent) {
    const page = content();
    if (!start || e.touches.length !== 2 || !page) return;
    e.preventDefault();
    const now = zoom.get();
    const wanted = Math.min(zoom.max ?? 5, Math.max(zoom.min ?? 1, now * (distance(e.touches) / start.distance)));
    start.factor = wanted / now;
    page.style.transform = `scale(${start.factor})`;
  }

  async function up(e: TouchEvent) {
    const page = content();
    if (!start || e.touches.length >= 2 || !page) return;
    const { x, y, factor } = start;
    start = null;
    page.style.transform = '';
    if (factor === 1) return;
    const left = (box.scrollLeft + x) * factor - x;
    const top = (box.scrollTop + y) * factor - y;
    await zoom.set(zoom.get() * factor);
    box.scrollLeft = left;
    box.scrollTop = top;
  }

  box.addEventListener('touchstart', down, { passive: true });
  box.addEventListener('touchmove', move, { passive: false });
  box.addEventListener('touchend', up);
  box.addEventListener('touchcancel', up);
  return () => {
    box.removeEventListener('touchstart', down);
    box.removeEventListener('touchmove', move);
    box.removeEventListener('touchend', up);
    box.removeEventListener('touchcancel', up);
  };
};
