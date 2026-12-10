const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { uninstall } = require('../src/uninstall');

test('uninstall : retire hooks et status line Vigie, remet l\'ancienne, rend visibles les skills routées', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-un-'));
  const c = path.join(home, '.claude'), v = path.join(c, 'vigie');
  fs.mkdirSync(path.join(c, 'skills/a'), { recursive: true }); fs.mkdirSync(v);
  fs.writeFileSync(path.join(c, 'skills/a/SKILL.md'), '---\nname: a\ndescription: x\ndisable-model-invocation: true\n---\nCorps\n');
  fs.writeFileSync(path.join(c, 'vigie-routing.json'), JSON.stringify({ skills: { a: { mode: 'routee', keywords: ['k'] } } }));
  fs.writeFileSync(path.join(v, 'statusline-prev.json'), JSON.stringify({ type: 'command', command: 'mine' }));
  const mineHook = { hooks: [{ type: 'command', command: 'other' }] };
  fs.writeFileSync(path.join(c, 'settings.json'), JSON.stringify({ model: 'opus',
    hooks: { UserPromptSubmit: [mineHook, { hooks: [{ type: 'command', command: `node "${v}/router.js"` }] }], PreToolUse: [{ matcher: 'Agent', hooks: [{ type: 'command', command: `node "${v}/router.js"` }] }] },
    statusLine: { type: 'command', command: `node "${v}/statusline.js"` } }));
  uninstall(home);
  const st = JSON.parse(fs.readFileSync(path.join(c, 'settings.json'), 'utf8'));
  const skill = fs.readFileSync(path.join(c, 'skills/a/SKILL.md'), 'utf8');
  const gone = !fs.existsSync(v), kept = fs.existsSync(path.join(c, 'vigie-routing.json'));
  fs.rmSync(home, { recursive: true });
  assert.deepEqual(st, { model: 'opus', hooks: { UserPromptSubmit: [mineHook] }, statusLine: { type: 'command', command: 'mine' } });
  assert.ok(!skill.includes('disable-model-invocation') && skill.includes('Corps'));
  assert.ok(gone && kept);
});

test('uninstall : retire le serveur MCP Vigie de ~/.claude.json et ~/.codex/config.toml, garde le reste', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-un-'));
  const mb = require('../src/mailbox');
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ a: 1, mcpServers: { x: { command: 'y' } } }));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'model = "m"\n');
  mb.install(home);
  const done = uninstall(home);
  assert.ok(done.some((d) => d.includes('~/.claude.json')) && done.some((d) => d.includes('config.toml')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')), { a: 1, mcpServers: { x: { command: 'y' } } });
  assert.equal(fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'), 'model = "m"\n');
  fs.rmSync(home, { recursive: true });
});

test('uninstall : ne retire que les hooks sous ~/.claude/vigie/, pas vigie-x/', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-un-'));
  const c = path.join(home, '.claude'), k = { hooks: [{ type: 'command', command: `node '${c}/vigie-x/router.js'` }] };
  fs.mkdirSync(c);
  fs.writeFileSync(path.join(c, 'settings.json'), JSON.stringify({ hooks: { UserPromptSubmit: [k, { hooks: [{ type: 'command', command: `node '${c}/vigie/router.js'` }] }] } }));
  uninstall(home);
  const st = JSON.parse(fs.readFileSync(path.join(c, 'settings.json'), 'utf8'));
  fs.rmSync(home, { recursive: true });
  assert.deepEqual(st, { hooks: { UserPromptSubmit: [k] } });
});
