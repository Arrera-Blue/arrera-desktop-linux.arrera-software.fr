#!/bin/bash
# ==============================================================================
# flavor_builder.sh - Configurateur de Saveurs Arrera & Éditeur GSettings
# Extensions :
#   - app-menu@linux.arrera-software.fr
#   - dock@linux.arrera-software.fr
#   - top-bar@linux.arrera-software.fr
#   - Gestion de l'activation/désactivation d'extensions custom & compagnons
# ==============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"

# Schémas GSettings
SCHEMA_DOCK="org.gnome.shell.extensions.dock"
SCHEMA_TOPBAR="org.gnome.shell.extensions.top-bar"
SCHEMA_APPMENU="org.gnome.shell.extensions.app-menu"

UUID_DOCK="dock@linux.arrera-software.fr"
UUID_TOPBAR="top-bar@linux.arrera-software.fr"
UUID_APPMENU="app-menu@linux.arrera-software.fr"

DIR_DOCK="$SCRIPT_DIR/dock@linux.arrera-software.fr"
DIR_TOPBAR="$SCRIPT_DIR/top-bar@linux.arrera-software.fr"
DIR_APPMENU="$SCRIPT_DIR/app-menu@linux.arrera-software.fr"

# Couleurs du terminal
GREEN="\033[0;32m"
BLUE="\033[0;34m"
CYAN="\033[0;36m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
MAGENTA="\033[0;35m"
BOLD="\033[1m"
RESET="\033[0m"

# ------------------------------------------------------------------------------
# COMPILATION & ACCÈS GSETTINGS
# ------------------------------------------------------------------------------

ensure_schemas_compiled() {
    [ -d "$DIR_DOCK/schemas" ] && glib-compile-schemas "$DIR_DOCK/schemas" 2>/dev/null || true
    [ -d "$DIR_TOPBAR/schemas" ] && glib-compile-schemas "$DIR_TOPBAR/schemas" 2>/dev/null || true
    [ -d "$DIR_APPMENU/schemas" ] && glib-compile-schemas "$DIR_APPMENU/schemas" 2>/dev/null || true
}

get_val() {
    local schema="$1"
    local schemadir="$2"
    local key="$3"
    local val=""

    if gsettings list-schemas 2>/dev/null | grep -qx "$schema"; then
        val=$(gsettings get "$schema" "$key" 2>/dev/null || true)
    elif [ -d "$schemadir" ]; then
        val=$(gsettings --schemadir "$schemadir" get "$schema" "$key" 2>/dev/null || true)
    fi

    if [ -z "$val" ]; then
        local dconf_path=$(echo "/$(echo "$schema" | tr '.' '/')/$key" | tr -s '/')
        val=$(dconf read "$dconf_path" 2>/dev/null || true)
    fi
    echo "$val" | tr -d "'"
}

set_val() {
    local schema="$1"
    local schemadir="$2"
    local key="$3"
    local val="$4"

    if gsettings list-schemas 2>/dev/null | grep -qx "$schema"; then
        gsettings set "$schema" "$key" "$val" 2>/dev/null || true
    elif [ -d "$schemadir" ]; then
        gsettings --schemadir "$schemadir" set "$schema" "$key" "$val" 2>/dev/null || true
    fi

    local dconf_path=$(echo "/$(echo "$schema" | tr '.' '/')/$key" | tr -s '/')
    dconf write "$dconf_path" "$val" 2>/dev/null || true
}

get_dock()    { get_val "$SCHEMA_DOCK"    "$DIR_DOCK/schemas"    "$1"; }
set_dock()    { set_val "$SCHEMA_DOCK"    "$DIR_DOCK/schemas"    "$1" "$2"; }

get_topbar()  { get_val "$SCHEMA_TOPBAR"  "$DIR_TOPBAR/schemas"  "$1"; }
set_topbar()  { set_val "$SCHEMA_TOPBAR"  "$DIR_TOPBAR/schemas"  "$1" "$2"; }

get_appmenu() { get_val "$SCHEMA_APPMENU" "$DIR_APPMENU/schemas" "$1"; }
set_appmenu() { set_val "$SCHEMA_APPMENU" "$DIR_APPMENU/schemas" "$1" "$2"; }

toggle_dock() {
    local key="$1"
    local cur=$(get_dock "$key")
    if [ "$cur" = "true" ]; then
        set_dock "$key" "false"
    else
        set_dock "$key" "true"
    fi
}

toggle_topbar() {
    local key="$1"
    local cur=$(get_topbar "$key")
    if [ "$cur" = "true" ]; then
        set_topbar "$key" "false"
    else
        set_topbar "$key" "true"
    fi
}

toggle_appmenu() {
    local key="$1"
    local cur=$(get_appmenu "$key")
    if [ "$cur" = "true" ]; then
        set_appmenu "$key" "false"
    else
        set_appmenu "$key" "true"
    fi
}

fmt_bool() {
    local val="$1"
    if [ "$val" = "true" ]; then
        echo -e "${GREEN}${BOLD}Activé${RESET} (true)"
    else
        echo -e "${RED}Désactivé${RESET} (false)"
    fi
}

fmt_choice() {
    local val="$1"
    echo -e "${CYAN}${BOLD}${val}${RESET}"
}

# ------------------------------------------------------------------------------
# GESTION DE L'ACTIVATION / DÉSACTIVATION DES EXTENSIONS GNOME
# ------------------------------------------------------------------------------

is_ext_enabled() {
    local uuid="$1"
    if command -v gnome-extensions >/dev/null 2>&1; then
        if gnome-extensions list --enabled 2>/dev/null | grep -qx "$uuid"; then
            echo "true"
            return
        fi
    fi
    if gsettings get org.gnome.shell enabled-extensions 2>/dev/null | grep -Fq "'$uuid'"; then
        echo "true"
        return
    fi
    echo "false"
}

