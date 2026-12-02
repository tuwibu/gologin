import { useLayoutEffect, useRef } from 'react';

/** Smallest ceiling worth applying — below this a mis-measurement would leave an unusable table. */
const MIN_HEIGHT = 160;

/** fk's mobile tier (`FK_BREAKPOINT.mobile` = 768).
 *
 * No ceiling is applied below it. The cap lands on the card as a whole, and on a phone the card is
 * mostly toolbar: search, five stacked filter selects and the add button run ~370px before the
 * first row, so any viewport-derived ceiling is spent before the table starts and the scroller is
 * left with the remainder — measured at 18px on `/profiles`. fk caps its own scroll region at ten
 * rows at this width instead (`.fk-table-scroll` in `table.css`), which is a ceiling on the rows
 * rather than on the rows plus everything above them. */
const MOBILE_QUERY = '(max-width: 767px)';

/** Lowest edge any scrollable ancestor imposes, the viewport included.
 *
 * The nearest one is the wrong answer: a `flex-1 min-h-0 overflow-y-auto` div inside an
 * auto-height parent never clips anything — it grows with its content, so its bottom edge sits
 * wherever the content ends and would hand out a ceiling of "however tall you already are". The
 * ancestor that actually constrains is whichever sits highest on screen. */
function heightLimit(el: HTMLElement): { limit: number; provider: HTMLElement | null } {
  let limit = window.innerHeight;
  let provider: HTMLElement | null = null;
  for (let node = el.parentElement; node != null; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') continue;
    const bottom = node.getBoundingClientRect().bottom;
    if (bottom < limit) {
      limit = bottom;
      provider = node;
    }
  }
  return { limit, provider };
}

/** Space below the element that it cannot take: at every level up to the scroller, whatever is laid
 * out after it (sibling blocks, flex gaps) plus that level's own bottom padding and border.
 *
 * Reading the outermost block's bottom edge instead looks equivalent and is not. A block stretched
 * by its parent — `<ViewTransition style={{ flex: 1 }}>` in the app shell — has its bottom pinned
 * to the scroller's whatever its content does, so the empty slack below the content reads as
 * trailing and the whole formula collapses to `available = el.bottom - el.top`, i.e. the height the
 * element already has. The ceiling then never grants room and never actually caps. */
function trailingSpace(el: HTMLElement, scroller: HTMLElement | null): number {
  const stop = scroller ?? document.body;
  let trailing = 0;
  for (let node: HTMLElement = el; node.parentElement != null; node = node.parentElement) {
    const parent = node.parentElement;
    const bottom = node.getBoundingClientRect().bottom;
    let after = bottom;
    for (let sib = node.nextElementSibling; sib != null; sib = sib.nextElementSibling) {
      after = Math.max(after, sib.getBoundingClientRect().bottom);
    }
    const style = getComputedStyle(parent);
    trailing += after - bottom + parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
    if (parent === stop) break;
  }
  return Math.max(0, trailing);
}

/** Everything whose resize can move the element or change the room below it: the element itself
 * (rows arriving), each ancestor up to the scroller, and their children — a chart above growing
 * pushes the element down without resizing any ancestor when the ancestor is stretched. */
function watchTargets(el: HTMLElement, scroller: HTMLElement | null): HTMLElement[] {
  const stop = scroller ?? document.body;
  const targets = new Set<HTMLElement>([el]);
  for (let node: HTMLElement = el; node.parentElement != null; node = node.parentElement) {
    const parent = node.parentElement;
    targets.add(parent);
    for (const child of Array.from(parent.children)) {
      if (child instanceof HTMLElement) targets.add(child);
    }
    if (parent === stop) break;
  }
  return [...targets];
}

/**
 * Caps an element at the room actually left below it, so the page stops scrolling and the element
 * scrolls internally instead. A ceiling, not a height: fewer rows than the room means no cap is
 * felt at all.
 *
 * The room is measured rather than assumed. A fixed `100vh - top - 40` guess (fk `Card.fitHeight`'s
 * shape) is right only on pages where nothing but the shell's own padding sits below the element —
 * a page with one `gap` under it overflows by exactly that gap, which is how `/alerts`,
 * `/fleet/silence` and `/sources/revoke` each ended up 16px too tall.
 *
 * `gutter` adds breathing room below; it is not an offset the caller has to calibrate.
 */
export function useFitHeight(fitHeight: boolean | number | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const gutter = typeof fitHeight === 'number' ? fitHeight : 0;

  useLayoutEffect(() => {
    const el = ref.current;
    if (el == null || fitHeight == null || fitHeight === false) return;

    // No unclamping first: every input below is measured relative to the element's own top or is a
    // constant, so the current cap cannot skew them — and re-reading under the cap is what keeps
    // the observer from feeding itself.
    const update = () => {
      let next: string;
      // Below the mobile tier no ceiling is applied, but the wrapper is still a flex item in the
      // shell's viewport-pinned column: left shrinkable it collapses to nothing once whatever sits
      // above it (a stats block stacked one tile per row) has taken the height. Pinning it to its
      // content height is what hands the scrolling back to the shell's own scroller.
      const noShrink = window.matchMedia(MOBILE_QUERY).matches;
      if (noShrink) {
        next = '';
      } else {
        const { limit, provider } = heightLimit(el);
        const rect = el.getBoundingClientRect();
        const available = limit - rect.top - trailingSpace(el, provider) - gutter;
        next = `${Math.max(Math.round(available), MIN_HEIGHT)}px`;
      }
      const nextShrink = noShrink ? '0' : '';
      // Writing only on change ends the observer cycle after one settling pass.
      if (el.style.maxHeight !== next) el.style.maxHeight = next;
      if (el.style.flexShrink !== nextShrink) el.style.flexShrink = nextShrink;
    };
    update();

    // Measuring once at layout time reads a table that has no rows yet — the ceiling then stays at
    // that first, far-too-small number for the life of the page, since `resize` alone never fires.
    const observer = new ResizeObserver(update);
    for (const target of watchTargets(el, heightLimit(el).provider)) observer.observe(target);

    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      el.style.maxHeight = '';
      el.style.flexShrink = '';
    };
  }, [fitHeight, gutter]);

  return ref;
}
