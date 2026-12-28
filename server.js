// Servidor do Beast of Chaos: entrega o jogo e liga os jogadores entre si.
// Para rodar: npm install  e depois  npm start
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORTA = process.env.PORT || 3000;
const MAX_JOGADORES = 100, MAX_BYTES = 4096, MAX_POR_SEGUNDO = 60;
const PASTA = path.join(__dirname, 'src/public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.js': 'text/javascript; charset=utf-8' };

// Só os arquivos que existem na pasta public podem ser baixados
const ARQUIVOS = new Map(fs.readdirSync(PASTA).filter(n => TIPOS[path.extname(n)]).map(n => ['/' + n, path.join(PASTA, n)]));
ARQUIVOS.set('/', path.join(PASTA, 'index.html'));

const site = http.createServer((req, res) => {
  const arq = ARQUIVOS.get(req.url.split('?')[0]);
  if (!arq || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); return res.end('Nao encontrado'); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arq)], 'Content-Length': fs.statSync(arq).size, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(arq).pipe(res);
});

const jogadores = new Map(); // id -> { ws, presenca, salas, vivo, conta }
const wss = new WebSocketServer({ server: site, path: '/sala', maxPayload: MAX_BYTES });
const manda = (j, m) => { if (j.ws.readyState === 1 && j.ws.bufferedAmount < 500000) j.ws.send(JSON.stringify(m)); };
// b = tela "Jogar online" (1 contra 1); m = mundo aberto (o Servidor Principal é a sala "geral")
function salasDe(p) {
  const s = new Set(), nome = x => x && typeof x === 'object' && typeof x.s === 'string' && x.s.length <= 12 ? x.s : null;
  if (nome(p.boc)) s.add('b:' + p.boc.s);
  if (nome(p.mw)) s.add('m:' + p.mw.s);
  return s;
}
const juntos = (a, b) => { for (const s of a) if (b.has(s)) return true; return false; };

wss.on('connection', ws => {
  if (jogadores.size >= MAX_JOGADORES) return ws.close(1013, 'cheio');
  const id = crypto.randomBytes(8).toString('hex');
  const eu = { ws, presenca: {}, salas: new Set(), vivo: true, conta: 0 };
  jogadores.set(id, eu);
  manda(eu, { t: 'oi', id });
  ws.on('pong', () => { eu.vivo = true; });
  ws.on('error', () => {});
  ws.on('message', dados => {
    if (++eu.conta > MAX_POR_SEGUNDO) return;
    let p; try { p = JSON.parse(dados); } catch { return; }
    if (!p || typeof p !== 'object' || Array.isArray(p)) return;
    const antes = eu.salas; eu.presenca = { boc: p.boc, mw: p.mw }; eu.salas = salasDe(p);
    for (const [oid, o] of jogadores) {
      if (oid === id) continue;
      const agora = juntos(eu.salas, o.salas), era = juntos(antes, o.salas);
      if (agora) { manda(o, { t: 'p', id, p: eu.presenca }); if (!era) manda(eu, { t: 'p', id: oid, p: o.presenca }); }
      else if (era) { manda(o, { t: 'sai', id }); manda(eu, { t: 'sai', id: oid }); }
    }
  });
  ws.on('close', () => { jogadores.delete(id); for (const o of jogadores.values()) if (juntos(eu.salas, o.salas)) manda(o, { t: 'sai', id }); });
});

setInterval(() => { for (const j of jogadores.values()) j.conta = 0; }, 1000);
// tira quem perdeu a conexão sem avisar
setInterval(() => { for (const j of jogadores.values()) { if (!j.vivo) { j.ws.terminate(); continue; } j.vivo = false; j.ws.ping(); } }, 20000);
site.listen(PORTA, '0.0.0.0', () => console.log('Beast of Chaos no ar na porta ' + PORTA));
