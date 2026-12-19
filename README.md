# Arrera Desktop (`arrera-desktop@linux.arrera-software.fr`)

Extension GNOME Shell unifiée pour la distribution Linux **Arrera Blue**.
Elle regroupe et harmonise les 3 composants clés du bureau :
1. **Arrera Dock** : Dock moderne, réactif et flottant avec mode barre, autohide, tuiles sombres et island mode.
2. **Arrera Top Bar** : Barre supérieure personnalisée avec thèmes (invisible, teinté), masquage total et indicateurs.
3. **Arrera App Menu** : Lanceur d'applications flottant avec recherche instantanée et mode compact vertical.

---

## 🎯 3 Presets de bureau intégrés (Designs 1, 2 et 3)

Arrera Desktop permet de configurer le bureau selon 3 philosophies de design d'Arrera Blue :

- **Design 1 - Bureau Moderne** : Top Bar active en haut avec logo Arrera + Dock flottant bleu au centre en bas + Lanceur large centré.
- **Design 2 - Barre Unique Inférieure** : Top Bar masquée + Dock étendu en barre pleine largeur en bas (icônes à gauche, date textuelle et paramètres rapides à droite) + Lanceur compact en coin bas-gauche.
- **Design 3 - Barre Latérale Droite en Tuiles (Island Mode)** : Top Bar masquée + Dock vertical en tuiles détachées flottant sur le fond d'écran à droite sous les fenêtres (logo en haut, horloge verticale compacte, show apps, tuile paramètres rapides).

Bascule rapide via le script interactif :
```bash
./bash_file/config_desktop.sh
```

---

## ⚠️ Extensions incompatibles

**Dash to Dock** et **Dash to Panel** gèrent aussi le dock ou la barre. Le paquet RPM ne peut pas être installé en même temps qu'elles, et Arrera Desktop les désactive si elles ont été installées autrement.

---

## 🛠️ Développement et Tests

### Compilation des schémas GSettings
```bash
./bash_file/compile_schemas.sh
```

### Lancement d'une session de test imbriquée (nested session)
```bash
./launch_dev.sh
```

La session de test a ses propres réglages : ceux de votre vraie session ne sont pas modifiés.

### Modifier le style
`stylesheet.css` est généré : modifiez les fichiers de `styles/` (les couleurs sont dans `styles/_palette.scss`), puis lancez :
```bash
./build_css.sh
```

### Traductions
Les textes du code sont en anglais et traduits dans `po/`. Après avoir ajouté ou modifié un texte :
```bash
./build_locale.sh --update   # met à jour po/*.po, à compléter ensuite
./build_locale.sh            # compile dans locale/
```

### Vérification du code
```bash
npm install
npm run lint
```

### Construction du paquet RPM
```bash
./build.sh
```

---

## 📄 Licence

GPL-2.0-or-later, voir [LICENSE](LICENSE).
