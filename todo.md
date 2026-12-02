# TODO - Arrera Desktop (GNOME 50 / Fedora 44+)

> **Cible** : GNOME Shell 50+ exclusivement (Fedora 44 minimum).  
> Pas de rétrocompatibilité requise avec GNOME 45-47 : utilisation native des API modernes (Clutter Gestures, modern ESM).

---

## 🔴 1. Priorité Haute : Bugs Bloquants & Comportement Critique

- [x] **[extension.js] Corriger l'inversion d'assignation dans `_restoreOverviewControls`**
  - **Fichier** : `extension.js` (ligne ~620)
  - **Problème** : `this._origAdjustmentUpper = controls._stateAdjustment.upper;` écrase la sauvegarde au lieu de restaurer la valeur d'origine.
  - **Action** : Rétabli `controls._stateAdjustment.upper = this._origAdjustmentUpper;` pour ne pas casser la grille d'applications native lors de la désactivation.

- [x] **[dock.js] Éliminer le triple déclenchement du menu clic-droit**
  - **Fichier** : `dock.js` (`DockAppIcon`, lignes ~129-142 et 161)
  - **Problème** : `button-press-event`, `rightClickGesture` et `vfunc_clicked` interceptent tous le clic secondaire et appellent `popupMenu()`, provoquant l'ouverture puis la fermeture instantanée du menu.
  - **Action** : Unifié la gestion du clic droit via le geste natif GNOME 50 (`Clutter.ClickGesture` dédié) et bloqué les doublons d'événements.

- [x] **[dock.js] Corriger la fuite mémoire des menus contextuels d'icônes**
  - **Fichier** : `dock.js` (`DockAppIcon.destroy()`, ligne ~504)
  - **Problème** : `this._menu` (`AppMenu`) ajouté à `Main.uiGroup` n'est jamais détruit lorsque l'icône est détruite (changement de favoris, fermeture d'app).
  - **Action** : Ajouté la fermeture et la destruction propre de `this._menu` et le retrait de `Main.uiGroup` dans `_onDestroy()`.

- [x] **[dock.js / extension.js] Résoudre le "trou noir" dans l'Overview**
  - **Fichiers** : `extension.js` (ligne ~324) et `dock.js` (lignes ~2833-2843)
  - **Problème** : Le Dash natif est forcé invisible avec une hauteur réservée de 72px, tandis que le Dock Arrera s'estompe jusqu'à `opacity = 0` dans le sélecteur de fenêtres (`val = 1`). L'utilisateur n'a plus aucun dock dans l'aperçu.
  - **Action** : Aligné la logique d'affichage du dock Arrera dans l'Overview pour qu'il prenne véritablement la place du Dash natif de façon visible et fluide (`factor = 1.0`).

---

## 🟠 2. Priorité Moyenne : Ergonomie & Affichage

- [x] **[dock.js] Corriger la réservation d'espace (Strut) en mode vertical latéral**
  - **Fichier** : `dock.js` (`updatePosition()`, lignes ~4029-4045)
  - **Problème** : Quand le dock est à gauche ou à droite avec la Top Bar affichée, Mutter ignore la strut car `y1 > monitor.y`. Les fenêtres maximisées recouvrent le dock.
  - **Action** : Ajusté la géométrie pour couvrir toute la hauteur du moniteur avec un décalage du pill sous la Top Bar (`margin_top = panelHeight`).

- [x] **[metadata.json] Nettoyer les versions cibles**
  - **Fichier** : `metadata.json`
  - **Action** : Réduit `shell-version` à `["50", "51"]` pour cibler directement Fedora 44+ / GNOME 50+.

- [x] **[appLauncher.js / dock.js / extension.js] Fiabilisation du cycle de vie des widgets et Z-Order**
  - **Fichiers** : `appLauncher.js`, `dock.js`, `extension.js`
  - **Problème** : Crash compositeur lié à la mise en cache d'acteurs Clutter (`MacAppItem disposed`) et échecs d'assertions sur `set_child_above_sibling` avec des conteneurs non-directs.
  - **Action** : Gestion saine du cycle de vie sans mise en cache d'acteurs C volatils, et vérification stricte de parent direct (`get_parent() === container`) avant tout réordonnancement Z-Order.

- [x] **[topBar.js] Analyse asynchrone / sécurisée de la luminosité du fond d'écran**
  - **Fichier** : `topBar.js` (`_detectWallpaperBrightness()`, lignes ~782-788)
  - **Problème** : I/O disque synchrone et décodage pixbuf direct sur le thread du compositeur (freeze possible sur images lourdes ou diaporamas XML).
  - **Action** : Mis en cache le résultat (`_cachedBrightness`) et sécurisé les fichiers XML de fond d'écran dynamique GNOME.

- [x] **[arreraSpot.js] Implémentation d'Arrera Spot (Spotlight macOS)**
  - **Fichiers** : `arreraSpot.js`, `extension.js`, `stylesheet.css`, `schemas/`, `bash_file/config_desktop.sh`
  - **Fonctionnalités** :
    - Activation par raccourci clavier `Windows + Espace` (`<Super>space`) avec libération automatique du conflit GNOME `switch-input-source`.
    - Recherche instantanée d'applications (`Shell.AppSystem`).
    - Recherche asynchrone non-bloquante de fichiers dans les dossiers personnels (`Documents`, `Téléchargements`, etc.).
    - Évaluation arithmétique instantanée (calculatrice intégrée).
    - Navigation intégrale au clavier (`↑`, `↓`, `Entrée`, `Échap`).
    - Adaptation dynamique aux thèmes Arrera (`material-expressive`, `vanilla-gnome`, `black`, `white`).

---

## 🔵 3. Priorité Basse : Scripts & Finitions

- [x] **[bash_file] Unification des scripts dans `config_desktop.sh`**
  - **Fichiers** : `bash_file/config_desktop.sh` (remplace `switch_flavor.sh` et `flavor_builder.sh`)
  - **Action** : Créé un outil unique en CLI et TUI avec documentation détaillée de chaque paramètre, gestion du schéma unifié `org.gnome.shell.extensions.arrera-desktop`, et support d'export / import de saveurs depuis/vers des fichiers texte `.txt`.

- [x] **[bash_file] Corriger la coquille de nommage**
  - **Action** : Renommé `lauch_dev.sh` en `launch_dev.sh`.

- [x] **[prefs.js] Optionnel : Créer une page de paramètres native Adw/GTK4**
  - **Action** : Ajouté `prefs.js` moderne (Adw/GTK4, GNOME 50+) couvrant toutes les clés du schéma `org.gnome.shell.extensions.arrera-desktop` directement depuis GNOME Extensions / Extension Manager.
