// Local preview of the site, for reviewing changes before anything is pushed or deployed.
//
//   node scripts/dev-local.mjs [port] [--offline]        (default port 8888; npm run dev:local)
//
// - Serves the repository exactly as Netlify would: the rewrites, the forced 404s and the Content-Security-Policy header are all read from
//   netlify.toml, so a CSP violation shows up in the browser console here too.
// - Sign-in is off (/me answers 404), so the page behaves like the signed-out site.
// - Public data: GET /api/v1/* is forwarded read-only to the live site (API_ORIGIN, default https://interviewsyntax.netlify.app), so you
//   see the real question lists. Analytics pings are answered locally and never sent. With --offline the 45 System design question
//   titles come from tests/fixtures instead and everything else answers 404.
// - Never writes anything, never contacts the backend directly, needs no secret.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const offline = args.includes('--offline');
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? 8888);
const API_ORIGIN = process.env.API_ORIGIN ?? 'https://interviewsyntax.netlify.app';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const toml = (await readFile(join(ROOT, 'netlify.toml'), 'utf8')).replace(/\r\n/g, '\n');
const redirects = [...toml.matchAll(/\[\[redirects\]\]([\s\S]*?)(?=\n\[\[|\n\[|$)/g)].map((m) => ({
  from: /from = "([^"]+)"/.exec(m[1])[1], to: /to = "([^"]+)"/.exec(m[1])[1], status: Number(/status = (\d+)/.exec(m[1])[1]), force: /force = true/.test(m[1]),
}));
const toRegex = (from) => new RegExp(`^${from.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
const csp = /Content-Security-Policy = "([^"]+)"/.exec(toml)[1];
const fileOf = (path) => (path === '/' ? '/index.html' : path);
const read = (file) => {
  const abs = normalize(join(ROOT, file));
  return abs.startsWith(ROOT) ? readFile(abs).catch(() => null) : Promise.resolve(null);
};

const headers = (type, extra = {}) => ({
  'Content-Type': type, 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': 'no-store', ...extra,
});
const json = (res, status, body) => { res.writeHead(status, headers('application/json')); res.end(JSON.stringify(body)); };

async function publicApi(req, res, url) {
  if (url.pathname === '/api/v1/ping') { res.writeHead(204, headers('text/plain')); return res.end(); }
  if (req.method !== 'GET') return json(res, 405, { error: { code: 'read_only' } });
  if (offline) {
    if (url.pathname !== '/api/v1/prep/system-design') return json(res, 404, { error: { code: 'offline' } });
    const { questions } = JSON.parse(await readFile(join(ROOT, 'tests/fixtures/system-design-questions.json'), 'utf8'));
    const data = questions.map((q) => ({ ...q, topics: [], written: null, summary: '', concepts: [], links: [] }));
    return json(res, 200, { data, meta: { total: data.length, questions: data.length, topics: [], companies: [] } });
  }
  try {
    const upstream = await fetch(new URL(url.pathname + url.search, API_ORIGIN), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    res.writeHead(upstream.status, headers(upstream.headers.get('content-type') ?? 'application/json'));
    return res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    return json(res, 502, { error: { code: 'upstream_unreachable' } });
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  try {
    if (url.pathname.startsWith('/api/')) return await publicApi(req, res, url);
    if (url.pathname === '/me' || url.pathname.startsWith('/me/') || url.pathname.startsWith('/auth/')) return json(res, 404, { error: { code: 'sign_in_off_locally' } });
    let file = fileOf(url.pathname);
    let status = 200;
    let data = await read(file);
    for (const r of redirects) {
      if (!toRegex(r.from).test(url.pathname) || (data && !r.force)) continue;
      if (r.status === 301) { res.writeHead(301, { Location: r.to }); return res.end(); }
      file = r.to;
      status = r.status === 404 ? 404 : 200;
      data = await read(file);
      break;
    }
    if (!data) { status = 404; data = await read('/404.html'); file = '/404.html'; }
    res.writeHead(status, headers(TYPES[extname(file)] ?? 'application/octet-stream'));
    return res.end(data);
  } catch (error) {
    console.error(error);
    res.writeHead(500); return res.end('error');
  }
}).listen(port, '127.0.0.1', () => console.log(`Local preview: http://127.0.0.1:${port}/prep/system-design${offline ? '  (offline fixture data)' : '  (live public data, read-only)'}`));
