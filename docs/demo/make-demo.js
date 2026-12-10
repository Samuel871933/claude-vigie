// Génère docs/demo.gif : la vraie interface de Vigie en version navigateur (media/vigie.html, body.web) nourrie par les vrais
// modules (transcript.js, codex.js, mailbox.js, router.js) : Claude Code + 3 sous-agents, Codex + 1 sous-agent, messagerie.
// Projet de démo inventé, aucune donnée personnelle.
// Usage : node docs/demo/make-demo.js   (requiert chromium et python3 + Pillow)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const EXT = path.join(__dirname, '..', '..', 'extension');
const OUT = path.join(__dirname, '..', 'demo.gif');
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-demo-'));
const HOME = path.join(W, 'home'), CWD = path.join(W, 'mon-site');
const mk = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

// --- Skills et routage de démo
const SK = {
  'frontend-design': ['Interfaces soignées, typographie et couleurs', 'web/design', 1, 'routee', ['page', 'formulaire', 'design']],
  'accessibilite': ['Vérifier contrastes, focus et lecteurs d\'écran', 'web/design', 2, 'routee', ['accessible', 'a11y']],
  'tests-e2e': ['Écrire des tests de bout en bout', 'dev/tests', 1, 'routee', ['tests', 'e2e']],
  'debug': ['Trouver la cause d\'un bug pas à pas', 'dev/tests', 2, 'auto', []],
  'api-design': ['Concevoir des endpoints stables', 'dev/api', 1, 'routee', ['endpoint', 'api']],
  'revue-code': ['Relire un changement avant fusion', 'qualite', 1, 'auto', []],
  'securite': ['Durcir les entrées et les sessions', 'qualite', 2, 'routee', ['sécurité', 'formulaire']],
  'seo-audit': ['Audit SEO technique d\'un site', 'web/seo', 1, 'routee', ['seo', 'référencement']],
  'git-workflow': ['Commits, branches et PR propres', 'livraison', 1, 'routee', ['commit', 'pr']],
  'changelog': ['Rédiger les notes de version', 'livraison', 2, 'routee', ['release', 'changelog']],
  'brouillon': ['Notes en vrac', '', 3, 'auto', []],
};
for (const [n, [d, , , mode]] of Object.entries(SK)) {
  mk(path.join(HOME, '.claude/skills', n, 'SKILL.md'), `---\nname: ${n}\ndescription: ${d}\n${mode === 'routee' ? 'disable-model-invocation: true\n' : ''}---\n\n# ${n}\n`);
}
mk(path.join(HOME, '.claude/plugins/cache/demo/lazy-dev/1.0.0/skills/lazy-dev/SKILL.md'), '---\nname: lazy-dev\ndescription: Le plus petit changement qui marche\n---\n');
mk(path.join(HOME, '.claude/vigie-routing.json'), JSON.stringify({
  categories: { web: 'web & design', 'web/design': 'design', 'web/seo': 'SEO', dev: 'développement', 'dev/tests': 'tests & debug', 'dev/api': 'API', qualite: 'qualité', livraison: 'livraison' },
  skills: Object.fromEntries(Object.entries(SK).filter(([, v]) => v[1]).map(([n, [, cat, prio, mode, keywords]]) => [n, { cat, prio, mode, keywords }])),
}));
process.env.HOME = HOME; // router.js lit la config globale dans os.homedir()
const { parseSession, mergeSessions, listSkills } = require(path.join(EXT, 'src/transcript'));
const { loadRouting, route } = require(path.join(EXT, 'src/router'));
const { parseCodex, findCodexSessions } = require(path.join(EXT, 'src/codex'));
const mailbox = require(path.join(EXT, 'src/mailbox'));

