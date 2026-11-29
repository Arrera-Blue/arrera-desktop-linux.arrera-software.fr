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

## 🛠️ Développement et Tests

### Compilation des schémas GSettings
```bash
./bash_file/compile_schemas.sh
```

### Lancement d'une session de test imbriquée (nested session)
```bash
./launch_dev.sh
```

### Construction du paquet RPM
```bash
./build.sh
```
