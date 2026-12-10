<p align="center">
  <img src="extension/media/icon.png" width="112" alt="">
</p>

<h1 align="center">Vigie</h1>

<p align="center">
  <b>Voir en direct ce que font et consomment tes agents Claude Code, Codex et Gemini.</b><br>
  Tokens, arbre des agents, skills chargées, messagerie entre agents, et un routeur qui ne charge une skill que quand ton prompt en parle.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-e0895a?style=flat-square&labelColor=161a21" alt="Licence MIT"></a>
  <img src="https://img.shields.io/badge/VS%20Code-%E2%89%A5%201.90-e0895a?style=flat-square&labelColor=161a21" alt="VS Code 1.90 ou plus">
  <img src="https://img.shields.io/badge/donn%C3%A9es-locales-7bc47f?style=flat-square&labelColor=161a21" alt="Données lues en local">
</p>

<p align="center">
  <a href="#ce-que-montre-vigie">Fonctions</a> ·
  <a href="#messagerie-entre-agents">Messagerie</a> ·
  <a href="#routeur-de-skills">Routeur</a> ·
  <a href="#installer">Installer</a> ·
  <a href="#limites">Limites</a>
</p>

<p align="center"><img src="docs/demo.gif" width="100%" alt="Vigie : skills à gauche, agents Claude et Codex en direct avec leurs messages à droite"></p>

<p align="center"><sub>Démo générée par <code>node docs/demo/make-demo.js</code> sur un projet fictif.</sub></p>

Vigie lit les transcripts que Claude Code, Codex et Gemini (CLI ou Code Assist) écrivent déjà sur le disque (`~/.claude/projects/…`, `~/.codex/sessions/…`, `~/.gemini/tmp/…`). Elle n'envoie rien ailleurs, à une exception près : pour afficher les limites de ton forfait, elle interroge l'API d'Anthropic avec la connexion que Claude Code a déjà (`~/.claude/.credentials.json`), comme le fait `/usage`.

Ce qu'elle modifie chez toi, au premier lancement :
- `~/.claude/settings.json` : sa status line (l'ancienne reste affichée, et si tu la retires Vigie ne la remet pas). Le routeur seulement si tu le demandes.
- `~/.claude.json` et `~/.codex/config.toml` : le serveur MCP local de la messagerie (bloc entre marqueurs dans le fichier Codex).

Tout est retiré par `Vigie: Retirer le routeur et la status line` ou à la désinstallation.

## Ce que montre Vigie

- **Skills** : l'arbre de toutes les skills installées.
  - En haut, ce qui est **toujours chargé** : les plugins dont un hook SessionStart injecte du texte, avec le coût en tokens par session.
  - En dessous, ce qui est chargé **à la demande**, rangé dans des catégories sur autant de niveaux que tu veux.
  - Les skills hors catégorie sont signalées, avec un bouton pour les faire classer par Claude.
- **En direct** : l'arbre des agents (conversations Claude Code, Codex et Gemini du projet en parallèle, et leurs sous-agents), ce que chacun fait, son coût, les skills qu'il a chargées, d'où vient le contexte, et les limites du forfait.
- **Messages** : les échanges entre agents par la messagerie Vigie.
- **Navigateur** : `Vigie: Ouvrir le dashboard dans le navigateur` ouvre la même vue sur une seule page ; un clic sur un agent affiche son historique.
- **Chronologie** : un onglet par agent, avec ses outils et ses messages.
- **Éditeur de skill** : SKILL.md (nom, description, contenu), la catégorie, la priorité et le mode de routage, plus les fichiers joints de la skill (`references/`, `scripts/`…).

## Messagerie entre agents

Vigie fait tourner un petit serveur MCP local (`127.0.0.1:47321`, protégé par un jeton dans `~/.claude/vigie/`) et le déclare à Claude Code et à Codex. Chaque agent y gagne trois outils :

- `envoyer(de, a, message)` : écrit à un agent nommé, ou à `tous` ;
- `lire(moi)` : récupère ses nouveaux messages ;
- `qui()` : liste les agents vus et leur dernière activité.

Exemple : « Demande à codex-mon-site une relecture de la page contact, puis lis sa réponse. » Claude envoie, Codex lit et répond, Vigie affiche l'échange. Un agent ne reçoit un message que lorsqu'il appelle `lire` : rien n'est poussé dans une conversation en cours.

Les messages sont dans `~/.claude/vigie/mailbox.jsonl` (les 1 000 derniers sont gardés au-delà de 2 Mo). Ce qu'un agent écrit arrive tel quel dans le contexte d'un autre : ne branche dessus que des agents à qui tu fais confiance.

## Routeur de skills

Une skill en mode `routee` est masquée à Claude : elle ne coûte aucun token tant qu'elle ne sert pas. Un hook l'injecte quand un de ses mots-clés apparaît dans le prompt. Une skill en mode `auto` reste visible, et Claude décide seul de la charger.

La configuration est dans `~/.claude/vigie-routing.json`. Un fichier `.claude/vigie-routing.json` dans un projet la complète, et ses valeurs l'emportent :

```json
{
  "categories": { "web": "web & design", "web/seo": "SEO", "web/seo/local": "local & e-commerce" },
  "skills": { "seo-local": { "cat": "web/seo/local", "prio": 2, "mode": "routee", "keywords": ["fiche google", "seo local"] } }
}
```

Les `/` dans l'identifiant d'une catégorie créent les sous-niveaux de l'arbre. Le routeur injecte au plus 2 skills par prompt, et une seule par catégorie.

Pour l'installer : commande `Vigie: Installer le routeur de skills`.

## Installer

```sh
cd extension
npx @vscode/vsce package        # produit vigie-<version>.vsix
code --install-extension vigie-*.vsix
```

Pour développer : ouvrir `extension/` dans VS Code, puis `F5`.

Pour tout retirer de Claude Code : commande `Vigie: Retirer le routeur et la status line`. C'est aussi fait automatiquement quand on désinstalle l'extension. La status line d'avant est remise, les skills routées redeviennent visibles par Claude, et `~/.claude/vigie-routing.json` est gardé.

## Tests

```sh
cd extension && node --test
```

## Limites

- Le format des transcripts de Claude Code n'est pas une API publique. Tout le parsing est regroupé dans `src/transcript.js`.
- Pareil pour les rollouts de Codex (`src/codex.js`) et les sessions Gemini (`src/gemini.js`).
- Les coûts sont des équivalents au tarif de l'API, pas la facture d'un abonnement. Gemini 2.5 Pro et 2.5 Flash ne sont pas chiffrés (tarifs non vérifiés). Pour Codex et Gemini, l'origine du contexte est estimée d'après la taille des textes.
- Seules les conversations actives dans les 10 dernières minutes sont affichées ; chaque agent garde ses 100 derniers événements.

## Licence

MIT, voir [LICENSE](LICENSE).
