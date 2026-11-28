# Configuration GSettings - Arrera Desktop

* **Schéma** : `org.gnome.shell.extensions.arrera-desktop`
* **Chemin** : `/org/gnome/shell/extensions/arrera-desktop/`

---

## 🎨 1. Général & Thème Visuel

### `theme-mode` (chaîne)
* **Description** : Style d'application du thème de couleur unifié pour le dock, le lanceur d'applications et Arrera Spot.
* **Valeurs possibles** :
  * `'material-expressive'` *(défaut)* : Material 3 Expressive façon Googlebook OS / Aluminium OS, adaptatif automatiquement au mode clair/sombre GNOME (`color-scheme`) et teinté selon la couleur d'accentuation GNOME (`accent-color`).
  * `'vanilla-gnome'` : Gris sombre GNOME standard (`#38383b`).
  * `'black'` : Noir vanilla épuré de la top bar GNOME.
  * `'white'` : Fond blanc lumineux avec icônes et typographie sombres.

### `logo-color` (chaîne)
* **Description** : Style de couleur du logo officiel Arrera Blue (dans la Top Bar et le Dock).
* **Valeurs possibles** :
  * `'colored'` *(défaut)* : Suit dynamiquement la couleur d'accentuation de GNOME (`accent-color`).
  * `'white'` : Blanc monochrome.
  * `'black'` : Noir monochrome.

### `launch-custom-app` (booléen)
* **Description** : Lance une application au clic sur le logo Arrera au lieu d'ouvrir l'Overview des activités.
* **Valeurs** : `true`, `false` *(défaut)*.

### `custom-app-id` (chaîne)
* **Description** : Identifiant du fichier `.desktop` de l'application à lancer lors du clic sur le logo Arrera (ex: `org.gnome.Nautilus.desktop`, `org.gnome.Ptyxis.desktop`, `org.mozilla.firefox.desktop`).
* **Valeur par défaut** : `''` *(vide : ouvre la Vue Activités GNOME)*.

---

## 🖥️ 2. Barre Supérieure (Top Bar)

### `topbar-theme` (chaîne)
* **Description** : Apparence visuelle de la barre supérieure (indépendant du thème du dock).
* **Valeurs possibles** :
  * `'vanilla'` *(défaut)* : Style GNOME d'origine.
  * `'material-expressive'` : Material 3 Expressive façon Googlebook OS / Aluminium OS, adaptatif clair/sombre et teinté selon la couleur d'accentuation GNOME.
  * `'invisible'` : Entièrement transparente.
  * `'tinted-dark'` : Sombre teinté avec couleur d'accentuation.
  * `'tinted-light'` : Clair teinté.

### `invisible-elements-color` (chaîne)
* **Description** : Couleur des textes, icônes et indicateurs lorsque le thème invisible est actif.
* **Valeurs possibles** :
  * `'auto'` *(défaut)* : Adaptation automatique selon la luminosité du fond d'écran.
  * `'white'` : Forcé en blanc.
  * `'black'` : Forcé en noir.

### `hide-top-bar` (booléen)
* **Description** : Masque totalement la barre supérieure (les indicateurs AppIndicator et GPaste étant automatiquement intégrés dans le dock) et permet aux applications de s'étendre en plein écran vertical immersif.
* **Valeurs** : `true`, `false` *(défaut)*.

