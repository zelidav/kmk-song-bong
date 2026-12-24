/* The holo cloth (js/holo/holo.js, vendored from the Jerome Baker site; MIT, see js/holo/HOLOCLOTH-LICENSE.txt) on any [data-holo] box.
   The picture inside the box stays as it is when there is no WebGL2, on weak devices, with reduced motion, or with ?holo=0. */
(() => {
  const hosts = [...document.querySelectorAll('[data-holo]')];
  if (!hosts.length || new URLSearchParams(location.search).get('holo') === '0') return;
  const weak = (navigator.connection && navigator.connection.saveData) || (navigator.deviceMemory && navigator.deviceMemory < 3) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency < 4);
  if (weak || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const here = document.currentScript.src.split('?')[0].replace(/holo-kmk\.js$/, '');
  const phone = innerWidth < 768;
  let lib = null;
  const load = () => lib || (lib = import(here + 'holo/holo.js').then(() => window.JBHolo));
  const live = new Map();
  const start = async (el) => {
    live.set(el, true);
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) return;
    const lose = probe.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    let mount;
    try { ({ mountHoloCloth: mount } = await load()); } catch (e) { return; }
    const stage = document.createElement('div'); stage.className = 'holo-stage';
    const hint = document.createElement('p'); hint.className = 'holo-hint'; hint.textContent = el.dataset.hint || 'Grab it. Double-tap to crumple.';
    el.append(stage, hint);
    const off = () => { try { live.get(el).dispose(); } catch (e) { /* never mounted */ } stage.remove(); hint.remove(); el.classList.remove('holo-live'); live.set(el, 'off'); };
    const bail = setTimeout(off, 8000);
    try {
      live.set(el, mount(stage, {
        preset: el.dataset.preset || 'jb-sticker', clothImage: new URL(el.dataset.holo, location.href).href, dieCut: true,
        transparentBg: true, pokeOnEnter: true, crumpleOnDoubleTap: true, snapBack: 3500,
        performance: phone ? 'Low' : 'High', touchAction: phone ? 'pan-y' : undefined,
        onReady: () => { clearTimeout(bail); el.classList.add('holo-live'); stage.classList.add('on'); setTimeout(() => { hint.style.opacity = '0'; }, 5000); },
      }));
    } catch (e) { clearTimeout(bail); off(); }
  };
  const engaged = new Promise((go) => ['pointermove', 'pointerdown', 'touchstart', 'scroll', 'keydown', 'wheel'].forEach((ev) => addEventListener(ev, go, { once: true, passive: true })));
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const h = live.get(e.target);
    if (e.isIntersecting && !h) engaged.then(() => { if (!live.get(e.target)) start(e.target); });
    else if (h && h.pause) e.isIntersecting ? h.resume() : h.pause();
  }), { rootMargin: '300px 0px' });
  hosts.forEach((h) => io.observe(h));
  document.addEventListener('visibilitychange', () => live.forEach((h) => { if (h && h.pause) document.hidden ? h.pause() : h.resume(); }));
})();
