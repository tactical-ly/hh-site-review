/* Click-to-comment review layer for the Hire Health preview.
   Everything lives in a shadow root so it can't clash with the site's own CSS. */
(function () {
  'use strict';
  if (window.__hhr) return;
  window.__hhr = true;

  var API = '/_review/api/comments';
  var PAGE = location.pathname.replace(/\/$/, '') || '/';
  var store = {
    get: function (k) { try { return localStorage.getItem('hhr_' + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('hhr_' + k, v); } catch (e) {} },
  };

  var comments = [];
  var mode = false;          // comment mode on/off
  var hoverEl = null;
  var draft = null;          // { el, relX, relY }
  var openId = null;         // comment shown in a bubble

  /* ---------- DOM ---------- */
  var host = document.createElement('div');
  host.id = 'hhr-host';
  host.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;z-index:2147483000';
  var root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' + CSS() + '</style>' +
    '<div class="hl" hidden></div>' +
    '<div class="pins"></div>' +
    '<div class="banner" hidden role="status"><span>Click anything you\'d like to change</span><button class="done" type="button">Done</button></div>' +
    '<button class="tab" type="button" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/></svg><span class="tl">Comment</span><b class="n" hidden>0</b></button>' +
    '<aside class="panel" hidden aria-label="Comments on this page">' +
      '<div class="ph"><h2>Comments on this page</h2><button class="x" type="button" aria-label="Close">×</button></div>' +
      '<button class="add" type="button">+ Add a comment</button>' +
      '<ol class="list"></ol>' +
      '<p class="tip">Tip: you can click around the site as normal. Turn on <b>Add a comment</b> when you spot something to change.</p>' +
    '</aside>' +
    '<div class="pop" hidden role="dialog" aria-label="Your comment">' +
      '<label class="lbl" for="hhr-t">What would you like changed?</label>' +
      '<div class="target"></div>' +
      '<textarea id="hhr-t" rows="4" placeholder="e.g. Can we say “working days” here?"></textarea>' +
            '<div class="row"><button class="ghost cancel" type="button">Cancel</button><button class="save" type="button">Save comment</button></div>' +
    '</div>' +
    '<div class="bubble" hidden role="dialog"></div>' +
    '<div class="welcome" hidden role="dialog" aria-label="How to leave comments"><div class="wc">' +
      '<h2>Kia ora Jo!</h2><p class="lead">Here\'s your new website.</p>' +
      '<p>Have a look around like you would on the real site. Nothing you do here gets charged or sent.</p>' +
      '<ol><li>Tap the <b>Comment</b> button on the right.</li><li>Click on the bit you\'d like changed.</li><li>Type your note and save. That\'s it.</li></ol>' +
      '<p class="sm">Your comments save straight away and come through to us.</p>' +
      '<button class="save go" type="button">Start looking around</button>' +
    '</div></div>' +
    '<div class="toast" hidden role="status"></div>';
  document.body.appendChild(host);

  var $ = function (s) { return root.querySelector(s); };
  var hl = $('.hl'), pins = $('.pins'), banner = $('.banner'), tab = $('.tab'), panel = $('.panel'),
      list = $('.list'), pop = $('.pop'), bubble = $('.bubble'), toast = $('.toast'), welcome = $('.welcome');

  /* ---------- helpers ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isOurs(e) { return e.composedPath && e.composedPath().indexOf(host) !== -1; }
  function textOf(el) { return (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || el.textContent || '').replace(/\s+/g, ' ').trim(); }
  function device() { return innerWidth < 760 ? 'mobile' : innerWidth < 1100 ? 'tablet' : 'desktop'; }

  function selectorFor(el) {
    var parts = [];
    while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) { parts.unshift('#' + el.id); break; }
      var tag = el.tagName.toLowerCase(), i = 1, sib = el;
      while ((sib = sib.previousElementSibling)) if (sib.tagName === el.tagName) i++;
      parts.unshift(tag + ':nth-of-type(' + i + ')');
      el = el.parentElement;
    }
    if (parts[0] && parts[0].charAt(0) !== '#') parts.unshift('body');
    return parts.join(' > ');
  }

  function sectionFor(el) {
    var sec = el.closest('section, header, footer, aside, nav, form, details') || el;
    var h = sec.querySelector('h1, h2, h3, summary');
    var label = h ? textOf(h) : '';
    var kind = sec.tagName.toLowerCase();
    if (kind === 'footer') return 'Footer' + (label ? ': ' + label : '');
    if (kind === 'header') return 'Header';
    return label.slice(0, 120);
  }

  // Pick a sensible element: the clicked node, or a meaningful ancestor if it's a tiny wrapper
  function pick(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    if (el.closest('svg') && el.closest('svg') !== el) el = el.closest('svg');
    var a = el.closest('a, button, label, summary, h1, h2, h3, h4, li, p, img, figure, input, select, textarea');
    return a || el;
  }

  function resolve(c) {
    if (!c.selector) return null;
    try { return document.querySelector(c.selector); } catch (e) { return null; }
  }

  function api(method, url, body) {
    return fetch(url, {
      method: method, credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }

  function say(msg) {
    toast.textContent = msg; toast.hidden = false;
    clearTimeout(say.t); say.t = setTimeout(function () { toast.hidden = true; }, 2600);
  }

  /* ---------- mode ---------- */
  function setMode(on) {
    mode = on;
    document.documentElement.classList.toggle('hhr-on', on);
    banner.hidden = !on;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-expanded', String(on));
    $('.tl').textContent = on ? 'Commenting' : 'Comment';
    if (!on) { hl.hidden = true; hoverEl = null; }
  }

  tab.addEventListener('click', function () {
    closeBubble();
    if (mode) { setMode(false); return; }
    if (comments.length && panel.hidden) { panel.hidden = false; return; }
    panel.hidden = true; setMode(true);
  });
  $('.done').addEventListener('click', function () { setMode(false); closePop(); });
  $('.x').addEventListener('click', function () { panel.hidden = true; });
  $('.add').addEventListener('click', function () { panel.hidden = true; setMode(true); });

  document.addEventListener('mousemove', function (e) {
    if (!mode || isOurs(e) || !pop.hidden) return;
    var el = pick(e.target);
    if (el === hoverEl) return;
    hoverEl = el;
    outline(el);
  }, true);

  function outline(el) {
    if (!el) { hl.hidden = true; return; }
    var r = el.getBoundingClientRect();
    hl.style.cssText = 'top:' + (r.top + scrollY - 3) + 'px;left:' + (r.left + scrollX - 3) + 'px;width:' + (r.width + 6) + 'px;height:' + (r.height + 6) + 'px';
    hl.hidden = false;
  }

  // Swallow interactions while commenting so links and buttons don't fire
  ['pointerdown', 'mousedown', 'mouseup', 'touchstart', 'submit', 'change', 'input'].forEach(function (t) {
    document.addEventListener(t, function (e) {
      if (mode && !isOurs(e) && pop.hidden) { if (t !== 'touchstart') e.preventDefault(); e.stopPropagation(); }
    }, { capture: true, passive: false });
  });

  document.addEventListener('click', function (e) {
    if (isOurs(e)) return;
    if (!mode) { if (!bubble.hidden) closeBubble(); return; }
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (!pop.hidden) return;
    var el = pick(e.target);
    if (!el) return;
    var r = el.getBoundingClientRect();
    draft = { el: el, relX: r.width ? (e.clientX - r.left) / r.width : 0.5, relY: r.height ? (e.clientY - r.top) / r.height : 0.5 };
    openPop(el, e.clientX, e.clientY);
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!pop.hidden) closePop(); else if (!bubble.hidden) closeBubble(); else if (mode) setMode(false); else panel.hidden = true;
  });

  /* ---------- new comment ---------- */
  function place(box, x, y) {
    box.style.visibility = 'hidden'; box.hidden = false;
    var w = box.offsetWidth, h = box.offsetHeight;
    var left = Math.min(Math.max(12, x - w / 2), innerWidth - w - 12);
    var top = y + 16;
    if (top + h > innerHeight - 12) top = Math.max(12, y - h - 16);
    box.style.left = left + scrollX + 'px'; box.style.top = top + scrollY + 'px';
    box.style.visibility = '';
  }

  function openPop(el, x, y) {
    outline(el);
    var t = textOf(el);
    $('.target').textContent = t ? '“' + (t.length > 90 ? t.slice(0, 90) + '…' : t) + '”' : '';
    $('.target').hidden = !t;
    $('#hhr-t').value = '';
    place(pop, x, y);
    setTimeout(function () { $('#hhr-t').focus(); }, 30);
  }
  function closePop() { pop.hidden = true; draft = null; if (mode) hl.hidden = true; hoverEl = null; }
  $('.cancel').addEventListener('click', closePop);
  $('#hhr-t').addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); });
  $('.pop .save').addEventListener('click', save);

  function save() {
    var body = $('#hhr-t').value.trim();
    if (!body) { $('#hhr-t').focus(); return; }
    var name = 'Jo';
    var el = draft.el;
    var btn = $('.pop .save'); btn.disabled = true; btn.textContent = 'Saving…';
    api('POST', API, {
      page: PAGE, selector: selectorFor(el), tag: el.tagName.toLowerCase(), el_text: textOf(el).slice(0, 400),
      section: sectionFor(el), rel_x: draft.relX, rel_y: draft.relY, viewport_w: innerWidth, device: device(),
      author: name, body: body,
    }).then(function (c) {
      comments.push(c); closePop(); setMode(false); render(); say('Comment saved. Thank you!');
    }).catch(function () {
      say('That didn\'t save. Check your connection and try again.');
    }).then(function () { btn.disabled = false; btn.textContent = 'Save comment'; });
  }

  /* ---------- pins, list, bubble ---------- */
  function render() {
    var open = comments.filter(function (c) { return c.status !== 'done'; });
    var n = $('.n'); n.textContent = open.length; n.hidden = !open.length;
    list.innerHTML = comments.length ? comments.map(function (c, i) {
      return '<li class="' + (c.status === 'done' ? 'dn' : '') + '" data-id="' + c.id + '"><button class="item" type="button"><span class="num">' + (i + 1) + '</span><span class="txt"><b>' + esc(c.body) + '</b><small>' + esc(c.section || c.el_text || '').slice(0, 80) + (c.status === 'done' ? ' · done' : '') + '</small></span></button></li>';
    }).join('') : '<li class="none">No comments on this page yet.</li>';
    position();
  }

  function position() {
    var html = '';
    comments.forEach(function (c, i) {
      var el = resolve(c); if (!el) return;
      var r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
      var x = r.left + scrollX + r.width * (c.rel_x == null ? 0.5 : c.rel_x);
      var y = r.top + scrollY + r.height * (c.rel_y == null ? 0.5 : c.rel_y);
      html += '<button class="pin' + (c.status === 'done' ? ' dn' : '') + (String(c.id) === String(openId) ? ' act' : '') + '" type="button" data-id="' + c.id + '" style="left:' + x + 'px;top:' + y + 'px" aria-label="Comment ' + (i + 1) + '">' + (i + 1) + '</button>';
    });
    pins.innerHTML = html;
  }

  function showBubble(id, scroll) {
    var c = comments.filter(function (x) { return String(x.id) === String(id); })[0]; if (!c) return;
    var el = resolve(c);
    openId = c.id;
    var go = function () {
      var r = el ? el.getBoundingClientRect() : null;
      var x = r ? r.left + r.width * (c.rel_x == null ? .5 : c.rel_x) : innerWidth / 2;
      var y = r ? r.top + r.height * (c.rel_y == null ? .5 : c.rel_y) : 120;
      if (el) outline(el);
      bubble.innerHTML = '<p class="bb">' + esc(c.body).replace(/\n/g, '<br>') + '</p><p class="bm">' + esc(c.author || 'Jo') + ' · ' + new Date(c.created_at).toLocaleString('en-NZ', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + (c.status === 'done' ? ' · <b>done</b>' : '') + (el ? '' : '<br><i>This bit has moved since the comment was left.</i>') + '</p>' +
        '<div class="row"><button class="ghost del" type="button">Delete</button><button class="ghost edit" type="button">Edit</button><button class="save cl" type="button">Close</button></div>';
      place(bubble, x, y);
      bubble.querySelector('.cl').onclick = closeBubble;
      bubble.querySelector('.del').onclick = function () {
        api('DELETE', API + '/' + c.id).then(function () { comments = comments.filter(function (x) { return x !== c; }); closeBubble(); render(); say('Comment deleted'); });
      };
      bubble.querySelector('.edit').onclick = function () {
        bubble.querySelector('.bb').outerHTML = '<textarea class="ed" rows="4">' + esc(c.body) + '</textarea>';
        var b = bubble.querySelector('.edit'); b.textContent = 'Save'; b.className = 'save edit';
        bubble.querySelector('.ed').focus();
        b.onclick = function () {
          var v = bubble.querySelector('.ed').value.trim(); if (!v) return;
          api('PATCH', API + '/' + c.id, { body: v }).then(function (u) { Object.assign(c, u); closeBubble(); render(); say('Comment updated'); });
        };
      };
      position();
    };
    if (el && scroll) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(go, 500); } else go();
  }
  function closeBubble() { bubble.hidden = true; openId = null; if (!mode) hl.hidden = true; position(); }

  pins.addEventListener('click', function (e) {
    var p = e.target.closest('.pin'); if (!p) return;
    e.stopPropagation(); showBubble(p.dataset.id, false);
  });
  list.addEventListener('click', function (e) {
    var li = e.target.closest('li[data-id]'); if (!li) return;
    if (innerWidth < 760) panel.hidden = true;
    showBubble(li.dataset.id, true);
  });

  /* ---------- welcome ---------- */
  if (!store.get('welcomed')) {
    welcome.hidden = false;
    $('.go').addEventListener('click', function () {
      store.set('welcomed', '1'); welcome.hidden = true;
      tab.classList.add('pulse'); setTimeout(function () { tab.classList.remove('pulse'); }, 4000);
    });
  }

  /* ---------- load ---------- */
  api('GET', API + '?page=' + encodeURIComponent(PAGE)).then(function (rows) {
    comments = rows || []; render();
    var m = location.search.match(/[?&]comment=(\d+)/);
    if (m) setTimeout(function () { showBubble(m[1], true); }, 600);
  }).catch(function () {});

  var raf = 0;
  function later() { cancelAnimationFrame(raf); raf = requestAnimationFrame(position); }
  addEventListener('resize', later);
  addEventListener('scroll', later, { passive: true });
  addEventListener('load', later);
  document.addEventListener('toggle', later, true);
  setInterval(position, 1500); // accordions, steppers and animations move things around

  /* ---------- styles ---------- */
  function CSS() {
    return [
      ':host{all:initial}',
      '*{box-sizing:border-box;font-family:Figtree,system-ui,-apple-system,sans-serif}',
      'button{font:inherit;cursor:pointer}',
      '[hidden]{display:none!important}',
      '.hl{position:absolute;border:2.5px solid #245FCC;border-radius:10px;background:rgba(36,95,204,.08);pointer-events:none;transition:all .12s ease-out}',
      '.pins{position:absolute;top:0;left:0}',
      '.pin{position:absolute;transform:translate(-50%,-50%);width:30px;height:30px;border-radius:50% 50% 50% 4px;border:2.5px solid #fff;background:#245FCC;color:#fff;font-weight:700;font-size:13px;box-shadow:0 4px 12px rgba(15,42,92,.35);display:grid;place-items:center;padding:0;transition:transform .15s}',
      '.pin:hover,.pin.act{transform:translate(-50%,-50%) scale(1.15);background:#0F2A5C}',
      '.pin.dn{background:#7E8FB0}',
      '.tab{position:fixed;right:0;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 10px;border:0;border-radius:16px 0 0 16px;background:#0F2A5C;color:#fff;font-weight:700;font-size:13px;box-shadow:-6px 8px 24px -8px rgba(15,42,92,.5)}',
      '.tab svg{width:22px;height:22px;fill:#C8F169}',
      '.tab .tl{writing-mode:vertical-rl;transform:rotate(180deg);letter-spacing:.02em}',
      '.tab .n{background:#C8F169;color:#0F2A5C;border-radius:999px;min-width:22px;height:22px;display:grid;place-items:center;font-size:12px}',
      '.tab.on{background:#245FCC}',
      '.tab.pulse{animation:pulse 1.2s ease-in-out 3}',
      '@keyframes pulse{50%{box-shadow:-6px 8px 24px -8px rgba(15,42,92,.5),0 0 0 8px rgba(200,241,105,.6)}}',
      '.banner{position:fixed;left:50%;top:14px;transform:translateX(-50%);display:flex;align-items:center;gap:14px;padding:10px 10px 10px 20px;border-radius:999px;background:#0F2A5C;color:#fff;font-weight:600;font-size:15px;box-shadow:0 12px 30px -10px rgba(15,42,92,.6);white-space:nowrap}',
      '.banner .done{border:0;border-radius:999px;background:#C8F169;color:#0F2A5C;font-weight:700;padding:8px 16px}',
      '.pop,.bubble{position:absolute;width:340px;max-width:calc(100vw - 24px);background:#fff;border-radius:20px;padding:18px;box-shadow:0 24px 60px -16px rgba(15,42,92,.45),0 0 0 1px rgba(15,42,92,.08);color:#0F2A5C}',
      '.lbl{display:block;font-weight:700;font-size:16px;margin-bottom:6px}',
      '.target{font-size:13px;color:#5C6F94;margin-bottom:10px;line-height:1.4}',
      'textarea,input{width:100%;font-size:16px;color:#0F2A5C;border:1.5px solid #C9D6EE;border-radius:12px;padding:10px 12px;resize:vertical}',
      'textarea:focus,input:focus{outline:3px solid #C8F169;outline-offset:0;border-color:#0F2A5C}',
      '.who{margin-top:10px}.who label{display:block;font-size:13px;font-weight:600;margin-bottom:4px;color:#3A4F78}',
      '.row{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}',
      '.save{border:0;border-radius:999px;background:#0F2A5C;color:#fff;font-weight:700;padding:10px 18px}.save:disabled{opacity:.6}',
      '.ghost{border:1.5px solid #C9D6EE;border-radius:999px;background:#fff;color:#0F2A5C;font-weight:600;padding:9px 16px}',
      '.del{color:#B3261E}',
      '.bb{font-size:16px;line-height:1.5;margin:0 0 8px;white-space:normal}.bm{font-size:13px;color:#5C6F94;margin:0}',
      '.panel{position:fixed;right:64px;top:50%;transform:translateY(-50%);width:340px;max-width:calc(100vw - 80px);max-height:70vh;overflow:auto;background:#fff;border-radius:22px;padding:18px;box-shadow:0 24px 60px -16px rgba(15,42,92,.45),0 0 0 1px rgba(15,42,92,.08);color:#0F2A5C}',
      '.ph{display:flex;justify-content:space-between;align-items:center}.ph h2{font-size:17px;margin:0}',
      '.x{border:0;background:none;font-size:26px;line-height:1;color:#5C6F94;padding:0 4px}',
      '.add{width:100%;margin:14px 0 6px;border:0;border-radius:999px;background:#C8F169;color:#0F2A5C;font-weight:700;padding:12px}',
      '.list{list-style:none;margin:8px 0 0;padding:0}',
      '.item{display:flex;gap:10px;width:100%;text-align:left;border:0;background:none;padding:10px 6px;border-radius:12px;color:#0F2A5C}.item:hover{background:#F3F6FC}',
      '.num{flex:none;width:24px;height:24px;border-radius:50%;background:#245FCC;color:#fff;font-size:12px;font-weight:700;display:grid;place-items:center}',
      '.dn .num{background:#7E8FB0}.dn b{text-decoration:line-through;opacity:.6}',
      '.txt b{display:block;font-weight:600;font-size:15px;line-height:1.35}.txt small{display:block;color:#5C6F94;font-size:12px;margin-top:2px}',
      '.none{color:#5C6F94;font-size:14px;padding:8px 4px}',
      '.tip{font-size:13px;color:#5C6F94;margin:12px 0 0;line-height:1.45}',
      '.welcome{position:fixed;inset:0;background:rgba(15,42,92,.45);display:grid;place-items:center;padding:16px}',
      '.wc{background:#fff;border-radius:26px;padding:30px 28px;max-width:440px;width:100%;color:#0F2A5C;box-shadow:0 30px 70px -20px rgba(15,42,92,.6)}',
      '.wc .lead{font-size:18px;color:#0F2A5C;font-weight:600}',
      '.wc h2{font-family:"League Spartan",Figtree,sans-serif;font-size:26px;margin:0 0 10px;line-height:1.15}',
      '.wc p{font-size:16px;line-height:1.5;margin:0 0 12px;color:#3A4F78}.wc .sm{font-size:14px}',
      '.wc ol{margin:0 0 12px;padding-left:22px;font-size:16px;line-height:1.7}',
      '.wc .go{width:100%;margin-top:16px;padding:14px}',
      '.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0F2A5C;color:#fff;padding:12px 20px;border-radius:999px;font-weight:600;font-size:15px;box-shadow:0 12px 30px -10px rgba(15,42,92,.6)}',
      '@media (max-width:760px){.panel{right:56px;width:auto;left:12px;max-width:none}.banner{top:auto;bottom:88px;font-size:14px}.banner span{white-space:normal}.tab{padding:12px 8px}}',
    ].join('\n');
  }
})();
