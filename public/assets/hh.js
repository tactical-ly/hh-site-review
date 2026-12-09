/* Hire Health, option C behaviour layer. Static-safe: nothing hides unless .hh-motion is set. */
(function () {
  var d = document, root = d.documentElement;
  try { if (window.self !== window.top) root.classList.add('in-frame'); } catch (e) { root.classList.add('in-frame'); }

  // Header: deeper shadow on scroll, mobile menu
  var bar = d.querySelector('.bar');
  if (bar) {
    var onS = function () { bar.classList.toggle('is-scrolled', scrollY > 8); };
    addEventListener('scroll', onS, { passive: true }); onS();
    var mb = bar.querySelector('.menu-btn');
    if (mb) mb.addEventListener('click', function () {
      var open = bar.classList.toggle('is-open');
      mb.setAttribute('aria-expanded', open);
    });
  }

  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Scroll reveals: once per element, in batches
  if ('IntersectionObserver' in window && location.search.indexOf('static') < 0) {
    root.classList.add('hh-motion');
    var GAPS = [0, 80, 140, 190, 230, 260];
    var auto = d.querySelectorAll('main > section:not(.phero):not(.no-r) > .wrap > *, main > section:not(.phero):not(.no-r) > .wrap > .grid2 > *, main > section:not(.phero):not(.no-r) > .wrap > .grid3 > *, main > section:not(.phero):not(.no-r) > .wrap > .grid4 > *');
    Array.prototype.forEach.call(auto, function (el) {
      if (el.matches('.grid2,.grid3,.grid4,.faq-wrap,.pdp,.cart,.guide')) return;
      el.setAttribute('data-r', '');
    });
    var io = new IntersectionObserver(function (es) {
      var b = es.filter(function (e) { return e.isIntersecting; }).map(function (e) { return e.target; });
      b.forEach(function (el, i) {
        el.style.setProperty('--d', (i < GAPS.length ? GAPS[i] : 260) + 'ms');
        el.classList.add('is-in'); io.unobserve(el);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    Array.prototype.forEach.call(d.querySelectorAll('[data-r], .steps-line'), function (el) { io.observe(el); });
  }

  // Light parallax on photos and floating cards (half of option B, no rotation)
  var pars = d.querySelectorAll('[data-par]');
  if (pars.length && !reduce) {
    var tick = false;
    var run = function () {
      tick = false;
      var vh = innerHeight;
      Array.prototype.forEach.call(pars, function (el) {
        var r = el.parentNode.getBoundingClientRect();
        var mid = r.top + r.height / 2 - vh / 2;
        el.style.transform = 'translate3d(0,' + (mid * -parseFloat(el.dataset.par)).toFixed(1) + 'px,0)';
      });
    };
    addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(run); } }, { passive: true });
    run();
  }

  // Steps line: draw a heartbeat path across the step nodes
  Array.prototype.forEach.call(d.querySelectorAll('.steps-line'), function (svg) {
    var ol = svg.parentNode, w = ol.clientWidth;
    if (!w) return;
    var nodes = ol.querySelectorAll('.node'), xs = [];
    Array.prototype.forEach.call(nodes, function (n) { var r = n.getBoundingClientRect(), o = ol.getBoundingClientRect(); xs.push(r.left - o.left + r.width / 2); });
    var y = 40, dd = 'M0 ' + y, last = 0;
    xs.forEach(function (x, i) {
      var s = (last + x) / 2 - 28;
      if (i === 0) s = Math.max(10, x - 120);
      dd += ' H' + s + ' L' + (s + 6) + ' ' + (y + 6) + ' L' + (s + 14) + ' ' + (y - 30) + ' L' + (s + 22) + ' ' + (y + 22) + ' L' + (s + 28) + ' ' + y + ' H' + x;
      last = x;
    });
    dd += ' H' + w;
    svg.setAttribute('viewBox', '0 0 ' + w + ' 80');
    var p = svg.querySelector('path'); p.setAttribute('d', dd); p.setAttribute('pathLength', '1');
  });

  // Mobile sticky bar: up once the main button scrolls away
  var sb = d.querySelector('.sticky-buy'), trg = d.querySelector('[data-sticky-trigger]');
  if (sb && trg && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (e) {
      sb.classList.toggle('is-up', !e[0].isIntersecting && e[0].boundingClientRect.top < 0);
    }).observe(trg);
  }

  // Tabs
  Array.prototype.forEach.call(d.querySelectorAll('[role="tablist"]'), function (tl) {
    var tabs = tl.querySelectorAll('[role="tab"]');
    Array.prototype.forEach.call(tabs, function (t) {
      t.addEventListener('click', function () {
        Array.prototype.forEach.call(tabs, function (o) {
          var on = o === t; o.setAttribute('aria-selected', on);
          var p = d.getElementById(o.getAttribute('aria-controls')); if (p) p.classList.toggle('on', on);
        });
      });
    });
  });

  // Table of contents highlight
  var toc = d.querySelectorAll('.toc a');
  if (toc.length && 'IntersectionObserver' in window) {
    var map = {};
    Array.prototype.forEach.call(toc, function (a) { map[a.getAttribute('href').slice(1)] = a; });
    var tio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        Array.prototype.forEach.call(toc, function (a) { a.classList.remove('on'); });
        if (map[e.target.id]) map[e.target.id].classList.add('on');
      });
    }, { rootMargin: '-30% 0px -60% 0px' });
    Object.keys(map).forEach(function (id) { var el = d.getElementById(id); if (el) tio.observe(el); });
  }

  // Gallery thumbnails
  Array.prototype.forEach.call(d.querySelectorAll('.thumbs button'), function (b) {
    b.addEventListener('click', function () {
      var g = b.closest('.gallery'), img = g.querySelector('.gallery-main img');
      Array.prototype.forEach.call(g.querySelectorAll('.thumbs button'), function (o) { o.setAttribute('aria-pressed', o === b); });
      if (b.dataset.src) { img.removeAttribute('srcset'); img.src = b.dataset.src; img.alt = b.dataset.alt || ''; g.querySelector('.gallery-main').classList.toggle('is-photo', b.hasAttribute('data-photo')); }
    });
  });

  // Buy box: live price, deposit, reveal fields, Add to cart stays off until required fields are in
  var buy = d.querySelector('[data-buy]');
  if (buy) {
    var prices = JSON.parse(buy.dataset.prices);
    var $ = function (s) { return buy.querySelector(s); };
    var val = function (n) { var c = buy.querySelector('input[name="' + n + '"]:checked'); return c ? c.value : null; };
    var money = function (n) { return '$' + n; };
    var add = $('[data-add]'), need = $('[data-need]');
    var steps = Array.prototype.slice.call(buy.querySelectorAll('[data-step]'));
    var summary = function (st) {
      var k = st.dataset.kind;
      if (k === 'len') { var l = val('len'); return l ? l + ' hours · ' + money(prices[l][val('csc') === 'yes' ? 1 : 0]) : ''; }
      if (k === 'csc') return !val('csc') ? '' : val('csc') === 'yes' ? 'Yes, Community Services Card rate' : 'No, standard rate';
      if (k === 'for') { if (val('for') !== 'else') return 'Me'; var n = $('#pn'); return 'Someone else' + (n && n.value.trim() ? ': ' + n.value.trim() : ''); }
      if (k === 'gp') { var g = $('#gp'); return g && g.value.trim() ? g.value.trim() : 'Not added. We\'ll email the report to you.'; }
      if (k === 'details') return 'Details added';
      return '';
    };
    var stepMissing = function (st) {
      var m = [];
      Array.prototype.forEach.call(st.querySelectorAll('[data-required]'), function (el) {
        var blk = el.closest('[data-when]'); if (blk && !blk.classList.contains('is-on')) return;
        var ok = el.matches('fieldset') ? !!el.querySelector('input:checked') : el.value.trim().length > 0;
        if (!ok) m.push(el.dataset.required);
      });
      return m;
    };
    var openStep = function (i) {
      steps.forEach(function (st, j) {
        var on = j === i; st.classList.toggle('is-open', on);
        st.querySelector('[data-step-h]').setAttribute('aria-expanded', on ? 'true' : 'false');
        if (on) st.classList.remove('is-locked');
      });
    };
    steps.forEach(function (st) {
      if (!st.hasAttribute('data-auto')) return;
      st.addEventListener('change', function (e) {
        if (e.target.type !== 'radio') return;
        update();
        if (st.querySelector('[data-when].is-on')) return;
        setTimeout(function () { st.querySelector('[data-step-go]').click(); }, 280);
      });
    });
    steps.forEach(function (st, i) {
      st.querySelector('[data-step-go]').addEventListener('click', function () {
        var m = stepMissing(st), err = st.querySelector('[data-step-err]');
        if (m.length) { err.textContent = 'Still needed: ' + m.join(', '); return; }
        err.textContent = ''; st.classList.add('is-done'); st.classList.remove('is-locked');
        var next = -1;
        for (var j = i + 1; j < steps.length; j++) { if (!steps[j].classList.contains('is-done')) { next = j; break; } }
        if (next < 0) { for (var k = 0; k < steps.length; k++) { if (!steps[k].classList.contains('is-done')) { next = k; break; } } }
        openStep(next);
        if (next < 0) add.focus({ preventScroll: true });
        update();
      });
      st.querySelector('[data-step-h]').addEventListener('click', function () {
        if (st.classList.contains('is-locked')) return;
        openStep(st.classList.contains('is-open') && st.classList.contains('is-done') ? -1 : i);
      });
    });
    var update = function () {
      var keys = Object.keys(prices), picked = buy.dataset.single ? keys[0] : val('len'), len = picked || keys[0];
      var csc = val('csc') === 'yes';
      var p = prices[len], hire = csc ? p[1] : p[0], dep = 100;
      var from = !picked ? 'From ' + money(Math.min.apply(null, keys.map(function (k) { return prices[k][csc ? 1 : 0]; }))) : money(hire);
      Array.prototype.forEach.call(d.querySelectorAll('[data-price]'), function (el) { el.textContent = from; });
      Array.prototype.forEach.call(d.querySelectorAll('[data-len-label]'), function (el) { el.textContent = picked ? (buy.dataset.single ? '24' : len) + ' hour hire' : 'Hire (pick a length)'; });
      var pt = $('.paytoday'); if (pt) pt.classList.toggle('is-wait', buy.dataset.single ? !val('csc') : !picked);
      $('[data-dep]').textContent = money(dep);
      $('[data-hire]').textContent = picked ? money(hire) : '–';
      $('[data-total]').textContent = picked ? money(hire + dep) : '–';
      var csc4 = $('[data-csc-note]'); if (csc4) csc4.textContent = csc ? 'Community Services Card rate' : 'Standard rate';
      // reveal blocks
      Array.prototype.forEach.call(buy.querySelectorAll('[data-when]'), function (el) {
        var w = el.dataset.when.split('='); el.classList.toggle('is-on', val(w[0]) === w[1]);
      });
      // required checks
      var missing = [];
      Array.prototype.forEach.call(buy.querySelectorAll('[data-required]'), function (el) {
        var blk = el.closest('[data-when]'); if (blk && !blk.classList.contains('is-on')) return;
        var ok;
        if (el.matches('fieldset')) ok = !!el.querySelector('input:checked');
        else ok = el.value.trim().length > 0;
        if (!ok) missing.push(el.dataset.required);
      });
      steps.forEach(function (st) { if (st.hasAttribute('data-auto')) st.classList.toggle('needs-go', !!st.querySelector('[data-when].is-on')); });
      var stepsLeft = steps.filter(function (st) { return !st.classList.contains('is-done'); }).length;
      steps.forEach(function (st) { var sm = st.querySelector('[data-sum]'); if (sm) sm.textContent = summary(st); });
      add.disabled = missing.length > 0 || stepsLeft > 0;
      need.innerHTML = stepsLeft ? 'Finish the ' + (stepsLeft === 1 ? 'last step' : stepsLeft + ' steps') + ' above to add it to your cart.' : missing.length ? 'Still needed: ' + missing.join(', ') : '<span style="color:#3B6B12">All set. You can add it to your cart.</span>';
    };
    buy.addEventListener('input', update); buy.addEventListener('change', update);
    // "None of these" clears the rest, and the rest clear "None of these"
    var none = buy.querySelector('input[data-none]');
    if (none) buy.addEventListener('change', function (e) {
      if (e.target.type !== 'checkbox') return;
      var all = buy.querySelectorAll('[data-check-group] input');
      if (e.target === none && none.checked) Array.prototype.forEach.call(all, function (c) { if (c !== none) c.checked = false; });
      else if (e.target !== none && e.target.checked) none.checked = false;
    });
    add.addEventListener('click', function (e) { e.preventDefault(); location.href = 'cart.html'; });
    update();
  }
})();
