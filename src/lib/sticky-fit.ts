// A sticky side panel that scrolls inside itself (the filters of the catalog and of the developers) as tall as the
// part of the window it is in. Its CSS height counts on it being stuck under the header; before the page is scrolled it
// stands lower, so its end was below the window and could not be scrolled to. Here its height follows where it is.

/** Keeps `panel` within the window: from where it starts (not above `top`, its sticky top in pixels) to `gap` above the bottom. */
export function fitSticky(panel: HTMLElement, { gap = 12 }: { gap?: number } = {}) {
  const fit = () => {
    // A panel that is not sticky (one column on a phone) keeps its own height.
    if (getComputedStyle(panel).position !== 'sticky') { panel.style.maxHeight = ''; return; }
    const top = Math.max(panel.getBoundingClientRect().top, Number.parseFloat(getComputedStyle(panel).top) || 0);
    panel.style.maxHeight = `${Math.max(160, Math.round(innerHeight - top - gap))}px`;
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fit(); });
  };
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  fit();
}
