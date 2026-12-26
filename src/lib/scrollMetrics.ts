// Share a lazy measurement between the header and the back-to-top ring.
let maxScroll: number | undefined;
let observing = false;
export function scrollProgress(y: number) {
  if (y <= 0) return 0;
  if (!observing) {
    const invalidate = () => {
      maxScroll = undefined;
    };
    new ResizeObserver(invalidate).observe(document.documentElement);
    window.addEventListener('resize', invalidate, { passive: true });
    observing = true;
  }
  maxScroll ??= document.documentElement.scrollHeight - window.innerHeight;
  return maxScroll > 0 ? Math.min(1, y / maxScroll) : 0;
}
