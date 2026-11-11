#!/bin/bash
# ==============================================================================
# config_desktop.sh - Configuration interactive pour Arrera Desktop
# Permet de basculer en 1 clic entre les 3 designs ou de régler chaque option.
# ==============================================================================

SCHEMA="org.gnome.shell.extensions.arrera-desktop"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -d "$SCRIPT_DIR/schemas" ]; then
    SCHEMAS_DIR="$SCRIPT_DIR/schemas"
elif [ -d "$SCRIPT_DIR/../schemas" ]; then
    SCHEMAS_DIR="$(cd "$SCRIPT_DIR/../schemas" && pwd)"
fi

if [ -n "$SCHEMAS_DIR" ] && [ -d "$SCHEMAS_DIR" ]; then
    glib-compile-schemas "$SCHEMAS_DIR" 2>/dev/null || true
fi

if ! gsettings list-schemas 2>/dev/null | grep -qx "$SCHEMA"; then
    if [ -n "$SCHEMAS_DIR" ] && [ -d "$SCHEMAS_DIR" ]; then
        GSETTINGS_CMD="gsettings --schemadir $SCHEMAS_DIR"
    else
        GSETTINGS_CMD="gsettings"
    fi
else
    GSETTINGS_CMD="gsettings"
fi

apply_preset_design1() {
    echo ""
    echo "==> Application du Design 1 : Bureau Moderne (Top Bar en haut + Dock flottant en bas)..."
    $GSETTINGS_CMD set $SCHEMA hide-top-bar false
    $GSETTINGS_CMD set $SCHEMA topbar-theme "vanilla"
    $GSETTINGS_CMD set $SCHEMA position "bottom"
    $GSETTINGS_CMD set $SCHEMA autohide false
    $GSETTINGS_CMD set $SCHEMA extend-on-maximize true
    $GSETTINGS_CMD set $SCHEMA always-bar-mode false
    $GSETTINGS_CMD set $SCHEMA bar-icons-alignment "center"
    $GSETTINGS_CMD set $SCHEMA dark-tiles false
    $GSETTINGS_CMD set $SCHEMA island-mode false
    $GSETTINGS_CMD set $SCHEMA show-quick-settings false
    $GSETTINGS_CMD set $SCHEMA show-date-menu false
    $GSETTINGS_CMD set $SCHEMA show-activities-button false
    $GSETTINGS_CMD set $SCHEMA compact-mode false
    $GSETTINGS_CMD set $SCHEMA menu-position "center"
    echo "✅ Design 1 appliqué !"
    sleep 1.5
}

apply_preset_design2() {
    echo ""
    echo "==> Application du Design 2 : Barre Unique Inférieure..."
    $GSETTINGS_CMD set $SCHEMA hide-top-bar true
    $GSETTINGS_CMD set $SCHEMA position "bottom"
    $GSETTINGS_CMD set $SCHEMA autohide false
    $GSETTINGS_CMD set $SCHEMA extend-on-maximize true
    $GSETTINGS_CMD set $SCHEMA always-bar-mode true
    $GSETTINGS_CMD set $SCHEMA bar-icons-alignment "left"
    $GSETTINGS_CMD set $SCHEMA dark-tiles true
    $GSETTINGS_CMD set $SCHEMA island-mode false
    $GSETTINGS_CMD set $SCHEMA show-activities-button true
    $GSETTINGS_CMD set $SCHEMA show-date-menu true
    $GSETTINGS_CMD set $SCHEMA show-quick-settings true
    $GSETTINGS_CMD set $SCHEMA clock-position "bottom"
    $GSETTINGS_CMD set $SCHEMA date-format "uppercase-datetime"
    $GSETTINGS_CMD set $SCHEMA compact-mode true
    $GSETTINGS_CMD set $SCHEMA menu-position "bottom-left"
    echo "✅ Design 2 appliqué !"
    sleep 1.5
}

apply_preset_design3() {
    echo ""
    echo "==> Application du Design 3 : Barre Latérale Droite en Tuiles Décrochées (Island Mode)..."
    $GSETTINGS_CMD set $SCHEMA hide-top-bar true
    $GSETTINGS_CMD set $SCHEMA position "right"
    $GSETTINGS_CMD set $SCHEMA vertical-alignment "top"
    $GSETTINGS_CMD set $SCHEMA autohide false
    $GSETTINGS_CMD set $SCHEMA extend-on-maximize false
    $GSETTINGS_CMD set $SCHEMA always-bar-mode false
    $GSETTINGS_CMD set $SCHEMA island-mode true
    $GSETTINGS_CMD set $SCHEMA dark-tiles true
    $GSETTINGS_CMD set $SCHEMA show-activities-button true
    $GSETTINGS_CMD set $SCHEMA show-date-menu true
    $GSETTINGS_CMD set $SCHEMA show-quick-settings true
    $GSETTINGS_CMD set $SCHEMA clock-position "top"
    $GSETTINGS_CMD set $SCHEMA compact-mode true
    $GSETTINGS_CMD set $SCHEMA menu-position "top-right"
    echo "✅ Design 3 appliqué !"
    sleep 1.5
}

