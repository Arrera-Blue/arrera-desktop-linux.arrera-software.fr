/* dock.js
 *
 * Arrera Dock - Modern desktop dock replacing native GNOME overview dash
 * Distribution Arrera Blue
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import GnomeDesktop from 'gi://GnomeDesktop?version=4.0';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import { AppMenu } from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as OverviewControls from 'resource:///org/gnome/shell/ui/overviewControls.js';

export const SIZES = {
    small: {
        iconSize: 28,
        dockHeight: 46,
    },
    medium: {
        iconSize: 36,
        dockHeight: 56,
    },
    large: {
        iconSize: 48,
        dockHeight: 72,
    },
};

const DEFAULT_ICON_SIZE = SIZES.medium.iconSize;
const DOCK_HEIGHT = SIZES.medium.dockHeight;

/**
 * DockAppIcon represents an individual application launcher inside Arrera Dock.
 * Inherits from Dash.DashIcon to reuse AppMenu, icon texture, and DND logic.
 */
export const DockAppIcon = GObject.registerClass(
    class DockAppIcon extends Dash.DashIcon {
        _init(app, iconSize = DEFAULT_ICON_SIZE, dock = null) {
            super._init(app);

            this._dock = dock;
            this._iconSize = iconSize;
            this.icon.setIconSize(iconSize);
            this.label_actor = null;

            // Remove overview-tile and overview-icon to prevent GNOME Shell's overview focus ring and padding from applying
            this.remove_style_class_name('overview-tile');
            if (this.icon) {
                this.icon.remove_style_class_name('overview-icon');
                this.icon.remove_style_class_name('overview-icon-with-label');
            }

            this.add_style_class_name('dock-app-icon');
            this._tooltip = null;
            const sizeName = this._dock?._sizeName || (iconSize <= 28 ? 'small' : (iconSize >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);

            // Unparent _dot from _iconContainer so it is not superimposed on top of the icon texture
            if (this._dot && this._iconContainer && this._dot.get_parent() === this._iconContainer) {
                this._iconContainer.remove_child(this._dot);
            }

            // Create dedicated BoxLayout container for clean, adjacent layout of icon and indicator
            this._contentBox = new St.BoxLayout({
                style_class: 'dock-app-icon-content',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: true,
                y_expand: true,
            });
            this.set_child(this._contentBox);

            this.updatePositionStyle(this._dock?._position || 'bottom');

            this.set_x_expand(false);
            this.set_y_expand(false);
            if (this._iconContainer) {
                this._iconContainer.set_x_expand(false);
                this._iconContainer.set_y_expand(false);
            }
            if (this._dot) {
                this._dot.set_x_expand(false);
                this._dot.set_y_expand(false);
                this._dot.show();
            }
            if (this.icon) {
                this.icon.set_x_expand(false);
                this.icon.set_y_expand(false);
                if (this.icon._box) {
                    this.icon._box.set_x_expand(false);
                    this.icon._box.set_y_expand(false);
                }
            }

            this._updateRunningStyle();

            this.connect('notify::hover', () => {
                if (this.hover && (!this._menu || !this._menu.isOpen)) {
                    this._showTooltip();
                } else {
                    this._hideTooltip();
                }
            });

            // Hide tooltip when context menu opens & notify dock for autohide
            this.connect('menu-state-changed', (_actor, opened) => {
                if (opened) {
                    this._hideTooltip();
                    const appMenu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
                    if (appMenu?.isOpen)
                        appMenu.close();
                }
                this._dock?._onMenuStateChanged?.(opened);
            });

            // Geste natif moderne GNOME 50 pour le clic droit
            const rightClickGesture = new Clutter.ClickGesture({
                required_button: Clutter.BUTTON_SECONDARY,
                recognize_on_press: true,
            });
            rightClickGesture.connect('recognize', () => {
                this.popupMenu();
            });
            this.add_action(rightClickGesture);

            this.connect('scroll-event', (_actor, event) => {
                return this._dock?._onIconsScroll?.(event) ?? Clutter.EVENT_PROPAGATE;
            });

            this.connect('notify::stage', () => {
                this._updateDotStyle();
            });

            this.connect('destroy', () => {
                this._onDestroy();
            });
        }

        vfunc_clicked(button) {
            // Seul le clic gauche active l'application ; le clic droit est géré par rightClickGesture
            if (button === Clutter.BUTTON_PRIMARY)
                this.activate(button);
        }

        setIconSize(size) {
            this._iconSize = size;
            this.icon.setIconSize(size);
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
            this._updateDotStyle();
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;

            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {
                // Already destroyed or disposed by parent during shutdown
            } finally {
                this._tooltip = null;
            }
        }

        _updateRunningStyle() {
            if (!this._dot || !this.app)
                return;

            const isRunning = this.app.state !== Shell.AppState.STOPPED;
            this._dot.opacity = isRunning ? 255 : 0;
            if (isRunning)
                this.add_style_pseudo_class('running');
            else
                this.remove_style_pseudo_class('running');
        }

        _updateDotStyle() {
            if (!this._dot)
                return;

            this._dot.translation_x = 0;
            this._dot.translation_y = 0;
            this._dot.x_align = Clutter.ActorAlign.CENTER;
            this._dot.y_align = Clutter.ActorAlign.CENTER;
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (this._contentBox) {
                this._contentBox.remove_all_children();

                const isVertical = position === 'bottom';
                if ('orientation' in this._contentBox) {
                    this._contentBox.orientation = isVertical
                        ? Clutter.Orientation.VERTICAL
                        : Clutter.Orientation.HORIZONTAL;
                } else if ('is_vertical' in this._contentBox) {
                    this._contentBox.is_vertical = isVertical;
                } else {
                    this._contentBox.vertical = isVertical;
                }

                if (position === 'left') {
                    this.set_pivot_point(0.0, 0.5);
                    this._popupMenuSide = St.Side.LEFT;
                    this._contentBox.spacing = 3;
                    if (this._dot) {
                        this._dot.x_align = Clutter.ActorAlign.CENTER;
                        this._dot.y_align = Clutter.ActorAlign.CENTER;
                        this._contentBox.add_child(this._dot);
                    }
                    if (this._iconContainer)
                        this._contentBox.add_child(this._iconContainer);
                } else if (position === 'right') {
                    this.set_pivot_point(1.0, 0.5);
                    this._popupMenuSide = St.Side.RIGHT;
                    this._contentBox.spacing = 3;
                    if (this._iconContainer)
                        this._contentBox.add_child(this._iconContainer);
                    if (this._dot) {
                        this._dot.x_align = Clutter.ActorAlign.CENTER;
                        this._dot.y_align = Clutter.ActorAlign.CENTER;
                        this._contentBox.add_child(this._dot);
                    }
                } else {
                    this.set_pivot_point(0.5, 1.0);
                    this._popupMenuSide = St.Side.BOTTOM;
                    this._contentBox.spacing = 2;
                    if (this._iconContainer)
                        this._contentBox.add_child(this._iconContainer);
                    if (this._dot) {
                        this._dot.x_align = Clutter.ActorAlign.CENTER;
                        this._dot.y_align = Clutter.ActorAlign.CENTER;
                        this._contentBox.add_child(this._dot);
                    }
                }
            }

            this._updateDotStyle();

            if (this._menu) {
                this._menu.destroy();
                this._menu = null;
            }
        }

        popupMenu() {
            this._hideTooltip();
            this.setForcedHighlight(true);

            if (!this._menu) {
                this._menu = new AppMenu(this, this._popupMenuSide, {
                    favoritesSection: true,
                    showSingleWindows: true,
                });
                this._menu.setApp(this.app);

                const origUpdateFavoriteItem = this._menu._updateFavoriteItem.bind(this._menu);
                this._menu._updateFavoriteItem = () => {
                    origUpdateFavoriteItem();
                    if (this._menu?._toggleFavoriteItem?.visible) {
                        const isFav = this._dock?._appFavorites?.isFavorite(this.app.get_id());
                        this._menu._toggleFavoriteItem.label.text = isFav
                            ? 'Détacher du dock'
                            : 'Épingler au dock';
                    }
                };

                this._menu.connect('open-state-changed', (_menu, isPoppedUp) => {
                    if (!isPoppedUp)
                        this._onMenuPoppedDown();
                });
                Main.overview.connectObject('hiding',
                    () => this._menu?.close(), this);

                Main.uiGroup.add_child(this._menu.actor);
                this._menuManager.addMenu(this._menu);
            }

            this._menu._updateFavoriteItem?.();
            this.emit('menu-state-changed', true);

            this._menu.open(BoxPointer.PopupAnimation.FULL);
            this.emit('sync-tooltip');

            return false;
        }

        _showTooltip() {
            if (!this.get_stage() || !this.app)
                return;

            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: this.app.get_name(),
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this.updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        activate(button) {
            if (button === Clutter.BUTTON_SECONDARY) {
                this.popupMenu();
                return;
            }

            this._hideTooltip();

            const appMenu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
            if (appMenu?.isOpen)
                appMenu.close();

            const event = Clutter.get_current_event();
            const modifiers = event ? event.get_state() : 0;
            const isMiddleButton = button && button === Clutter.BUTTON_MIDDLE;
            const isCtrlPressed = (modifiers & Clutter.ModifierType.CONTROL_MASK) !== 0;
            const openNewWindow = this.app.can_open_new_window() &&
                this.app.state === Shell.AppState.RUNNING &&
                (isCtrlPressed || isMiddleButton);

            if (openNewWindow) {
                this.animateLaunch();
                this.app.open_new_window(-1);
                if (Main.overview.visible)
                    Main.overview.hide();
                return;
            }

            if (this.app.state === Shell.AppState.STOPPED) {
                this.animateLaunch();
                this.app.activate();
                if (Main.overview.visible)
                    Main.overview.hide();
                return;
            }

            // App is already running: smart toggle / minimize / focus
            const windows = this.app.get_windows() || [];
            const currentWorkspace = global.workspace_manager.get_active_workspace();
            const activeWindow = global.display.focus_window;

            if (windows.length > 0) {
                const hasFocusedWindow = activeWindow && windows.includes(activeWindow) &&
                    (activeWindow.is_on_all_workspaces?.() || activeWindow.located_on_workspace(currentWorkspace));

                if (hasFocusedWindow) {
                    if (windows.length === 1) {
                        if (activeWindow.can_minimize?.())
                            activeWindow.minimize();
                    } else {
                        const currentIdx = windows.indexOf(activeWindow);
                        const nextIdx = (currentIdx + 1) % windows.length;
                        const nextWin = windows[nextIdx];
                        if (nextWin.minimized)
                            nextWin.unminimize();
                        nextWin.activate(global.get_current_time());
                    }
                } else {
                    const workspaceWindows = windows.filter(w => w.is_on_all_workspaces?.() || w.located_on_workspace(currentWorkspace));
                    const winToActivate = workspaceWindows[0] || windows[0];
                    if (winToActivate.minimized)
                        winToActivate.unminimize();
                    winToActivate.activate(global.get_current_time());
                }
            } else {
                this.app.activate();
            }

            if (Main.overview.visible)
                Main.overview.hide();
        }

        updateActiveState(focusWindow) {
            if (!this.app || !this._dot)
                return;

            const isRunning = this.app.state !== Shell.AppState.STOPPED;
            this._dot.opacity = isRunning ? 255 : 0;

            if (!isRunning) {
                this.remove_style_pseudo_class('running');
                this.remove_style_pseudo_class('focused');
                this._dot.remove_style_class_name('focused');
                return;
            }

            this.add_style_pseudo_class('running');

            const windows = this.app.get_windows() || [];
            const isFocused = focusWindow && windows.includes(focusWindow);

            if (isFocused) {
                this._dot.add_style_class_name('focused');
                this.add_style_pseudo_class('focused');
            } else {
                this._dot.remove_style_class_name('focused');
                this.remove_style_pseudo_class('focused');
            }

            this._updateDotStyle();
        }

        _onDestroy() {
            this._cleanupTooltip();
            if (this._menu) {
                try {
                    this._menu.close();
                    if (Main.uiGroup.contains(this._menu.actor))
                        Main.uiGroup.remove_child(this._menu.actor);
                    this._menu.destroy();
                } catch (_e) {
                } finally {
                    this._menu = null;
                    this._menuManager = null;
                }
            }
            Main.overview.disconnectObject?.(this);
        }

        destroy() {
            this._onDestroy();
            super.destroy();
        }
    });

/**
 * ShowAppsButton triggers GNOME Shell's application grid overview
 * and stays in sync with overview state.
 */
export const ShowAppsButton = GObject.registerClass(
    class ShowAppsButton extends St.Button {
        _init(dock, iconSize = DEFAULT_ICON_SIZE) {
            super._init({
                style_class: 'dock-item show-apps-button',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._dock = dock;
            this._iconSize = iconSize;
            this._icon = this._createIcon(iconSize);
            this.set_child(this._icon);
            this._tooltip = null;
            this.updatePositionStyle(this._dock?._position || 'bottom');

            this.connect('clicked', () => this._onClicked());
            this.connect('notify::hover', () => {
                if (this.hover)
                    this._showTooltip();
                else
                    this._hideTooltip();
            });

            this.connect('destroy', () => {
                this._cleanupTooltip();
                this._dock?._settings?.disconnectObject(this);
                Main.overview.disconnectObject(this);
                const controls = Main.overview._overview?._controls;
                if (controls?._stateAdjustment)
                    controls._stateAdjustment.disconnectObject(this);
            });

            if (this._dock?._settings) {
                this._dock._settings.connectObject(
                    'changed::replace-gnome-app-menu', () => this._updateState(),
                    this
                );
            }

            // Sync with overview state
            Main.overview.connectObject(
                'showing', () => this._updateState(),
                'hiding', () => this._updateState(),
                this
            );

            const controls = Main.overview._overview?._controls;
            if (controls?._stateAdjustment) {
                controls._stateAdjustment.connectObject(
                    'notify::value', () => this._updateState(),
                    this
                );
            }

            this._updateState();
        }

        _shouldUseDarkIcon() {
            if (this._dock?._islandMode)
                return false;
            const rawMode = this._dock?._settings?.get_string('theme-mode') || 'material-expressive';
            if (rawMode === 'white')
                return true;
            if (rawMode === 'material-expressive' || !['vanilla-gnome', 'black', 'white'].includes(rawMode)) {
                const isDarkScheme = this._dock?._interfaceSettings?.get_string('color-scheme') === 'prefer-dark';
                return !isDarkScheme;
            }
            return false;
        }

        _resolveIconFile() {
            const extPath = this._dock?._extension?.path;
            if (!extPath)
                return null;

            const useDark = this._shouldUseDarkIcon();
            const candidates = useDark
                ? [
                    `${extPath}/icons/application_gnome-dark.png`,
                    `${extPath}/icons/application_gnome.png`,
                ]
                : [
                    `${extPath}/icons/application_gnome.png`,
                ];

            for (const p of candidates) {
                const file = Gio.File.new_for_path(p);
                if (file.query_exists(null))
                    return file;
            }
            return null;
        }

        _createIcon(iconSize) {
            const file = this._resolveIconFile();
            if (file) {
                return new St.Icon({
                    gicon: new Gio.FileIcon({ file }),
                    icon_size: iconSize,
                    style_class: 'show-apps-icon',
                });
            }

            return new St.Icon({
                icon_name: 'view-app-grid-symbolic',
                icon_size: iconSize,
                style_class: 'show-apps-icon',
            });
        }

        updateIcon() {
            if (!this._icon)
                return;
            const file = this._resolveIconFile();
            if (file) {
                this._icon.icon_name = null;
                this._icon.gicon = new Gio.FileIcon({ file });
            } else {
                this._icon.gicon = null;
                this._icon.icon_name = 'view-app-grid-symbolic';
            }
        }

        setIconSize(size) {
            this._iconSize = size;
            if (this._icon)
                this._icon.icon_size = size;
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;

            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {
                // Already destroyed or disposed by parent during shutdown
            } finally {
                this._tooltip = null;
            }
        }

        _onClicked() {
            this._hideTooltip();

            const replaceGnome = this._dock?._settings?.get_boolean('replace-gnome-app-menu') ?? true;
            if (replaceGnome) {
                // Si l'extension Arrera App Menu est active, l'ouvrir / fermer
                const appLauncher = this._dock?._extension?.appLauncher;
                if (appLauncher && typeof appLauncher.toggle === 'function') {
                    appLauncher.toggle();
                    return;
                }

                const appMenu = globalThis.arreraAppMenu || Main.extensionManager?.lookup('app-menu@linux.arrera-software.fr')?.stateObj;
                if (appMenu && typeof appMenu.toggle === 'function') {
                    appMenu.toggle();
                    return;
                }
            }

            // Comportement standard GNOME : basculer l'aperçu GNOME Shell vers la grille d'applications
            const controls = Main.overview._overview?._controls;
            if (Main.overview.visible) {
                if (controls && Math.round(controls._stateAdjustment.value) === OverviewControls.ControlsState.APP_GRID) {
                    Main.overview.hide();
                } else if (controls) {
                    controls._stateAdjustment.ease(OverviewControls.ControlsState.APP_GRID);
                } else {
                    Main.overview.hide();
                }
            } else {
                Main.overview.show(OverviewControls.ControlsState.APP_GRID);
            }
        }

        _updateState() {
            const replaceGnome = this._dock?._settings?.get_boolean('replace-gnome-app-menu') ?? true;
            if (replaceGnome) {
                const appLauncher = this._dock?._extension?.appLauncher || globalThis.arreraAppMenu;
                if (appLauncher?.isOpen) {
                    this.add_style_pseudo_class('checked');
                    return;
                }
            }

            const controls = Main.overview._overview?._controls;
            const isAppGrid = Main.overview.visible &&
                controls &&
                Math.round(controls._stateAdjustment.value) === OverviewControls.ControlsState.APP_GRID;

            if (isAppGrid)
                this.add_style_pseudo_class('checked');
            else
                this.remove_style_pseudo_class('checked');
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (position === 'left') {
                this.set_pivot_point(0.0, 0.5);
            } else if (position === 'right') {
                this.set_pivot_point(1.0, 0.5);
            } else {
                this.set_pivot_point(0.5, 1.0);
            }
        }

        _showTooltip() {
            if (!this.get_stage())
                return;

            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: _('Applications'),
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this.updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        destroy() {
            this._cleanupTooltip();
            super.destroy();
        }
    });

/**
 * Safely retrieves GSettings for Arrera Top Bar (org.gnome.shell.extensions.top-bar).
 * Checks the default schema source, extension directory, and ExtensionManager.
 */
export function getTopbarSettings(extension) {
    if (extension?.getSettings) {
        try {
            const s = extension.getSettings();
            if (s?.settings_schema?.has_key('launch-custom-app'))
                return s;
        } catch (_e) {}
    }
    const schemaId = 'org.gnome.shell.extensions.top-bar';
    try {
        const schemaSource = Gio.SettingsSchemaSource.get_default();
        if (schemaSource && schemaSource.lookup(schemaId, true)) {
            return new Gio.Settings({ schema_id: schemaId });
        }
    } catch (_e) {}

    const candidatePaths = [
        GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-shell', 'extensions', 'top-bar@linux.arrera-software.fr', 'schemas']),
        '/usr/share/gnome-shell/extensions/top-bar@linux.arrera-software.fr/schemas',
        '/usr/local/share/gnome-shell/extensions/top-bar@linux.arrera-software.fr/schemas',
    ];

    for (const p of candidatePaths) {
        try {
            const dir = Gio.File.new_for_path(p);
            if (dir.query_exists(null)) {
                const schemaSource = Gio.SettingsSchemaSource.new_from_directory(
                    p,
                    Gio.SettingsSchemaSource.get_default(),
                    false
                );
                const schema = schemaSource.lookup(schemaId, true);
                if (schema) {
                    return new Gio.Settings({ settings_schema: schema });
                }
            }
        } catch (_e) {}
    }

    try {
        const topbarExt = Main.extensionManager?.lookup?.('top-bar@linux.arrera-software.fr');
        if (topbarExt?.getSettings) {
            return topbarExt.getSettings();
        }
    } catch (_e) {}

    return null;
}

/**
 * ActivitiesButton triggers GNOME Shell's Activities overview
 * or launches the custom application configured in Arrera Top Bar,
 * and displays the Arrera logo.
 */
export const ActivitiesButton = GObject.registerClass(
    class ActivitiesButton extends St.Button {
        _init(dock, iconSize = DEFAULT_ICON_SIZE) {
            super._init({
                style_class: 'dock-item dock-app-icon activities-button',
                reactive: true,
                can_focus: false,
                track_hover: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._dock = dock;
            this._settings = dock?._settings || dock?._extension?.getSettings?.();
            const showActivities = this._settings?.get_boolean('show-activities-button') ?? false;
            this.visible = showActivities;
            this._interfaceSettings = new Gio.Settings({
                schema_id: 'org.gnome.desktop.interface',
            });
            this._accentColorSignalId = this._interfaceSettings.connect(
                'changed::accent-color',
                () => this._updateLogoIcon()
            );

            if (this._settings) {
                this._logoColorSignalId = this._settings.connect(
                    'changed::logo-color',
                    () => this._updateLogoIcon()
                );
            }

            this._iconSize = iconSize;
            this._icon = new St.Icon({
                style_class: 'activities-icon',
                icon_size: iconSize,
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
            });
            this.set_child(this._icon);
            this._updateLogoIcon();

            this._tooltip = null;
            this.updatePositionStyle(this._dock?._position || 'bottom');

            this.connect('clicked', (_actor, button) => this._onClicked(button));
            this.connect('notify::hover', () => {
                if (this.hover)
                    this._showTooltip();
                else
                    this._hideTooltip();
            });

            this.connect('destroy', () => {
                this._onDestroy();
            });
        }

        _getLogoColorMode() {
            try {
                if (this._settings?.settings_schema?.has_key('logo-color'))
                    return this._settings.get_string('logo-color');
            } catch (e) {
                console.warn(`[ArreraDock] Erreur lors de la lecture de logo-color: ${e}`);
            }
            return 'colored';
        }

        _getAccentColor() {
            try {
                if (this._interfaceSettings?.settings_schema?.has_key('accent-color'))
                    return this._interfaceSettings.get_string('accent-color');
            } catch (e) {
                console.warn(`[ArreraDock] Erreur lors de la lecture de accent-color: ${e}`);
            }
            return 'blue';
        }

        _findLogoFile() {
            const extPath = this._dock?._extension?.path;
            if (!extPath)
                return null;

            const logoColorMode = this._getLogoColorMode();

            let iconName;
            if (logoColorMode === 'white') {
                iconName = 'arrera-logo-white.svg';
            } else if (logoColorMode === 'black') {
                iconName = 'arrera-logo-black.svg';
            } else {
                // Mode 'colored' (par défaut) : suit la couleur d'accentuation de GNOME
                const accentColor = this._getAccentColor();
                const ACCENT_ICON_MAP = {
                    'blue': 'arrera-logo-blue.svg',
                    'teal': 'arrera-logo-turquoise.svg',
                    'turquoise': 'arrera-logo-turquoise.svg',
                    'green': 'arrera-logo-green.svg',
                    'yellow': 'arrera-logo-yellow.svg',
                    'orange': 'arrera-logo-orange.svg',
                    'red': 'arrera-logo-red.svg',
                    'pink': 'arrera-logo-pink.svg',
                    'purple': 'arrera-logo-purple.svg',
                    'slate': 'arrera-logo-slate.svg',
                };
                iconName = ACCENT_ICON_MAP[accentColor] || `arrera-logo-${accentColor}.svg`;
            }

            const candidates = [
                `icons/${iconName}`,
                `icone/${iconName}`,
                'icons/arrera-logo-blue.svg',
                'icone/arrera-logo-blue.svg',
                'icons/arrera-logo.svg',
                'icons/arrera-logo.png',
                'icons/logo.svg',
                'icons/logo.png',
            ];

            for (const relPath of candidates) {
                const file = Gio.File.new_for_path(`${extPath}/${relPath}`);
                if (file.query_exists(null))
                    return file;
            }

            return null;
        }

        _updateLogoIcon() {
            if (!this._icon)
                return;

            const logoFile = this._findLogoFile();
            if (logoFile) {
                this._icon.icon_name = null;
                this._icon.gicon = new Gio.FileIcon({ file: logoFile });
            } else {
                this._icon.icon_name = null;
                this._icon.gicon = new Gio.ThemedIcon({
                    names: [
                        'focus-windows-symbolic',
                        'view-grid-symbolic',
                        'view-app-grid-symbolic',
                        'view-activities-symbolic',
                    ],
                });
            }
        }

        setIconSize(size) {
            this._iconSize = size;
            if (this._icon)
                this._icon.icon_size = size;
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;

            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {
                // Already destroyed or disposed by parent during shutdown
            } finally {
                this._tooltip = null;
            }
        }

        _onDestroy() {
            this._cleanupTooltip();

            if (this._interfaceSettings) {
                if (this._accentColorSignalId) {
                    this._interfaceSettings.disconnect(this._accentColorSignalId);
                    this._accentColorSignalId = null;
                }
                this._interfaceSettings = null;
            }

            if (this._settings) {
                if (this._logoColorSignalId) {
                    this._settings.disconnect(this._logoColorSignalId);
                    this._logoColorSignalId = null;
                }
                this._settings = null;
            }
        }

        destroy() {
            this._onDestroy();
            super.destroy();
        }

        _getTopbarSettings() {
            return this._dock?._getTopbarSettings?.() ?? null;
        }

        _shouldLaunchCustomApp() {
            const topbarSettings = this._getTopbarSettings();
            if (!topbarSettings?.settings_schema?.has_key('launch-custom-app'))
                return false;
            if (!topbarSettings.get_boolean('launch-custom-app'))
                return false;
            const appId = this._getCustomAppId();
            return appId.trim().length > 0;
        }

        _getCustomAppId() {
            try {
                const topbarSettings = this._getTopbarSettings();
                if (topbarSettings?.settings_schema?.has_key('custom-app-id'))
                    return topbarSettings.get_string('custom-app-id');
            } catch (e) {
                console.warn(`[ArreraDock] Erreur lors de la lecture de custom-app-id: ${e}`);
            }
            return '';
        }

        _launchCustomApp() {
            let appId = this._getCustomAppId().trim();
            if (!appId)
                return;

            if (appId === 'overview' || appId === 'activities') {
                if (Main.overview.shouldToggleByCornerOrButton?.() ?? true)
                    Main.overview.toggle();
                return;
            }

            // Fermer l'Overview si elle est actuellement ouverte
            if (Main.overview.visible)
                Main.overview.hide();

            const appSystem = Shell.AppSystem.get_default();
            let app = appSystem?.lookup_app(appId);
            if (!app && !appId.endsWith('.desktop'))
                app = appSystem?.lookup_app(`${appId}.desktop`);

            if (app) {
                try {
                    app.activate();
                    return;
                } catch (err) {
                    console.warn(`[ArreraDock] Échec de l'activation via app.activate(), tentative de lancement: ${err}`);
                    app.get_app_info()?.launch([], null);
                    return;
                }
            }

            console.warn(`[ArreraDock] Application .desktop introuvable pour "${appId}"`);
        }

        _onClicked(button) {
            this._hideTooltip();
            if (button === Clutter.BUTTON_MIDDLE) {
                if (Main.overview.shouldToggleByCornerOrButton?.() ?? true)
                    Main.overview.toggle();
                return;
            }

            if (this._shouldLaunchCustomApp()) {
                this._launchCustomApp();
            } else {
                const topbarSettings = this._getTopbarSettings();
                const wantsCustomApp = topbarSettings?.get_boolean('launch-custom-app') ?? false;
                const appId = this._getCustomAppId().trim();
                if (wantsCustomApp && !appId) {
                    try {
                        Main.notify(
                            _('Arrera'),
                            _('Lancement d’application activé mais aucune application configurée dans la Top Bar (option 15).')
                        );
                    } catch (_e) {}
                }
                if (Main.overview.shouldToggleByCornerOrButton?.() ?? true)
                    Main.overview.toggle();
            }
        }

        vfunc_key_release_event(event) {
            const symbol = event.get_key_symbol();
            if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_space) {
                if (this._shouldLaunchCustomApp()) {
                    this._launchCustomApp();
                    return Clutter.EVENT_STOP;
                } else if (Main.overview.shouldToggleByCornerOrButton?.() ?? true) {
                    Main.overview.toggle();
                    return Clutter.EVENT_STOP;
                }
            }
            return Clutter.EVENT_PROPAGATE;
        }

        _getTooltipText() {
            if (this._shouldLaunchCustomApp()) {
                const appId = this._getCustomAppId().trim();
                if (appId === 'overview' || appId === 'activities')
                    return _('Activities');
                const appSystem = Shell.AppSystem.get_default();
                let app = appSystem?.lookup_app(appId);
                if (!app && !appId.endsWith('.desktop'))
                    app = appSystem?.lookup_app(`${appId}.desktop`);
                if (app)
                    return app.get_name() || appId;
                return appId || _('Activities');
            }
            return _('Activities');
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (position === 'left') {
                this.set_pivot_point(0.0, 0.5);
            } else if (position === 'right') {
                this.set_pivot_point(1.0, 0.5);
            } else {
                this.set_pivot_point(0.5, 1.0);
            }
        }

        _showTooltip() {
            if (!this.get_stage())
                return;

            const text = this._getTooltipText();
            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: text,
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            } else {
                this._tooltip.text = text;
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this.updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        handleDragOver(source, _actor, _x, _y, _time) {
            if (Main.overview.shouldToggleByCornerOrButton?.() ?? true) {
                Main.overview.show();
            }
            return DND.DragMotionResult.CONTINUE;
        }
    }
);

/**
 * DockNativeActivitiesButton displays the GNOME Shell Activities icon
 * and toggles the Overview. Displayed in the dock when Arrera Top Bar has
 * 'launch-custom-app' AND 'keep-activities-button' enabled.
 */
export const DockNativeActivitiesButton = GObject.registerClass(
    class DockNativeActivitiesButton extends St.Button {
        _init(dock, iconSize = DEFAULT_ICON_SIZE) {
            super._init({
                style_class: 'dock-item dock-app-icon activities-button native-activities-button',
                reactive: true,
                can_focus: false,
                track_hover: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._dock = dock;
            this._iconSize = iconSize;
            this._icon = new St.Icon({
                style_class: 'activities-icon',
                gicon: new Gio.ThemedIcon({
                    names: [
                        'focus-windows-symbolic',
                        'view-grid-symbolic',
                        'view-app-grid-symbolic',
                        'view-activities-symbolic',
                    ],
                }),
                icon_size: iconSize,
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
            });
            this.set_child(this._icon);

            this._tooltip = null;
            this.updatePositionStyle(this._dock?._position || 'bottom');

            this.connect('clicked', () => this._onClicked());
            this.connect('notify::hover', () => {
                if (this.hover)
                    this._showTooltip();
                else
                    this._hideTooltip();
            });

            Main.overview.connectObject(
                'showing', () => this.add_style_pseudo_class('checked'),
                'hiding', () => this.remove_style_pseudo_class('checked'),
                this
            );

            this.connect('destroy', () => this._onDestroy());
        }

        setIconSize(size) {
            this._iconSize = size;
            if (this._icon)
                this._icon.icon_size = size;
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;

            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {
            } finally {
                this._tooltip = null;
            }
        }

        _onDestroy() {
            this._cleanupTooltip();
            Main.overview.disconnectObject?.(this);
        }

        destroy() {
            this._onDestroy();
            super.destroy();
        }

        _onClicked() {
            this._hideTooltip();
            if (Main.overview.shouldToggleByCornerOrButton?.() ?? true)
                Main.overview.toggle();
        }

        vfunc_key_release_event(event) {
            const symbol = event.get_key_symbol();
            if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_space) {
                if (Main.overview.shouldToggleByCornerOrButton?.() ?? true) {
                    Main.overview.toggle();
                    return Clutter.EVENT_STOP;
                }
            }
            return Clutter.EVENT_PROPAGATE;
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (position === 'left') {
                this.set_pivot_point(0.0, 0.5);
            } else if (position === 'right') {
                this.set_pivot_point(1.0, 0.5);
            } else {
                this.set_pivot_point(0.5, 1.0);
            }
        }

        _showTooltip() {
            if (!this.get_stage())
                return;

            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: _('Activities'),
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this.updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        handleDragOver(source, _actor, _x, _y, _time) {
            if (Main.overview.shouldToggleByCornerOrButton?.() ?? true) {
                Main.overview.show();
            }
            return DND.DragMotionResult.CONTINUE;
        }
    }
);

/**
 * DockClockTile represents a compact vertical clock widget ("HH" over "MM")
 * for vertical dock orientations (Design 3).
 * It opens GNOME Shell's calendar menu on click and displays localized date on hover.
 */
export const DockClockTile = GObject.registerClass(
    class DockClockTile extends St.Button {
        _init(dock, iconSize = DEFAULT_ICON_SIZE) {
            super._init({
                style_class: 'dock-item dock-clock-tile',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._dock = dock;
            this._iconSize = iconSize;
            this._tooltip = null;

            // Inner vertical layout for stacked hours and minutes
            this._container = new St.BoxLayout({
                style_class: 'dock-clock-tile-content',
                orientation: Clutter.Orientation.VERTICAL,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._hourLabel = new St.Label({
                style_class: 'clock-tile-hour',
                text: '00',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._minuteLabel = new St.Label({
                style_class: 'clock-tile-minute',
                text: '00',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._container.add_child(this._hourLabel);
            this._container.add_child(this._minuteLabel);
            this.set_child(this._container);

            this.updatePositionStyle(this._dock?._position || 'bottom');
            this.setIconSize(iconSize);

            // Interface settings for 12h/24h format
            this._interfaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
            this._interfaceSettings.connectObject('changed::clock-format', () => this._updateClock(), this);

            // Wall clock for synchronizing time
            this._wallClock = new GnomeDesktop.WallClock();
            this._wallClock.connectObject('notify::clock', () => this._updateClock(), this);
            this._updateClock();

            // Connect to GNOME Shell date menu
            this._connectDateMenu();

            this.connect('clicked', () => this._onClicked());
            this.connect('notify::hover', () => {
                if (this.hover)
                    this._showTooltip();
                else
                    this._hideTooltip();
            });

            this.connect('destroy', () => {
                this._cleanupTooltip();
                if (this._interfaceSettings) {
                    this._interfaceSettings.disconnectObject(this);
                    this._interfaceSettings = null;
                }
                if (this._wallClock) {
                    this._wallClock.disconnectObject(this);
                    this._wallClock = null;
                }
                const dm = Main.panel?.statusArea?.dateMenu;
                if (dm?.menu) {
                    dm.menu.disconnectObject(this);
                    if (dm.menu.sourceActor === this)
                        dm.menu.sourceActor = dm;
                }
            });
        }

        _connectDateMenu() {
            const dm = Main.panel?.statusArea?.dateMenu;
            if (dm?.menu) {
                dm.menu.connectObject(
                    'open-state-changed', (_m, open) => {
                        if (open)
                            this.add_style_pseudo_class('checked');
                        else
                            this.remove_style_pseudo_class('checked');
                    },
                    this
                );
            }
        }

        _updateClock() {
            const now = GLib.DateTime.new_now_local();
            const format = this._interfaceSettings?.get_string('clock-format') || '24h';
            const is12h = format === '12h';

            const hourStr = is12h ? now.format('%I') : now.format('%H');
            const minuteStr = now.format('%M');

            if (this._hourLabel)
                this._hourLabel.text = hourStr || '00';
            if (this._minuteLabel)
                this._minuteLabel.text = minuteStr || '00';

            if (this._tooltip && this._tooltip.visible)
                this._tooltip.text = this._getFormattedDate();
        }

        _getFormattedDate() {
            const now = GLib.DateTime.new_now_local();
            const dateStr = now.format('%A %e %B %Y') || now.format('%x');
            return dateStr ? (dateStr.charAt(0).toUpperCase() + dateStr.slice(1)) : '';
        }

        _onClicked() {
            this._hideTooltip();
            this._dock?._trayFlyout?.close?.();
            const dm = Main.panel?.statusArea?.dateMenu;
            if (!dm?.menu)
                return;

            const isVertical = this._dock?._position === 'left' || this._dock?._position === 'right';
            if (isVertical) {
                dm.menu.sourceActor = this;
                this._dock?._updateMenuSide(dm.menu, this._dock._position);
            } else {
                dm.menu.sourceActor = dm;
                this._dock?._updateMenuSide(dm.menu, this._dock?._position || 'bottom');
            }

            dm.menu.toggle();
        }

        setIconSize(size) {
            this._iconSize = size;
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (position === 'left') {
                this.set_pivot_point(0.0, 0.5);
            } else if (position === 'right') {
                this.set_pivot_point(1.0, 0.5);
            } else {
                this.set_pivot_point(0.5, 1.0);
            }
        }

        _showTooltip() {
            if (!this.get_stage())
                return;

            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: this._getFormattedDate(),
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            } else {
                this._tooltip.text = this._getFormattedDate();
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this.updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;

            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {
                // Ignore
            } finally {
                this._tooltip = null;
            }
        }
    }
);

/**
 * DockQuickSettingsTile represents a compact square Quick Settings tile
 * for vertical dock orientations (Design 3).
 * It opens GNOME Shell's Quick Settings menu on click and displays localized tooltip on hover.
 */
export const DockQuickSettingsTile = GObject.registerClass(
    class DockQuickSettingsTile extends St.Button {
        _init(dock, iconSize = DEFAULT_ICON_SIZE) {
            super._init({
                style_class: 'dock-item dock-quick-settings-tile',
                reactive: true,
                can_focus: true,
                track_hover: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._dock = dock;
            this._iconSize = iconSize;
            this._tooltip = null;

            this._icon = new St.Icon({
                style_class: 'dock-quick-settings-icon',
                icon_name: 'preferences-system-symbolic',
                icon_size: Math.round(iconSize * 0.58),
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this.set_child(this._icon);

            this.updatePositionStyle(this._dock?._position || 'bottom');
            this.setIconSize(iconSize);

            this._connectQuickSettingsMenu();

            this.connect('clicked', () => this._onClicked());
            this.connect('notify::hover', () => {
                if (this.hover)
                    this._showTooltip();
                else
                    this._hideTooltip();
            });

            this.connect('destroy', () => {
                this._cleanupTooltip();
                const qs = Main.panel?.statusArea?.quickSettings;
                if (qs?.menu) {
                    qs.menu.disconnectObject(this);
                    if (qs.menu.sourceActor === this)
                        qs.menu.sourceActor = qs;
                }
            });
        }

        _connectQuickSettingsMenu() {
            const qs = Main.panel?.statusArea?.quickSettings;
            if (qs?.menu) {
                qs.menu.connectObject(
                    'open-state-changed', (_m, open) => {
                        if (open)
                            this.add_style_pseudo_class('checked');
                        else
                            this.remove_style_pseudo_class('checked');
                    },
                    this
                );
            }
        }

        _onClicked() {
            this._hideTooltip();
            this._dock?._trayFlyout?.close?.();
            const qs = Main.panel?.statusArea?.quickSettings;
            if (!qs?.menu)
                return;

            const isVertical = this._dock?._position === 'left' || this._dock?._position === 'right';
            if (isVertical) {
                qs.menu.sourceActor = this;
                this._dock?._updateMenuSide(qs.menu, this._dock._position);
            } else {
                qs.menu.sourceActor = qs;
                this._dock?._updateMenuSide(qs.menu, this._dock?._position || 'bottom');
            }

            qs.menu.toggle();
        }

        setIconSize(size) {
            this._iconSize = size;
            if (this._icon)
                this._icon.icon_size = Math.round(size * 0.58);
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (position === 'left') {
                this.set_pivot_point(0.0, 0.5);
            } else if (position === 'right') {
                this.set_pivot_point(1.0, 0.5);
            } else {
                this.set_pivot_point(0.5, 1.0);
            }
        }

        _showTooltip() {
            if (!this.get_stage())
                return;

            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: _('Quick Settings') || 'Paramètres rapides',
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this.updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;

            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {
                // Ignore
            } finally {
                this._tooltip = null;
            }
        }
    }
);

/**
 * Bouton flèche dans le dock (systray overflow) permettant d'ouvrir le popover
 * des applications en arrière-plan (AppIndicator et GPaste).
 */
export const DockTrayArrowButton = GObject.registerClass(
    class DockTrayArrowButton extends St.Button {
        _init(dock, iconSize = DEFAULT_ICON_SIZE) {
            super._init({
                style_class: 'dock-item dock-tray-arrow-button',
                reactive: true,
                can_focus: false,
                track_hover: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            this._dock = dock;
            this._iconSize = iconSize;
            this._icon = new St.Icon({
                icon_name: this._getIconName(dock?._position || 'bottom'),
                icon_size: Math.round(iconSize * 0.58),
                style_class: 'tray-arrow-icon',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });
            this.set_child(this._icon);

            this.updatePositionStyle(this._dock?._position || 'bottom');
            this.setIconSize(iconSize);

            this.connect('clicked', () => {
                this._dock?._toggleTrayFlyout?.();
            });

            this._tooltip = null;
            this.connect('notify::hover', () => {
                if (this.hover)
                    this._showTooltip();
                else
                    this._hideTooltip();
            });

            this.connect('destroy', () => {
                this._cleanupTooltip();
            });
        }

        _getIconName(position) {
            if (position === 'left')
                return 'pan-end-symbolic';
            if (position === 'right')
                return 'pan-start-symbolic';
            return 'pan-up-symbolic';
        }

        updatePositionStyle(position) {
            for (const p of ['bottom', 'left', 'right'])
                this.remove_style_class_name(`position-${p}`);
            this.add_style_class_name(`position-${position}`);

            if (this._icon)
                this._icon.icon_name = this._getIconName(position);

            if (position === 'left') {
                this.set_pivot_point(0.0, 0.5);
            } else if (position === 'right') {
                this.set_pivot_point(1.0, 0.5);
            } else {
                this.set_pivot_point(0.5, 1.0);
            }
        }

        setIconSize(size) {
            this._iconSize = size;
            if (this._icon)
                this._icon.icon_size = Math.round(size * 0.58);
            for (const s of ['small', 'medium', 'large'])
                this.remove_style_class_name(`size-${s}`);
            const sizeName = this._dock?._sizeName || (size <= 28 ? 'small' : (size >= 48 ? 'large' : 'medium'));
            this.add_style_class_name(`size-${sizeName}`);
        }

        _showTooltip() {
            if (!this.get_stage())
                return;

            if (!this._tooltip) {
                this._tooltip = new St.Label({
                    style_class: 'dock-tooltip',
                    text: _('Background Apps & Clipboard') || 'Applications et presse-papiers',
                });
                this._tooltip.connect('destroy', () => {
                    this._tooltip = null;
                });
                Main.layoutManager.addTopChrome(this._tooltip);
            }

            this._dock?.applyThemeClassesToActor?.(this._tooltip);
            this._tooltip.opacity = 0;
            this._tooltip.show();
            this._updateTooltipPosition();

            this._tooltip.ease({
                opacity: 255,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        _hideTooltip() {
            if (!this._tooltip)
                return;

            this._tooltip.ease({
                opacity: 0,
                duration: 100,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._tooltip)
                        this._tooltip.hide();
                },
            });
        }

        _updateTooltipPosition() {
            if (!this._tooltip || !this._tooltip.visible)
                return;

            const [stageX, stageY] = this.get_transformed_position();
            const [w, h] = this.get_transformed_size();
            const [, , natW, natH] = this._tooltip.get_preferred_size();
            const tw = this._tooltip.width || natW;
            const th = this._tooltip.height || natH;
            const pos = this._dock?._position || 'bottom';

            let x, y;
            if (pos === 'left') {
                const dockX = this._dock ? this._dock.x : stageX;
                const dockW = this._dock ? this._dock.width : w;
                x = Math.round(dockX + dockW + 10);
                y = Math.round(stageY + (h - th) / 2);
            } else if (pos === 'right') {
                const dockX = this._dock ? this._dock.x : stageX;
                x = Math.round(dockX - tw - 10);
                y = Math.round(stageY + (h - th) / 2);
            } else {
                const dockY = this._dock ? this._dock.y : stageY;
                x = Math.round(stageX + (w - tw) / 2);
                y = Math.round(dockY - th - 10);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
                const minY = monitor.y + panelHeight + 4;
                const maxY = monitor.y + monitor.height - th - 4;
                const minX = monitor.x + 4;
                const maxX = monitor.x + monitor.width - tw - 4;

                x = Math.clamp(x, minX, maxX);
                y = Math.clamp(y, minY, maxY);
            }

            this._tooltip.set_position(x, y);
        }

        _cleanupTooltip() {
            if (!this._tooltip)
                return;
            try {
                this._tooltip.remove_all_transitions();
                Main.layoutManager.removeChrome(this._tooltip);
                this._tooltip.destroy();
            } catch (_e) {}
            this._tooltip = null;
        }
    }
);

/**
 * Popover flottant affichant les indicateurs d'applications actives (AppIndicator)
 * au-dessus du bouton flèche du dock.
 */
export const DockTrayFlyout = GObject.registerClass(
    class DockTrayFlyout extends St.Widget {
        _init(dock) {
            super._init({
                name: 'dock-tray-flyout-root',
                style_class: 'dock-tray-flyout-root',
                layout_manager: new Clutter.BinLayout(),
                reactive: true,
                visible: false,
            });

            this._dock = dock;
            this._isOpen = false;
            this._adoptedIndicators = new Map();

            // Arrière-plan pour fermer au clic extérieur
            this._backdrop = new Clutter.Actor({
                reactive: true,
                x_expand: true,
                y_expand: true,
            });
            this._backdrop.connect('button-press-event', () => {
                this.close();
                return Clutter.EVENT_STOP;
            });
            this.add_child(this._backdrop);

            // Boîte popover
            this._window = new St.BoxLayout({
                style_class: 'dock-tray-flyout-window',
                x_align: Clutter.ActorAlign.START,
                y_align: Clutter.ActorAlign.START,
                reactive: true,
            });
            this.add_child(this._window);

            this._iconsBox = new St.BoxLayout({
                style_class: 'dock-tray-flyout-icons',
                orientation: Clutter.Orientation.HORIZONTAL,
                reactive: true,
            });
            this._window.add_child(this._iconsBox);

            this._emptyLabel = new St.Label({
                text: 'Aucune application active',
                style_class: 'dock-tray-empty-label',
                visible: false,
            });
            this._window.add_child(this._emptyLabel);

            this.syncTheme();
            Main.uiGroup.add_child(this);
        }

        syncTheme() {
            if (!this._dock || !this._window)
                return;
            const rawMode = this._dock._settings?.get_string('theme-mode') || 'material-expressive';
            const allModes = ['material-expressive', 'vanilla-gnome', 'black', 'white'];
            const mode = allModes.includes(rawMode) ? rawMode : 'material-expressive';
            const colorName = this._dock._interfaceSettings?.get_string('accent-color') || 'blue';
            const isDark = this._dock._interfaceSettings?.get_string('color-scheme') === 'prefer-dark';
            const schemeClass = isDark ? 'scheme-dark' : 'scheme-light';
            const allAccents = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'slate'];

            for (const m of allModes) {
                this.remove_style_class_name(`theme-${m}`);
                this._window.remove_style_class_name(`theme-${m}`);
            }
            for (const c of allAccents) {
                this.remove_style_class_name(`accent-${c}`);
                this._window.remove_style_class_name(`accent-${c}`);
            }
            for (const s of ['scheme-dark', 'scheme-light']) {
                this.remove_style_class_name(s);
                this._window.remove_style_class_name(s);
            }

            this.add_style_class_name(`theme-${mode}`);
            this._window.add_style_class_name(`theme-${mode}`);
            this.add_style_class_name(`accent-${colorName}`);
            this._window.add_style_class_name(`accent-${colorName}`);
            this.add_style_class_name(schemeClass);
            this._window.add_style_class_name(schemeClass);

            if (this._dock?._islandMode) {
                this.add_style_class_name('island-mode');
                this._window.add_style_class_name('island-mode');
            } else {
                this.remove_style_class_name('island-mode');
                this._window.remove_style_class_name('island-mode');
            }
        }

        get isOpen() {
            return this._isOpen;
        }

        get hasGPaste() {
            return Boolean(this._adoptedGPaste);
        }

        adoptIndicators() {
            this._collectIndicators();
        }

        restoreIndicators() {
            this._restoreIndicators();
        }

        adoptGPaste() {
            const gpaste = Main.panel?.statusArea?.gpaste;
            if (!gpaste || !gpaste.container || this._adoptedGPaste)
                return;

            const container = gpaste.container;
            const origParent = container.get_parent();
            if (!origParent || origParent === this._iconsBox)
                return;

            const origIndex = origParent.get_children().indexOf(container);
            origParent.remove_child(container);

            container.add_style_class_name('dock-tray-indicator-item');
            container.add_style_class_name('dock-tray-gpaste-item');
            container.remove_style_class_name?.('gpaste-floating-pill');
            gpaste.remove_style_class_name?.('gpaste-floating-pill');

            this._iconsBox.insert_child_at_index(container, 0);
            container.visible = true;

            if (gpaste.menu?._boxPointer) {
                gpaste.menu._boxPointer.updateArrowSide(St.Side.BOTTOM);
            }
            if (gpaste.menu) {
                gpaste.menu.connectObject?.(
                    'open-state-changed', (_m, open) => {
                        if (open) {
                            gpaste.menu?.actor?.get_parent()?.set_child_above_sibling?.(gpaste.menu.actor, null);
                        }
                        this._dock?._onMenuStateChanged?.(open);
                    },
                    this
                );
            }

            const destroyId = gpaste.connect('destroy', () => {
                this._adoptedGPaste = null;
            });

            this._adoptedGPaste = {
                item: gpaste,
                container,
                origParent,
                origIndex,
                destroyId,
            };
        }

        restoreGPaste() {
            if (!this._adoptedGPaste)
                return;

            const { item, container, origParent, origIndex, destroyId } = this._adoptedGPaste;
            if (destroyId && item) {
                try { item.disconnect(destroyId); } catch (_e) {}
            }
            if (item?.menu) {
                item.menu.disconnectObject?.(this);
                if (item.menu?._boxPointer) {
                    item.menu._boxPointer.updateArrowSide(St.Side.TOP);
                }
            }
            if (container && !container.is_finalized?.()) {
                if (container.get_parent() === this._iconsBox)
                    this._iconsBox.remove_child(container);
                container.remove_style_class_name('dock-tray-indicator-item');
                container.remove_style_class_name('dock-tray-gpaste-item');
                if (origParent && !origParent.is_finalized?.()) {
                    const nChildren = origParent.get_n_children();
                    if (origIndex >= 0 && origIndex < nChildren)
                        origParent.insert_child_at_index(container, origIndex);
                    else
                        origParent.add_child(container);
                }
            }
            this._adoptedGPaste = null;
        }

        _collectIndicators() {
            const statusArea = Main.panel?.statusArea || {};
            for (const [key, item] of Object.entries(statusArea)) {
                if (!item || !item.container)
                    continue;
                const isIndicator = key.startsWith('appindicator-') ||
                    item.has_style_class_name?.('appindicator-status-icon') ||
                    item.container.has_style_class_name?.('appindicator-box');
                if (isIndicator && !this._adoptedIndicators.has(item)) {
                    const container = item.container;
                    const origParent = container.get_parent();
                    if (origParent && origParent !== this._iconsBox) {
                        const origIndex = origParent.get_children().indexOf(container);
                        origParent.remove_child(container);
                        container.add_style_class_name('dock-tray-indicator-item');
                        this._iconsBox.add_child(container);
                        if (item.menu?._boxPointer) {
                            item.menu._boxPointer.updateArrowSide(St.Side.BOTTOM);
                        }
                        if (item.menu) {
                            item.menu.connectObject?.(
                                'open-state-changed', (_m, open) => {
                                    if (open) {
                                        item.menu?.actor?.get_parent()?.set_child_above_sibling?.(item.menu.actor, null);
                                    }
                                    this._dock?._onMenuStateChanged?.(open);
                                },
                                this
                            );
                        }
                        const destroyId = item.connect('destroy', () => {
                            this._adoptedIndicators.delete(item);
                        });
                        this._adoptedIndicators.set(item, {
                            container,
                            origParent,
                            origIndex,
                            destroyId,
                        });
                    }
                }
            }
        }

        _restoreIndicators() {
            for (const [item, data] of this._adoptedIndicators.entries()) {
                const { container, origParent, origIndex, destroyId } = data;
                if (destroyId && item) {
                    try { item.disconnect(destroyId); } catch (_e) {}
                }
                if (item?.menu) {
                    item.menu.disconnectObject?.(this);
                }
                if (!container || container.is_finalized?.())
                    continue;
                if (container.get_parent() === this._iconsBox) {
                    this._iconsBox.remove_child(container);
                }
                container.remove_style_class_name('dock-tray-indicator-item');
                if (item?.menu?._boxPointer) {
                    item.menu._boxPointer.updateArrowSide(St.Side.TOP);
                }
                if (origParent && !origParent.is_finalized?.()) {
                    const nChildren = origParent.get_n_children();
                    if (origIndex >= 0 && origIndex < nChildren)
                        origParent.insert_child_at_index(container, origIndex);
                    else
                        origParent.add_child(container);
                }
            }
            this._adoptedIndicators.clear();
        }

        open() {
            if (this._isOpen)
                return;

            this.syncTheme();
            this._collectIndicators();
            const isVertical = this._dock?._position === 'left' || this._dock?._position === 'right';
            if (isVertical) {
                this.adoptGPaste();
            }

            const nIcons = this._iconsBox.get_n_children();
            this._emptyLabel.visible = (nIcons === 0);

            const monitor = Main.layoutManager.primaryMonitor;
            if (monitor) {
                this.set_position(monitor.x, monitor.y);
                this.set_size(monitor.width, monitor.height);
            }

            const panelBox = Main.layoutManager.panelBox;
            if (panelBox && panelBox.get_parent() === Main.uiGroup && this.get_parent() === Main.uiGroup) {
                Main.uiGroup.set_child_below_sibling(this, panelBox);
            }

            this.visible = true;
            this._isOpen = true;
            this._dock?._trayArrowButton?.add_style_pseudo_class('checked');

            this._updatePosition();

            const position = this._dock?._position || 'bottom';
            this._window.opacity = 0;
            if (position === 'left') {
                this._window.translation_x = -8;
                this._window.translation_y = 0;
            } else if (position === 'right') {
                this._window.translation_x = 8;
                this._window.translation_y = 0;
            } else {
                this._window.translation_x = 0;
                this._window.translation_y = 8;
            }

            this._window.ease({
                opacity: 255,
                translation_x: 0,
                translation_y: 0,
                duration: 180,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        close() {
            if (!this._isOpen)
                return;

            this._isOpen = false;
            this._dock?._trayArrowButton?.remove_style_pseudo_class('checked');

            const position = this._dock?._position || 'bottom';
            const targetTransX = (position === 'left') ? -8 : ((position === 'right') ? 8 : 0);
            const targetTransY = (position === 'bottom') ? 8 : 0;

            this._window.ease({
                opacity: 0,
                translation_x: targetTransX,
                translation_y: targetTransY,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    this.visible = false;
                },
            });
        }

        toggle() {
            if (this._isOpen)
                this.close();
            else
                this.open();
        }

        _updatePosition() {
            const btn = this._dock?._trayArrowButton;
            const dockActor = this._dock?._dockPill || this._dock;
            if (!btn || !dockActor || !this.visible)
                return;

            const [btnX, btnY] = btn.get_transformed_position();
            const [btnW, btnH] = btn.get_transformed_size();
            const [dockX, dockY] = dockActor.get_transformed_position();
            const [dockW, dockH] = dockActor.get_transformed_size();

            const [, , winW, winH] = this._window.get_preferred_size();
            const w = this._window.width || winW;
            const h = this._window.height || winH;

            const GAP = 12; // Écart net et aéré entre le bord extérieur du dock et la fenêtre volante
            const position = this._dock?._position || 'bottom';

            let targetX, targetY;

            if (position === 'left') {
                targetX = Math.round(dockX + dockW + GAP);
                targetY = Math.round(btnY + (btnH - h) / 2);
            } else if (position === 'right') {
                targetX = Math.round(dockX - w - GAP);
                targetY = Math.round(btnY + (btnH - h) / 2);
            } else {
                // Bottom dock
                targetX = Math.round(btnX + (btnW - w) / 2);
                targetY = Math.round(dockY - h - GAP);
            }

            const monitor = Main.layoutManager.primaryMonitor;
            const minX = monitor ? monitor.x + 16 : 16;
            const maxX = monitor ? monitor.x + monitor.width - w - 16 : targetX;
            const minY = monitor ? monitor.y + 16 : 16;
            const maxY = monitor ? monitor.y + monitor.height - h - 16 : targetY;

            this._window.set_position(
                Math.max(minX, Math.min(maxX, targetX)),
                Math.max(minY, Math.min(maxY, targetY))
            );
        }

        destroy() {
            this.restoreGPaste();
            this._restoreIndicators();
            if (Main.uiGroup.contains(this)) {
                Main.uiGroup.remove_child(this);
            }
            super.destroy();
        }
    }
);

/**
 * ArreraDock is the main dock widget container added to GNOME Shell's chrome.
 */
export const ArreraDock = GObject.registerClass(
    class ArreraDock extends St.Widget {
    get isDateMenuReparented() {
        return Boolean(this._dmReparented);
    }

    get isQuickSettingsReparented() {
        return Boolean(this._qsReparented);
    }

    get isGPasteReparented() {
        return Boolean(this._gpasteReparented || this._trayFlyout?.hasGPaste);
    }

    get isTrayAdopted() {
        const showQs = this._settings?.get_boolean('show-quick-settings') ?? false;
        const hideTopBar = this._settings?.get_boolean('hide-top-bar') ?? false;
        const isVertical = this._position === 'left' || this._position === 'right';
        return Boolean(hideTopBar || (showQs && this._position === 'bottom') || (isVertical && (showQs || this._islandMode)));
    }

        _init(extension) {
            super._init({
                name: 'arrera-dock-container',
                style_class: 'arrera-dock-container',
                layout_manager: new Clutter.BinLayout(),
                reactive: false,
            });

            this._extension = extension;
            this._settings = extension.getSettings?.();

            // Icon sizing
            this._sizeName = 'medium';
            this._iconSize = SIZES.medium.iconSize;
            this._dockHeight = SIZES.medium.dockHeight;

            // Position: bottom, left, right
            this._position = 'bottom';

            // Autohide state
            this._autohide = false;
            this._autohideTimeoutId = 0;
            this._openMenusCount = 0;
            this._isDockHidden = false;

            // Island mode Edge reveal state
            this._isIslandRevealed = false;
            this._edgeLeaveTimeoutId = 0;
            this._edgeTrigger = null;

            // Bar mode state (full width/height when a window is maximized/fullscreen & always shown)
            this._isBarMode = false;
            this._extendOnMaximize = true;
            this._alwaysBarMode = false;
            this._barIconsAlignment = "center";
            this._trackedWindows = new Set();

            this._appIcons = new Map();
            this._separator = null;

            // System status area state (Quick Settings & Date/Clock)
            this._qsReparented = false;
            this._dmReparented = false;
            this._gpasteReparented = false;
            this._qsOrigParent = null;
            this._qsOrigIndex = -1;
            this._dmOrigParent = null;
            this._dmOrigIndex = -1;
            this._gpasteOrigParent = null;
            this._gpasteOrigIndex = -1;
            this._gpasteDestroyId = 0;
            this._clockBox = null;
            this._systemSeparator = null;
            this._topbarSettings = null;

            // Floating pill container
            this._dockPill = new St.BoxLayout({
                style_class: 'arrera-dock',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.END,
                reactive: true,
                track_hover: true,
            });
            this._dockPill._delegate = this;
            this.add_child(this._dockPill);

            this._dockPill.connect('button-press-event', (_actor, event) => {
                const appMenu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
                if (event.get_source() === this._dockPill && appMenu?.isOpen) {
                    appMenu.close();
                    return Clutter.EVENT_STOP;
                }
                return Clutter.EVENT_PROPAGATE;
            });

            this._dockPill.connect('scroll-event', (_actor, event) => {
                return this._onIconsScroll(event);
            });

            this._dockPill.connect('notify::hover', () => {
                if (this._dockPill.hover) {
                    if (this._islandMode)
                        this._onIslandEnter();
                    else
                        this._onEnter();
                } else {
                    if (this._islandMode)
                        this._onIslandLeave();
                    else
                        this._onLeave();
                }
            });

            this.connect('notify::hover', () => {
                if (this.hover) {
                    if (this._islandMode)
                        this._onIslandEnter();
                    else
                        this._onEnter();
                } else {
                    if (this._islandMode)
                        this._onIslandLeave();
                    else
                        this._onLeave();
                }
            });

            this._clockPosition = this._settings?.get_string('clock-position') || 'bottom';
            this._dateFormat = this._settings?.get_string('date-format') || 'default';
            this._islandMode = this._settings?.get_boolean('island-mode') ?? false;
            this._verticalAlignment = this._settings?.get_string('vertical-alignment') || 'center';

            // Leading spacer for bar mode (centers icons when dock spans full screen)
            this._leadingSpacer = new Clutter.Actor({ visible: false, x_expand: false, y_expand: false });

            // Activities Button (placed on the left, with Arrera logo)
            this._activitiesButton = new ActivitiesButton(this, this._iconSize);
            this._activitiesButton.visible = this._settings?.get_boolean('show-activities-button') ?? false;
            this._activitiesButton.set_x_expand(false);
            this._activitiesButton.set_y_expand(false);

            // Native GNOME Activities Button (shown when launch-custom-app & keep-activities-button in top-bar are true)
            this._nativeActivitiesButton = new DockNativeActivitiesButton(this, this._iconSize);
            this._nativeActivitiesButton.visible = false;
            this._nativeActivitiesButton.set_x_expand(false);
            this._nativeActivitiesButton.set_y_expand(false);

            // Show Apps Button (placed on the left)
            this._showAppsButton = new ShowAppsButton(this, this._iconSize);
            this._showAppsButton.set_x_expand(false);
            this._showAppsButton.set_y_expand(false);

            // Icons box (favorites and running apps)
            this._iconsBox = new St.BoxLayout({
                style_class: 'arrera-dock-icons',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: false,
                y_expand: false,
                reactive: true,
            });
            this._iconsBox._delegate = this;

            // ScrollView container for icons to enable smooth scrolling when apps overflow
            this._iconsScrollView = new St.ScrollView({
                style_class: 'arrera-dock-scrollview',
                hscrollbar_policy: St.PolicyType.NEVER,
                vscrollbar_policy: St.PolicyType.NEVER,
                overlay_scrollbars: true,
                enable_mouse_scrolling: false,
                x_expand: false,
                y_expand: false,
                reactive: true,
            });
            this._iconsScrollView.set_clip_to_allocation(true);
            this._iconsScrollView._delegate = this;
            this._iconsScrollView.set_child(this._iconsBox);

            this._iconsScrollView.connect('scroll-event', (_actor, event) => {
                return this._onIconsScroll(event);
            });
            this._iconsBox.connect('scroll-event', (_actor, event) => {
                return this._onIconsScroll(event);
            });

            this._scrollbarTimeoutId = 0;
            const vsb = this._iconsScrollView.get_vscroll_bar?.();
            if (vsb) {
                vsb.opacity = 0;
                vsb.connect('notify::hover', () => {
                    if (vsb.hover)
                        this._flashScrollbar();
                });
            }
            const hsb = this._iconsScrollView.get_hscroll_bar?.();
            if (hsb) {
                hsb.opacity = 0;
                hsb.connect('notify::hover', () => {
                    if (hsb.hover)
                        this._flashScrollbar();
                });
            }

            const vadj = this._iconsScrollView.vadjustment;
            if (vadj) {
                vadj.connect('notify::value', () => {
                    if (vadj.upper > vadj.page_size)
                        this._flashScrollbar();
                });
            }
            const hadj = this._iconsScrollView.hadjustment;
            if (hadj) {
                hadj.connect('notify::value', () => {
                    if (hadj.upper > hadj.page_size)
                        this._flashScrollbar();
                });
            }

            // Clock status box (Date/Clock)
            this._clockBox = new St.BoxLayout({
                style_class: 'arrera-dock-clock-box',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: false,
                y_expand: false,
                reactive: true,
                visible: false,
            });
            this._clockBox._delegate = this;

            // Compact vertical clock tile
            this._clockTile = new DockClockTile(this, this._iconSize);
            this._clockTile.visible = false;
            this._clockBox.add_child(this._clockTile);

            // Trailing spacer for bar mode (centers icons when dock spans full screen)
            this._trailingSpacer = new Clutter.Actor({ visible: false, x_expand: false, y_expand: false });

            // System status box (Quick Settings)
            this._systemBox = new St.BoxLayout({
                style_class: 'arrera-dock-system-box',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
                x_expand: false,
                y_expand: false,
                reactive: true,
                visible: false,
            });
            this._systemBox._delegate = this;

            // Compact vertical quick settings tile
            this._quickSettingsTile = new DockQuickSettingsTile(this, this._iconSize);
            this._quickSettingsTile.visible = false;
            this._systemBox.add_child(this._quickSettingsTile);

            // Tray arrow button and popover for AppIndicators
            this._trayArrowButton = new DockTrayArrowButton(this, this._iconSize);
            this._trayArrowButton.visible = false;
            this._systemBox.add_child(this._trayArrowButton);

            this._trayFlyout = new DockTrayFlyout(this);

            // Build initial layout in _dockPill
            this._updatePillLayout();

            // Deferred work to coalesce redisplay updates
            this._workId = Main.initializeDeferredWork(
                this._iconsBox,
                () => this._redisplay()
            );

            // Setup signal listeners
            this._appFavorites = AppFavorites.getAppFavorites();
            this._appFavorites.connectObject('changed', () => this._queueRedisplay(), this);

            this._appSystem = Shell.AppSystem.get_default();
            this._appSystem.connectObject(
                'installed-changed', () => this._queueRedisplay(),
                'app-state-changed', () => this._queueRedisplay(),
                this
            );

            global.window_manager.connectObject(
                'size-change', () => this._scheduleBarModeUpdate(),
                'minimize', () => this._scheduleBarModeUpdate(),
                'unminimize', () => this._scheduleBarModeUpdate(),
                'destroy', () => this._scheduleBarModeUpdate(),
                this
            );

            global.display.connectObject(
                'notify::focus-window', () => {
                    this._updateActiveWindow();
                    this._scheduleBarModeUpdate();
                },
                'window-created', (_d, win) => this._onWindowCreated(win),
                'restacked', () => {
                    this._extension?.ensureDockZOrder?.();
                    this._scheduleBarModeUpdate();
                },
                this
            );

            global.workspace_manager.connectObject(
                'active-workspace-changed', () => this._onWorkspaceChanged(),
                this
            );

            // Synchronize with GNOME accent color & dark/light color-scheme (Material 3 Expressive)
            this._interfaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
            this._interfaceSettings.connectObject(
                'changed::accent-color', () => this._syncAccentColor(),
                'changed::color-scheme', () => this._syncColorScheme(),
                'changed::clock-format', () => this._applyCustomDateFormat(),
                this
            );
            this._syncAccentColor();
            this._syncColorScheme();

            // Connect GSettings for Dock customization
            if (this._settings) {
                this._settings.connectObject(
                    'changed::autohide', () => this._syncAutohide(),
                    'changed::extend-on-maximize', () => this._syncExtendOnMaximize(),
                    'changed::always-bar-mode', () => this._syncAlwaysBarMode(),
                    'changed::bar-icons-alignment', () => this._syncBarIconsAlignment(),
                    'changed::icon-size', () => this._syncIconSize(true),
                    'changed::theme-mode', () => this._syncThemeMode(),
                    'changed::position', () => this._syncPosition(),
                    'changed::show-quick-settings', () => this._syncSystemStatusArea(),
                    'changed::show-date-menu', () => this._syncSystemStatusArea(),
                    'changed::show-activities-button', () => this._syncActivitiesButton(),
                    'changed::logo-color', () => this._activitiesButton?._updateLogoIcon?.(),
                    'changed::clock-position', () => this._syncClockPosition(),
                    'changed::date-format', () => this._syncDateFormat(),
                    'changed::island-mode', () => this._syncIslandMode(),
                    'changed::vertical-alignment', () => this._syncVerticalAlignment(),
                    'changed::launch-custom-app', () => this._syncActivitiesButton(),
                    'changed::custom-app-id', () => this._syncActivitiesButton(),
                    'changed::keep-activities-button', () => this._syncActivitiesButton(),
                    this
                );
            }

            Main.panel.connectObject?.(
                'notify::height', () => this.updatePosition(),
                'notify::visible', () => this.updatePosition(),
                this
            );

            Main.panel?._rightBox?.connectObject?.(
                'child-added', () => this._onPanelChildAdded(),
                this
            );

            Main.panel?._leftBox?.connectObject?.(
                'child-added', () => this._onPanelChildAdded(),
                this
            );

            Main.extensionManager?.connectObject?.(
                'extension-state-changed', () => {
                    this._syncSystemStatusArea();
                    this._syncActivitiesButton();
                },
                this
            );

            this._getTopbarSettings();

            // Initial synchronization of settings
            this._syncIconSize(false);
            this._syncPosition();
            this._syncThemeMode();
            this._syncIslandMode();
            this._syncVerticalAlignment();
            this._syncExtendOnMaximize();
            this._syncAlwaysBarMode();
            this._syncBarIconsAlignment();
            this._syncAutohide();
            this._syncActivitiesButton();
            this._syncClockPosition();
            this._syncDateFormat();
            this._syncSystemStatusArea();
            this._trackWorkspaceWindows();
            this._updateBarMode();

            this._hasConnectedAdjustment = false;
            this._bindOverview();

            this._updateEdgeTrigger();
            this._redisplay();
        }

        _toggleTrayFlyout() {
            this._trayFlyout?.toggle();
        }

        _onPanelChildAdded() {
            if (!this.isTrayAdopted)
                return;

            const isVertical = this._position === 'left' || this._position === 'right';
            if (isVertical) {
                this._trayFlyout?.adoptGPaste();
                this._trayFlyout?.adoptIndicators();
            } else {
                if (!this._gpasteReparented && Main.panel?.statusArea?.gpaste) {
                    this._reparentGPaste();
                    this._updateSystemBoxLayout();
                }
                this._trayFlyout?.adoptIndicators();
            }
        }

        _bindOverview() {
            Main.overview.connectObject(
                'showing', () => {
                    this._onOverviewShowing();
                    this._syncWithOverview();
                },
                'hiding', () => this._syncWithOverview(),
                'hidden', () => this._onOverviewHidden(),
                this
            );

            this._connectStateAdjustment();
            this._syncWithOverview();
        }

        _connectStateAdjustment() {
            if (this._hasConnectedAdjustment)
                return;

            const controls = Main.overview._overview?._controls;
            if (controls?._stateAdjustment) {
                controls._stateAdjustment.connectObject(
                    'notify::value', () => this._syncWithOverview(),
                    this
                );
                this._hasConnectedAdjustment = true;
            }
        }

        _onOverviewShowing() {
            if (this._edgeTrigger)
                this._edgeTrigger.visible = false;
            this._isIslandRevealed = false;

            if (this._islandMode) {
                if (global.window_group.contains(this)) {
                    global.window_group.remove_child(this);
                    Main.layoutManager.overviewGroup.add_child(this);
                } else if (Main.layoutManager.uiGroup.contains(this)) {
                    Main.layoutManager.removeChrome(this);
                    Main.layoutManager.overviewGroup.add_child(this);
                }
            }
        }

        _onOverviewHidden() {
            if (this._islandMode) {
                if (Main.layoutManager.overviewGroup?.contains(this)) {
                    Main.layoutManager.overviewGroup.remove_child(this);
                }
                if (Main.layoutManager.uiGroup.contains(this)) {
                    Main.layoutManager.removeChrome(this);
                }
                if (this.get_parent() !== global.window_group) {
                    if (this.get_parent())
                        this.get_parent().remove_child(this);
                    global.window_group.add_child(this);
                }
                const bgGroup = Main.layoutManager._backgroundGroup;
                if (bgGroup && bgGroup.get_parent() === global.window_group) {
                    global.window_group.set_child_above_sibling(this, bgGroup);
                }
                this._updateEdgeTrigger();
            }

            this.show();
            this._dockPill.remove_all_transitions();
            this._dockPill.opacity = 255;
            this._dockPill.translation_x = 0;
            this._dockPill.translation_y = 0;
            this._dockPill.reactive = true;
            this._updateBarMode();
            if (this._islandMode && (this._position === 'left' || this._position === 'right'))
                this._applyBarMode();

            if (!this._islandMode && this._autohide && !this.hover && !this._dockPill.hover)
                this._onLeave();
        }

        _syncWithOverview() {
            this._connectStateAdjustment();

            if (!Main.overview.visible) {
                this._onOverviewHidden();
                return;
            }

            const controls = Main.overview._overview?._controls;
            const stateAdjustment = controls?._stateAdjustment;
            if (!stateAdjustment) {
                this._hideTooltips();
                this.hide();
                return;
            }

            const val = stateAdjustment.value;
            const { initialState, finalState } = stateAdjustment.getStateTransitionParams();

            // Le dock Arrera remplace le Dash natif : il reste pleinement visible dans l'Overview
            const factor = 1.0;

            const pos = this._position || 'bottom';
            if (factor <= 0.01) {
                this._hideTooltips();
                this._dockPill.opacity = 0;
                if (pos === 'left') {
                    this._dockPill.translation_x = -30;
                    this._dockPill.translation_y = 0;
                } else if (pos === 'right') {
                    this._dockPill.translation_x = 30;
                    this._dockPill.translation_y = 0;
                } else {
                    this._dockPill.translation_y = 30;
                    this._dockPill.translation_x = 0;
                }
                this._dockPill.reactive = false;
                this.hide();
            } else {
                this.show();
                this._dockPill.opacity = Math.round(255 * factor);
                const offset = Math.round((1.0 - factor) * 30);
                if (pos === 'left') {
                    this._dockPill.translation_x = -offset;
                    this._dockPill.translation_y = 0;
                } else if (pos === 'right') {
                    this._dockPill.translation_x = offset;
                    this._dockPill.translation_y = 0;
                } else {
                    this._dockPill.translation_y = offset;
                    this._dockPill.translation_x = 0;
                }
                this._dockPill.reactive = factor >= 0.8;
            }
        }

        _hideTooltips() {
            for (const icon of this._appIcons.values()) {
                icon._hideTooltip?.();
            }
            this._showAppsButton?._hideTooltip?.();
        }


        _queueRedisplay() {
            if (this._workId)
                Main.queueDeferredWork(this._workId);
            else
                this._redisplay();
        }

        _onMenuStateChanged(opened) {
            if (opened) {
                this._openMenusCount++;
                if (this._autohide)
                    this._showDock();
                if (this._islandMode)
                    this._onIslandEnter();
            } else {
                this._openMenusCount = Math.max(0, this._openMenusCount - 1);
                if (this._autohide && !this.hover && !this._dockPill.hover)
                    this._onLeave();
                if (this._islandMode && !this.hover && !this._dockPill.hover)
                    this._onIslandLeave();
            }
        }

        _onIslandEnter() {
            if (!this._islandMode)
                return;

            if (this._edgeLeaveTimeoutId) {
                GLib.source_remove(this._edgeLeaveTimeoutId);
                this._edgeLeaveTimeoutId = 0;
            }
        }

        _onIslandLeave() {
            if (!this._islandMode || !this._isIslandRevealed)
                return;

            const appMenu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
            if (Main.overview.visible || appMenu?.isOpen || this._openMenusCount > 0 || this._trayFlyout?.isOpen)
                return;

            if (this._edgeLeaveTimeoutId)
                GLib.source_remove(this._edgeLeaveTimeoutId);

            this._edgeLeaveTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
                this._edgeLeaveTimeoutId = 0;
                const menu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
                if (!this.hover && !this._dockPill.hover && !this._edgeTrigger?.hover &&
                    !this._openMenusCount && !menu?.isOpen && !this._trayFlyout?.isOpen &&
                    !Main.overview.visible) {
                    this._lowerIslandDock();
                }
                return GLib.SOURCE_REMOVE;
            });
        }

        _onEdgeTriggered() {
            if (!this._islandMode || Main.overview.visible)
                return;

            if (this._edgeLeaveTimeoutId) {
                GLib.source_remove(this._edgeLeaveTimeoutId);
                this._edgeLeaveTimeoutId = 0;
            }

            this._revealIslandDock();
        }

        _revealIslandDock() {
            if (!this._islandMode || Main.overview.visible)
                return;

            if (this._isIslandRevealed)
                return;

            this._isIslandRevealed = true;

            // Déplacer temporairement le dock dans uiGroup au-dessus des fenêtres
            if (global.window_group.contains(this))
                global.window_group.remove_child(this);

            if (!Main.layoutManager.uiGroup.contains(this)) {
                Main.layoutManager.addTopChrome(this, {
                    affectsStruts: false,
                    trackFullscreen: true,
                });
            }

            this.show();
            this.reactive = true;
            this._dockPill.reactive = true;

            this._dockPill.remove_all_transitions();
            const pos = this._position || 'bottom';
            if (pos === 'right') {
                this._dockPill.translation_x = 24;
                this._dockPill.translation_y = 0;
            } else if (pos === 'left') {
                this._dockPill.translation_x = -24;
                this._dockPill.translation_y = 0;
            } else {
                this._dockPill.translation_x = 0;
                this._dockPill.translation_y = 24;
            }
            this._dockPill.opacity = 220;

            this._dockPill.ease({
                translation_x: 0,
                translation_y: 0,
                opacity: 255,
                duration: 220,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        _lowerIslandDock() {
            if (!this._isIslandRevealed || !this._islandMode)
                return;

            this._isIslandRevealed = false;
            this._hideTooltips();

            const pos = this._position || 'bottom';
            let targetX = 0;
            let targetY = 0;
            if (pos === 'right')
                targetX = 16;
            else if (pos === 'left')
                targetX = -16;
            else
                targetY = 16;

            this._dockPill.remove_all_transitions();
            this._dockPill.ease({
                translation_x: targetX,
                translation_y: targetY,
                opacity: 220,
                duration: 200,
                mode: Clutter.AnimationMode.EASE_IN_QUAD,
                onComplete: () => {
                    if (!this._isIslandRevealed && this._islandMode) {
                        if (Main.layoutManager.uiGroup.contains(this))
                            Main.layoutManager.removeChrome(this);

                        if (!Main.overview.visible) {
                            if (this.get_parent() !== global.window_group) {
                                if (this.get_parent())
                                    this.get_parent().remove_child(this);
                                global.window_group.add_child(this);
                            }
                            this._extension?.ensureDockZOrder?.();
                        }
                        this._dockPill.translation_x = 0;
                        this._dockPill.translation_y = 0;
                        this._dockPill.opacity = 255;
                    }
                },
            });
        }

        _updateEdgeTrigger() {
            if (!this._islandMode) {
                if (this._edgeTrigger)
                    this._edgeTrigger.visible = false;
                return;
            }

            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor)
                return;

            if (!this._edgeTrigger) {
                this._edgeTrigger = new Clutter.Actor({
                    name: 'arrera-dock-edge-trigger',
                    reactive: true,
                });
                this._edgeTrigger.connect('enter-event', () => this._onEdgeTriggered());
                this._edgeTrigger.connect('notify::hover', () => {
                    if (this._edgeTrigger?.hover)
                        this._onEdgeTriggered();
                    else if (!this.hover && !this._dockPill?.hover)
                        this._onIslandLeave();
                });
                Main.layoutManager.addTopChrome(this._edgeTrigger, { affectsStruts: false });
            }

            this._edgeTrigger.visible = !Main.overview.visible;

            const TRIGGER_WIDTH = 4;
            const pos = this._position || 'bottom';

            if (pos === 'right') {
                this._edgeTrigger.set_position(monitor.x + monitor.width - TRIGGER_WIDTH, monitor.y);
                this._edgeTrigger.set_size(TRIGGER_WIDTH, monitor.height);
            } else if (pos === 'left') {
                this._edgeTrigger.set_position(monitor.x, monitor.y);
                this._edgeTrigger.set_size(TRIGGER_WIDTH, monitor.height);
            } else {
                this._edgeTrigger.set_position(monitor.x, monitor.y + monitor.height - TRIGGER_WIDTH);
                this._edgeTrigger.set_size(monitor.width, TRIGGER_WIDTH);
            }
        }

        _onEnter() {
            if (this._islandMode || !this._autohide)
                return;

            if (this._autohideTimeoutId) {
                GLib.source_remove(this._autohideTimeoutId);
                this._autohideTimeoutId = 0;
            }

            this._showDock();
        }

        _onLeave() {
            if (this._islandMode || !this._autohide)
                return;

            const appMenu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
            if (Main.overview.visible || appMenu?.isOpen || this._openMenusCount > 0)
                return;

            if (this._autohideTimeoutId)
                GLib.source_remove(this._autohideTimeoutId);

            this._autohideTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
                this._autohideTimeoutId = 0;
                const menu = this._dock?._extension?.appLauncher || this._extension?.appLauncher || globalThis.arreraAppMenu;
                if (!this.hover && !this._dockPill.hover && !this._openMenusCount && !menu?.isOpen && !Main.overview.visible) {
                    this._hideDock();
                }
                return GLib.SOURCE_REMOVE;
            });
        }

        _showDock() {
            this._isDockHidden = false;
            this.updatePosition();

            this._dockPill.remove_all_transitions();
            this._dockPill.ease({
                translation_x: 0,
                translation_y: 0,
                opacity: 255,
                duration: 220,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }

        _hideDock() {
            this._isDockHidden = true;
            this._hideTooltips();

            const thickness = this.getPreferredThickness();
            const pos = this._position || 'bottom';

            let targetX = 0;
            let targetY = 0;
            if (pos === 'left') {
                targetX = -(thickness + 10);
            } else if (pos === 'right') {
                targetX = thickness + 10;
            } else {
                targetY = thickness + 10;
            }

            this._dockPill.remove_all_transitions();
            this._dockPill.ease({
                translation_x: targetX,
                translation_y: targetY,
                opacity: 0,
                duration: 250,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => {
                    if (this._isDockHidden && this._autohide) {
                        this.updatePosition();
                    }
                },
            });
        }

        _syncAutohide() {
            this._autohide = this._settings?.get_boolean('autohide') ?? false;
            this.reactive = this._autohide && !this._islandMode;
            this.track_hover = this._autohide && !this._islandMode;

            this._extension?.updateChromeStruts?.(!this._autohide);

            if (this._islandMode) {
                if (this._autohideTimeoutId) {
                    GLib.source_remove(this._autohideTimeoutId);
                    this._autohideTimeoutId = 0;
                }
                this._showDock();
                this._updateBarMode();
                return;
            }

            if (!this._autohide) {
                if (this._autohideTimeoutId) {
                    GLib.source_remove(this._autohideTimeoutId);
                    this._autohideTimeoutId = 0;
                }
                this._showDock();
            } else {
                if (!this.hover && !this._dockPill.hover && !Main.overview.visible)
                    this._hideDock();
            }

            this._updateBarMode();
        }

        _syncIconSize(redisplay = true) {
            const sizeName = this._settings?.get_string('icon-size') || 'medium';
            const config = SIZES[sizeName] || SIZES.medium;

            this._sizeName = sizeName;
            this._iconSize = config.iconSize;
            this._dockHeight = config.dockHeight;

            for (const s of ['small', 'medium', 'large']) {
                this.remove_style_class_name(`size-${s}`);
                this._dockPill?.remove_style_class_name(`size-${s}`);
            }
            this.add_style_class_name(`size-${sizeName}`);
            this._dockPill?.add_style_class_name(`size-${sizeName}`);

            for (const icon of this._appIcons.values()) {
                icon.setIconSize(this._iconSize);
            }
            this._activitiesButton?.setIconSize(this._iconSize);
            this._nativeActivitiesButton?.setIconSize(this._iconSize);
            this._showAppsButton?.setIconSize(this._iconSize);
            this._clockTile?.setIconSize(this._iconSize);
            this._quickSettingsTile?.setIconSize(this._iconSize);
            this._trayArrowButton?.setIconSize?.(this._iconSize);

            this.updatePosition();
            this._extension?._updateDockPosition?.();

            const controls = Main.overview._overview?._controls;
            controls?.queue_relayout();

            if (redisplay)
                this._redisplay();
        }

        _syncPosition() {
            const position = this._settings?.get_string('position') || 'bottom';
            const validPositions = ['bottom', 'left', 'right'];
            this._position = validPositions.includes(position) ? position : 'bottom';

            for (const p of validPositions) {
                this.remove_style_class_name(`position-${p}`);
                this._dockPill?.remove_style_class_name(`position-${p}`);
            }
            this.add_style_class_name(`position-${this._position}`);
            this._dockPill?.add_style_class_name(`position-${this._position}`);

            const isVertical = this._position === 'left' || this._position === 'right';

            if ('orientation' in this._dockPill) {
                this._dockPill.orientation = isVertical
                    ? Clutter.Orientation.VERTICAL
                    : Clutter.Orientation.HORIZONTAL;
                this._iconsBox.orientation = isVertical
                    ? Clutter.Orientation.VERTICAL
                    : Clutter.Orientation.HORIZONTAL;
            } else if ('is_vertical' in this._dockPill) {
                this._dockPill.is_vertical = isVertical;
                this._iconsBox.is_vertical = isVertical;
            } else {
                this._dockPill.vertical = isVertical;
                this._iconsBox.vertical = isVertical;
            }

            if (this._iconsScrollView) {
                if (isVertical) {
                    this._iconsScrollView.hscrollbar_policy = St.PolicyType.NEVER;
                } else {
                    this._iconsScrollView.vscrollbar_policy = St.PolicyType.NEVER;
                }
            }

            if (this._clockBox) {
                if ('orientation' in this._clockBox) {
                    this._clockBox.orientation = isVertical
                        ? Clutter.Orientation.VERTICAL
                        : Clutter.Orientation.HORIZONTAL;
                } else if ('is_vertical' in this._clockBox) {
                    this._clockBox.is_vertical = isVertical;
                } else {
                    this._clockBox.vertical = isVertical;
                }
            }

            if (this._systemBox) {
                if ('orientation' in this._systemBox) {
                    this._systemBox.orientation = isVertical
                        ? Clutter.Orientation.VERTICAL
                        : Clutter.Orientation.HORIZONTAL;
                } else if ('is_vertical' in this._systemBox) {
                    this._systemBox.is_vertical = isVertical;
                } else {
                    this._systemBox.vertical = isVertical;
                }
            }

            if (this._systemSeparator) {
                this._systemSeparator.set_x_expand(false);
                this._systemSeparator.set_y_expand(false);
                if (isVertical) {
                    this._systemSeparator.x_align = Clutter.ActorAlign.FILL;
                    this._systemSeparator.y_align = Clutter.ActorAlign.CENTER;
                } else {
                    this._systemSeparator.y_align = Clutter.ActorAlign.FILL;
                    this._systemSeparator.x_align = Clutter.ActorAlign.CENTER;
                }
            }
            if (this._clockTile)
                this._clockTile.visible = this._dmReparented && isVertical;

            const dm = Main.panel?.statusArea?.dateMenu;
            if (dm?.container && this._dmReparented)
                dm.container.visible = !isVertical;

            if (dm?.menu && this._dmReparented)
                dm.menu.sourceActor = isVertical ? this._clockTile : dm;

            if (this._quickSettingsTile)
                this._quickSettingsTile.visible = this._qsReparented && isVertical;

            const qs = Main.panel?.statusArea?.quickSettings;
            if (qs?.container && this._qsReparented)
                qs.container.visible = !isVertical;

            if (this._qsReparented) {
                this._updateMenuSide(qs?.menu, this._position);
                if (qs?.menu)
                    qs.menu.sourceActor = isVertical ? this._quickSettingsTile : qs;
            }
            if (this._dmReparented)
                this._updateMenuSide(Main.panel?.statusArea?.dateMenu?.menu, this._position);

            if (this._position === 'bottom') {
                this._dockPill.x_align = Clutter.ActorAlign.CENTER;
                this._dockPill.y_align = Clutter.ActorAlign.END;
            } else if (this._position === 'left') {
                this._dockPill.x_align = Clutter.ActorAlign.START;
                if (this._isBarMode || this._islandMode) {
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                } else {
                    this._dockPill.y_align = (this._verticalAlignment === 'top')
                        ? Clutter.ActorAlign.START
                        : (this._verticalAlignment === 'bottom' ? Clutter.ActorAlign.END : Clutter.ActorAlign.CENTER);
                }
            } else if (this._position === 'right') {
                this._dockPill.x_align = Clutter.ActorAlign.END;
                if (this._isBarMode || this._islandMode) {
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                } else {
                    this._dockPill.y_align = (this._verticalAlignment === 'top')
                        ? Clutter.ActorAlign.START
                        : (this._verticalAlignment === 'bottom' ? Clutter.ActorAlign.END : Clutter.ActorAlign.CENTER);
                }
            }

            for (const icon of this._appIcons.values()) {
                icon.updatePositionStyle?.(this._position);
            }
            this._activitiesButton?.updatePositionStyle?.(this._position);
            this._nativeActivitiesButton?.updatePositionStyle?.(this._position);
            this._showAppsButton?.updatePositionStyle?.(this._position);
            this._clockTile?.updatePositionStyle?.(this._position);
            this._quickSettingsTile?.updatePositionStyle?.(this._position);
            this._trayArrowButton?.updatePositionStyle?.(this._position);

            this.updatePosition();
            this._applyBarMode();
            this._extension?.updateChromeStruts?.(!this._autohide);
        }

        _getTopbarSettings() {
            if (!this._topbarSettings) {
                this._topbarSettings = getTopbarSettings(this._extension);
                if (this._topbarSettings && this._topbarSettings !== this._settings) {
                    this._topbarSettings.connectObject?.(
                        'changed::launch-custom-app', () => this._syncActivitiesButton(),
                        'changed::custom-app-id', () => this._syncActivitiesButton(),
                        'changed::keep-activities-button', () => this._syncActivitiesButton(),
                        this
                    );
                }
            }
            return this._topbarSettings;
        }

        _syncActivitiesButton() {
            const showActivities = this._settings?.get_boolean('show-activities-button') ?? false;
            const topbarSettings = this._getTopbarSettings();
            const topbarLaunchApp = topbarSettings?.get_boolean('launch-custom-app') ?? false;
            let isCustom = topbarLaunchApp;
            if (topbarLaunchApp && topbarSettings?.settings_schema?.has_key('custom-app-id')) {
                const id = topbarSettings.get_string('custom-app-id').trim();
                if (id === '' || id === 'overview' || id === 'activities')
                    isCustom = false;
            }
            const showNativeActivities = showActivities && isCustom;

            if (this._activitiesButton) {
                this._activitiesButton.visible = showActivities;
                if (!showActivities && this._activitiesButton.get_parent() === this._dockPill) {
                    this._dockPill.remove_child(this._activitiesButton);
                }
            }

            if (this._nativeActivitiesButton) {
                this._nativeActivitiesButton.visible = showNativeActivities;
                if (!showNativeActivities && this._nativeActivitiesButton.get_parent() === this._dockPill) {
                    this._dockPill.remove_child(this._nativeActivitiesButton);
                }
            }

            this._updatePillLayout();

            if (this._extension?.topBar) {
                this._extension.topBar._updateNativeActivitiesVisibility?.();
                return;
            }

            const topActivities = Main.panel?.statusArea?.activities;
            if (topActivities) {
                const targetActor = topActivities.container || topActivities;
                const shouldKeepInTopBar = topbarLaunchApp && topbarKeepActivities;

                if (shouldKeepInTopBar) {
                    targetActor.visible = true;
                } else if (showActivities) {
                    if (this._origTopActivitiesVisible === undefined)
                        this._origTopActivitiesVisible = targetActor.visible;
                    targetActor.visible = false;
                } else {
                    if (this._origTopActivitiesVisible !== undefined)
                        targetActor.visible = this._origTopActivitiesVisible;
                    else
                        targetActor.visible = true;
                }
            }
        }

        _cleanupActivitiesButton() {
            if (this._nativeActivitiesButton && this._nativeActivitiesButton.get_parent() === this._dockPill) {
                this._dockPill.remove_child(this._nativeActivitiesButton);
            }

            if (this._extension?.topBar) {
                this._origTopActivitiesVisible = undefined;
                return;
            }

            const topActivities = Main.panel?.statusArea?.activities;
            if (topActivities) {
                const targetActor = topActivities.container || topActivities;
                const topbarSettings = this._getTopbarSettings();
                const topbarLaunchApp = topbarSettings?.get_boolean('launch-custom-app') ?? false;
                const topbarKeepActivities = topbarSettings?.get_boolean('keep-activities-button') ?? false;
                if (topbarLaunchApp && topbarKeepActivities) {
                    targetActor.visible = true;
                } else if (this._origTopActivitiesVisible !== undefined) {
                    targetActor.visible = this._origTopActivitiesVisible;
                } else {
                    targetActor.visible = true;
                }
            }
            this._origTopActivitiesVisible = undefined;
        }

        _syncClockPosition() {
            const pos = this._settings?.get_string('clock-position') || 'bottom';
            const valid = ['top', 'between-logo-and-apps', 'bottom'];
            this._clockPosition = valid.includes(pos) ? pos : 'bottom';
            this._updatePillLayout();
            this._syncPosition();
        }

        _syncDateFormat() {
            const format = this._settings?.get_string('date-format') || 'default';
            const valid = ['default', 'uppercase-date', 'uppercase-date-year', 'uppercase-datetime'];
            this._dateFormat = valid.includes(format) ? format : 'default';
            this._applyCustomDateFormat();
        }

        _getCustomDateString() {
            const now = GLib.DateTime.new_now_local();
            if (!now)
                return '';

            const weekday = now.format('%A')?.toUpperCase() || '';
            const day = now.get_day_of_month();
            const month = now.format('%B')?.toUpperCase() || '';
            const year = now.get_year();

            if (this._dateFormat === 'uppercase-date') {
                return `${weekday} ${day} ${month}`;
            } else if (this._dateFormat === 'uppercase-date-year') {
                return `${weekday} ${day} ${month} ${year}`;
            } else if (this._dateFormat === 'uppercase-datetime') {
                const format = this._interfaceSettings?.get_string('clock-format') || '24h';
                const is12h = format === '12h';
                const timeStr = is12h ? now.format('%I:%M %p') : now.format('%H:%M');
                return `${weekday} ${day} ${month} ${timeStr}`;
            }
            return '';
        }

        _applyCustomDateFormat() {
            const dm = Main.panel?.statusArea?.dateMenu;
            if (!dm || !this._dmReparented)
                return;

            const label = dm._clockDisplay || dm.label_actor;
            if (!label)
                return;

            if (this._dateFormat === 'default') {
                if (dm._clock?.clock)
                    label.text = dm._clock.clock;
                return;
            }

            const formatted = this._getCustomDateString();
            if (formatted)
                label.text = formatted;
        }

        _updatePillLayout() {
            if (!this._dockPill)
                return;

            const clockPos = this._clockPosition || 'bottom';
            const showActivities = this._settings?.get_boolean('show-activities-button') ?? false;
            const topbarSettings = this._getTopbarSettings();
            const topbarLaunchApp = topbarSettings?.get_boolean('launch-custom-app') ?? false;
            let isCustom = topbarLaunchApp;
            if (topbarLaunchApp && topbarSettings?.settings_schema?.has_key('custom-app-id')) {
                const id = topbarSettings.get_string('custom-app-id').trim();
                if (id === '' || id === 'overview' || id === 'activities')
                    isCustom = false;
            }
            const showNativeActivities = showActivities && isCustom;

            if (this._activitiesButton) {
                this._activitiesButton.visible = showActivities;
            }
            if (this._nativeActivitiesButton) {
                this._nativeActivitiesButton.visible = showNativeActivities;
            }

            if (!this._systemSeparator) {
                this._systemSeparator = new St.Widget({
                    style_class: 'dock-separator system-separator',
                    x_align: Clutter.ActorAlign.CENTER,
                    y_align: Clutter.ActorAlign.CENTER,
                });
            }

            const hasTrailingSystem = (clockPos === 'bottom')
                ? (this._dmReparented || this._qsReparented || this._gpasteReparented)
                : (this._qsReparented || this._gpasteReparented);

            this._systemSeparator.visible = !this._isBarMode && !this._islandMode && hasTrailingSystem;

            const desiredOrder = [];
            desiredOrder.push(this._leadingSpacer);

            const iconsWidget = this._iconsScrollView || this._iconsBox;

            if (clockPos === 'top') {
                if (showActivities && this._activitiesButton)
                    desiredOrder.push(this._activitiesButton);
                if (showNativeActivities && this._nativeActivitiesButton)
                    desiredOrder.push(this._nativeActivitiesButton);
                desiredOrder.push(this._clockBox);
                desiredOrder.push(this._showAppsButton);
                desiredOrder.push(iconsWidget);
                desiredOrder.push(this._trailingSpacer);
                desiredOrder.push(this._systemSeparator);
                desiredOrder.push(this._systemBox);
            } else if (clockPos === 'between-logo-and-apps') {
                if (showActivities && this._activitiesButton)
                    desiredOrder.push(this._activitiesButton);
                if (showNativeActivities && this._nativeActivitiesButton)
                    desiredOrder.push(this._nativeActivitiesButton);
                desiredOrder.push(this._showAppsButton);
                desiredOrder.push(this._clockBox);
                desiredOrder.push(iconsWidget);
                desiredOrder.push(this._trailingSpacer);
                desiredOrder.push(this._systemSeparator);
                desiredOrder.push(this._systemBox);
            } else { // 'bottom'
                if (showActivities && this._activitiesButton)
                    desiredOrder.push(this._activitiesButton);
                if (showNativeActivities && this._nativeActivitiesButton)
                    desiredOrder.push(this._nativeActivitiesButton);
                desiredOrder.push(this._showAppsButton);
                desiredOrder.push(iconsWidget);
                desiredOrder.push(this._trailingSpacer);
                desiredOrder.push(this._systemSeparator);
                desiredOrder.push(this._clockBox);
                desiredOrder.push(this._systemBox);
            }

            if (this._iconsBox && this._iconsScrollView && this._iconsBox.get_parent() === this._dockPill) {
                this._dockPill.remove_child(this._iconsBox);
            }
            if (this._iconsBox && this._iconsScrollView && this._iconsBox.get_parent() !== this._iconsScrollView) {
                this._iconsScrollView.set_child(this._iconsBox);
            }

            for (const actor of desiredOrder) {
                if (actor && actor.get_parent() === this._dockPill)
                    this._dockPill.remove_child(actor);
            }

            for (const actor of desiredOrder) {
                if (actor)
                    this._dockPill.add_child(actor);
            }

            if (!showActivities && this._activitiesButton && this._activitiesButton.get_parent() === this._dockPill) {
                this._dockPill.remove_child(this._activitiesButton);
            }
            if (!showNativeActivities && this._nativeActivitiesButton && this._nativeActivitiesButton.get_parent() === this._dockPill) {
                this._dockPill.remove_child(this._nativeActivitiesButton);
            }
        }

        _syncSystemStatusArea() {
            const showQs = this._settings?.get_boolean('show-quick-settings') ?? false;
            const showDm = this._settings?.get_boolean('show-date-menu') ?? false;

            // Handle DateMenu
            if (showDm && !this._dmReparented) {
                this._reparentDateMenu();
            } else if (!showDm && this._dmReparented) {
                this._restoreDateMenu();
            }

            // Handle QuickSettings
            if (showQs && !this._qsReparented) {
                this._reparentQuickSettings();
            } else if (!showQs && this._qsReparented) {
                this._restoreQuickSettings();
            }

            // Handle GPaste and AppIndicators in bottom mode or vertical/island mode
            const isBottomMode = (this._position === 'bottom');
            const isVertical = this._position === 'left' || this._position === 'right';
            const shouldAdoptTray = this.isTrayAdopted;

            if (shouldAdoptTray) {
                if (isVertical) {
                    this._restoreGPaste();
                    this._trayFlyout?.adoptGPaste();
                    this._trayFlyout?.adoptIndicators();
                } else {
                    this._trayFlyout?.restoreGPaste();
                    this._reparentGPaste();
                    this._trayFlyout?.adoptIndicators();
                }
            } else {
                this._restoreGPaste();
                this._trayFlyout?.restoreGPaste();
                this._trayFlyout?.restoreIndicators();
            }

            if (this._clockBox)
                this._clockBox.visible = this._dmReparented;

            if (this._clockTile)
                this._clockTile.visible = this._dmReparented && isVertical;

            const dm = Main.panel?.statusArea?.dateMenu;
            if (dm?.container && this._dmReparented)
                dm.container.visible = !isVertical;

            if (dm?.menu && this._dmReparented)
                dm.menu.sourceActor = isVertical ? this._clockTile : dm;

            if (this._systemBox)
                this._systemBox.visible = (this._qsReparented || this._gpasteReparented || this.isTrayAdopted);

            this._updateSystemBoxLayout();

            this._updatePillLayout();
            this._syncPosition();

            this._extension?.topBar?._updateBarVisibility?.();
        }

        _reparentQuickSettings() {
            const qs = Main.panel?.statusArea?.quickSettings;
            if (!qs || !qs.container)
                return;

            const container = qs.container;
            this._qsOrigParent = container.get_parent();
            if (!this._qsOrigParent)
                return;

            this._qsOrigIndex = this._qsOrigParent.get_children().indexOf(container);
            this._qsOrigParent.remove_child(container);

            this._qsOrigYAlign = container.y_align;
            this._qsOrigXAlign = container.x_align;
            this._qsOrigYExpand = container.y_expand;
            this._qsOrigXExpand = container.x_expand;
            container.y_align = Clutter.ActorAlign.CENTER;
            container.x_align = Clutter.ActorAlign.CENTER;
            container.y_expand = false;
            container.x_expand = false;

            this._qsBtnOrigYAlign = qs.y_align;
            this._qsBtnOrigXAlign = qs.x_align;
            this._qsBtnOrigYExpand = qs.y_expand;
            this._qsBtnOrigXExpand = qs.x_expand;
            qs.y_align = Clutter.ActorAlign.CENTER;
            qs.x_align = Clutter.ActorAlign.CENTER;
            qs.y_expand = false;
            qs.x_expand = false;

            container.add_style_class_name('dock-system-item');
            container.add_style_class_name('dock-quick-settings-item');
            container.add_style_class_name('dock-item');
            qs.add_style_class_name('dock-item');
            this._systemBox.add_child(container);
            this._qsReparented = true;

            const isVertical = this._position === 'left' || this._position === 'right';
            container.visible = !isVertical;
            if (this._quickSettingsTile)
                this._quickSettingsTile.visible = isVertical;

            if (qs.menu)
                qs.menu.sourceActor = isVertical ? this._quickSettingsTile : qs;

            this._updateMenuSide(qs.menu, this._position);

            if (qs.menu) {
                qs.menu.connectObject?.(
                    'open-state-changed', (_m, open) => this._onMenuStateChanged(open),
                    this
                );
            }
        }

        _restoreQuickSettings() {
            const qs = Main.panel?.statusArea?.quickSettings;
            if (!this._qsReparented || !qs?.container)
                return;

            if (this._quickSettingsTile)
                this._quickSettingsTile.visible = false;

            const container = qs.container;
            container.visible = true;
            container.remove_style_class_name('dock-system-item');
            container.remove_style_class_name('dock-quick-settings-item');
            container.remove_style_class_name('dock-item');
            container.remove_style_class_name('vertical-tile');
            qs.remove_style_class_name('dock-item');
            qs.remove_style_class_name('dock-quick-settings-tile');
            qs.remove_style_class_name('vertical-tile');

            if (this._qsOrigYAlign !== undefined) container.y_align = this._qsOrigYAlign;
            if (this._qsOrigXAlign !== undefined) container.x_align = this._qsOrigXAlign;
            if (this._qsOrigYExpand !== undefined) container.y_expand = this._qsOrigYExpand;
            if (this._qsOrigXExpand !== undefined) container.x_expand = this._qsOrigXExpand;

            if (this._qsBtnOrigYAlign !== undefined) qs.y_align = this._qsBtnOrigYAlign;
            if (this._qsBtnOrigXAlign !== undefined) qs.x_align = this._qsBtnOrigXAlign;
            if (this._qsBtnOrigYExpand !== undefined) qs.y_expand = this._qsBtnOrigYExpand;
            if (this._qsBtnOrigXExpand !== undefined) qs.x_expand = this._qsBtnOrigXExpand;

            if (container.get_parent() === this._systemBox)
                this._systemBox.remove_child(container);

            if (qs.menu && qs.menu.sourceActor === this._quickSettingsTile)
                qs.menu.sourceActor = qs;

            this._restoreMenuSide(qs.menu);
            qs.menu?.disconnectObject?.(this);

            if (this._qsOrigParent && !this._qsOrigParent.is_finalized?.()) {
                const nChildren = this._qsOrigParent.get_n_children();
                if (this._qsOrigIndex >= 0 && this._qsOrigIndex < nChildren)
                    this._qsOrigParent.insert_child_at_index(container, this._qsOrigIndex);
                else
                    this._qsOrigParent.add_child(container);
            }

            this._qsReparented = false;
            this._qsOrigParent = null;
            this._qsOrigIndex = -1;
        }

        _reparentGPaste() {
            if (this._gpasteReparented)
                return;

            const gpaste = Main.panel?.statusArea?.gpaste;
            if (!gpaste || !gpaste.container)
                return;

            const container = gpaste.container;
            this._gpasteOrigParent = container.get_parent();
            if (!this._gpasteOrigParent)
                return;

            this._gpasteOrigIndex = this._gpasteOrigParent.get_children().indexOf(container);
            this._gpasteOrigParent.remove_child(container);

            this._gpasteOrigYAlign = container.y_align;
            this._gpasteOrigXAlign = container.x_align;
            this._gpasteOrigYExpand = container.y_expand;
            this._gpasteOrigXExpand = container.x_expand;
            container.y_align = Clutter.ActorAlign.CENTER;
            container.x_align = Clutter.ActorAlign.CENTER;
            container.y_expand = false;
            container.x_expand = false;

            gpaste.remove_style_class_name?.('gpaste-floating-pill');
            container.remove_style_class_name?.('gpaste-floating-pill');

            container.add_style_class_name('dock-system-item');
            container.add_style_class_name('dock-gpaste-item');
            container.add_style_class_name('dock-item');
            gpaste.add_style_class_name('dock-item');

            this._systemBox.add_child(container);
            this._gpasteReparented = true;

            const isVertical = this._position === 'left' || this._position === 'right';
            container.visible = !isVertical;

            this._updateMenuSide(gpaste.menu, this._position);

            if (gpaste.menu) {
                gpaste.menu.connectObject?.(
                    'open-state-changed', (_m, open) => this._onMenuStateChanged(open),
                    this
                );
            }

            this._gpasteDestroyId = gpaste.connect('destroy', () => {
                this._gpasteReparented = false;
                this._gpasteOrigParent = null;
                this._gpasteOrigIndex = -1;
            });
        }

        _restoreGPaste() {
            const gpaste = Main.panel?.statusArea?.gpaste;
            if (!this._gpasteReparented || !gpaste?.container)
                return;

            if (this._gpasteDestroyId) {
                try { gpaste.disconnect(this._gpasteDestroyId); } catch (_e) {}
                this._gpasteDestroyId = 0;
            }

            const container = gpaste.container;
            container.visible = true;
            container.remove_style_class_name('dock-system-item');
            container.remove_style_class_name('dock-gpaste-item');
            container.remove_style_class_name('dock-item');
            gpaste.remove_style_class_name('dock-item');

            if (this._gpasteOrigYAlign !== undefined) container.y_align = this._gpasteOrigYAlign;
            if (this._gpasteOrigXAlign !== undefined) container.x_align = this._gpasteOrigXAlign;
            if (this._gpasteOrigYExpand !== undefined) container.y_expand = this._gpasteOrigYExpand;
            if (this._gpasteOrigXExpand !== undefined) container.x_expand = this._gpasteOrigXExpand;

            if (container.get_parent() === this._systemBox)
                this._systemBox.remove_child(container);

            this._restoreMenuSide(gpaste.menu);
            gpaste.menu?.disconnectObject?.(this);

            if (this._gpasteOrigParent && !this._gpasteOrigParent.is_finalized?.()) {
                const nChildren = this._gpasteOrigParent.get_n_children();
                if (this._gpasteOrigIndex >= 0 && this._gpasteOrigIndex < nChildren)
                    this._gpasteOrigParent.insert_child_at_index(container, this._gpasteOrigIndex);
                else
                    this._gpasteOrigParent.add_child(container);
            }

            this._gpasteReparented = false;
            this._gpasteOrigParent = null;
            this._gpasteOrigIndex = -1;
        }

        _updateSystemBoxLayout() {
            if (!this._systemBox)
                return;

            const isVertical = this._position === 'left' || this._position === 'right';

            if (isVertical) {
                const showTray = this.isTrayAdopted;
                if (this._trayArrowButton) {
                    this._trayArrowButton.visible = showTray;
                    this._trayArrowButton.updatePositionStyle(this._position);
                }

                if (this._gpasteReparented && Main.panel?.statusArea?.gpaste?.container)
                    Main.panel.statusArea.gpaste.container.visible = false;

                const qs = Main.panel?.statusArea?.quickSettings;
                if (qs?.container && this._qsReparented)
                    qs.container.visible = false;

                if (this._quickSettingsTile)
                    this._quickSettingsTile.visible = this._qsReparented;

                if (qs?.menu && this._qsReparented)
                    qs.menu.sourceActor = this._quickSettingsTile;

                // Enforce vertical ordering inside _systemBox:
                // [ _trayArrowButton ]
                // [ _quickSettingsTile ]
                const desiredChildren = [];
                if (this._trayArrowButton && showTray)
                    desiredChildren.push(this._trayArrowButton);

                if (this._quickSettingsTile && this._qsReparented)
                    desiredChildren.push(this._quickSettingsTile);

                for (const child of desiredChildren) {
                    if (child && child.get_parent() === this._systemBox)
                        this._systemBox.remove_child(child);
                }

                for (const child of desiredChildren) {
                    if (child)
                        this._systemBox.add_child(child);
                }

                this._systemBox.visible = (desiredChildren.length > 0);
                return;
            }

            // Horizontal bottom bar mode
            if (this._quickSettingsTile)
                this._quickSettingsTile.visible = false;

            const qs = Main.panel?.statusArea?.quickSettings;
            if (qs?.container && this._qsReparented) {
                qs.container.visible = true;
                if (qs.menu)
                    qs.menu.sourceActor = qs;
            }

            const gpaste = Main.panel?.statusArea?.gpaste;
            if (gpaste?.container && this._gpasteReparented)
                gpaste.container.visible = true;

            const showQs = this._settings?.get_boolean('show-quick-settings') ?? false;
            if (this._trayArrowButton) {
                this._trayArrowButton.visible = showQs;
                this._trayArrowButton.updatePositionStyle(this._position);
            }

            // Enforce clean ordering inside _systemBox:
            // [ _trayArrowButton ] [ GPaste ] [ QuickSettings ]
            const desiredChildren = [];
            if (this._trayArrowButton && showQs)
                desiredChildren.push(this._trayArrowButton);

            if (this._gpasteReparented && gpaste?.container)
                desiredChildren.push(gpaste.container);

            if (this._qsReparented && qs?.container)
                desiredChildren.push(qs.container);

            for (const child of desiredChildren) {
                if (child && child.get_parent() === this._systemBox)
                    this._systemBox.remove_child(child);
            }

            for (const child of desiredChildren) {
                if (child)
                    this._systemBox.add_child(child);
            }

            this._systemBox.visible = (desiredChildren.length > 0);
        }

        _reparentDateMenu() {
            const dm = Main.panel?.statusArea?.dateMenu;
            if (!dm || !dm.container)
                return;

            const container = dm.container;
            this._dmOrigParent = container.get_parent();
            if (!this._dmOrigParent)
                return;

            this._dmOrigIndex = this._dmOrigParent.get_children().indexOf(container);
            this._dmOrigParent.remove_child(container);

            this._dmOrigYAlign = container.y_align;
            this._dmOrigXAlign = container.x_align;
            this._dmOrigYExpand = container.y_expand;
            this._dmOrigXExpand = container.x_expand;
            container.y_align = Clutter.ActorAlign.CENTER;
            container.x_align = Clutter.ActorAlign.CENTER;
            container.y_expand = false;
            container.x_expand = false;

            this._dmBtnOrigYAlign = dm.y_align;
            this._dmBtnOrigXAlign = dm.x_align;
            this._dmBtnOrigYExpand = dm.y_expand;
            this._dmBtnOrigXExpand = dm.x_expand;
            dm.y_align = Clutter.ActorAlign.CENTER;
            dm.x_align = Clutter.ActorAlign.CENTER;
            dm.y_expand = false;
            dm.x_expand = false;

            container.add_style_class_name('dock-system-item');
            container.add_style_class_name('dock-date-menu-item');

            this._clockBox.add_child(container);
            this._dmReparented = true;

            const isVertical = this._position === 'left' || this._position === 'right';
            container.visible = !isVertical;
            if (this._clockTile)
                this._clockTile.visible = isVertical;

            if (dm.menu)
                dm.menu.sourceActor = isVertical ? this._clockTile : dm;

            this._updateMenuSide(dm.menu, this._position);

            if (dm.menu) {
                dm.menu.connectObject?.(
                    'open-state-changed', (_m, open) => this._onMenuStateChanged(open),
                    this
                );
            }

            if (dm._clock) {
                dm._clock.connectObject?.(
                    'notify::clock', () => this._applyCustomDateFormat(),
                    this
                );
            }
            this._applyCustomDateFormat();
        }

        _restoreDateMenu() {
            const dm = Main.panel?.statusArea?.dateMenu;
            if (!this._dmReparented || !dm?.container)
                return;

            const container = dm.container;
            container.remove_style_class_name('dock-system-item');
            container.remove_style_class_name('dock-date-menu-item');

            if (this._dmOrigYAlign !== undefined) container.y_align = this._dmOrigYAlign;
            if (this._dmOrigXAlign !== undefined) container.x_align = this._dmOrigXAlign;
            if (this._dmOrigYExpand !== undefined) container.y_expand = this._dmOrigYExpand;
            if (this._dmOrigXExpand !== undefined) container.x_expand = this._dmOrigXExpand;

            if (this._dmBtnOrigYAlign !== undefined) dm.y_align = this._dmBtnOrigYAlign;
            if (this._dmBtnOrigXAlign !== undefined) dm.x_align = this._dmBtnOrigXAlign;
            if (this._dmBtnOrigYExpand !== undefined) dm.y_expand = this._dmBtnOrigYExpand;
            if (this._dmBtnOrigXExpand !== undefined) dm.x_expand = this._dmBtnOrigXExpand;

            if (container.get_parent() === this._clockBox)
                this._clockBox.remove_child(container);
            else if (container.get_parent() === this._systemBox)
                this._systemBox.remove_child(container);

            if (this._clockTile)
                this._clockTile.visible = false;

            if (dm._clock)
                dm._clock.disconnectObject?.(this);

            const label = dm._clockDisplay || dm.label_actor;
            if (label && dm._clock?.clock)
                label.text = dm._clock.clock;

            if (dm.menu) {
                if (dm.menu.sourceActor === this._clockTile)
                    dm.menu.sourceActor = dm;
                this._restoreMenuSide(dm.menu);
                dm.menu.disconnectObject?.(this);
            }

            if (this._dmOrigParent) {
                const nChildren = this._dmOrigParent.get_n_children();
                if (this._dmOrigIndex >= 0 && this._dmOrigIndex < nChildren)
                    this._dmOrigParent.insert_child_at_index(container, this._dmOrigIndex);
                else
                    this._dmOrigParent.add_child(container);
            }

            container.visible = !(this._settings?.get_boolean('hide-top-bar') ?? false);
            this._dmReparented = false;
            this._dmOrigParent = null;
            this._dmOrigIndex = -1;
        }

        _updateMenuSide(menu, position) {
            if (!menu)
                return;

            let side;
            switch (position) {
            case 'left':
                side = St.Side.LEFT;
                break;
            case 'right':
                side = St.Side.RIGHT;
                break;
            default: // 'bottom'
                side = St.Side.BOTTOM;
                break;
            }

            if (menu._boxPointer?.updateArrowSide)
                menu._boxPointer.updateArrowSide(side);
            else if (menu._boxPointer)
                menu._boxPointer._arrowSide = side;
            menu._arrowSide = side;
        }

        _restoreMenuSide(menu) {
            if (!menu)
                return;

            if (menu._boxPointer?.updateArrowSide)
                menu._boxPointer.updateArrowSide(St.Side.TOP);
            else if (menu._boxPointer)
                menu._boxPointer._arrowSide = St.Side.TOP;
            menu._arrowSide = St.Side.TOP;
        }

        _cleanupSystemStatusArea() {
            this._restoreGPaste();
            this._trayFlyout?.restoreGPaste();
            this._trayFlyout?.restoreIndicators();
            this._restoreQuickSettings();
            this._restoreDateMenu();

            if (this._systemSeparator) {
                this._systemSeparator.destroy();
                this._systemSeparator = null;
            }

            if (this._clockBox) {
                this._clockBox.remove_all_children();
                this._clockBox.visible = false;
            }

            if (this._systemBox) {
                this._systemBox.remove_all_children();
                this._systemBox.visible = false;
            }
        }

        _syncThemeMode() {
            const rawMode = this._settings?.get_string('theme-mode') || 'material-expressive';
            const allModes = ['material-expressive', 'vanilla-gnome', 'black', 'white'];
            const mode = allModes.includes(rawMode) ? rawMode : 'material-expressive';

            for (const m of allModes) {
                this.remove_style_class_name(`theme-${m}`);
                this._dockPill?.remove_style_class_name(`theme-${m}`);
            }

            this.add_style_class_name(`theme-${mode}`);
            this._dockPill?.add_style_class_name(`theme-${mode}`);
            this._syncColorScheme();
            this._trayFlyout?.syncTheme();
        }

        _syncColorScheme() {
            const isDark = this._interfaceSettings?.get_string('color-scheme') === 'prefer-dark';
            const schemeClass = isDark ? 'scheme-dark' : 'scheme-light';
            for (const s of ['scheme-dark', 'scheme-light']) {
                this.remove_style_class_name(s);
                this._dockPill?.remove_style_class_name(s);
            }
            this.add_style_class_name(schemeClass);
            this._dockPill?.add_style_class_name(schemeClass);
            this._showAppsButton?.updateIcon?.();
            this._trayFlyout?.syncTheme();
        }

        applyThemeClassesToActor(actor) {
            if (!actor)
                return;
            const rawMode = this._settings?.get_string('theme-mode') || 'material-expressive';
            const allModes = ['material-expressive', 'vanilla-gnome', 'black', 'white'];
            const mode = allModes.includes(rawMode) ? rawMode : 'material-expressive';
            const colorName = this._interfaceSettings?.get_string('accent-color') || 'blue';
            const allAccents = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'slate'];
            const isDark = this._interfaceSettings?.get_string('color-scheme') === 'prefer-dark';
            const schemeClass = isDark ? 'scheme-dark' : 'scheme-light';

            for (const m of allModes)
                actor.remove_style_class_name(`theme-${m}`);
            for (const c of allAccents)
                actor.remove_style_class_name(`accent-${c}`);
            for (const s of ['scheme-dark', 'scheme-light'])
                actor.remove_style_class_name(s);

            actor.add_style_class_name(`theme-${mode}`);
            actor.add_style_class_name(`accent-${colorName}`);
            actor.add_style_class_name(schemeClass);
        }

        _syncIslandMode() {
            this._islandMode = this._settings?.get_boolean('island-mode') ?? false;
            if (this._islandMode) {
                this.add_style_class_name('island-mode');
                this._dockPill?.add_style_class_name('island-mode');
            } else {
                this.remove_style_class_name('island-mode');
                this._dockPill?.remove_style_class_name('island-mode');
                if (this._isIslandRevealed) {
                    this._isIslandRevealed = false;
                    this._dockPill.translation_x = 0;
                    this._dockPill.translation_y = 0;
                    this._dockPill.opacity = 255;
                }
            }

            this._extension?.updateDockLayer?.(this._islandMode);
            this._updateBarMode();
            this.updatePosition();
            this._applyBarMode();
            this._updateEdgeTrigger();
            this._showAppsButton?.updateIcon?.();
            this._trayFlyout?.syncTheme();
        }

        _syncVerticalAlignment() {
            const align = this._settings?.get_string('vertical-alignment') || 'center';
            const valid = ['top', 'center', 'bottom'];
            this._verticalAlignment = valid.includes(align) ? align : 'center';

            for (const a of valid) {
                this.remove_style_class_name(`align-${a}`);
                this._dockPill?.remove_style_class_name(`align-${a}`);
            }
            this.add_style_class_name(`align-${this._verticalAlignment}`);
            this._dockPill?.add_style_class_name(`align-${this._verticalAlignment}`);

            if (this._position === 'left' || this._position === 'right') {
                if (this._isBarMode || this._islandMode) {
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                } else if (this._verticalAlignment === 'top') {
                    this._dockPill.y_align = Clutter.ActorAlign.START;
                } else if (this._verticalAlignment === 'bottom') {
                    this._dockPill.y_align = Clutter.ActorAlign.END;
                } else {
                    this._dockPill.y_align = Clutter.ActorAlign.CENTER;
                }
            } else {
                this._dockPill.y_align = Clutter.ActorAlign.END;
            }
        }

        _syncAccentColor() {
            const colorName = this._interfaceSettings?.get_string('accent-color') || 'blue';
            const allColors = ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'slate'];

            for (const c of allColors) {
                this.remove_style_class_name(`accent-${c}`);
                this._dockPill?.remove_style_class_name(`accent-${c}`);
            }

            this.add_style_class_name(`accent-${colorName}`);
            this._dockPill?.add_style_class_name(`accent-${colorName}`);
            this._activitiesButton?._updateLogoIcon?.();
            this._trayFlyout?.syncTheme();
        }

        getPreferredThickness() {
            return this._dockHeight || DOCK_HEIGHT;
        }

        getPreferredHeight() {
            return this.getPreferredThickness();
        }

        updatePosition() {
            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor)
                return;

            const thickness = this.getPreferredThickness();
            const pos = this._position || 'bottom';
            const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;

            if (pos === 'left') {
                // Décalage du pill sous la barre supérieure pour ne pas la chevaucher
                this._dockPill.margin_top = panelHeight;
                if (this._autohide && this._isDockHidden) {
                    this.set_position(monitor.x, monitor.y);
                    this.set_size(4, monitor.height);
                } else {
                    this.set_position(monitor.x, monitor.y);
                    this.set_size(thickness, monitor.height);
                }
            } else if (pos === 'right') {
                this._dockPill.margin_top = panelHeight;
                if (this._autohide && this._isDockHidden) {
                    this.set_position(monitor.x + monitor.width - 4, monitor.y);
                    this.set_size(4, monitor.height);
                } else {
                    this.set_position(monitor.x + monitor.width - thickness, monitor.y);
                    this.set_size(thickness, monitor.height);
                }
            } else {
                // Default: bottom
                this._dockPill.margin_top = 0;
                if (this._autohide && this._isDockHidden) {
                    this.set_position(monitor.x, monitor.y + monitor.height - 4);
                    this.set_size(monitor.width, 4);
                } else {
                    this.set_position(monitor.x, monitor.y + monitor.height - thickness);
                    this.set_size(monitor.width, thickness);
                }
            }

            const isVertical = (pos === 'left' || pos === 'right');
            if (this._isBarMode || (isVertical && this._islandMode))
                this._applyBarMode();
            else
                this._updateIconsScroll();

            this._updateEdgeTrigger();
        }

        _redisplay() {
            const favorites = this._appFavorites.getFavorites();
            const running = this._appSystem.get_running();

            const favoriteIds = new Set(favorites.map(app => app.get_id()));
            const nonFavoriteRunning = running.filter(app => !favoriteIds.has(app.get_id()));

            // The complete set of apps that should currently be in the dock
            const targetApps = [...favorites, ...nonFavoriteRunning];
            const targetIds = new Set(targetApps.map(app => app.get_id()));

            // 1. Destroy and delete icons that are no longer favorites and no longer running
            for (const [id, icon] of this._appIcons.entries()) {
                if (!targetIds.has(id)) {
                    if (icon.get_parent() === this._iconsBox)
                        this._iconsBox.remove_child(icon);
                    icon.destroy();
                    this._appIcons.delete(id);
                }
            }

            // 2. Remove all remaining children from _iconsBox WITHOUT destroying them
            this._iconsBox.remove_all_children();

            // 3. Add favorite icons in order
            for (const app of favorites) {
                const id = app.get_id();
                let icon = this._appIcons.get(id);
                if (!icon) {
                    icon = new DockAppIcon(app, this._iconSize, this);
                    this._appIcons.set(id, icon);
                } else {
                    icon.setIconSize(this._iconSize);
                }
                icon.set_x_expand(false);
                icon.set_y_expand(false);
                icon.updatePositionStyle?.(this._position || 'bottom');
                this._iconsBox.add_child(icon);
            }

            // 4. Separator if both favorites and running non-favorites exist
            if (favorites.length > 0 && nonFavoriteRunning.length > 0) {
                if (!this._separator) {
                    this._separator = new St.Widget({
                        style_class: 'dock-separator',
                    });
                }
                this._separator.set_x_expand(false);
                this._separator.set_y_expand(false);
                if (this._position === 'left' || this._position === 'right') {
                    this._separator.x_align = Clutter.ActorAlign.CENTER;
                    this._separator.y_align = Clutter.ActorAlign.FILL;
                } else {
                    this._separator.y_align = Clutter.ActorAlign.CENTER;
                    this._separator.x_align = Clutter.ActorAlign.FILL;
                }
                this._iconsBox.add_child(this._separator);
            }

            // 5. Add running non-favorite apps in order
            for (const app of nonFavoriteRunning) {
                const id = app.get_id();
                let icon = this._appIcons.get(id);
                if (!icon) {
                    icon = new DockAppIcon(app, this._iconSize, this);
                    this._appIcons.set(id, icon);
                } else {
                    icon.setIconSize(this._iconSize);
                }
                icon.set_x_expand(false);
                icon.set_y_expand(false);
                icon.updatePositionStyle?.(this._position || 'bottom');
                this._iconsBox.add_child(icon);
            }

            this._updateActiveWindow();
            this._scheduleBarModeUpdate();
            if (this._isBarMode)
                this._applyBarMode();
            this._updateIconsScroll();
            this._iconsBox.queue_relayout();
            this._iconsScrollView?.queue_relayout();
            this._dockPill.queue_relayout();
        }

        _updateActiveWindow() {
            const focusWindow = global.display.focus_window;
            for (const icon of this._appIcons.values()) {
                icon.updateActiveState(focusWindow);
            }
        }

        _syncExtendOnMaximize() {
            this._extendOnMaximize = this._settings?.get_boolean('extend-on-maximize') ?? true;
            this._scheduleBarModeUpdate();
        }

        _syncAlwaysBarMode() {
            this._alwaysBarMode = this._settings?.get_boolean('always-bar-mode') ?? false;
            this._scheduleBarModeUpdate();
        }

        _syncBarIconsAlignment() {
            const alignment = this._settings?.get_string('bar-icons-alignment') || 'center';
            const valid = ['center', 'left'];
            this._barIconsAlignment = valid.includes(alignment) ? alignment : 'center';
            if (this._isBarMode)
                this._applyBarMode();
        }

        _onWorkspaceChanged() {
            this._extension?.ensureDockZOrder?.();
            this._trackWorkspaceWindows();
            this._updateActiveWindow();
            this._scheduleBarModeUpdate();
        }

        _onWindowCreated(win) {
            this._extension?.ensureDockZOrder?.();
            this._trackWindow(win);
            this._scheduleBarModeUpdate();
        }

        _trackWorkspaceWindows() {
            if (this._trackedWindows) {
                for (const win of this._trackedWindows) {
                    win.disconnectObject?.(this);
                }
                this._trackedWindows.clear();
            } else {
                this._trackedWindows = new Set();
            }

            const ws = global.workspace_manager.get_active_workspace();
            if (!ws)
                return;

            const windows = ws.list_windows();
            for (const win of windows) {
                this._trackWindow(win);
            }
        }

        _trackWindow(win) {
            if (!win || this._trackedWindows?.has(win))
                return;

            this._trackedWindows.add(win);
            win.connectObject(
                'notify::maximized-horizontally', () => this._scheduleBarModeUpdate(),
                'notify::maximized-vertically', () => this._scheduleBarModeUpdate(),
                'notify::fullscreen', () => this._scheduleBarModeUpdate(),
                'notify::minimized', () => this._scheduleBarModeUpdate(),
                'unmanaged', () => {
                    this._trackedWindows?.delete(win);
                    this._scheduleBarModeUpdate();
                },
                this
            );
        }

        _hasMaximizedOrFullscreenWindow() {
            const primaryMonitorIndex = Main.layoutManager.primaryIndex;
            const ws = global.workspace_manager.get_active_workspace();
            if (!ws)
                return false;

            const windows = ws.list_windows();
            for (const win of windows) {
                if (!win)
                    continue;

                // Ignorer les fenêtres en cours de fermeture / destruction
                if (win.unmanaging || !win.get_compositor_private?.())
                    continue;

                // Uniquement les fenêtres sur l'écran principal où se trouve le dock
                if (win.get_monitor() !== primaryMonitorIndex)
                    continue;

                // Ignorer les fenêtres minimisées ou masquées
                if (win.minimized || win.is_hidden())
                    continue;

                // Ignorer les fenêtres non-normales (dialogues, popups, splash, etc.)
                const winType = win.get_window_type();
                if (winType !== Meta.WindowType.NORMAL)
                    continue;

                // Fenêtre en plein écran (F11 / vidéo / jeu)
                if (win.is_fullscreen())
                    return true;

                // Fenêtre qui prend tout l'écran (maximisée horizontalement ET verticalement)
                const isFullyMaximized = (win.maximized_horizontally && win.maximized_vertically) ||
                    (typeof win.get_maximize_flags === 'function' &&
                        (win.get_maximize_flags() & Meta.MaximizeFlags.BOTH) === Meta.MaximizeFlags.BOTH);

                if (isFullyMaximized)
                    return true;
            }

            return false;
        }

        _scheduleBarModeUpdate() {
            if (this._barModeUpdateId)
                return;

            this._barModeUpdateId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._barModeUpdateId = 0;
                this._updateBarMode();
                return GLib.SOURCE_REMOVE;
            });
        }

        _updateBarMode() {
            const shouldBeBar = !this._islandMode && !this._autohide && (this._alwaysBarMode || (this._extendOnMaximize && this._hasMaximizedOrFullscreenWindow()));
            if (this._isBarMode === shouldBeBar) {
                if (this._islandMode && (this._position === 'left' || this._position === 'right'))
                    this._applyBarMode();
                return;
            }

            this._isBarMode = shouldBeBar;
            this._applyBarMode();
        }

        _applyBarMode() {
            const monitor = Main.layoutManager.primaryMonitor;
            const thickness = this.getPreferredThickness();
            const isVertical = this._position === 'left' || this._position === 'right';
            const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
            const availableHeight = monitor ? Math.max(0, monitor.height - panelHeight) : 0;

            if (this._isBarMode && monitor) {
                this.add_style_class_name('mode-bar');
                this._dockPill.add_style_class_name('mode-bar');

                const alignment = this._barIconsAlignment || 'center';
                const isLeftAligned = (alignment === 'left');

                if (isLeftAligned) {
                    this.add_style_class_name('bar-align-left');
                    this._dockPill.add_style_class_name('bar-align-left');
                } else {
                    this.remove_style_class_name('bar-align-left');
                    this._dockPill.remove_style_class_name('bar-align-left');
                }

                if (this._position === 'bottom') {
                    this._dockPill.width = monitor.width;
                    this._dockPill.height = thickness;
                    this._dockPill.x_align = Clutter.ActorAlign.FILL;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                    const padLeft = isLeftAligned ? '2px' : '14px';
                    this._dockPill.set_style(`border-radius: 0px !important; border-bottom: none !important; border-left: none !important; border-right: none !important; margin: 0px !important; padding-left: ${padLeft} !important; padding-right: 14px !important;`);
                } else if (this._position === 'left') {
                    this._dockPill.width = thickness;
                    this._dockPill.height = availableHeight;
                    this._dockPill.x_align = Clutter.ActorAlign.FILL;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                    const padTop = isLeftAligned ? '2px' : '10px';
                    this._dockPill.set_style(`border-radius: 0px !important; border-left: none !important; border-top: none !important; border-bottom: none !important; margin: 0px !important; padding-top: ${padTop} !important; padding-bottom: 10px !important;`);
                } else if (this._position === 'right') {
                    this._dockPill.width = thickness;
                    this._dockPill.height = availableHeight;
                    this._dockPill.x_align = Clutter.ActorAlign.FILL;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                    const padTop = isLeftAligned ? '2px' : '10px';
                    this._dockPill.set_style(`border-radius: 0px !important; border-right: none !important; border-top: none !important; border-bottom: none !important; margin: 0px !important; padding-top: ${padTop} !important; padding-bottom: 10px !important;`);
                }

                if (alignment === 'center') {
                    this._leadingSpacer.visible = true;
                    this._leadingSpacer.x_expand = !isVertical;
                    this._leadingSpacer.y_expand = isVertical;
                    this._leadingSpacer.width = 0;
                    this._leadingSpacer.height = 0;

                    this._trailingSpacer.visible = true;
                    this._trailingSpacer.x_expand = !isVertical;
                    this._trailingSpacer.y_expand = isVertical;
                    this._trailingSpacer.width = 0;
                    this._trailingSpacer.height = 0;

                    this._iconsBox.x_align = Clutter.ActorAlign.CENTER;
                } else if (alignment === 'left') {
                    this._leadingSpacer.visible = false;
                    this._leadingSpacer.x_expand = false;
                    this._leadingSpacer.y_expand = false;
                    this._leadingSpacer.width = 0;
                    this._leadingSpacer.height = 0;

                    this._trailingSpacer.visible = true;
                    this._trailingSpacer.x_expand = !isVertical;
                    this._trailingSpacer.y_expand = isVertical;
                    this._trailingSpacer.width = 0;
                    this._trailingSpacer.height = 0;

                    this._iconsBox.x_align = Clutter.ActorAlign.START;
                    if (this._iconsScrollView)
                        this._iconsScrollView.x_align = Clutter.ActorAlign.START;
                }
            } else {
                this.remove_style_class_name('mode-bar');
                this._dockPill.remove_style_class_name('mode-bar');
                this.remove_style_class_name('bar-align-left');
                this._dockPill.remove_style_class_name('bar-align-left');

                if (isVertical && this._islandMode && monitor) {
                    this._dockPill.set_style('margin: 0px !important; padding-top: 10px !important; padding-bottom: 10px !important;');
                    this._dockPill.width = thickness;
                    this._dockPill.height = availableHeight;
                    this._dockPill.x_align = (this._position === 'left') ? Clutter.ActorAlign.START : Clutter.ActorAlign.END;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;

                    this._leadingSpacer.visible = false;
                    this._leadingSpacer.x_expand = false;
                    this._leadingSpacer.y_expand = false;
                    this._leadingSpacer.width = 0;
                    this._leadingSpacer.height = 0;

                    this._trailingSpacer.visible = true;
                    this._trailingSpacer.x_expand = false;
                    this._trailingSpacer.y_expand = true;
                    this._trailingSpacer.width = 0;
                    this._trailingSpacer.height = 0;

                    this._iconsBox.x_align = Clutter.ActorAlign.CENTER;
                    if (this._iconsScrollView) {
                        this._iconsScrollView.x_align = Clutter.ActorAlign.FILL;
                        this._iconsScrollView.y_align = Clutter.ActorAlign.START;
                    }
                } else {
                    this._dockPill.set_style(null);
                    this._dockPill.width = -1;
                    this._dockPill.height = -1;

                    this._leadingSpacer.visible = false;
                    this._leadingSpacer.x_expand = false;
                    this._leadingSpacer.y_expand = false;
                    this._leadingSpacer.width = 0;
                    this._leadingSpacer.height = 0;

                    this._trailingSpacer.visible = false;
                    this._trailingSpacer.x_expand = false;
                    this._trailingSpacer.y_expand = false;
                    this._trailingSpacer.width = 0;
                    this._trailingSpacer.height = 0;

                    if (this._position === 'bottom') {
                        this._dockPill.x_align = Clutter.ActorAlign.CENTER;
                        this._dockPill.y_align = Clutter.ActorAlign.END;
                    } else if (this._position === 'left') {
                        this._dockPill.x_align = Clutter.ActorAlign.START;
                        if (this._verticalAlignment === 'top')
                            this._dockPill.y_align = Clutter.ActorAlign.START;
                        else if (this._verticalAlignment === 'bottom')
                            this._dockPill.y_align = Clutter.ActorAlign.END;
                        else
                            this._dockPill.y_align = Clutter.ActorAlign.CENTER;
                    } else if (this._position === 'right') {
                        this._dockPill.x_align = Clutter.ActorAlign.END;
                        if (this._verticalAlignment === 'top')
                            this._dockPill.y_align = Clutter.ActorAlign.START;
                        else if (this._verticalAlignment === 'bottom')
                            this._dockPill.y_align = Clutter.ActorAlign.END;
                        else
                            this._dockPill.y_align = Clutter.ActorAlign.CENTER;
                    }

                    this._iconsBox.x_align = Clutter.ActorAlign.CENTER;
                    if (this._iconsScrollView) {
                        this._iconsScrollView.x_align = isVertical ? Clutter.ActorAlign.FILL : Clutter.ActorAlign.CENTER;
                        this._iconsScrollView.y_align = isVertical ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.FILL;
                    }
                }
            }

            this._activitiesButton?.set_x_expand(false);
            this._activitiesButton?.set_y_expand(false);
            this._showAppsButton?.set_x_expand(false);
            this._showAppsButton?.set_y_expand(false);
            this._iconsBox.set_x_expand(false);
            this._iconsBox.set_y_expand(false);
            this._iconsScrollView?.set_x_expand(false);
            this._iconsScrollView?.set_y_expand(false);

            this._updatePillLayout();
            this._updateIconsScroll();
            this._iconsBox.queue_relayout();
            this._iconsScrollView?.queue_relayout();
            this._dockPill.queue_relayout();
            this.queue_relayout();
        }

        _flashScrollbar() {
            if (!this._iconsScrollView)
                return;

            this._iconsScrollView.add_style_class_name('is-scrolling');

            const isVertical = this._position === 'left' || this._position === 'right';
            const vsb = this._iconsScrollView.get_vscroll_bar?.();
            const hsb = this._iconsScrollView.get_hscroll_bar?.();
            const activeSb = isVertical ? vsb : hsb;
            const inactiveSb = isVertical ? hsb : vsb;

            if (inactiveSb) {
                inactiveSb.remove_all_transitions?.();
                inactiveSb.opacity = 0;
            }

            if (activeSb) {
                activeSb.remove_all_transitions?.();
                activeSb.ease?.({
                    opacity: 255,
                    duration: 150,
                    mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                });
            }

            if (this._scrollbarTimeoutId) {
                GLib.source_remove(this._scrollbarTimeoutId);
                this._scrollbarTimeoutId = 0;
            }

            this._scrollbarTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
                this._scrollbarTimeoutId = 0;
                this._iconsScrollView?.remove_style_class_name('is-scrolling');

                const curIsVertical = (this._position === 'left' || this._position === 'right');
                const curVsb = this._iconsScrollView?.get_vscroll_bar?.();
                const curHsb = this._iconsScrollView?.get_hscroll_bar?.();
                const curActiveSb = curIsVertical ? curVsb : curHsb;

                if (curActiveSb && !curActiveSb.hover) {
                    curActiveSb.remove_all_transitions?.();
                    curActiveSb.ease?.({
                        opacity: 0,
                        duration: 350,
                        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                    });
                }
                return GLib.SOURCE_REMOVE;
            });
        }

        _onIconsScroll(event) {
            const isVertical = this._position === 'left' || this._position === 'right';
            const adj = isVertical
                ? (this._iconsScrollView?.vadjustment ?? this._iconsScrollView?.get_vscroll_bar?.()?.get_adjustment?.())
                : (this._iconsScrollView?.hadjustment ?? this._iconsScrollView?.get_hscroll_bar?.()?.get_adjustment?.());

            if (!adj || adj.upper <= adj.page_size)
                return Clutter.EVENT_PROPAGATE;

            this._flashScrollbar();

            // Hide tooltips while scrolling to prevent floating ghost labels
            for (const icon of this._appIcons.values()) {
                icon._hideTooltip?.();
            }

            const direction = event.get_scroll_direction();
            const step = this._iconSize ? (this._iconSize + 14) : 56;

            if (direction === Clutter.ScrollDirection.UP || (!isVertical && direction === Clutter.ScrollDirection.LEFT)) {
                adj.value = Math.max(adj.lower, adj.value - step);
                return Clutter.EVENT_STOP;
            } else if (direction === Clutter.ScrollDirection.DOWN || (!isVertical && direction === Clutter.ScrollDirection.RIGHT)) {
                adj.value = Math.min(adj.upper - adj.page_size, adj.value + step);
                return Clutter.EVENT_STOP;
            } else if (direction === Clutter.ScrollDirection.SMOOTH) {
                const [dx, dy] = event.get_scroll_delta();
                const delta = isVertical
                    ? (Math.abs(dy) > 0 ? dy : dx)
                    : (Math.abs(dx) > 0 ? dx : dy);
                const target = adj.value + delta * step;
                adj.value = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, target));
                return Clutter.EVENT_STOP;
            }

            return Clutter.EVENT_PROPAGATE;
        }

        _updateIconsScroll() {
            if (!this._iconsScrollView || !this._iconsBox)
                return;

            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor)
                return;

            const isVertical = this._position === 'left' || this._position === 'right';
            const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;
            const availableHeight = Math.max(0, monitor.height - panelHeight);

            if (isVertical) {
                // Vertical dock (Left or Right)
                let topHeight = 0;
                let bottomHeight = 0;
                let isBeforeIcons = true;

                for (const child of this._dockPill.get_children()) {
                    if (!child || !child.visible || child === this._leadingSpacer || child === this._trailingSpacer)
                        continue;
                    if (child === this._iconsScrollView || child === this._iconsBox) {
                        isBeforeIcons = false;
                        continue;
                    }
                    const [, natH] = child.get_preferred_height(-1);
                    const h = (natH > 0 ? natH : (this._iconSize + 16)) + 8;
                    if (isBeforeIcons)
                        topHeight += h;
                    else
                        bottomHeight += h;
                }

                const nonIconsHeight = topHeight + bottomHeight;
                let maxIconsHeight;

                if (this._isBarMode) {
                    // Bar mode vertical: dock spans full available height
                    if (this._verticalAlignment === 'top') {
                        maxIconsHeight = Math.max(120, availableHeight - topHeight - bottomHeight - 48);
                    } else if (this._verticalAlignment === 'bottom') {
                        maxIconsHeight = Math.max(120, availableHeight - topHeight - bottomHeight - 48);
                    } else {
                        // Centered: keep icons centered without hitting either end
                        const maxSideMargin = Math.max(topHeight, bottomHeight) + 24;
                        maxIconsHeight = Math.max(120, availableHeight - (2 * maxSideMargin));
                    }
                } else if (this._islandMode) {
                    // Island mode vertical: islands take full height of screen with scrolling when needed
                    maxIconsHeight = Math.max(120, availableHeight - topHeight - bottomHeight - 48);
                } else {
                    // Floating dock mode: scale dynamically with available screen height
                    const maxDockAvailable = Math.max(120, Math.min(
                        Math.floor(availableHeight * 0.85) - nonIconsHeight,
                        availableHeight - nonIconsHeight - 64
                    ));
                    maxIconsHeight = Math.max(120, maxDockAvailable);
                }

                const iconSlotHeight = this._iconSize + 16;
                const [, naturalIconsHeight] = this._iconsBox.get_preferred_height(-1);
                const nIcons = this._iconsBox.get_n_children();
                const estimatedIconsHeight = nIcons * iconSlotHeight;
                const requiredIconsHeight = Math.max(naturalIconsHeight, estimatedIconsHeight);

                this._iconsScrollView.set_width(-1);
                this._iconsScrollView.x_align = Clutter.ActorAlign.FILL;
                this._iconsScrollView.hscrollbar_policy = St.PolicyType.NEVER;

                if (requiredIconsHeight > maxIconsHeight) {
                    this._iconsScrollView.set_height(maxIconsHeight);
                    this._iconsScrollView.vscrollbar_policy = St.PolicyType.AUTOMATIC;
                    this._iconsScrollView.add_style_class_name('scrolling-active');
                    this._dockPill.add_style_class_name('dock-has-scroll');

                    const vsb = this._iconsScrollView.get_vscroll_bar?.();
                    if (vsb && !this._scrollbarTimeoutId && !vsb.hover)
                        vsb.opacity = 0;

                    const vadj = this._iconsScrollView.vadjustment;
                    if (vadj && vadj.value > vadj.upper - vadj.page_size) {
                        vadj.value = Math.max(vadj.lower, vadj.upper - vadj.page_size);
                    }
                } else {
                    this._iconsScrollView.set_height(-1);
                    this._iconsScrollView.vscrollbar_policy = St.PolicyType.NEVER;
                    this._iconsScrollView.remove_style_class_name('scrolling-active');
                    this._iconsScrollView.remove_style_class_name('is-scrolling');
                    this._dockPill.remove_style_class_name('dock-has-scroll');

                    const vsb = this._iconsScrollView.get_vscroll_bar?.();
                    if (vsb)
                        vsb.opacity = 0;

                    const vadj = this._iconsScrollView.vadjustment;
                    if (vadj && vadj.value > vadj.lower)
                        vadj.value = vadj.lower;
                }
            } else {
                // Horizontal dock (Bottom)
                let leftWidth = 0;
                let rightWidth = 0;
                let isBeforeIcons = true;

                for (const child of this._dockPill.get_children()) {
                    if (!child || !child.visible || child === this._leadingSpacer || child === this._trailingSpacer)
                        continue;
                    if (child === this._iconsScrollView || child === this._iconsBox) {
                        isBeforeIcons = false;
                        continue;
                    }
                    const [, natW] = child.get_preferred_width(-1);
                    const w = (natW > 0 ? natW : (this._iconSize + 16)) + 8;
                    if (isBeforeIcons)
                        leftWidth += w;
                    else
                        rightWidth += w;
                }

                const nonIconsWidth = leftWidth + rightWidth;
                let maxIconsWidth;

                if (this._isBarMode) {
                    const isLeftAligned = (this._barIconsAlignment === 'left');
                    if (isLeftAligned) {
                        // Left-aligned: space between left controls and right controls
                        maxIconsWidth = Math.max(160, monitor.width - leftWidth - rightWidth - 60);
                    } else {
                        // Centered: keep icons centered without colliding with side controls
                        const maxSideMargin = Math.max(leftWidth, rightWidth) + 30;
                        maxIconsWidth = Math.max(160, monitor.width - (2 * maxSideMargin));
                    }
                } else {
                    // Floating dock mode: scale dynamically with available screen width
                    const maxDockAvailable = Math.max(160, Math.min(
                        Math.floor(monitor.width * 0.85) - nonIconsWidth,
                        monitor.width - nonIconsWidth - 64
                    ));
                    maxIconsWidth = Math.max(160, maxDockAvailable);
                }

                const iconSlotWidth = this._iconSize + 16; // icon + padding + spacing

                const [, naturalIconsWidth] = this._iconsBox.get_preferred_width(-1);
                const nIcons = this._iconsBox.get_n_children();
                const estimatedIconsWidth = nIcons * iconSlotWidth;
                const requiredIconsWidth = Math.max(naturalIconsWidth, estimatedIconsWidth);

                this._iconsScrollView.set_height(-1);
                this._iconsScrollView.y_align = Clutter.ActorAlign.FILL;
                this._iconsScrollView.vscrollbar_policy = St.PolicyType.NEVER;

                if (requiredIconsWidth > maxIconsWidth) {
                    this._iconsScrollView.set_width(maxIconsWidth);
                    this._iconsScrollView.hscrollbar_policy = St.PolicyType.AUTOMATIC;
                    this._iconsScrollView.add_style_class_name('scrolling-active');
                    this._dockPill.add_style_class_name('dock-has-scroll');

                    const hsb = this._iconsScrollView.get_hscroll_bar?.();
                    if (hsb && !this._scrollbarTimeoutId && !hsb.hover)
                        hsb.opacity = 0;

                    const hadj = this._iconsScrollView.hadjustment;
                    if (hadj && hadj.value > hadj.upper - hadj.page_size) {
                        hadj.value = Math.max(hadj.lower, hadj.upper - hadj.page_size);
                    }
                } else {
                    this._iconsScrollView.set_width(-1);
                    this._iconsScrollView.hscrollbar_policy = St.PolicyType.NEVER;
                    this._iconsScrollView.remove_style_class_name('scrolling-active');
                    this._iconsScrollView.remove_style_class_name('is-scrolling');
                    this._dockPill.remove_style_class_name('dock-has-scroll');

                    const hsb = this._iconsScrollView.get_hscroll_bar?.();
                    if (hsb)
                        hsb.opacity = 0;

                    const hadj = this._iconsScrollView.hadjustment;
                    if (hadj && hadj.value > hadj.lower)
                        hadj.value = hadj.lower;
                }
            }

            this._iconsScrollView.queue_relayout();
            this._dockPill.queue_relayout();
        }

        _ensureActorVisibleInScrollView(actor) {
            if (!this._iconsScrollView || !actor)
                return;

            const isVertical = this._position === 'left' || this._position === 'right';
            const adj = isVertical ? this._iconsScrollView.vadjustment : this._iconsScrollView.hadjustment;
            if (!adj || adj.upper <= adj.page_size)
                return;

            const box = actor.get_allocation_box();
            if (isVertical) {
                const top = box.y1;
                const bottom = box.y2;
                if (top < adj.value) {
                    adj.value = Math.max(adj.lower, top);
                } else if (bottom > adj.value + adj.page_size) {
                    adj.value = Math.min(adj.upper - adj.page_size, bottom - adj.page_size);
                }
            } else {
                const left = box.x1;
                const right = box.x2;
                if (left < adj.value) {
                    adj.value = Math.max(adj.lower, left);
                } else if (right > adj.value + adj.page_size) {
                    adj.value = Math.min(adj.upper - adj.page_size, right - adj.page_size);
                }
            }
        }

        // Drag-and-drop support: reorder favorites inside Arrera Dock
        handleDragOver(source, _actor, x, y, _step) {
            const app = source.app;
            if (!app)
                return DND.DragMotionResult.NO_DROP;

            if (this._iconsScrollView) {
                const isVertical = this._position === 'left' || this._position === 'right';
                const adj = isVertical ? this._iconsScrollView.vadjustment : this._iconsScrollView.hadjustment;
                if (adj && adj.upper > adj.page_size) {
                    const coord = isVertical ? y : x;
                    const edgeThreshold = 30;
                    if (coord < edgeThreshold) {
                        adj.value = Math.max(adj.lower, adj.value - 15);
                        this._flashScrollbar();
                    } else if (coord > (isVertical ? this._iconsScrollView.height : this._iconsScrollView.width) - edgeThreshold) {
                        adj.value = Math.min(adj.upper - adj.page_size, adj.value + 15);
                        this._flashScrollbar();
                    }
                }
            }

            return DND.DragMotionResult.MOVE_DROP;
        }

        acceptDrop(source, _actor, x, y, _time) {
            const app = source.app;
            if (!app)
                return false;

            const id = app.get_id();
            const favorites = this._appFavorites.getFavorites();

            const isVertical = this._position === 'left' || this._position === 'right';
            const scrollOffset = isVertical
                ? (this._iconsScrollView?.vadjustment?.value || 0)
                : (this._iconsScrollView?.hadjustment?.value || 0);
            const coord = (isVertical ? y : x) + scrollOffset;
            const totalSize = isVertical ? this._iconsBox.height : this._iconsBox.width;

            let pos = Math.min(
                Math.floor((coord / Math.max(1, totalSize)) * favorites.length),
                favorites.length
            );

            if (this._appFavorites.isFavorite(id))
                this._appFavorites.moveFavoriteToPos(id, pos);
            else
                this._appFavorites.addFavoriteAtPos(id, pos);

            return true;
        }

        destroy() {
            if (this._autohideTimeoutId) {
                GLib.source_remove(this._autohideTimeoutId);
                this._autohideTimeoutId = 0;
            }

            if (this._scrollbarTimeoutId) {
                GLib.source_remove(this._scrollbarTimeoutId);
                this._scrollbarTimeoutId = 0;
            }

            if (this._barModeUpdateId) {
                GLib.source_remove(this._barModeUpdateId);
                this._barModeUpdateId = 0;
            }

            if (this._edgeLeaveTimeoutId) {
                GLib.source_remove(this._edgeLeaveTimeoutId);
                this._edgeLeaveTimeoutId = 0;
            }

            if (this._edgeTrigger) {
                if (Main.layoutManager.uiGroup.contains(this._edgeTrigger))
                    Main.layoutManager.removeChrome(this._edgeTrigger);
                this._edgeTrigger.destroy();
                this._edgeTrigger = null;
            }

            Main.overview.disconnectObject(this);
            const controls = Main.overview._overview?._controls;
            if (controls?._stateAdjustment)
                controls._stateAdjustment.disconnectObject(this);

            if (this._trackedWindows) {
                for (const win of this._trackedWindows) {
                    win.disconnectObject?.(this);
                }
                this._trackedWindows.clear();
                this._trackedWindows = null;
            }

            global.window_manager.disconnectObject(this);

            this._appFavorites.disconnectObject(this);
            this._appSystem.disconnectObject(this);
            global.display.disconnectObject(this);
            global.workspace_manager.disconnectObject(this);

            if (this._settings) {
                this._settings.disconnectObject(this);
                this._settings = null;
            }

            for (const icon of this._appIcons.values()) {
                icon.destroy();
            }
            this._appIcons.clear();

            if (this._separator) {
                this._separator.destroy();
                this._separator = null;
            }

            this._cleanupActivitiesButton();
            this._cleanupSystemStatusArea();

            if (this._trayFlyout) {
                this._trayFlyout.destroy();
                this._trayFlyout = null;
            }

            if (this._trayArrowButton) {
                this._trayArrowButton.destroy();
                this._trayArrowButton = null;
            }

            if (this._nativeActivitiesButton) {
                this._nativeActivitiesButton.destroy();
                this._nativeActivitiesButton = null;
            }

            if (this._clockTile) {
                this._clockTile.destroy();
                this._clockTile = null;
            }

            if (this._quickSettingsTile) {
                this._quickSettingsTile.destroy();
                this._quickSettingsTile = null;
            }

            if (this._clockBox) {
                this._clockBox.destroy();
                this._clockBox = null;
            }

            if (this._systemBox) {
                this._systemBox.destroy();
                this._systemBox = null;
            }

            if (this._iconsScrollView) {
                this._iconsScrollView.destroy();
                this._iconsScrollView = null;
            }

            if (this._interfaceSettings) {
                this._interfaceSettings.disconnectObject(this);
                this._interfaceSettings = null;
            }

            Main.panel.disconnectObject?.(this);
            Main.panel?._rightBox?.disconnectObject?.(this);
            Main.panel?._leftBox?.disconnectObject?.(this);
            Main.extensionManager?.disconnectObject?.(this);

            if (this._topbarSettings) {
                if (this._topbarSettings !== this._settings)
                    this._topbarSettings.disconnectObject?.(this);
                this._topbarSettings = null;
            }

            if (global.window_group.contains(this)) {
                global.window_group.remove_child(this);
            } else if (Main.layoutManager.overviewGroup?.contains(this)) {
                Main.layoutManager.overviewGroup.remove_child(this);
            } else if (Main.layoutManager.uiGroup.contains(this)) {
                Main.layoutManager.removeChrome(this);
            }

            super.destroy();
        }
    });
