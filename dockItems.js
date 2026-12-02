/* dockItems.js
 *
 * Arrera Dock - Composants individuels du dock (icônes, boutons, horloge, tuiles)
 * Distribution Arrera Blue
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
import GnomeDesktop from 'gi://GnomeDesktop?version=4.0';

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

export const DEFAULT_ICON_SIZE = SIZES.medium.iconSize;
export const DOCK_HEIGHT = SIZES.medium.dockHeight;
export const VALID_DOCK_POSITIONS = ['top', 'bottom', 'left', 'right'];

/**
 * Applies the `position-<pos>` style class and sets the pivot point on a dock item.
 */
export function _applyPositionClassAndPivot(actor, position) {
    for (const p of VALID_DOCK_POSITIONS)
        actor.remove_style_class_name(`position-${p}`);
    actor.add_style_class_name(`position-${position}`);

    if (position === 'left') {
        actor.set_pivot_point(0.0, 0.5);
    } else if (position === 'right') {
        actor.set_pivot_point(1.0, 0.5);
    } else if (position === 'top') {
        actor.set_pivot_point(0.5, 0.0);
    } else {
        actor.set_pivot_point(0.5, 1.0);
    }
}

/**
 * Positions a dock item's tooltip relative to the dock edge and clamps it to the primary monitor.
 */
export function _positionDockTooltip(actor, dock, tooltip) {
    if (!tooltip || !tooltip.visible)
        return;

    const [stageX, stageY] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    const [, , natW, natH] = tooltip.get_preferred_size();
    const tw = tooltip.width || natW;
    const th = tooltip.height || natH;
    const pos = dock?._position || 'bottom';

    let x, y;
    if (pos === 'left') {
        const dockX = dock ? dock.x : stageX;
        const dockW = dock ? dock.width : w;
        x = Math.round(dockX + dockW + 10);
        y = Math.round(stageY + (h - th) / 2);
    } else if (pos === 'right') {
        const dockX = dock ? dock.x : stageX;
        x = Math.round(dockX - tw - 10);
        y = Math.round(stageY + (h - th) / 2);
    } else if (pos === 'top') {
        const dockY = dock ? dock.y : stageY;
        const dockH = dock ? dock.height : h;
        x = Math.round(stageX + (w - tw) / 2);
        y = Math.round(dockY + dockH + 10);
    } else {
        const dockY = dock ? dock.y : stageY;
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

    tooltip.set_position(x, y);
}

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
            _applyPositionClassAndPivot(this, position);

            if (this._contentBox) {
                this._contentBox.remove_all_children();

                const isVertical = position === 'bottom' || position === 'top';
                this._contentBox.orientation = isVertical
                    ? Clutter.Orientation.VERTICAL
                    : Clutter.Orientation.HORIZONTAL;

                if (position === 'left') {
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
                    this._popupMenuSide = St.Side.RIGHT;
                    this._contentBox.spacing = 3;
                    if (this._iconContainer)
                        this._contentBox.add_child(this._iconContainer);
                    if (this._dot) {
                        this._dot.x_align = Clutter.ActorAlign.CENTER;
                        this._dot.y_align = Clutter.ActorAlign.CENTER;
                        this._contentBox.add_child(this._dot);
                    }
                } else if (position === 'top') {
                    this._popupMenuSide = St.Side.TOP;
                    this._contentBox.spacing = 2;
                    if (this._dot) {
                        this._dot.x_align = Clutter.ActorAlign.CENTER;
                        this._dot.y_align = Clutter.ActorAlign.CENTER;
                        this._contentBox.add_child(this._dot);
                    }
                    if (this._iconContainer)
                        this._contentBox.add_child(this._iconContainer);
                } else {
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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
                    'changed::app-menu-mode', () => this._updateState(),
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

            const useArreraMenu = (this._dock?._settings?.get_string('app-menu-mode') || 'normal') !== 'gnome';
            if (useArreraMenu) {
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
            const useArreraMenu = (this._dock?._settings?.get_string('app-menu-mode') || 'normal') !== 'gnome';
            if (useArreraMenu) {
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
            _applyPositionClassAndPivot(this, position);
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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
 * Safely retrieves the unified GSettings for Arrera Desktop.
 */
export function getTopbarSettings(extension) {
    if (extension?.settings)
        return extension.settings;
    if (extension?.getSettings) {
        try {
            return extension.getSettings();
        } catch (_e) {}
    }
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
                'icons/arrera-logo-blue.svg',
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
            _applyPositionClassAndPivot(this, position);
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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
            _applyPositionClassAndPivot(this, position);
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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
            _applyPositionClassAndPivot(this, position);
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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
            _applyPositionClassAndPivot(this, position);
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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

