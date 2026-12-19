/* arreraSpot.js
 *
 * Arrera Spot - Barre de recherche rapide style Spotlight
 * Distribution Arrera Blue
 * Recherche dans les applications et fichiers avec activation Super + Espace.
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

import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Promisification pour les méthodes d'E/S asynchrones
Gio._promisify(Gio.File.prototype, 'enumerate_children_async', 'enumerate_children_finish');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async', 'next_files_finish');
Gio._promisify(Gio.FileEnumerator.prototype, 'close_async', 'close_finish');

const SPOTLIGHT_WIDTH = 680;
const MAX_APP_RESULTS = 5;
const MAX_FILE_RESULTS = 5;
const MAX_RESULTS_HEIGHT = 430;

/**
 * Évaluation mathématique sécurisée pour les calculs instantanés (type Spotlight)
 */
function safeEvalMath(expr) {
    if (!expr)
        return null;
    const clean = expr.trim().replace(/\s+/g, '');
    // Uniquement chiffres, virgules, points et opérateurs arithmétiques standards
    if (!/^[\d.,+\-*/%^()]+$/.test(clean))
        return null;
    // Remplacer virgule décimale par point
    let normalized = clean.replace(/,/g, '.').replace(/\^/g, '**');
    // Vérifier la présence d'au moins un opérateur
    if (!/[+\-*/%]/.test(normalized))
        return null;

    try {
        const result = Function(`"use strict"; return (${normalized});`)();
        if (typeof result === 'number' && !Number.isNaN(result) && Number.isFinite(result)) {
            return Math.round(result * 1000000) / 1000000;
        }
    } catch (_e) {
        return null;
    }
    return null;
}

/**
 * Recherche instantanée dans les applications installées
 */
/**
 * Construit un index pré-normalisé des applications installées (mis en cache).
 */
function buildAppIndex(appSys) {
    const installed = appSys.get_installed();
    const index = [];

    for (const appInfo of installed) {
        try {
            if (!appInfo || !appInfo.should_show())
                continue;

            const id = appInfo.get_id();
            if (!id)
                continue;

            const app = appSys.lookup_app(id);
            if (!app)
                continue;

            index.push({
                app,
                idLower: id.toLowerCase(),
                name: (app.get_name() || appInfo.get_name() || '').toLowerCase(),
                desc: (app.get_description() || appInfo.get_description() || '').toLowerCase(),
                keywords: (appInfo.get_keywords() || []).map(k => k.toLowerCase()),
            });
        } catch (_e) {
            // Ignorer les fichiers desktop invalides
        }
    }

    return index;
}

/**
 * Recherche instantanée dans l'index d'applications pré-calculé
 */
function searchApplications(query, appIndex, maxResults = MAX_APP_RESULTS) {
    if (!query || !appIndex?.length)
        return [];

    const lowerQuery = query.toLowerCase();
    const matches = [];

    for (const entry of appIndex) {
        const { app, name, desc, keywords, idLower } = entry;

        let score = 0;
        if (name === lowerQuery)
            score = 100;
        else if (name.startsWith(lowerQuery))
            score = 80;
        else if (name.includes(lowerQuery))
            score = 60;
        else if (keywords.some(k => k.startsWith(lowerQuery)))
            score = 40;
        else if (desc.includes(lowerQuery) || idLower.includes(lowerQuery))
            score = 20;

        if (score > 0)
            matches.push({ app, score });
    }

    matches.sort((a, b) => b.score - a.score);
    return matches.slice(0, maxResults).map(m => m.app);
}

/**
 * Recherche asynchrone non-bloquante de fichiers dans les dossiers utilisateur
 */