### `keep-activities-button` (booléen)
* **Description** : Automatiquement synchronisé : affiche le bouton natif Activités de GNOME (indicateur d'espaces de travail virtuels) à droite du logo Arrera dès qu'une application `.desktop` personnalisée est configurée.
* **Valeurs** : `true`, `false` *(défaut)*.

---

## 🚀 3. Dock Arrera

### `position` (chaîne)
* **Description** : Emplacement du dock à l'écran : `'bottom'` *(défaut)*, `'left'`, `'right'`.

### `autohide` (booléen)
* **Description** : Masquage automatique intelligent quand une fenêtre chevauche le dock ou qu'il n'est pas survolé : `true`, `false` *(défaut)*.

### `extend-on-maximize` (booléen)
* **Description** : Transforme automatiquement le dock flottant en barre complète de bord à bord lorsqu'une fenêtre est maximisée sur l'écran : `true` *(défaut)*, `false`.

### `always-bar-mode` (booléen)
* **Description** : Force l'affichage permanent en barre complète de bord à bord : `true`, `false` *(défaut)*.

### `bar-icons-alignment` (chaîne)
* **Description** : Alignement des icônes en mode barre complète : `'center'` *(défaut)*, `'left'`.

### `icon-size` (chaîne)
* **Description** : Taille des icônes d'applications dans le dock :
  * `'small'` : 32px
  * `'medium'` *(défaut)* : 48px
  * `'large'` : 64px

### `island-mode` (booléen)
* **Description** : Active le mode tuiles détachées / fond transparent directement ancré sur le fond d'écran sous les fenêtres (Design 3). Chaque élément du dock (icônes, bouton Arrera, horloge, tuile déployable AppIndicator/GPaste et paramètres rapides) est automatiquement encapsulé dans une tuile squircle permanente à la couleur sombre native GNOME unifiée (`#38383b`), inchangeable pour préserver la lisibilité.
* **Valeurs** : `true`, `false` *(défaut)*.

### `vertical-alignment` (chaîne)
* **Description** : Alignement vertical du dock lorsqu'il est placé sur un bord latéral (gauche ou droite) : `'center'` *(défaut)*, `'top'`, `'bottom'`.

### `show-activities-button` (booléen)
* **Description** : Intègre le bouton Activités avec le logo Arrera dans le dock et masque le bouton de la Top Bar : `true`, `false` *(défaut)*.

### `show-date-menu` (booléen)
* **Description** : Intègre la date, l'horloge et le calendrier directement dans le dock : `true`, `false` *(défaut)*.

### `show-quick-settings` (booléen)
* **Description** : Intègre les paramètres rapides (Wi-Fi, volume, batterie, etc.) et le tiroir de notifications/presse-papiers (AppIndicator & GPaste) dans le dock : `true`, `false` *(défaut)*.

### `clock-position` (chaîne)
* **Description** : Position de l'horloge dans le dock :
  * `'top'` : En haut / début du dock.
  * `'between-logo-and-apps'` : Entre le logo/contrôles et les applications.
  * `'bottom'` *(défaut)* : En bas / fin du dock après les applications.

### `date-format` (chaîne)
* **Description** : Format textuel de la date dans le dock :
  * `'default'` *(défaut)* : Format GNOME standard.
  * `'uppercase-date'` : Date complète textuelle en majuscules (ex: `MERCREDI 7 OCTOBRE`).
  * `'uppercase-date-year'` : Date avec année (ex: `MERCREDI 7 OCTOBRE 2026`).
  * `'uppercase-datetime'` : Date textuelle en majuscules avec heure (ex: `MERCREDI 7 OCTOBRE 10:15`).

### `disable-overview-at-startup` (booléen)
* **Description** : Empêche l'ouverture automatique de la vue Activités (Overview) lors du démarrage ou de la connexion à GNOME Shell : `true`, `false` *(défaut)*.

---

## 📱 4. Lanceur d'Applications (App Menu)

### `super-key-opens-launcher` (booléen)
* **Description** : Ouvre le lanceur d'applications Arrera avec la touche Super : `true` *(défaut)*, `false`.

### `replace-gnome-app-menu` (booléen)
* **Description** : Bascule entre le menu d'applications Arrera et le menu d'applications GNOME par défaut :
  * `true` *(défaut)* : Remplace complètement la vue et grille native GNOME (Super+A, bouton 9-points du dock et gestes) par le menu Arrera.
  * `false` : Rétablit entièrement le menu et la grille d'applications native de GNOME Shell (le bouton d'applications du dock et les raccourcis ouvrent la grille native de GNOME).

### `compact-mode` (booléen)
* **Description** : Affiche le lanceur sous forme de popover vertical compact au-dessus du dock ou au centre : `true`, `false` *(défaut)*.

### `menu-position` (chaîne)
* **Description** : Position du menu à l'écran :
  * `'center'` *(défaut)* : Centré.
  * `'bottom-left'` : En bas à gauche.
  * `'top-left'` : En haut à gauche.
  * `'top-right'` : En haut à droite.

---

## 🔍 5. Arrera Spot (Barre Spotlight macOS)

