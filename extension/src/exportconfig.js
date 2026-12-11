// Export de la config Claude Code dans une archive réinstallable ailleurs : manifeste des plugins/marketplaces (sources git),
// copies des fichiers locaux (CLAUDE.md, settings, agents, skills, mémoires, MCP, routage Vigie), install.sh et INSTALL.md.
// Les chemins du home deviennent __HOME__ (et __HOMEDIR__ sous sa forme encodée), les secrets __A_REMPLIR__.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SECRET = /token|secret|password|passwd|api[-_]?key|auth(?!or)|bearer|cookie|credential/i;
const HOLE = '__A_REMPLIR__';
const enc = (p) => p.replace(/[^a-zA-Z0-9]/g, '-');
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// Remplace les valeurs dont la clé ressemble à un secret ; tout ce qui est sous headers/env d'un serveur MCP aussi.
function scrub(v, removed, at = '', all = false) {
  if (Array.isArray(v)) return v.map((x, i) => scrub(x, removed, `${at}[${i}]`, all));
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    const p = at ? `${at}.${k}` : k;
    if (typeof x === 'string' && (all || SECRET.test(k))) { out[k] = HOLE; removed.push(p); }
    else out[k] = scrub(x, removed, p, all || (at.startsWith('mcpServers') && /^(headers|env)$/.test(k)));
  }
  return out;
}

function marketplaceSource(s) {
  if (!s) return null;
  if (s.source === 'github') return s.repo;
  if (s.source === 'git' || s.source === 'url') return s.url;
  return null; // directory : chemin local, rien à réinstaller ailleurs
}

function installScript(m, mcp) {
  const L = ['#!/usr/bin/env bash', '# Réinstalle la config Claude Code exportée par Vigie. Sauvegarde ce qu\'il remplace dans ~/.claude/backup-import-<date>.', 'set -euo pipefail',
    'SRC="$(cd "$(dirname "$0")" && pwd)"; C="$HOME/.claude"; BAK="$C/backup-import-$(date +%Y%m%d-%H%M%S)"',
    'ENC="$(printf %s "$HOME" | sed \'s/[^a-zA-Z0-9]/-/g\')"', 'mkdir -p "$C" "$BAK"',
    '# Chemins de la machine d\'origine -> ceux de cette machine (fichiers texte de l\'export).',
    'grep -rlI -e __HOME__ -e __HOMEDIR__ "$SRC" --exclude=install.sh --exclude=INSTALL.md | while IFS= read -r f; do H="$HOME" E="$ENC" perl -pi -e \'s/__HOMEDIR__/$ENV{E}/g; s/__HOME__/$ENV{H}/g\' "$f"; done',
    'put() { [ -e "$SRC/$1" ] || return 0; if [ -e "$C/$1" ]; then cp -a "$C/$1" "$BAK/"; fi; if [ -d "$SRC/$1" ]; then mkdir -p "$C/$1"; cp -a "$SRC/$1/." "$C/$1/"; else cp -a "$SRC/$1" "$C/$1"; fi; echo "ok  $1"; }',
    'for x in CLAUDE.md settings.json vigie-routing.json agents skills; do put "$x"; done',
    '# Mémoires : jamais écrasées si elles existent déjà sur cette machine.',
    'if [ -d "$SRC/memory" ]; then for d in "$SRC"/memory/*/; do n="$(basename "$d")"; n="${n/__HOMEDIR__/$ENC}"; mkdir -p "$C/projects/$n/memory"; cp -an "$d." "$C/projects/$n/memory/"; done; echo "ok  mémoires"; fi',
    'command -v claude >/dev/null || { echo "Claude Code introuvable : installe-le puis relance ce script pour les plugins et MCP."; exit 1; }'];
  for (const [name, src] of Object.entries(m.marketplaces)) if (src) L.push(`claude plugin marketplace add ${q(src)} || echo ${q(`marketplace ${name} : déjà là ou échec`)}`);
  for (const id of m.plugins) L.push(`claude plugin install ${q(id)} || echo ${q(`plugin ${id} : échec`)}`);
  for (const [name, cfg] of Object.entries(mcp)) {
    const json = JSON.stringify(cfg);
    L.push(json.includes(HOLE) ? `echo ${q(`MCP ${name} : secrets à remplir dans mcp.json, puis : claude mcp add-json --scope user ${name} '<json>'`)}`
      : `claude mcp add-json --scope user ${q(name)} ${q(json)} || echo ${q(`MCP ${name} : déjà là ou échec`)}`);
  }
  L.push('echo "Terminé. Ancienne config sauvegardée dans $BAK"', '');
  return L.join('\n');
}

