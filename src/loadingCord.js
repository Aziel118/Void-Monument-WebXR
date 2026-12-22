// The loading screen carries on from the opening page: the same oxblood
// suede cord, the same steel nails and aglet, and the same frost.
//
// The cord runs in from the left, over a first nail, and sags across to a
// second one. How far it is drawn is the real download: the bytes of the
// scene's model fill the first 90% of its length, and the last stretch is
// drawn when the scene is actually ready, when the aglet reaches the second
// nail and taps it. While nothing is arriving (waiting for the server, or
// unpacking the model after the download) the aglet gives off a faint glint
// so it never looks frozen.

const SVG_NS = 'http://www.w3.org/2000/svg';
const DOWNLOAD_SHARE = 0.9;

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (parent) parent.appendChild(node);
  return node;
}

export function createLoadingCord(container, { reducedMotion = false } = {}) {
  const W = 600;
  const H = 80;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'loading-cord', 'aria-hidden': 'true' });
  const defs = el('defs', {}, svg);

  const steel = el('radialGradient', { id: 'lc-steel', cx: '38%', cy: '34%', r: '70%' }, defs);
  [
    ['0', '#fbfcfd'],
    ['.35', '#d9dee2'],
    ['.7', '#9aa3a9'],
    ['1', '#5f676d'],
  ].forEach(([offset, color]) => el('stop', { offset, 'stop-color': color }, steel));
  const glint = el('radialGradient', { id: 'lc-glint' }, defs);
  [
    ['0', 'rgba(255,255,255,.95)'],
    ['.35', 'rgba(255,255,255,.45)'],
    ['1', 'rgba(255,255,255,0)'],
  ].forEach(([offset, color]) => el('stop', { offset, 'stop-color': color }, glint));

  // In from the left edge, over the first nail, a soft sag, up to the second.
  const nailA = { x: 92, y: 22 };
  const nailB = { x: 520, y: 22 };
  const d =
    `M -6 30 C 30 26, 64 22, ${nailA.x} ${nailA.y} ` +
    `C 210 64, 400 64, ${nailB.x} ${nailB.y}`;

  // The drawn part of the cord is revealed through a mask, so the suede's
  // own dash pattern (its flecks and pile) stays put while it is drawn.
  const mask = el('mask', { id: 'lc-reveal', maskUnits: 'userSpaceOnUse', x: -20, y: -20, width: W + 40, height: H + 40 }, defs);
  const reveal = el('path', { d, fill: 'none', stroke: '#fff', 'stroke-width': 24 }, mask);

  const cord = el('g', { mask: 'url(#lc-reveal)', fill: 'none', 'stroke-linecap': 'round' }, svg);
  el('path', { d, class: 'lc-shadow2', transform: 'translate(0 2.5)' }, cord);
  el('path', { d, class: 'lc-shadow', transform: 'translate(0 1.4)' }, cord);
  el('path', { d, class: 'lc-nap' }, cord);
  el('path', { d, class: 'lc-base' }, cord);
  el('path', { d, class: 'lc-fleck' }, cord);
  el('path', { d, class: 'lc-pile' }, cord);

  const nails = [nailA, nailB].map(({ x, y }) => {
    const g = el('g', { class: 'lc-nail' }, svg);
    el('circle', { cx: x, cy: y, r: 6.2, fill: 'url(#lc-steel)', stroke: 'rgba(45,52,58,.55)', 'stroke-width': 0.7 }, g);
    el('circle', { cx: x, cy: y, r: 3.6, fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 0.6 }, g);
    el('circle', { cx: x - 1.9, cy: y - 2, r: 1.3, fill: 'rgba(255,255,255,.9)' }, g);
    el('circle', { class: 'lc-glint', cx: x, cy: y, r: 11, fill: 'url(#lc-glint)' }, g);
    return g;
  });

  // The aglet that leads the cord, with its own glint for "still waiting".
  const tip = el('g', { class: 'lc-tip' }, svg);
  el('circle', { class: 'lc-tip-glint', cx: 0, cy: 0, r: 10, fill: 'url(#lc-glint)' }, tip);
  el('rect', { x: -9, y: -2.6, width: 10, height: 5.2, rx: 1.6, fill: 'url(#lc-steel)', stroke: 'rgba(45,52,58,.5)', 'stroke-width': 0.5 }, tip);
  el('line', { x1: -6.4, y1: -2.4, x2: -6.4, y2: 2.4, stroke: 'rgba(40,46,52,.35)', 'stroke-width': 0.6 }, tip);
  el('line', { x1: -3.6, y1: -2.4, x2: -3.6, y2: 2.4, stroke: 'rgba(40,46,52,.35)', 'stroke-width': 0.6 }, tip);

  container.appendChild(svg);

  const length = reveal.getTotalLength() || 700;
  const nailAAt = 120; // roughly where the cord crosses the first nail
  reveal.setAttribute('stroke-dasharray', `${length} ${length + 40}`);

  let shown = 0; // fraction of the cord drawn on screen
  let target = 0; // fraction it is heading for
  let lastArrival = performance.now();
  let frame = 0;
  let onDone = null;
  let tappedA = false;

  function tap(nail) {
    nail.classList.remove('tap');
    // Restart the animation even if it played a moment ago.
    void nail.getBoundingClientRect();
    nail.classList.add('tap');
  }

  function draw() {
    const drawn = shown * length;
    reveal.setAttribute('stroke-dasharray', `${Math.max(drawn, 0.001)} ${length + 40}`);
    const at = Math.min(Math.max(drawn, 0.5), length - 0.5);
    const p = reveal.getPointAtLength(at);
    const q = reveal.getPointAtLength(Math.max(at - 2, 0));
    const angle = (Math.atan2(p.y - q.y, p.x - q.x) * 180) / Math.PI;
    tip.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${angle.toFixed(1)})`);
    tip.style.opacity = shown > 0.004 ? '1' : '0';
    if (!tappedA && drawn >= nailAAt) {
      tappedA = true;
      if (!reducedMotion) tap(nails[0]);
    }
  }

  let lastFrame = 0;
  function tick(now) {
    frame = 0;
    // Ease toward the target by time, not by frame, so a slow device (busy
    // unpacking the model) draws at the same pace: quick enough to keep up
    // with the download, slow enough that a jump reads as the cord being
    // pulled. The last stretch, once the scene is ready, takes about half a
    // second whatever the frame rate.
    const dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.25) : 1 / 60;
    lastFrame = now;
    const gap = target - shown;
    let step = gap * (1 - Math.exp(-dt * 7));
    if (onDone) step = Math.max(step, Math.min(gap, dt * 1.6));
    shown = reducedMotion || Math.abs(gap) < 0.002 ? target : shown + step;
    draw();
    const waiting = now - lastArrival > 900 && shown < 1;
    tip.classList.toggle('waiting', waiting && !reducedMotion);
    if (shown >= 1 && onDone) {
      const done = onDone;
      onDone = null;
      if (!reducedMotion) tap(nails[1]);
      setTimeout(done, reducedMotion ? 0 : 380);
      return;
    }
    if (shown !== target || waiting || onDone) frame = requestAnimationFrame(tick);
    else lastFrame = 0;
  }

  function wake() {
    if (!frame) {
      lastFrame = 0;
      frame = requestAnimationFrame(tick);
    }
  }

  return {
    // Start a fresh cord for a new scene.
    reset() {
      shown = 0;
      target = 0;
      tappedA = false;
      onDone = null;
      lastArrival = performance.now();
      svg.classList.remove('failed');
      nails.forEach((n) => n.classList.remove('tap'));
      draw();
      wake();
    },
    // Bytes arrived; total may be 0 while it isn't known yet.
    progress(loaded, total) {
      lastArrival = performance.now();
      if (total > 0) target = Math.max(target, Math.min(loaded / total, 1) * DOWNLOAD_SHARE);
      wake();
    },
    // The scene is ready: draw the last stretch to the second nail, then
    // resolve once it has been tapped.
    finish() {
      return new Promise((resolve) => {
        target = 1;
        onDone = resolve;
        wake();
      });
    },
    // Loading failed: the cord stays where it got to, quietened.
    fail() {
      svg.classList.add('failed');
      tip.classList.remove('waiting');
    },
  };
}