set_ext_state() {
    local uuid="$1"
    local state="$2" # "true" ou "false"

    if [ "$state" = "true" ]; then
        if command -v gnome-extensions >/dev/null 2>&1; then
            gnome-extensions enable "$uuid" 2>/dev/null || true
        fi
        python3 -c "
import subprocess, ast
res = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], capture_output=True, text=True)
try:
    exts = ast.literal_eval(res.stdout.strip())
except Exception:
    exts = []
if '$uuid' not in exts:
    exts.append('$uuid')
subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(exts)])
" 2>/dev/null || true
    else
        if command -v gnome-extensions >/dev/null 2>&1; then
            gnome-extensions disable "$uuid" 2>/dev/null || true
        fi
        python3 -c "
import subprocess, ast
res = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], capture_output=True, text=True)
try:
    exts = ast.literal_eval(res.stdout.strip())
except Exception:
    exts = []
exts = [e for e in exts if e != '$uuid']
subprocess.run(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(exts)])
" 2>/dev/null || true
    fi
}

toggle_ext() {
    local uuid="$1"
    local cur=$(is_ext_enabled "$uuid")
    if [ "$cur" = "true" ]; then
        set_ext_state "$uuid" "false"
    else
        set_ext_state "$uuid" "true"
    fi
}

get_installed_extensions_list() {
    python3 -c "
import os, json, subprocess, ast

exts = {}
priority = [
    'dock@linux.arrera-software.fr',
    'top-bar@linux.arrera-software.fr',
    'app-menu@linux.arrera-software.fr',
    'org.gnome.shell.extensions.spot',
    'forge@jmmaranan.com',
    'GPaste@gnome-shell-extensions.gnome.org',
    'appindicatorsupport@rgcjonas.gmail.com',
    'dash-to-dock@micxgx.gmail.com',
    'nightthemeswitcher@romainvigier.fr',
    'restartto@tiagoporsch.github.io'
]

dirs = [os.path.expanduser('~/.local/share/gnome-shell/extensions'), '/usr/share/gnome-shell/extensions']
for base in dirs:
    if os.path.isdir(base):
        for item in os.listdir(base):
            meta_path = os.path.join(base, item, 'metadata.json')
            if os.path.isfile(meta_path):
                name = item
                try:
                    with open(meta_path) as f:
                        name = json.load(f).get('name', item)
                except:
                    pass
                exts[item] = name

res = subprocess.run(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], capture_output=True, text=True)
try:
    for e in ast.literal_eval(res.stdout.strip()):
        if e not in exts:
            exts[e] = e
except:
    pass

ordered = []
for p in priority:
    if p in exts:
        ordered.append((p, exts[p]))
for k, v in sorted(exts.items()):
    if k not in [x[0] for x in ordered]:
        ordered.append((k, v))

for uuid, name in ordered:
    print(f'{uuid}\t{name}')
"
}

reload_extensions() {
    if command -v gnome-extensions >/dev/null 2>&1; then
        echo -e "${YELLOW}  ↻ Rechargement des extensions Arrera...${RESET}"
        [ "$(is_ext_enabled "$UUID_DOCK")" = "true" ] && gnome-extensions disable "$UUID_DOCK" 2>/dev/null || true
        [ "$(is_ext_enabled "$UUID_TOPBAR")" = "true" ] && gnome-extensions disable "$UUID_TOPBAR" 2>/dev/null || true
        [ "$(is_ext_enabled "$UUID_APPMENU")" = "true" ] && gnome-extensions disable "$UUID_APPMENU" 2>/dev/null || true
        sleep 0.3
        [ "$(is_ext_enabled "$UUID_DOCK")" = "true" ] && gnome-extensions enable "$UUID_DOCK" 2>/dev/null || true
        [ "$(is_ext_enabled "$UUID_TOPBAR")" = "true" ] && gnome-extensions enable "$UUID_TOPBAR" 2>/dev/null || true
        [ "$(is_ext_enabled "$UUID_APPMENU")" = "true" ] && gnome-extensions enable "$UUID_APPMENU" 2>/dev/null || true
        echo -e "${GREEN}✔ Extensions rechargées !${RESET}"
    else
        echo -e "${YELLOW}gnome-extensions non disponible.${RESET}"
    fi
}

reset_all_defaults() {
    echo -e "${YELLOW}==> Réinitialisation de tous les paramètres par défaut...${RESET}"
    ensure_schemas_compiled
    if command -v gsettings >/dev/null 2>&1; then
        gsettings reset-recursively "$SCHEMA_DOCK" 2>/dev/null || true
        gsettings reset-recursively "$SCHEMA_TOPBAR" 2>/dev/null || true
        gsettings reset-recursively "$SCHEMA_APPMENU" 2>/dev/null || true
    fi
    reload_extensions
    echo -e "${GREEN}✔ Réinitialisation terminée !${RESET}"
}

# ------------------------------------------------------------------------------
# SOUS-MENU : GESTION DE L'ACTIVATION DES EXTENSIONS (ARRERA & CUSTOM)
# ------------------------------------------------------------------------------

