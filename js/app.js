/* The two working pages: /progress (partner checklist) and /internal (Jerome Baker tracker).
   This file and the pages that load it hold no data. Everything shown comes from the data
   service, and only after it accepts the key. */
(function () {
  var API = window.KMK_API;
  var PAGE = document.body.dataset.page;          // "progress" or "internal"
  var KEY = 'kmk-key', NAME = 'kmk-name';
  var PASS = 'kmk-pass-' + PAGE;                  // what the sign-in box hands out for this page
  var $ = function (id) { return document.getElementById(id); };
  var lock = $('lock'), app = $('app'), view = $('view'), whoBox = $('who');
  var key = get(KEY), me = get(NAME), pass = get(PASS);
  function auth() { return key ? { 'X-Key': key } : { 'X-Pass': pass }; }
  var data = null, agreement = null, tab = 'main', last = '', pending = false, timer = null;

  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} }

  /* ---- talking to the service ---- */
  function api(path, body) {
    var opt = { method: body ? 'POST' : 'GET', headers: auth(), cache: 'no-store' };
    if (body) { body.by = me; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(API + path, opt).then(function (r) {
      if (r.status === 401 || r.status === 403) { var e = new Error('denied'); e.denied = true; throw e; }
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.ok) throw new Error(j.error || 'That did not save. Try again.');
        return j;
      });
    });
  }
  var ROOT = PAGE === 'internal' ? '/internal' : '/shared';

  function load(quiet) {
    return api(ROOT).then(function (j) { accept(j); live(true); }).catch(function (e) {
      if (e.denied) return signOut(PAGE === 'internal' ? 'That sign-in has ended or is not on the list. Enter your email again.' : 'Enter your email or phone number to open this page.');
      live(false);
      if (!quiet) toast(e.message);
    });
  }
  function send(path, body) {
    return api(path, body).then(function (j) { accept(j); live(true); }).catch(function (e) {
      if (e.denied) return signOut(PAGE === 'internal' ? 'That sign-in has ended or is not on the list. Enter your email again.' : 'Enter your email or phone number to open this page.');
      toast(e.message); render();
    });
  }
  function accept(j) {
    var sig = JSON.stringify(j);
    data = j;
    lock.hidden = true; app.hidden = false; whoBox.hidden = false;
    $('who-name').textContent = me;
    if (sig === last) return;
    last = sig;
    if (tab === 'agreement' && !canSeeAgreement()) tab = 'main';
    render();
  }
  function canSeeAgreement() { return PAGE === 'internal' || (data && data.agreement_released); }

  /* ---- small helpers ---- */
  function h(tag, props, kids) {
    var el = document.createElement(tag), k;
    for (k in props || {}) {
      if (k === 'text') el.textContent = props[k];
      else if (k === 'style') el.style.cssText = props[k];
      else if (k === 'value') el.value = props[k];
      else if (k === 'on') for (var ev in props.on) el.addEventListener(ev, props.on[ev]);
      else if (props[k] !== false && props[k] != null) el.setAttribute(k, props[k] === true ? '' : props[k]);
    }
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function when(at) {
    if (!at) return '';
    var d = new Date(at);
    return isNaN(d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  var SIDE = { partner: '', team: 'team key' };
  function stamp(by, at, role) { return by ? by + (SIDE[role] ? ' (' + SIDE[role] + ')' : '') + ' \u00b7 ' + when(at) : ''; }
  var toastTimer;
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 4000);
  }
  function live(ok) {
    var el = $('live'); if (!el) return;
    el.classList.toggle('off', !ok);
    el.lastChild.textContent = ok ? 'Live \u00b7 checked ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'Offline \u00b7 retrying';
  }

  /* ---- drawing ---- */
  function typing() {
    var a = document.activeElement;
    return a && view.contains(a) && (a.type === 'text' || a.type === 'textarea') && a.dataset.dirty === '1';
  }
  function render() {
    if (!data) return;
    if (typing()) { pending = true; return; }
    pending = false;
    var a = document.activeElement, fid = a && view.contains(a) ? a.dataset.fid : null, y = window.scrollY;
    view.textContent = '';
    view.appendChild(head());
    var tabs = tabBar(); if (tabs) view.appendChild(tabs);
    view.appendChild(tab === 'agreement' ? agreementView() : (PAGE === 'internal' ? internalView() : sharedView()));
    view.querySelectorAll('textarea.t').forEach(fit);
    if (fid) { var again = view.querySelector('[data-fid="' + fid + '"]'); if (again) again.focus({ preventScroll: true }); }
    window.scrollTo(0, y);
  }
  function fit(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
  view.addEventListener('input', function (e) {
    if (e.target.type === 'text' || e.target.type === 'textarea') e.target.dataset.dirty = '1';
    if (e.target.type === 'textarea') fit(e.target);
  });
  window.addEventListener('resize', function () { view.querySelectorAll('textarea.t').forEach(fit); });
  view.addEventListener('focusout', function () { setTimeout(function () { if (pending) render(); }, 0); });

  function head() {
    var d = data.doc;
    return h('div', { class: 'app-head' }, [
      h('div', {}, [
        h('p', { class: 'kicker' + (PAGE === 'internal' ? ' red' : ''), text: PAGE === 'internal' ? 'Jerome Baker only' : 'Partner checklist' }),
        h('h1', { text: d.title }),
        d.intro ? h('p', { text: d.intro }) : null
      ]),
      h('div', { class: 'live', id: 'live' }, [h('i'), 'Live'])
    ]);
  }
  function tabBar() {
    if (!canSeeAgreement()) return null;
    function b(id, label) {
      return h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), 'data-fid': 'tab-' + id, text: label,
        on: { click: function () { tab = id; if (id === 'agreement' && !agreement) loadAgreement(); render(); } } });
    }
    return h('div', { class: 'tabs', role: 'tablist' }, [b('main', PAGE === 'internal' ? 'Tracker' : 'Checklist'), b('agreement', 'Agreement draft')]);
  }

  function listPanel(lst, base, editable) {
    var done = lst.items.filter(function (i) { return i.done; }).length, n = lst.items.length;
    var ul = h('ul', { class: 'items' }, lst.items.map(function (it) {
      var box = h('input', { type: 'checkbox', checked: it.done, 'data-fid': 'c-' + it.id, 'aria-label': editable ? it.text : null,
        on: { change: function () { send(base + '/tick', { list: lst.id, id: it.id, done: this.checked }); } } });
      var words = editable
        ? h('textarea', { class: 't', rows: 1, value: it.text, 'data-fid': 't-' + it.id, 'aria-label': 'Item text', maxlength: 300,
            on: { keydown: function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } }, change: function () { this.dataset.dirty = ''; if (this.value.trim() && this.value.trim() !== it.text) send('/internal/item', { list: lst.id, id: it.id, text: this.value }); else { this.value = it.text; } } } })
        : h('span', { class: 't', text: it.text });
      var meta = stamp(it.by, it.at, it.role);
      return h('li', { class: it.done ? 'done' : null }, [
        h(editable ? 'div' : 'label', { class: 'chk' }, [box, words]),
        meta ? h('p', { class: 'meta', text: (it.done ? 'Ticked by ' : 'Changed by ') + meta }) : null
      ]);
    }));
    var kids = [
      h('div', { class: 'panel-h' }, [h('h2', { text: lst.title }), h('span', { class: 'count', text: done + ' of ' + n + ' done' })]),
      h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': n, 'aria-valuenow': done, 'aria-label': lst.title + ' progress' },
        [h('i', { style: 'transform:scaleX(' + (n ? done / n : 0) + ')' })]),
      ul
    ];
    if (editable) {
      var inp = h('input', { type: 'text', placeholder: 'Add an item', 'aria-label': 'New item for ' + lst.title, 'data-fid': 'add-' + lst.id, maxlength: 300 });
      kids.push(h('form', { class: 'add', on: { submit: function (e) { e.preventDefault(); if (inp.value.trim()) { inp.dataset.dirty = ''; send('/internal/item', { list: lst.id, text: inp.value }); } } } },
        [inp, h('button', { class: 'btn btn-sm btn-yellow', type: 'submit', text: 'Add' })]));
    }
    return h('section', { class: 'panel' }, kids);
  }
  function tablePanel(t) {
    if (!t || !t.columns || !t.columns.length) return null;
    return h('section', { class: 'panel wide' }, [
      h('div', { class: 'panel-h' }, [h('h2', { text: t.title || '' })]),
      h('div', { class: 'scroll' }, [h('table', { class: 'lineup' }, [
        h('thead', {}, [h('tr', {}, t.columns.map(function (c) { return h('th', { scope: 'col', text: c }); }))]),
        h('tbody', {}, t.rows.map(function (r) { return h('tr', {}, r.map(function (c, i) { return h(i ? 'td' : 'th', i ? {} : { scope: 'row' }, [c]); })); }))
      ])])
    ].concat((t.notes || []).map(function (n) { return h('p', { class: 'note', text: n }); })));
  }
  function logPanel(log) {
    if (!log || !log.length) return null;
    return h('section', { class: 'panel wide' }, [
      h('div', { class: 'panel-h' }, [h('h2', { text: 'Recent changes' })]),
      h('ul', { class: 'log' }, log.slice(0, 15).map(function (l) {
        return h('li', {}, [h('time', { datetime: l.at, text: when(l.at) }), h('b', { text: l.by + (SIDE[l.role] ? ' (' + SIDE[l.role] + ')' : '') }), l.what]);
      }))
    ]);
  }
  /* Mockup images come from the service with the key, never from the public site.
     Each is fetched once and kept as a blob URL so the 8-second refresh does not reload it. */
  var shots = {};
  function shot(file) {
    if (!shots[file]) {
      shots[file] = fetch(API + '/mockup/' + encodeURIComponent(file), { headers: auth(), cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('no image'); return r.blob(); })
        .then(function (b) { return URL.createObjectURL(b); });
      shots[file].catch(function () { delete shots[file]; });
    }
    return shots[file];
  }
  function mockupsPanel(items) {
    if (!items.length) return h('span', {});
    return h('section', { class: 'panel wide' }, [
      h('div', { class: 'panel-h' }, [h('h2', { text: 'Mockups' }), h('span', { class: 'count', text: items.length + (items.length === 1 ? ' concept' : ' concepts') })]),
      h('p', { class: 'hint', text: 'Concepts, not final art. The code on each piece is real: scan it with a phone.' }),
      h('div', { class: 'mocks' }, items.map(function (m) {
        var img = h('img', { alt: m.alt || m.title, width: '1800', height: '2250' });
        var link = h('a', { target: '_blank', rel: 'noopener', class: 'mock-img' }, [img]);
        shot(m.file).then(function (u) { img.src = u; link.href = u; }, function () { link.textContent = 'This image did not load. Refresh the page.'; });
        return h('figure', { class: 'mock' }, [link, h('figcaption', {}, [h('b', { text: m.title }), h('span', { text: m.note || '' })])]);
      }))
    ]);
  }

  function sharedView() {
    var d = data.doc;
    return h('div', {}, [
      h('div', { class: 'grid' }, d.lists.map(function (l) { return listPanel(l, '/shared', false); })),
      mockupsPanel(data.mockups || []), tablePanel(d.drop), logPanel(d.log)
    ]);
  }

  function internalView() {
    var d = data.doc, S = data.statuses;
    function statusSelect(value, fid, change) {
      var s = h('select', { class: 's-' + Math.max(0, S.indexOf(value)), 'data-fid': fid, 'aria-label': 'Status', on: { change: change } },
        S.map(function (x) { return h('option', { value: x, selected: x === value, text: x }); }));
      return s;
    }
    function cell(row, keyName, label, max) {
      return h('input', { type: 'text', value: row[keyName] || '', 'aria-label': label, maxlength: max, 'data-fid': keyName + '-' + row.id,
        on: { change: function () {
          this.dataset.dirty = '';
          var v = this.value.trim();
          if (v === (row[keyName] || '')) return;
          if (keyName === 'item' && !v) { this.value = row.item; return; }
          var b = { id: row.id }; b[keyName] = v; send('/internal/row', b);
        } } });
    }
    var rows = d.tracker.map(function (row) {
      var rm = h('button', { class: 'linkbtn', type: 'button', text: 'Remove', 'data-fid': 'rm-' + row.id, on: { click: function () {
        if (this.dataset.sure) return send('/internal/row/delete', { id: row.id });
        this.dataset.sure = '1'; this.textContent = 'Sure? Remove';
        var b = this; setTimeout(function () { b.dataset.sure = ''; b.textContent = 'Remove'; }, 4000);
      } } });
      var meta = stamp(row.by, row.at, row.role);
      return h('tr', {}, [
        h('td', { class: 'c-area', 'data-l': 'Area' }, [cell(row, 'area', 'Area', 40)]),
        h('td', { 'data-l': 'Item' }, [cell(row, 'item', 'Item', 300), meta ? h('div', { class: 'rowmeta', text: 'Changed by ' + meta }) : null]),
        h('td', { class: 'c-owner', 'data-l': 'Owner' }, [cell(row, 'owner', 'Owner', 40)]),
        h('td', { class: 'c-status', 'data-l': 'Status' }, [statusSelect(row.status, 'st-' + row.id, function () { send('/internal/row', { id: row.id, status: this.value }); })]),
        h('td', { class: 'c-x' }, [rm])
      ]);
    });
    var nA = h('input', { type: 'text', placeholder: 'Area', 'aria-label': 'New row area', maxlength: 40, 'data-fid': 'new-area' });
    var nI = h('input', { type: 'text', placeholder: 'New item', 'aria-label': 'New row item', maxlength: 300, 'data-fid': 'new-item' });
    var nO = h('input', { type: 'text', placeholder: 'Owner', 'aria-label': 'New row owner', maxlength: 40, 'data-fid': 'new-owner' });
    var nS = statusSelect(S[0], 'new-status', function () { this.className = 's-' + S.indexOf(this.value); });
    function addRow() {
      if (!nI.value.trim()) { nI.focus(); return toast('Give the new row an item.'); }
      [nA, nI, nO].forEach(function (i) { i.dataset.dirty = ''; });
      send('/internal/row', { area: nA.value, item: nI.value, owner: nO.value, status: nS.value });
    }
    [nA, nI, nO].forEach(function (i) { i.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addRow(); } }); });
    var counts = S.map(function (s, i) {
      return h('span', { class: 'chip s-' + i, text: s + ' ' + d.tracker.filter(function (r) { return r.status === s; }).length });
    });
    return h('div', {}, [
      h('p', {}, [h('a', { href: '../progress/', text: 'Open the partner checklist' }), ' (what Kottonmouth Kings sees).']),
      h('div', { class: 'grid' }, d.lists.map(function (l) { return listPanel(l, '/internal', true); })),
      h('section', { class: 'panel wide' }, [
        h('div', { class: 'panel-h' }, [h('h2', { text: 'Tracker' }), h('span', { class: 'count', text: d.tracker.length + ' rows' })]),
        h('div', { class: 'chips' }, counts),
        h('p', { class: 'hint', text: 'Click any cell to edit it. Changes save when you leave the cell.' }),
        h('table', { class: 'lineup tracker' }, [
          h('thead', {}, [h('tr', {}, ['Area', 'Item', 'Owner', 'Status', ''].map(function (c) { return h('th', { scope: 'col' }, [c ? c : h('span', { class: 'sr', text: 'Remove' })]); }))]),
          h('tbody', {}, rows),
          h('tfoot', {}, [h('tr', {}, [
            h('td', { 'data-l': 'Add a row' }, [nA]), h('td', {}, [nI]), h('td', {}, [nO]), h('td', {}, [nS]),
            h('td', { class: 'c-x' }, [h('button', { class: 'btn btn-sm btn-yellow', type: 'button', text: 'Add row', 'data-fid': 'new-add', on: { click: addRow } })])
          ])])
        ])
      ]),
      leadsPanel(data.leads || []), visitsPanel(data.visits || []), tablePanel(d.numbers), logPanel(d.log)
    ]);
  }
  function visitsPanel(v) {
    var kids = [h('div', { class: 'panel-h' }, [h('h2', { text: 'Who opened the checklist' }), h('span', { class: 'count', text: v.length + (v.length === 1 ? ' visit' : ' visits') })])];
    if (!v.length) kids.push(h('p', { class: 'hint', text: 'Nobody has opened the partner checklist yet. Each person gives an email or a phone number, and it is listed here.' }));
    else kids.push(h('div', { class: 'scroll' }, [h('table', { class: 'lineup' }, [
      h('thead', {}, [h('tr', {}, ['When', 'Email or phone'].map(function (c) { return h('th', { scope: 'col', text: c }); }))]),
      h('tbody', {}, v.map(function (x) { return h('tr', {}, [h('td', { text: when(x.at) }), h('td', { text: x.contact })]); }))
    ])]));
    return h('section', { class: 'panel wide' }, kids);
  }
  function leadsPanel(leads) {
    var WANT = { pipe: 'The pipe', beaker: 'The beaker', membership: 'The membership', all: 'All of it' };
    var kids = [h('div', { class: 'panel-h' }, [h('h2', { text: 'Waitlist' }), h('span', { class: 'count', text: leads.length + (leads.length === 1 ? ' inquiry' : ' inquiries') })])];
    if (!leads.length) kids.push(h('p', { class: 'hint', text: 'Nobody has joined from the landing page yet. Each inquiry is emailed as it arrives and listed here.' }));
    else kids.push(h('div', { class: 'scroll' }, [h('table', { class: 'lineup' }, [
      h('thead', {}, [h('tr', {}, ['When', 'Name', 'Email', 'After', 'Came from'].map(function (c) { return h('th', { scope: 'col', text: c }); }))]),
      h('tbody', {}, leads.map(function (l) {
        var src = (l.utm && l.utm.utm_source) ? l.utm.utm_source + (l.utm.utm_medium ? ' / ' + l.utm.utm_medium : '') : (l.referrer || 'Direct');
        return h('tr', {}, [h('td', { text: when(l.at) }), h('td', { text: l.name || '\u2014' }),
          h('td', {}, [h('a', { href: 'mailto:' + encodeURIComponent(l.email).replace(/%40/g, '@'), text: l.email })]), h('td', { text: WANT[l.interest] || l.interest }),
          h('td', { text: src + (l.emailed ? '' : ' (email notice not sent)') })]);
      }))
    ])]));
    return h('section', { class: 'panel wide' }, kids);
  }

  /* The draft arrives as HTML. Rebuild it from plain tags only: no attributes, no scripts, no links. */
  var OK = { P: 1, H2: 1, H3: 1, H4: 1, UL: 1, OL: 1, LI: 1, STRONG: 1, EM: 1, TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, TH: 1, TD: 1, BR: 1, BLOCKQUOTE: 1, CODE: 1 };
  function clean(html) {
    var src = new DOMParser().parseFromString(html, 'text/html').body, out = document.createElement('div');
    (function copy(from, to) {
      from.childNodes.forEach(function (n) {
        if (n.nodeType === 3) to.appendChild(document.createTextNode(n.nodeValue));
        else if (n.nodeType === 1 && n.tagName !== 'SCRIPT' && n.tagName !== 'STYLE') {
          var next = OK[n.tagName] ? to.appendChild(document.createElement(n.tagName)) : to;
          copy(n, next);
        }
      });
    })(src, out);
    return out;
  }

  function loadAgreement() {
    api('/agreement').then(function (j) { agreement = j.doc; render(); }).catch(function (e) {
      tab = 'main'; render(); toast(e.denied ? 'The agreement draft is not available.' : e.message);
    });
  }
  function agreementView() {
    var kids = [];
    if (PAGE === 'internal') {
      var s = data.settings || {}, on = !!s.agreement_released;
      kids.push(h('div', { class: 'switch' }, [
        h('button', { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': 'Release the agreement draft to the partner view', 'data-fid': 'release',
          on: { click: function () { send('/internal/release', { released: !on }); } } }),
        h('b', { text: on ? 'Released to the partner view' : 'Jerome Baker only' }),
        h('span', { text: on
          ? 'Everyone on the checklist list can read this draft on the checklist page.' + (s.release_by ? ' Released by ' + stamp(s.release_by, s.release_at) + '.' : '')
          : 'People on the checklist list cannot open this draft. Flip the switch to release it.' })
      ]));
    }
    if (!agreement) { kids.push(h('p', { text: 'Loading the draft\u2026' })); return h('div', {}, kids); }
    var doc = h('article', { class: 'panel doc' }, [h('h1', { text: agreement.title })]);
    doc.appendChild(clean(agreement.html));
    kids.push(doc);
    return h('div', {}, kids);
  }

  /* ---- signing in and out ----
     No keys to type. The box takes an email or a phone number; the service checks it against its list.
     The checklist opens straight away. The internal page opens from a link emailed to the listed address. */
  function signOut(msg, forget) {
    key = ''; set(KEY, ''); pass = ''; set(PASS, ''); data = null; agreement = null; last = ''; tab = 'main';
    if (forget) { me = ''; set(NAME, ''); }
    view.textContent = ''; app.hidden = true; whoBox.hidden = true; lock.hidden = false;
    $('lock-err').textContent = msg || '';
    var b = $('lock-btn'); b.disabled = false; b.textContent = 'Open';
    $('k-name').value = me;
  }
  $('lock-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var n = $('k-name').value.trim(), b = $('lock-btn'), err = $('lock-err');
    var digits = n.replace(/\D/g, '').length;
    if (!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n) || (/^\+?[0-9(][0-9 ().-]+$/.test(n) && digits >= 7 && digits <= 15))) {
      err.textContent = 'Enter an email address or a phone number.'; return;
    }
    b.disabled = true; b.textContent = 'Opening\u2026'; err.textContent = '';
    fetch(API + '/enter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact: n, page: PAGE }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'That did not go through. Try again.'); return j; }); })
      .then(function (j) {
        if (j.token) { pass = j.token; set(PASS, pass); me = n; set(NAME, n); return load(); }
        b.disabled = false; b.textContent = 'Open';
        err.textContent = 'If that address is on the list, a sign-in link is on its way. Open it on this device.';
      })
      .catch(function (x) { b.disabled = false; b.textContent = 'Open'; err.textContent = x.message; });
  });
  $('signout').addEventListener('click', function () { signOut('', true); });

  var m = /^#p=([A-Za-z0-9_.-]+)$/.exec(location.hash);
  if (m) {                                          // arrived from the emailed link
    pass = m[1]; key = ''; set(KEY, '');
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    api('/exchange', {}).then(function (j) { pass = j.token; set(PASS, pass); me = j.contact || me || 'Team'; set(NAME, me); return load(); })
      .catch(function () { signOut('That link has ended or is not on the list. Enter your email again.'); });
  } else if ((key || pass) && me) load(); else signOut('');
  timer = setInterval(function () { if ((key || pass) && data && !document.hidden) load(true); }, 8000);
  document.addEventListener('visibilitychange', function () { if ((key || pass) && data && !document.hidden) load(true); });
})();