// --- Histoire de démo : chaque fonction ajoute un événement horodaté ; mark() fixe une image (longueur de chaque fichier au moment T).
const T0 = Date.now() - 25 * 60000;
let clock = T0;
const ts = (s = 6) => new Date((clock += s * 1000)).toISOString();
const usage = (i, o, cr, cw) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw });
let mid = 0;
const OPUS = 'claude-opus-5-5', SONNET = 'claude-sonnet-5-5';
const L = { lead: [], a1: [], a2: [], a3: [] }, X = { main: [], kid: [] }, MAIL = [], marks = [];
const text = (k, t, stop, u, model) => L[k].push({ type: 'assistant', timestamp: ts(), message: { id: `m${mid++}`, model, content: [{ type: 'text', text: t }], stop_reason: stop, usage: u } });
const use = (k, name, input, id, u, model, stop = 'tool_use') => L[k].push({ type: 'assistant', timestamp: ts(), message: { id: `m${mid++}`, model, content: [{ type: 'tool_use', id, name, input }], stop_reason: stop, usage: u } });
const res = (k, id, t) => L[k].push({ type: 'user', timestamp: ts(2), message: { content: [{ type: 'tool_result', tool_use_id: id, content: t }] } });
const att = (k, a) => L[k].push({ type: 'attachment', timestamp: ts(1), attachment: a });
const prompt = (k, t) => L[k].push({ type: 'user', timestamp: ts(2), message: { content: t } });
const routedCtx = (ids) => ({ type: 'hook_additional_context', content: ids.map((s) => `<skill name="${s}" source="vigie-routing">${'x'.repeat(5000)}</skill>`).join('\n') });
const todos = (a, b, c, d) => [['Page contact', a], ['Formulaire accessible', b], ['Tests e2e', c], ['Revue croisée avec Codex', d]].map(([content, status]) => ({ content, status }));

const PROMPT = 'Ajoute une page contact avec un formulaire accessible, puis écris les tests';
const routed = route(loadRouting(CWD), PROMPT).ids;
const lu = (a) => usage(2, a, 24000, 900);

// Codex : rollouts ~/.codex/sessions/AAAA/MM/JJ/rollout-*.jsonl, sous-agent = rollout à part dont session_meta nomme le fil parent.
const CX = 'cx-main', KID = 'cx-kid';
const cx = (k, type, payload) => X[k].push({ timestamp: ts(1), type, payload });
const cxMsg = (k, p) => cx(k, 'event_msg', p);
let cid = 0;
const cxCall = (k, name, args, out, tok) => { const id = `c${cid++}`; cx(k, 'response_item', { type: 'function_call', name, arguments: JSON.stringify(args), call_id: id });
  cx(k, 'response_item', { type: 'function_call_output', call_id: id, output: out }); cxTok(k, tok); };
const cxTok = (k, [i, c, o]) => cxMsg(k, { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: c, output_tokens: o }, last_token_usage: { input_tokens: i } } });
const cxStart = (k, id, extra, p) => { cx(k, 'session_meta', { id, cwd: CWD, timestamp: ts(0), ...extra }); cx(k, 'turn_context', { model: 'gpt-5' }); cxMsg(k, { type: 'task_started' }); cxMsg(k, { type: 'user_message', message: p }); };

const send = (from, to, t) => MAIL.push({ t: ts(1), from, to, text: t });
const mark = () => marks.push({ now: clock + 3000, n: Object.fromEntries([...Object.entries(L), ...Object.entries(X)].map(([k, v]) => [k, v.length])), mail: MAIL.length });