while true; do
    clear
    THEME_MODE=$($GSETTINGS_CMD get $SCHEMA theme-mode 2>/dev/null | tr -d "'" || echo "expressive")
    LOGO_COLOR=$($GSETTINGS_CMD get $SCHEMA logo-color 2>/dev/null | tr -d "'" || echo "colored")
    HIDE_TB=$($GSETTINGS_CMD get $SCHEMA hide-top-bar 2>/dev/null || echo "false")
    TB_THEME=$($GSETTINGS_CMD get $SCHEMA topbar-theme 2>/dev/null | tr -d "'" || echo "vanilla")
    AUTOHIDE=$($GSETTINGS_CMD get $SCHEMA autohide 2>/dev/null || echo "false")
    EXTEND_MAX=$($GSETTINGS_CMD get $SCHEMA extend-on-maximize 2>/dev/null || echo "true")
    ALWAYS_BAR=$($GSETTINGS_CMD get $SCHEMA always-bar-mode 2>/dev/null || echo "false")
    ALIGN=$($GSETTINGS_CMD get $SCHEMA bar-icons-alignment 2>/dev/null | tr -d "'" || echo "center")
    SIZE=$($GSETTINGS_CMD get $SCHEMA icon-size 2>/dev/null | tr -d "'" || echo "medium")
    POS=$($GSETTINGS_CMD get $SCHEMA position 2>/dev/null | tr -d "'" || echo "bottom")
    SHOW_QS=$($GSETTINGS_CMD get $SCHEMA show-quick-settings 2>/dev/null || echo "false")
    SHOW_DATE=$($GSETTINGS_CMD get $SCHEMA show-date-menu 2>/dev/null || echo "false")
    SHOW_ACT=$($GSETTINGS_CMD get $SCHEMA show-activities-button 2>/dev/null || echo "false")
    CLOCK_POS=$($GSETTINGS_CMD get $SCHEMA clock-position 2>/dev/null | tr -d "'" || echo "bottom")
    DATE_FMT=$($GSETTINGS_CMD get $SCHEMA date-format 2>/dev/null | tr -d "'" || echo "default")
    DARK_TILES=$($GSETTINGS_CMD get $SCHEMA dark-tiles 2>/dev/null || echo "false")
    ISLAND_MODE=$($GSETTINGS_CMD get $SCHEMA island-mode 2>/dev/null || echo "false")
    COMPACT=$($GSETTINGS_CMD get $SCHEMA compact-mode 2>/dev/null || echo "false")
    MENU_POS=$($GSETTINGS_CMD get $SCHEMA menu-position 2>/dev/null | tr -d "'" || echo "center")
    NO_OVERVIEW=$($GSETTINGS_CMD get $SCHEMA disable-overview-at-startup 2>/dev/null || echo "false")

    echo "=========================================================="
    echo "            Arrera Desktop - Centre de Contrôle           "
    echo "=========================================================="
    echo " [PRESETS EN 1 CLIC]"
    echo "  p1) Appliquer Design 1 (Bureau Moderne : Top Bar + Dock)"
    echo "  p2) Appliquer Design 2 (Barre Unique Inférieure)"
    echo "  p3) Appliquer Design 3 (Island Mode Latéral Droit)"
    echo "----------------------------------------------------------"
    echo " [THÈME & COULEURS GLOBALES]"
    echo "  1) Thème de couleur       : $THEME_MODE"
    echo "  2) Couleur du logo Arrera : $LOGO_COLOR"
    echo "  3) Désactiver overview démarrage : $NO_OVERVIEW"
    echo "----------------------------------------------------------"
    echo " [PARAMÈTRES TOP BAR]"
    echo "  4) Masquer la Top Bar     : $HIDE_TB"
    echo "  5) Thème de la Top Bar    : $TB_THEME"
    echo "----------------------------------------------------------"
    echo " [PARAMÈTRES DOCK]"
    echo "  6) Position               : $POS"
    echo "  7) Masquage auto (Autohide): $AUTOHIDE"
    echo "  8) Barre si maximisé      : $EXTEND_MAX"
    echo "  9) Forcer mode barre      : $ALWAYS_BAR"
    echo " 10) Alignement des icônes  : $ALIGN"
    echo " 11) Taille des icônes      : $SIZE"
    echo " 12) Tuiles sombres (squircle): $DARK_TILES"
    echo " 13) Island mode (transparent): $ISLAND_MODE"
    echo " 14) Bouton Activités (Arrera): $SHOW_ACT"
    echo " 15) Date & Horloge dans dock: $SHOW_DATE"
    echo " 16) Paramètres rapides dock: $SHOW_QS"
    echo " 17) Position horloge dock  : $CLOCK_POS"
    echo " 18) Format de date         : $DATE_FMT"
    echo "----------------------------------------------------------"
    echo " [PARAMÈTRES APP MENU]"
    echo " 19) Mode compact           : $COMPACT"
    echo " 20) Emplacement du menu    : $MENU_POS"
    echo "----------------------------------------------------------"
    echo "  r) Réinitialiser par défaut"
    echo "  q) Quitter"
    echo "=========================================================="
    read -p "Votre choix : " OPTION

    case "$OPTION" in
        p1|P1) apply_preset_design1 ;;
        p2|P2) apply_preset_design2 ;;
        p3|P3) apply_preset_design3 ;;
        1)
            echo "   1) Expressif (expressive)"
            echo "   2) Contour noir (black-outline)"
            echo "   3) Vanilla GNOME (vanilla-gnome)"
            echo "   4) Noir Topbar (black)"
            echo "   5) Blanc (white)"
            read -p " Choix [1-5] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA theme-mode "expressive" ;;
                2) $GSETTINGS_CMD set $SCHEMA theme-mode "black-outline" ;;
                3) $GSETTINGS_CMD set $SCHEMA theme-mode "vanilla-gnome" ;;
                4) $GSETTINGS_CMD set $SCHEMA theme-mode "black" ;;
                5) $GSETTINGS_CMD set $SCHEMA theme-mode "white" ;;
            esac
            ;;
        2)
            echo "   1) Coloré / Accent GNOME (colored)"
            echo "   2) Blanc (white)"
            echo "   3) Noir (black)"
            read -p " Choix [1-3] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA logo-color "colored" ;;
                2) $GSETTINGS_CMD set $SCHEMA logo-color "white" ;;
                3) $GSETTINGS_CMD set $SCHEMA logo-color "black" ;;
            esac
            ;;
        3) [ "$NO_OVERVIEW" = "true" ] && $GSETTINGS_CMD set $SCHEMA disable-overview-at-startup false || $GSETTINGS_CMD set $SCHEMA disable-overview-at-startup true ;;
        4) [ "$HIDE_TB" = "true" ] && $GSETTINGS_CMD set $SCHEMA hide-top-bar false || $GSETTINGS_CMD set $SCHEMA hide-top-bar true ;;
        5)
            echo "   1) Défaut GNOME (vanilla)"
            echo "   2) Invisible (invisible)"
            echo "   3) Sombre teinté (tinted-dark)"
            echo "   4) Clair teinté (tinted-light)"
            read -p " Choix [1-4] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA topbar-theme "vanilla" ;;
                2) $GSETTINGS_CMD set $SCHEMA topbar-theme "invisible" ;;
                3) $GSETTINGS_CMD set $SCHEMA topbar-theme "tinted-dark" ;;
                4) $GSETTINGS_CMD set $SCHEMA topbar-theme "tinted-light" ;;
            esac
            ;;
        6)
            echo "   1) En bas (bottom)"
            echo "   2) À gauche (left)"
            echo "   3) À droite (right)"
            read -p " Choix [1-3] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA position "bottom" ;;
                2) $GSETTINGS_CMD set $SCHEMA position "left" ;;
                3) $GSETTINGS_CMD set $SCHEMA position "right" ;;
            esac
            ;;
        7) [ "$AUTOHIDE" = "true" ] && $GSETTINGS_CMD set $SCHEMA autohide false || $GSETTINGS_CMD set $SCHEMA autohide true ;;
        8) [ "$EXTEND_MAX" = "true" ] && $GSETTINGS_CMD set $SCHEMA extend-on-maximize false || $GSETTINGS_CMD set $SCHEMA extend-on-maximize true ;;
        9) [ "$ALWAYS_BAR" = "true" ] && $GSETTINGS_CMD set $SCHEMA always-bar-mode false || $GSETTINGS_CMD set $SCHEMA always-bar-mode true ;;
        10)
            echo "   1) Centré (center)"
            echo "   2) À gauche (left)"
            read -p " Choix [1-2] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA bar-icons-alignment "center" ;;
                2) $GSETTINGS_CMD set $SCHEMA bar-icons-alignment "left" ;;
            esac
            ;;
        11)
            echo "   1) Petit (small)"
            echo "   2) Moyen (medium)"
            echo "   3) Grand (large)"
            read -p " Choix [1-3] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA icon-size "small" ;;
                2) $GSETTINGS_CMD set $SCHEMA icon-size "medium" ;;
                3) $GSETTINGS_CMD set $SCHEMA icon-size "large" ;;
            esac
            ;;
        12) [ "$DARK_TILES" = "true" ] && $GSETTINGS_CMD set $SCHEMA dark-tiles false || $GSETTINGS_CMD set $SCHEMA dark-tiles true ;;
        13) [ "$ISLAND_MODE" = "true" ] && $GSETTINGS_CMD set $SCHEMA island-mode false || $GSETTINGS_CMD set $SCHEMA island-mode true ;;
        14) [ "$SHOW_ACT" = "true" ] && $GSETTINGS_CMD set $SCHEMA show-activities-button false || $GSETTINGS_CMD set $SCHEMA show-activities-button true ;;
        15) [ "$SHOW_DATE" = "true" ] && $GSETTINGS_CMD set $SCHEMA show-date-menu false || $GSETTINGS_CMD set $SCHEMA show-date-menu true ;;
        16) [ "$SHOW_QS" = "true" ] && $GSETTINGS_CMD set $SCHEMA show-quick-settings false || $GSETTINGS_CMD set $SCHEMA show-quick-settings true ;;
        17)
            echo "   1) En haut / sous le logo (top)"
            echo "   2) Entre logo et apps (between-logo-and-apps)"
            echo "   3) En bas / fin de dock (bottom)"
            read -p " Choix [1-3] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA clock-position "top" ;;
                2) $GSETTINGS_CMD set $SCHEMA clock-position "between-logo-and-apps" ;;
                3) $GSETTINGS_CMD set $SCHEMA clock-position "bottom" ;;
            esac
            ;;
        18)
            echo "   1) Défaut GNOME (default)"
            echo "   2) Majuscules (uppercase-date)"
            echo "   3) Majuscules avec année (uppercase-date-year)"
            echo "   4) Majuscules avec heure (uppercase-datetime)"
            read -p " Choix [1-4] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA date-format "default" ;;
                2) $GSETTINGS_CMD set $SCHEMA date-format "uppercase-date" ;;
                3) $GSETTINGS_CMD set $SCHEMA date-format "uppercase-date-year" ;;
                4) $GSETTINGS_CMD set $SCHEMA date-format "uppercase-datetime" ;;
            esac
            ;;
        19) [ "$COMPACT" = "true" ] && $GSETTINGS_CMD set $SCHEMA compact-mode false || $GSETTINGS_CMD set $SCHEMA compact-mode true ;;
        20)
            echo "   1) Centre (center)"
            echo "   2) En bas à gauche (bottom-left)"
            echo "   3) En haut à gauche (top-left)"
            echo "   4) En haut à droite (top-right)"
            read -p " Choix [1-4] : " C
            case "$C" in
                1) $GSETTINGS_CMD set $SCHEMA menu-position "center" ;;
                2) $GSETTINGS_CMD set $SCHEMA menu-position "bottom-left" ;;
                3) $GSETTINGS_CMD set $SCHEMA menu-position "top-left" ;;
                4) $GSETTINGS_CMD set $SCHEMA menu-position "top-right" ;;
            esac
            ;;
        r|R)
            read -p " Confirmer la réinitialisation par défaut ? [o/N] : " CONF
            if [[ "$CONF" =~ ^[oOyY]$ ]]; then
                for k in theme-mode logo-color launch-custom-app custom-app-id topbar-theme \
                         invisible-elements-color appindicator-position hide-top-bar keep-activities-button \
                         autohide extend-on-maximize always-bar-mode bar-icons-alignment icon-size \
                         position show-quick-settings show-date-menu show-activities-button \
                         clock-position date-format dark-tiles island-mode vertical-alignment \
                         disable-overview-at-startup super-key-opens-launcher replace-gnome-app-menu \
                         compact-mode menu-position; do
                    $GSETTINGS_CMD reset $SCHEMA "$k" 2>/dev/null
                done
                echo " Paramètres réinitialisés !"
                sleep 1
            fi
            ;;
        q|Q)
            break
            ;;
    esac
done
