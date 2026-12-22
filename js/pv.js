/* /progress and /internal: a GA4 page view and nothing else. Same loader rule as the landing page:
   skipped for Global Privacy Control and Do Not Track. */
(function () {
  var GA_ID = 'G-0XBD57ESG6';
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('js', new Date());
  gtag('config', GA_ID);
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
  document.head.appendChild(s);
})();
