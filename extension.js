/* extension.js
 *
 * Arrera Desktop - Extension GNOME Shell Unifiée
 * Distribution Arrera Blue
 * Regroupe Dock, Top Bar et App Menu au sein d'un environnement unifié.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import { Extension, gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as OverviewControls from 'resource:///org/gnome/shell/ui/overviewControls.js';

import { ArreraTopBar } from './topBar.js';
import { ArreraDock } from './dock.js';
import { AppLauncher } from './appLauncher.js';
import { ArreraSpot } from './arreraSpot.js';
import { MouseShakeDetector } from './mouseShake.js';

const APPINDICATOR_UUID = 'appindicatorsupport@rgcjonas.gmail.com';

// Ces extensions gèrent aussi le dock ou la barre : elles ne peuvent pas cohabiter avec Arrera Desktop
const INCOMPATIBLE_EXTENSIONS = [
    { name: 'Dash to Dock', uuid: 'dash-to-dock@micxgx.gmail.com' },
    { name: 'Dash to Panel', uuid: 'dash-to-panel@jderose9.github.com' },
];

// Extensions compagnon pilotées par un réglage Arrera (interrupteurs du Centre de contrôle)
const COMPANION_EXTENSIONS = [
    { name: 'forge', uuid: 'forge@jmmaranan.com', key: 'enable-forge' },
    { name: 'desktop-icons', uuid: 'desktop-icone@linux.arrera-software.fr', key: 'enable-desktop-icons' },
];

// Délai avant de réagir à un changement d'extensions. Plus long que le rechargement fait par
// le Centre de contrôle (250 ms) quand une saveur est appliquée, pour ne pas l'interrompre.
const COMPANION_SYNC_DELAY_MS = 500;

// Raccourcis de changement de clavier pouvant entrer en conflit avec Arrera Spot.
// 'fallback' remplace le raccourci retiré, pour toujours pouvoir changer de clavier.
const INPUT_SOURCE_SHORTCUTS = [
    {
        schema: 'org.gnome.desktop.wm.keybindings',
        key: 'switch-input-source',
        backupKey: 'saved-switch-input-source',
        fallback: '<Super><Alt>space',
    },
    {
        schema: 'org.freedesktop.ibus.general.hotkey',
        key: 'triggers',
        backupKey: 'saved-ibus-triggers',
        fallback: null,
    },
];

export default class ArreraDesktopExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        // À faire en premier : elles doivent rendre le dash natif avant qu'Arrera le remplace
        this._disableIncompatibleExtensions();

        // 1. Initialiser le contrôleur de la Top Bar
        this._topBar = new ArreraTopBar(this, this._settings);

        // 2. Initialiser le Dock
        this._dock = new ArreraDock(this);

        // Désactiver l'overview au démarrage si demandé
        this._setupStartupOverview();

        // 3. Initialiser le Lanceur d'applications (normal, windows, gnome)
        this._superKeyOpensLauncher = this._settings?.get_boolean('super-key-opens-launcher') ?? true;
        this._appMenuMode = this._settings?.get_string('app-menu-mode') || 'normal';

        this._appLauncher = new AppLauncher(this);

        // 4. Initialiser Arrera Spot (barre de recherche rapide Spotlight)
        this._enableArreraSpot = this._settings?.get_boolean('enable-arrera-spot') ?? true;
        if (this._enableArreraSpot)
            this._setupArreraSpot();
        else
            this._restoreInputSourceShortcuts(); // restes éventuels d'un plantage

        // 5. Initialiser le détecteur de secouement de souris (capture d'écran)
        this._mouseShakeDetector = new MouseShakeDetector(this);

        // 6. Synchroniser les extensions compagnon (GPaste, Forge, Desktop Icone, AppIndicator)
        this._syncExternalExtensions();
        this._watchExternalExtensions();

        // Synchroniser l'état du lanceur avec les boutons d'applications
        this._appLauncher.connectObject(
            'opened', () => {
                if (this._dock?._showAppsButton)
                    this._dock._showAppsButton.add_style_pseudo_class('checked');
                if (this._dock?._autohide)
                    this._dock._showDock?.();
                if (this._dock?._islandMode)
                    this._dock._revealIslandDock?.();

                const dash = Main.overview?.dash;
                if (dash?.showAppsButton)
                    dash.showAppsButton.add_style_pseudo_class('checked');
            },
            'closed', () => {
                if (this._dock?._showAppsButton)
                    this._dock._showAppsButton.remove_style_pseudo_class('checked');
                if (this._dock?._autohide && !this._dock.hover && !this._dock._dockPill?.hover)
                    this._dock._onLeave?.();
                if (this._dock?._islandMode && !this._dock.hover && !this._dock._dockPill?.hover)
                    this._dock._onIslandLeave?.();

                const dash = Main.overview?.dash;
                if (dash?.showAppsButton)
                    dash.showAppsButton.remove_style_pseudo_class('checked');
            },
            this
        );

        // Position et couche du dock (chrome supérieur vs fond d'écran en island mode)
        this.updateDockLayer();

        // Réaction aux changements de résolution et moniteurs
        Main.layoutManager.connectObject(
            'monitors-changed', () => {
                this._updateDockPosition();
                this._arreraSpot?._updateGeometry?.();
            },
            this
        );

        // Maintien du Z-Order (dock en island mode, top bar masquée) et mise à jour du mode barre
        global.display.connectObject(
            'restacked', () => {
                this.ensureDockZOrder();
                this._topBar?.ensurePanelZOrder?.();
                this._dock?._scheduleBarModeUpdate?.();
            },
            this
        );

        // Bascule de la couche du dock entre bureau et aperçu en island mode
        Main.overview.connectObject(
            'showing', () => {
                if (this._settings?.get_boolean('island-mode'))
                    this.updateDockLayer(true, true);
            },
            'hidden', () => {
                if (this._settings?.get_boolean('island-mode'))
                    this.updateDockLayer(true, false);
                this._topBar?.ensurePanelZOrder?.();
            },
            this
        );

        this._updateDockPosition();

        // Remplacement total du dash natif GNOME dans l'overview
        this._replaceNativeDash();

        // Masquage permanent de la barre de recherche native GNOME de l'overview
        this._hideNativeSearchEntry();

        // Affichage permanent des vignettes d'espaces de travail en haut de l'overview
        this._forceAlwaysShowWorkspacesThumbnails();

        // Remplacement de la touche Super / Aperçu
        this._patchOverviewToggle();

        // Remplacement complet du menu / grille d'applications native de GNOME
        if (this._replaceGnomeAppMenu)
            this._enableGnomeAppMenuReplacement();

        // Écoute des changements de paramètres
        if (this._settings) {
            this._settings.connectObject(
                'changed::super-key-opens-launcher', () => {
                    this._superKeyOpensLauncher = this._settings.get_boolean('super-key-opens-launcher');
                },
                'changed::app-menu-mode', () => {
                    const newMode = this._settings.get_string('app-menu-mode') || 'normal';
                    if (newMode === this._appMenuMode)
                        return;

                    const wasReplaced = this._replaceGnomeAppMenu;
                    this._appMenuMode = newMode;
                    const isReplaced = this._replaceGnomeAppMenu;

                    if (isReplaced !== wasReplaced) {
                        if (isReplaced) {
                            this._enableGnomeAppMenuReplacement();
                        } else {
                            this._disableGnomeAppMenuReplacement();
                            if (this.isAppLauncherOpen)
                                this.closeAppLauncher();
                        }
                    }

                    this._appLauncher?.setAppMenuMode?.(this._appMenuMode);
                    this._dock?._showAppsButton?._updateState?.();
                },
                'changed::theme-mode', () => {
                    this._appLauncher?.syncThemeMode?.();
                    this._dock?._syncThemeMode?.();
                    this._arreraSpot?.syncThemeMode?.();
                },
                'changed::enable-arrera-spot', () => {
                    const enabled = this._settings.get_boolean('enable-arrera-spot');
                    if (enabled !== this._enableArreraSpot) {
                        this._enableArreraSpot = enabled;
                        if (this._enableArreraSpot)
                            this._setupArreraSpot();
                        else
                            this._cleanupArreraSpot();
                        this._appLauncher?.syncArreraSpotMode?.();
                    }
                },
                'changed::spotlight-shortcut', () => {
                    if (this._enableArreraSpot)
                        this._rebindSpotlightShortcut();
                },
                'changed::enable-forge', () => {
                    this._syncForgeExtension();
                },
                'changed::enable-desktop-icons', () => {
                    this._syncDesktopIconsExtension();
                },
                this
            );
        }
    }

    _isExternalExtensionInstalled(uuid) {
        const paths = [
            `${GLib.get_user_data_dir()}/gnome-shell/extensions/${uuid}`,
            `/usr/share/gnome-shell/extensions/${uuid}`,
            `/usr/local/share/gnome-shell/extensions/${uuid}`,
        ];
        return paths.some(p => Gio.File.new_for_path(p).query_exists(null));
    }

    _isExternalExtensionEnabled(uuid) {
        // 'disabled-extensions' est prioritaire sur 'enabled-extensions' dans GNOME Shell
        return global.settings.get_strv('enabled-extensions').includes(uuid) &&
            !global.settings.get_strv('disabled-extensions').includes(uuid);
    }

    _setExternalExtensionEnabled(uuid, enabled) {
        const update = (key, present) => {
            const current = global.settings.get_strv(key);
            if (current.includes(uuid) === present)
                return;
            global.settings.set_strv(key, present
                ? [...current, uuid]
                : current.filter(id => id !== uuid));
        };

        // Même comportement que l'application Extensions de GNOME
        update('disabled-extensions', !enabled);
        update('enabled-extensions', enabled);
    }

    /**
     * Applique le réglage d'une extension compagnon, une seule fois par valeur.
     *
     * La dernière valeur appliquée est mémorisée : si l'utilisateur change ensuite
     * l'état de l'extension dans l'application Extensions, son choix est respecté
     * et le réglage Arrera s'y adapte (voir _adoptCompanionStates).
     *
     * @param {string} name - nom court servant à mémoriser la valeur appliquée
     * @param {string} uuid - UUID de l'extension compagnon
     * @param {string|null} key - clé GSettings associée, ou null si toujours active
     * @param {boolean} starting - vrai à l'activation, faux si le réglage vient de changer
     */
    _syncCompanionExtension(name, uuid, key, starting = false) {
        try {
            if (!this._isExternalExtensionInstalled(uuid))
                return;

            const applied = this._settings.get_value('companion-extensions-applied').deepUnpack();
            let wanted = key ? this._settings.get_boolean(key) : true;
            if (applied[name] === wanted)
                return;

            // Première synchronisation sans choix explicite : ne pas couper une extension
            // déjà utilisée, mais aligner le réglage sur son état réel.
            if (starting && key && !(name in applied) && !wanted &&
                this._settings.get_user_value(key) === null &&
                this._isExternalExtensionEnabled(uuid)) {
                wanted = true;
                this._settings.set_boolean(key, true);
            }

            this._setExternalExtensionEnabled(uuid, wanted);
            applied[name] = wanted;
            this._settings.set_value('companion-extensions-applied', new GLib.Variant('a{sb}', applied));
        } catch (e) {
            console.warn(`[ArreraDesktop] Impossible de synchroniser l'extension ${uuid}: ${e}`);
        }
    }

    _disableIncompatibleExtensions() {
        for (const { name, uuid } of INCOMPATIBLE_EXTENSIONS) {
            if (!this._isExternalExtensionEnabled(uuid))
                continue;

            this._setExternalExtensionEnabled(uuid, false);
            Main.notify('Arrera Desktop',
                _('%s was turned off because it is not compatible with Arrera Desktop.').replace('%s', name));
        }
    }

    _ensureAppIndicatorEnabled() {
        // AppIndicator fait partie du bureau Arrera : il ne peut pas être désactivé
        if (this._isExternalExtensionInstalled(APPINDICATOR_UUID))
            this._setExternalExtensionEnabled(APPINDICATOR_UUID, true);
    }

    /**
     * Aligne les réglages Arrera sur l'état réel des extensions compagnon, pour que
     * les interrupteurs du Centre de contrôle restent justes quand l'utilisateur
     * passe par l'application Extensions.
     */
    _adoptCompanionStates() {
        const applied = this._settings.get_value('companion-extensions-applied').deepUnpack();

        for (const { name, uuid, key } of COMPANION_EXTENSIONS) {
            if (!(name in applied) || !this._isExternalExtensionInstalled(uuid))
                continue;

            const actual = this._isExternalExtensionEnabled(uuid);
            if (actual === this._settings.get_boolean(key))
                continue;

            // Mémoriser d'abord, pour que le changement du réglage ne soit pas réappliqué
            applied[name] = actual;
            this._settings.set_value('companion-extensions-applied', new GLib.Variant('a{sb}', applied));
            this._settings.set_boolean(key, actual);
        }
    }

    _watchExternalExtensions() {
        const queueSync = () => {
            if (this._companionSyncId)
                GLib.source_remove(this._companionSyncId);

            this._companionSyncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, COMPANION_SYNC_DELAY_MS, () => {
                this._companionSyncId = 0;
                this._disableIncompatibleExtensions();
                this._ensureAppIndicatorEnabled();
                this._adoptCompanionStates();
                return GLib.SOURCE_REMOVE;
            });
        };

        global.settings.connectObject(
            'changed::enabled-extensions', queueSync,
            'changed::disabled-extensions', queueSync,
            this
        );
    }

    _unwatchExternalExtensions() {
        global.settings.disconnectObject(this);
        if (this._companionSyncId) {
            GLib.source_remove(this._companionSyncId);
            this._companionSyncId = 0;
        }
    }

    _syncForgeExtension(starting = false) {
        this._syncCompanionExtension('forge', 'forge@jmmaranan.com', 'enable-forge', starting);
    }

    _syncDesktopIconsExtension(starting = false) {
        this._syncCompanionExtension('desktop-icons',
            'desktop-icone@linux.arrera-software.fr', 'enable-desktop-icons', starting);
    }

    _syncExternalExtensions() {
        // GPaste : activé une seule fois, l'utilisateur peut ensuite le désactiver
        this._syncCompanionExtension('gpaste', 'GPaste@gnome-shell-extensions.gnome.org', null, true);
        // Forge et Desktop Icone contrôlés par GSettings
        this._syncForgeExtension(true);
        this._syncDesktopIconsExtension(true);
        this._adoptCompanionStates();

        this._ensureAppIndicatorEnabled();
    }

    _setupStartupOverview() {
        if (!Main.layoutManager._startingUp)
            return;

        Main.layoutManager.connectObject(
            'startup-complete', () => {
                if (this._settings?.get_boolean('disable-overview-at-startup')) {
                    Main.overview.hide();
                    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                        if (Main.overview.visible)
                            Main.overview.hide();
                        return GLib.SOURCE_REMOVE;
                    });
                }
            },
            this
        );
    }

    get appMenuMode() {
        return this._appMenuMode || 'normal';
    }

    get _replaceGnomeAppMenu() {
        return this.appMenuMode !== 'gnome';
    }

    get settings() {
        return this._settings;
    }

    get topBar() {
        return this._topBar;
    }

    get dock() {
        return this._dock;
    }

    get appLauncher() {
        return this._appLauncher;
    }

    get compactMode() {
        return this.appMenuMode === 'windows';
    }

    get isAppLauncherOpen() {
        return this._appLauncher ? this._appLauncher.isOpen : false;
    }

    openAppLauncher(appId = null) {
        if (!this._replaceGnomeAppMenu) {
            Main.overview.show(OverviewControls.ControlsState.APP_GRID);
            return;
        }
        if (Main.overview.visible)
            Main.overview.hide();
        if (this._arreraSpot?.isOpen)
            this._arreraSpot.close();
        this._appLauncher?.open(appId);
    }

    closeAppLauncher() {
        if (!this._replaceGnomeAppMenu) {
            if (Main.overview.visible)
                Main.overview.hide();
            return;
        }
        this._appLauncher?.close();
    }

    toggleAppLauncher() {
        if (!this._replaceGnomeAppMenu) {
            const controls = Main.overview._overview?._controls;
            if (Main.overview.visible) {
                if (controls && Math.round(controls._stateAdjustment.value) === OverviewControls.ControlsState.APP_GRID)
                    Main.overview.hide();
                else if (controls)
                    controls._stateAdjustment.ease(OverviewControls.ControlsState.APP_GRID);
                else
                    Main.overview.hide();
            } else {
                Main.overview.show(OverviewControls.ControlsState.APP_GRID);
            }
            return;
        }
        if (this.isAppLauncherOpen)
            this.closeAppLauncher();
        else
            this.openAppLauncher();
    }

    get arreraSpot() {
        return this._arreraSpot;
    }

    get isArreraSpotEnabled() {
        return (this._settings?.get_boolean('enable-arrera-spot') ?? true) && !!this._arreraSpot;
    }

    openArreraSpot(initialQuery = '') {
        if (!this.isArreraSpotEnabled)
            return;
        if (this._appLauncher?.isOpen)
            this._appLauncher.close(true);
        this._arreraSpot?.open(initialQuery);
    }

    toggleArreraSpot() {
        this._arreraSpot?.toggle();
    }

    /**
     * Retire des raccourcis de changement de clavier ceux pris par Arrera Spot.
     *
     * Les valeurs d'origine sont gardées dans GSettings, et non en mémoire, pour
     * pouvoir les rétablir même si GNOME Shell a planté entre-temps.
     */
    _releaseInputSourceShortcuts() {
        const taken = this._settings.get_strv('spotlight-shortcut');

        for (const { schema, key, backupKey, fallback } of INPUT_SOURCE_SHORTCUTS) {
            try {
                const settings = new Gio.Settings({ schema_id: schema });
                const current = settings.get_strv(key);
                if (!current.some(accel => taken.includes(accel)))
                    continue;

                const remaining = current.filter(accel => !taken.includes(accel));
                if (fallback && !remaining.includes(fallback) && !taken.includes(fallback))
                    remaining.unshift(fallback);

                this._settings.set_strv(backupKey, current);
                settings.set_strv(key, remaining);
            } catch (e) {
                // Le schéma d'IBus peut ne pas être installé
                console.debug(`[ArreraDesktop] Raccourcis ${schema} non ajustés: ${e}`);
            }
        }
    }

    _restoreInputSourceShortcuts() {
        for (const { schema, key, backupKey, fallback } of INPUT_SOURCE_SHORTCUTS) {
            try {
                const original = this._settings.get_strv(backupKey);
                if (original.length === 0)
                    continue;

                const settings = new Gio.Settings({ schema_id: schema });
                // Si l'utilisateur a choisi d'autres raccourcis entre-temps, les garder
                const untouched = settings.get_strv(key)
                    .every(accel => accel === fallback || original.includes(accel));
                if (untouched)
                    settings.set_strv(key, original);

                this._settings.reset(backupKey);
            } catch (e) {
                console.warn(`[ArreraDesktop] Impossible de rétablir les raccourcis ${schema}: ${e}`);
            }
        }
    }

    _bindSpotlightShortcut() {
        Main.wm.addKeybinding(
            'spotlight-shortcut',
            this._settings,
            Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.ALL,
            () => {
                this._arreraSpot?.toggle();
            }
        );
    }

    _setupArreraSpot() {
        if (this._arreraSpot)
            return;

        this._arreraSpot = new ArreraSpot(this);
        this._releaseInputSourceShortcuts();
        this._bindSpotlightShortcut();
    }

    _cleanupArreraSpot() {
        if (this._arreraSpot) {
            Main.wm.removeKeybinding('spotlight-shortcut');
            this._arreraSpot.destroy();
            this._arreraSpot = null;
        }

        this._restoreInputSourceShortcuts();
    }

    _rebindSpotlightShortcut() {
        Main.wm.removeKeybinding('spotlight-shortcut');
        this._restoreInputSourceShortcuts();
        this._releaseInputSourceShortcuts();
        this._bindSpotlightShortcut();
    }

    // ==========================================
    // Gestion de la couche et Z-Order du Dock
    // ==========================================

    _updateDockPosition() {
        if (this._dock)
            this._dock.updatePosition();
    }

    ensureDockZOrder() {
        if (!this._dock || this._dock._isIslandRevealed)
            return;

        const isIslandMode = this._settings?.get_boolean('island-mode') ?? false;
        const bgGroup = Main.layoutManager._backgroundGroup;
        if (isIslandMode && this._dock.get_parent() === global.window_group && bgGroup && bgGroup.get_parent() === global.window_group) {
            global.window_group.set_child_above_sibling(this._dock, bgGroup);
        }
    }

    updateDockLayer(isIslandMode = null, inOverview = null) {
        if (!this._dock)
            return;

        if (isIslandMode === null)
            isIslandMode = this._settings?.get_boolean('island-mode') ?? false;

        if (inOverview === null)
            inOverview = Main.overview.visible;

        const autohide = this._settings?.get_boolean('autohide') ?? false;

        if (isIslandMode) {
            if (this._dock._isIslandRevealed)
                this._dock._isIslandRevealed = false;

            if (Main.layoutManager.uiGroup.contains(this._dock)) {
                Main.layoutManager.removeChrome(this._dock);
            }

            if (!inOverview) {
                if (this._dock.get_parent() !== global.window_group) {
                    if (this._dock.get_parent())
                        this._dock.get_parent().remove_child(this._dock);
                    global.window_group.add_child(this._dock);
                }
                this.ensureDockZOrder();
            } else {
                if (this._dock.get_parent() !== Main.layoutManager.overviewGroup) {
                    if (this._dock.get_parent())
                        this._dock.get_parent().remove_child(this._dock);
                    Main.layoutManager.overviewGroup.add_child(this._dock);
                }
            }
        } else {
            if (global.window_group.contains(this._dock)) {
                global.window_group.remove_child(this._dock);
            }
            if (Main.layoutManager.overviewGroup?.contains(this._dock)) {
                Main.layoutManager.overviewGroup.remove_child(this._dock);
            }

            if (!Main.layoutManager.uiGroup.contains(this._dock)) {
                Main.layoutManager.addTopChrome(this._dock, {
                    affectsStruts: !autohide,
                    trackFullscreen: true,
                });
            } else {
                const actorData = Main.layoutManager._trackedActors?.find(a => a.actor === this._dock);
                if (actorData && actorData.affectsStruts !== !autohide) {
                    actorData.affectsStruts = !autohide;
                    Main.layoutManager._queueUpdateRegions();
                }
            }
        }

        this._updateDockPosition();
    }

    updateChromeStruts(affectsStruts) {
        if (!this._dock)
            return;

        const isIslandMode = this._settings?.get_boolean('island-mode') ?? false;
        if (isIslandMode)
            return;

        const actorData = Main.layoutManager._trackedActors?.find(a => a.actor === this._dock);
        if (actorData) {
            if (actorData.affectsStruts !== affectsStruts) {
                actorData.affectsStruts = affectsStruts;
                Main.layoutManager._queueUpdateRegions();
            }
        } else if (!Main.layoutManager.uiGroup.contains(this._dock)) {
            Main.layoutManager.addTopChrome(this._dock, {
                affectsStruts,
                trackFullscreen: true,
            });
        }
        this._updateDockPosition();
    }

    // ==========================================
    // Remplacement du Dash natif de GNOME
    // ==========================================

    _replaceNativeDash() {
        const nativeDash = Main.overview.dash;
        if (!nativeDash)
            return;

        this._origDashVisible = nativeDash.visible;
        this._origDashOpacity = nativeDash.opacity;
        this._origGetPreferredHeight = nativeDash.get_preferred_height;
        this._origGetPreferredWidth = nativeDash.get_preferred_width;

        nativeDash.visible = false;
        nativeDash.opacity = 0;

        nativeDash.get_preferred_height = (_forWidth) => {
            const isVertical = this._dock?._position === 'left' || this._dock?._position === 'right';
            if (isVertical)
                return [0, 0];
            const dockHeight = this._dock ? this._dock.getPreferredHeight() : 72;
            return [dockHeight, dockHeight];
        };

        nativeDash.get_preferred_width = (_forHeight) => {
            return [0, 0];
        };

        const controls = Main.overview._overview?._controls;
        if (controls)
            controls.queue_relayout();
    }

    _restoreNativeDash() {
        const nativeDash = Main.overview.dash;
        if (!nativeDash)
            return;

        if (this._origGetPreferredHeight)
            nativeDash.get_preferred_height = this._origGetPreferredHeight;
        if (this._origGetPreferredWidth)
            nativeDash.get_preferred_width = this._origGetPreferredWidth;

        nativeDash.visible = this._origDashVisible ?? true;
        nativeDash.opacity = this._origDashOpacity ?? 255;

        const controls = Main.overview._overview?._controls;
        if (controls)
            controls.queue_relayout();
    }

    // ==========================================
    // Masquage de la barre de recherche native de GNOME Overview
    // (remplacée par Arrera Spot pour éviter les doublons)
    // ==========================================

    _hideNativeSearchEntry() {
        const controls = Main.overview._overview?.controls || Main.overview._overview?._controls;
        if (!controls)
            return;

        const searchEntryBin = controls._searchEntryBin;
        const searchEntry = controls._searchEntry;

        if (searchEntryBin) {
            if (this._origSearchEntryBinVisible === undefined) {
                this._origSearchEntryBinVisible = searchEntryBin.visible;
                this._origSearchEntryBinOpacity = searchEntryBin.opacity;
                this._origSearchEntryBinGetPreferredHeight = searchEntryBin.get_preferred_height;
                this._origSearchEntryBinGetPreferredWidth = searchEntryBin.get_preferred_width;
            }

            searchEntryBin.visible = false;
            searchEntryBin.opacity = 0;
            searchEntryBin.reactive = false;
            searchEntryBin.can_focus = false;

            searchEntryBin.get_preferred_height = (_forWidth) => [0, 0];
            searchEntryBin.get_preferred_width = (_forHeight) => [0, 0];
        }

        if (searchEntry) {
            if (this._origSearchEntryVisible === undefined) {
                this._origSearchEntryVisible = searchEntry.visible;
                this._origSearchEntryOpacity = searchEntry.opacity;
            }
            searchEntry.visible = false;
            searchEntry.opacity = 0;
            searchEntry.reactive = false;
            searchEntry.can_focus = false;
        }

        if (!this._origFocusSearch && Main.overview.focusSearch) {
            this._origFocusSearch = Main.overview.focusSearch.bind(Main.overview);
            Main.overview.focusSearch = () => {
                if (Main.overview.visible)
                    Main.overview.hide();
                if (this.isArreraSpotEnabled)
                    this.openArreraSpot();
                else
                    this.openAppLauncher();
            };
        }

        const searchController = controls._searchController;
        if (searchController && !this._origStartSearch && searchController.startSearch) {
            this._origStartSearch = searchController.startSearch.bind(searchController);
            searchController.startSearch = (event) => {
                let initialChar = '';
                const symbol = event?.get_key_symbol?.();
                if (symbol) {
                    try {
                        const unicode = Clutter.keysym_to_unicode(symbol);
                        if (unicode > 31 && unicode !== 127)
                            initialChar = String.fromCharCode(unicode);
                    } catch (_e) {
                        // Ignore
                    }
                }
                if (Main.overview.visible)
                    Main.overview.hide();

                if (this.isArreraSpotEnabled)
                    this.openArreraSpot(initialChar);
                else
                    this.openAppLauncher();
            };
        }

        if (!this._overviewShowingSearchHandler) {
            this._overviewShowingSearchHandler = Main.overview.connect('showing', () => {
                if (searchEntryBin) {
                    searchEntryBin.visible = false;
                    searchEntryBin.opacity = 0;
                }
                if (searchEntry) {
                    searchEntry.visible = false;
                    searchEntry.opacity = 0;
                }
            });
        }

        Main.uiGroup?.add_style_class_name?.('hide-native-overview-search');
        controls.queue_relayout();
    }

    _restoreNativeSearchEntry() {
        const controls = Main.overview._overview?.controls || Main.overview._overview?._controls;
        if (!controls)
            return;

        const searchEntryBin = controls._searchEntryBin;
        const searchEntry = controls._searchEntry;

        if (searchEntryBin) {
            if (this._origSearchEntryBinGetPreferredHeight)
                searchEntryBin.get_preferred_height = this._origSearchEntryBinGetPreferredHeight;
            if (this._origSearchEntryBinGetPreferredWidth)
                searchEntryBin.get_preferred_width = this._origSearchEntryBinGetPreferredWidth;

            searchEntryBin.visible = this._origSearchEntryBinVisible ?? true;
            searchEntryBin.opacity = this._origSearchEntryBinOpacity ?? 255;
            searchEntryBin.reactive = true;
            searchEntryBin.can_focus = true;

            this._origSearchEntryBinGetPreferredHeight = null;
            this._origSearchEntryBinGetPreferredWidth = null;
            this._origSearchEntryBinVisible = undefined;
            this._origSearchEntryBinOpacity = undefined;
        }

        if (searchEntry) {
            searchEntry.visible = this._origSearchEntryVisible ?? true;
            searchEntry.opacity = this._origSearchEntryOpacity ?? 255;
            searchEntry.reactive = true;
            searchEntry.can_focus = true;

            this._origSearchEntryVisible = undefined;
            this._origSearchEntryOpacity = undefined;
        }

        if (this._origFocusSearch) {
            Main.overview.focusSearch = this._origFocusSearch;
            this._origFocusSearch = null;
        }

        if (this._origStartSearch && controls._searchController) {
            controls._searchController.startSearch = this._origStartSearch;
            this._origStartSearch = null;
        }

        if (this._overviewShowingSearchHandler) {
            Main.overview.disconnect(this._overviewShowingSearchHandler);
            this._overviewShowingSearchHandler = 0;
        }

        Main.uiGroup?.remove_style_class_name?.('hide-native-overview-search');
        controls.queue_relayout();
    }

    // ==========================================
    // Affichage permanent des vignettes d'espaces de travail (Workspaces Thumbnails)
    // ==========================================

    _forceAlwaysShowWorkspacesThumbnails() {
        const controls = Main.overview._overview?.controls || Main.overview._overview?._controls;
        if (!controls) {
            if (!this._overviewWaitingThumbnailsHandler) {
                this._overviewWaitingThumbnailsHandler = Main.overview.connect('showing', () => {
                    Main.overview.disconnect(this._overviewWaitingThumbnailsHandler);
                    this._overviewWaitingThumbnailsHandler = 0;
                    this._forceAlwaysShowWorkspacesThumbnails();
                });
            }
            return;
        }

        const thumbnailsBox = controls._thumbnailsBox;
        if (!thumbnailsBox)
            return;

        if (!this._origThumbnailsBoxUpdateShouldShow) {
            this._origThumbnailsBoxUpdateShouldShow = thumbnailsBox._updateShouldShow.bind(thumbnailsBox);

            const proto = Object.getPrototypeOf(thumbnailsBox);
            const desc = Object.getOwnPropertyDescriptor(proto, 'shouldShow') ||
                         Object.getOwnPropertyDescriptor(thumbnailsBox, 'shouldShow');
            this._origThumbnailsBoxShouldShowDesc = desc;
        }

        thumbnailsBox._updateShouldShow = () => {
            if (thumbnailsBox._shouldShow === true)
                return;
            thumbnailsBox._shouldShow = true;
            thumbnailsBox.notify('should-show');
        };

        Object.defineProperty(thumbnailsBox, 'shouldShow', {
            get: () => true,
            configurable: true,
        });

        thumbnailsBox._shouldShow = true;
        thumbnailsBox.visible = true;
        thumbnailsBox.expandFraction = 1.0;
        thumbnailsBox.opacity = 255;

        if (!this._thumbnailsOverviewShowingHandler) {
            this._thumbnailsOverviewShowingHandler = Main.overview.connect('showing', () => {
                thumbnailsBox._shouldShow = true;
                thumbnailsBox.visible = true;
                thumbnailsBox.expandFraction = 1.0;
                thumbnailsBox.opacity = 255;
                controls._updateThumbnailsBox?.(false);
            });
        }

        controls._updateThumbnailsBox?.(false);
        controls.queue_relayout();
    }

    _restoreWorkspacesThumbnails() {
        if (this._overviewWaitingThumbnailsHandler) {
            Main.overview.disconnect(this._overviewWaitingThumbnailsHandler);
            this._overviewWaitingThumbnailsHandler = 0;
        }

        const controls = Main.overview._overview?.controls || Main.overview._overview?._controls;
        if (!controls?._thumbnailsBox)
            return;

        const thumbnailsBox = controls._thumbnailsBox;

        if (this._origThumbnailsBoxUpdateShouldShow) {
            thumbnailsBox._updateShouldShow = this._origThumbnailsBoxUpdateShouldShow;
            this._origThumbnailsBoxUpdateShouldShow = null;
        }

        if (this._origThumbnailsBoxShouldShowDesc) {
            Object.defineProperty(thumbnailsBox, 'shouldShow', this._origThumbnailsBoxShouldShowDesc);
            this._origThumbnailsBoxShouldShowDesc = null;
        } else {
            delete thumbnailsBox.shouldShow;
        }

        if (this._thumbnailsOverviewShowingHandler) {
            Main.overview.disconnect(this._thumbnailsOverviewShowingHandler);
            this._thumbnailsOverviewShowingHandler = 0;
        }

        thumbnailsBox._updateShouldShow?.();
        controls._updateThumbnailsBox?.(false);
        controls.queue_relayout();
    }

    // ==========================================
    // Gestion de la touche Super et de l'Overview
    // ==========================================

    _patchOverviewToggle() {
        let cornerOrButtonClicked = false;
        const origShouldToggle = Main.overview.shouldToggleByCornerOrButton.bind(Main.overview);
        this._origShouldToggle = origShouldToggle;
        Main.overview.shouldToggleByCornerOrButton = () => {
            const allowed = origShouldToggle();
            if (allowed)
                cornerOrButtonClicked = true;
            return allowed;
        };

        const origToggle = Main.overview.toggle.bind(Main.overview);
        this._origOverviewToggle = origToggle;

        Main.overview.toggle = () => {
            if (Main.overview.isDummy)
                return;

            const fromCornerOrButton = cornerOrButtonClicked;
            cornerOrButtonClicked = false;

            if (Main.overview.visible) {
                Main.overview.hide();
                return;
            }

            if (!fromCornerOrButton && this._superKeyOpensLauncher && this._replaceGnomeAppMenu) {
                this.toggleAppLauncher();
            } else {
                if (this.isAppLauncherOpen)
                    this.closeAppLauncher();
                Main.overview.show(OverviewControls.ControlsState.WINDOW_PICKER);
            }
        };
    }

    _restoreOverviewToggle() {
        if (this._origShouldToggle) {
            Main.overview.shouldToggleByCornerOrButton = this._origShouldToggle;
            this._origShouldToggle = null;
        }

        if (this._origOverviewToggle) {
            Main.overview.toggle = this._origOverviewToggle;
            this._origOverviewToggle = null;
        }
    }

    // ==========================================
    // Remplacement de la grille d'applications GNOME
    // ==========================================

    _enableGnomeAppMenuReplacement() {
        this._patchOverviewShowAndApps();
        this._patchKeybindings();
        this._patchOverviewControls();
    }

    _disableGnomeAppMenuReplacement() {
        this._restoreOverviewControls();
        this._restoreKeybindings();
        this._restoreOverviewShowAndApps();
    }

    _patchOverviewShowAndApps() {
        if (!this._origShowApps && Main.overview.showApps) {
            this._origShowApps = Main.overview.showApps.bind(Main.overview);
            Main.overview.showApps = () => {
                this.openAppLauncher();
            };
        }

        if (!this._origOverviewShow && Main.overview.show) {
            this._origOverviewShow = Main.overview.show.bind(Main.overview);
            Main.overview.show = (state = OverviewControls.ControlsState.WINDOW_PICKER) => {
                if (state === OverviewControls.ControlsState.APP_GRID) {
                    this.openAppLauncher();
                    return;
                }
                this._origOverviewShow(state);
            };
        }

        if (!this._origSelectApp && Main.overview.selectApp) {
            this._origSelectApp = Main.overview.selectApp.bind(Main.overview);
            Main.overview.selectApp = (id) => {
                this.openAppLauncher(id);
            };
        }
    }

    _restoreOverviewShowAndApps() {
        if (this._origShowApps) {
            Main.overview.showApps = this._origShowApps;
            this._origShowApps = null;
        }

        if (this._origOverviewShow) {
            Main.overview.show = this._origOverviewShow;
            this._origOverviewShow = null;
        }

        if (this._origSelectApp) {
            Main.overview.selectApp = this._origSelectApp;
            this._origSelectApp = null;
        }
    }

    _patchKeybindings() {
        try {
            this._shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell.keybindings' });
            Main.wm.removeKeybinding('toggle-application-view');
            Main.wm.addKeybinding(
                'toggle-application-view',
                this._shellSettings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
                () => this.toggleAppLauncher()
            );
        } catch (e) {
            console.error(`[ArreraDesktop] Erreur patching keybinding toggle-application-view: ${e}`);
        }
    }

    _restoreKeybindings() {
        try {
            Main.wm.removeKeybinding('toggle-application-view');
            const controls = Main.overview._overview?.controls;
            if (controls?._toggleAppsPage && this._shellSettings) {
                Main.wm.addKeybinding(
                    'toggle-application-view',
                    this._shellSettings,
                    Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                    Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
                    controls._toggleAppsPage.bind(controls)
                );
            }
        } catch (e) {
            console.error(`[ArreraDesktop] Erreur restauration keybinding toggle-application-view: ${e}`);
        } finally {
            this._shellSettings = null;
        }
    }

    _patchOverviewControls() {
        const controls = Main.overview._overview?.controls;
        if (!controls)
            return;

        if (!this._origOnShowAppsButtonToggled && controls._onShowAppsButtonToggled) {
            this._origOnShowAppsButtonToggled = controls._onShowAppsButtonToggled.bind(controls);
            controls._onShowAppsButtonToggled = () => {
                if (controls._ignoreShowAppsButtonToggle)
                    return;

                if (controls.dash?.showAppsButton?.checked) {
                    controls._ignoreShowAppsButtonToggle = true;
                    controls.dash.showAppsButton.checked = false;
                    controls._ignoreShowAppsButtonToggle = false;

                    this.toggleAppLauncher();
                    return;
                }
                this._origOnShowAppsButtonToggled();
            };
        }

        if (!this._origToggleAppsPage && controls._toggleAppsPage) {
            this._origToggleAppsPage = controls._toggleAppsPage.bind(controls);
            controls._toggleAppsPage = () => {
                this.toggleAppLauncher();
            };
        }

        if (!this._origShiftState && controls._shiftState) {
            this._origShiftState = controls._shiftState.bind(controls);
            controls._shiftState = (direction) => {
                const { currentState, finalState } = controls._stateAdjustment.getStateTransitionParams();
                if (direction === Meta.MotionDirection.UP &&
                    (currentState >= OverviewControls.ControlsState.WINDOW_PICKER ||
                     finalState >= OverviewControls.ControlsState.WINDOW_PICKER)) {
                    this.openAppLauncher();
                    return;
                }
                this._origShiftState(direction);
            };
        }

        if (!this._origGestureBegin && controls.gestureBegin) {
            this._origGestureBegin = controls.gestureBegin.bind(controls);
            controls.gestureBegin = (tracker) => {
                const baseDistance = global.screen_height;
                const progress = controls._stateAdjustment.value;
                const points = [
                    OverviewControls.ControlsState.HIDDEN,
                    OverviewControls.ControlsState.WINDOW_PICKER,
                ];

                const transition = controls._stateAdjustment.get_transition('value');
                const cancelProgress = transition
                    ? transition.get_interval().peek_final_value()
                    : Math.round(progress);
                controls._stateAdjustment.remove_transition('value');

                tracker.confirmSwipe(baseDistance, points, progress, cancelProgress);
                controls.prepareToEnterOverview();
                controls._stateAdjustment.gestureInProgress = true;
            };
        }

        if (!this._origUpdateAppDisplayVisibility && controls._updateAppDisplayVisibility) {
            this._origUpdateAppDisplayVisibility = controls._updateAppDisplayVisibility.bind(controls);
            controls._updateAppDisplayVisibility = () => {
                if (controls._appDisplay)
                    controls._appDisplay.visible = false;
            };
            if (controls._appDisplay)
                controls._appDisplay.visible = false;
        }

        if (controls._stateAdjustment && this._origAdjustmentUpper === undefined) {
            this._origAdjustmentUpper = controls._stateAdjustment.upper;
            controls._stateAdjustment.upper = OverviewControls.ControlsState.WINDOW_PICKER;
        }
    }

    _restoreOverviewControls() {
        const controls = Main.overview._overview?.controls;
        if (!controls)
            return;

        if (this._origOnShowAppsButtonToggled) {
            controls._onShowAppsButtonToggled = this._origOnShowAppsButtonToggled;
            this._origOnShowAppsButtonToggled = null;
        }

        if (this._origToggleAppsPage) {
            controls._toggleAppsPage = this._origToggleAppsPage;
            this._origToggleAppsPage = null;
        }

        if (this._origShiftState) {
            controls._shiftState = this._origShiftState;
            this._origShiftState = null;
        }

        if (this._origGestureBegin) {
            controls.gestureBegin = this._origGestureBegin;
            this._origGestureBegin = null;
        }

        if (this._origUpdateAppDisplayVisibility) {
            controls._updateAppDisplayVisibility = this._origUpdateAppDisplayVisibility;
            this._origUpdateAppDisplayVisibility = null;
        }

        // CORRECTION MAJEURE : Restauration correcte de upper vers sa valeur d'origine
        if (this._origAdjustmentUpper !== undefined && controls._stateAdjustment) {
            controls._stateAdjustment.upper = this._origAdjustmentUpper;
            this._origAdjustmentUpper = undefined;
        }
    }

    // ==========================================
    // Désactivation propre de l'extension
    // ==========================================

    disable() {
        this._unwatchExternalExtensions();

        if (this._mouseShakeDetector) {
            this._mouseShakeDetector.destroy();
            this._mouseShakeDetector = null;
        }

        this._cleanupArreraSpot();

        if (this._replaceGnomeAppMenu)
            this._disableGnomeAppMenuReplacement();

        this._restoreOverviewToggle();
        this._restoreNativeDash();
        this._restoreNativeSearchEntry();
        this._restoreWorkspacesThumbnails();

        global.display.disconnectObject(this);
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);

        if (this._appLauncher) {
            this._appLauncher.disconnectObject(this);
            this._appLauncher.destroy();
            this._appLauncher = null;
        }

        if (this._dock) {
            if (Main.layoutManager.uiGroup.contains(this._dock))
                Main.layoutManager.removeChrome(this._dock);
            else if (global.window_group.contains(this._dock))
                global.window_group.remove_child(this._dock);
            else if (Main.layoutManager.overviewGroup?.contains(this._dock))
                Main.layoutManager.overviewGroup.remove_child(this._dock);
            else if (this._dock.get_parent())
                this._dock.get_parent().remove_child(this._dock);

            this._dock.destroy();
            this._dock = null;
        }

        if (this._topBar) {
            this._topBar.destroy();
            this._topBar = null;
        }

        if (this._settings) {
            this._settings.disconnectObject(this);
            this._settings = null;
        }
    }
}