async function searchFilesAsync(query, cancellable, maxResults = MAX_FILE_RESULTS) {
    if (!query || query.length < 2)
        return [];

    const lowerQuery = query.toLowerCase();
    const searchDirs = [
        GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS),
        GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD),
        GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP),
        GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES),
        GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_VIDEOS),
        GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_MUSIC),
        GLib.get_home_dir(),
    ].filter(Boolean);

    const uniqueDirs = [...new Set(searchDirs)];
    const results = [];

    for (const dirPath of uniqueDirs) {
        if (cancellable.is_cancelled() || results.length >= maxResults)
            break;

        const dirFile = Gio.File.new_for_path(dirPath);

        try {
            const enumerator = await dirFile.enumerate_children_async(
                'standard::name,standard::display-name,standard::icon,standard::type',
                Gio.FileQueryInfoFlags.NONE,
                GLib.PRIORITY_DEFAULT,
                cancellable
            );

            let fileInfos;
            while ((fileInfos = await enumerator.next_files_async(25, GLib.PRIORITY_DEFAULT, cancellable)) && fileInfos.length > 0) {
                for (const info of fileInfos) {
                    if (cancellable.is_cancelled() || results.length >= maxResults)
                        break;

                    const name = info.get_display_name() || info.get_name();
                    if (!name || name.startsWith('.'))
                        continue;

                    if (name.toLowerCase().includes(lowerQuery)) {
                        const childFile = dirFile.get_child(info.get_name());
                        results.push({
                            name,
                            path: childFile.get_path(),
                            uri: childFile.get_uri(),
                            icon: info.get_icon(),
                            isDir: info.get_file_type() === Gio.FileType.DIRECTORY,
                            parentDir: GLib.path_get_basename(dirPath),
                        });
                    }
                }
                if (results.length >= maxResults)
                    break;
            }
            await enumerator.close_async(GLib.PRIORITY_DEFAULT, cancellable);
        } catch (_e) {
            if (cancellable.is_cancelled())
                return results;
        }
    }

    return results;
}

/**
 * Élément de résultat individuel (Application, Fichier ou Calcul)
 */
export const ArreraSpotItem = GObject.registerClass({
    GTypeName: 'ArreraSpotItem',
}, class ArreraSpotItem extends St.Button {
    _init(params) {
        const { title, subtitle, icon, badgeText, onActivate, spot } = params;
        super._init({
            style_class: 'arrera-spot-item',
            reactive: true,
            can_focus: true,
            track_hover: true,
            x_expand: true,
        });

        this._spot = spot;
        this._onActivate = onActivate;

        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.HORIZONTAL,
            style_class: 'arrera-spot-item-box',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        if (icon) {
            const iconBin = new St.Bin({
                style_class: 'arrera-spot-item-icon-bin',
                child: icon,
                y_align: Clutter.ActorAlign.CENTER,
            });
            box.add_child(iconBin);
        }

        const textCol = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'arrera-spot-item-text-box',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const titleLabel = new St.Label({
            text: title,
            style_class: 'arrera-spot-item-title',
        });
        titleLabel.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        textCol.add_child(titleLabel);

        if (subtitle) {
            const subLabel = new St.Label({
                text: subtitle,
                style_class: 'arrera-spot-item-subtitle',
            });
            subLabel.clutter_text.set_ellipsize(Pango.EllipsizeMode.MIDDLE);
            textCol.add_child(subLabel);
        }

        box.add_child(textCol);

        if (badgeText) {
            const badge = new St.Label({
                text: badgeText,
                style_class: 'arrera-spot-badge',
                y_align: Clutter.ActorAlign.CENTER,
            });
            box.add_child(badge);
        }

        this.set_child(box);
        this.connect('clicked', () => this.activate());
    }

    activate() {
        if (this._onActivate)
            this._onActivate();
        if (this._spot)
            this._spot.close();
    }

    setSelected(selected) {
        if (selected) {
            this.add_style_pseudo_class('selected');
            this.add_style_class_name('selected');
        } else {
            this.remove_style_pseudo_class('selected');
            this.remove_style_class_name('selected');
        }
    }
});

/**
 * Composant principal de la barre de recherche Arrera Spot
 */
