const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const mb = require('../src/mailbox');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-mb-'));
const call = (home, name, args) => mb.rpc(home, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

test('envoyer / lire : curseur par lecteur, diffusion, pas ses propres messages', () => {
  const h = tmp();
  mb.send(h, 'claude-a', 'codex-b', 'salut');
  mb.send(h, 'claude-a', 'tous', 'à tous');
  mb.send(h, 'codex-b', 'claude-a', 'réponse');
  assert.deepEqual(mb.read(h, 'codex-b').map((m) => m.text), ['salut', 'à tous']);
  assert.deepEqual(mb.read(h, 'codex-b'), []);
  assert.deepEqual(mb.read(h, 'claude-a').map((m) => m.text), ['réponse']);
  mb.send(h, 'claude-a', 'codex-b', 'suite');
  assert.deepEqual(mb.read(h, 'codex-b').map((m) => m.text), ['suite']);
  assert.deepEqual(mb.who(h).map((x) => x.nom).sort(), ['claude-a', 'codex-b']);
  assert.equal(mb.recent(h, 2).length, 2);
});

test('validation : noms et texte rejetés', () => {
  const h = tmp();
  for (const a of [[1, 'b', 't'], ['', 'b', 't'], ['a', ' ', 't'], ['x'.repeat(65), 'b', 't'], ['a', 'b', ''], ['a', 'b', 'x'.repeat(20001)], ['a', 'b', {}], ['tous', 'b', 't']])
    assert.throws(() => mb.send(h, ...a), a.join());
  assert.throws(() => mb.read(h, null));
  assert.ok(!fs.existsSync(mb.box(h)));
  assert.equal(call(h, 'envoyer', { de: 'a' }).result.isError, true);
});

test('JSON-RPC : initialize, tools/list, tools/call, notification, inconnu', () => {
  const h = tmp();
  const i = mb.rpc(h, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(i.result.protocolVersion, '2024-11-05');
  assert.equal(i.result.serverInfo.name, 'vigie');
  assert.deepEqual(mb.rpc(h, { jsonrpc: '2.0', id: 2, method: 'tools/list' }).result.tools.map((t) => t.name), ['envoyer', 'lire', 'qui']);
  assert.equal(call(h, 'envoyer', { de: 'a', a: 'b', message: 'x' }).result.content[0].text, 'Message envoyé.');
  assert.equal(JSON.parse(call(h, 'lire', { moi: 'b' }).result.content[0].text)[0].text, 'x');
  assert.equal(mb.rpc(h, { jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal(mb.rpc(h, { jsonrpc: '2.0', id: 3, method: 'nope' }).error.code, -32601);
});

test('install / remove : ~/.claude.json et ~/.codex/config.toml, idempotent, contenu gardé', () => {
  const h = tmp();
  fs.mkdirSync(path.join(h, '.codex'));
  fs.writeFileSync(path.join(h, '.claude.json'), JSON.stringify({ numStartups: 3, mcpServers: { autre: { type: 'stdio', command: 'x' } } }));
  fs.writeFileSync(path.join(h, '.codex', 'config.toml'), 'model = "gpt"\n[mcp_servers.x]\ncommand = "y"\n');
  assert.equal(mb.install(h).length, 2);
  assert.deepEqual(mb.install(h), []);
  const cj = JSON.parse(fs.readFileSync(path.join(h, '.claude.json'), 'utf8')), tk = mb.token(h);
  assert.equal(cj.mcpServers.vigie.headers.Authorization, `Bearer ${tk}`);
  assert.equal(cj.mcpServers.autre.command, 'x');
  const toml = fs.readFileSync(path.join(h, '.codex', 'config.toml'), 'utf8');
  assert.ok(toml.includes('[mcp_servers.vigie]\nurl = "http://127.0.0.1:47321/mcp"\nhttp_headers = { "Authorization" = "Bearer ' + tk + '" }'));
  assert.equal(fs.statSync(path.join(h, '.claude', 'vigie', 'mcp-token')).mode & 0o777, 0o600);
  assert.equal(mb.remove(h).length, 2);
  assert.deepEqual(mb.remove(h), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h, '.claude.json'), 'utf8')), { numStartups: 3, mcpServers: { autre: { type: 'stdio', command: 'x' } } });
  assert.equal(fs.readFileSync(path.join(h, '.codex', 'config.toml'), 'utf8'), 'model = "gpt"\n[mcp_servers.x]\ncommand = "y"\n');
});

test('install : fichier illisible jamais réécrit, pas de ~/.codex sans Codex', () => {
  const h = tmp();
  fs.writeFileSync(path.join(h, '.claude.json'), '{ pas du json');
  assert.deepEqual(mb.install(h), []);
  assert.equal(fs.readFileSync(path.join(h, '.claude.json'), 'utf8'), '{ pas du json');
  assert.ok(!fs.existsSync(path.join(h, '.codex')));
});

test('serveur HTTP : jeton et Host exigés, POST /mcp, GET 405', async (t) => {
  const h = tmp(), tk = mb.token(h), s = mb.serve(h, 47399), PORT = 47399;
  await new Promise((r, j) => { s.on('error', j); s.listen(PORT, '127.0.0.1', r); });
  t.after(() => s.close());
  const req = (method, headers, body) => new Promise((r) => {
    const q = http.request({ host: '127.0.0.1', port: PORT, path: '/mcp', method, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => r({ s: res.statusCode, d })); });
    q.end(body);
  });
  const ok = { authorization: `Bearer ${tk}`, 'content-type': 'application/json' };
  assert.equal((await req('POST', {}, '{}')).s, 403);
  assert.equal((await req('POST', { authorization: 'Bearer faux' }, '{}')).s, 403);
  assert.equal((await req('POST', { ...ok, host: 'evil.example:47399' }, '{}')).s, 403);
  assert.equal((await req('GET', ok)).s, 405);
  assert.equal((await req('POST', ok, '{"jsonrpc":"2.0","method":"notifications/initialized"}')).s, 202);
  assert.equal((await req('POST', ok, 'pas json')).s, 400);
  const r = await req('POST', ok, '{"jsonrpc":"2.0","id":1,"method":"tools/list"}');
  assert.equal(r.s, 200);
  assert.equal(JSON.parse(r.d).result.tools.length, 3);
});

test('rotate : garde les 1000 derniers, un curseur ne fait pas relire ni sauter de message', () => {
  const home = tmp();
  for (let i = 0; i < 1003; i++) mb.send(home, 'a', 'b', `m${i}`);
  assert.equal(mb.read(home, 'b').length, 1003);
  mb.rotate(home);
  assert.equal(mb.recent(home, 5000).length, 1000);
  mb.send(home, 'a', 'b', 'nouveau');
  assert.deepEqual(mb.read(home, 'b').map((m) => m.text), ['nouveau']);
});
