// Servidor do Beast of Chaos: entrega o jogo e repassa as jogadas entre os jogadores.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { WebSocketServer } = require('ws');

const PORTA = process.env.PORT || 3000;
const jogo = fs.readFileSync(path.join(__dirname, 'index.html'));
const jogoGz = zlib.gzipSync(jogo);

const web = http.createServer((req, res) => {
  const rota = req.url.split('?')[0];
  if (rota !== '/' && rota !== '/index.html') { res.writeHead(404); return res.end('nada aqui'); }
  const gz = /gzip/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }, gz ? { 'Content-Encoding': 'gzip' } : {}));
  res.end(gz ? jogoGz : jogo);
});

const wss = new WebSocketServer({ server: web, path: '/sala', maxPayload: 32 * 1024 });
const gente = new Map(); // id -> { ws, p }
let proximo = 1;
const manda = (ws, m) => { if (ws.readyState === 1 && ws.bufferedAmount < 512 * 1024) ws.send(JSON.stringify(m)); };
const paraOsOutros = (id, m) => { for (const [outro, j] of gente) if (outro !== id) manda(j.ws, m); };

wss.on('connection', ws => {
  if (gente.size >= 40) return ws.close(1013, 'servidor cheio');
  const id = 'j' + proximo++;
  manda(ws, { t: 'oi', id, gente: [...gente].map(([i, j]) => [i, j.p]) });
  gente.set(id, { ws, p: {} });
  paraOsOutros(id, { t: 'p', id, p: {} });
  ws.vivo = true;
  ws.on('pong', () => { ws.vivo = true; });
  ws.on('message', dados => {
    let p;
    try { p = JSON.parse(dados); } catch (e) { return; }
    if (!p || typeof p !== 'object' || Array.isArray(p)) return;
    gente.get(id).p = p;
    paraOsOutros(id, { t: 'p', id, p });
  });
  ws.on('error', () => {});
  ws.on('close', () => { gente.delete(id); paraOsOutros(id, { t: 'fim', id }); });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.vivo) { ws.terminate(); continue; }
    ws.vivo = false;
    ws.ping();
  }
}, 25000);

web.listen(PORTA, () => console.log('Beast of Chaos ligado na porta ' + PORTA));