// 1. Le lead démarre, planifie et lance « front »
att('lead', { type: 'hook_success', hookEvent: 'SessionStart', command: 'node ~/.claude/plugins/cache/demo/lazy-dev/hook.js', content: 'LAZY DEV MODE ACTIVE. '.repeat(60) });
att('lead', { type: 'skill_listing', content: 'x'.repeat(9000) });
att('lead', { type: 'instructions', content: 'x'.repeat(6000) });
prompt('lead', PROMPT);
att('lead', routedCtx(routed));
use('lead', 'Read', { file_path: 'src/pages/index.html' }, 'r1', usage(3, 180, 0, 21000), OPUS);
res('lead', 'r1', 'x'.repeat(4000));
use('lead', 'TodoWrite', { todos: todos('in_progress', 'pending', 'pending', 'pending') }, 'w1', lu(200), OPUS); res('lead', 'w1', 'ok');
use('lead', 'Agent', { description: 'front', prompt: 'Crée contact.html' }, 'a1', lu(160), OPUS);
prompt('a1', 'Crée la page contact et son formulaire accessible (labels, erreurs, focus)');
att('a1', routedCtx(['frontend-design', 'accessibilite']));
use('a1', 'Read', { file_path: 'src/pages/index.html' }, 's1', usage(3, 150, 0, 12000), SONNET); res('a1', 's1', 'x'.repeat(2500));
mark();
// 2. « tests » démarre pendant que « front » écrit la page
use('lead', 'Agent', { description: 'tests', prompt: 'Tests e2e du formulaire' }, 'a2', lu(160), OPUS);
use('a1', 'Write', { file_path: 'src/pages/contact.html' }, 's2', usage(2, 1800, 12000, 800), SONNET); res('a1', 's2', 'ok');
prompt('a2', 'Écris les tests e2e du formulaire de contact');
att('a2', routedCtx(['tests-e2e']));
use('a2', 'Read', { file_path: 'tests/home.spec.js' }, 't1', usage(3, 150, 0, 11000), SONNET); res('a2', 't1', 'x'.repeat(2000));
mark();
// 3. Codex, en parallèle dans le même projet, branche le formulaire sur l'API
cxStart('main', CX, {}, 'Branche le formulaire de contact sur POST /api/contact');
cxCall('main', 'shell', { command: 'rg -n "api/contact" src server' }, 'x'.repeat(1500), [9000, 4000, 300]);
cxMsg('main', { type: 'agent_message', message: 'Je crée le gestionnaire POST /api/contact.' });
use('a1', 'Edit', { file_path: 'src/pages/contact.html' }, 's3', usage(2, 900, 12800, 700), SONNET); res('a1', 's3', 'ok');
use('a2', 'Write', { file_path: 'tests/contact.spec.js' }, 't2', usage(2, 1700, 11000, 800), SONNET); res('a2', 't2', 'ok');
cxCall('main', 'apply_patch', { command: 'server/contact.js' }, 'ok', [14000, 9000, 900]);
mark();
// 4. Claude demande une relecture à Codex ; le lead lance « review »
send('claude', 'codex', 'Peux-tu relire src/pages/contact.html côté accessibilité ? Réponds-moi ici.');
use('lead', 'Agent', { description: 'review', prompt: 'Relis le diff' }, 'a3', lu(170), OPUS);
text('a1', 'Page contact terminée.', 'end_turn', usage(2, 90, 13500, 200), SONNET);
prompt('a3', 'Relis le diff de la page contact : sécurité et lisibilité');
att('a3', routedCtx(['revue-code', 'securite']));
use('a3', 'Read', { file_path: 'src/pages/contact.html' }, 'v1', usage(3, 140, 0, 9000), SONNET); res('a3', 'v1', 'x'.repeat(2200));
use('a2', 'Bash', { command: 'npx playwright test contact' }, 't3', usage(2, 120, 11800, 500), SONNET); res('a2', 't3', '4 passed');
mark();
// 5. Codex lit le message et lance son propre sous-agent
cxCall('main', 'lire', { moi: 'codex' }, 'Relire contact.html (a11y)', [17000, 12000, 1100]);
cxCall('main', 'spawn_agent', { name: 'a11y' }, 'ok', [18000, 13000, 1200]);
cxStart('kid', KID, { parent_thread_id: CX, agent_nickname: 'a11y' }, 'Relis src/pages/contact.html : labels, erreurs, focus');
cxCall('kid', 'shell', { command: 'cat src/pages/contact.html' }, 'x'.repeat(2400), [6000, 0, 200]);
use('a3', 'Bash', { command: 'git diff --stat' }, 'v2', usage(2, 100, 9000, 400), SONNET); res('a3', 'v2', '3 files changed');
mark();
// 6. Le sous-agent Codex trouve un défaut
cxCall('kid', 'shell', { command: 'npx axe src/pages/contact.html' }, '1 violation : aria-describedby manquant', [9000, 4000, 500]);
cxMsg('kid', { type: 'agent_message', message: 'Un champ e-mail sans aria-describedby.' });
cxMsg('kid', { type: 'task_complete' });
use('a2', 'Edit', { file_path: 'tests/contact.spec.js' }, 't4', usage(2, 400, 12300, 300), SONNET); res('a2', 't4', 'ok');
mark();
// 7. Codex répond à Claude
cxMsg('main', { type: 'agent_message', message: 'Relu : labels OK, il manque aria-describedby sur l\'e-mail.' });
send('codex', 'claude', 'Relu : labels et focus OK. Il manque aria-describedby sur le champ e-mail (erreur non annoncée).');
cxTok('main', [21000, 15000, 1500]);
mark();
// 8. Le lead corrige et écrit au sous-agent « tests »
use('lead', 'TodoWrite', { todos: todos('completed', 'in_progress', 'in_progress', 'in_progress') }, 'w2', lu(200), OPUS); res('lead', 'w2', 'ok');
send('claude', 'tests', 'Ajoute un test : l\'erreur e-mail doit être liée au champ (aria-describedby).');
use('lead', 'Edit', { file_path: 'src/pages/contact.html' }, 'e2', usage(2, 700, 25000, 600), OPUS); res('lead', 'e2', 'ok');
use('a2', 'Write', { file_path: 'tests/contact-a11y.spec.js' }, 't5', usage(2, 900, 12600, 400), SONNET); res('a2', 't5', 'ok');
text('a3', 'Rien de bloquant, un conseil : valider côté serveur aussi.', 'end_turn', usage(2, 110, 9400, 200), SONNET);
mark();
// 9. Les tests passent, tout se termine
send('tests', 'claude', '5 tests passent, dont l\'erreur e-mail liée au champ.');
use('a2', 'Bash', { command: 'npx playwright test contact' }, 't6', usage(2, 120, 13000, 400), SONNET); res('a2', 't6', '5 passed');
text('a2', '5 tests passent.', 'end_turn', usage(2, 90, 13500, 200), SONNET);
use('lead', 'TodoWrite', { todos: todos('completed', 'completed', 'completed', 'completed') }, 'w3', lu(200), OPUS); res('lead', 'w3', 'ok');
cxMsg('main', { type: 'agent_message', message: 'POST /api/contact est en place.' });
cxMsg('main', { type: 'task_complete' });
mark();
text('lead', 'La page contact est en place, relue par Codex, 5 tests passent.', 'end_turn', usage(2, 350, 27000, 300), OPUS);
mark();

