// Routeur de skills Vigie. Config : ~/.claude/vigie-routing.json (globale) complétée par <projet>/.claude/vigie-routing.json (le projet gagne).
//   { "categories": { "dev": "développement" },
//     "skills": { "api-design": { "cat": "dev", "prio": 1, "mode": "routee", "keywords": ["endpoint", "api"] } } }
// mode « routee » : la skill est injectée par le hook UserPromptSubmit quand un mot-clé est dans le prompt
// (à combiner avec `disable-model-invocation: true` dans SKILL.md pour la retirer de la liste vue par Claude).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listSkills } = require('./transcript');

const MAX_CONTEXT = 9000; // au-delà de 10 000 caractères, Claude Code écrit le contexte dans un fichier (SPIKE §3)
const configFile = (dir) => path.join(dir, '.claude', 'vigie-routing.json'); // dir = projet, ou home pour la config globale

// Un fichier : null s'il manque ou est illisible.
function readRouting(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return { categories: c.categories || {}, skills: c.skills || {} };
  } catch { return null; }
}

// Globale + projet, le projet l'emporte skill par skill ; null si aucun des deux.
function loadRouting(cwd, home = os.homedir()) {
  const g = readRouting(configFile(home)), p = cwd && path.resolve(cwd) !== path.resolve(home) ? readRouting(configFile(cwd)) : null;
  if (!g && !p) return null;
  return { categories: { ...g?.categories, ...p?.categories }, skills: { ...g?.skills, ...p?.skills } };
}

const kws = (k) => (k.keywords || []).map((w) => String(w).trim().toLowerCase()).filter(Boolean);

// Mot-clé en début de mot : « test » trouve « tests », mais « ui » ne trouve pas « puis ».
const hit = (p, w) => new RegExp(`(^|[^\\p{L}\\p{N}_])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(p);

// Skills routées dont un mot-clé est dans le prompt, par priorité ; une seule par catégorie, 2 au maximum.
function route(cfg, prompt) {
  const p = String(prompt || '').toLowerCase();
  const hits = new Set();
  const found = Object.entries(cfg?.skills || {}).filter(([, k]) => {
    if (k.mode !== 'routee') return false;
    const w = kws(k).filter((x) => hit(p, x));
    w.forEach((x) => hits.add(x));
    return w.length > 0;
  }).sort((a, b) => (a[1].prio || 3) - (b[1].prio || 3));
  const seen = new Set();
  const ids = found.filter(([, k]) => !seen.has(k.cat) && seen.add(k.cat)).slice(0, 2).map(([id]) => id);
  return { ids, hits: [...hits] };
}

const body = (file) => fs.readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n?/, '').trim();

// Skills déjà injectées par le routeur dans ce transcript : pas réinjectées à chaque prompt (≈ 2 500 tokens chacune).
// Après une compaction, seule la partie qui suit le dernier marqueur compte : la skill revient si le prompt la demande.
// shortcut: marqueurs de compaction non observés dans les transcripts (aucune compaction) ; à vérifier si Claude Code en change.
function injected(file) {
  let t = '';
  try { t = file ? fs.readFileSync(file, 'utf8') : ''; } catch { return new Set(); }
  const cut = Math.max(t.lastIndexOf('"compact_boundary"'), t.lastIndexOf('"isCompactSummary":true'));
  if (cut > 0) t = t.slice(cut);
  return new Set([...t.matchAll(/<skill name=\\?"([\w:.-]+)\\?" source=\\?"vigie-routing/g)].map((m) => m[1]));
}

// Texte injecté : contenu des SKILL.md retenus (sauf ceux de skip, déjà dans la session), tronqué au budget.
function context(cfg, prompt, home, cwd, skip = new Set()) {
  const ids = route(cfg, prompt).ids.filter((id) => !skip.has(id));
  if (!ids.length) return '';
  const all = listSkills(home, cwd);
  const parts = ids.map((id) => {
    const k = all.find((s) => s.name === id);
    // Chaque skill garde sa balise fermante (sinon Vigie ne la reconnaît plus dans le transcript) : on coupe le corps, pas le bloc.
    if (!k) return '';
    // Trop longue : début + chemin du fichier, pour que Claude lise la suite au lieu d'agir sur une skill coupée.
    const b = body(k.file), max = Math.floor(MAX_CONTEXT / ids.length) - 250 - 2 * k.file.length - 110;
    const txt = b.length <= max ? b : `${b.slice(0, max)}\n[… skill coupée : lis la suite dans ${k.file} avant d'agir]`;
    // Dossier donné : les chemins relatifs de la skill (references/, scripts/) doivent rester lisibles.
    return `<skill name="${id}" source="vigie-routing">\nDossier de la skill : ${path.dirname(k.file)}\n${txt}\n</skill>`;
  }).filter(Boolean);
  const txt = parts.length ? `Skills chargées par le routeur Vigie (mots-clés du prompt) :\n${parts.join('\n')}` : '';
  return txt.length > MAX_CONTEXT ? txt.slice(0, MAX_CONTEXT) + '\n[… tronqué]' : txt;
}

