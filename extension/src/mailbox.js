// Boîte aux lettres entre agents (Claude Code, Codex) : serveur MCP (HTTP streamable, JSON-RPC écrit à la main) hébergé par Vigie.
// Stockage : ~/.claude/vigie/mailbox.jsonl (un message par ligne) + curseurs de lecture par agent ; l'interface lit le même fichier.
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const skillfile = require('./skillfile');

const PORT = 47321, URL_MCP = `http://127.0.0.1:${PORT}/mcp`, MAX_TEXT = 20000, MAX_BODY = 256 * 1024, MAX_BOX = 2 * 1024 * 1024, KEEP = 1000;
const dir = (home) => path.join(home, '.claude', 'vigie');
const box = (home) => path.join(dir(home), 'mailbox.jsonl');
const cursors = (home) => path.join(dir(home), 'mailbox-read.json');

// Jeton partagé (mode 0600) : seuls les clients dont la config le contient peuvent écrire.
function token(home) {
  const f = path.join(dir(home), 'mcp-token');
  try { const t = fs.readFileSync(f, 'utf8').trim(); if (t) return t; } catch { /* à créer */ }
  fs.mkdirSync(dir(home), { recursive: true });
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(f, t + '\n', { mode: 0o600 });
  return t;
}

// Relu seulement si le fichier a changé (taille + date) ; send() le ramène à KEEP messages au-delà de MAX_BOX.
let memo = { k: '', out: [] };
function all(home) {
  let raw = '', k = '';
  try { const s = fs.statSync(box(home)); k = `${box(home)}:${s.size}:${s.mtimeMs}`; if (k === memo.k) return memo.out; raw = fs.readFileSync(box(home), 'utf8'); } catch { /* pas encore de message */ }
  const out = [];
  for (const l of raw.split('\n')) { try { const m = JSON.parse(l); if (m && typeof m.from === 'string') out.push(m); } catch { /* ligne vide ou tronquée */ } }
  memo = { k, out };
  return out;
}
const recent = (home, n = 100) => all(home).slice(-n);

// Entrées du réseau : chaînes non vides, noms ≤ 64, texte ≤ MAX_TEXT.
const name = (v, k) => { if (typeof v !== 'string' || !v.trim() || v.trim().length > 64) throw new Error(`« ${k} » : nom attendu (texte non vide, 64 caractères max).`); return v.trim(); };

function send(home, from, to, text) {
  from = name(from, 'de'); to = name(to, 'a');
  if (from === 'tous') throw new Error('« de » ne peut pas être « tous ».');
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw new Error(`« message » : texte non vide, ${MAX_TEXT} caractères max.`);
  fs.mkdirSync(dir(home), { recursive: true });
  fs.appendFileSync(box(home), JSON.stringify({ t: new Date().toISOString(), from, to, text }) + '\n');
  try { if (fs.statSync(box(home)).size > MAX_BOX) rotate(home); } catch { /* rotation ratée : on garde tout */ }
}

// Garde les KEEP derniers messages ; les curseurs (des positions) reculent d'autant.
function rotate(home) {
  const msgs = all(home), drop = Math.max(0, msgs.length - KEEP);
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(cursors(home), 'utf8')) || {}; } catch { /* aucun curseur */ }
  skillfile.atomic(box(home), msgs.slice(drop).map((m) => JSON.stringify(m)).join('\n') + '\n');
  for (const k in cur) if (Number.isInteger(cur[k])) cur[k] = Math.max(0, cur[k] - drop);
  skillfile.atomic(cursors(home), JSON.stringify(cur));
}

// Messages pour `me` (ou « tous », hors les siens) depuis son curseur (nombre de messages déjà vus) ; le curseur avance.
function read(home, me) {
  me = name(me, 'moi');
  const msgs = all(home);
  let cur = {};
  try { cur = JSON.parse(fs.readFileSync(cursors(home), 'utf8')) || {}; } catch { /* aucun curseur */ }
  const from = Math.min(Number.isInteger(cur[me]) ? cur[me] : 0, msgs.length);
  cur[me] = msgs.length;
  skillfile.atomic(cursors(home), JSON.stringify(cur));
  return msgs.slice(from).filter((m) => (m.to === me || m.to === 'tous') && m.from !== me);
}

function who(home) {
  const seen = {};
  for (const m of all(home)) { seen[m.from] = m.t; if (m.to !== 'tous') seen[m.to] ||= null; }
  return Object.entries(seen).map(([n, t]) => ({ nom: n, derniere_activite: t }));
}

const str = (d) => ({ type: 'string', description: d });
const TOOLS = [
  { name: 'envoyer', description: 'Envoie un message à un autre agent (Claude Code, Codex…) ou à « tous ». Choisis un nom stable pour toi, par exemple « claude-<projet> » ou « codex-<projet> », et réutilise-le à chaque appel.',
    inputSchema: { type: 'object', properties: { de: str('Ton nom stable'), a: str('Nom du destinataire, ou « tous »'), message: str('Texte du message') }, required: ['de', 'a', 'message'] } },
  { name: 'lire', description: 'Lit les nouveaux messages qui te sont adressés (ou à « tous »). Appelle-le au début d\'une tâche, et quand tu attends une réponse.',
    inputSchema: { type: 'object', properties: { moi: str('Ton nom stable') }, required: ['moi'] } },
  { name: 'qui', description: 'Liste les agents vus dans la boîte aux lettres, avec leur dernière activité.', inputSchema: { type: 'object', properties: {} } },
];

