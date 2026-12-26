/** A touchpad pinch arrives as Ctrl+wheel, in much smaller steps than a mouse wheel. */
export const zoomFactor = (e: WheelEvent) => Math.exp(e.ctrlKey ? -Math.max(-25, Math.min(25, e.deltaY)) / 100 : -e.deltaY * 0.0015);

/** Two fingers on a touch screen. `x` and `y` are between them, `box` is the element. */
export const pinch = (zoom: (factor: number, x: number, y: number, box: DOMRect) => void) => (node: HTMLElement) => {
  let apart = 0;
  const spread = ({ 0: a, 1: b }: TouchList) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const start = (e: TouchEvent) => { apart = e.touches.length === 2 ? spread(e.touches) : 0; };
  const move = (e: TouchEvent) => {
    if (!apart || e.touches.length !== 2) return;
    e.preventDefault();
    const now = spread(e.touches);
    const [a, b] = e.touches;
    zoom(now / apart, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2, node.getBoundingClientRect());
    apart = now;
  };
  node.addEventListener('touchstart', start, { passive: true });
  node.addEventListener('touchmove', move, { passive: false });
  return () => {
    node.removeEventListener('touchstart', start);
    node.removeEventListener('touchmove', move);
  };
};
