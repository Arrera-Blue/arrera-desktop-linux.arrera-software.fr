/* dockTray.js
 *
 * Arrera Dock - Bouton flèche et popover systray overflow (AppIndicator & GPaste)
 * Distribution Arrera Blue
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    DEFAULT_ICON_SIZE,
    _applyPositionClassAndPivot,
    _positionDockTooltip,
} from './dockItems.js';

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
            if (position === 'top')
                return 'pan-down-symbolic';
            return 'pan-up-symbolic';
        }

        updatePositionStyle(position) {
            _applyPositionClassAndPivot(this, position);

            if (this._icon)
                this._icon.icon_name = this._getIconName(position);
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
                    text: _('Background Apps & Clipboard'),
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
            _positionDockTooltip(this, this._dock, this._tooltip);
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
                text: _('No active applications'),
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
                const isIndicator = key === 'keyboard' ||
                    key === 'a11y' ||
                    key === 'dwellClick' ||
                    key.startsWith('appindicator-') ||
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
            } else if (position === 'top') {
                targetX = Math.round(btnX + (btnW - w) / 2);
                targetY = Math.round(dockY + dockH + GAP);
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