// --- Rendu : une page navigateur (comme extension.js html(…, web)), images dans le temps
const dir = path.join(HOME, '.claude/projects', CWD.replace(/[^a-zA-Z0-9]/g, '-'));
const file = path.join(dir, 'demo.jsonl'), subDir = path.join(dir, 'demo/subagents');
const cxDir = path.join(HOME, '.codex/sessions/2026/12/10');
const jl = (a) => a.map((x) => JSON.stringify(x)).join('\n') + '\n';
const routing = loadRouting(CWD), skills = listSkills(HOME, CWD);
const limits = (now) => ({ five_hour: { used_percentage: 23, resets_at: Math.round(now / 1000) + 9000 }, seven_day: { used_percentage: 41, resets_at: Math.round(now / 1000) + 300000 }, at: now });
// Agent sélectionné (clic) par image : sa chronologie s'affiche sous les cartes.
const PICK = [null, null, null, null, 'review', 'a11y', 'a11y', 'codex', 'tests', 'lead'];
const DESC = { a1: 'front', a2: 'tests', a3: 'review' };

const tpl = fs.readFileSync(path.join(EXT, 'media/vigie.html'), 'utf8');
const page = (d, pick) => tpl.replaceAll('{{nonce}}', 'demo').replaceAll('{{view}}', 'live').replace('class="v-live"', 'class="v-live web"')
  .replace('const vscode = acquireVsCodeApi();', `const vscode = { web: true, postMessage() {} };
addEventListener('load',()=>{postMessage(${JSON.stringify(d).replace(/</g, '\\u003c')},'*');
${pick ? `setTimeout(()=>document.querySelector('.agent[data-a="${pick}"]')?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0})),200);` : ''}});`);

