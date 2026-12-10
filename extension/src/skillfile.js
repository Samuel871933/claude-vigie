// Lecture / écriture de SKILL.md : frontmatter YAML simple + corps markdown. Les clés inconnues sont conservées telles quelles.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FM = /^---\n([\s\S]*?)\n---\n?/;
const unquote = (v) => { try { return v.startsWith('"') ? JSON.parse(v) : v.replace(/^'|'$/g, ''); } catch { return v; } };

// Valeur d'une clé ; un bloc YAML (`>` ou `|`) suivi de lignes indentées est recollé en une ligne.
function get(fm, key) {
  const m = fm.match(new RegExp(`^${key}:[ \\t]*(.*)((?:\\n[ \\t]+.*)*)`, 'm'));
  if (!m) return '';
  const v = m[1].trim();
  return /^[>|][-+]?$/.test(v) ? m[2].split('\n').map((l) => l.trim()).filter(Boolean).join(' ') : unquote(v);
}

// Remplace (ou retire si value === null) une clé et ses lignes de continuation indentées.
// Garde la position de la clé si elle existe déjà.
function set(fm, key, value) {
  const re = new RegExp(`^${key}:.*(?:\\n[ \\t]+.*)*(\\n|$)`, 'm');
  const line = value === null ? '' : `${key}: ${value}`;
  if (re.test(fm)) return fm.replace(re, (_, nl) => (line ? line + nl : '')).replace(/\n+$/, '');
  return line ? `${fm}${fm ? '\n' : ''}${line}` : fm;
}

function read(file) {
  let src = '';
  try { src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); } catch { /* absent ou illisible */ }
  const fm = (src.match(FM) || [])[1] || '';
  return { fm, description: get(fm, 'description'), hidden: get(fm, 'disable-model-invocation') === 'true', body: src.replace(FM, '') };
}

// JSON.stringify produit une chaîne YAML double-quotée valide (guillemets, deux-points, retours à la ligne).
function write(file, { name, description, hidden, body }) {
  let fm = read(file).fm;
  fm = set(fm, 'name', name);
  fm = set(fm, 'description', JSON.stringify(description || ''));
  fm = set(fm, 'disable-model-invocation', hidden ? 'true' : null);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Écriture atomique : un plantage en cours d'écriture ne doit pas tronquer la skill.
  atomic(file, `---\n${fm}\n---\n${body.replace(/^\n+/, '')}`);
}

// tmp au nom aléatoire créé en exclusif ('wx') : un lien symbolique planté dans un dépôt au nom du tmp n'est jamais suivi.
function atomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  // Mode du fichier remplacé gardé (ex. 0600 d'une config qui contient un jeton).
  let mode; try { mode = fs.statSync(file).mode & 0o777; } catch { /* fichier neuf */ }
  fs.writeFileSync(tmp, data, { flag: 'wx' });
  try { if (mode !== undefined) fs.chmodSync(tmp, mode); fs.renameSync(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

module.exports = { read, write, atomic };
