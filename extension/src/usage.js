// Limites de l'abonnement lues à la source (adresse de /usage de Claude Code), avec la connexion de ~/.claude/.credentials.json.
// La status line n'est lancée que par Claude Code en terminal : sans cela, le panneau VS Code reste sur un relevé figé.
// shortcut: adresse non documentée (format au 2026-12) ; si elle change, Vigie retombe sur usage.json (status line).
const fs = require('fs');
const path = require('path');

// { five_hour: { utilization, resets_at (ISO) }, seven_day: …, autres fenêtres ou null } → format de la status line.
function fromOauth(j) {
  const out = {};
  for (const [k, w] of Object.entries(j || {})) {
    if (w && typeof w === 'object' && typeof w.utilization === 'number') out[k] = { used_percentage: w.utilization, resets_at: w.resets_at };
  }
  return Object.keys(out).length ? out : null;
}

// Jeton expiré : on ne le renouvelle pas (Claude Code s'en charge, écrire dans ses identifiants serait risqué).
async function fetchUsage(home) {
  let o;
  try { o = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8')).claudeAiOauth; } catch { return null; }
  if (!o?.accessToken || (o.expiresAt && o.expiresAt < Date.now())) return null;
  const r = await fetch('https://api.anthropic.com/api/oauth/usage', {
    headers: { Authorization: `Bearer ${o.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!r.ok) { console.warn('Vigie : limites refusées, HTTP', r.status); return null; }
  const l = fromOauth(await r.json());
  return l && { ...l, at: Date.now() };
}

module.exports = { fromOauth, fetchUsage };
