// Hire Health site review: serves the built pages behind a shared password,
// adds a click-to-comment layer, and stores comments in D1.

const SITE_COOKIE = 'hhr_site';
const ADMIN_COOKIE = 'hhr_admin';
const MAX_AGE = 60 * 60 * 24 * 60; // 60 days

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain', 'x-robots-tag': 'noindex, nofollow' } });
    }
    if (path === '/_review/login') return login(request, env, url, 'site');
    if (path === '/_review/admin/login') return login(request, env, url, 'admin');
    if (path === '/_review/logout') {
      return redirect('/', [clearCookie(SITE_COOKIE), clearCookie(ADMIN_COOKIE)]);
    }

    const isAdmin = await hasCookie(request, env, ADMIN_COOKIE, 'admin');
    const isSite = isAdmin || (await hasCookie(request, env, SITE_COOKIE, 'site'));

    if (path.startsWith('/_review/admin') || path.startsWith('/_review/export')) {
      if (!isAdmin) return redirect('/_review/admin/login?next=' + encodeURIComponent(path + url.search));
      if (path.startsWith('/_review/export')) return exportComments(env, url);
      return adminPage(env, url);
    }

    if (!isSite) {
      if (path.startsWith('/_review/api')) return json({ error: 'auth' }, 401);
      return loginPage('site', path + url.search);
    }

    if (path.startsWith('/_review/api/comments')) return commentsApi(request, env, url, isAdmin);

    // Pages that only exist for the design workflow
    if (path === '/index' || path === '/index.html' || path === '/m' || path === '/m.html' ||
        path === '/home' || path === '/home.html' || path === '/home-mobile' || path === '/home-mobile.html') {
      return redirect('/' + url.search + url.hash);
    }

    let assetReq = request;
    if (path === '/') {
      const mobile = isMobile(request);
      const u = new URL(request.url);
      u.pathname = mobile ? '/home-mobile' : '/home';
      assetReq = new Request(u, request);
    }

    let res = await env.ASSETS.fetch(assetReq);
    // Asset redirects for "/" internals must not leak to the browser
    if (path === '/' && res.status >= 300 && res.status < 400) {
      const loc = new URL(res.headers.get('location'), url);
      res = await env.ASSETS.fetch(new Request(loc, request));
    }
    if (res.status === 404) return notFound();

    const type = res.headers.get('content-type') || '';
    const headers = new Headers(res.headers);
    headers.set('x-robots-tag', 'noindex, nofollow');
    if (!type.includes('text/html')) {
      return new Response(res.body, { status: res.status, headers });
    }
    headers.set('cache-control', 'no-store');
    const out = new Response(res.body, { status: res.status, headers });
    return rewriteHtml(out, path === '/');
  },
};

/* ---------- HTML rewriting ---------- */

function rewriteHtml(res, isHome) {
  // The home page export wraps one document in another, so inject only once
  let headDone = false, bodyDone = false, titleDone = false;
  const fixHref = {
    element(el) {
      const h = el.getAttribute('href');
      if (!h) return;
      if (/^(home|home-mobile|index)\.html(#|$)/.test(h)) el.setAttribute('href', '/' + h.replace(/^[^#]*/, ''));
      else if (/^m\.html/.test(h)) el.setAttribute('href', '/');
    },
  };
  return new HTMLRewriter()
    .on('nav.hh-chip', { element: (el) => el.remove() })
    .on('nav.chip', { element: (el) => el.remove() })
    .on('a[href]', fixHref)
    .on('title', {
      element(el) {
        if (titleDone) return; titleDone = true;
        if (isHome) el.setInnerContent('Hire Health · Holter and blood pressure monitor hire in NZ');
      },
    })
    .on('head', {
      element(el) {
        if (headDone) return; headDone = true;
        el.append('<meta name="robots" content="noindex, nofollow">', { html: true });
        el.append('<link rel="stylesheet" href="/_review/review.css">', { html: true });
      },
    })
    .on('body', {
      element(el) {
        if (bodyDone) return; bodyDone = true;
        el.append('<script src="/_review/review.js" defer></script>', { html: true });
      },
    })
    .transform(res);
}

function isMobile(request) {
  if (request.headers.get('sec-ch-ua-mobile') === '?1') return true;
  const ua = request.headers.get('user-agent') || '';
  return /Mobi|Android|iPhone|iPod/i.test(ua) && !/iPad|Tablet/i.test(ua);
}

/* ---------- Auth ---------- */

async function sign(env, value) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.COOKIE_SECRET || 'dev-secret'),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c]));
}

