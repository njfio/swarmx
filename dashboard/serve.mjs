// Production dashboard server with API proxy to swxd
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = parseInt(process.env.DASHBOARD_PORT || '8888');
const API_TARGET = process.env.SWX_API || 'http://localhost:3000';
const DIST = path.join(import.meta.dirname, 'dist');

const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  // Proxy /api/* to swxd
  if (req.url.startsWith('/api/')) {
    const target = new URL(req.url, API_TARGET);
    try {
      const resp = await fetch(target.toString(), {
        method: req.method,
        headers: { ...req.headers, host: new URL(API_TARGET).host },
      });
      res.writeHead(resp.status, { 'content-type': resp.headers.get('content-type') || 'application/json' });
      const body = await resp.text();
      res.end(body);
    } catch (e) {
      res.writeHead(502);
      res.end(JSON.stringify({ error: 'proxy failed', detail: e.message }));
    }
    return;
  }

  // SSE proxy for /api/events
  if (req.url === '/api/events') {
    const target = new URL('/api/events', API_TARGET);
    try {
      const resp = await fetch(target.toString());
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache',
        'connection': 'keep-alive',
      });
      for await (const chunk of resp.body) {
        res.write(chunk);
      }
    } catch (e) {
      res.writeHead(502);
      res.end('proxy failed');
    }
    return;
  }

  // Static files from dist/
  let filePath = path.join(DIST, req.url === '/' ? 'index.html' : req.url);
  if (!fs.existsSync(filePath)) {
    filePath = path.join(DIST, 'index.html'); // SPA fallback
  }

  const ext = path.extname(filePath);
  const contentType = MIME[ext] || 'application/octet-stream';

  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, { 'content-type': contentType });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => {
  console.log(`Dashboard serving on http://localhost:${PORT} (proxying API to ${API_TARGET})`);
});
