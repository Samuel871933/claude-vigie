# Vigie — notes de développement

Extension VS Code qui lit les transcripts Claude Code (`~/.claude/projects/...`) et affiche tokens, modèles, agents, skills et todos de la dernière session du dossier ouvert. Barre d'état : `Vigie: 1.2M tok`.

## Lancer
- Ouvrir ce dossier dans VS Code puis `F5` (hôte de développement), ou :
  `code --extensionDevelopmentPath=/chemin/vers/vigie/extension`
- Disposition : **Skills** dans la barre d'activité (icône œil), **En direct** sous Skills, **Chronologie** dans le panneau du bas à côté du terminal Claude. `Vigie: Ouvrir le mode Vigie` (ou clic sur la barre d'état) ouvre le tout. Si l'extension Claude Code est installée, son chat occupe la barre latérale secondaire et « En direct » est empilé sous Skills à gauche : tout reste visible sans changer d'onglet (sinon `claude` est lancé dans un terminal) ; `Vigie: Rafraîchir`.

## Tester
`cd extension && node --test`

Le parseur (`src/transcript.js`) n'a pas besoin de VS Code :
`node src/transcript.js <session>.jsonl`

Le format des transcripts n'est pas une API publique : tout le parsing reste dans ce seul module.

## Routeur de skills
`Vigie: Installer le routeur de skills` (ou le bouton de la carte « Routage des skills ») ajoute les hooks `UserPromptSubmit`, `PreToolUse` et `SubagentStart` (sous-agents : `PreToolUse` note leur prompt sans modifier l’appel, `SubagentStart` ajoute les skills à leur contexte ; Vigie ne bloque ni ne réécrit aucun outil) dans `~/.claude/settings.json` et crée `~/.claude/vigie-routing.json` (un `.claude/vigie-routing.json` de projet le complète) :

```json
{ "categories": { "dev": "développement", "tests": "tests" },
  "skills": { "api-design": { "cat": "dev", "prio": 1, "mode": "routee", "keywords": ["endpoint", "api"] } } }
```

Une skill `routee` est injectée (contenu de SKILL.md) quand un mot-clé est dans le prompt : une par catégorie, la plus prioritaire, 2 au maximum. Pour la retirer de la liste que Claude voit à chaque requête, ajouter `disable-model-invocation: true` dans son SKILL.md (sinon ⚠ dans l'arbre). Test du hook seul : `echo '{"prompt":"nouvel endpoint","cwd":"'$PWD'"}' | node src/router.js`

## Éditeur de skill
Clic sur une skill dans l'arbre (ou `+` / `Vigie: Nouvelle skill`) : formulaire SKILL.md (name, description, contenu) + hiérarchie Vigie (catégorie, P1-3, mode, mots-clés), bouton « Tester le routage » sans rien écrire. En mode routée, l'enregistrement ajoute `disable-model-invocation: true` ; repassée en auto, la skill redevient visible. Skills de plugin : lecture seule, « Copier dans le projet ».

## Codex et messagerie
- `src/codex.js` lit les rollouts `~/.codex/sessions/**` du dossier ouvert ; un sous-agent Codex (rollout dont `session_meta` nomme un parent) est rangé sous son fil.
- `src/mailbox.js` : serveur MCP HTTP sur `127.0.0.1:47321` (Host + jeton vérifiés), outils `envoyer` / `lire` / `qui`, déclaré dans `~/.claude.json` et `~/.codex/config.toml` à l'activation.

## Coût, origine, agents
- Coût ≈ équivalent tarif API (`src/pricing.js`, tarifs figés), total, par agent et dans la barre d'état. Ce n'est pas la facture d'un abonnement.
- « D'où viennent les tokens » : contexte du lead estimé à partir des pièces jointes du transcript (liste des skills, CLAUDE.md, MCP, hooks, sorties d'outils) ; le reste est attribué au prompt système et aux outils.
- Chronologie : un onglet par agent (outils + texte, lecture seule) ; clic sur un agent dans « En direct » ouvre son onglet. Survol croisé agent ↔ skill entre les deux vues.
