/* appLauncher.js
 *
 * Arrera Desktop - Lanceur d'applications - Floating Applications Launcher Panel
 * Displays installed applications in a sleek, glassmorphic floating window
 * with live search and multi-column grid.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import { AppMenu } from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const DEFAULT_COLUMNS = 7;
const COMPACT_COLUMNS = 6;
const ICON_SIZE = 56;
const COMPACT_ICON_SIZE = 48;
const WINDOW_WIDTH = 780;
const WINDOW_HEIGHT = 540;
const COMPACT_WINDOW_WIDTH = 560;
const COMPACT_WINDOW_HEIGHT = 630;

/**
 * Individual Application Item in the grid
 */
const MacAppItem = GObject.registerClass(
class MacAppItem extends St.Button {
    _init(app, launcher, compact = false) {
        super._init({
            style_class: 'mac-app-item',
            reactive: true,
            can_focus: true,
            track_hover: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._app = app;
        this._launcher = launcher;
        this._compact = compact;
        this._menu = null;
        this._menuManager = null;

        if (this._compact)
            this.add_style_class_name('compact');

        const container = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'mac-app-item-box',
            reactive: false,
        });
        this.set_child(container);

        // Icon texture bin
        const iconSize = this._compact ? COMPACT_ICON_SIZE : ICON_SIZE;
        const iconTexture = app.create_icon_texture(iconSize);
        const iconBin = new St.Bin({
            child: iconTexture,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'mac-app-icon-bin',
            reactive: false,
        });
        container.add_child(iconBin);

        // Label
        const label = new St.Label({
            text: app.get_name(),
            style_class: 'mac-app-label',
            x_align: Clutter.ActorAlign.CENTER,
            reactive: false,
        });
        label.clutter_text.set_line_wrap(true);
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        label.clutter_text.set_max_length(this._compact ? 14 : 18);
        container.add_child(label);

        // Right-click event handler
        this.connect('button-press-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                this.popupMenu();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // Long press gesture for touch / stylus
        const longPress = new Clutter.LongPressGesture();
        longPress.connect('recognize', () => this.popupMenu());
        this.add_action(longPress);

        this.connect('destroy', () => this._onDestroy());
    }

    vfunc_clicked(button) {
        if (button === Clutter.BUTTON_SECONDARY) {
            this.popupMenu();
            return;
        }
        this._activate();
    }

    popupMenu() {
        if (this._menu && this._menu.isOpen) {
            this._menu.close();
            return;
        }

        if (!this._menu) {
            this._menu = new AppMenu(this, St.Side.TOP, {
                favoritesSection: true,
                showSingleWindows: true,
            });
            this._menu.setApp(this._app);

            const origUpdateFavoriteItem = this._menu._updateFavoriteItem.bind(this._menu);
            this._menu._updateFavoriteItem = () => {
                origUpdateFavoriteItem();
                if (this._menu?._toggleFavoriteItem?.visible) {
                    const isFav = AppFavorites.getAppFavorites().isFavorite(this._app.get_id());
                    this._menu._toggleFavoriteItem.label.text = isFav
                        ? 'Détacher des favoris'
                        : 'Épingler aux favoris';
                }
            };

            this._menu.connect('open-state-changed', (_menu, open) => {
                if (open) {
                    this._menu._updateFavoriteItem?.();
                    this._launcher._activeMenu = this._menu;
                } else {
                    if (this._launcher._activeMenu === this._menu)
                        this._launcher._activeMenu = null;
                }
            });

            this._menu.connect('activate', (_menu, item) => {
                if (item !== this._menu?._toggleFavoriteItem) {
                    this._launcher.close();
                } else {
                    this._menu?._updateFavoriteItem?.();
                }
            });

            Main.uiGroup.add_child(this._menu.actor);
            this._menuManager = new PopupMenu.PopupMenuManager(this);
            this._menuManager.addMenu(this._menu);
        }

        this._menu._updateFavoriteItem?.();
        this._menu.open(BoxPointer.PopupAnimation.FULL);
    }

    _onDestroy() {
        if (this._menu) {
            try {
                this._menu.close();
                this._menu.destroy();
            } catch (_e) {
                // Ignore
            } finally {
                this._menu = null;
                this._menuManager = null;
            }
        }
    }

    _activate() {
        if (this._menu && this._menu.isOpen) {
            this._menu.close();
            return;
        }
        this._launcher.close();
        try {
            if (this._app.can_open_new_window() && this._app.state === Shell.AppState.RUNNING) {
                this._app.open_new_window(-1);
            } else {
                this._app.activate();
            }
        } catch (e) {
            console.error(`[ArreraAppMenu] Error activating app: ${e}`);
            try {
                this._app.get_app_info()?.launch([], null);
            } catch (e2) {
                console.error(`[ArreraAppMenu] Fallback launch error: ${e2}`);
            }
        }
    }

    activate() {
        this._activate();
    }

    get app() {
        return this._app;
    }
});

/**
 * AppLauncher: Floating modal applications panel
 */
export const AppLauncher = GObject.registerClass({
    Signals: {
        'opened': {},
        'closed': {},
    },
}, class AppLauncher extends St.Widget {
    _init(extension) {
        super._init({
            name: 'mac-app-launcher',
            style_class: 'mac-app-launcher-root',
            visible: false,
            reactive: true,
        });

        this._extension = extension;
        this._appMenuMode = this._extension?.appMenuMode ?? 'normal';
        this._isOpen = false;
        this._prevKeyFocus = null;
        this._allApps = [];
        this._activeMenu = null;

        // Backdrop to catch outside clicks and dismiss
        this._backdrop = new Clutter.Actor({
            reactive: true,
        });
        this._backdrop.connect('button-press-event', (_actor, event) => {
            if (event.get_source() === this._backdrop) {
                const [x, y] = event.get_coords();

                // If click was on top panel, allow propagation
                if (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) {
                    const [px, py] = Main.panel.get_transformed_position();
                    const [pw, ph] = Main.panel.get_transformed_size();
                    if (x >= px && x <= px + pw && y >= py && y <= py + ph) {
                        this.close();
                        return Clutter.EVENT_PROPAGATE;
                    }
                }

                // If click was on dock, allow propagation
                const dock = this._findDockActor();
                if (dock && dock.visible) {
                    const [dx, dy] = dock.get_transformed_position();
                    const [dw, dh] = dock.get_transformed_size();
                    if (x >= dx && x <= dx + dw && y >= dy && y <= dy + dh) {
                        this.close();
                        return Clutter.EVENT_PROPAGATE;
                    }
                }

                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this.add_child(this._backdrop);

        this._window = new St.BoxLayout({
            name: 'mac-app-launcher-window',
            style_class: 'mac-app-launcher-window',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            can_focus: true,
        });
        this._window.set_pivot_point(0.5, 0.5);
        if (this._compactMode)
            this._window.add_style_class_name('compact-mode');
        this.add_child(this._window);

        this._buildHeader();
        this._buildGrid();

        // Add to main uiGroup so it overlays cleanly
        Main.uiGroup.add_child(this);

        // Listen for installed applications changes
        this._appSystem = Shell.AppSystem.get_default();
        this._appSystem.connectObject('installed-changed', () => this._reloadApps(), this);

        // Synchronize with GNOME accent color & color-scheme settings
        this._interfaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        this._interfaceSettings.connectObject(
            'changed::accent-color', () => this._syncAccentColor(),
            'changed::color-scheme', () => this._syncColorScheme(),
            this
        );
        this._syncAccentColor();
        this._syncColorScheme();

        // Listen for unified theme changes for seamless synchronization
        if (this._extension?.settings?.settings_schema?.has_key('theme-mode')) {
            this._extension.settings.connectObject('changed::theme-mode', () => this.syncThemeMode(), this);
        }

        Main.overview.connectObject('showing', () => this.close(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._updateGeometry(), this);

        // Fermer le lanceur dès que le calendrier ou le centre de contrôle (Quick Settings) s'ouvre
        this._watchedPanelMenus = new Set();
        this._connectPanelMenus();

        // Listen for Arrera Spot changes
        if (this._extension?.settings?.settings_schema?.has_key('enable-arrera-spot')) {
            this._extension.settings.connectObject('changed::enable-arrera-spot', () => {
                this.syncArreraSpotMode();
            }, this);
        }

        // Synchronize theme mode (material-expressive, vanilla-gnome, black, white)
        this.syncThemeMode();

        // Synchronize Arrera Spot mode (spotlight integration vs classic local app filter)
        this.syncArreraSpotMode();

        // Initial geometry calculation
        this._updateGeometry();
    }

    _findDockActor() {
        if (this._extension?.dock instanceof Clutter.Actor)
            return this._extension.dock;

        if (globalThis.arreraDock instanceof Clutter.Actor)
            return globalThis.arreraDock;

        if (Main.uiGroup) {
            for (const child of Main.uiGroup.get_children()) {
                if (!child)
                    continue;
                const name = child.name || '';
                if (name === 'dock-container' ||
                    name === 'arrera-dock-container' ||
                    name === 'dashtodockContainer' ||
                    child.has_style_class_name?.('dock-container') ||
                    child.has_style_class_name?.('arrera-dock-container'))
                    return child;
            }
        }
        return null;
    }

    _syncAccentColor() {
        const colorName = this._interfaceSettings?.get_string('accent-color') || 'blue';
        const allColors = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'slate'];

        for (const c of allColors) {
            this.remove_style_class_name(`accent-${c}`);
            this._window?.remove_style_class_name(`accent-${c}`);
        }

        this.add_style_class_name(`accent-${colorName}`);
        this._window?.add_style_class_name(`accent-${colorName}`);
    }

    _syncColorScheme() {
        const isDark = this._interfaceSettings?.get_string('color-scheme') === 'prefer-dark';
        const schemeClass = isDark ? 'scheme-dark' : 'scheme-light';
        for (const s of ['scheme-dark', 'scheme-light']) {
            this.remove_style_class_name(s);
            this._window?.remove_style_class_name(s);
        }
        this.add_style_class_name(schemeClass);
        this._window?.add_style_class_name(schemeClass);
    }

    get themeMode() {
        return this._currentThemeMode || 'material-expressive';
    }

    syncThemeMode() {
        const extSettings = this._extension?._settings || this._extension?.settings;
        let mode = extSettings?.get_string('theme-mode') || 'material-expressive';

        const allModes = ['material-expressive', 'vanilla-gnome', 'black', 'white'];
        if (!allModes.includes(mode))
            mode = 'material-expressive';

        this._currentThemeMode = mode;

        for (const m of allModes) {
            this.remove_style_class_name(`theme-${m}`);
            this._window?.remove_style_class_name(`theme-${m}`);
        }

        this.add_style_class_name(`theme-${mode}`);
        this._window?.add_style_class_name(`theme-${mode}`);
        this._syncColorScheme();
    }

    get isOpen() {
        return this._isOpen;
    }

    get _compactMode() {
        return this._appMenuMode === 'windows';
    }

    get appMenuMode() {
        return this._appMenuMode;
    }

    get compactMode() {
        return this._compactMode;
    }

    setAppMenuMode(mode) {
        const valid = ['normal', 'windows', 'gnome'];
        const normalized = valid.includes(mode) ? mode : 'normal';
        if (this._appMenuMode === normalized)
            return;

        this._appMenuMode = normalized;
        this._lastGridSignature = null;
        if (this._compactMode)
            this._window?.add_style_class_name('compact-mode');
        else
            this._window?.remove_style_class_name('compact-mode');

        this._updateGeometry();
        if (this._isOpen)
            this._refilterApps();
    }

    get isArreraSpotActive() {
        if (!this._extension)
            return false;
        if (typeof this._extension.isArreraSpotEnabled === 'boolean')
            return this._extension.isArreraSpotEnabled;
        return (this._extension.settings?.get_boolean('enable-arrera-spot') ?? true) && !!this._extension.arreraSpot;
    }

    syncArreraSpotMode() {
        const spotActive = this.isArreraSpotActive;
        if (spotActive) {
            if (this._headerIcon)
                this._headerIcon.icon_name = 'edit-find-symbolic';
            if (this._searchEntry) {
                this._searchEntry.hint_text = 'Recherche';
                this._searchEntry.add_style_class_name('is-spotlight-bar');
            }
        } else {
            if (this._headerIcon)
                this._headerIcon.icon_name = 'view-app-grid-symbolic';
            if (this._searchEntry) {
                this._searchEntry.hint_text = 'Applications';
                this._searchEntry.remove_style_class_name('is-spotlight-bar');
            }
        }
    }

    _buildHeader() {
        const header = new St.BoxLayout({
            style_class: 'mac-launcher-header',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._window.add_child(header);

        // Header icon (Applications or Search)
        this._headerIcon = new St.Icon({
            icon_name: this.isArreraSpotActive ? 'edit-find-symbolic' : 'view-app-grid-symbolic',
            icon_size: 20,
            style_class: 'mac-launcher-title-icon',
            reactive: true,
        });
        this._headerIcon.connect('button-press-event', () => {
            if (this.isArreraSpotActive) {
                this.close(true);
                this._extension?.arreraSpot?.open();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        header.add_child(this._headerIcon);

        // Search Entry
        this._searchEntry = new St.Entry({
            style_class: 'mac-launcher-search-entry',
            hint_text: this.isArreraSpotActive ? 'Recherche' : 'Applications',
            can_focus: true,
            x_expand: true,
            track_hover: true,
        });

        if (this.isArreraSpotActive)
            this._searchEntry.add_style_class_name('is-spotlight-bar');

        const onSearchEntryClicked = () => {
            if (this.isArreraSpotActive) {
                this.close(true);
                this._extension?.arreraSpot?.open();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        };

        this._searchEntry.connect('button-press-event', onSearchEntryClicked);
        this._searchEntry.clutter_text.connect('button-press-event', onSearchEntryClicked);

        this._searchEntry.clutter_text.connect('text-changed', () => {
            const text = this._searchEntry.get_text();
            if (this.isArreraSpotActive) {
                if (text.length > 0) {
                    this._searchEntry.set_text('');
                    this.close(true);
                    this._extension?.arreraSpot?.open(text);
                }
                return;
            }
            if (this._searchDebounceId) {
                GLib.source_remove(this._searchDebounceId);
                this._searchDebounceId = 0;
            }
            this._searchDebounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 60, () => {
                this._searchDebounceId = 0;
                this._refilterApps();
                return GLib.SOURCE_REMOVE;
            });
        });

        this._searchEntry.clutter_text.connect('key-press-event', (_actor, event) => {
            const symbol = event.get_key_symbol();
            if (symbol === Clutter.KEY_Escape) {
                if (this._searchEntry.get_text().length > 0)
                    this._searchEntry.set_text('');
                else
                    this.close();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_Super_L || symbol === Clutter.KEY_Super_R) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter || symbol === Clutter.KEY_ISO_Enter) {
                if (this.isArreraSpotActive) {
                    const text = this._searchEntry.get_text();
                    if (text.length > 0) {
                        this._searchEntry.set_text('');
                        this.close(true);
                        this._extension?.arreraSpot?.open(text);
                        return Clutter.EVENT_STOP;
                    }
                }
                this._launchFirstApp();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        header.add_child(this._searchEntry);

        // Close button
        const closeBtn = new St.Button({
            style_class: 'mac-launcher-close-btn',
            child: new St.Icon({
                icon_name: 'window-close-symbolic',
                icon_size: 14,
            }),
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        closeBtn.connect('clicked', () => this.close());
        header.add_child(closeBtn);
    }

    _buildGrid() {
        this._scrollView = new St.ScrollView({
            style_class: 'mac-launcher-scroll',
            overlay_scrollbars: true,
            enable_mouse_scrolling: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            y_expand: true,
        });

        this._scrollView.connect('scroll-event', (_actor, event) => {
            const adj = this._scrollView.vadjustment;
            if (!adj)
                return Clutter.EVENT_PROPAGATE;

            const direction = event.get_scroll_direction();
            const step = adj.step_increment > 0 ? adj.step_increment : 50;

            if (direction === Clutter.ScrollDirection.UP) {
                adj.value = Math.max(adj.lower, adj.value - step);
                return Clutter.EVENT_STOP;
            } else if (direction === Clutter.ScrollDirection.DOWN) {
                adj.value = Math.min(adj.upper - adj.page_size, adj.value + step);
                return Clutter.EVENT_STOP;
            } else if (direction === Clutter.ScrollDirection.SMOOTH) {
                const [, dy] = event.get_scroll_delta();
                const target = adj.value + dy * step;
                adj.value = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, target));
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        this._window.add_child(this._scrollView);

        this._gridBox = new St.BoxLayout({
            style_class: 'mac-launcher-grid',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
        });
        this._scrollView.set_child(this._gridBox);
    }

    _reloadApps() {
        const appSys = this._appSystem;
        const installed = appSys.get_installed();
        const apps = [];

        for (const appInfo of installed) {
            try {
                if (!appInfo || !appInfo.should_show())
                    continue;

                const id = appInfo.get_id();
                if (!id)
                    continue;

                const app = appSys.lookup_app(id);
                if (app) {
                    const name = app.get_name() || '';
                    apps.push({
                        app,
                        id,
                        name,
                        searchName: name.toLowerCase(),
                        searchId: id.toLowerCase(),
                    });
                }
            } catch (_e) {
                // Ignore invalid desktop files
            }
        }

        apps.sort((a, b) => a.name.localeCompare(b.name));
        this._allApps = apps;
        this._lastGridSignature = null;
        this._refilterApps();
    }

    _refilterApps() {
        const query = this._searchEntry.get_text().trim().toLowerCase();

        const filtered = query.length > 0
            ? this._allApps.filter(entry => entry.searchName.includes(query) || entry.searchId.includes(query))
            : this._allApps;

        const signature = `${this._compactMode ? 'C' : 'N'}:${filtered.map(e => e.id).join(',')}`;
        if (signature === this._lastGridSignature)
            return;
        this._lastGridSignature = signature;

        if (this._activeMenu) {
            this._activeMenu.close();
            this._activeMenu = null;
        }

        this._gridBox.destroy_all_children();

        const columns = this._compactMode ? COMPACT_COLUMNS : DEFAULT_COLUMNS;
        const spacing = this._compactMode ? 8 : 12;

        for (let r = 0; r < filtered.length; r += columns) {
            const rowBox = new St.Widget({
                style_class: 'mac-app-row',
                layout_manager: new Clutter.BoxLayout({
                    spacing,
                    homogeneous: true,
                }),
                x_expand: true,
            });
            const slice = filtered.slice(r, r + columns);
            for (const entry of slice) {
                const item = new MacAppItem(entry.app, this, this._compactMode);
                rowBox.add_child(item);
            }
            for (let pad = slice.length; pad < columns; pad++) {
                const dummy = new St.Widget({ x_expand: true });
                rowBox.add_child(dummy);
            }
            this._gridBox.add_child(rowBox);
        }
    }

    _updateGeometry() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;

        this.set_position(monitor.x, monitor.y);
        this.set_size(monitor.width, monitor.height);
        this._backdrop?.set_position(0, 0);
        this._backdrop?.set_size(monitor.width, monitor.height);

        const targetW = this._compactMode ? COMPACT_WINDOW_WIDTH : WINDOW_WIDTH;
        const targetH = this._compactMode ? COMPACT_WINDOW_HEIGHT : WINDOW_HEIGHT;

        const maxW = monitor.width - 32;
        const maxH = monitor.height - 100;
        const w = Math.min(targetW, maxW);
        let h = Math.min(targetH, maxH);

        const MARGIN = 16;
        const topPanelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;

        // Détection de l'encombrement du dock Arrera si actif et visible
        const dock = this._findDockActor();
        const isDockVisible = dock && dock.visible;
        const dockPos = dock?._position || this._extension?.dock?._position || 'bottom';

        let topMargin = MARGIN;
        if (isDockVisible && dockPos === 'top') {
            const dockH = dock.getPreferredThickness?.() || (dock._dockPill ? dock._dockPill.height : 60);
            topMargin = Math.max(MARGIN, dockH + 12);
        }
        const topY = topPanelHeight + topMargin;

        let bottomMargin = MARGIN;
        if (isDockVisible && (dockPos === 'bottom' || !dockPos)) {
            const dockH = dock.getPreferredThickness?.() || (dock._dockPill ? dock._dockPill.height : 60);
            bottomMargin = Math.max(MARGIN, dockH + 12);
        }

        let leftMargin = MARGIN;
        if (isDockVisible && dockPos === 'left') {
            const dockW = dock.getPreferredThickness?.() || (dock._dockPill ? dock._dockPill.width : 60);
            leftMargin = Math.max(MARGIN, dockW + 12);
        }
        const leftX = leftMargin;

        let rightMargin = MARGIN;
        if (isDockVisible && dockPos === 'right') {
            const dockW = dock.getPreferredThickness?.() || (dock._dockPill ? dock._dockPill.width : 60);
            rightMargin = Math.max(MARGIN, dockW + 12);
        }
        const rightX = monitor.width - w - rightMargin;

        // Ajuster la hauteur disponible si nécessaire avant de calculer les positions verticales
        const availableHeight = monitor.height - topPanelHeight - topMargin - bottomMargin;
        if (availableHeight > 250 && h > availableHeight)
            h = availableHeight;

        let posX, posY;

        if (this._compactMode) {
            // Mode Windows style : ancré au-dessus ou à côté du bouton Applications du dock
            const showAppsBtn = dock?._showAppsButton;
            let btnRelX = null;
            let btnRelY = null;
            let btnW = 0;
            let btnH = 0;

            if (showAppsBtn && showAppsBtn.get_stage()) {
                const [bx, by] = showAppsBtn.get_transformed_position();
                const [bw, bh] = showAppsBtn.get_transformed_size();
                if (bw > 0 && bh > 0) {
                    btnRelX = bx - monitor.x;
                    btnRelY = by - monitor.y;
                    btnW = bw;
                    btnH = bh;
                }
            }

            if (dockPos === 'left') {
                posX = leftX;
                posY = (btnRelY !== null)
                    ? Math.round(btnRelY + (btnH - h) / 2)
                    : topY;
            } else if (dockPos === 'right') {
                posX = rightX;
                posY = (btnRelY !== null)
                    ? Math.round(btnRelY + (btnH - h) / 2)
                    : topY;
            } else if (dockPos === 'top') {
                // Dock en haut : juste en dessous du bouton Applications
                posY = topY;
                posX = (btnRelX !== null)
                    ? Math.round(btnRelX + (btnW - w) / 2)
                    : leftX;
            } else {
                // Dock en bas : juste au-dessus du bouton Applications
                posY = monitor.height - h - bottomMargin;
                posX = (btnRelX !== null)
                    ? Math.round(btnRelX + (btnW - w) / 2)
                    : leftX;
            }
        } else {
            // Mode Normal : centré à l'écran
            posX = Math.round((monitor.width - w) / 2);
            posY = Math.round((monitor.height - h) / 2);
        }

        // Sécurité : maintien strict dans les bornes du moniteur
        posX = Math.max(8, Math.min(monitor.width - w - 8, posX));
        posY = Math.max(topPanelHeight + 8, Math.min(monitor.height - h - 8, posY));

        this._window.set_size(w, h);
        this._window.set_position(Math.round(posX), Math.round(posY));
        this._window.margin_left = 0;
        this._window.margin_top = 0;
        this._window.margin_right = 0;
        this._window.margin_bottom = 0;
    }

    _launchFirstApp() {
        const rows = this._gridBox?.get_children?.() || [];
        for (const row of rows) {
            for (const child of row.get_children()) {
                if (child instanceof MacAppItem) {
                    child.activate();
                    return;
                }
            }
        }
    }

    selectApp(appId) {
        if (!appId)
            return;
        const app = this._appSystem.lookup_app(appId);
        if (app) {
            this._searchEntry?.set_text(app.get_name());
            this._refilterApps();
        }
    }

    _connectPanelMenus() {
        const menus = [
            Main.panel?.statusArea?.dateMenu?.menu,
            Main.panel?.statusArea?.quickSettings?.menu,
        ].filter(Boolean);

        for (const menu of menus) {
            if (this._watchedPanelMenus.has(menu))
                continue;
            menu.connectObject(
                'open-state-changed', (_m, open) => {
                    if (open && this._isOpen)
                        this.close(true);
                },
                'destroy', () => {
                    this._watchedPanelMenus?.delete(menu);
                },
                this
            );
            this._watchedPanelMenus.add(menu);
        }
    }

    _disconnectPanelMenus() {
        if (!this._watchedPanelMenus)
            return;
        for (const menu of this._watchedPanelMenus) {
            try {
                menu.disconnectObject(this);
            } catch (_e) {
                // Ignore if already destroyed
            }
        }
        this._watchedPanelMenus.clear();
    }

    open(appId = null) {
        this._connectPanelMenus();

        if (Main.overview.visible)
            Main.overview.hide();

        if (this._extension?._arreraSpot?.isOpen)
            this._extension._arreraSpot.close();

        // Fermer le calendrier ou le centre de contrôle s'ils sont ouverts
        if (Main.panel?.statusArea?.dateMenu?.menu?.isOpen)
            Main.panel.statusArea.dateMenu.menu.close(false);
        if (Main.panel?.statusArea?.quickSettings?.menu?.isOpen)
            Main.panel.statusArea.quickSettings.menu.close(false);

        this.syncArreraSpotMode();

        const mode = this._extension?.appMenuMode ?? 'normal';
        if (this._appMenuMode !== mode) {
            this._appMenuMode = mode;
            if (this._compactMode)
                this._window.add_style_class_name('compact-mode');
            else
                this._window.remove_style_class_name('compact-mode');
        }

        // Afficher le dock si autohide pour calculer la géométrie exacte
        const dock = this._findDockActor();
        if (dock?._autohide)
            dock._showDock?.();

        if (this._isOpen) {
            if (appId)
                this.selectApp(appId);
            return;
        }

        if (this._allApps.length === 0)
            this._reloadApps();
        else
            this._refilterApps();

        this._updateGeometry();
        this._isOpen = true;

        // Reset search and scroll
        if (appId) {
            const app = this._appSystem.lookup_app(appId);
            this._searchEntry.set_text(app ? app.get_name() : '');
        } else {
            this._searchEntry.set_text('');
        }
        const adj = this._scrollView.vadjustment;
        if (adj)
            adj.value = 0;

        // Keep panelBox above launcher in uiGroup if present
        const panelBox = Main.layoutManager.panelBox;
        if (panelBox && panelBox.get_parent() === Main.uiGroup && this.get_parent() === Main.uiGroup)
            Main.uiGroup.set_child_above_sibling(panelBox, this);

        if (dock && dock.get_parent() === Main.uiGroup && this.get_parent() === Main.uiGroup)
            Main.uiGroup.set_child_above_sibling(dock, this);

        // Save previous key focus
        this._prevKeyFocus = global.stage.get_key_focus();

        this.remove_all_transitions();
        this._window.remove_all_transitions();
        this.reactive = true;
        this._backdrop.reactive = true;
        this.opacity = 0;
        this.visible = true;

        const dockPos = dock?._position || 'bottom';
        let pivotX = 0.5;
        let pivotY = 0.5;
        let transX = 0;
        let transY = 0;

        if (this._compactMode) {
            if (dockPos === 'left') {
                pivotX = 0.0;
                pivotY = 0.5;
                transX = -12;
            } else if (dockPos === 'right') {
                pivotX = 1.0;
                pivotY = 0.5;
                transX = 12;
            } else if (dockPos === 'top') {
                pivotX = 0.5;
                pivotY = 0.0;
                transY = -12;
            } else {
                pivotX = 0.5;
                pivotY = 1.0;
                transY = 12;
            }
        }

        this._window.set_pivot_point(pivotX, pivotY);
        this._window.scale_x = 0.95;
        this._window.scale_y = 0.95;
        this._window.translation_x = transX;
        this._window.translation_y = transY;

        this.ease({
            opacity: 255,
            duration: 180,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._window.ease({
            scale_x: 1.0,
            scale_y: 1.0,
            translation_x: 0,
            translation_y: 0,
            duration: 200,
            mode: !this._compactMode
                ? Clutter.AnimationMode.EASE_OUT_BACK
                : Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._searchEntry.grab_key_focus();
        this.emit('opened');
    }

    close(skipFocusRestore = false) {
        if (!this._isOpen)
            return;

        if (this._activeMenu) {
            this._activeMenu.close();
            this._activeMenu = null;
        }

        if (this._searchDebounceId) {
            GLib.source_remove(this._searchDebounceId);
            this._searchDebounceId = 0;
        }
        this._isOpen = false;
        this.reactive = false;
        this._backdrop.reactive = false;

        // Restore previous keyboard focus
        const isArreraSpotOpening = skipFocusRestore || !!this._extension?._arreraSpot?.isOpen;
        if (!isArreraSpotOpening) {
            if (this._prevKeyFocus && !this._prevKeyFocus.is_finalized?.()) {
                try {
                    this._prevKeyFocus.grab_key_focus();
                } catch (_e) {
                    // Previous focus actor may have been destroyed
                }
            } else {
                global.stage.set_key_focus(null);
            }
        }
        this._prevKeyFocus = null;

        this.ease({
            opacity: 0,
            duration: 150,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                if (!this._isOpen) {
                    this.visible = false;
                    this._window.translation_y = 0;
                    this.emit('closed');
                }
            },
        });

        if (this._compactMode) {
            this._window.ease({
                scale_x: 0.96,
                scale_y: 0.96,
                translation_y: 8,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_IN_QUAD,
            });
        } else {
            this._window.ease({
                scale_x: 0.95,
                scale_y: 0.95,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    toggle() {
        if (this._isOpen)
            this.close();
        else
            this.open();
    }

    vfunc_key_press_event(event) {
        const symbol = event.get_key_symbol();

        if (symbol === Clutter.KEY_Escape) {
            if (this._searchEntry.get_text().length > 0)
                this._searchEntry.set_text('');
            else
                this.close();
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Super_L || symbol === Clutter.KEY_Super_R) {
            this.close();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    destroy() {
        if (this._searchDebounceId) {
            GLib.source_remove(this._searchDebounceId);
            this._searchDebounceId = 0;
        }
        if (this._activeMenu) {
            try { this._activeMenu.close(); } catch (_e) {}
            this._activeMenu = null;
        }
        this._isOpen = false;
        this._prevKeyFocus = null;
        this.remove_all_transitions();
        this._window?.remove_all_transitions();

        this._disconnectPanelMenus();
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this._extension?.settings?.disconnectObject?.(this);

        if (this._interfaceSettings) {
            this._interfaceSettings.disconnectObject(this);
            this._interfaceSettings = null;
        }
        this._appSystem.disconnectObject(this);
        if (Main.uiGroup.contains(this))
            Main.uiGroup.remove_child(this);
        super.destroy();
    }
});
