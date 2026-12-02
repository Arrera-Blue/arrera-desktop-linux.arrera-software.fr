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

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Dash from 'resource:///org/gnome/shell/ui/dash.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as OverviewControls from 'resource:///org/gnome/shell/ui/overviewControls.js';

import {
    SIZES,
    DEFAULT_ICON_SIZE,
    DOCK_HEIGHT,
    VALID_DOCK_POSITIONS,
    getTopbarSettings,
    DockAppIcon,
    ShowAppsButton,
    ActivitiesButton,
    DockNativeActivitiesButton,
    DockClockTile,
    DockQuickSettingsTile,
} from './dockItems.js';

import {
    DockTrayArrowButton,
    DockTrayFlyout,
} from './dockTray.js';

export {
    SIZES,
    getTopbarSettings,
    DockAppIcon,
    ShowAppsButton,
    ActivitiesButton,
    DockNativeActivitiesButton,
    DockClockTile,
    DockQuickSettingsTile,
    DockTrayArrowButton,
    DockTrayFlyout,
};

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
            const panelHeight = (Main.panel && Main.panel.visible && !Main.panel.has_style_class_name?.('topbar-hidden-mode')) ? Main.panel.height : 0;

            if (pos === 'right') {
                this._edgeTrigger.set_position(monitor.x + monitor.width - TRIGGER_WIDTH, monitor.y);
                this._edgeTrigger.set_size(TRIGGER_WIDTH, monitor.height);
            } else if (pos === 'left') {
                this._edgeTrigger.set_position(monitor.x, monitor.y);
                this._edgeTrigger.set_size(TRIGGER_WIDTH, monitor.height);
            } else if (pos === 'top') {
                this._edgeTrigger.set_position(monitor.x, monitor.y + panelHeight);
                this._edgeTrigger.set_size(monitor.width, TRIGGER_WIDTH);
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
            } else if (pos === 'top') {
                targetY = -(thickness + 10);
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
            this._position = VALID_DOCK_POSITIONS.includes(position) ? position : 'bottom';

            for (const p of VALID_DOCK_POSITIONS) {
                this.remove_style_class_name(`position-${p}`);
                this._dockPill?.remove_style_class_name(`position-${p}`);
            }
            this.add_style_class_name(`position-${this._position}`);
            this._dockPill?.add_style_class_name(`position-${this._position}`);

            const isVertical = this._position === 'left' || this._position === 'right';
            const orientation = isVertical
                ? Clutter.Orientation.VERTICAL
                : Clutter.Orientation.HORIZONTAL;

            this._dockPill.orientation = orientation;
            this._iconsBox.orientation = orientation;

            if (this._iconsScrollView) {
                if (isVertical) {
                    this._iconsScrollView.hscrollbar_policy = St.PolicyType.NEVER;
                } else {
                    this._iconsScrollView.vscrollbar_policy = St.PolicyType.NEVER;
                }
            }

            if (this._clockBox)
                this._clockBox.orientation = orientation;

            if (this._systemBox)
                this._systemBox.orientation = orientation;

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
            } else if (this._position === 'top') {
                this._dockPill.x_align = Clutter.ActorAlign.CENTER;
                this._dockPill.y_align = Clutter.ActorAlign.START;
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
            case 'top':
                side = St.Side.TOP;
                break;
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
            const base = this._dockHeight || DOCK_HEIGHT;
            const isVertical = this._position === 'left' || this._position === 'right';
            if (this._islandMode)
                return base + (isVertical ? 16 : 10);
            if (isVertical)
                return base + 8;
            return base;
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
            } else if (pos === 'top') {
                this._dockPill.margin_top = 0;
                const topY = monitor.y + panelHeight;
                if (this._autohide && this._isDockHidden) {
                    this.set_position(monitor.x, topY);
                    this.set_size(monitor.width, 4);
                } else {
                    this.set_position(monitor.x, topY);
                    this.set_size(monitor.width, thickness);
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

            const pos = this._position || 'bottom';
            const signature = `${favorites.map(a => a.get_id()).join(',')}|${nonFavoriteRunning.map(a => a.get_id()).join(',')}|${this._iconSize}|${pos}`;
            if (signature === this._lastRedisplaySignature) {
                this._updateActiveWindow();
                this._scheduleBarModeUpdate();
                return;
            }
            this._lastRedisplaySignature = signature;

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

        _setPillInlineStyle(style) {
            if (this._lastPillInlineStyle === style)
                return;
            this._lastPillInlineStyle = style;
            this._dockPill.set_style(style);
        }

        _updateBarMode() {
            const shouldBeBar = !this._islandMode && !this._autohide && (this._alwaysBarMode || (this._extendOnMaximize && this._hasMaximizedOrFullscreenWindow()));
            if (this._isBarMode === shouldBeBar)
                return;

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
                    this._setPillInlineStyle(`border-radius: 0px !important; border-bottom: none !important; border-left: none !important; border-right: none !important; margin: 0px !important; padding-left: ${padLeft} !important; padding-right: 14px !important;`);
                } else if (this._position === 'top') {
                    this._dockPill.width = monitor.width;
                    this._dockPill.height = thickness;
                    this._dockPill.x_align = Clutter.ActorAlign.FILL;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                    const padLeft = isLeftAligned ? '2px' : '14px';
                    this._setPillInlineStyle(`border-radius: 0px !important; border-top: none !important; border-left: none !important; border-right: none !important; margin: 0px !important; padding-left: ${padLeft} !important; padding-right: 14px !important;`);
                } else if (this._position === 'left') {
                    this._dockPill.width = thickness;
                    this._dockPill.height = availableHeight;
                    this._dockPill.x_align = Clutter.ActorAlign.FILL;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                    const padTop = isLeftAligned ? '2px' : '10px';
                    this._setPillInlineStyle(`border-radius: 0px !important; border-left: none !important; border-top: none !important; border-bottom: none !important; margin: 0px !important; padding-top: ${padTop} !important; padding-bottom: 10px !important;`);
                } else if (this._position === 'right') {
                    this._dockPill.width = thickness;
                    this._dockPill.height = availableHeight;
                    this._dockPill.x_align = Clutter.ActorAlign.FILL;
                    this._dockPill.y_align = Clutter.ActorAlign.FILL;
                    const padTop = isLeftAligned ? '2px' : '10px';
                    this._setPillInlineStyle(`border-radius: 0px !important; border-right: none !important; border-top: none !important; border-bottom: none !important; margin: 0px !important; padding-top: ${padTop} !important; padding-bottom: 10px !important;`);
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
                    this._setPillInlineStyle('margin: 0px !important; padding-top: 10px !important; padding-bottom: 10px !important;');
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
                    this._setPillInlineStyle(null);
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
                    } else if (this._position === 'top') {
                        this._dockPill.x_align = Clutter.ActorAlign.CENTER;
                        this._dockPill.y_align = Clutter.ActorAlign.START;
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