menu_manage_extensions() {
    while true; do
        clear
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e "       ${YELLOW}${BOLD}Activation / Désactivation des Extensions GNOME${RESET}"
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e " Activez ou désactivez les extensions pour composer votre saveur :"
        echo "------------------------------------------------------------------"

        # Lire dynamiquement les extensions installées
        local ext_uuids=()
        local ext_names=()
        local idx=1

        while IFS=$'\t' read -r uuid name; do
            [ -z "$uuid" ] && continue
            ext_uuids+=("$uuid")
            ext_names+=("$name")
            local is_on=$(is_ext_enabled "$uuid")
            local status_tag=""
            if [ "$is_on" = "true" ]; then
                status_tag="${GREEN}${BOLD}[ Activé ]${RESET}"
            else
                status_tag="${RED}[ Désactivé ]${RESET}"
            fi

            printf " %2d) %-15b %-26s ${CYAN}(%s)${RESET}\n" "$idx" "$status_tag" "$name" "$uuid"
            idx=$((idx + 1))
        done < <(get_installed_extensions_list)

        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}c)${RESET} Saisir manuellement l'UUID d'une extension custom"
        echo -e " ${BOLD}b)${RESET} Retour au menu principal"
        echo -e "${BOLD}==================================================================${RESET}"
        read -p " Choisissez une extension à basculer [1-$((idx - 1)), c, b] : " C_EXT

        case "$C_EXT" in
            b|B|"")
                break
                ;;
            c|C)
                echo ""
                read -p " Entrez l'UUID de l'extension custom (ex: my-extension@domain.com) : " custom_uuid
                if [ -n "$custom_uuid" ]; then
                    toggle_ext "$custom_uuid"
                    local nstate=$(is_ext_enabled "$custom_uuid")
                    echo -e " Extension $custom_uuid : $(fmt_bool "$nstate")"
                    sleep 1
                fi
                ;;
            *)
                if [[ "$C_EXT" =~ ^[0-9]+$ ]] && [ "$C_EXT" -ge 1 ] && [ "$C_EXT" -le "${#ext_uuids[@]}" ]; then
                    local target_uuid="${ext_uuids[$((C_EXT - 1))]}"
                    toggle_ext "$target_uuid"
                else
                    echo -e "${RED}Choix invalide.${RESET}"
                    sleep 1
                fi
                ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# SOUS-MENU : ARRERA DOCK (17 PARAMÈTRES + ÉTAT EXTENSION)
# ------------------------------------------------------------------------------

menu_dock() {
    while true; do
        clear
        ensure_schemas_compiled
        local ext_state=$(is_ext_enabled "$UUID_DOCK")
        local v_autohide=$(get_dock "autohide")
        local v_extend=$(get_dock "extend-on-maximize")
        local v_always_bar=$(get_dock "always-bar-mode")
        local v_align=$(get_dock "bar-icons-alignment")
        local v_size=$(get_dock "icon-size")
        local v_theme=$(get_dock "theme-mode")
        local v_pos=$(get_dock "position")
        local v_qs=$(get_dock "show-quick-settings")
        local v_date=$(get_dock "show-date-menu")
        local v_act=$(get_dock "show-activities-button")
        local v_logo_color=$(get_dock "logo-color")
        local v_clock_pos=$(get_dock "clock-position")
        local v_date_fmt=$(get_dock "date-format")
        local v_dark_tiles=$(get_dock "dark-tiles")
        local v_island=$(get_dock "island-mode")
        local v_vert_align=$(get_dock "vertical-alignment")
        local v_no_overview=$(get_dock "disable-overview-at-startup")

        echo -e "${BOLD}==================================================================${RESET}"
        echo -e "       ${BLUE}${BOLD}Arrera Dock - Configuration (17 paramètres)${RESET}"
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e " ${YELLOW}${BOLD} 0) Extension Arrera Dock (Activer / Désactiver) : $(fmt_bool "$ext_state")${RESET}"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD} 1)${RESET} autohide                     : $(fmt_bool "$v_autohide")"
        echo -e " ${BOLD} 2)${RESET} extend-on-maximize           : $(fmt_bool "$v_extend")"
        echo -e " ${BOLD} 3)${RESET} always-bar-mode              : $(fmt_bool "$v_always_bar")"
        echo -e " ${BOLD} 4)${RESET} bar-icons-alignment          : $(fmt_choice "$v_align") [center / left]"
        echo -e " ${BOLD} 5)${RESET} icon-size                    : $(fmt_choice "$v_size") [small / medium / large]"
        echo -e " ${BOLD} 6)${RESET} theme-mode                   : $(fmt_choice "$v_theme") [expressive / black-outline / vanilla-gnome / black / white]"
        echo -e " ${BOLD} 7)${RESET} position                     : $(fmt_choice "$v_pos") [bottom / left / right]"
        echo -e " ${BOLD} 8)${RESET} show-quick-settings          : $(fmt_bool "$v_qs")"
        echo -e " ${BOLD} 9)${RESET} show-date-menu               : $(fmt_bool "$v_date")"
        echo -e " ${BOLD}10)${RESET} show-activities-button       : $(fmt_bool "$v_act")"
        echo -e " ${BOLD}11)${RESET} logo-color                   : $(fmt_choice "$v_logo_color") [colored / white / black]"
        echo -e " ${BOLD}12)${RESET} clock-position               : $(fmt_choice "$v_clock_pos") [top / between-logo-and-apps / bottom]"
        echo -e " ${BOLD}13)${RESET} date-format                  : $(fmt_choice "$v_date_fmt") [default / uppercase-date / uppercase-date-year / uppercase-datetime]"
        echo -e " ${BOLD}14)${RESET} dark-tiles                   : $(fmt_bool "$v_dark_tiles")"
        echo -e " ${BOLD}15)${RESET} island-mode                  : $(fmt_bool "$v_island")"
        echo -e " ${BOLD}16)${RESET} vertical-alignment           : $(fmt_choice "$v_vert_align") [top / center / bottom]"
        echo -e " ${BOLD}17)${RESET} disable-overview-at-startup  : $(fmt_bool "$v_no_overview")"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}r)${RESET} Réinitialiser le dock par défaut"
        echo -e " ${BOLD}b)${RESET} Retour au menu principal"
        echo -e "${BOLD}==================================================================${RESET}"
        read -p " Choisissez une option à modifier [0-17, r, b] : " C_DOCK

        case "$C_DOCK" in
            0) toggle_ext "$UUID_DOCK" ;;
            1) toggle_dock "autohide" ;;
            2) toggle_dock "extend-on-maximize" ;;
            3) toggle_dock "always-bar-mode" ;;
            4)
                echo "1) center  2) left"
                read -p "Alignement des icônes : " sel
                case "$sel" in
                    1|center) set_dock "bar-icons-alignment" "'center'" ;;
                    2|left)   set_dock "bar-icons-alignment" "'left'" ;;
                esac
                ;;
            5)
                echo "1) small (28px)  2) medium (36px)  3) large (48px)"
                read -p "Taille des icônes : " sel
                case "$sel" in
                    1|small)  set_dock "icon-size" "'small'" ;;
                    2|medium) set_dock "icon-size" "'medium'" ;;
                    3|large)  set_dock "icon-size" "'large'" ;;
                esac
                ;;
            6)
                echo "1) expressive  2) black-outline  3) vanilla-gnome  4) black  5) white"
                read -p "Thème de couleur du dock : " sel
                case "$sel" in
                    1|expressive)    set_dock "theme-mode" "'expressive'" ;;
                    2|black-outline) set_dock "theme-mode" "'black-outline'" ;;
                    3|vanilla-gnome) set_dock "theme-mode" "'vanilla-gnome'" ;;
                    4|black)         set_dock "theme-mode" "'black'" ;;
                    5|white)         set_dock "theme-mode" "'white'" ;;
                esac
                ;;
            7)
                echo "1) bottom  2) left  3) right"
                read -p "Position du dock : " sel
                case "$sel" in
                    1|bottom) set_dock "position" "'bottom'" ;;
                    2|left)   set_dock "position" "'left'" ;;
                    3|right)  set_dock "position" "'right'" ;;
                esac
                ;;
            8)  toggle_dock "show-quick-settings" ;;
            9)  toggle_dock "show-date-menu" ;;
            10) toggle_dock "show-activities-button" ;;
            11)
                echo "1) colored  2) white  3) black"
                read -p "Couleur du logo Arrera : " sel
                case "$sel" in
                    1|colored) set_dock "logo-color" "'colored'" ;;
                    2|white)   set_dock "logo-color" "'white'" ;;
                    3|black)   set_dock "logo-color" "'black'" ;;
                esac
                ;;
            12)
                echo "1) top  2) between-logo-and-apps  3) bottom"
                read -p "Position de l'horloge : " sel
                case "$sel" in
                    1|top)                   set_dock "clock-position" "'top'" ;;
                    2|between-logo-and-apps) set_dock "clock-position" "'between-logo-and-apps'" ;;
                    3|bottom)                set_dock "clock-position" "'bottom'" ;;
                esac
                ;;
            13)
                echo "1) default  2) uppercase-date  3) uppercase-date-year  4) uppercase-datetime"
                read -p "Format de date : " sel
                case "$sel" in
                    1|default)             set_dock "date-format" "'default'" ;;
                    2|uppercase-date)      set_dock "date-format" "'uppercase-date'" ;;
                    3|uppercase-date-year) set_dock "date-format" "'uppercase-date-year'" ;;
                    4|uppercase-datetime)  set_dock "date-format" "'uppercase-datetime'" ;;
                esac
                ;;
            14) toggle_dock "dark-tiles" ;;
            15) toggle_dock "island-mode" ;;
            16)
                echo "1) top  2) center  3) bottom"
                read -p "Alignement vertical : " sel
                case "$sel" in
                    1|top)    set_dock "vertical-alignment" "'top'" ;;
                    2|center) set_dock "vertical-alignment" "'center'" ;;
                    3|bottom) set_dock "vertical-alignment" "'bottom'" ;;
                esac
                ;;
            17) toggle_dock "disable-overview-at-startup" ;;
            r|R)
                gsettings reset-recursively "$SCHEMA_DOCK" 2>/dev/null || true
                ;;
            b|B|"")
                break
                ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# SOUS-MENU : ARRERA TOP BAR (8 PARAMÈTRES + ÉTAT EXTENSION)
