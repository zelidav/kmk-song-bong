/* The torn paper edge under the header, from jeromebaker.com js/header.js: seeded by the page, so every page tears its own way. */
(() => {
  const head = document.querySelector('.topbar');
  if (!head) return;
  const W = 3000, H = 40, N = 600; // drawn at real pixel size, 5px per step, wide enough for big screens
  const tearSvg = (salt, color) => {
    // a small seeded random: the same page always tears the same way, every page and every layer differently
    let seed = 2166136261;
    for (const ch of location.pathname.replace(/index\.html$/, '') + '|' + salt) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
    const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822507); seed = Math.imul(seed ^ (seed >>> 13), 3266489909); return ((seed ^= seed >>> 16) >>> 0) / 4294967296; };
    // midpoint displacement: long rolling swells, smaller jags riding on them
    const fractal = (amp, rough) => {
      // built on a power-of-two grid (so every midpoint has both neighbors), then sampled at the N steps
      const M = 1024, g = new Array(M + 1);
      g[0] = (rnd() - .5) * amp; g[M] = (rnd() - .5) * amp;
      for (let step = M, a = amp; step > 1; step /= 2, a *= rough) {
        const h = step / 2;
        for (let i = h; i < M; i += step) g[i] = (g[i - h] + g[i + h]) / 2 + (rnd() - .5) * a;
      }
      return Array.from({ length: N + 1 }, (_, i) => { const x = i * M / N, k = Math.floor(x), f = x - k; return g[k] + ((g[Math.min(M, k + 1)] - g[k]) * f); });
    };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    // each layer tears on its own: its own rolling swells, its own mid-size jags, its own sharp teeth. The swells
    // and jags are seeded by the page (stable per page, different across pages); the finest teeth shift a little
    // on every visit.
    const tearLine = (mid, swellAmp, jagAmp, teeth) => {
      const waves = [[520, 900, 1], [180, 320, .56], [60, 120, .28]].map(([lo, hi, k]) => [lo + rnd() * (hi - lo), rnd() * 6.28, swellAmp * k * (.7 + rnd() * .6)]);
      const jag = fractal(jagAmp, .55);
      return Array.from({ length: N + 1 }, (_, i) => mid + jag[i]
        + waves.reduce((y, [per, ph, amp]) => y + amp * Math.sin((i * W / N) / per * 6.28 + ph), 0)
        + (Math.random() - .5) * teeth);
    };
    // the white paper underneath, torn at the bottom
    const paper = tearLine(H * .64, 6, 9, 3.2).map((y) => clamp(y, 14, H - 4));
    // the blue print on top, torn its own way, always leaving at least a sliver of the white showing
    const ink = tearLine(H * .3, 5, 8, 2.6).map((y, i) => clamp(y, 2, paper[i] - 2.5));
    const line = (ys) => {
      let d = `M0 -2 H${W}`;
      for (let i = N; i >= 0; i--) d += ` L${(i * W / N).toFixed(1)} ${ys[i].toFixed(1)}`;
      return d + ' Z';
    };
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<path d="${line(paper)}" fill="#FFFFFF"/>` +                     // the white paper
      `<path d="${line(paper.map((y) => y - .8))}" fill="#E9E6DF"/>` +   // a hair of shade on the paper's torn lip
      `<path d="${line(paper.map((y) => y - 1.6))}" fill="#FFFFFF"/>` +
      `<path d="${line(ink)}" fill="${color}"/></svg>`;               // the printed color, torn short of it
  };
  const tear = (el, salt) => {
    const edge = document.createElement('div');
    edge.className = 'hdr-tear';
    edge.setAttribute('aria-hidden', 'true');
    const color = getComputedStyle(el).backgroundColor || '#2A3B8E';
    edge.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(tearSvg(salt, color))}")`;
    el.append(edge);
    // a soft shadow under the paper (the halftone dot filter broke into dotted lines along a thin edge)
    edge.style.filter = 'drop-shadow(0 3px 2px rgba(10,10,10,.35))';
  };
  tear(head, 'menu');
})();