async function hasCookie(request, env, name, role) {
  const raw = request.headers.get('cookie') || '';
  const m = raw.match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  if (!m) return false;
  // Re-sign with the current password so changing a password logs everyone out
  const expected = await sign(env, role + ':' + (role === 'admin' ? env.ADMIN_PASSWORD : env.SITE_PASSWORD));
  return m[1] === expected;
}

function cookie(name, value) {
  return `${name}=${value}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}
function clearCookie(name) {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function safeNext(n) {
  return n && n.startsWith('/') && !n.startsWith('//') ? n : '/';
}

async function login(request, env, url, role) {
  const next = safeNext(url.searchParams.get('next'));
  if (request.method !== 'POST') return loginPage(role, next);
  const form = await request.formData();
  const pw = String(form.get('password') || '').trim();
  const want = role === 'admin' ? env.ADMIN_PASSWORD : env.SITE_PASSWORD;
  const nextPost = safeNext(String(form.get('next') || next));
  if (!want || !timingSafeEqual(pw.toLowerCase(), String(want).toLowerCase())) {
    return loginPage(role, nextPost, true);
  }
  const name = role === 'admin' ? ADMIN_COOKIE : SITE_COOKIE;
  const value = await sign(env, role + ':' + want);
  return redirect(nextPost, [cookie(name, value)]);
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function redirect(to, cookies = []) {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  cookies.forEach((c) => h.append('set-cookie', c));
  return new Response(null, { status: 303, headers: h });
}

/* ---------- Comments API ---------- */

const now = () => new Date().toISOString();
const clip = (s, n) => (s == null ? null : String(s).slice(0, n));

async function commentsApi(request, env, url, isAdmin) {
  const m = url.pathname.match(/^\/_review\/api\/comments(?:\/(\d+))?$/);
  if (!m) return json({ error: 'not found' }, 404);
  const id = m[1] ? Number(m[1]) : null;

  if (request.method === 'GET') {
    const page = url.searchParams.get('page');
    const q = page
      ? env.DB.prepare('SELECT * FROM comments WHERE deleted = 0 AND page = ? ORDER BY id').bind(page)
      : env.DB.prepare('SELECT page, COUNT(*) AS n FROM comments WHERE deleted = 0 GROUP BY page');
    const { results } = await q.all();
    return json(results);
  }

  if (request.method === 'POST' && !id) {
    const b = await request.json().catch(() => null);
    if (!b || !b.body || !String(b.body).trim() || !b.page) return json({ error: 'missing' }, 400);
    const t = now();
    const row = await env.DB.prepare(
      `INSERT INTO comments (page, selector, tag, el_text, section, rel_x, rel_y, viewport_w, device, author, body, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`
    ).bind(
      clip(b.page, 200), clip(b.selector, 1000), clip(b.tag, 20), clip(b.el_text, 400), clip(b.section, 200),
      num(b.rel_x), num(b.rel_y), num(b.viewport_w), clip(b.device, 20), clip(b.author, 80),
      clip(String(b.body).trim(), 4000), t, t
    ).first();
    return json(row, 201);
  }

  if (id && request.method === 'PATCH') {
    const b = await request.json().catch(() => ({}));
    const sets = [], vals = [];
    if (typeof b.body === 'string' && b.body.trim()) { sets.push('body = ?'); vals.push(clip(b.body.trim(), 4000)); }
    if (b.status === 'open' || b.status === 'done') { sets.push('status = ?'); vals.push(b.status); }
    if (!sets.length) return json({ error: 'nothing to change' }, 400);
    sets.push('updated_at = ?'); vals.push(now());
    const row = await env.DB.prepare(`UPDATE comments SET ${sets.join(', ')} WHERE id = ? AND deleted = 0 RETURNING *`)
      .bind(...vals, id).first();
    return row ? json(row) : json({ error: 'not found' }, 404);
  }

  if (id && request.method === 'DELETE') {
    await env.DB.prepare('UPDATE comments SET deleted = 1, updated_at = ? WHERE id = ?').bind(now(), id).run();
    return json({ ok: true });
  }

  return json({ error: 'method' }, 405);
}

const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
}

/* ---------- Export ---------- */

async function allComments(env, includeDone = true) {
  const { results } = await env.DB.prepare(
    `SELECT * FROM comments WHERE deleted = 0 ${includeDone ? '' : "AND status = 'open'"} ORDER BY page, id`
  ).all();
  return results;
}

async function exportComments(env, url) {
  const fmt = url.pathname.split('.').pop();
  const rows = await allComments(env, url.searchParams.get('open') !== '1');
  const stamp = new Date().toISOString().slice(0, 10);
  const dl = (body, type, ext) => new Response(body, {
    headers: {
      'content-type': type, 'cache-control': 'no-store',
      'content-disposition': `attachment; filename="hire-health-comments-${stamp}.${ext}"`,
    },
  });
  if (fmt === 'csv') {
    const cols = ['id', 'page', 'section', 'tag', 'el_text', 'body', 'author', 'status', 'device', 'viewport_w', 'created_at', 'selector'];
    const esc = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    return dl([cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n'), 'text/csv; charset=utf-8', 'csv');
  }
  if (fmt === 'md') {
    let md = `# Hire Health site comments (${stamp})\n\n${rows.length} comments.\n`;
    let page = null;
    for (const r of rows) {
      if (r.page !== page) { page = r.page; md += `\n## ${page}\n`; }
      md += `\n### #${r.id}${r.status === 'done' ? ' (done)' : ''}${r.section ? ' · ' + r.section : ''}\n`;
      md += `- On: <${r.tag || 'element'}> "${(r.el_text || '').replace(/\s+/g, ' ').slice(0, 160)}"\n`;
      md += `- Comment (${r.author || 'Reviewer'}, ${r.device || ''} ${r.created_at.slice(0, 16).replace('T', ' ')} UTC):\n\n  > ${r.body.replace(/\n/g, '\n  > ')}\n`;
      md += `- Selector: \`${r.selector || ''}\`\n`;
    }
    return dl(md, 'text/markdown; charset=utf-8', 'md');
  }
  return dl(JSON.stringify(rows, null, 2), 'application/json', 'json');
}