module.exports = { loadRouting, readRouting, route, context, configFile, kws, injected };

// Réponse du hook selon l'événement ; null = rien à ajouter.
// UserPromptSubmit : { prompt } → additionalContext.
// PreToolUse sur Agent/Task (sous-agent, qui n'a pas de UserPromptSubmit) : skills ajoutées à son prompt.
// updatedInput remplace toute l'entrée : on renvoie tous les champs (SPIKE §2).
// Prompt du sous-agent : SubagentStart ne le donne pas et le transcript parent n'est pas encore écrit à ce moment.
// PreToolUse (avant le lancement) le dépose dans un fichier sans toucher à l'appel ; SubagentStart le prend (rename atomique : un seul preneur).
// shortcut: deux agents parallèles du même type peuvent s'échanger leurs prompts si l'ordre de démarrage diffère ; sans gravité (skills seulement).
const stashDir = (input) => path.join(os.tmpdir(), 'vigie-claims', String(input.session_id || 'x').replace(/[^\w-]/g, ''));
const typeOf = (t) => String(t || 'general-purpose').replace(/[^\w:.-]/g, '_');
function stash(input) {
  const ti = input.tool_input || {}, dir = stashDir(input);
  fs.mkdirSync(dir, { recursive: true });
  const id = String(input.tool_use_id || Date.now()).replace(/[^\w-]/g, '');
  fs.writeFileSync(path.join(dir, `${Date.now()}-${id}.${typeOf(ti.subagent_type)}.json`), JSON.stringify({ prompt: String(ti.prompt || '') }));
}
function subagentPrompt(input) {
  const dir = stashDir(input), suffix = `.${typeOf(input.agent_type)}.json`;
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(suffix)).sort(); } catch { return ''; }
  for (const f of files) {
    const taken = path.join(dir, f + '.taken');
    try { fs.renameSync(path.join(dir, f), taken); } catch { continue; } // déjà pris par un autre agent
    try { return JSON.parse(fs.readFileSync(taken, 'utf8')).prompt || ''; } catch { return ''; } finally { fs.rmSync(taken, { force: true }); }
  }
  return '';
}

function hook(input, home) {
  const { hook_event_name: ev, cwd } = input;
  // Vigie observe et route, il ne bloque jamais : plus de réécriture d'outil (updatedInput faisait refuser les appels parallèles en mode auto).
  if (ev === 'PreToolUse') { if (/^(Agent|Task)$/.test(input.tool_name)) stash(input); return null; }
  if (ev === 'SubagentStart') {
    const txt = context(loadRouting(cwd, home), subagentPrompt(input), home, cwd);
    return txt ? { hookSpecificOutput: { hookEventName: 'SubagentStart', additionalContext: txt } } : null;
  }
  // Comptes rendus de sous-agents et notifications de tâches passent aussi par UserPromptSubmit : ce ne sont pas des prompts de l'utilisateur.
  if (/<(agent-message|task-notification)[\s>]/.test(String(input.prompt || ''))) return null;
  const txt = context(loadRouting(cwd, home), input.prompt, home, cwd, injected(input.transcript_path));
  return txt ? { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: txt } } : null;
}

module.exports.hook = hook;

// Hook Claude Code : stdin JSON → stdout JSON. Ne bloque jamais le prompt ni l'outil.
if (require.main === module) {
  let raw = '';
  process.stdin.on('data', (c) => (raw += c)).on('end', () => {
    try {
      const out = hook(JSON.parse(raw), os.homedir());
      if (out) process.stdout.write(JSON.stringify(out));
    } catch (e) { process.stderr.write('vigie router: ' + e.message + '\n'); }
    process.exit(0);
  });
}
