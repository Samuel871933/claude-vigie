const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { route, hook } = require('../src/router');

const cfg = { categories: {}, skills: {
  'api-design': { cat: 'dev', prio: 1, mode: 'routee', keywords: ['endpoint', 'route', 'api'] },
  'db-migrations': { cat: 'dev', prio: 2, mode: 'routee', keywords: ['migration'] },
  'pytest-patterns': { cat: 'tests', prio: 2, mode: 'routee', keywords: ['test', 'pytest'] },
  'e2e-playwright': { cat: 'tests', prio: 3, mode: 'routee', keywords: ['e2e', 'playwright'] },
  'code-review': { cat: 'qualite', prio: 1, mode: 'auto', keywords: ['relis'] },
} };

test('route: règles de base', () => {
  assert.deepEqual(route(cfg, 'ajoute un endpoint /orders avec pagination, puis écris les tests').ids, ['api-design', 'pytest-patterns']);
  assert.deepEqual(route(cfg, 'tests e2e playwright').ids, ['pytest-patterns']); // une par catégorie, la plus prioritaire
  assert.deepEqual(route(cfg, 'relis ce code').ids, []); // mode auto : pas routée
  assert.deepEqual(route(cfg, 'API, migration et test e2e').ids.length, 2); // budget : 2 au maximum
  assert.deepEqual(route(null, 'x'), { ids: [], hits: [] });
  const ui = { skills: { f: { cat: 'front', prio: 1, mode: 'routee', keywords: ['ui', 'c++'] } } };
  assert.deepEqual(route(ui, 'puis relance').ids, []); // pas au milieu d'un mot
  assert.deepEqual(route(ui, 'refais l\'UI').ids, ['f']);
  assert.deepEqual(route(ui, 'code c++').ids, ['f']); // caractères spéciaux échappés
});

test('hook: additionalContext depuis SKILL.md, silencieux sinon', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-r-'));
  const d = path.join(cwd, '.claude', 'skills', 'api-design');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), '---\nname: api-design\ndisable-model-invocation: true\n---\n# API\nRoutes au pluriel');
  fs.writeFileSync(path.join(cwd, '.claude', 'vigie-routing.json'), JSON.stringify(cfg));
  const run = (prompt) => execFileSync('node', [path.join(__dirname, '..', 'src', 'router.js')], { input: JSON.stringify({ prompt, cwd }) }).toString();
  const out = JSON.parse(run('nouvel endpoint'));
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(out.hookSpecificOutput.additionalContext, /Routes au pluriel/);
  assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /disable-model-invocation/);
  assert.equal(run('bonjour'), '');
  assert.equal(execFileSync('node', [path.join(__dirname, '..', 'src', 'router.js')], { input: 'pas du json' }).toString(), '');
});

test('hook sous-agent : PreToolUse note le prompt sans réécrire l’appel, SubagentStart injecte, un prompt par agent', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-p-'));
  const d = path.join(cwd, '.claude', 'skills', 'pytest-patterns');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), '---\nname: pytest-patterns\n---\nFixture client par module');
  fs.writeFileSync(path.join(cwd, '.claude', 'vigie-routing.json'), JSON.stringify(cfg));
  const session_id = 's' + Date.now();
  const pre = (id, prompt, subagent_type) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id, tool_input: { prompt, subagent_type }, cwd }, os.tmpdir());
  assert.equal(pre('t1', 'bonjour', 'scout'), null); // jamais de réécriture
  assert.equal(pre('t2', 'écris les tests'), null);
  assert.equal(hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id, tool_input: { command: 'écris les tests' }, cwd }, os.tmpdir()), null);
  const start = (agent_type) => hook({ hook_event_name: 'SubagentStart', agent_type, session_id, cwd }, os.tmpdir());
  assert.equal(start('scout'), null); // « bonjour » : rien
  assert.match(start('general-purpose').hookSpecificOutput.additionalContext, /Fixture client par module/);
  assert.equal(start('general-purpose'), null); // déjà pris ; le Bash n'a rien déposé
});

