/**
 * Centralized Liquid Glass proximity & 3D tilt controller.
 * Replaces 20+ per-card global window pointermove listeners & forced getBoundingClientRect() calls
 * with a single IntersectionObserver + cached rect pool + single shared rAF loop that sleeps when idle.
 */

export interface LiquidGlassCardConfig {
  tiltStrength: number;
  proximityRadius: number;
}

interface CardEntry {
  el: HTMLDivElement;
  tiltStrength: number;
  proximityRadius: number;
  visible: boolean;
  rect: DOMRect | null;
  targetX: number;
  targetY: number;
  currentX: number;
  currentY: number;
  targetOpacity: number;
  currentOpacity: number;
  targetRx: number;
  targetRy: number;
  currentRx: number;
  currentRy: number;
  active: boolean;
}

const entries = new Map<HTMLDivElement, CardEntry>();
let observer: IntersectionObserver | null = null;
let initialized = false;
let rectsDirty = true;
let rafId = 0;
let prefersReduced = false;

const markRectsDirty = () => {
  rectsDirty = true;
};

const refreshVisibleRects = () => {
  if (!rectsDirty) return;
  for (const entry of entries.values()) {
    if (entry.visible) {
      entry.rect = entry.el.getBoundingClientRect();
    }
  }
  rectsDirty = false;
};

const tick = () => {
  let anyActive = false;

  for (const entry of entries.values()) {
    if (!entry.active) continue;

    const lerp = 0.14;
    entry.currentX += (entry.targetX - entry.currentX) * lerp;
    entry.currentY += (entry.targetY - entry.currentY) * lerp;
    entry.currentOpacity += (entry.targetOpacity - entry.currentOpacity) * 0.12;
    entry.currentRx += (entry.targetRx - entry.currentRx) * 0.12;
    entry.currentRy += (entry.targetRy - entry.currentRy) * 0.12;

    const angleRad = Math.atan2(entry.currentY - 0.5, entry.currentX - 0.5);
    const angleDeg = (angleRad * 180) / Math.PI + 90;

    const st = entry.el.style;
    st.setProperty('--mx', `${(entry.currentX * 100).toFixed(2)}%`);
    st.setProperty('--my', `${(entry.currentY * 100).toFixed(2)}%`);
    st.setProperty('--prism-angle', `${angleDeg.toFixed(1)}deg`);
    st.setProperty('--prism-opacity', entry.currentOpacity.toFixed(3));

    if (!prefersReduced && entry.tiltStrength > 0) {
      st.transform = `perspective(1100px) rotateX(${entry.currentRx.toFixed(2)}deg) rotateY(${entry.currentRy.toFixed(2)}deg) translateZ(0)`;
    }

    const settled =
      Math.abs(entry.targetOpacity - entry.currentOpacity) < 0.004 &&
      Math.abs(entry.targetRx - entry.currentRx) < 0.02 &&
      Math.abs(entry.targetRy - entry.currentRy) < 0.02 &&
      entry.targetOpacity === 0;

    if (settled) {
      if (!prefersReduced && entry.tiltStrength > 0) {
        st.transform = '';
        st.willChange = '';
      }
      entry.active = false;
    } else {
      anyActive = true;
    }
  }

  if (anyActive) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = 0;
  }
};

const ensureLoop = () => {
  if (!rafId) {
    rafId = requestAnimationFrame(tick);
  }
};

const onPointerMove = (e: PointerEvent) => {
  refreshVisibleRects();

  const cx = e.clientX;
  const cy = e.clientY;
  let needLoop = false;

  for (const entry of entries.values()) {
    if (!entry.visible || !entry.rect) continue;
    const rect = entry.rect;
    if (rect.width === 0 || rect.height === 0) continue;

    const dx = Math.max(rect.left - cx, 0, cx - rect.right);
    const dy = Math.max(rect.top - cy, 0, cy - rect.bottom);
    const distSq = dx * dx + dy * dy;
    const maxR = entry.proximityRadius;

    if (distSq > maxR * maxR) {
      if (entry.targetOpacity !== 0 || entry.targetRx !== 0 || entry.targetRy !== 0) {
        entry.targetOpacity = 0;
        entry.targetRx = 0;
        entry.targetRy = 0;
        entry.active = true;
        needLoop = true;
      }
      continue;
    }

    const distanceOutside = Math.sqrt(distSq);
    const nx = Math.min(Math.max((cx - rect.left) / rect.width, -0.15), 1.15);
    const ny = Math.min(Math.max((cy - rect.top) / rect.height, -0.15), 1.15);
    entry.targetX = nx;
    entry.targetY = ny;

    if (distanceOutside === 0) {
      entry.targetOpacity = 1;
      if (!prefersReduced && entry.tiltStrength > 0) {
        entry.targetRx = (0.5 - ny) * entry.tiltStrength * 2;
        entry.targetRy = (nx - 0.5) * entry.tiltStrength * 2;
        if (!entry.el.style.willChange) {
          entry.el.style.willChange = 'transform';
        }
      }
    } else {
      entry.targetOpacity = Math.max(0, 1 - distanceOutside / maxR) * 0.55;
      entry.targetRx = 0;
      entry.targetRy = 0;
    }

    entry.active = true;
    needLoop = true;
  }

  if (needLoop) ensureLoop();
};

const initGlobal = () => {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  observer = new IntersectionObserver(
    (ioEntries) => {
      for (const io of ioEntries) {
        const entry = entries.get(io.target as HTMLDivElement);
        if (!entry) continue;
        entry.visible = io.isIntersecting;
        if (io.isIntersecting) {
          entry.rect = io.boundingClientRect;
        } else if (entry.active) {
          entry.targetOpacity = 0;
          entry.targetRx = 0;
          entry.targetRy = 0;
          entry.currentOpacity = 0;
          entry.currentRx = 0;
          entry.currentRy = 0;
          entry.el.style.setProperty('--prism-opacity', '0');
          entry.el.style.transform = '';
          entry.el.style.willChange = '';
          entry.active = false;
        }
      }
    },
    { rootMargin: '120px 0px', threshold: 0.01 }
  );

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('scroll', markRectsDirty, { passive: true });
  window.addEventListener('resize', markRectsDirty, { passive: true });
};

export function registerLiquidGlassCard(
  el: HTMLDivElement,
  config: LiquidGlassCardConfig
): () => void {
  initGlobal();

  const entry: CardEntry = {
    el,
    tiltStrength: config.tiltStrength,
    proximityRadius: config.proximityRadius,
    visible: false,
    rect: null,
    targetX: 0.5,
    targetY: 0.5,
    currentX: 0.5,
    currentY: 0.5,
    targetOpacity: 0,
    currentOpacity: 0,
    targetRx: 0,
    targetRy: 0,
    currentRx: 0,
    currentRy: 0,
    active: false,
  };

  entries.set(el, entry);
  observer?.observe(el);
  rectsDirty = true;

  return () => {
    observer?.unobserve(el);
    entries.delete(el);
    el.style.transform = '';
    el.style.willChange = '';
  };
}
