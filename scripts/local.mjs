// Vercel 없이 이 PC에서 빌드 결과와 /api를 함께 띄운다. 이 PC에서만 접속할 수 있다.
//   npm run build && npm run local            (포트를 바꾸려면 PORT=3001)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 3000;
const headers = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers.find((h) => h.source === '/(.*)').headers;
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const MAX_BODY = 4.5 * 1024 * 1024;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  for (const h of headers) res.setHeader(h.key, h.value);
  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.slice(5);
    const file = path.join(root, 'api', `${name}.js`);
    if (!/^[a-z]+$/.test(name) || !fs.existsSync(file)) { res.statusCode = 404; res.end('{}'); return; }
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > MAX_BODY) { res.statusCode = 413; res.end('{}'); return; } }
    try { req.body = body ? JSON.parse(body) : undefined; } catch { req.body = undefined; }
    req.query = Object.fromEntries(url.searchParams);
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (data) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); return res; };
    try { await (await import(pathToFileURL(file))).default(req, res); } catch (e) { console.error(name, e.name); if (!res.writableEnded) { res.statusCode = 500; res.end('{}'); } }
    return;
  }
  let file = path.join(root, 'dist', url.pathname);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'dist', 'index.html');
  res.setHeader('Content-Type', TYPES[path.extname(file)] || 'text/html; charset=utf-8');
  res.end(fs.readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
