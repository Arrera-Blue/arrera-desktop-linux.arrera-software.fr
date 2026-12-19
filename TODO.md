# TODO : `arrera-desktop`

Relecture du 14/12/2026 : cycle de vie (`extension.js`), schéma, paquet, scripts. `dock.js`, `topBar.js` et les autres modules ont été parcourus par recherche, pas relus ligne à ligne. L'extension n'a pas été lancée.

**Vérifié, rien à faire :** syntaxe des 8 fichiers JS, schéma valide en mode strict, toutes les clés du schéma sont utilisées par l'extension. `disable()` remet bien en place ce que `enable()` remplace.

## 🟠 Important
- [x] **Raccourcis trop larges** : `spotlight-shortcut` prend par défaut `Super+Espace`, `Ctrl+Espace` **et** `Alt+Espace`. `Ctrl+Espace` est l'autocomplétion des éditeurs de code, `Alt+Espace` le menu des fenêtres de GNOME. Ne garder que `Super+Espace`.
- [x] **Changement de clavier** : `Super+Espace` est retiré de `switch-input-source` et d'IBus. L'ancienne valeur n'est gardée qu'en mémoire, donc perdue si GNOME Shell plante. La sauvegarder dans GSettings et prévoir un autre raccourci, important pour les utilisateurs multilingues.
- [x] **Choix de l'utilisateur annulé** : GPaste est réactivé de force à chaque démarrage et déverrouillage. Forge l'est selon `enable-forge`, vrai par défaut. Ne le faire qu'une fois, à la première activation.
- [x] **Forge actif par défaut** : le pavage automatique surprend un débutant. Le désactiver par défaut sur Home et Éducation.
- [x] **GNOME 51 déclaré compatible sans test** (`metadata.json`). L'extension modifie beaucoup d'éléments internes (`_stateAdjustment`, `_overview._controls`, `Main.wm._switchInputSource`) qui cassent à chaque version. N'annoncer que les versions testées.
- [x] Requires du spec : borner aussi la version haute (`gnome-shell < 51`) pour éviter un bureau cassé après une mise à jour.

## 🟡 Qualité
- [x] **`stylesheet.css` : 13 778 lignes, 692 Ko**, dont environ 2 950 règles commençant par `.theme-material-expressive`, sans doute une variante par couleur. Le générer depuis un modèle (Sass) ou utiliser `-st-accent-color`.
- [x] Remplacer les variables `globalThis.arrera*` par des références passées aux modules.
- [x] Changelog du spec arrêté à `2026.2-2` pour une version `2026.4-1`. `Release` sans `%{?dist}`.
- [x] Ajouter `LICENSE` (GPL-2.0-or-later annoncée) et `%license`.
- [x] `launch_dev.sh` remplace la liste des extensions de la **vraie** session du développeur : la sauvegarder et la restaurer.
- [x] Textes en français en dur : ajouter gettext.
- [x] CI : ESLint et `glib-compile-schemas --strict`.

## 🔎 Reste à faire (19/12/2026)
- [ ] Tester la 2026.5 dans une vraie session : `Super+Espace`, `Super+Alt+Espace`, verrouillage, thèmes, extensions compagnon. Seuls la logique (réglages simulés), le lint et la construction du RPM ont été vérifiés.
- [ ] Tester GNOME 51, puis relever les versions dans `metadata.json` **et** dans le spec.
- [ ] Forge est désactivé par défaut, mais les saveurs `default` et `nextstep` et les presets 1 et 3 de `config_desktop.sh` l'activent encore. Vérifier ce qu'appliquent les éditions Home et Éducation.
- [ ] `stylesheet.css` est généré depuis Sass, mais le fichier livré pèse toujours environ 670 Ko. L'alléger demanderait de simplifier les règles elles-mêmes.