function call(home, tool, a = {}) {
  if (tool === 'envoyer') { send(home, a.de, a.a, a.message); return 'Message envoyé.'; }
  if (tool === 'lire') { const r = read(home, a.moi); return r.length ? JSON.stringify(r) : 'Aucun nouveau message.'; }
  if (tool === 'qui') return JSON.stringify(who(home));
  throw Object.assign(new Error('outil inconnu : ' + tool), { rpc: -32602 });
}

// JSON-RPC 2.0 : renvoie la réponse, ou null pour une notification (HTTP 202).
function rpc(home, m) {
  if (!m || typeof m !== 'object' || typeof m.method !== 'string') return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'requête invalide' } };
  if (m.method.startsWith('notifications/') || m.id === undefined) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result }), ko = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  const p = m.params || {};
  if (m.method === 'initialize') return ok({ protocolVersion: typeof p.protocolVersion === 'string' ? p.protocolVersion : '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'vigie', version: '0.1.0' } });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS });
  if (m.method === 'tools/call') {
    try { return ok({ content: [{ type: 'text', text: call(home, p.name, p.arguments) }] }); }
    catch (e) { return e.rpc ? ko(e.rpc, e.message) : ok({ content: [{ type: 'text', text: e.message }], isError: true }); }
  }
  return ko(-32601, 'méthode inconnue : ' + m.method);
}

function serve(home, port = PORT) {
  const secret = Buffer.from(`Bearer ${token(home)}`);
  const server = http.createServer((req, res) => {
    const auth = Buffer.from(req.headers.authorization || '');
    // Host vérifié (DNS rebinding) + jeton en temps constant.
    if (req.headers.host !== `127.0.0.1:${port}` || auth.length !== secret.length || !crypto.timingSafeEqual(auth, secret)) return res.writeHead(403).end();
    if (new URL(req.url, 'http://x').pathname !== '/mcp') return res.writeHead(404).end();
    if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end();
    let body = '', big = false;
    req.on('data', (c) => { if (big) return; body += c; if (body.length > MAX_BODY) { big = true; res.writeHead(413, { connection: 'close' }).end(); req.destroy(); } });
    req.on('end', () => {
      if (big) return;
      let m;
      try { m = JSON.parse(body); } catch { return res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } })); }
      const r = Array.isArray(m) ? m.map((x) => rpc(home, x)).filter(Boolean) : rpc(home, m);
      if (r === null || (Array.isArray(r) && !r.length)) return res.writeHead(202).end();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(r));
    });
  });
  server.unref();
  return server;
}

// Config des clients : Claude Code (~/.claude.json, écrit par Claude Code lui-même : jamais réécrit s'il est illisible ni si rien ne change).
const claudeFile = (home) => path.join(home, '.claude.json');
function editClaude(home, fn) {
  const f = claudeFile(home);
  let c, raw;
  try { raw = fs.readFileSync(f, 'utf8'); c = JSON.parse(raw); } catch { return false; }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
  if (!fn(c)) return false;
  let t = f; try { t = fs.realpathSync(f); } catch { /* lien cassé */ }
  skillfile.atomic(t, JSON.stringify(c, null, 2) + '\n');
  return true;
}

// Codex : bloc entre marqueurs dans ~/.codex/config.toml (clés url / http_headers, doc officielle Codex MCP).
const codexFile = (home) => path.join(home, '.codex', 'config.toml');
const BLOCK = /\n?# >>> vigie\n[\s\S]*?# <<< vigie\n?/;
function editCodex(home, fn) {
  const f = codexFile(home);
  let s; try { s = fs.readFileSync(f, 'utf8'); } catch { if (!fs.existsSync(path.dirname(f))) return false; s = ''; } // pas de ~/.codex : Codex absent
  const n = fn(s);
  if (n === s) return false;
  let t = f; try { t = fs.realpathSync(f); } catch { /* lien cassé */ }
  skillfile.atomic(t, n);
  return true;
}

function install(home) {
  const tk = token(home), done = [];
  const entry = { type: 'http', url: URL_MCP, headers: { Authorization: `Bearer ${tk}` } };
  if (editClaude(home, (c) => {
    if (JSON.stringify(c.mcpServers?.vigie) === JSON.stringify(entry)) return false;
    (c.mcpServers && typeof c.mcpServers === 'object' ? c.mcpServers : (c.mcpServers = {})).vigie = entry; return true;
  })) done.push('~/.claude.json');
  const block = `# >>> vigie\n[mcp_servers.vigie]\nurl = "${URL_MCP}"\nhttp_headers = { "Authorization" = "Bearer ${tk}" }\n# <<< vigie\n`;
  if (editCodex(home, (s) => (BLOCK.test(s) ? s.replace(BLOCK, (x) => (x.startsWith('\n') ? '\n' : '') + block) : s + (s && !s.endsWith('\n') ? '\n' : '') + (s ? '\n' : '') + block))) done.push('~/.codex/config.toml');
  return done;
}

function remove(home) {
  const done = [];
  if (editClaude(home, (c) => {
    if (c.mcpServers?.vigie?.url !== URL_MCP) return false;
    delete c.mcpServers.vigie; if (!Object.keys(c.mcpServers).length) delete c.mcpServers; return true;
  })) done.push('serveur MCP retiré de ~/.claude.json');
  if (editCodex(home, (s) => s.replace(BLOCK, ''))) done.push('serveur MCP retiré de ~/.codex/config.toml');
  return done;
}

module.exports = { rotate, PORT, box, token, send, read, who, recent, rpc, serve, install, remove };
