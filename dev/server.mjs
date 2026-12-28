// Local dev server: static files + the same /api the Apps Script serves.
// Prices come from private/prices.json (git-ignored). Emails are written to dev/outbox/.
// Run: node dev/server.mjs  (port 8787)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Engine = require(path.join(ROOT, 'js/engine.js'));
const Mail = require(path.join(ROOT, 'apps_script/mail_template.js'));
const PORT = Number(process.env.PORT || 8787);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));

function api(body) {
  const catalog = load('data/catalog.json');
  const prices = load('private/prices.json');
  switch (body.action) {
    case 'suggest': return { suggestions: Engine.suggest(catalog, prices, body) };
    case 'complete': return { options: Engine.complete(catalog, prices, body) };
    case 'evaluate': return Engine.evaluate(catalog, prices, body);
    case 'quote': return Engine.quote(catalog, prices, body);
    case 'submit': {
      const q = Engine.quote(catalog, prices, body);
      if (!q.ok) return { ok: false, problems: q.problems };
      const html = Mail.render(catalog, body, q);
      fs.mkdirSync(path.join(ROOT, 'dev/outbox'), { recursive: true });
      const f = path.join(ROOT, 'dev/outbox', `${Date.now()}.html`);
      fs.writeFileSync(f, html);
      console.log('[mail] would send to recipients ->', f);
      return { ok: true, ref: Mail.ref(body) };
    }
    default: return { error: 'unknown action' };
  }
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/__shot')) { // dev only: save a canvas screenshot
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      const b64 = data.replace(/^data:image\/\w+;base64,/, '');
      const out = process.env.SHOT_DIR || path.join(ROOT, 'dev/outbox');
      fs.mkdirSync(out, { recursive: true });
      const nm = (new URL(req.url, 'http://x').searchParams.get('name') || `shot-${Date.now()}`).replace(/[^a-z0-9_-]/gi, '');
      const f = path.join(out, nm + (data.startsWith('data:image/jpeg') ? '.jpg' : '.png'));
      fs.writeFileSync(f, Buffer.from(b64, 'base64'));
      res.writeHead(200); res.end(f);
    });
    return;
  }
  if (req.method === 'POST' && req.url.startsWith('/__thumb')) { // dev only: store rendered thumbnails
    const id = new URL(req.url, 'http://x').searchParams.get('id').replace(/[^a-z0-9_]/g, '');
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      fs.writeFileSync(path.join(ROOT, 'img/thumb', `r_${id}.png`), Buffer.from(data.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
      res.writeHead(200); res.end('ok');
    });
    return;
  }
  if (req.method === 'POST' && req.url.startsWith('/api')) {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      let out;
      try { out = api(JSON.parse(data)); } catch (e) { out = { error: String(e.message || e) }; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || /[\\/](private|\.git)([\\/]|$)/i.test(f.slice(ROOT.length)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log(`Mix & Match dev server on http://localhost:${PORT}`));
