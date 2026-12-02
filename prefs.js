/* prefs.js
 *
 * Arrera Desktop - Page de préférences native Adwaita / GTK4 (GNOME 50+)
 * Distribution Arrera Blue
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function addSwitchRow(group, settings, key, title, subtitle = '') {
    const row = new Adw.SwitchRow({
        title,
        subtitle,
    });
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

function addComboRow(group, settings, key, title, subtitle, options) {
    const labels = options.map(([, label]) => label);
    const values = options.map(([value]) => value);

    const row = new Adw.ComboRow({
        title,
        subtitle,
        model: Gtk.StringList.new(labels),
    });

    const syncFromSettings = () => {
        const current = settings.get_string(key);
        const idx = values.indexOf(current);
        if (idx >= 0 && row.selected !== idx)
            row.selected = idx;
    };

    syncFromSettings();

    row.connect('notify::selected', () => {
        const value = values[row.selected];
        if (value && settings.get_string(key) !== value)
            settings.set_string(key, value);
    });

    settings.connect(`changed::${key}`, syncFromSettings);
    group.add(row);
    return row;
}

function addEntryRow(group, settings, key, title) {
    const row = new Adw.EntryRow({
        title,
        text: settings.get_string(key),
    });

    row.connect('notify::text', () => {
        if (settings.get_string(key) !== row.text)
            settings.set_string(key, row.text);
    });

    settings.connect(`changed::${key}`, () => {
        const val = settings.get_string(key);
        if (row.text !== val)
            row.text = val;
    });

    group.add(row);
    return row;
}

export default class ArreraDesktopPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(680, 760);

        // ==========================================
        // Page 1 : Général & Barre supérieure
        // ==========================================
        const generalPage = new Adw.PreferencesPage({
            title: 'Général & Barre',
            icon_name: 'preferences-desktop-appearance-symbolic',
        });
        window.add(generalPage);

        const themeGroup = new Adw.PreferencesGroup({
            title: 'Apparence unifiée',
            description: 'Style visuel partagé entre le Dock, le Lanceur et Arrera Spot.',
        });
        generalPage.add(themeGroup);

        addComboRow(themeGroup, settings, 'theme-mode', 'Thème unifié', 'Style de surface et couleurs adaptatives', [
            ['material-expressive', 'Material 3 Expressive (Adaptatif)'],
            ['vanilla-gnome', 'Vanilla GNOME'],
            ['black', 'Noir pur'],
            ['white', 'Blanc lumineux'],
        ]);

        addComboRow(themeGroup, settings, 'logo-color', 'Couleur du logo Arrera', 'Style de couleur dans la barre supérieure et le dock', [
            ['colored', 'Accentuation GNOME'],
            ['white', 'Blanc'],
            ['black', 'Noir'],
        ]);

        addSwitchRow(themeGroup, settings, 'launch-custom-app', 'Lancer une application au clic sur le logo', 'Remplace l\'ouverture des Activités par un fichier .desktop');
        addEntryRow(themeGroup, settings, 'custom-app-id', 'Identifiant .desktop (ex: org.gnome.Nautilus.desktop)');

        const topBarGroup = new Adw.PreferencesGroup({
            title: 'Barre supérieure (Top Bar)',
            description: 'Apparence et visibilité du panneau supérieur GNOME.',
        });
        generalPage.add(topBarGroup);

        addSwitchRow(topBarGroup, settings, 'hide-top-bar', 'Masquer totalement la barre supérieure', 'Bascule automatiquement les indicateurs dans le dock');

        addComboRow(topBarGroup, settings, 'topbar-theme', 'Thème de la barre supérieure', 'Indépendant du thème du dock', [
            ['vanilla', 'Vanilla GNOME'],
            ['material-expressive', 'Material 3 Expressive'],
            ['invisible', 'Invisible (Transparent)'],
            ['tinted-dark', 'Sombre teinté'],
            ['tinted-light', 'Clair teinté'],
        ]);

        addComboRow(topBarGroup, settings, 'invisible-elements-color', 'Couleur des éléments (mode invisible)', 'Adaptation selon la luminosité du fond d\'écran', [
            ['auto', 'Automatique'],
            ['white', 'Blanc forcé'],
            ['black', 'Noir forcé'],
        ]);

        // ==========================================
        // Page 2 : Dock Arrera
        // ==========================================
        const dockPage = new Adw.PreferencesPage({
            title: 'Dock',
            icon_name: 'view-app-grid-symbolic',
        });
        window.add(dockPage);

        const dockLayoutGroup = new Adw.PreferencesGroup({
            title: 'Position & Comportement',
        });
        dockPage.add(dockLayoutGroup);

        addComboRow(dockLayoutGroup, settings, 'position', 'Position du dock', 'Bord de l\'écran sur lequel ancrer le dock', [
            ['top', 'Haut'],
            ['bottom', 'Bas'],
            ['left', 'Gauche'],
            ['right', 'Droite'],
        ]);

        addComboRow(dockLayoutGroup, settings, 'icon-size', 'Taille des icônes', '', [
            ['small', 'Petite (32 px)'],
            ['medium', 'Moyenne (48 px)'],
            ['large', 'Grande (64 px)'],
        ]);

        addSwitchRow(dockLayoutGroup, settings, 'autohide', 'Masquage automatique (Autohide)', 'Masque le dock lorsqu\'il n\'est pas survolé');
        addSwitchRow(dockLayoutGroup, settings, 'extend-on-maximize', 'Étendre en barre lors de la maximisation', 'Passe en barre bord à bord quand une fenêtre est maximisée');
        addSwitchRow(dockLayoutGroup, settings, 'always-bar-mode', 'Mode barre permanent', 'Affiche toujours le dock de bord à bord');

        addComboRow(dockLayoutGroup, settings, 'bar-icons-alignment', 'Alignement des icônes (mode barre)', '', [
            ['center', 'Centré'],
            ['left', 'Aligné à gauche / en haut'],
        ]);

        addSwitchRow(dockLayoutGroup, settings, 'island-mode', 'Mode Island (Tuiles détachées)', 'Conteneur transparent ancré au fond d\'écran');

        addComboRow(dockLayoutGroup, settings, 'vertical-alignment', 'Alignement vertical (dock latéral)', 'Actif lorsque le dock est à gauche ou à droite', [
            ['top', 'Haut'],
            ['center', 'Centré'],
            ['bottom', 'Bas'],
        ]);

        addSwitchRow(dockLayoutGroup, settings, 'disable-overview-at-startup', 'Désactiver la vue Activités au démarrage', 'Arrive directement sur le bureau à la connexion');

        const dockWidgetsGroup = new Adw.PreferencesGroup({
            title: 'Modules intégrés au dock',
        });
        dockPage.add(dockWidgetsGroup);

        addSwitchRow(dockWidgetsGroup, settings, 'show-activities-button', 'Bouton Activités (Logo Arrera)', 'Intègre le logo Arrera directement dans le dock');
        addSwitchRow(dockWidgetsGroup, settings, 'show-date-menu', 'Horloge et Calendrier', 'Intègre la date et l\'horloge dans le dock');
        addSwitchRow(dockWidgetsGroup, settings, 'show-quick-settings', 'Paramètres rapides & Tiroir système', 'Intègre Wi-Fi, son, batterie, AppIndicator et GPaste');

        addComboRow(dockWidgetsGroup, settings, 'clock-position', 'Position de l\'horloge', '', [
            ['top', 'Début / Haut'],
            ['between-logo-and-apps', 'Entre le logo et les applications'],
            ['bottom', 'Fin / Bas'],
        ]);

        addComboRow(dockWidgetsGroup, settings, 'date-format', 'Format de la date', '', [
            ['default', 'Standard GNOME'],
            ['uppercase-date', 'Date textuelle en majuscules'],
            ['uppercase-date-year', 'Date complète avec année'],
            ['uppercase-datetime', 'Date en majuscules + heure'],
        ]);

        // ==========================================
        // Page 3 : Lanceur, Arrera Spot & Extensions
        // ==========================================
        const featuresPage = new Adw.PreferencesPage({
            title: 'Lanceur & Outils',
            icon_name: 'system-search-symbolic',
        });
        window.add(featuresPage);

        const launcherGroup = new Adw.PreferencesGroup({
            title: 'Lanceur d\'applications',
        });
        featuresPage.add(launcherGroup);

        addComboRow(launcherGroup, settings, 'app-menu-mode', 'Style du menu d\'applications', '', [
            ['normal', 'Normal (Large centré)'],
            ['windows', 'Compact (Ancré au bouton Applications)'],
            ['gnome', 'Grille native GNOME Shell'],
        ]);

        addSwitchRow(launcherGroup, settings, 'super-key-opens-launcher', 'Ouvrir le lanceur avec la touche Super', 'Sinon ouvre la vue Activités GNOME');

        const spotGroup = new Adw.PreferencesGroup({
            title: 'Arrera Spot & Gestes',
        });
        featuresPage.add(spotGroup);

        addSwitchRow(spotGroup, settings, 'enable-arrera-spot', 'Activer Arrera Spot (Spotlight)', 'Recherche rapide d\'applications, fichiers et calculatrice');
        addSwitchRow(spotGroup, settings, 'enable-shake-to-screenshot', 'Secouer la souris pour capturer l\'écran', 'Déclenche l\'outil interactif de capture GNOME');

        const companionGroup = new Adw.PreferencesGroup({
            title: 'Extensions compagnon',
        });
        featuresPage.add(companionGroup);

        addSwitchRow(companionGroup, settings, 'enable-forge', 'Activer Forge (Tiling de fenêtres)', 'Synchronise l\'état de forge@jmmaranan.com si installée');
        addSwitchRow(companionGroup, settings, 'enable-desktop-icons', 'Activer Desktop Icone (Icônes bureau)', 'Synchronise l\'état de desktop-icone@linux.arrera-software.fr si installée');
    }
}
