# Configuration GSettings - Arrera Desktop

* **Schéma** : `org.gnome.shell.extensions.arrera-desktop`
* **Chemin** : `/org/gnome/shell/extensions/arrera-desktop/`

---

## 🎨 1. Général & Thème Visuel

### `theme-mode` (chaîne)
* **Description** : Style d'application du thème de couleur pour le dock et le lanceur d'applications.
* **Valeurs possibles** :
  * `'expressive'` *(défaut)* : Surfaces acryliques teintées avec la couleur d'accentuation native GNOME (Material 3 Expressive).
  * `'black-outline'` : Noir profond avec bordure nette de la couleur d'accentuation.
  * `'vanilla-gnome'` : Gris sombre GNOME standard (`#38383b`).

### `logo-color` (chaîne)
* **Description** : Style de couleur du logo officiel Arrera Blue (dans la Top Bar et le Dock).
* **Valeurs possibles** :
  * `'colored'` *(défaut)* : Suit dynamiquement la couleur d'accentuation de GNOME (`accent-color`).
  * `'white'` : Blanc monochrome.
  * `'black'` : Noir monochrome.

### `launch-custom-app` (booléen)
* **Description** : Lance une application au clic sur le logo Arrera au lieu d'ouvrir l'Overview.
* **Valeurs** : `true`, `false` *(défaut)*.

### `custom-app-id` (chaîne)
* **Description** : Identifiant desktop (`.desktop`) ou commande à lancer au clic sur le logo.

---

## 🖥️ 2. Barre Supérieure (Top Bar)

### `topbar-theme` (chaîne)
* **Description** : Apparence visuelle de la barre supérieure.
* **Valeurs possibles** :
  * `'vanilla'` *(défaut)* : Style GNOME d'origine.
  * `'invisible'` : Entièrement transparente.
  * `'tinted-dark'` : Sombre teinté.
  * `'tinted-light'` : Clair teinté.

### `invisible-elements-color` (chaîne)
* **Description** : Couleur des textes/icônes en mode invisible : `'auto'` *(défaut)*, `'white'`, `'black'`.

### `hide-top-bar` (booléen)
* **Description** : Masque totalement la barre supérieure (en transférant les indicateurs et notifications vers le Control Center) et permet aux applications de s'étendre en plein écran vertical.
* **Valeurs** : `true`, `false` *(défaut)*.

### `keep-activities-button` (booléen)
* **Description** : Conserve le bouton Activités natif de GNOME à droite du logo Arrera si `launch-custom-app` est activé.
* **Valeurs** : `true`, `false` *(défaut)*.

### `appindicator-position` (chaîne)
* **Description** : Emplacement des icônes de la zone de notification : `'right'` *(défaut)* ou `'left'`.

---

## 🚀 3. Dock Arrera

### `position` (chaîne)
* **Description** : Emplacement du dock à l'écran : `'bottom'` *(défaut)*, `'left'`, `'right'`.

### `autohide` (booléen)
* **Description** : Masquage automatique intelligent quand une fenêtre chevauche le dock : `true`, `false` *(défaut)*.

### `extend-on-maximize` (booléen)
* **Description** : S'étend en barre pleine largeur/hauteur si une fenêtre est maximisée : `true` *(défaut)*, `false`.

### `always-bar-mode` (booléen)
* **Description** : Force le mode barre permanente : `true`, `false` *(défaut)*.

### `bar-icons-alignment` (chaîne)
* **Description** : Alignement des icônes en mode barre : `'center'` *(défaut)*, `'left'`.

### `icon-size` (chaîne)
* **Description** : Taille des icônes d'apps : `'small'` (28px), `'medium'` *(défaut, 36px)*, `'large'` (48px).

### `dark-tiles` (booléen)
* **Description** : Affiche chaque icône dans une tuile sombre arrondie permanente (squircle) : `true`, `false` *(défaut)*.

### `island-mode` (booléen)
* **Description** : Active le mode tuiles détachées / fond transparent directement ancré sur le fond d'écran sous les fenêtres (Design 3) : `true`, `false` *(défaut)*.

### `vertical-alignment` (chaîne)
* **Description** : Alignement vertical sur bord latéral : `'center'` *(défaut)*, `'top'`, `'bottom'`.

### `show-activities-button` (booléen)
* **Description** : Intègre le bouton Activités avec logo Arrera dans le dock et masque le bouton de la Top Bar : `true`, `false` *(défaut)*.

### `show-date-menu` (booléen)
* **Description** : Intègre la date, l'horloge et le calendrier dans le dock : `true`, `false` *(défaut)*.

### `show-quick-settings` (booléen)
* **Description** : Intègre les paramètres rapides (Wi-Fi, son, etc.) et le tiroir AppIndicator dans le dock : `true`, `false` *(défaut)*.

### `clock-position` (chaîne)
* **Description** : Position de l'horloge dans le dock : `'top'`, `'between-logo-and-apps'`, `'bottom'` *(défaut)*.

### `date-format` (chaîne)
* **Description** : Format textuel de la date : `'default'`, `'uppercase-date'`, `'uppercase-date-year'`, `'uppercase-datetime'`.

---

## 📱 4. Lanceur d'Applications (App Menu)

### `super-key-opens-launcher` (booléen)
* **Description** : Ouvre le lanceur d'applications Arrera avec la touche Super : `true` *(défaut)*, `false`.

### `replace-gnome-app-menu` (booléen)
* **Description** : Remplace la grille native GNOME (Super+A, bouton 9-points, gestes) par Arrera App Menu : `true` *(défaut)*, `false`.

### `compact-mode` (booléen)
* **Description** : Affiche le lanceur sous forme de popover vertical compact au-dessus du dock ou au centre : `true`, `false` *(défaut)*.