export const ArreraSpot = GObject.registerClass({
    GTypeName: 'ArreraSpot',
    Signals: {
        'opened': {},
        'closed': {},
    },
}, class ArreraSpot extends St.Widget {
    _init(extension) {
        super._init({
            name: 'ArreraSpot',
            style_class: 'arrera-spot-root',
            visible: false,
            reactive: true,
        });

        this._extension = extension;
        this._isOpen = false;
        this._prevKeyFocus = null;
        this._items = [];
        this._selectedIndex = -1;
        this._cancellable = null;
        this._searchDebounceId = 0;
        this._appSystem = Shell.AppSystem.get_default();
        this._appIndex = null;
        this._appSystem.connectObject(
            'installed-changed', () => {
                this._appIndex = null;
            },
            this
        );

        // 1. Fond sombre plein écran (Backdrop)
        this._backdrop = new St.Widget({
            style_class: 'arrera-spot-backdrop',
            reactive: true,
            x_expand: true,
            y_expand: true,
        });
        this.add_child(this._backdrop);

        // Fermer au clic sur le fond en dehors de la fenêtre
        this.connect('button-press-event', (_actor, event) => {
            if (event.get_source() === this || event.get_source() === this._backdrop) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // 2. Fenêtre flottante centrale Spotlight
        this._window = new St.BoxLayout({
            style_class: 'arrera-spot-window',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            can_focus: true,
        });
        this.add_child(this._window);

        // 3. Barre de recherche principale
        this._searchBox = new St.BoxLayout({
            style_class: 'arrera-spot-search-box',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this._window.add_child(this._searchBox);

        // Icône de loupe
        const searchIcon = new St.Icon({
            icon_name: 'edit-find-symbolic',
            icon_size: 24,
            style_class: 'arrera-spot-search-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._searchBox.add_child(searchIcon);

        // Champ texte
        this._searchEntry = new St.Entry({
            style_class: 'arrera-spot-entry',
            hint_text: _('Search'),
            can_focus: true,
            x_expand: true,
        });
        this._searchEntry.clutter_text.connect('text-changed', () => this._onSearchChanged());
        this._searchEntry.clutter_text.connect('key-press-event', (_actor, event) => {
            return this._onKeyPress(event);
        });
        this._searchBox.add_child(this._searchEntry);

        // Bouton effacer (croix)
        this._clearBtn = new St.Button({
            style_class: 'arrera-spot-clear-btn',
            child: new St.Icon({
                icon_name: 'edit-clear-symbolic',
                icon_size: 16,
            }),
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        this._clearBtn.connect('clicked', () => {
            this._searchEntry.set_text('');
            this._searchEntry.grab_key_focus();
        });
        this._searchBox.add_child(this._clearBtn);

        // 4. Conteneur défilant des résultats
        this._scrollView = new St.ScrollView({
            style_class: 'arrera-spot-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            overlay_scrollbars: true,
            visible: false,
        });
        this._scrollView.set_clip_to_allocation(true);

        this._resultsBox = new St.BoxLayout({
            style_class: 'arrera-spot-results-box',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._scrollView.set_child(this._resultsBox);
        this._window.add_child(this._scrollView);

        // Adapter dynamiquement la hauteur du ScrollView aux résultats
        this._resultsBox.connect('notify::allocation', () => {
            if (!this._scrollView.visible)
                return;
            const [, prefHeight] = this._resultsBox.get_preferred_height(-1);
            this._scrollView.height = Math.min(prefHeight, MAX_RESULTS_HEIGHT);
        });

        // 5. Pied de page avec astuces de raccourcis (affiché uniquement lors de résultats)
        this._footerBox = new St.BoxLayout({
            style_class: 'arrera-spot-footer',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });

        const shortcutsHint = new St.Label({
            text: _('↑ ↓ Navigate   •   ↵ Open   •   Esc Close'),
            style_class: 'arrera-spot-footer-text',
            x_expand: true,
        });
        this._footerBox.add_child(shortcutsHint);
        this._window.add_child(this._footerBox);

        // Synchroniser le thème visuel, le mode clair/sombre et la couleur d'accentuation
        this._interfaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        this._interfaceSettings.connectObject(
            'changed::accent-color', () => this._syncAccentColor(),
            'changed::color-scheme', () => this._syncColorScheme(),
            this
        );
        if (this._extension?.settings?.settings_schema?.has_key('theme-mode')) {
            this._extension.settings.connectObject('changed::theme-mode', () => this.syncThemeMode(), this);
        }
        Main.layoutManager.connectObject('monitors-changed', () => this._updateGeometry(), this);

        this.syncThemeMode();

        // Ajout à Main.uiGroup
        Main.uiGroup.add_child(this);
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

    syncThemeMode() {
        const rawTheme = this._extension?.settings?.get_string('theme-mode') || 'material-expressive';
        const allThemes = ['material-expressive', 'vanilla-gnome', 'black', 'white'];
        const theme = allThemes.includes(rawTheme) ? rawTheme : 'material-expressive';
        for (const t of allThemes) {
            this.remove_style_class_name(`theme-${t}`);
            this._window?.remove_style_class_name(`theme-${t}`);
        }
        this.add_style_class_name(`theme-${theme}`);
        this._window?.add_style_class_name(`theme-${theme}`);
        this._syncAccentColor();
        this._syncColorScheme();
    }

    _updateGeometry() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;

        this.set_position(monitor.x, monitor.y);
        this.set_size(monitor.width, monitor.height);

        const w = Math.min(SPOTLIGHT_WIDTH, monitor.width - 48);
        this._window.set_width(w);

        const posX = Math.round((monitor.width - w) / 2);
        const posY = Math.round(monitor.height * 0.20);
        this._window.set_position(posX, posY);
    }

    _onSearchChanged() {
        const text = this._searchEntry.get_text().trim();
        this._clearBtn.visible = text.length > 0;

        if (this._searchDebounceId > 0) {
            GLib.source_remove(this._searchDebounceId);
            this._searchDebounceId = 0;
        }

        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }

        if (!text) {
            this._clearResults();
            this._scrollView.visible = false;
            this._footerBox.visible = false;
            return;
        }

        this._searchDebounceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            this._searchDebounceId = 0;
            this._executeSearch(text);
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearResults() {
        this._resultsBox.destroy_all_children();
        this._items = [];
        this._selectedIndex = -1;
        this._footerBox.visible = false;
    }

    async _executeSearch(query) {
        this._clearResults();
        this._cancellable = new Gio.Cancellable();
        const cancellable = this._cancellable;

        let hasAnyResults = false;

        // 1. Calculatrice instantanée
        const mathResult = safeEvalMath(query);
        if (mathResult !== null) {
            this._addCategoryHeader(_('Calculator'));
            const item = new ArreraSpotItem({
                title: `= ${mathResult}`,
                subtitle: _('Result for “%s” (click to copy)').replace('%s', () => query),
                icon: new St.Icon({
                    icon_name: 'accessories-calculator-symbolic',
                    icon_size: 24,
                }),
                badgeText: _('Calculation'),
                onActivate: () => {
                    const clipboard = St.Clipboard.get_default();
                    clipboard.set_text(St.ClipboardType.CLIPBOARD, String(mathResult));
                },
                spot: this,
            });
            this._resultsBox.add_child(item);
            this._items.push(item);
            hasAnyResults = true;
        }

        // 2. Applications installées (index mis en cache)
        if (!this._appIndex)
            this._appIndex = buildAppIndex(this._appSystem);
        const appResults = searchApplications(query, this._appIndex);
        if (appResults.length > 0) {
            this._addCategoryHeader(_('Applications'));
            for (const app of appResults) {
                let iconActor = null;
                try {
                    iconActor = app.create_icon_texture(28);
                } catch (_e) {
                    iconActor = new St.Icon({
                        gicon: app.get_app_info()?.get_icon() || Gio.ThemedIcon.new('application-x-executable'),
                        icon_size: 28,
                    });
                }

                const item = new ArreraSpotItem({
                    title: app.get_name(),
                    subtitle: app.get_description() || app.get_id(),
                    icon: iconActor,
                    badgeText: _('Application'),
                    onActivate: () => {
                        try {
                            if (app.can_open_new_window() && app.state === Shell.AppState.RUNNING)
                                app.open_new_window(-1);
                            else
                                app.activate();
                        } catch (_e) {
                            app.get_app_info()?.launch([], null);
                        }
                    },
                    spot: this,
                });
                this._resultsBox.add_child(item);
                this._items.push(item);
            }
            hasAnyResults = true;
        }

        // Afficher immédiatement les premiers résultats (apps / calcul) sans attendre les fichiers
        if (hasAnyResults) {
            this._scrollView.visible = true;
            this._selectIndex(0);
        }

        // 3. Fichiers & Documents personnels (recherche asynchrone)
        try {
            const fileResults = await searchFilesAsync(query, cancellable);
            if (cancellable.is_cancelled())
                return;

            if (fileResults.length > 0) {
                this._addCategoryHeader('Fichiers & Documents');
                for (const file of fileResults) {
                    const item = new ArreraSpotItem({
                        title: file.name,
                        subtitle: file.parentDir ? `Dans ${file.parentDir}` : file.path,
                        icon: new St.Icon({
                            gicon: file.icon || Gio.ThemedIcon.new('text-x-generic'),
                            icon_size: 26,
                        }),
                        badgeText: file.isDir ? _('Folder') : _('File'),
                        onActivate: () => {
                            try {
                                Gio.AppInfo.launch_default_for_uri(file.uri, null);
                            } catch (e) {
                                console.error(`[ArreraSpot] Impossible d'ouvrir ${file.uri}: ${e}`);
                            }
                        },
                        spot: this,
                    });
                    this._resultsBox.add_child(item);
                    this._items.push(item);
                }
                hasAnyResults = true;
            }
        } catch (_e) {
            // Recherche annulée ou erreur silencieuse
        }

        if (cancellable.is_cancelled())
            return;

        if (hasAnyResults) {
            this._scrollView.visible = true;
            this._footerBox.visible = true;
            if (this._selectedIndex < 0)
                this._selectIndex(0);
        } else {
            this._addEmptyState(query);
            this._scrollView.visible = true;
            this._footerBox.visible = false;
        }
    }

    _addCategoryHeader(title) {
        const header = new St.Label({
            text: title.toUpperCase(),
            style_class: 'arrera-spot-category-label',
        });
        this._resultsBox.add_child(header);
    }

    _addEmptyState(query) {
        const emptyBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'arrera-spot-empty-box',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        const label = new St.Label({
            text: _('No results for “%s”').replace('%s', () => query),
            style_class: 'arrera-spot-empty-label',
        });
        emptyBox.add_child(label);
        this._resultsBox.add_child(emptyBox);
    }

    _selectIndex(index) {
        if (this._items.length === 0) {
            this._selectedIndex = -1;
            return;
        }

        if (this._selectedIndex >= 0 && this._selectedIndex < this._items.length) {
            this._items[this._selectedIndex].setSelected(false);
        }

        this._selectedIndex = Math.max(0, Math.min(index, this._items.length - 1));
        const activeItem = this._items[this._selectedIndex];
        activeItem.setSelected(true);

        // Auto-scroll pour garder l'élément sélectionné visible
        const adj = this._scrollView.vadjustment;
        if (adj) {
            const itemY = activeItem.get_transformed_position()[1];
            const scrollY = this._scrollView.get_transformed_position()[1];
            const relY = itemY - scrollY;

            if (relY < 0) {
                adj.value = Math.max(adj.lower, adj.value + relY);
            } else if (relY + activeItem.height > this._scrollView.height) {
                adj.value = Math.min(adj.upper - adj.page_size, adj.value + (relY + activeItem.height - this._scrollView.height));
            }
        }
    }

    _onKeyPress(event) {
        const symbol = event.get_key_symbol();

        if (symbol === Clutter.KEY_Escape) {
            if (this._searchEntry.get_text().length > 0) {
                this._searchEntry.set_text('');
            } else {
                this.close();
            }
            return Clutter.EVENT_STOP;
        }

        if (symbol === Clutter.KEY_Down) {
            if (this._items.length > 0) {
                this._selectIndex(this._selectedIndex + 1);
                return Clutter.EVENT_STOP;
            }
        }

        if (symbol === Clutter.KEY_Up) {
            if (this._items.length > 0) {
                this._selectIndex(this._selectedIndex - 1);
                return Clutter.EVENT_STOP;
            }
        }

        if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter || symbol === Clutter.KEY_ISO_Enter) {
            if (this._selectedIndex >= 0 && this._selectedIndex < this._items.length) {
                this._items[this._selectedIndex].activate();
                return Clutter.EVENT_STOP;
            }
        }

        return Clutter.EVENT_PROPAGATE;
    }

    vfunc_key_press_event(event) {
        return this._onKeyPress(event);
    }

    open(initialQuery = '') {
        if (Main.overview.visible)
            Main.overview.hide();

        if (this._extension?.isAppLauncherOpen)
            this._extension.closeAppLauncher();
        else if (this._extension?._appLauncher?.isOpen)
            this._extension._appLauncher.close(true);

        const query = typeof initialQuery === 'string' ? initialQuery : '';

        if (this._isOpen) {
            if (query.length > 0) {
                this._searchEntry.set_text(query);
                this._searchEntry.clutter_text.set_cursor_position(-1);
                this._searchEntry.clutter_text.set_selection(-1, -1);
                this._onSearchChanged();
            }
            return;
        }

        this._updateGeometry();
        this.syncThemeMode();

        // Placer au premier plan absolu de Main.uiGroup
        if (this.get_parent() === Main.uiGroup)
            Main.uiGroup.set_child_above_sibling(this, null);

        this._prevKeyFocus = global.stage.get_key_focus();
        this.opacity = 0;
        this.visible = true;

        this._window.set_pivot_point(0.5, 0.5);
        this._window.scale_x = 0.96;
        this._window.scale_y = 0.96;

        this.ease({
            opacity: 255,
            duration: 160,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._window.ease({
            scale_x: 1.0,
            scale_y: 1.0,
            duration: 160,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._isOpen = true;

        this._searchEntry.set_text(query);
        if (query.trim().length > 0) {
            this._searchEntry.clutter_text.set_cursor_position(-1);
            this._searchEntry.clutter_text.set_selection(-1, -1);
            this._onSearchChanged();
        } else {
            this._clearResults();
            this._scrollView.visible = false;
            this._footerBox.visible = false;
        }
        this._searchEntry.grab_key_focus();

        this.emit('opened');
    }

    close() {
        if (!this._isOpen)
            return;

        if (this._searchDebounceId > 0) {
            GLib.source_remove(this._searchDebounceId);
            this._searchDebounceId = 0;
        }

        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }

        this._window.set_pivot_point(0.5, 0.5);

        this.ease({
            opacity: 0,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                this.visible = false;
                this._clearResults();
                if (this._prevKeyFocus && !this._prevKeyFocus.is_finalized?.()) {
                    try {
                        this._prevKeyFocus.grab_key_focus();
                    } catch (_e) {
                        // L'acteur précédent a peut-être été détruit
                    }
                }
                this._prevKeyFocus = null;
                this._isOpen = false;
                this.emit('closed');
            },
        });

        this._window.ease({
            scale_x: 0.96,
            scale_y: 0.96,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
        });
    }

    toggle(initialQuery = '') {
        if (this._isOpen)
            this.close();
        else
            this.open(initialQuery);
    }

    destroy() {
        if (this._interfaceSettings) {
            this._interfaceSettings.disconnectObject(this);
            this._interfaceSettings = null;
        }
        if (this._extension?.settings) {
            this._extension.settings.disconnectObject(this);
        }
        if (this._appSystem) {
            this._appSystem.disconnectObject(this);
            this._appSystem = null;
        }
        this._appIndex = null;
        Main.layoutManager.disconnectObject(this);

        if (this._searchDebounceId > 0) {
            GLib.source_remove(this._searchDebounceId);
            this._searchDebounceId = 0;
        }
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }
        if (Main.uiGroup.contains(this))
            Main.uiGroup.remove_child(this);
        super.destroy();
    }
});
