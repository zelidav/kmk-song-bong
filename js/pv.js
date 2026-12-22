/* /progress and /internal: one GA4 page view and nothing else.
   These pages hold an access key, so no third-party script runs on them: the page view is sent
   as a plain beacon to GA4's collect endpoint. Skipped for Global Privacy Control and Do Not Track,
   the same rule as the landing page. */
(function () {
  var GA_ID = 'G-0XBD57ESG6';
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  function rnd() { return Math.floor(Math.random() * 2147483647); }
  var cid;
  try {
    cid = localStorage.getItem('kmk-cid');
    if (!cid) { cid = rnd() + '.' + Math.floor(Date.now() / 1000); localStorage.setItem('kmk-cid', cid); }
  } catch (e) { cid = rnd() + '.' + Math.floor(Date.now() / 1000); }
  var q = new URLSearchParams({
    v: '2', tid: GA_ID, cid: cid, sid: String(Math.floor(Date.now() / 1000)), sct: '1', seg: '1', _s: '1', _p: String(rnd()),
    en: 'page_view', dl: location.origin + location.pathname, dt: document.title,
    ul: (navigator.language || 'en-us').toLowerCase(), sr: screen.width + 'x' + screen.height
  });
  var url = 'https://www.google-analytics.com/g/collect?' + q.toString();
  if (!(navigator.sendBeacon && navigator.sendBeacon(url))) { new Image().src = url; }
})();