# ------------------------------------------------------------------------------

menu_topbar() {
    while true; do
        clear
        ensure_schemas_compiled
        local ext_state=$(is_ext_enabled "$UUID_TOPBAR")
        local v_hide=$(get_topbar "hide-top-bar")
        local v_theme=$(get_topbar "theme")
        local v_invis_col=$(get_topbar "invisible-elements-color")
        local v_appind_pos=$(get_topbar "appindicator-position")
        local v_logo_col=$(get_topbar "logo-color")
        local v_launch_app=$(get_topbar "launch-custom-app")
        local v_custom_id=$(get_topbar "custom-app-id")
        local v_keep_act=$(get_topbar "keep-activities-button")

        echo -e "${BOLD}==================================================================${RESET}"
        echo -e "     ${CYAN}${BOLD}Arrera Top Bar - Configuration (8 paramètres)${RESET}"
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e " ${YELLOW}${BOLD}0) Extension Arrera Top Bar (Activer / Désactiver) : $(fmt_bool "$ext_state")${RESET}"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}1)${RESET} hide-top-bar             : $(fmt_bool "$v_hide")"
        echo -e " ${BOLD}2)${RESET} theme                    : $(fmt_choice "$v_theme") [vanilla / invisible / tinted-dark / tinted-light]"
        echo -e " ${BOLD}3)${RESET} invisible-elements-color : $(fmt_choice "$v_invis_col") [auto / white / black]"
        echo -e " ${BOLD}4)${RESET} appindicator-position    : $(fmt_choice "$v_appind_pos") [left / right]"
        echo -e " ${BOLD}5)${RESET} logo-color               : $(fmt_choice "$v_logo_col") [colored / white / black]"
        echo -e " ${BOLD}6)${RESET} launch-custom-app        : $(fmt_bool "$v_launch_app")"
        echo -e " ${BOLD}7)${RESET} custom-app-id            : ${YELLOW}${v_custom_id:-<aucun>}${RESET}"
        echo -e " ${BOLD}8)${RESET} keep-activities-button   : $(fmt_bool "$v_keep_act")"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}r)${RESET} Réinitialiser la barre supérieure par défaut"
        echo -e " ${BOLD}b)${RESET} Retour au menu principal"
        echo -e "${BOLD}==================================================================${RESET}"
        read -p " Choisissez une option à modifier [0-8, r, b] : " C_TB

        case "$C_TB" in
            0) toggle_ext "$UUID_TOPBAR" ;;
            1) toggle_topbar "hide-top-bar" ;;
            2)
                echo "1) vanilla  2) invisible  3) tinted-dark  4) tinted-light"
                read -p "Thème de la barre supérieure : " sel
                case "$sel" in
                    1|vanilla)      set_topbar "theme" "'vanilla'" ;;
                    2|invisible)    set_topbar "theme" "'invisible'" ;;
                    3|tinted-dark)  set_topbar "theme" "'tinted-dark'" ;;
                    4|tinted-light) set_topbar "theme" "'tinted-light'" ;;
                esac
                ;;
            3)
                echo "1) auto  2) white  3) black"
                read -p "Couleur en mode invisible : " sel
                case "$sel" in
                    1|auto)  set_topbar "invisible-elements-color" "'auto'" ;;
                    2|white) set_topbar "invisible-elements-color" "'white'" ;;
                    3|black) set_topbar "invisible-elements-color" "'black'" ;;
                esac
                ;;
            4)
                echo "1) right  2) left"
                read -p "Position AppIndicator : " sel
                case "$sel" in
                    1|right) set_topbar "appindicator-position" "'right'" ;;
                    2|left)  set_topbar "appindicator-position" "'left'" ;;
                esac
                ;;
            5)
                echo "1) colored  2) white  3) black"
                read -p "Couleur du logo Arrera : " sel
                case "$sel" in
                    1|colored) set_topbar "logo-color" "'colored'" ;;
                    2|white)   set_topbar "logo-color" "'white'" ;;
                    3|black)   set_topbar "logo-color" "'black'" ;;
                esac
                ;;
            6) toggle_topbar "launch-custom-app" ;;
            7)
                read -p "Identifiant .desktop ou commande (actuel: '$v_custom_id') : " new_app
                set_topbar "custom-app-id" "'$new_app'"
                ;;
            8) toggle_topbar "keep-activities-button" ;;
            r|R)
                gsettings reset-recursively "$SCHEMA_TOPBAR" 2>/dev/null || true
                ;;
            b|B|"")
                break
                ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# SOUS-MENU : ARRERA APP MENU (5 PARAMÈTRES + ÉTAT EXTENSION)