/* ---------- Pages ---------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const BASE_CSS = `
*{box-sizing:border-box}body{margin:0;font-family:Figtree,system-ui,sans-serif;color:#0F2A5C;background:#F3F6FC}
a{color:#2453B3}h1{font-family:'League Spartan',Figtree,sans-serif;letter-spacing:-.01em}
.btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:999px;background:#0F2A5C;color:#fff;font:600 16px Figtree,sans-serif;padding:14px 24px;cursor:pointer;text-decoration:none}
.btn.lime{background:#C8F169;color:#0F2A5C}.btn.ghost{background:#fff;color:#0F2A5C;border:1.5px solid #C9D6EE}
`;
const FONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=League+Spartan:wght@600;700&family=Figtree:wght@400;500;600;700&display=swap">';

function shell(title, body, extraCss = '') {
  return new Response(`<!doctype html><html lang="en-NZ"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title>${FONTS}<style>${BASE_CSS}${extraCss}</style></head><body>${body}</body></html>`, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
  });
}

const LOGO = `<svg viewBox="0 0 100 92" width="44" height="40" aria-hidden="true"><defs><clipPath id="lgH"><rect x="0" y="0" width="100" height="47"/></clipPath></defs><path d="M50 88 C22 68 4 52 4 31 C4 16 15 5 29 5 C38 5 45 10 50 18 C55 10 62 5 71 5 C85 5 96 16 96 31 C96 52 78 68 50 88 Z" fill="#245FCC"/><path d="M50 88 C22 68 4 52 4 31 C4 16 15 5 29 5 C38 5 45 10 50 18 C55 10 62 5 71 5 C85 5 96 16 96 31 C96 52 78 68 50 88 Z" fill="#3871DC" clip-path="url(#lgH)"/><path d="M9 47 H29 L33 41 L37 47 H41 L46.5 25 L53 69 L58 39 L61.5 47 H91" fill="none" stroke="#FFFFFF" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function loginPage(role, next, failed = false) {
  const admin = role === 'admin';
  const action = admin ? '/_review/admin/login' : '/_review/login';
  return shell(admin ? 'Comments' : 'Hire Health website preview', `
<main class="wrap"><div class="card">
  <div class="brand">${LOGO}<span>HIRE HEALTH</span></div>
  <h1>${admin ? 'Comments dashboard' : 'Your new website preview'}</h1>
  <p>${admin ? 'Enter the admin password to see and export every comment.' : 'Enter the password we sent you to have a look around. You can click on anything and leave a comment.'}</p>
  <form method="post" action="${action}">
    <input type="hidden" name="next" value="${esc(next)}">
    <label for="pw">Password</label>
    <input id="pw" name="password" type="password" autocomplete="current-password" autofocus required>
    ${failed ? '<p class="err" role="alert">That password didn\'t match. Check for typos and try again.</p>' : ''}
    <button class="btn" type="submit">${admin ? 'Open dashboard' : 'Open the preview'}</button>
  </form>
</div></main>`, `
.wrap{min-height:100vh;display:grid;place-items:center;padding:24px;background:linear-gradient(160deg,#E6EDFA,#F7F9FD)}
.card{background:#fff;border-radius:28px;padding:44px 40px;max-width:440px;width:100%;box-shadow:0 30px 60px -30px rgba(15,42,92,.35)}
.brand{display:flex;align-items:center;gap:10px;font:700 22px 'League Spartan',sans-serif}
h1{font-size:32px;margin:28px 0 8px}p{font-size:17px;line-height:1.5;color:#3A4F78;margin:0 0 24px}
label{display:block;font-weight:600;margin-bottom:8px}
input[type=password]{width:100%;font:500 18px Figtree,sans-serif;padding:14px 16px;border-radius:14px;border:1.5px solid #C9D6EE;margin-bottom:16px;color:#0F2A5C}
input:focus{outline:3px solid #C8F169;outline-offset:1px;border-color:#0F2A5C}
.err{color:#B3261E;font-weight:600;font-size:15px;margin:-6px 0 16px}.btn{width:100%;justify-content:center}`);
}

function notFound() {
  const r = shell('Page not found · Hire Health', `<main style="min-height:100vh;display:grid;place-items:center;padding:24px;text-align:center"><div><h1 style="font-size:40px">That page isn't part of the preview yet</h1><p style="font-size:18px;color:#3A4F78">It may be a page we haven't designed, or a link that will work once the shop is live.</p><p><a class="btn" href="/">Back to the home page</a></p></div></main>`);
  return new Response(r.body, { status: 404, headers: r.headers });
}

async function adminPage(env, url) {
  const show = url.searchParams.get('show') || 'open';
  let rows = await allComments(env, true);
  const counts = { all: rows.length, open: rows.filter((r) => r.status === 'open').length, done: rows.filter((r) => r.status === 'done').length };
  if (show !== 'all') rows = rows.filter((r) => r.status === show);
  const byPage = {};
  rows.forEach((r) => (byPage[r.page] ||= []).push(r));
  const tab = (k, label) => `<a class="tab${show === k ? ' on' : ''}" href="?show=${k}">${label} <b>${counts[k]}</b></a>`;
  const groups = Object.keys(byPage).map((p) => `
    <section><h2><a href="${esc(p)}" target="_blank">${esc(p)}</a> <span>${byPage[p].length}</span></h2>
    ${byPage[p].map((r) => `
      <article class="c ${r.status}" data-id="${r.id}">
        <div class="meta"><b>#${r.id}</b> · ${esc(r.author || 'Reviewer')} · ${esc((r.created_at || '').slice(0, 16).replace('T', ' '))} UTC · ${esc(r.device || '')}${r.viewport_w ? ' ' + r.viewport_w + 'px' : ''}</div>
        <p class="body">${esc(r.body).replace(/\n/g, '<br>')}</p>
        <div class="on">${r.section ? '<span class="sec">' + esc(r.section) + '</span>' : ''}&lt;${esc(r.tag || 'element')}&gt; ${esc((r.el_text || '').replace(/\s+/g, ' ').slice(0, 180))}</div>
        <div class="acts">
          <a class="btn ghost sm" href="${esc(r.page)}?comment=${r.id}" target="_blank">View on page</a>
          <button class="btn sm ${r.status === 'done' ? 'ghost' : 'lime'}" data-toggle="${r.status === 'done' ? 'open' : 'done'}">${r.status === 'done' ? 'Reopen' : 'Mark done'}</button>
          <button class="btn ghost sm del" data-del>Delete</button>
        </div>
      </article>`).join('')}</section>`).join('');
  return shell('Comments · Hire Health preview', `
<header><div class="brand">${LOGO}<span>Preview comments</span></div>
  <nav class="exp"><span>Export</span><a href="/_review/export.md">Markdown</a><a href="/_review/export.csv">CSV</a><a href="/_review/export.json">JSON</a></nav></header>
<main>
  <div class="tabs">${tab('open', 'Open')}${tab('done', 'Done')}${tab('all', 'All')}</div>
  ${groups || '<p class="empty">No comments here yet.</p>'}
</main>
<script>
document.addEventListener('click', async (e) => {
  const a = e.target.closest('article'); if (!a) return;
  const id = a.dataset.id;
  const t = e.target.closest('[data-toggle]');
  if (t) { await fetch('/_review/api/comments/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: t.dataset.toggle }) }); location.reload(); }
  if (e.target.closest('[data-del]') && confirm('Delete comment #' + id + '?')) { await fetch('/_review/api/comments/' + id, { method: 'DELETE' }); a.remove(); }
});
</script>`, `
header{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:16px;padding:20px 32px;background:#fff;border-bottom:1px solid #E1E8F5;position:sticky;top:0;z-index:2}
.brand{display:flex;align-items:center;gap:10px;font:700 20px 'League Spartan',sans-serif}
.exp{display:flex;gap:8px;align-items:center;font-weight:600}.exp span{color:#5C6F94;margin-right:4px}
.exp a{padding:8px 14px;border-radius:999px;background:#E6EDFA;text-decoration:none;color:#0F2A5C}
main{max-width:960px;margin:0 auto;padding:28px 24px 80px}
.tabs{display:flex;gap:8px;margin-bottom:24px}.tab{padding:10px 18px;border-radius:999px;background:#fff;border:1.5px solid #C9D6EE;text-decoration:none;color:#0F2A5C;font-weight:600}
.tab.on{background:#0F2A5C;color:#fff;border-color:#0F2A5C}.tab b{opacity:.7;margin-left:4px}
h2{font-size:18px;margin:32px 0 12px}h2 span{font-size:14px;background:#E6EDFA;border-radius:999px;padding:2px 10px;margin-left:6px}
.c{background:#fff;border-radius:18px;padding:18px 20px;margin-bottom:12px;border:1px solid #E1E8F5}.c.done{opacity:.6}
.meta{font-size:13px;color:#5C6F94}.body{font-size:17px;line-height:1.5;margin:8px 0}
.on{font-size:13px;color:#5C6F94;background:#F3F6FC;border-radius:10px;padding:8px 10px;font-family:ui-monospace,monospace;word-break:break-word}
.sec{font-family:Figtree,sans-serif;font-weight:600;color:#0F2A5C;margin-right:6px}
.acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}.sm{font-size:14px;padding:8px 14px}.del{color:#B3261E}
.empty{color:#5C6F94;font-size:17px}`);
}
