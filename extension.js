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

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as OverviewControls from 'resource:///org/gnome/shell/ui/overviewControls.js';

import { ArreraTopBar } from './topBar.js';
import { ArreraDock } from './dock.js';
import { AppLauncher } from './appLauncher.js';
import { ArreraSpot } from './arreraSpot.js';
import { MouseShakeDetector } from './mouseShake.js';

export default class ArreraDesktopExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        // Enregistrements globaux pour rétrocompatibilité
        globalThis.arreraDesktop = this;

        // 1. Initialiser le contrôleur de la Top Bar
        this._topBar = new ArreraTopBar(this, this._settings);

        // 2. Initialiser le Dock
        this._dock = new ArreraDock(this);
        globalThis.arreraDock = this._dock;

        // Désactiver l'overview au démarrage si demandé
        this._setupStartupOverview();

        // 3. Initialiser le Lanceur d'applications flottant / compact
        this._superKeyOpensLauncher = this._settings?.get_boolean('super-key-opens-launcher') ?? true;
        this._replaceGnomeAppMenu = this._settings?.get_boolean('replace-gnome-app-menu') ?? true;
        this._compactMode = this._settings?.get_boolean('compact-mode') ?? false;
        this._menuPosition = this._settings?.get_string('menu-position') || 'center';

        this._appLauncher = new AppLauncher(this);
        globalThis.arreraAppMenu = this._appLauncher;

        // 4. Initialiser Arrera Spot (barre de recherche rapide Spotlight)
        this._enableArreraSpot = this._settings?.get_boolean('enable-arrera-spot') ?? true;
        if (this._enableArreraSpot)
            this._setupArreraSpot();

        // 5. Initialiser le détecteur de secouement de souris (capture d'écran)
        this._mouseShakeDetector = new MouseShakeDetector(this);

        // 6. Synchroniser les extensions compagnon (GPaste et Forge)
        this._syncExternalExtensions();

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

        // Maintien du dock ancré au fond d'écran sous les fenêtres en island mode
        global.display.connectObject(
            'restacked', () => {
                this.ensureDockZOrder();
                this._topBar?.ensurePanelZOrder?.();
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
                'changed::replace-gnome-app-menu', () => {
                    const replace = this._settings.get_boolean('replace-gnome-app-menu');
                    if (replace !== this._replaceGnomeAppMenu) {
                        this._replaceGnomeAppMenu = replace;
                        if (this._replaceGnomeAppMenu) {
                            this._enableGnomeAppMenuReplacement();
                        } else {
                            this._disableGnomeAppMenuReplacement();
                            if (this.isAppLauncherOpen)
                                this.closeAppLauncher();
                        }
                        this._dock?._showAppsButton?._updateState?.();
                    }
                },
                'changed::compact-mode', () => {
                    this._compactMode = this._settings.get_boolean('compact-mode');
                    this._appLauncher?.setCompactMode?.(this._compactMode);
                },
                'changed::menu-position', () => {
                    this._menuPosition = this._settings.get_string('menu-position') || 'center';
                    this._appLauncher?.setMenuPosition?.(this._menuPosition);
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

    _setExternalExtensionEnabled(uuid, enabled) {
        try {
            const shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell' });
            if (!shellSettings.settings_schema?.has_key('enabled-extensions'))
                return;

            const current = shellSettings.get_strv('enabled-extensions');
            const isEnabled = current.includes(uuid);

            if (enabled && !isEnabled) {
                if (!this._isExternalExtensionInstalled(uuid))
                    return;
                shellSettings.set_strv('enabled-extensions', [...current, uuid]);
            } else if (!enabled && isEnabled) {
                shellSettings.set_strv('enabled-extensions', current.filter(id => id !== uuid));
            }
        } catch (e) {
            console.warn(`[ArreraDesktop] Impossible de synchroniser l'extension ${uuid}: ${e}`);
        }
    }

    _syncForgeExtension() {
        const enabled = this._settings?.get_boolean('enable-forge') ?? true;
        this._setExternalExtensionEnabled('forge@jmmaranan.com', enabled);
    }

    _syncDesktopIconsExtension() {
        const enabled = this._settings?.get_boolean('enable-desktop-icons') ?? false;
        this._setExternalExtensionEnabled('desktop-icone@linux.arrera-software.fr', enabled);
    }

    _syncExternalExtensions() {
        // GPaste toujours actif dans les 3 saveurs s'il est installé
        this._setExternalExtensionEnabled('GPaste@gnome-shell-extensions.gnome.org', true);
        // Forge et Desktop Icone contrôlés par GSettings
        this._syncForgeExtension();
        this._syncDesktopIconsExtension();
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

    get menuPosition() {
        return this._menuPosition || 'center';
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
        return this._compactMode;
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

    _setupArreraSpot() {
        if (this._arreraSpot)
            return;

        this._arreraSpot = new ArreraSpot(this);
        globalThis.arreraSpot = this._arreraSpot;

        // 1. Libérer le raccourci du WindowManager GNOME Shell directement
        try {
            Main.wm.removeKeybinding('switch-input-source');
        } catch (_e) {
            // Ignore
        }

        // 2. Libérer le raccourci Super+space de switch-input-source dans GSettings
        try {
            const wmSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.wm.keybindings' });
            const currentBindings = wmSettings.get_strv('switch-input-source');
            if (currentBindings.includes('<Super>space')) {
                this._origSwitchInputSource = currentBindings;
                const filtered = currentBindings.filter(k => k !== '<Super>space');
                wmSettings.set_strv('switch-input-source', filtered);
            }
        } catch (e) {
            console.warn(`[ArreraDesktop] Impossible d'ajuster switch-input-source: ${e}`);
        }

        // 3. Libérer le raccourci Super+space d'IBus sous Fedora
        try {
            const ibusSettings = new Gio.Settings({ schema_id: 'org.freedesktop.ibus.general.hotkey' });
            const triggers = ibusSettings.get_strv('triggers');
            if (triggers.includes('<Super>space')) {
                this._origIbusTriggers = triggers;
                ibusSettings.set_strv('triggers', triggers.filter(k => k !== '<Super>space'));
            }
        } catch (_e) {
            // IBus peut ne pas être installé
        }

        // 4. Enregistrer le raccourci dans le gestionnaire de fenêtres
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

    _cleanupArreraSpot() {
        Main.wm.removeKeybinding('spotlight-shortcut');

        // Rétablir le raccourci IBus si modifié
        if (this._origIbusTriggers) {
            try {
                const ibusSettings = new Gio.Settings({ schema_id: 'org.freedesktop.ibus.general.hotkey' });
                ibusSettings.set_strv('triggers', this._origIbusTriggers);
            } catch (_e) {
                // Ignore
            }
            this._origIbusTriggers = null;
        }

        // Rétablir le raccourci GNOME d'origine pour switch-input-source
        if (this._origSwitchInputSource) {
            try {
                const wmSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.wm.keybindings' });
                wmSettings.set_strv('switch-input-source', this._origSwitchInputSource);
            } catch (_e) {
                // Ignore
            }
            this._origSwitchInputSource = null;
        }

        // Ré-attacher switch-input-source au WindowManager
        try {
            const wmSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.wm.keybindings' });
            Main.wm.addKeybinding(
                'switch-input-source',
                wmSettings,
                Meta.KeyBindingFlags.NONE,
                Shell.ActionMode.ALL,
                Main.wm._switchInputSource?.bind(Main.wm) || (() => {})
            );
        } catch (_e) {
            // Ignore
        }

        if (this._arreraSpot) {
            if (globalThis.arreraSpot === this._arreraSpot)
                delete globalThis.arreraSpot;
            this._arreraSpot.destroy();
            this._arreraSpot = null;
        }
    }

    _rebindSpotlightShortcut() {
        Main.wm.removeKeybinding('spotlight-shortcut');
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
            if (globalThis.arreraAppMenu === this._appLauncher)
                delete globalThis.arreraAppMenu;
            this._appLauncher.disconnectObject(this);
            this._appLauncher.destroy();
            this._appLauncher = null;
        }

        if (this._dock) {
            if (globalThis.arreraDock === this._dock)
                delete globalThis.arreraDock;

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

        if (globalThis.arreraDesktop === this)
            delete globalThis.arreraDesktop;
    }
}