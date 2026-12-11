const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { buildExport, exportConfig } = require('../src/exportconfig');

function fakeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-exp-'));
  const c = path.join(home, '.claude'), w = (f, t) => { fs.mkdirSync(path.dirname(path.join(c, f)), { recursive: true }); fs.writeFileSync(path.join(c, f), t); };
  w('CLAUDE.md', `Règle : lire ${home}/notes.md`);
  w('settings.json', JSON.stringify({ model: 'opus', env: { API_KEY: 'sk-1', DEBUG: '1' }, pluginConfigs: { x: { authToken: 'abc', author: 'moi' } } }));
  w('skills/a/SKILL.md', '---\nname: a\n---\n');
  w('skills/a/.git/HEAD', 'ref');
  w('plugins/installed_plugins.json', JSON.stringify({ plugins: { 'p@m': [{ version: '1.0', gitCommitSha: 'c1' }] } }));
  w('plugins/known_marketplaces.json', JSON.stringify({ m: { source: { source: 'git', url: 'https://g/m.git' } }, loc: { source: { source: 'directory', path: '/x' } } }));
  const H = home.replace(/[^a-zA-Z0-9]/g, '-');
  w(`projects/${H}-proj/memory/MEMORY.md`, `- voir ${home}/proj`);
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { email: 'x' }, mcpServers: { s: { type: 'http', url: 'http://l', headers: { 'X-Id': 'v' } }, t: { command: 'n' } } }));
  return { home, H };
}

test('export : secrets retirés, chemins rendus génériques, plugins en manifeste, .git exclu', () => {
  const { home } = fakeHome(), out = path.join(home, 'out');
  const m = buildExport(home, out, { version: '9' }, { memory: true });
  const none = buildExport(home, path.join(home, 'out2'));
  const noMem = fs.existsSync(path.join(home, 'out2/memory')), noMemDoc = fs.readFileSync(path.join(home, 'out2/INSTALL.md'), 'utf8');
  const r = (f) => fs.readFileSync(path.join(out, f), 'utf8');
  const st = JSON.parse(r('settings.json')), mcp = JSON.parse(r('mcp.json')), sh = r('install.sh');
  const mem = fs.readdirSync(path.join(out, 'memory')), git = fs.existsSync(path.join(out, 'skills/a/.git'));
  const claude = r('CLAUDE.md'), memo = r(`memory/${mem[0]}/MEMORY.md`);
  fs.rmSync(home, { recursive: true });
  assert.deepEqual(st.env, { API_KEY: '__A_REMPLIR__', DEBUG: '1' });
  assert.deepEqual(st.pluginConfigs.x, { authToken: '__A_REMPLIR__', author: 'moi' });
  assert.equal(mcp.s.headers['X-Id'], '__A_REMPLIR__');
  assert.ok(!('oauthAccount' in mcp));
  assert.equal(claude, 'Règle : lire __HOME__/notes.md');
  assert.deepEqual(mem, ['__HOMEDIR__-proj']);
  assert.equal(memo, '- voir __HOME__/proj');
  assert.ok(!git);
  assert.ok(!noMem && none.memory === false && noMemDoc.includes('non incluses'));
  assert.deepEqual(m.plugins, ['p@m']);
  assert.deepEqual(m.marketplaces, { m: 'https://g/m.git', loc: null });
  assert.ok(sh.includes("claude plugin marketplace add 'https://g/m.git'") && sh.includes("claude plugin install 'p@m'"));
  assert.ok(sh.includes('MCP s : secrets à remplir') && sh.includes(`add-json --scope user 't'`));
  assert.ok(m.secretsRemoved.includes('settings.json : env.API_KEY') && m.secretsRemoved.includes('mcp.json : s.headers.X-Id'));
});

test('install.sh remet les chemins de la nouvelle machine, sauvegarde, ne touche pas aux mémoires existantes', () => {
  const { home } = fakeHome(), tgz = path.join(home, 'cfg.tar.gz');
  exportConfig(home, tgz, {}, { memory: true });
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-dst-'));
  execFileSync('tar', ['-xzf', tgz, '-C', dest]);
  const H2 = dest.replace(/[^a-zA-Z0-9]/g, '-'), c2 = path.join(dest, '.claude');
  fs.mkdirSync(path.join(c2, `projects/${H2}-proj/memory`), { recursive: true });
  fs.writeFileSync(path.join(c2, `projects/${H2}-proj/memory/MEMORY.md`), 'déjà là');
  fs.writeFileSync(path.join(c2, 'CLAUDE.md'), 'ancien');
  let code = 0;
  try { execFileSync('bash', [path.join(dest, 'cfg', 'install.sh')], { env: { HOME: dest, PATH: '/usr/bin:/bin' }, stdio: 'pipe' }); } catch (e) { code = e.status; }
  const claude = fs.readFileSync(path.join(c2, 'CLAUDE.md'), 'utf8'), mem = fs.readFileSync(path.join(c2, `projects/${H2}-proj/memory/MEMORY.md`), 'utf8');
  const bak = fs.readdirSync(c2).find((f) => f.startsWith('backup-import-'));
  const skill = fs.existsSync(path.join(c2, 'skills/a/SKILL.md'));
  fs.rmSync(home, { recursive: true }); fs.rmSync(dest, { recursive: true });
  assert.equal(code, 1); // pas de CLI claude dans ce PATH : s'arrête avant les plugins
  assert.equal(claude, `Règle : lire ${dest}/notes.md`);
  assert.equal(mem, 'déjà là');
  assert.ok(bak && skill);
});
