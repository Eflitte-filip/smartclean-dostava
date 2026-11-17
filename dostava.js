/* SmartClean Dostava — voznikova aplikacija (dostava.smartclean.si)
   ─────────────────────────────────────────────────────────────────
   Postaje dneva iz koledarja voženj v portalu (Spremni listi → Dostave), zemljevid s postajami, potjo
   in položajem telefona (GPS), potrditev dostave. Voznik ne bere tabel neposredno: vse gre prek klicev
   dostava_dan, dostava_potrdi in dostava_lokacija (pravica »Dostava« v Uporabnikih; osebje jo ima po vlogi).

   Zemljevid: MapLibre + OpenFreeMap (svetla / temna karta). Lokacije strank: iz naslova (OpenStreetMap
   Nominatim, enkrat na naslov, shrani se v bazo) ali voznik stranko postavi na svoj položaj. Pot po
   cestah: OSRM. Navigacija: Google Maps, Apple Zemljevidi ali Waze (izbira v meniju).
   Položaj telefona ostane na telefonu (le za piko na zemljevidu, razdalje in začetek poti).
   Brez povezave: potrditev se shrani na telefonu in pošlje, ko je povezava spet tu (s časom potrditve). */
(function () {
  'use strict';
  var DS_VER = '1.0';
  var cfg = window.SC_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var LS = {
    beri: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    pisi: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var NI_DOSTOPA = 'Ta račun nima dostopa do dostav.';

  /* ══════════ POVEZAVA ══════════ trak pod zgornjo vrstico (kot portal) */
  var POV = { stanje: 'ok', cakaj: 2000, ura: null, tik: null, do: 0, el: null, merim: false };
  var _izvFetch = window.fetch.bind(window);
  function povFetch(vir, opt) {
    return _izvFetch(vir, opt).then(function (r) { if (POV.stanje === 'ni' || POV.stanje === 'povezujem') povNazaj(); return r; },
      function (e) { if (!(e && e.name === 'AbortError')) povNapaka(); throw e; });
  }
  function povNapaka() { if (navigator.onLine === false) povIzpad(); else povMeri(); }
  async function povMeri() {
    if (POV.merim || POV.stanje !== 'ok') return;
    POV.merim = true; var ok = await povPreveri(10000); POV.merim = false;
    if (!ok) povIzpad();
  }
  function povTrak() {
    if (!POV.el) {
      POV.el = document.createElement('div'); POV.el.className = 'pov-trak'; POV.el.setAttribute('role', 'status'); POV.el.setAttribute('aria-live', 'polite');
      POV.el.innerHTML = '<span class="pov-t"></span><button type="button" class="pov-zdaj">Poskusi zdaj</button>';
      POV.el.querySelector('.pov-zdaj').addEventListener('click', function () { povPoskus(); });
    }
    var glava = [document.querySelector('#app .topbar'), document.querySelector('#auth .auth-top')].filter(function (h) { return h && h.getClientRects().length > 0; })[0];
    if (glava && POV.el.parentNode !== glava) { if (POV.el.parentNode) POV.el.parentNode.classList.remove('z-pov'); glava.appendChild(POV.el); glava.classList.add('z-pov'); }
    return POV.el;
  }
  function povRisi() {
    var el = povTrak(), t = el.querySelector('.pov-t'), z = el.querySelector('.pov-zdaj');
    el.dataset.st = POV.stanje;
    document.documentElement.classList.toggle('pov-vidno', POV.stanje !== 'ok');
    if (POV.stanje === 'ok') { el.classList.remove('show'); return; }
    el.classList.add('show');
    if (POV.stanje === 'spet') { t.textContent = 'Spet povezano'; z.hidden = true; }
    else if (POV.stanje === 'povezujem') { t.textContent = 'Povezujem …'; z.hidden = true; }
    else { t.textContent = 'Ni povezave'; z.hidden = false; }
  }
  function povIzpad() { if (POV.stanje === 'ni' || POV.stanje === 'povezujem') return; POV.stanje = 'ni'; POV.cakaj = 2000; povNacrtuj(); }
  function povNacrtuj() { clearTimeout(POV.ura); POV.ura = setTimeout(povPoskus, POV.cakaj); povRisi(); }
  async function povPreveri(rok) {
    if (!cfg.url) return navigator.onLine !== false;
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, rok || 6000);
    try { var r = await _izvFetch(cfg.url + '/auth/v1/health', { headers: { apikey: cfg.key }, cache: 'no-store', signal: ctl.signal }); return r.status < 500; }
    catch (e) { return false; } finally { clearTimeout(t); }
  }
  async function povPoskus() {
    if (POV.stanje === 'ok' || POV.stanje === 'spet') return;
    clearTimeout(POV.ura); POV.stanje = 'povezujem'; povRisi();
    var ok = await povPreveri();
    if (POV.stanje !== 'povezujem') return;
    if (ok) { povNazaj(); return; }
    POV.stanje = 'ni'; POV.cakaj = Math.min(30000, POV.cakaj * 2); povNacrtuj();
  }
  function povNazaj() {
    if (POV.stanje === 'ok' || POV.stanje === 'spet') return;
    clearTimeout(POV.ura); POV.stanje = 'spet'; povRisi();
    setTimeout(function () { if (POV.stanje === 'spet') { POV.stanje = 'ok'; povRisi(); } }, 1800);
    if (JAZ) { posljiCakajoce().then(function () { nalozi(true); }); }
  }
  window.addEventListener('offline', povIzpad);
  window.addEventListener('online', function () { if (POV.stanje === 'ni') povPoskus(); else if (JAZ) posljiCakajoce().then(function () { nalozi(true); }); });

  var sb = null;
  try {
    if (window.supabase && window.supabase.createClient && cfg.url) {
      sb = window.supabase.createClient(cfg.url, cfg.key, { global: { fetch: povFetch }, auth: { storageKey: 'sc-dostava-seja', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
    }
  } catch (e) { sb = null; }

  /* ══════════ POMOŽNE ══════════ */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function stevilo(n) { return Number(n || 0).toLocaleString('sl-SI'); }
  function sklon(n, e, d, m, v) { var x = n % 100; return stevilo(n) + ' ' + (x === 1 ? e : x === 2 ? d : (x === 3 || x === 4) ? m : v); }
  function sklonKosov(n) { return sklon(n, 'kos', 'kosa', 'kosi', 'kosov'); }
  function sklonListov(n) { return sklon(n, 'list', 'lista', 'listi', 'listov'); }
  function zacetnice(ime) { var d = String(ime || '').trim().split(/\s+/).filter(Boolean); return ((d[0] || '?').charAt(0) + (d.length > 1 ? d[d.length - 1].charAt(0) : '')).toUpperCase(); }
  function isoLokalno(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function danes() { return isoLokalno(new Date()); }
  function dodajDni(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoLokalno(d); }
  function ura(ts) { return ts ? new Date(ts).toLocaleTimeString('sl-SI', { hour: '2-digit', minute: '2-digit' }) : ''; }
  function danNaziv(iso) {
    var s = new Date(iso + 'T12:00:00').toLocaleDateString('sl-SI', { weekday: 'long', day: 'numeric', month: 'long' });
    var t = danes(), pred = iso === t ? 'Danes' : iso === dodajDni(t, 1) ? 'Jutri' : iso === dodajDni(t, -1) ? 'Včeraj' : '';
    return pred ? pred + ', ' + s.replace(/^[^,]+,\s*/, '') : s.charAt(0).toUpperCase() + s.slice(1);
  }
  function razdalja(a, b) {   // m (haversine)
    var R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
    var x = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  function km(m) { return m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m < 9950 ? (m / 1000).toFixed(1).replace('.', ',') : Math.round(m / 1000)) + ' km'; }
  function trajanje(s) { var m = Math.round(s / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'; }
  function jeOmrezna(e) { return !!(e && e.code === 'TIMEOUT') || /fetch|network|load failed|timeout|ni povezave|aborterror/i.test(String((e && (e.message || e.name)) || e || '')); }
  function zRokom(q, ms) {
    var ctl = new AbortController(), t = null;
    if (q && typeof q.abortSignal === 'function') q = q.abortSignal(ctl.signal);
    var rok = new Promise(function (r) { t = setTimeout(function () { ctl.abort(); r({ data: null, error: { message: 'Ni odgovora strežnika.', code: 'TIMEOUT' } }); }, ms || 20000); });
    return Promise.race([Promise.resolve(q), rok]).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }
  function napakaBesedilo(e) {
    var m = String((e && (e.message || e.error_description || e.details)) || e || '').trim(), k = String((e && e.code) || '');
    if (k === 'TIMEOUT') return 'Ni odgovora. Preveri povezavo in poskusi znova.';
    if (jeOmrezna(m)) return 'Ni povezave z internetom.';
    if (/jwt expired|invalid jwt|refresh token|not authenticated/i.test(m)) return 'Prijava je potekla.';
    if (k === '42501') return /[čšž]/i.test(m) ? m : 'Za to nimaš dovoljenja.';
    if (/[čšžČŠŽ]/.test(m) && m.length < 160 && !/[a-z]+_[a-z]+|[{}]/.test(m)) return m;
    return 'Nekaj je šlo narobe. Poskusi znova.';
  }
  var _toast = null, _toastUra = null;
  function toast(t, akcija) {
    if (!_toast) { _toast = document.createElement('div'); _toast.className = 'sc-toast'; _toast.setAttribute('role', 'status'); _toast.setAttribute('aria-live', 'polite'); document.body.appendChild(_toast); }
    _toast.textContent = t; _toast._n = (_toast._n || 0) + 1;
    _toast.classList.toggle('z-akcijo', !!akcija);
    if (akcija) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'sc-toast-akc'; b.textContent = akcija.besedilo;
      b.addEventListener('click', function () { toastSkrij(); try { akcija.ob(); } catch (e) {} });
      _toast.appendChild(b);
    }
    requestAnimationFrame(function () { _toast.classList.add('show'); });
    clearTimeout(_toastUra); _toastUra = setTimeout(toastSkrij, akcija ? 6000 : 3200);
  }
  function toastSkrij() {
    if (!_toast) return;
    var n = _toast._n; _toast.classList.remove('show');
    setTimeout(function () { if (_toast._n !== n || _toast.classList.contains('show')) return; _toast.classList.remove('z-akcijo'); var b = _toast.querySelector('.sc-toast-akc'); if (b) b.remove(); }, 260);
  }
  function modal(opts, vnos) {
    return new Promise(function (resolve) {
      var back = document.createElement('div'); back.className = 'sc-modal-back';
      back.innerHTML = '<div class="sc-modal" role="dialog" aria-modal="true"><h4></h4><p></p>' + (vnos ? '<textarea class="sc-modal-input dsa-modal-vnos" rows="3" maxlength="500"></textarea>' : '') +
        '<div class="sc-modal-acts"><button type="button" class="sc-modal-btn ghost" data-no></button><button type="button" class="sc-modal-btn ' + (opts.nevarno ? 'danger' : 'primary') + '" data-yes></button></div></div>';
      back.querySelector('h4').textContent = opts.naslov || '';
      var p = back.querySelector('p'); if (opts.sporocilo) p.textContent = opts.sporocilo; else p.remove();
      var inp = back.querySelector('.sc-modal-input'); if (inp) inp.value = opts.privzeto || '';
      back.querySelector('[data-no]').textContent = opts.preklici || 'Prekliči';
      back.querySelector('[data-yes]').textContent = opts.potrdi || 'Potrdi';
      document.body.appendChild(back);
      requestAnimationFrame(function () { back.classList.add('show'); });
      var done = false, t0 = Date.now();
      function zgodaj() { return Date.now() - t0 < 350; }
      function zapri(v) { if (done) return; done = true; back.classList.remove('show'); document.removeEventListener('keydown', tipka); setTimeout(function () { back.remove(); }, 180); resolve(v); }
      function tipka(e) { if (e.key === 'Escape') zapri(vnos ? null : false); else if (e.key === 'Enter' && !vnos) { e.preventDefault(); zapri(true); } }
      back.querySelector('[data-no]').addEventListener('click', function () { if (!zgodaj()) zapri(vnos ? null : false); });
      back.querySelector('[data-yes]').addEventListener('click', function () { if (!zgodaj()) zapri(vnos ? inp.value : true); });
      back.addEventListener('click', function (e) { if (e.target === back && !zgodaj()) zapri(vnos ? null : false); });
      document.addEventListener('keydown', tipka);
      setTimeout(function () { if (inp) inp.focus(); else back.querySelector('[data-yes]').focus(); }, 60);
    });
  }
  function modalOdprt() { return !!document.querySelector('.sc-modal-back'); }

  // ── tema (karta sledi) ──
  function temaJe() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
  function temaNastavi(t) {
    document.documentElement.setAttribute('data-theme', t);
    try { localStorage.setItem('sc-dostava-tema', t); } catch (e) {}
    var mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.setAttribute('content', t === 'dark' ? '#0a0a0a' : '#ffffff');
    kartaSlog();
  }
  try {   // brez izbire v meniju tema sledi telefonu
    var mq = matchMedia('(prefers-color-scheme: dark)');
    var obMq = function () { var izb = null; try { izb = localStorage.getItem('sc-dostava-tema'); } catch (e) {} if (izb !== 'light' && izb !== 'dark') { document.documentElement.setAttribute('data-theme', mq.matches ? 'dark' : 'light'); kartaSlog(); } };
    if (mq.addEventListener) mq.addEventListener('change', obMq); else if (mq.addListener) mq.addListener(obMq);
  } catch (e) {}

  /* ══════════ STANJE ══════════ */
  var JAZ = null;   // { uid, email, ime }
  var DS = { dan: danes(), postaje: null, napaka: '', izbrana: null, gen: 0, nalagam: false, nalozeno: 0, ostanek: null };
  var NAV = { google: 'Google Maps', apple: 'Apple Zemljevidi', waze: 'Waze' };
  function navIzbira() { var n = LS.beri('sc-dostava-nav', 'google'); return NAV[n] ? n : 'google'; }

  /* ══════════ PRIJAVA ══════════ */
  function pokazi(kaj) {
    $('auth').hidden = kaj === 'app';
    $('app').hidden = kaj !== 'app';
    if (kaj !== 'app') { zapriMeni(); gpsUstavi(); }
    if (POV.stanje !== 'ok') povRisi();
  }
  function prijavaPokazi(msg) {
    JAZ = null; pokazi('prijava');
    $('prijavaMsg').textContent = msg || '';
    setTimeout(function () { ($('email').value ? $('geslo') : $('email')).focus(); }, 60);
  }
  async function prijava(e) {
    e.preventDefault();
    var em = $('email').value.trim(), pw = $('geslo').value, btn = $('prijavaBtn'), m = $('prijavaMsg');
    if (!em || !pw) { m.textContent = 'Vpiši e-poštni naslov in geslo.'; return; }
    if (!sb) { m.textContent = 'Ni povezave z internetom.'; return; }
    btn.disabled = true; btn.textContent = 'Prijavljam …'; m.textContent = '';
    try {
      var r = await zRokom(sb.auth.signInWithPassword({ email: em, password: pw }));
      if (r.error) throw r.error;
      $('geslo').value = '';
      await vstopi(r.data.session);
    } catch (er) {
      m.textContent = /invalid login|invalid_grant|credentials/i.test((er && er.message) || '') ? 'Napačen e-poštni naslov ali geslo.' : napakaBesedilo(er);
    } finally { btn.disabled = false; btn.textContent = 'Prijavi se'; }
  }
  async function vstopi(seja) {
    JAZ = { uid: seja.user.id, email: seja.user.email || '', ime: LS.beri('sc-dostava-ime', '') || seja.user.email || '' };
    risiJaz(); pokazi('app');
    kartaZacni();
    var zad = LS.beri('sc-dostava-zadnje', null);   // zadnji naloženi dan (tudi brez povezave)
    if (zad && zad.uid === JAZ.uid && zad.dan === DS.dan && Array.isArray(zad.postaje)) { DS.postaje = zad.postaje; DS.nalozeno = zad.cas || 0; uporabiCakajoce(); risi(); }
    else risi();
    await posljiCakajoce();
    await nalozi();
    gpsZacni();
  }
  async function odjava() {
    var c = cakajoce(); if (c.length && !(await modal({ naslov: 'Odjava', sporocilo: sklon(c.length, 'potrditev še ni poslana', 'potrditvi še nista poslani', 'potrditve še niso poslane', 'potrditev še ni poslanih') + '.', potrdi: 'Odjavi', nevarno: true }))) return;
    LS.pisi('sc-dostava-cakajo', null); LS.pisi('sc-dostava-zadnje', null); LS.pisi('sc-dostava-ime', null);
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
    DS.postaje = null; DS.izbrana = null; kartaPocisti();
    prijavaPokazi();
  }
  function risiJaz() {
    if (!JAZ) return;
    var ime = String(JAZ.ime || '').trim();
    $('jazAv').textContent = zacetnice(ime);
    $('jazIme').textContent = ime.split(/\s+/)[0] || ime;
  }

  /* ══════════ MENI ══════════ */
  function zapriMeni() { var m = document.querySelector('.dk-meni'); if (m) m.remove(); var j = $('jaz'); if (j) j.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', meniZunaj, true); document.removeEventListener('keydown', meniTipka, true); }
  function meniTipka(e) { if (e.key === 'Escape') { e.stopPropagation(); zapriMeni(); } }
  function meniZunaj(e) { var m = document.querySelector('.dk-meni'); if (m && !m.contains(e.target) && !$('jaz').contains(e.target)) zapriMeni(); }
  function meni() {
    if (document.querySelector('.dk-meni')) { zapriMeni(); return; }
    var n = navIzbira();
    var m = document.createElement('div'); m.className = 'dk-meni dsa-meni'; m.setAttribute('role', 'menu');
    m.innerHTML = '<div class="dsa-meni-h">Navigacija</div>' + Object.keys(NAV).map(function (k) {
      return '<button type="button" role="menuitemradio" aria-checked="' + (k === n) + '" data-nav="' + k + '"><span>' + esc(NAV[k]) + '</span>' + (k === n ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '') + '</button>';
    }).join('') + '<div class="dsa-meni-crta"></div>' +
      '<button type="button" role="menuitem" data-a="osvezi">Osveži</button>' +
      '<button type="button" role="menuitem" data-a="tema">' + (temaJe() === 'dark' ? 'Svetla tema' : 'Temna tema') + '</button>' +
      '<button type="button" role="menuitem" data-a="odjava" class="danger">Odjava</button>' +
      '<div class="dsa-meni-ver">' + esc((JAZ && JAZ.email) || '') + ' · ' + DS_VER + '</div>';
    document.body.appendChild(m);
    var r = $('jaz').getBoundingClientRect();
    m.style.position = 'fixed'; m.style.top = (r.bottom + 6) + 'px';
    m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, document.documentElement.clientWidth - m.offsetWidth - 8)) + 'px';
    $('jaz').setAttribute('aria-expanded', 'true');
    m.querySelectorAll('[data-nav]').forEach(function (b) { b.addEventListener('click', function () { zapriMeni(); LS.pisi('sc-dostava-nav', b.dataset.nav); risi(); }); });
    m.querySelectorAll('[data-a]').forEach(function (b) {
      b.addEventListener('click', function () {
        zapriMeni();
        if (b.dataset.a === 'osvezi') { posljiCakajoce().then(function () { nalozi(); }); }
        else if (b.dataset.a === 'tema') temaNastavi(temaJe() === 'dark' ? 'light' : 'dark');
        else if (b.dataset.a === 'odjava') odjava();
      });
    });
    setTimeout(function () { document.addEventListener('pointerdown', meniZunaj, true); document.addEventListener('keydown', meniTipka, true); }, 0);
  }

  /* ══════════ POSTAJE DNEVA ══════════ */
  async function nalozi(tiho) {
    if (!JAZ || !sb) return;
    var g = ++DS.gen, dan = DS.dan;
    DS.nalagam = true; if (!tiho) risiGlavo();
    var r;
    try { r = await zRokom(sb.rpc('dostava_dan', { p_dan: dan })); } catch (e) { r = { error: e }; }
    if (g !== DS.gen) return;
    DS.nalagam = false;
    if (r.error) {
      if (r.error.code === '42501') { try { await sb.auth.signOut({ scope: 'local' }); } catch (e) {} prijavaPokazi(NI_DOSTOPA); return; }
      if (/jwt|refresh token|not authenticated/i.test(r.error.message || '')) { prijavaPokazi('Prijava je potekla.'); return; }
      DS.napaka = napakaBesedilo(r.error); risi(); return;
    }
    var d = r.data || {};
    DS.napaka = '';
    if (d.ime && JAZ) { JAZ.ime = d.ime; LS.pisi('sc-dostava-ime', d.ime); risiJaz(); }
    var podpis = JSON.stringify(d.postaje || []) + '|' + JSON.stringify(cakajoce());
    DS.nalozeno = Date.now();
    if (tiho && DS.postaje && podpis === DS._podpis) return;
    DS._podpis = podpis;
    DS.postaje = uredi(d.postaje || []);
    if (dan === danes()) LS.pisi('sc-dostava-zadnje', { uid: JAZ.uid, dan: dan, postaje: DS.postaje, cas: DS.nalozeno });
    uporabiCakajoce();
    if (DS.izbrana && !postaja(DS.izbrana)) DS.izbrana = null;
    if (!DS.izbrana && !DS._rocno) DS.izbrana = (naslednja() || {}).org || null;
    risi(); kartaPostaje(!DS._prilagojeno); DS._prilagojeno = true;
    poisciLokacije();
  }
  function uredi(ps) {
    return ps.sort(function (a, b) { return (a.ura || '99').localeCompare(b.ura || '99') || String(a.ime).localeCompare(String(b.ime), 'sl', { sensitivity: 'base' }); });
  }
  function postaja(org) { return (DS.postaje || []).filter(function (p) { return p.org === org; })[0] || null; }
  function dostavljena(p) { return !!p.opravljeno_at; }
  function naslednja() { return (DS.postaje || []).filter(function (p) { return !dostavljena(p); })[0] || null; }
  function lahkoPotrdi() { var t = danes(); return DS.dan <= t && DS.dan >= dodajDni(t, -14); }
  function naDan(iso) {
    if (iso === DS.dan) return;
    DS.dan = iso; DS.postaje = null; DS.izbrana = null; DS._rocno = false; DS._prilagojeno = false; DS.napaka = ''; DS.ostanek = null;
    var zad = LS.beri('sc-dostava-zadnje', null);
    if (zad && JAZ && zad.uid === JAZ.uid && zad.dan === iso && Array.isArray(zad.postaje)) { DS.postaje = zad.postaje; uporabiCakajoce(); DS.izbrana = (naslednja() || {}).org || null; }
    risi(); kartaPostaje(true);
    if (iso === danes()) gpsZacni(); else gpsUstavi();
    nalozi();
  }

  function navUrl(p) {
    var n = navIzbira(), ima = p.lat != null && p.lon != null;
    var cilj = ima ? (+p.lat).toFixed(6) + ',' + (+p.lon).toFixed(6) : encodeURIComponent(p.naslov || p.ime);
    if (n === 'apple') return 'https://maps.apple.com/?daddr=' + cilj + '&dirflg=d';
    if (n === 'waze') return 'https://waze.com/ul?' + (ima ? 'll=' : 'q=') + cilj + '&navigate=yes';
    return 'https://www.google.com/maps/dir/?api=1&destination=' + cilj + '&travelmode=driving';
  }
  function risiGlavo() {
    $('danIme').textContent = danNaziv(DS.dan);
    $('danDanes').hidden = DS.dan === danes();
    var ps = DS.postaje, pod = '';
    if (DS.napaka && !ps) pod = DS.napaka;
    else if (!ps) pod = '';
    else if (!ps.length) pod = 'Ni voženj';
    else {
      var opr = ps.filter(dostavljena).length;
      pod = opr === ps.length ? 'Vse dostavljeno · ' + ps.length : opr + ' / ' + ps.length + ' dostavljeno';
      if (DS.ostanek && opr < ps.length) pod += ' · ' + km(DS.ostanek.m) + ' · ' + trajanje(DS.ostanek.s);
    }
    $('danPod').textContent = pod;
    $('danPod').classList.toggle('dsa-napaka', !!(DS.napaka && !ps));
  }
  function risi() {
    risiGlavo();
    var box = $('postaje'), ps = DS.postaje;
    if (!ps) { box.innerHTML = DS.napaka ? '' : '<div class="sc-load" aria-hidden="true"><span class="sc-load-line"></span></div>'; return; }
    if (!ps.length) { box.innerHTML = ''; return; }
    var nasl = naslednja(), jaz = DS.dan === danes() && GPS.pos ? GPS.pos : null, smePotrditi = lahkoPotrdi();
    box.innerHTML = ps.map(function (p, i) {
      var opr = dostavljena(p), izbr = p.org === DS.izbrana, ima = p.lat != null && p.lon != null;
      var listi = p.listi || [], kosov = listi.reduce(function (s, l) { return s + (l.kosov || 0); }, 0);
      var meta = opr ? esc('Dostavljeno ' + ura(p.opravljeno_at) + (p.opravil && (!JAZ || p.opravil !== JAZ.ime) ? ' · ' + p.opravil : '') + (p.caka ? ' · čaka na povezavo' : ''))
        : [listi.length ? esc(sklonListov(listi.length) + ' · ' + sklonKosov(kosov)) : '', ima ? '<span class="dsa-raz" data-raz="' + esc(p.org) + '">' + (jaz ? km(razdalja(jaz, p)) : '') + '</span>' : ''].filter(Boolean).join('<span class="dsa-pika"> · </span>');
      var det = '';
      if (izbr) {
        det = '<div class="dsa-stop-det">' +
          (p.opomba_voznje ? '<p class="dsa-opomba">' + esc(p.opomba_voznje) + '</p>' : '') +
          (listi.length ? '<ul class="dsa-listi">' + listi.map(function (l) { return '<li><span>' + esc(l.st) + '</span><span>' + esc(sklonKosov(l.kosov || 0)) + '</span></li>'; }).join('') + '</ul>' : '') +
          (p.opomba ? '<p class="dsa-moja-opomba"><span>Opomba</span>' + esc(p.opomba) + '</p>' : '') +
          '<div class="dsa-akc">' +
            '<a class="dsa-gumb" href="' + esc(navUrl(p)) + '" target="_blank" rel="noopener">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 11.2L20.5 3.5l-7.7 17-1.9-7.4z"/></svg>Navigacija</a>' +
            (smePotrditi ? (opr ? '<button type="button" class="dsa-gumb" data-ni>Ni dostavljeno</button>'
              : '<button type="button" class="dsa-gumb dsa-glavni" data-potrdi><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Dostavljeno</button>') : '') +
          '</div>' +
          '<div class="dsa-akc2">' +
            (smePotrditi ? '<button type="button" class="link-btn" data-opomba>' + (p.opomba ? 'Uredi opombo' : 'Opomba') + '</button>' : '') +
            (DS.dan === danes() ? '<button type="button" class="link-btn" data-lokacija>' + (ima ? 'Popravi lokacijo' : 'Stranka je tukaj') + '</button>' : '') +
          '</div></div>';
      }
      return '<article class="dsa-stop' + (opr ? ' opr' : '') + (izbr ? ' izbr' : '') + (nasl && nasl.org === p.org ? ' nasl' : '') + '" data-org="' + esc(p.org) + '">' +
        '<button type="button" class="dsa-stop-glava" aria-expanded="' + izbr + '">' +
          '<span class="dsa-st" aria-hidden="true">' + (opr ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : (i + 1)) + '</span>' +
          '<span class="dsa-stop-t"><span class="dsa-stop-vrh"><span class="dsa-stop-ime">' + esc(p.ime) + '</span>' + (p.ura ? '<span class="dsa-stop-ura">' + esc(p.ura) + '</span>' : '') + '</span>' +
            (p.naslov ? '<span class="dsa-stop-nasl">' + esc(p.naslov) + '</span>' : '') +
            (meta ? '<span class="dsa-stop-meta">' + meta + '</span>' : '') + '</span>' +
        '</button>' + det + '</article>';
    }).join('');
    box.querySelectorAll('.dsa-stop-glava').forEach(function (b) {
      b.addEventListener('click', function () { var org = b.parentNode.dataset.org; izberi(DS.izbrana === org ? null : org, true); });
    });
    var g = function (s) { return box.querySelector('.dsa-stop.izbr ' + s); };
    if (g('[data-potrdi]')) g('[data-potrdi]').addEventListener('click', function () { potrdi(DS.izbrana, true); });
    if (g('[data-ni]')) g('[data-ni]').addEventListener('click', function () { potrdi(DS.izbrana, false); });
    if (g('[data-opomba]')) g('[data-opomba]').addEventListener('click', function () { opomba(DS.izbrana); });
    if (g('[data-lokacija]')) g('[data-lokacija]').addEventListener('click', function () { postaviLokacijo(DS.izbrana); });
    osveziRazdalje(); kartaOznake();
  }
  function izberi(org, rocno) {
    DS.izbrana = org; if (rocno) DS._rocno = true;
    risi();
    var p = org && postaja(org);
    if (p && p.lat != null) kartaNa(p);
    if (org && rocno === 'karta') { var el = document.querySelector('.dsa-stop[data-org="' + String(org).replace(/"/g, '') + '"]'); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }

  /* ── potrditev (brez povezave: na telefonu, pošlje se pozneje) ── */
  function cakajoce() { var c = LS.beri('sc-dostava-cakajo', []); return Array.isArray(c) && JAZ ? c.filter(function (x) { return x.uid === JAZ.uid; }) : []; }
  function uporabiCakajoce() {
    var c = cakajoce(); if (!c.length || !DS.postaje) return;
    c.forEach(function (x) {
      if (x.dan !== DS.dan) return; var p = postaja(x.org); if (!p) return;
      if (x.opravljeno) { p.opravljeno_at = p.opravljeno_at || x.cas; p.opravil = p.opravil || (JAZ && JAZ.ime); } else { p.opravljeno_at = null; p.opravil = null; }
      if (x.opomba != null) p.opomba = x.opomba || null;
      p.caka = true;
    });
  }
  function dodajCakajoco(x) {
    var c = LS.beri('sc-dostava-cakajo', []); if (!Array.isArray(c)) c = [];
    c = c.filter(function (y) { return !(y.uid === x.uid && y.dan === x.dan && y.org === x.org); });   // velja zadnja odločitev
    c.push(x); LS.pisi('sc-dostava-cakajo', c);
  }
  var _posiljam = null;
  function posljiCakajoce() {
    if (_posiljam) return _posiljam;
    _posiljam = (async function () {
      var c = LS.beri('sc-dostava-cakajo', []); if (!Array.isArray(c) || !c.length || !JAZ) return;
      for (var i = 0; i < c.length; i++) {
        var x = c[i]; if (x.uid !== JAZ.uid) continue;
        var r; try { r = await zRokom(sb.rpc('dostava_potrdi', { p_dan: x.dan, p_org: x.org, p_opravljeno: x.opravljeno, p_opomba: x.opomba == null ? null : x.opomba, p_cas: x.cas })); } catch (e) { r = { error: e }; }
        if (r.error && (jeOmrezna(r.error) || r.error.code === 'TIMEOUT')) return;   // še ni povezave: ostanejo
        var ost = LS.beri('sc-dostava-cakajo', []).filter(function (y) { return !(y.uid === x.uid && y.dan === x.dan && y.org === x.org && y.cas === x.cas); });
        LS.pisi('sc-dostava-cakajo', ost);
        if (r.error) toast(napakaBesedilo(r.error));
      }
    })().finally(function () { _posiljam = null; });
    return _posiljam;
  }
  async function potrdi(org, opravljeno, opombaBesedilo) {
    var p = postaja(org); if (!p || !JAZ) return;
    var zdaj = new Date().toISOString(), prej = { opravljeno_at: p.opravljeno_at, opravil: p.opravil, opomba: p.opomba, caka: p.caka };
    var x = { uid: JAZ.uid, dan: DS.dan, org: org, opravljeno: opravljeno, opomba: opombaBesedilo === undefined ? null : opombaBesedilo, cas: zdaj };
    if (opombaBesedilo === undefined) { p.opravljeno_at = opravljeno ? (p.opravljeno_at || zdaj) : null; p.opravil = opravljeno ? (p.opravil || JAZ.ime) : null; }
    else p.opomba = opombaBesedilo || null;
    var noviIzbor = opravljeno && opombaBesedilo === undefined && !prej.opravljeno_at;
    if (noviIzbor) { var n = naslednja(); DS.izbrana = n ? n.org : null; DS._rocno = false; }
    risi(); kartaPostaje(false);
    if (noviIzbor) { var nn = DS.izbrana && postaja(DS.izbrana); if (nn && nn.lat != null) kartaNa(nn); }
    var r; try { r = await zRokom(sb.rpc('dostava_potrdi', { p_dan: x.dan, p_org: org, p_opravljeno: opravljeno, p_opomba: x.opomba, p_cas: zdaj })); } catch (e) { r = { error: e }; }
    if (r.error) {
      if (jeOmrezna(r.error) || r.error.code === 'TIMEOUT') {
        dodajCakajoco(x); p.caka = true; risi();
        toast(opombaBesedilo !== undefined ? 'Opomba shranjena na telefonu' : (opravljeno ? p.ime + ' · dostavljeno, pošlje se ob povezavi' : p.ime + ' · preklicano, pošlje se ob povezavi'));
        return;
      }
      Object.assign(p, prej); risi(); kartaPostaje(false);
      toast(napakaBesedilo(r.error)); return;
    }
    var d = r.data || {}; p.opravljeno_at = d.opravljeno_at || null; p.opravil = d.opravil || null; p.opomba = d.opomba || null; p.caka = false;
    if (DS.dan === danes()) LS.pisi('sc-dostava-zadnje', { uid: JAZ.uid, dan: DS.dan, postaje: DS.postaje, cas: Date.now() });
    risi();
    if (opombaBesedilo !== undefined) toast('Opomba shranjena');
    else if (opravljeno && !prej.opravljeno_at) toast(p.ime + ' · dostavljeno', { besedilo: 'Razveljavi', ob: function () { DS.izbrana = org; potrdi(org, false); } });
  }
  async function opomba(org) {
    var p = postaja(org); if (!p) return;
    var t = await modal({ naslov: 'Opomba · ' + p.ime, privzeto: p.opomba || '', potrdi: 'Shrani' }, true);
    if (t === null) return;
    t = String(t).trim();
    if (t === (p.opomba || '')) return;
    potrdi(org, dostavljena(p), t);
  }

  /* ══════════ GPS ══════════ položaj ostane na telefonu */
  var GPS = { pos: null, watch: null, napaka: null, sledi: false };
  function gpsZacni() {
    if (GPS.watch != null || !navigator.geolocation || DS.dan !== danes() || document.hidden || !JAZ) return;
    try {
      GPS.watch = navigator.geolocation.watchPosition(function (g) {
        var prvic = !GPS.pos;
        GPS.pos = { lat: g.coords.latitude, lon: g.coords.longitude, acc: g.coords.accuracy || 0, t: Date.now() };
        GPS.napaka = null; $('kgJaz').classList.remove('napaka');
        kartaJaz();
        if (GPS.sledi && K.map) K.map.easeTo({ center: [GPS.pos.lon, GPS.pos.lat], duration: 600 });
        osveziRazdalje();
        if (prvic) { potNacrtuj(); if (!DS._premaknjena) kartaVse(true); }
        else potNacrtuj();
      }, function (e) {
        GPS.napaka = e && e.code === 1 ? 'zavrnjeno' : 'ni';
        $('kgJaz').classList.toggle('napaka', GPS.napaka === 'zavrnjeno');
      }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    } catch (e) { GPS.watch = null; }
  }
  function gpsUstavi() {
    if (GPS.watch != null) { try { navigator.geolocation.clearWatch(GPS.watch); } catch (e) {} }
    GPS.watch = null;
    if (DS.dan !== danes()) { GPS.sledi = false; $('kgJaz').setAttribute('aria-pressed', 'false'); }
  }
  // le besedilo razdalj v karticah — seznam se ne izriše znova (pritisk na gumb med premikom se ne sme izgubiti)
  function osveziRazdalje() {
    var jaz = DS.dan === danes() && GPS.pos ? GPS.pos : null;
    document.querySelectorAll('#postaje [data-raz]').forEach(function (el) {
      var p = postaja(el.dataset.raz), t = jaz && p && p.lat != null ? km(razdalja(jaz, p)) : '';
      if (el.textContent !== t) el.textContent = t;
      var pika = el.previousElementSibling; if (pika && pika.classList.contains('dsa-pika')) pika.hidden = !t;
    });
  }
  async function postaviLokacijo(org) {
    var p = postaja(org); if (!p) return;
    if (!GPS.pos) { toast(GPS.napaka === 'zavrnjeno' ? 'Lokacija na telefonu ni dovoljena.' : 'Čakam na lokacijo telefona …'); gpsZacni(); return; }
    if (GPS.pos.acc > 150 || Date.now() - GPS.pos.t > 60000) { toast('Lokacija telefona ni dovolj natančna. Poskusi čez trenutek.'); return; }
    var ok = await modal({ naslov: p.ime, sporocilo: 'Stranko postavim na tvojo trenutno lokacijo (± ' + Math.round(GPS.pos.acc) + ' m)?', potrdi: 'Postavi' });
    if (!ok) return;
    var r; try { r = await zRokom(sb.rpc('dostava_lokacija', { p_org: org, p_lat: GPS.pos.lat, p_lon: GPS.pos.lon, p_naslov: p.naslov, p_rocno: true })); } catch (e) { r = { error: e }; }
    if (r.error) { toast(napakaBesedilo(r.error)); return; }
    if (r.data && r.data.shranjeno === false) { toast('Naslov stranke se je vmes spremenil.'); nalozi(true); return; }
    p.lat = GPS.pos.lat; p.lon = GPS.pos.lon; p.rocno = true;
    risi(); kartaPostaje(false); potNacrtuj(true); toast('Lokacija shranjena');
  }

  /* ══════════ LOKACIJE STRANK IZ NASLOVA ══════════ (Nominatim: največ 1 zahteva na sekundo, rezultat v bazo) */
  var GEO = { vrsta: [], tece: false, zadnja: 0 };
  function poisciLokacije() {
    (DS.postaje || []).forEach(function (p) {
      if (p.lat != null || !p.naslov || GEO.vrsta.indexOf(p.org) >= 0) return;
      var neuspeh = LS.beri('sc-dostava-geo-ne', {}) || {}, k = p.naslov.toLowerCase();
      if (neuspeh[k] && Date.now() - neuspeh[k] < 7 * 864e5) return;
      GEO.vrsta.push(p.org);
    });
    geoNaslednja();
  }
  async function geoNaslednja() {
    if (GEO.tece || !GEO.vrsta.length) return;
    GEO.tece = true;
    try {
      while (GEO.vrsta.length) {
        var org = GEO.vrsta.shift(), p = postaja(org); if (!p || p.lat != null || !p.naslov) continue;
        var naslov = p.naslov, t = await geoIsci(naslov);
        if (!t) { var ne = LS.beri('sc-dostava-geo-ne', {}) || {}; ne[naslov.toLowerCase()] = Date.now(); LS.pisi('sc-dostava-geo-ne', ne); continue; }
        var r; try { r = await zRokom(sb.rpc('dostava_lokacija', { p_org: org, p_lat: t.lat, p_lon: t.lon, p_naslov: naslov, p_rocno: false })); } catch (e) { r = { error: e }; }
        var q = postaja(org); if (!q || q.naslov !== naslov) continue;
        if (!r.error && r.data && r.data.lat != null) { q.lat = r.data.lat; q.lon = r.data.lon; q.rocno = !!r.data.rocno; }
        else if (r.error && !jeOmrezna(r.error)) { q.lat = t.lat; q.lon = t.lon; }   // brez pravice za zapis: vsaj na tem zemljevidu
        else { GEO.vrsta.push(org); break; }
        kartaPostaje(false); risi(); potNacrtuj();
      }
    } finally { GEO.tece = false; }
  }
  async function geoZahteva(q) {
    var cakaj = 1100 - (Date.now() - GEO.zadnja); if (cakaj > 0) await new Promise(function (ok) { setTimeout(ok, cakaj); });
    GEO.zadnja = Date.now();
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 12000);
    try {
      var r = await _izvFetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=si&accept-language=sl&q=' + encodeURIComponent(q), { signal: ctl.signal, headers: { Accept: 'application/json' } });
      if (!r.ok) return null;
      var j = await r.json(); return j && j[0] ? { lat: +j[0].lat, lon: +j[0].lon } : null;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }
  async function geoIsci(naslov) {
    var n = String(naslov).replace(/\s+/g, ' ').trim();
    var t = await geoZahteva(n); if (t) return t;
    var brezSt = n.replace(/\s+\d+\s*[a-zA-Z]?(?=\s*,|$)/, '');   // brez hišne številke (vas, zaselek)
    if (brezSt !== n) { t = await geoZahteva(brezSt); if (t) return t; }
    var posta = n.match(/\b(\d{4})\s+([^,]+)$/);   // le pošta in kraj
    if (posta) { t = await geoZahteva(posta[1] + ' ' + posta[2]); if (t) return t; }
    return null;
  }

  /* ══════════ ZEMLJEVID ══════════ MapLibre + OpenFreeMap */
  var K = { map: null, oznake: {}, jaz: null, slog: null, pot: null, potKljuc: '', potUra: 0, potGen: 0, nalozen: false };
  var SLOG = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };
  function barva(ime) { return getComputedStyle(document.documentElement).getPropertyValue(ime).trim() || '#0a0a0a'; }
  function kartaZacni() {
    if (K.map || !window.maplibregl) return;
    try {
      maplibregl.setWorkerUrl('vendor/maplibre-gl-csp-worker.js');
      K.slog = temaJe();
      K.map = new maplibregl.Map({
        container: 'kartaIn', style: SLOG[K.slog], center: [14.82, 46.12], zoom: 7.4, minZoom: 5, maxZoom: 18,
        attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 0
      });
      K.map.touchZoomRotate.disableRotation();
      K.map.on('style.load', function () { K.nalozen = true; kartaSloji(); });
      K.map.on('dragstart', function () { DS._premaknjena = true; if (GPS.sledi) { GPS.sledi = false; $('kgJaz').setAttribute('aria-pressed', 'false'); } });
      K.map.on('zoom', kartaNatancnost);
      K.map.on('styleimagemissing', function (e) { try { if (!K.map.hasImage(e.id)) K.map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); } catch (x) {} });   // ikona, ki je slog nima: prazna
    } catch (e) { K.map = null; $('karta').classList.add('dsa-karta-ni'); }
  }
  function kartaPocisti() { Object.keys(K.oznake).forEach(function (k) { K.oznake[k].remove(); }); K.oznake = {}; K.pot = null; K.potKljuc = ''; DS.ostanek = null; kartaSloji(); }
  function kartaSlog() {
    if (!K.map) return;
    var t = temaJe(); if (t === K.slog) return;
    K.slog = t; K.nalozen = false;
    try { K.map.setStyle(SLOG[t]); } catch (e) {}
  }
  // pot (in natančnost položaja) — po vsaki menjavi teme znova, ker nov slog zbriše vire
  function kartaSloji() {
    var m = K.map; if (!m || !K.nalozen) return;
    var ink = barva('--ink'), bg = barva('--bg'), modra = barva('--wm-blue');
    var prazno = { type: 'FeatureCollection', features: [] };
    try {
      if (!m.getSource('pot')) m.addSource('pot', { type: 'geojson', data: K.pot || prazno });
      else m.getSource('pot').setData(K.pot || prazno);
      if (!m.getLayer('pot-rob')) m.addLayer({ id: 'pot-rob', type: 'line', source: 'pot', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': bg, 'line-width': 8, 'line-opacity': .9 } });
      if (!m.getLayer('pot')) m.addLayer({ id: 'pot', type: 'line', source: 'pot', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ink, 'line-width': 4, 'line-opacity': .82 } });
      m.setPaintProperty('pot-rob', 'line-color', bg); m.setPaintProperty('pot', 'line-color', ink);
      if (!m.getSource('jaz-nat')) m.addSource('jaz-nat', { type: 'geojson', data: prazno });
      if (!m.getLayer('jaz-nat')) m.addLayer({ id: 'jaz-nat', type: 'fill', source: 'jaz-nat', paint: { 'fill-color': modra, 'fill-opacity': .12 } });
      m.setPaintProperty('jaz-nat', 'fill-color', modra);
      kartaNatancnost();
    } catch (e) {}
  }
  function kartaNatancnost() {
    var m = K.map; if (!m || !K.nalozen || !m.getSource('jaz-nat')) return;
    var p = GPS.pos && DS.dan === danes() ? GPS.pos : null, f = { type: 'FeatureCollection', features: [] };
    if (p && p.acc > 15) {
      var kor = [], n = 48, dLat = p.acc / 111320, dLon = p.acc / (111320 * Math.cos(p.lat * Math.PI / 180));
      for (var i = 0; i <= n; i++) { var a = i / n * 2 * Math.PI; kor.push([p.lon + dLon * Math.cos(a), p.lat + dLat * Math.sin(a)]); }
      f.features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [kor] } });
    }
    m.getSource('jaz-nat').setData(f);
  }
  function kartaJaz() {
    if (!K.map) return;
    var p = GPS.pos && DS.dan === danes() ? GPS.pos : null;
    if (!p) { if (K.jaz) { K.jaz.remove(); K.jaz = null; } kartaNatancnost(); return; }
    if (!K.jaz) {
      var el = document.createElement('div'); el.className = 'dsa-jaz-tocka'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = '<i></i>';
      K.jaz = new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(K.map);
    } else K.jaz.setLngLat([p.lon, p.lat]);
    kartaNatancnost();
  }
  function kartaOznake() {
    if (!K.map) return;
    var ps = DS.postaje || [], zive = {}, nasl = naslednja();
    ps.forEach(function (p, i) {
      if (p.lat == null || p.lon == null) return;
      zive[p.org] = 1;
      var o = K.oznake[p.org];
      if (!o) {
        var el = document.createElement('button'); el.type = 'button'; el.className = 'dsa-pin';
        el.addEventListener('click', function (e) { e.stopPropagation(); izberi(el.dataset.org, 'karta'); });
        o = K.oznake[p.org] = new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(K.map);
      } else o.setLngLat([p.lon, p.lat]);
      var el2 = o.getElement(), opr = dostavljena(p);
      el2.dataset.org = p.org;
      el2.classList.toggle('opr', opr); el2.classList.toggle('izbr', p.org === DS.izbrana); el2.classList.toggle('nasl', !!(nasl && nasl.org === p.org));   // razredov MapLibre (postavitev) ne prepiši
      el2.textContent = opr ? '✓' : String(i + 1);
      el2.setAttribute('aria-label', (i + 1) + '. ' + p.ime + (opr ? ', dostavljeno' : ''));
      el2.style.zIndex = p.org === DS.izbrana ? 3 : (opr ? 1 : 2);
    });
    Object.keys(K.oznake).forEach(function (k) { if (!zive[k]) { K.oznake[k].remove(); delete K.oznake[k]; } });
  }
  function kartaPostaje(prilagodi) {
    kartaOznake(); kartaJaz(); potNacrtuj();
    if (prilagodi) kartaVse(false);
  }
  function kartaVse(gladko) {
    if (!K.map) return;
    var t = (DS.postaje || []).filter(function (p) { return p.lat != null; }).map(function (p) { return [p.lon, p.lat]; });
    if (GPS.pos && DS.dan === danes()) t.push([GPS.pos.lon, GPS.pos.lat]);
    if (!t.length) return;
    var b = new maplibregl.LngLatBounds(t[0], t[0]); t.forEach(function (x) { b.extend(x); });
    var w = $('kartaIn').clientWidth, pad = Math.min(56, Math.max(24, w / 8));
    try { K.map.fitBounds(b, { padding: { top: pad, bottom: pad + 8, left: pad, right: pad + 44 }, maxZoom: 14.5, duration: gladko ? 600 : 0 }); } catch (e) {}
  }
  function kartaNa(p) {
    if (!K.map || p.lat == null) return;
    DS._premaknjena = true;
    if (GPS.sledi) { GPS.sledi = false; $('kgJaz').setAttribute('aria-pressed', 'false'); }
    K.map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(K.map.getZoom(), 13.5), duration: 600 });
  }
  // pot po cestah: od telefona (danes) prek nedostavljenih postaj v vrstnem redu
  var _potUra = null;
  function potNacrtuj(takoj) {
    clearTimeout(_potUra);
    _potUra = setTimeout(potIzracunaj, takoj ? 0 : 400);
  }
  async function potIzracunaj() {
    if (!K.map) return;
    var dan = DS.dan, t = (DS.postaje || []).filter(function (p) { return !dostavljena(p) && p.lat != null; }).map(function (p) { return [p.lon, p.lat]; });
    if (dan < danes()) t = [];
    var jaz = dan === danes() && GPS.pos ? [GPS.pos.lon, GPS.pos.lat] : null;
    if (jaz && t.length) t.unshift(jaz);
    if (t.length < 2) { K.pot = null; K.potKljuc = ''; DS.ostanek = null; kartaSloji(); risiGlavo(); return; }
    // položaj zaokrožen na ~300 m: pot se ne računa ob vsakem premiku
    var kljuc = t.map(function (x, i) { var z = i === 0 && jaz ? 300 : 1e5; return Math.round(x[0] * z) / z + ',' + Math.round(x[1] * z) / z; }).join(';');
    if (kljuc === K.potKljuc) return;
    if (Date.now() - K.potUra < 15000 && K.potKljuc && K.potKljuc.split(';').slice(1).join(';') === kljuc.split(';').slice(1).join(';')) return;
    K.potKljuc = kljuc; K.potUra = Date.now();
    var g = ++K.potGen, ctl = new AbortController(), rok = setTimeout(function () { ctl.abort(); }, 12000);
    try {
      var r = await _izvFetch('https://router.project-osrm.org/route/v1/driving/' + t.map(function (x) { return x[0].toFixed(6) + ',' + x[1].toFixed(6); }).join(';') + '?overview=full&geometries=geojson', { signal: ctl.signal });
      var j = r.ok ? await r.json() : null;
      if (g !== K.potGen || dan !== DS.dan) return;
      var p = j && j.routes && j.routes[0];
      if (!p) throw new Error('pot');
      K.pot = { type: 'Feature', geometry: p.geometry, properties: {} };
      DS.ostanek = { m: p.distance, s: p.duration };
    } catch (e) {
      if (g !== K.potGen) return;
      K.potKljuc = '';   // brez poti: ravne črte bi zavajale — le postaje
      K.pot = null; DS.ostanek = null;
    } finally { clearTimeout(rok); }
    kartaSloji(); risiGlavo();
  }

  /* ══════════ ZAGON ══════════ */
  $('prijavaForm').addEventListener('submit', prijava);
  $('jaz').addEventListener('click', meni);
  $('danNazaj').addEventListener('click', function () { naDan(dodajDni(DS.dan, -1)); });
  $('danNaprej').addEventListener('click', function () { naDan(dodajDni(DS.dan, 1)); });
  $('danDanes').addEventListener('click', function () { naDan(danes()); });
  $('kgVse').addEventListener('click', function () { DS._premaknjena = false; if (GPS.sledi) { GPS.sledi = false; $('kgJaz').setAttribute('aria-pressed', 'false'); } kartaVse(true); });
  $('kgJaz').addEventListener('click', function () {
    if (DS.dan !== danes()) { naDan(danes()); }
    if (GPS.napaka === 'zavrnjeno') { toast('Lokacija na telefonu ni dovoljena.'); return; }
    if (!GPS.pos) { gpsZacni(); toast('Čakam na lokacijo telefona …'); GPS.sledi = true; $('kgJaz').setAttribute('aria-pressed', 'true'); return; }
    GPS.sledi = !GPS.sledi; $('kgJaz').setAttribute('aria-pressed', String(GPS.sledi));
    if (GPS.sledi && K.map) K.map.easeTo({ center: [GPS.pos.lon, GPS.pos.lat], zoom: Math.max(K.map.getZoom(), 14), duration: 600 });
  });
  // čez polnoč: kdor je gledal »danes«, gre na nov dan
  var _danes = danes();
  function polnoc() { var t = danes(); if (t === _danes) return false; var bil = DS.dan === _danes; _danes = t; if (bil && JAZ) { naDan(t); return true; } risiGlavo(); return false; }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { gpsUstavi(); return; }
    if (!JAZ || polnoc()) return;
    gpsZacni();
    if (Date.now() - DS.nalozeno > 30000) posljiCakajoce().then(function () { nalozi(true); });
  });
  setInterval(function () {
    if (!JAZ || document.hidden) return;
    if (polnoc() || modalOdprt()) return;
    if (Date.now() - DS.nalozeno > 60000) posljiCakajoce().then(function () { nalozi(true); });
  }, 15000);

  if (sb) sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT' && JAZ) prijavaPokazi(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') { try { navigator.serviceWorker.register('sw.js'); } catch (e) {} }

  (async function zagon() {
    if (!sb) { prijavaPokazi('Ni povezave z internetom.'); return; }
    var s = null;
    try { s = (await sb.auth.getSession()).data.session; } catch (e) {}
    if (s && s.user) vstopi(s); else prijavaPokazi();
  })();
})();
