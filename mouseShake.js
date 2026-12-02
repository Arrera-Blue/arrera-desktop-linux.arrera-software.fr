/* mouseShake.js
 *
 * Arrera Desktop - Détecteur de secouement du curseur de la souris
 * Ouvre l'outil interactif de capture d'écran GNOME Shell lors d'un secouement rapide.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PointerWatcher from 'resource:///org/gnome/shell/ui/pointerWatcher.js';

const SAMPLE_INTERVAL_MS = 25;       // Fréquence d'échantillonnage de la position du pointeur (ms)
const SHAKE_THRESHOLD = 35;          // Amplitude minimale d'inversion en pixels (filtre tremblements)
const SHAKE_WINDOW_MS = 450;         // Fenêtre temporelle glissante (ms)
const MIN_REVERSALS = 4;             // Nombre minimal d'inversions de direction (ex: gauche-droite 2 fois)
const MIN_REVERSAL_INTERVAL_MS = 40; // Intervalle minimal entre 2 inversions comptabilisées (filtre diagonale)
const RESET_STATIONARY_MS = 250;     // Réinitialisation si la souris s'arrête plus de 250ms
const COOLDOWN_MS = 2000;            // Période de temporisation après déclenchement (ms)

export class MouseShakeDetector {
    constructor(extension) {
        this._extension = extension;
        this._settings = extension.settings || extension.getSettings?.();
        this._watch = null;

        this._lastMoveTime = null;
        this._lastReversalTime = 0;
        this._lastTriggerTime = -COOLDOWN_MS;
        this._reversals = [];

        this._resetTracking();

        if (this._settings) {
            this._settings.connectObject(
                'changed::enable-shake-to-screenshot', () => this._syncState(),
                this
            );
        }

        this._syncState();
    }

    _resetTracking() {
        this._lastX = null;
        this._lastY = null;

        this.dirX = 0;
        this.maxX = null;
        this.minX = null;

        this.dirY = 0;
        this.maxY = null;
        this.minY = null;
    }

    _syncState() {
        const enabled = this._settings?.get_boolean('enable-shake-to-screenshot') ?? true;
        if (enabled) {
            this._start();
        } else {
            this._stop();
        }
    }

    _start() {
        if (this._watch)
            return;

        try {
            const watcher = PointerWatcher.getPointerWatcher();
            this._watch = watcher.addWatch(SAMPLE_INTERVAL_MS, (x, y) => {
                this._onPointerMoved(x, y);
            });
        } catch (e) {
            console.warn(`[ArreraDesktop] Impossible d'activer PointerWatcher pour la capture d'écran: ${e}`);
        }
    }

    _stop() {
        if (this._watch) {
            try {
                this._watch.remove();
            } catch (e) {
                console.warn(`[ArreraDesktop] Erreur arrêt PointerWatcher: ${e}`);
            }
            this._watch = null;
        }
        this._resetTracking();
        this._reversals = [];
    }

    _onPointerMoved(x, y) {
        try {
            if (x === this._lastX && y === this._lastY)
                return;
            this._lastX = x;
            this._lastY = y;

            const now = GLib.get_monotonic_time() / 1000;

            // Respecter la période de temporisation (cooldown)
            if (now - this._lastTriggerTime < COOLDOWN_MS)
                return;

            // Réinitialiser si le curseur a été stationnaire
            if (this._lastMoveTime !== null && (now - this._lastMoveTime > RESET_STATIONARY_MS)) {
                this._resetTracking();
                this._lastX = x;
                this._lastY = y;
                this._reversals.length = 0;
            }
            this._lastMoveTime = now;

            // Purger en place les inversions plus anciennes que la fenêtre glissante (zéro allocation)
            if (this._reversals.length > 0) {
                const cutoff = now - SHAKE_WINDOW_MS;
                while (this._reversals.length > 0 && this._reversals[0] < cutoff)
                    this._reversals.shift();
            }

            let reversed = false;

            // --- Détection sur l'axe X ---
            if (this.dirX === 0) {
                if (this.maxX === null) {
                    this.maxX = x;
                    this.minX = x;
                } else if (x - this.minX >= SHAKE_THRESHOLD) {
                    this.dirX = 1;
                    this.maxX = x;
                } else if (this.maxX - x >= SHAKE_THRESHOLD) {
                    this.dirX = -1;
                    this.minX = x;
                }
            } else if (this.dirX === 1) {
                if (x > this.maxX) {
                    this.maxX = x;
                } else if (this.maxX - x >= SHAKE_THRESHOLD) {
                    this.dirX = -1;
                    this.minX = x;
                    reversed = true;
                }
            } else if (this.dirX === -1) {
                if (x < this.minX) {
                    this.minX = x;
                } else if (x - this.minX >= SHAKE_THRESHOLD) {
                    this.dirX = 1;
                    this.maxX = x;
                    reversed = true;
                }
            }

            // --- Détection sur l'axe Y ---
            if (this.dirY === 0) {
                if (this.maxY === null) {
                    this.maxY = y;
                    this.minY = y;
                } else if (y - this.minY >= SHAKE_THRESHOLD) {
                    this.dirY = 1;
                    this.maxY = y;
                } else if (this.maxY - y >= SHAKE_THRESHOLD) {
                    this.dirY = -1;
                    this.minY = y;
                }
            } else if (this.dirY === 1) {
                if (y > this.maxY) {
                    this.maxY = y;
                } else if (this.maxY - y >= SHAKE_THRESHOLD) {
                    this.dirY = -1;
                    this.minY = y;
                    reversed = true;
                }
            } else if (this.dirY === -1) {
                if (y < this.minY) {
                    this.minY = y;
                } else if (y - this.minY >= SHAKE_THRESHOLD) {
                    this.dirY = 1;
                    this.maxY = y;
                    reversed = true;
                }
            }

            if (reversed) {
                if (now - this._lastReversalTime >= MIN_REVERSAL_INTERVAL_MS) {
                    this._reversals.push(now);
                    this._lastReversalTime = now;

                    if (this._reversals.length >= MIN_REVERSALS) {
                        this._lastTriggerTime = now;
                        this._resetTracking();
                        this._reversals = [];
                        this._triggerScreenshot();
                    }
                }
            }
        } catch (e) {
            console.warn(`[ArreraDesktop] Erreur dans _onPointerMoved: ${e}`);
        }
    }

    _triggerScreenshot() {
        // Gardes d'état système
        if (Main.screenShield?.locked || Main.sessionMode?.isLocked)
            return;

        if (Main.screenshotUI?.visible || Main.screenshotUI?._openingCoroutineInProgress)
            return;

        try {
            if (Main.screenshotUI) {
                console.log('[ArreraDesktop] Déclenchement de la capture d\'écran par secouement de souris');
                Main.screenshotUI.open().catch(err => {
                    console.warn(`[ArreraDesktop] Impossible d'ouvrir la capture d'écran: ${err}`);
                });
            }
        } catch (e) {
            console.warn(`[ArreraDesktop] Erreur déclenchement capture d'écran: ${e}`);
        }
    }

    destroy() {
        if (this._settings) {
            this._settings.disconnectObject(this);
            this._settings = null;
        }
        this._stop();
        this._extension = null;
    }
}