function readme(m) {
  return `# Config Claude Code exportée le ${m.exportedAt.slice(0, 10)}

Pour réinstaller sur une autre machine (Claude peut le faire : « installe la config de ce dossier ») :

1. Installer Claude Code et s'y connecter.
2. Installer l'extension VS Code Vigie (${m.vigie.repository}, version ${m.vigie.version}) et l'ouvrir une fois.
3. Remplir les valeurs \`${HOLE}\` (secrets retirés à l'export) :
${m.secretsRemoved.length ? m.secretsRemoved.map((s) => `   - ${s}`).join('\n') : '   - aucune'}
4. Lancer \`bash install.sh\` (sous Windows : Git Bash ou WSL). Ce qui est remplacé est sauvegardé dans \`~/.claude/backup-import-<date>/\`.
5. Si le routage de skills est utilisé : commande « Vigie: Installer le routeur de skills ».

Contenu :
- \`manifest.json\` : plugins et marketplaces (réinstallés depuis leurs dépôts, pas copiés).
- \`skills/\`, \`agents/\` : copies complètes.
${m.memory ? "- \`memory/\` : mémoires par projet (dossiers nommés d'après le chemin du projet)." : '- Mémoires des projets : non incluses.'}
- \`CLAUDE.md\`, \`settings.json\`, \`mcp.json\`, \`vigie-routing.json\`.

⚠ ${m.memory ? 'Les mémoires, les' : 'Les'} skills et CLAUDE.md sont copiés tels quels : ils peuvent contenir des mots de passe ou des infos clients notés en clair. Archive personnelle, à ne pas partager publiquement.

Les chemins de la machine d'origine sont écrits \`__HOME__\` ; install.sh les remplace par ceux de cette machine.
`;
}

// Écrit l'export dans dir (créé), renvoie le manifeste.
function buildExport(home, dir, vigie = {}, { memory = false } = {}) {
  const c = path.join(home, '.claude');
  fs.mkdirSync(dir, { recursive: true });
  const removed = [];
  const copy = (from, to) => { if (fs.existsSync(from)) fs.cpSync(from, path.join(dir, to), { recursive: true, dereference: true, filter: (s) => !/[\\/](\.git|node_modules)$/.test(s) }); };
  copy(path.join(c, 'CLAUDE.md'), 'CLAUDE.md');
  copy(path.join(c, 'vigie-routing.json'), 'vigie-routing.json');
  copy(path.join(c, 'agents'), 'agents');
  copy(path.join(c, 'skills'), 'skills');
  const st = readJson(path.join(c, 'settings.json'));
  if (st) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(scrub(st, removed, ''), null, 2) + '\n');
  const mcp = scrub({ mcpServers: readJson(path.join(home, '.claude.json'))?.mcpServers || {} }, removed).mcpServers;
  if (Object.keys(mcp).length) fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify(mcp, null, 2) + '\n');
  const projects = path.join(c, 'projects'), H = enc(home);
  for (const p of memory && fs.existsSync(projects) ? fs.readdirSync(projects) : []) {
    const mem = path.join(projects, p, 'memory');
    if (fs.existsSync(mem)) copy(mem, path.join('memory', p.startsWith(H) ? '__HOMEDIR__' + p.slice(H.length) : p));
  }
  const ip = readJson(path.join(c, 'plugins', 'installed_plugins.json'));
  const km = readJson(path.join(c, 'plugins', 'known_marketplaces.json')) || {};
  const m = {
    exportedAt: new Date().toISOString(),
    vigie: { repository: vigie.repository || 'https://github.com/Samuel871933/claude-vigie', version: vigie.version || '' },
    marketplaces: Object.fromEntries(Object.entries(km).map(([k, v]) => [k, marketplaceSource(v.source)])),
    plugins: Object.keys(ip?.plugins || {}),
    pluginVersions: Object.fromEntries(Object.entries(ip?.plugins || {}).map(([k, v]) => [k, { version: v[0]?.version, commit: v[0]?.gitCommitSha }])),
    memory,
    secretsRemoved: removed.map((r) => (mcp && r.startsWith('mcpServers') ? 'mcp.json : ' + r.slice(11) : 'settings.json : ' + r)),
  };
  // shortcut: chemins Windows (antislashs doublés en JSON) non remplacés ; install.sh suppose bash de toute façon.
  // Chemins du home -> jetons, dans tous les fichiers texte (pas de NUL = texte).
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) { walk(f); continue; }
    const b = fs.readFileSync(f);
    if (b.includes(0)) continue;
    const t = b.toString('utf8'), u = t.split(home).join('__HOME__').split(H).join('__HOMEDIR__');
    if (u !== t) fs.writeFileSync(f, u);
  } };
  walk(dir);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'install.sh'), installScript(m, mcp), { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'INSTALL.md'), readme(m));
  return m;
}

// Archive .tar.gz (tar est livré avec Linux, macOS et Windows 10+).
function exportConfig(home, outFile, vigie, opts) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigie-export-'));
  const name = path.basename(outFile).replace(/\.tar\.gz$|\.tgz$/, '');
  try {
    const m = buildExport(home, path.join(tmp, name), vigie, opts);
    execFileSync('tar', ['-czf', outFile, '-C', tmp, name]);
    return m;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { buildExport, exportConfig, scrub };
