#!/usr/bin/env node
// Status line Claude Code enveloppée par Vigie : garde rate_limits (limites de l'abonnement) dans usage.json,
// puis lance la status line d'avant (statusline-prev.json) avec la même entrée et renvoie sa sortie.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const dir = __dirname;
let input = '';
try { input = fs.readFileSync(0, 'utf8'); } catch { /* pas d'entrée */ }
try {
  const rl = JSON.parse(input).rate_limits;
  // Écriture atomique : la vue lit ce fichier pendant que plusieurs sessions peuvent l'écrire.
  // Claude Code n'envoie pas toujours toutes les fenêtres : on fusionne avec le relevé précédent au lieu de l'écraser.
  let old = {};
  try { old = JSON.parse(fs.readFileSync(path.join(dir, 'usage.json'), 'utf8')); } catch { /* premier relevé */ }
  if (rl) { const tmp = path.join(dir, `usage.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`); fs.writeFileSync(tmp, JSON.stringify({ ...old, ...rl, at: Date.now() })); fs.renameSync(tmp, path.join(dir, 'usage.json')); }
} catch { /* entrée illisible : on ne touche à rien */ }
try {
  const prev = JSON.parse(fs.readFileSync(path.join(dir, 'statusline-prev.json'), 'utf8'));
  if (prev?.command) process.stdout.write(execSync(prev.command, { input, encoding: 'utf8', shell: true, timeout: 5000 }));
} catch { /* pas de status line d'avant, ou elle a échoué */ }
