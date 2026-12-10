<p align="center">
  <img src="extension/media/icon.png" width="112" alt="">
</p>

<h1 align="center">Vigie</h1>

<p align="center">
  <b>Voir en direct ce que Claude Code fait et consomme.</b><br>
  Tokens, agents, skills chargées, et un routeur qui ne charge une skill que quand ton prompt en parle.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-e0895a?style=flat-square&labelColor=161a21" alt="Licence MIT"></a>
  <img src="https://img.shields.io/badge/VS%20Code-%E2%89%A5%201.90-e0895a?style=flat-square&labelColor=161a21" alt="VS Code 1.90 ou plus">
  <img src="https://img.shields.io/badge/r%C3%A9seau-aucun-7bc47f?style=flat-square&labelColor=161a21" alt="Aucun appel réseau">
</p>

<p align="center">
  <a href="#ce-que-montre-vigie">Fonctions</a> ·
  <a href="#routeur-de-skills">Routeur</a> ·
  <a href="#installer">Installer</a> ·
  <a href="#limites">Limites</a>
</p>

<!-- Démo : déposer docs/demo.gif puis décommenter
<p align="center"><img src="docs/demo.gif" width="820" alt="Vigie dans VS Code : arbre des skills, agents en direct, chronologie"></p>
-->

Vigie lit les transcripts que Claude Code écrit déjà sur le disque (`~/.claude/projects/…`). Elle n'envoie rien sur le réseau et ne modifie pas Claude Code.

## Ce que montre Vigie

- **Skills** : l'arbre de toutes les skills installées.
  - En haut, ce qui est **toujours chargé** : les plugins dont un hook SessionStart injecte du texte, avec le coût en tokens par session.
  - En dessous, ce qui est chargé **à la demande**, rangé dans des catégories sur autant de niveaux que tu veux.
  - Les skills hors catégorie sont signalées, avec un bouton pour les faire classer par Claude.
- **En direct** : chaque agent et sous-agent, ce qu'il fait, les skills qu'il a chargées, et les limites du forfait.
- **Chronologie** : un onglet par agent, avec ses outils et ses messages.
- **Éditeur de skill** : SKILL.md (nom, description, contenu), la catégorie, la priorité et le mode de routage, plus les fichiers joints de la skill (`references/`, `scripts/`…).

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

## Tests

```sh
cd extension && node --test
```

## Limites

- Le format des transcripts de Claude Code n'est pas une API publique. Tout le parsing est regroupé dans `src/transcript.js`.
- Les coûts sont des équivalents au tarif de l'API, pas la facture d'un abonnement.

## Licence

MIT, voir [LICENSE](LICENSE).
# claude-vigie
