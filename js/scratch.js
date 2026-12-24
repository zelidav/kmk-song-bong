/* The scratch-off card mockup: a silver coat drawn on a canvas over the code, rubbed off with a finger or the mouse.
   The code is a sample. The button under the card reveals it without scratching. */
(() => {
  document.querySelectorAll('[data-scratch]').forEach((card) => {
    const panel = card.querySelector('.scard-panel'), cv = card.querySelector('canvas'), btn = card.querySelector('.scard-btn');
    if (!panel || !cv) return;
    const ctx = cv.getContext('2d');
    let done = false, down = false, last = null, moves = 0;
    const paint = () => {
      const r = panel.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
      ctx.setTransform(d, 0, 0, d, 0, 0);
      const g = ctx.createLinearGradient(0, 0, r.width, r.height);
      g.addColorStop(0, '#C9CCD1'); g.addColorStop(.5, '#EDEEF0'); g.addColorStop(1, '#A9ADB4');
      ctx.fillStyle = g; ctx.fillRect(0, 0, r.width, r.height);
      ctx.fillStyle = 'rgba(10,10,10,.16)';
      for (let y = 4; y < r.height; y += 7) for (let x = (y / 7 % 2) * 3.5 + 3; x < r.width; x += 7) { ctx.beginPath(); ctx.arc(x, y, 1.3, 0, 6.3); ctx.fill(); }
      ctx.fillStyle = '#0A0A0A'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.max(18, Math.min(34, r.width / 11))}px Montserrat, Helvetica, Arial, sans-serif`;
      ctx.fillText('SCRATCH HERE', r.width / 2, r.height / 2);
    };
    const reveal = () => { done = true; cv.style.opacity = '0'; card.classList.add('open'); if (btn) btn.hidden = true; };
    const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const rub = (e) => {
      if (!down || done) return;
      const p = at(e);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 34; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(...(last || p)); ctx.lineTo(...p); ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
      last = p;
      if (++moves % 12 === 0) {
        const a = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let clear = 0, n = 0;
        for (let i = 3; i < a.length; i += 64) { n++; if (a[i] < 40) clear++; }
        if (clear / n > .5) reveal();
      }
    };
    cv.addEventListener('pointerdown', (e) => { down = true; last = null; cv.setPointerCapture(e.pointerId); rub(e); });
    cv.addEventListener('pointermove', rub);
    ['pointerup', 'pointercancel'].forEach((t) => cv.addEventListener(t, () => { down = false; last = null; }));
    if (btn) btn.addEventListener('click', reveal);
    const start = () => { if (!done) paint(); };
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(start);
    let w = 0; new ResizeObserver(() => { const n = panel.clientWidth; if (n !== w) { w = n; start(); } }).observe(panel);
  });
})();