# ------------------------------------------------------------------------------

menu_appmenu() {
    while true; do
        clear
        ensure_schemas_compiled
        local ext_state=$(is_ext_enabled "$UUID_APPMENU")
        local v_super=$(get_appmenu "super-key-opens-launcher")
        local v_replace=$(get_appmenu "replace-gnome-app-menu")
        local v_compact=$(get_appmenu "compact-mode")
        local v_theme=$(get_appmenu "theme-mode")
        local v_pos=$(get_appmenu "menu-position")

        echo -e "${BOLD}==================================================================${RESET}"
        echo -e "     ${MAGENTA}${BOLD}Arrera App Menu - Configuration (5 paramètres)${RESET}"
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e " ${YELLOW}${BOLD}0) Extension Arrera App Menu (Activer / Désactiver) : $(fmt_bool "$ext_state")${RESET}"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}1)${RESET} super-key-opens-launcher : $(fmt_bool "$v_super")"
        echo -e " ${BOLD}2)${RESET} replace-gnome-app-menu   : $(fmt_bool "$v_replace")"
        echo -e " ${BOLD}3)${RESET} compact-mode             : $(fmt_bool "$v_compact")"
        echo -e " ${BOLD}4)${RESET} theme-mode               : $(fmt_choice "$v_theme") [expressive / black-outline / vanilla-gnome]"
        echo -e " ${BOLD}5)${RESET} menu-position            : $(fmt_choice "$v_pos") [center / bottom-left / top-left / top-right]"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}r)${RESET} Réinitialiser le menu d'applications par défaut"
        echo -e " ${BOLD}b)${RESET} Retour au menu principal"
        echo -e "${BOLD}==================================================================${RESET}"
        read -p " Choisissez une option à modifier [0-5, r, b] : " C_AM

        case "$C_AM" in
            0) toggle_ext "$UUID_APPMENU" ;;
            1) toggle_appmenu "super-key-opens-launcher" ;;
            2) toggle_appmenu "replace-gnome-app-menu" ;;
            3) toggle_appmenu "compact-mode" ;;
            4)
                echo "1) expressive  2) black-outline  3) vanilla-gnome"
                read -p "Thème de couleur du menu : " sel
                case "$sel" in
                    1|expressive)    set_appmenu "theme-mode" "'expressive'" ;;
                    2|black-outline) set_appmenu "theme-mode" "'black-outline'" ;;
                    3|vanilla-gnome) set_appmenu "theme-mode" "'vanilla-gnome'" ;;
                esac
                ;;
            5)
                echo "1) center  2) bottom-left  3) top-left  4) top-right"
                read -p "Emplacement du menu : " sel
                case "$sel" in
                    1|center)      set_appmenu "menu-position" "'center'" ;;
                    2|bottom-left) set_appmenu "menu-position" "'bottom-left'" ;;
                    3|top-left)    set_appmenu "menu-position" "'top-left'" ;;
                    4|top-right)   set_appmenu "menu-position" "'top-right'" ;;
                esac
                ;;
            r|R)
                gsettings reset-recursively "$SCHEMA_APPMENU" 2>/dev/null || true
                ;;
            b|B|"")
                break
                ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# AFFICHAGE DE TOUT L'ÉTAT ACTUEL
# ------------------------------------------------------------------------------

