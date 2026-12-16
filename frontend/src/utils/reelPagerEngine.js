/**
 * Framework-free sideways pager for the feed "film strip".
 * - Finger-following drag with direction lock (vertical gestures are left to the browser, so the page still scrolls).
 * - Release snaps to the next/previous frame by distance or flick speed.
 * - A tap on the left/right edge of a frame goes to the previous/next frame; tapping a peeking frame jumps to it.
 * - A photo gallery inside a frame ([data-gallery] with data-idx/data-count) takes the swipe while it has more photos,
 *   then hands over to the strip at its first/last photo.
 */
const INTERACTIVE = 'button,a,input,textarea,select,label,video,[role="button"],[data-no-tap]';

export function createReelPager({ view, track, onIndex, gap = 8, lead = 0.025 }) {
  let cur = 0, step = 0, base = 0, s = null;
  const count = () => track.children.length;
  const clamp = (i) => Math.max(0, Math.min(count() - 1, i));

  function measure() {
    const f = track.children[0];
    step = f ? f.offsetWidth + gap : 0;
    base = view.clientWidth * lead;
  }
  function place(i, dx = 0, animate = true) {
    track.style.transition = animate ? "transform 320ms cubic-bezier(0.22, 0.8, 0.3, 1)" : "none";
    track.style.transform = `translate3d(${base - i * step + dx}px,0,0)`;
  }
  function revealTop() {
    const top = view.getBoundingClientRect().top;
    if (top < 56) window.scrollBy({ top: top - 64, behavior: "smooth" });
  }
  function go(i) {
    const n = clamp(i);
    place(n, 0, true);
    if (n !== cur) { cur = n; revealTop(); onIndex && onIndex(n); }
  }
  function sync(i) {
    const n = clamp(i);
    if (n === cur) return;
    cur = n; place(n, 0, true);
  }

  function down(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const now = performance.now();
    s = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now, axis: null, mode: null, target: e.target, dx: 0, vx: 0, lx: e.clientX, lt: now };
  }
  function move(e) {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (s.axis === "x") {
        const gal = s.target.closest && s.target.closest("[data-gallery]");
        if (gal) {
          const gi = +gal.dataset.idx, gc = +gal.dataset.count, dir = dx < 0 ? 1 : -1;
          if ((dir === 1 && gi < gc - 1) || (dir === -1 && gi > 0)) { s.mode = "gallery"; s.gal = gal; }
        }
        s.mode = s.mode || "strip";
        try { view.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
    }
    if (s.axis !== "x") return;
    const now = performance.now();
    s.dx = dx;
    s.vx = (e.clientX - s.lx) / Math.max(1, now - s.lt);
    s.lx = e.clientX; s.lt = now;
    if (s.mode === "strip") {
      let d = dx;
      if ((cur === 0 && d > 0) || (cur === count() - 1 && d < 0)) d *= 0.3; // rubber-band at the ends
      place(cur, d, false);
    }
  }
  function up(e) {
    if (!s || e.pointerId !== s.id) return;
    const g = s; s = null;
    if (!g.axis) {
      if (performance.now() - g.t > 450) return;
      if (g.target.closest && g.target.closest(INTERACTIVE)) return;
      const fr = g.target.closest && g.target.closest("[data-frame]");
      if (!fr) return;
      const fi = +fr.dataset.frame;
      if (fi !== cur) { go(fi); return; }
      const r = fr.getBoundingClientRect(), rel = (e.clientX - r.left) / r.width;
      if (rel < 0.28) go(cur - 1); else if (rel > 0.72) go(cur + 1);
      return;
    }
    if (g.axis !== "x") return;
    if (g.mode === "gallery") {
      if (Math.abs(g.dx) > 40 || Math.abs(g.vx) > 0.4) g.gal.dispatchEvent(new CustomEvent("gallery-step", { detail: g.dx < 0 ? 1 : -1 }));
      return;
    }
    const thr = step * 0.16;
    let n = cur;
    if (g.dx < -thr || g.vx < -0.45) n = cur + 1; else if (g.dx > thr || g.vx > 0.45) n = cur - 1;
    go(n);
  }
  function cancel() {
    if (s && s.mode === "strip") place(cur, 0, true);
    s = null;
  }
  function key(e) {
    const t = e.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    if (e.key === "ArrowRight") go(cur + 1); else if (e.key === "ArrowLeft") go(cur - 1);
  }
  const noDrag = (e) => e.preventDefault();

  view.addEventListener("pointerdown", down);
  view.addEventListener("pointermove", move);
  view.addEventListener("pointerup", up);
  view.addEventListener("pointercancel", cancel);
  view.addEventListener("dragstart", noDrag);
  window.addEventListener("keydown", key);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { measure(); place(cur, 0, false); }) : null;
  if (ro) ro.observe(view);
  measure(); place(0, 0, false);

  return {
    go, sync, measure: () => { measure(); place(cur, 0, false); },
    get index() { return cur; },
    destroy() {
      view.removeEventListener("pointerdown", down);
      view.removeEventListener("pointermove", move);
      view.removeEventListener("pointerup", up);
      view.removeEventListener("pointercancel", cancel);
      view.removeEventListener("dragstart", noDrag);
      window.removeEventListener("keydown", key);
      if (ro) ro.disconnect();
    },
  };
}
