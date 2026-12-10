// Tarifs API Anthropic en $/MTok (skill claude-api, cache du 2026-11-03) : [entrée, sortie, lecture de cache].
// Écriture de cache : 1,25× l'entrée (5 min), 2× (1 h).
// shortcut: tarifs figés et 1re partie (pas Bedrock/Vertex) ; un abonnement Claude n'est pas facturé ainsi, c'est un équivalent API.
const PRICES = [
  [/fable-5-2|mythos-5-2/, [8, 40, 0.2]],
  [/fable|mythos/, [10, 50, 1]],
  [/opus-5-5/, [4, 20, 0.2]],
  [/opus-4-1|opus-4-20|3-opus/, [15, 75, 1.5]], // anciens Opus (3, 4, 4.1)
  [/opus/, [5, 25, 0.5]],
  [/sonnet-5-5/, [2, 10, 0.1]],
  [/sonnet-5/, [2, 10, 0.2]],
  [/sonnet/, [3, 15, 0.3]],
  [/haiku-5-5/, [0.1, 0.5, 0.01]],
  [/3-5-haiku/, [0.8, 4, 0.08]],
  [/3-haiku/, [0.25, 1.25, 0.03]],
  [/haiku/, [1, 5, 0.1]],
];

// Coût en $ d'un usage de message ; null si le modèle est inconnu.
function cost(model, u) {
  const p = PRICES.find(([re]) => re.test(model))?.[1];
  if (!p) return null;
  const [i, o, r] = p, cc = u.cache_creation || {};
  const w1h = cc.ephemeral_1h_input_tokens || 0;
  const w5m = cc.ephemeral_5m_input_tokens ?? Math.max(0, (u.cache_creation_input_tokens || 0) - w1h);
  return ((u.input_tokens || 0) * i + (u.output_tokens || 0) * o + (u.cache_read_input_tokens || 0) * r + w5m * i * 1.25 + w1h * i * 2) / 1e6;
}

module.exports = { cost };