show_all_status() {
    ensure_schemas_compiled
    echo -e "${BOLD}==================================================================${RESET}"
    echo -e "           ${CYAN}Arrera Extensions - Récapitulatif Complet${RESET}"
    echo -e "${BOLD}==================================================================${RESET}"

    echo -e "${YELLOW}▶ État des extensions (Activée / Désactivée) :${RESET}"
    while IFS=$'\t' read -r uuid name; do
        [ -z "$uuid" ] && continue
        local is_on=$(is_ext_enabled "$uuid")
        local status_tag=""
        if [ "$is_on" = "true" ]; then
            status_tag="${GREEN}Activé${RESET}"
        else
            status_tag="${RED}Désactivé${RESET}"
        fi
        printf "   - %-28s : %-15b ${CYAN}(%s)${RESET}\n" "$name" "$status_tag" "$uuid"
    done < <(get_installed_extensions_list)
    echo ""

    echo -e "${BLUE}▶ Arrera Dock ($SCHEMA_DOCK) :${RESET}"
    echo "   autohide                     : $(get_dock "autohide")"
    echo "   extend-on-maximize           : $(get_dock "extend-on-maximize")"
    echo "   always-bar-mode              : $(get_dock "always-bar-mode")"
    echo "   bar-icons-alignment          : $(get_dock "bar-icons-alignment")"
    echo "   icon-size                    : $(get_dock "icon-size")"
    echo "   theme-mode                   : $(get_dock "theme-mode")"
    echo "   position                     : $(get_dock "position")"
    echo "   show-quick-settings          : $(get_dock "show-quick-settings")"
    echo "   show-date-menu               : $(get_dock "show-date-menu")"
    echo "   show-activities-button       : $(get_dock "show-activities-button")"
    echo "   logo-color                   : $(get_dock "logo-color")"
    echo "   clock-position               : $(get_dock "clock-position")"
    echo "   date-format                  : $(get_dock "date-format")"
    echo "   dark-tiles                   : $(get_dock "dark-tiles")"
    echo "   island-mode                  : $(get_dock "island-mode")"
    echo "   vertical-alignment           : $(get_dock "vertical-alignment")"
    echo "   disable-overview-at-startup  : $(get_dock "disable-overview-at-startup")"
    echo ""

    echo -e "${CYAN}▶ Arrera Top Bar ($SCHEMA_TOPBAR) :${RESET}"
    echo "   hide-top-bar                 : $(get_topbar "hide-top-bar")"
    echo "   theme                        : $(get_topbar "theme")"
    echo "   invisible-elements-color     : $(get_topbar "invisible-elements-color")"
    echo "   appindicator-position        : $(get_topbar "appindicator-position")"
    echo "   logo-color                   : $(get_topbar "logo-color")"
    echo "   launch-custom-app            : $(get_topbar "launch-custom-app")"
    echo "   custom-app-id                : $(get_topbar "custom-app-id")"
    echo "   keep-activities-button       : $(get_topbar "keep-activities-button")"
    echo ""

    echo -e "${MAGENTA}▶ Arrera App Menu ($SCHEMA_APPMENU) :${RESET}"
    echo "   super-key-opens-launcher     : $(get_appmenu "super-key-opens-launcher")"
    echo "   replace-gnome-app-menu       : $(get_appmenu "replace-gnome-app-menu")"
    echo "   compact-mode                 : $(get_appmenu "compact-mode")"
    echo "   theme-mode                   : $(get_appmenu "theme-mode")"
    echo "   menu-position                : $(get_appmenu "menu-position")"
    echo -e "${BOLD}==================================================================${RESET}"
}

# ------------------------------------------------------------------------------
# EXPORT VERS UN FICHIER TXT
# ------------------------------------------------------------------------------

