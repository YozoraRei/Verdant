/**
 * Hand-off from the static boot screen in index.html to the React entry overlay.
 * The boot screen mirrors the overlay, so it is removed only after the overlay has actually been painted.
 */
declare global {
  interface Window { __verdantMounted?: boolean }
}

/** Resolves after the browser has painted the current React commit (or after `fallbackMs` in a hidden tab, where rAF is paused). */
export function afterNextPaint(fallbackMs = 120): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    requestAnimationFrame(() => requestAnimationFrame(done));
    window.setTimeout(done, fallbackMs);
  });
}

/** Stops the index.html watchdog and removes the static boot screen once the React overlay is on screen. */
export async function dismissBootScreen(): Promise<void> {
  window.__verdantMounted = true;
  await afterNextPaint();
  document.getElementById("boot")?.remove();
}
