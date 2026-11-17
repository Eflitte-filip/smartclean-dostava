/* SmartClean Dostava — tema pred prvim izrisom (CSP: le 'self'). Izbira v meniju, sicer kot telefon. */
(function () {
  try {
    var t = localStorage.getItem('sc-dostava-tema');
    if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'dark' ? '#0a0a0a' : '#ffffff');
  } catch (e) {}
})();