export_flavor_to_file() {
    local target_file="$1"
    if [ -z "$target_file" ]; then
        local default_name="saveur_$(date +%Y%m%d_%H%M%S).txt"
        echo -e "${CYAN}Nom du fichier d'export (laissez vide pour '$default_name') :${RESET}"
        read -p "> " user_input
        target_file="${user_input:-$default_name}"
    fi

    # Si pas de chemin absolu ou relatif, enregistrer dans SCRIPT_DIR
    if [[ "$target_file" != /* ]]; then
        target_file="$SCRIPT_DIR/$target_file"
    fi

    ensure_schemas_compiled

    # Lecture des 30 valeurs GSettings
    # Dock
    local d_autohide=$(get_dock "autohide")
    local d_extend=$(get_dock "extend-on-maximize")
    local d_always_bar=$(get_dock "always-bar-mode")
    local d_align=$(get_dock "bar-icons-alignment")
    local d_size=$(get_dock "icon-size")
    local d_theme=$(get_dock "theme-mode")
    local d_pos=$(get_dock "position")
    local d_qs=$(get_dock "show-quick-settings")
    local d_date=$(get_dock "show-date-menu")
    local d_act=$(get_dock "show-activities-button")
    local d_logo=$(get_dock "logo-color")
    local d_clock=$(get_dock "clock-position")
    local d_datefmt=$(get_dock "date-format")
    local d_dark=$(get_dock "dark-tiles")
    local d_island=$(get_dock "island-mode")
    local d_vert=$(get_dock "vertical-alignment")
    local d_no_overview=$(get_dock "disable-overview-at-startup")

    # Top Bar
    local tb_hide=$(get_topbar "hide-top-bar")
    local tb_theme=$(get_topbar "theme")
    local tb_invis=$(get_topbar "invisible-elements-color")
    local tb_appind=$(get_topbar "appindicator-position")
    local tb_logo=$(get_topbar "logo-color")
    local tb_launch=$(get_topbar "launch-custom-app")
    local tb_appid=$(get_topbar "custom-app-id")
    local tb_keepact=$(get_topbar "keep-activities-button")

    # App Menu
    local am_super=$(get_appmenu "super-key-opens-launcher")
    local am_replace=$(get_appmenu "replace-gnome-app-menu")
    local am_compact=$(get_appmenu "compact-mode")
    local am_theme=$(get_appmenu "theme-mode")
    local am_pos=$(get_appmenu "menu-position")

    local flavor_title=$(basename "$target_file" .txt)

    # Récupérer l'état des extensions
    local ext_lines=""
    local bash_ext_lines=""
    while IFS=$'\t' read -r uuid name; do
        [ -z "$uuid" ] && continue
        local st=$(is_ext_enabled "$uuid")
        ext_lines+="$uuid=$st"$'\n'
        if [ "$st" = "true" ]; then
            bash_ext_lines+="#     gnome-extensions enable \"$uuid\" 2>/dev/null || true"$'\n'
        else
            bash_ext_lines+="#     gnome-extensions disable \"$uuid\" 2>/dev/null || true"$'\n'
        fi
    done < <(get_installed_extensions_list)

    cat <<EOF > "$target_file"
# ==============================================================================
# SAVEUR ARRERA BLUE - EXPORT DE CONFIGURATION
# Nom         : $flavor_title
# Date        : $(date '+%Y-%m-%d %H:%M:%S')
# Fichier     : $(basename "$target_file")
# ==============================================================================

# ------------------------------------------------------------------------------
# 1. EXTENSIONS GNOME (État d'activation / désactivation)
# ------------------------------------------------------------------------------
[extensions]
$ext_lines
# ------------------------------------------------------------------------------
# 2. ARRERA DOCK (org.gnome.shell.extensions.dock)
# ------------------------------------------------------------------------------
[org.gnome.shell.extensions.dock]
autohide=$d_autohide
extend-on-maximize=$d_extend
always-bar-mode=$d_always_bar
bar-icons-alignment='$d_align'
icon-size='$d_size'
theme-mode='$d_theme'
position='$d_pos'
show-quick-settings=$d_qs
show-date-menu=$d_date
show-activities-button=$d_act
logo-color='$d_logo'
clock-position='$d_clock'
date-format='$d_datefmt'
dark-tiles=$d_dark
island-mode=$d_island
vertical-alignment='$d_vert'
disable-overview-at-startup=$d_no_overview

# ------------------------------------------------------------------------------
# 3. ARRERA TOP BAR (org.gnome.shell.extensions.top-bar)
# ------------------------------------------------------------------------------
[org.gnome.shell.extensions.top-bar]
hide-top-bar=$tb_hide
theme='$tb_theme'
invisible-elements-color='$tb_invis'
appindicator-position='$tb_appind'
logo-color='$tb_logo'
launch-custom-app=$tb_launch
custom-app-id='$tb_appid'
keep-activities-button=$tb_keepact

# ------------------------------------------------------------------------------
# 4. ARRERA APP MENU (org.gnome.shell.extensions.app-menu)
# ------------------------------------------------------------------------------
[org.gnome.shell.extensions.app-menu]
super-key-opens-launcher=$am_super
replace-gnome-app-menu=$am_replace
compact-mode=$am_compact
theme-mode='$am_theme'
menu-position='$am_pos'

# ==============================================================================
# CODE BASH PRÊT À L'EMPLOI POUR switch_flavor.sh :
# ==============================================================================
# apply_flavor_${flavor_title//[^a-zA-Z0-9_]/_}() {
#     ensure_schemas_compiled
#
#     # Activation / Désactivation des extensions
$bash_ext_lines
#     # Top Bar
#     set_topbar "hide-top-bar" "$tb_hide"
#     set_topbar "theme" "'$tb_theme'"
#     set_topbar "invisible-elements-color" "'$tb_invis'"
#     set_topbar "appindicator-position" "'$tb_appind'"
#     set_topbar "logo-color" "'$tb_logo'"
#     set_topbar "launch-custom-app" "$tb_launch"
#     set_topbar "custom-app-id" "'$tb_appid'"
#     set_topbar "keep-activities-button" "$tb_keepact"
#
#     # Dock
#     set_dock "autohide" "$d_autohide"
#     set_dock "extend-on-maximize" "$d_extend"
#     set_dock "always-bar-mode" "$d_always_bar"
#     set_dock "bar-icons-alignment" "'$d_align'"
#     set_dock "icon-size" "'$d_size'"
#     set_dock "theme-mode" "'$d_theme'"
#     set_dock "position" "'$d_pos'"
#     set_dock "show-quick-settings" "$d_qs"
#     set_dock "show-date-menu" "$d_date"
#     set_dock "show-activities-button" "$d_act"
#     set_dock "logo-color" "'$d_logo'"
#     set_dock "clock-position" "'$d_clock'"
#     set_dock "date-format" "'$d_datefmt'"
#     set_dock "dark-tiles" "$d_dark"
#     set_dock "island-mode" "$d_island"
#     set_dock "vertical-alignment" "'$d_vert'"
#     set_dock "disable-overview-at-startup" "$d_no_overview"
#
#     # App Menu
#     set_appmenu "super-key-opens-launcher" "$am_super"
#     set_appmenu "replace-gnome-app-menu" "$am_replace"
#     set_appmenu "compact-mode" "$am_compact"
#     set_appmenu "theme-mode" "'$am_theme'"
#     set_appmenu "menu-position" "'$am_pos'"
#
#     reload_extensions
# }
EOF

    echo -e "${GREEN}✔ Paramètres et extensions exportés avec succès dans :${RESET}"
    echo -e "   ${BOLD}$target_file${RESET}"
}

# ------------------------------------------------------------------------------
# IMPORT DEPUIS UN FICHIER TXT
# ------------------------------------------------------------------------------

import_flavor_from_file() {
    local source_file="$1"
    if [ -z "$source_file" ]; then
        echo -e "${CYAN}Entrez le chemin ou le nom du fichier saveur à importer :${RESET}"
        read -p "> " source_file
    fi

    if [[ "$source_file" != /* ]] && [ ! -f "$source_file" ]; then
        source_file="$SCRIPT_DIR/$source_file"
    fi

    if [ ! -f "$source_file" ]; then
        echo -e "${RED}Erreur : Le fichier '$source_file' n'existe pas.${RESET}"
        return 1
    fi

    ensure_schemas_compiled
    echo -e "${CYAN}==> Importation de la saveur depuis : ${BOLD}$source_file${RESET}..."

    local current_schema=""
    while IFS= read -r line || [ -n "$line" ]; do
        line=$(echo "$line" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
        [[ -z "$line" || "$line" =~ ^# ]] && continue

        if [[ "$line" =~ ^\[(.*)\]$ ]]; then
            current_schema="${BASH_REMATCH[1]}"
            continue
        fi

        if [[ "$line" =~ ^([^=]+)=(.*)$ ]]; then
            local key="${BASH_REMATCH[1]}"
            local val="${BASH_REMATCH[2]}"

            case "$current_schema" in
                "extensions")
                    set_ext_state "$key" "$val"
                    ;;
                "$SCHEMA_DOCK")
                    set_dock "$key" "$val"
                    ;;
                "$SCHEMA_TOPBAR")
                    set_topbar "$key" "$val"
                    ;;
                "$SCHEMA_APPMENU")
                    set_appmenu "$key" "$val"
                    ;;
            esac
        fi
    done < "$source_file"

    reload_extensions
    echo -e "${GREEN}✔ Saveur appliquée avec succès depuis $source_file !${RESET}"
}

# ------------------------------------------------------------------------------
# INTERFACE PRINCIPALE (MENU)
# ------------------------------------------------------------------------------

main_menu() {
    ensure_schemas_compiled
    while true; do
        clear
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e "      ${CYAN}${BOLD}Arrera Blue - Configurateur Global & Éditeur de Saveurs${RESET}"
        echo -e "${BOLD}==================================================================${RESET}"
        echo -e " Ce script vous permet de régler l'ensemble des 30 paramètres GSettings,"
        echo -e " d'activer/désactiver vos extensions custom, et d'exporter vos saveurs."
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}1)${RESET} Configurer ${BLUE}${BOLD}Arrera Dock${RESET}           (17 paramètres)"
        echo -e " ${BOLD}2)${RESET} Configurer ${CYAN}${BOLD}Arrera Top Bar${RESET}        (8 paramètres)"
        echo -e " ${BOLD}3)${RESET} Configurer ${MAGENTA}${BOLD}Arrera App Menu${RESET}       (5 paramètres)"
        echo -e " ${BOLD}4)${RESET} ${YELLOW}${BOLD}Activer / Désactiver des extensions${RESET} (Arrera & Custom)"
        echo "------------------------------------------------------------------"
        echo -e " ${BOLD}s)${RESET} Afficher le ${BOLD}récapitulatif complet${RESET} de la configuration"
        echo -e " ${BOLD}e)${RESET} ${GREEN}${BOLD}Exporter la configuration actuelle${RESET} dans un fichier .txt"
        echo -e " ${BOLD}i)${RESET} ${YELLOW}${BOLD}Importer et appliquer une saveur${RESET} depuis un fichier .txt"
        echo -e " ${BOLD}l)${RESET} Recharger les extensions GNOME Shell"
        echo -e " ${BOLD}r)${RESET} Réinitialiser tous les paramètres par défaut"
        echo -e " ${BOLD}q)${RESET} Quitter"
        echo -e "${BOLD}==================================================================${RESET}"
        read -p " Votre choix [1-4, s, e, i, l, r, q] : " CHOIX_PRINCIPAL

        case "$CHOIX_PRINCIPAL" in
            1) menu_dock ;;
            2) menu_topbar ;;
            3) menu_appmenu ;;
            4) menu_manage_extensions ;;
            s|S)
                clear
                show_all_status
                read -p " Appuyez sur Entrée pour revenir au menu..." _
                ;;
            e|E)
                echo ""
                export_flavor_to_file
                read -p " Appuyez sur Entrée pour continuer..." _
                ;;
            i|I)
                echo ""
                import_flavor_from_file
                read -p " Appuyez sur Entrée pour continuer..." _
                ;;
            l|L)
                echo ""
                reload_extensions
                read -p " Appuyez sur Entrée pour continuer..." _
                ;;
            r|R)
                echo ""
                read -p " Voulez-vous vraiment réinitialiser TOUS les paramètres ? (o/N) : " confirm
                if [[ "$confirm" =~ ^[oOyY]$ ]]; then
                    reset_all_defaults
                fi
                read -p " Appuyez sur Entrée pour continuer..." _
                ;;
            q|Q)
                echo "Au revoir !"
                exit 0
                ;;
            *)
                echo -e "${RED}Choix invalide.${RESET}"
                sleep 1
                ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# LIGNE DE COMMANDE DIRECTE
# ------------------------------------------------------------------------------

case "$1" in
    status|show|etat)
        show_all_status
        ;;
    export)
        export_flavor_to_file "$2"
        ;;
    import)
        import_flavor_from_file "$2"
        ;;
    enable)
        if [ -n "$2" ]; then
            set_ext_state "$2" "true"
            echo -e "${GREEN}✔ Extension $2 activée !${RESET}"
        else
            echo "Usage: $0 enable <uuid>"
        fi
        ;;
    disable)
        if [ -n "$2" ]; then
            set_ext_state "$2" "false"
            echo -e "${YELLOW}✔ Extension $2 désactivée !${RESET}"
        else
            echo "Usage: $0 disable <uuid>"
        fi
        ;;
    reload)
        reload_extensions
        ;;
    reset)
        reset_all_defaults
        ;;
    -h|--help|help)
        echo "Utilisation : $0 [status | export <fichier.txt> | import <fichier.txt> | enable <uuid> | disable <uuid> | reload | reset]"
        echo ""
        echo "Sans argument, le script lance le menu interactif complet."
        ;;
    "")
        main_menu
        ;;
    *)
        echo -e "${RED}Option inconnue : $1${RESET}"
        echo "Utilisez: $0 --help pour l'aide."
        exit 1
        ;;
esac