test('hook: skill déjà injectée dans la session pas réinjectée, revient après compaction', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-d-'));
  const d = path.join(cwd, '.claude', 'skills', 'api-design');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), '---\nname: api-design\n---\n# API\nRoutes au pluriel');
  fs.writeFileSync(path.join(cwd, '.claude', 'vigie-routing.json'), JSON.stringify(cfg));
  const tp = path.join(cwd, 't.jsonl');
  const run = () => execFileSync('node', [path.join(__dirname, '..', 'src', 'router.js')], { input: JSON.stringify({ prompt: 'nouvel endpoint', cwd, transcript_path: tp }) }).toString();
  const first = run();
  assert.match(first, /Routes au pluriel/, 'transcript absent : injectée');
  fs.writeFileSync(tp, JSON.stringify({ type: 'attachment', attachment: { type: 'hook_additional_context', content: JSON.parse(first).hookSpecificOutput.additionalContext } }) + '\n');
  assert.equal(run(), '', 'déjà dans la session : rien');
  fs.appendFileSync(tp, JSON.stringify({ type: 'user', isCompactSummary: true, message: { content: 'résumé' } }) + '\n');
  assert.match(run(), /Routes au pluriel/, 'après compaction : réinjectée');
});

test('context : skill trop longue coupée mais balise fermante gardée', () => {
  const { context } = require('../src/router');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-c-'));
  fs.mkdirSync(path.join(cwd, '.claude', 'skills', 'big'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.claude', 'skills', 'big', 'SKILL.md'), `---\nname: big\ndescription: d\n---\n${'z'.repeat(20000)}`);
  const txt = context({ categories: {}, skills: { big: { cat: 'dev', prio: 1, mode: 'routee', keywords: ['gros'] } } }, 'un gros truc', cwd, cwd);
  assert.ok(txt.length <= 9000, `longueur ${txt.length}`);
  assert.match(txt, /<skill name="big" source="vigie-routing">[\s\S]*<\/skill>$/);
  assert.match(txt, /lis la suite dans .*big[\/\\]SKILL\.md/);
  assert.match(txt, /Dossier de la skill : .*skills[\/\\]big\n/);
});

test('loadRouting : globale + projet, le projet gagne', () => {
  const { loadRouting } = require('../src/router');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-gh-')), cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-gp-'));
  assert.equal(loadRouting(cwd, home), null);
  fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(path.join(cwd, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'vigie-routing.json'), JSON.stringify({ categories: { a: 'A' }, skills: { x: { mode: 'routee', keywords: ['g'] }, y: { mode: 'auto' } } }));
  assert.deepEqual(Object.keys(loadRouting(cwd, home).skills), ['x', 'y']);
  assert.deepEqual(Object.keys(loadRouting(undefined, home).skills), ['x', 'y']);
  fs.writeFileSync(path.join(cwd, '.claude', 'vigie-routing.json'), JSON.stringify({ categories: { b: 'B' }, skills: { x: { mode: 'auto' }, z: { mode: 'routee' } } }));
  const r = loadRouting(cwd, home);
  assert.deepEqual(r.categories, { a: 'A', b: 'B' });
  assert.deepEqual(r.skills, { x: { mode: 'auto' }, y: { mode: 'auto' }, z: { mode: 'routee' } });
  fs.writeFileSync(path.join(cwd, '.claude', 'vigie-routing.json'), '{ cassé');
  assert.deepEqual(Object.keys(loadRouting(cwd, home).skills), ['x', 'y']); // projet illisible : la globale reste
});

test('hook: compte rendu de sous-agent ignoré', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-a-'));
  fs.mkdirSync(path.join(cwd, '.claude', 'skills', 'api-design'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.claude', 'skills', 'api-design', 'SKILL.md'), '---\nname: api-design\n---\nx');
  fs.writeFileSync(path.join(cwd, '.claude', 'vigie-routing.json'), JSON.stringify(cfg));
  assert.ok(hook({ hook_event_name: 'UserPromptSubmit', prompt: 'nouvel endpoint', cwd }, os.tmpdir()));
  assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt: '<agent-message from="x">nouvel endpoint</agent-message>', cwd }, os.tmpdir()), null);
  assert.equal(hook({ hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>\nendpoint', cwd }, os.tmpdir()), null);
});