const frames = [];
const touch = (f, t) => fs.utimesSync(f, new Date(t), new Date(t));
marks.forEach((m, i) => {
  fs.rmSync(path.join(HOME, '.codex'), { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const all = [];
  mk(file, jl(L.lead.slice(0, m.n.lead))); touch(file, m.now);
  for (const k of ['a1', 'a2', 'a3']) if (m.n[k]) {
    const f = path.join(subDir, `agent-${k}.jsonl`);
    mk(f, jl(L[k].slice(0, m.n[k]))); mk(path.join(subDir, `agent-${k}.meta.json`), JSON.stringify({ description: DESC[k], toolUseId: { a1: 'a1', a2: 'a2', a3: 'a3' }[k] })); touch(f, m.now);
  }
  for (const [k, id] of [['main', CX], ['kid', KID]]) if (m.n[k]) { const f = path.join(cxDir, `rollout-2026-12-10T14-${id}.jsonl`); mk(f, jl(X[k].slice(0, m.n[k]))); touch(f, m.now); }
  mk(path.join(HOME, '.claude/vigie/mailbox.jsonl'), jl(MAIL.slice(0, m.mail)));
  // Comme extension.js : transcripts Claude + rollouts Codex du projet, fusionnés.
  const cxs = findCodexSessions(HOME, CWD, 1e12).map((f) => ({ ...parseCodex(f), mtime: m.now }));
  const session = mergeSessions([{ ...parseSession(file), mtime: m.now }, ...cxs]);
  session.agents.forEach((a) => { if (a.mtime && !a.lead) a.mtime = m.now; });
  const d = { project: CWD, session, skills, routing, hooked: true, limits: limits(m.now), route: route(routing, session.lastPrompt),
    routes: Object.fromEntries(session.agents.map((a) => [a.id, route(routing, a.lastPrompt)])), now: m.now,
    mail: { port: mailbox.PORT, up: true, messages: mailbox.recent(HOME, 100) } };
  fs.writeFileSync(path.join(W, 'live.html'), page(d, PICK[i]));
  const png = path.join(W, `f${String(i).padStart(2, '0')}.png`);
  execFileSync('chromium', ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', '--virtual-time-budget=1500',
    '--window-size=1920,1080', `--screenshot=${png}`, `file://${path.join(W, 'live.html')}`], { stdio: 'ignore' });
  frames.push(png);
});

execFileSync('python3', ['-I', '-c', `
import sys
from PIL import Image
fs = [Image.open(f).convert('RGB') for f in sys.argv[2:]]
pal = fs[-1].quantize(colors=128, method=Image.Quantize.MEDIANCUT)
q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in fs]
d = [1400] * len(q); d[0] = 2000; d[-1] = 4000
q[0].save(sys.argv[1], save_all=True, append_images=q[1:], duration=d, loop=0, optimize=True)
`, OUT, ...frames]);
console.log(`${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} Ko, ${frames.length} images) — captures dans ${W}`);