### `enable-arrera-spot` (booléen)
* **Description** : Active ou désactive totalement la barre de recherche rapide Spotlight Arrera Spot : `true` *(défaut)*, `false`.
* **Comportement** : Lorsqu'Arrera Spot est activé, la barre de recherche du App Menu lui délègue automatiquement les requêtes, et la recherche native de l'Overview GNOME est masquée pour préserver l'espace vertical aux vignettes d'espaces de travail.

### `spotlight-shortcut` (tableau de chaînes `as`)
* **Description** : Combinaisons de touches configurées pour basculer la barre de recherche Arrera Spot.
* **Valeur par défaut** : `['<Super>space', '<Ctrl>space', '<Alt>space']`.

---

## ⚡ 6. Gestes & Utilitaires Rapides

### `enable-shake-to-screenshot` (booléen)
* **Description** : Lancer l'outil interactif de capture d'écran natif de GNOME (`Main.screenshotUI`) en secouant rapidement le curseur de la souris (mouvements vifs de va-et-vient).
* **Valeurs** : `true` *(défaut)*, `false` *(désactivé)*.
* **Fonctionnement** : Détecte automatiquement les inversions rapides de direction du pointeur via `PointerWatcher` de GNOME Shell. Bloqué intelligemment si la session est verrouillée, si une opération de glisser-déposer / redimensionnement est en cours ou si l'outil de capture est déjà ouvert.

---

## 🛠️ 7. Utilisation du Script `config_desktop.sh`

Le script interactif [`bash_file/config_desktop.sh`](bash_file/config_desktop.sh) permet de gérer l'intégralité de ces paramètres sans avoir à saisir manuellement des commandes `gsettings` complexes :

```bash
# Menu interactif complet
./bash_file/config_desktop.sh

# Gestion du menu d'applications (Arrera vs GNOME par défaut)
./bash_file/config_desktop.sh appmenu gnome  # Rétablir le menu d'applications GNOME par défaut
./bash_file/config_desktop.sh appmenu arrera # Activer le menu d'applications Arrera

# Gestion de l'action du bouton Arrera
./bash_file/config_desktop.sh action                          # Consulter l'application configurée
./bash_file/config_desktop.sh action overview                 # Rétablir la vue Activités GNOME
./bash_file/config_desktop.sh action org.gnome.Nautilus.desktop # Lancer Fichiers au clic
./bash_file/config_desktop.sh action list                     # Lister toutes les apps installées

# Presets officiels
./bash_file/config_desktop.sh preset 1   # Design 1 : Bureau Moderne
./bash_file/config_desktop.sh preset 2   # Design 2 : Barre Unique
./bash_file/config_desktop.sh preset 3   # Design 3 : Island Mode

# Import / Export de saveurs (.txt)
./bash_file/config_desktop.sh export ma_saveur.txt
./bash_file/config_desktop.sh import ./saveur/default_saveur.txt

# Liste et consultation directe
./bash_file/config_desktop.sh list
./bash_file/config_desktop.sh get theme-mode
./bash_file/config_desktop.sh set theme-mode material-expressive
./bash_file/config_desktop.sh reset
```

---

## 🌟 8. Saveurs Officielles Préconfigurées (`saveur/`)

Les fichiers `.txt` de saveurs situés dans le dossier [`saveur/`](saveur/) peuvent être appliqués directement avec la commande `./bash_file/config_desktop.sh import <chemin>` :

* **`default_saveur.txt`** : Bureau Moderne standard (Top Bar + Dock flottant en bas + Arrera Spot activé).
* **`default_no_spotlight.txt`** : Bureau Moderne avec Arrera Spot et le menu d'applications GNOME par défaut (au lieu du menu Arrera).
* **`nextstep_spotlight_saveur.txt`** : Style NeXTSTEP (Thème Vanilla GNOME pour l'App Menu, Island mode vertical à droite, Top Bar masquée, AppIndicator et GPaste dans la tuile déployable du dock + Arrera Spot).
* **`nextstep_saveur.txt`** : Style NeXTSTEP sans Arrera Spot (Thème Vanilla GNOME pour l'App Menu).
* **`windows_saveur.txt`** : Barre unique inférieure de bord à bord (Top Bar masquée, horloge et contrôles dans le dock).
* **`windows_activity.txt`** : Barre unique inférieure avec bouton Activités GNOME actif.

