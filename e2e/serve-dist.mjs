// Servidor estático da exportação web, só para teste. Caminho sem arquivo devolve o index.html (aplicativo de uma página).
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const PORT = 4313;
const ROOT = resolve('dist-web');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
};

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('dist-web não existe. Rode antes: EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:4316 yarn export:web');
  process.exit(1);
}

createServer((req, res) => {
  let file;
  try {
    file = resolve(join(ROOT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname)));
  } catch {
    file = ROOT;
  }
  const inside = file.startsWith(ROOT + sep) && existsSync(file) && statSync(file).isFile();
  const path = inside ? file : join(ROOT, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(path).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`dist-web em http://127.0.0.1:${PORT}`));
