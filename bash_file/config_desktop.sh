#!/bin/bash
# ==============================================================================
# config_desktop.sh - Gestionnaire de Configuration & Saveurs pour Arrera Desktop
# Distribution Arrera Blue Linux - GNOME 50+
#
# Utilisation :
#   ./config_desktop.sh                     -> Menu interactif complet
#   ./config_desktop.sh list                -> Lister toutes les options et valeurs
#   ./config_desktop.sh get <clé>           -> Lire la valeur d'une option
#   ./config_desktop.sh set <clé> <valeur>  -> Modifier une option
#   ./config_desktop.sh preset <1|2|3>      -> Appliquer un preset officiel
#   ./config_desktop.sh export <fichier>    -> Exporter la configuration en .txt
#   ./config_desktop.sh import <fichier>    -> Charger une saveur depuis un .txt
#   ./config_desktop.sh reset               -> Réinitialiser les paramètres par défaut
# ==============================================================================

set -e

SCHEMA="org.gnome.shell.extensions.arrera-desktop"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Détection et compilation locale des schémas si nécessaire
SCHEMAS_DIR=""
if [ -d "$SCRIPT_DIR/schemas" ]; then
    SCHEMAS_DIR="$SCRIPT_DIR/schemas"
elif [ -d "$SCRIPT_DIR/../schemas" ]; then
    SCHEMAS_DIR="$(cd "$SCRIPT_DIR/../schemas" && pwd)"
fi

if [ -n "$SCHEMAS_DIR" ] && [ -d "$SCHEMAS_DIR" ]; then
    glib-compile-schemas "$SCHEMAS_DIR" 2>/dev/null || true
fi

# Choix de la commande GSettings (avec schemadir si le schéma n'est pas encore installé dans le système)
if ! gsettings list-schemas 2>/dev/null | grep -qx "$SCHEMA"; then
    if [ -n "$SCHEMAS_DIR" ] && [ -d "$SCHEMAS_DIR" ]; then
        GSETTINGS_CMD="gsettings --schemadir $SCHEMAS_DIR"
    else
        GSETTINGS_CMD="gsettings"
    fi
else
    GSETTINGS_CMD="gsettings"
fi

# Couleurs du terminal
GREEN="\033[0;32m"
BLUE="\033[0;34m"
CYAN="\033[0;36m"
YELLOW="\033[1;33m"
RED="\033[0;31m"
MAGENTA="\033[0;35m"
BOLD="\033[1m"
RESET="\033[0m"
NC="$RESET"

# ------------------------------------------------------------------------------
# FONCTIONS UTILITAIRES GSETTINGS
# ------------------------------------------------------------------------------

get_val() {
    local key="$1"
    local raw
    raw=$($GSETTINGS_CMD get "$SCHEMA" "$key" 2>/dev/null || echo "null")
    # Nettoyer les quotes simples entourant les chaînes pour l'affichage
    echo "$raw" | sed -e "s/^'//" -e "s/'$//"
}

set_val() {
    local key="$1"
    local val="$2"

    # Détection si c'est un booléen ou une chaîne
    if [ "$val" = "true" ] || [ "$val" = "false" ]; then
        $GSETTINGS_CMD set "$SCHEMA" "$key" "$val"
    else
        $GSETTINGS_CMD set "$SCHEMA" "$key" "'$val'"
    fi
}

# ------------------------------------------------------------------------------
# EXPORT & IMPORT DE SAVEURS (FICHIERS .TXT)
# ------------------------------------------------------------------------------

export_to_file() {
    local outfile="$1"
    if [ -z "$outfile" ]; then
        echo -e "${RED}❌ Erreur : veuillez spécifier un chemin de fichier (ex: ./ma_saveur.txt).${NC}"
        return 1
    fi

    # Création du dossier parent si besoin
    mkdir -p "$(dirname "$outfile")" 2>/dev/null || true

    cat << EOF > "$outfile"
# ==============================================================================
# Saveur Arrera Desktop (Exporté le $(date '+%Y-%m-%d %H:%M:%S'))
# Schéma : org.gnome.shell.extensions.arrera-desktop
# ==============================================================================

[general]
theme-mode=$(get_val theme-mode)
logo-color=$(get_val logo-color)
launch-custom-app=$(get_val launch-custom-app)
custom-app-id=$(get_val custom-app-id)

[top-bar]
topbar-theme=$(get_val topbar-theme)
invisible-elements-color=$(get_val invisible-elements-color)
hide-top-bar=$(get_val hide-top-bar)
keep-activities-button=$(get_val keep-activities-button)

[dock]
position=$(get_val position)
autohide=$(get_val autohide)
extend-on-maximize=$(get_val extend-on-maximize)
always-bar-mode=$(get_val always-bar-mode)
bar-icons-alignment=$(get_val bar-icons-alignment)
icon-size=$(get_val icon-size)
island-mode=$(get_val island-mode)
vertical-alignment=$(get_val vertical-alignment)
show-activities-button=$(get_val show-activities-button)
show-date-menu=$(get_val show-date-menu)
show-quick-settings=$(get_val show-quick-settings)
clock-position=$(get_val clock-position)
date-format=$(get_val date-format)
disable-overview-at-startup=$(get_val disable-overview-at-startup)

[app-launcher]
super-key-opens-launcher=$(get_val super-key-opens-launcher)
replace-gnome-app-menu=$(get_val replace-gnome-app-menu)
compact-mode=$(get_val compact-mode)
menu-position=$(get_val menu-position)

[arrera-spot]
enable-arrera-spot=$(get_val enable-arrera-spot)

[gestures]
enable-shake-to-screenshot=$(get_val enable-shake-to-screenshot)
enable-forge=$(get_val enable-forge)
enable-desktop-icons=$(get_val enable-desktop-icons)
EOF

    echo -e "${GREEN}✅ Saveur exportée avec succès dans : ${BOLD}${outfile}${RESET}"
}

import_from_file() {
    local infile="$1"
    if [ -z "$infile" ] || [ ! -f "$infile" ]; then
        echo -e "${RED}❌ Erreur : fichier introuvable (${infile}).${NC}"
        return 1
    fi

    echo -e "${BLUE}==> Import de la saveur depuis : ${BOLD}${infile}${RESET}..."
    local count=0

    while IFS='=' read -r key val || [ -n "$key" ]; do
        # Ignorer les commentaires et lignes vides
        key="$(echo "$key" | xargs)"
        val="$(echo "$val" | xargs)"
        [[ "$key" =~ ^#.*$ ]] && continue
        [[ "$key" =~ ^\[.*\]$ ]] && continue
        [ -z "$key" ] && continue

        # Migration automatique des anciens noms de thème supprimés
        if [ "$key" = "theme-mode" ] && { [ "$val" = "expressive" ] || [ "$val" = "black-outline" ]; }; then
            val="material-expressive"
        fi

        # Appliquer la clé
        if set_val "$key" "$val" 2>/dev/null; then
            count=$((count + 1))
        fi
    done < "$infile"

    echo -e "${GREEN}✅ ${count} paramètres appliqués avec succès depuis la saveur !${NC}"
}

# ------------------------------------------------------------------------------
# PRESETS OFFICIELS ARRERA BLUE
# ------------------------------------------------------------------------------

apply_preset_1() {
    echo -e "${CYAN}==> Application du Design 1 : Bureau Moderne (Top Bar standard + Dock flottant en bas)...${NC}"
    set_val hide-top-bar false
    set_val topbar-theme "vanilla"
    set_val position "bottom"
    set_val autohide false
    set_val extend-on-maximize true
    set_val always-bar-mode false
    set_val bar-icons-alignment "center"
    set_val island-mode false
    set_val show-quick-settings false
    set_val show-date-menu false
    set_val show-activities-button false
    set_val compact-mode false
    set_val menu-position "center"
    set_val enable-forge true
    set_val enable-desktop-icons false
    echo -e "${GREEN}✅ Design 1 appliqué !${NC}"
}

apply_preset_2() {
    echo -e "${CYAN}==> Application du Design 2 : Barre Unique Inférieure (Dock bord à bord, Top Bar masquée)...${NC}"
    set_val hide-top-bar true
    set_val position "bottom"
    set_val autohide false
    set_val extend-on-maximize true
    set_val always-bar-mode true
    set_val bar-icons-alignment "left"
    set_val island-mode false
    set_val show-quick-settings true
    set_val show-date-menu true
    set_val show-activities-button true
    set_val clock-position "between-logo-and-apps"
    set_val date-format "uppercase-date"
    set_val compact-mode true
    set_val menu-position "bottom-left"
    set_val enable-forge false
    set_val enable-desktop-icons true
    echo -e "${GREEN}✅ Design 2 appliqué !${NC}"
}

apply_preset_3() {
    echo -e "${CYAN}==> Application du Design 3 : Island Mode (Dock transparent vertical en tuiles sombres à droite)...${NC}"
    set_val hide-top-bar false
    set_val topbar-theme "invisible"
    set_val invisible-elements-color "auto"
    set_val position "right"
    set_val vertical-alignment "center"
    set_val autohide false
    set_val extend-on-maximize false
    set_val always-bar-mode false
    set_val island-mode true
    set_val show-quick-settings false
    set_val show-date-menu true
    set_val show-activities-button false
    set_val clock-position "top"
    set_val compact-mode false
    set_val menu-position "top-right"
    set_val enable-forge true
    set_val enable-desktop-icons false
    echo -e "${GREEN}✅ Design 3 appliqué !${NC}"
}

reset_defaults() {
    echo -e "${YELLOW}==> Réinitialisation des paramètres aux valeurs d'origine...${NC}"
    $GSETTINGS_CMD reset-recursively "$SCHEMA"
    echo -e "${GREEN}✅ Paramètres réinitialisés !${NC}"
}

# ------------------------------------------------------------------------------
# LISTAGE DES PARAMÈTRES
# ------------------------------------------------------------------------------

list_all_settings() {
    echo -e "${BOLD}${BLUE}==================================================================${NC}"
    echo -e "${BOLD}       État des Paramètres - Arrera Desktop                      ${NC}"
    echo -e "${BOLD}${BLUE}==================================================================${NC}"
    echo ""
    echo -e "${CYAN}--- 🎨 1. Général & Thème ---${NC}"
    printf "  %-32s : %s\n" "theme-mode" "$(get_val theme-mode)"
    printf "  %-32s : %s\n" "logo-color" "$(get_val logo-color)"
    printf "  %-32s : %s\n" "launch-custom-app" "$(get_val launch-custom-app)"
    printf "  %-32s : %s\n" "custom-app-id" "$(get_val custom-app-id)"
    printf "  %-32s : %s\n" "action-bouton-arrera" "$(get_button_action_label)"
    echo ""
    echo -e "${CYAN}--- 🖥️ 2. Barre Supérieure (Top Bar) ---${NC}"
    printf "  %-32s : %s\n" "topbar-theme" "$(get_val topbar-theme)"
    printf "  %-32s : %s\n" "invisible-elements-color" "$(get_val invisible-elements-color)"
    printf "  %-32s : %s\n" "hide-top-bar" "$(get_val hide-top-bar)"
    printf "  %-32s : %s\n" "keep-activities-button" "$(get_val keep-activities-button)"
    echo ""
    echo -e "${CYAN}--- 🚀 3. Dock Arrera ---${NC}"
    printf "  %-32s : %s\n" "position" "$(get_val position)"
    printf "  %-32s : %s\n" "autohide" "$(get_val autohide)"
    printf "  %-32s : %s\n" "extend-on-maximize" "$(get_val extend-on-maximize)"
    printf "  %-32s : %s\n" "always-bar-mode" "$(get_val always-bar-mode)"
    printf "  %-32s : %s\n" "bar-icons-alignment" "$(get_val bar-icons-alignment)"
    printf "  %-32s : %s\n" "icon-size" "$(get_val icon-size)"
    printf "  %-32s : %s\n" "island-mode" "$(get_val island-mode)"
    printf "  %-32s : %s\n" "vertical-alignment" "$(get_val vertical-alignment)"
    printf "  %-32s : %s\n" "show-activities-button" "$(get_val show-activities-button)"
    printf "  %-32s : %s\n" "show-date-menu" "$(get_val show-date-menu)"
    printf "  %-32s : %s\n" "show-quick-settings" "$(get_val show-quick-settings)"
    printf "  %-32s : %s\n" "clock-position" "$(get_val clock-position)"
    printf "  %-32s : %s\n" "date-format" "$(get_val date-format)"
    printf "  %-32s : %s\n" "disable-overview-at-startup" "$(get_val disable-overview-at-startup)"
    echo ""
    echo -e "${CYAN}--- 📱 4. Lanceur d'Applications (App Menu) ---${NC}"
    printf "  %-32s : %s\n" "super-key-opens-launcher" "$(get_val super-key-opens-launcher)"
    printf "  %-32s : %s\n" "replace-gnome-app-menu" "$(get_val replace-gnome-app-menu)"
    printf "  %-32s : %s\n" "compact-mode" "$(get_val compact-mode)"
    printf "  %-32s : %s\n" "menu-position" "$(get_val menu-position)"
    echo ""
    echo -e "${CYAN}--- 🔍 5. Arrera Spot (Barre Spotlight) ---${NC}"
    printf "  %-32s : %s\n" "enable-arrera-spot" "$(get_val enable-arrera-spot)"
    printf "  %-32s : %s\n" "spotlight-shortcut" "$(get_val spotlight-shortcut)"
    echo ""
    echo -e "${CYAN}--- ⚡ 6. Gestes & Extensions ---${NC}"
    printf "  %-32s : %s\n" "enable-shake-to-screenshot" "$(get_val enable-shake-to-screenshot)"
    printf "  %-32s : %s\n" "enable-forge" "$(get_val enable-forge)"
    printf "  %-32s : %s\n" "enable-desktop-icons" "$(get_val enable-desktop-icons)"
    echo ""
}

# ------------------------------------------------------------------------------
# GESTION DES APPLICATIONS & ACTION DU BOUTON ARRERA
# ------------------------------------------------------------------------------

get_installed_apps_list() {
    if command -v python3 >/dev/null 2>&1; then
        python3 -c "
import glob, configparser, os

paths = [
    '/usr/share/applications',
    os.path.expanduser('~/.local/share/applications'),
    '/var/lib/flatpak/exports/share/applications',
    os.path.expanduser('~/.local/share/flatpak/exports/share/applications')
]
apps = []
seen = set()

for p in paths:
    if not os.path.isdir(p):
        continue
    for f in sorted(glob.glob(os.path.join(p, '*.desktop'))):
        base = os.path.basename(f)
        if base in seen:
            continue
        seen.add(base)
        cp = configparser.ConfigParser(interpolation=None)
        try:
            cp.read(f, encoding='utf-8')
            if 'Desktop Entry' in cp:
                entry = cp['Desktop Entry']
                if entry.get('NoDisplay', 'false').lower() == 'true':
                    continue
                if entry.get('Type', 'Application') != 'Application':
                    continue
                name = entry.get('Name', '').strip()
                if name:
                    apps.append((name, base))
        except Exception:
            pass

apps = sorted(apps, key=lambda x: x[0].lower())
for name, base in apps:
    print(f'{name}\t{base}')
" 2>/dev/null
    else
        for f in /usr/share/applications/*.desktop ~/.local/share/applications/*.desktop; do
            [ -f "$f" ] || continue
            grep -q '^NoDisplay=true' "$f" && continue
            local name
            name=$(grep -m1 '^Name=' "$f" | cut -d= -f2-)
            [ -n "$name" ] && echo -e "${name}\t$(basename "$f")"
        done | sort -u
    fi
}

get_button_action_label() {
    local launch_custom
    launch_custom="$(get_val launch-custom-app)"
    local current_id
    current_id="$(get_val custom-app-id)"

    if [ "$launch_custom" != "true" ] || [ -z "$current_id" ] || [ "$current_id" = "overview" ] || [ "$current_id" = "activities" ]; then
        echo "Vue Activités GNOME (défaut)"
        return
    fi

    local human_name=""
    if command -v python3 >/dev/null 2>&1; then
        human_name=$(python3 -c "
import glob, configparser, os, sys
target = '$current_id'
paths = ['/usr/share/applications', os.path.expanduser('~/.local/share/applications'), '/var/lib/flatpak/exports/share/applications', os.path.expanduser('~/.local/share/flatpak/exports/share/applications')]
for p in paths:
    fp = os.path.join(p, target if target.endswith('.desktop') else target + '.desktop')
    if os.path.isfile(fp):
        cp = configparser.ConfigParser(interpolation=None)
        try:
            cp.read(fp, encoding='utf-8')
            if 'Desktop Entry' in cp and 'Name' in cp['Desktop Entry']:
                print(cp['Desktop Entry']['Name'])
                sys.exit(0)
        except Exception:
            pass
" 2>/dev/null || true)
    fi
    if [ -n "$human_name" ]; then
        echo "$human_name ($current_id)"
    else
        echo "$current_id"
    fi
}

set_button_action() {
    local target="$1"
    if [ -z "$target" ] || [ "$target" = "overview" ] || [ "$target" = "activities" ]; then
        set_val launch-custom-app false
        set_val custom-app-id ""
        set_val keep-activities-button false
        echo -e "${GREEN}✅ Bouton Arrera configuré pour ouvrir la Vue Activités GNOME (défaut).${RESET}"
    else
        if [[ ! "$target" =~ \.desktop$ ]]; then
            target="${target}.desktop"
        fi
        set_val launch-custom-app true
        set_val custom-app-id "$target"
        set_val keep-activities-button true
        echo -e "${GREEN}✅ Bouton Arrera configuré pour : ${BOLD}${target}${RESET}"
        echo -e "${CYAN}ℹ️  Le bouton Activités natif de GNOME est automatiquement réactivé sur la Top Bar.${RESET}"
    fi
}

menu_quick_apps() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       ⚡ Raccourcis Rapides d'Applications                       ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " 1) 📁 Fichiers / Nautilus          (org.gnome.Nautilus.desktop)"
        echo -e " 2) 💻 Terminal / Ptyxis / Console  (org.gnome.Ptyxis.desktop)"
        echo -e " 3) 🌐 Navigateur Web Firefox       (org.mozilla.firefox.desktop)"
        echo -e " 4) ⚙️  Paramètres GNOME             (org.gnome.Settings.desktop)"
        echo -e " 5) 📝 Éditeur de texte             (org.gnome.TextEditor.desktop)"
        echo -e " 6) 🛍️  Centre de Logiciels          (org.gnome.Software.desktop)"
        echo -e " 7) 📊 Moniteur du Système          (org.gnome.SystemMonitor.desktop)"
        echo -e " 8) 🔢 Calculatrice                 (org.gnome.Calculator.desktop)"
        echo -e " 9) 📅 Calendrier                   (org.gnome.Calendar.desktop)"
        echo -e "10) 🛠️  Ajustements GNOME (Tweaks)   (org.gnome.tweaks.desktop)"
        echo ""
        echo -e " 0) Annuler et revenir"
        echo ""
        read -rp "Votre choix : " q
        case "$q" in
            1) set_button_action "org.gnome.Nautilus.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            2)
                if [ -f "/usr/share/applications/org.gnome.Ptyxis.desktop" ]; then
                    set_button_action "org.gnome.Ptyxis.desktop"
                elif [ -f "/usr/share/applications/org.gnome.Console.desktop" ]; then
                    set_button_action "org.gnome.Console.desktop"
                elif [ -f "/usr/share/applications/org.gnome.Terminal.desktop" ]; then
                    set_button_action "org.gnome.Terminal.desktop"
                else
                    set_button_action "org.gnome.Ptyxis.desktop"
                fi
                read -rp "Appuyez sur Entrée pour continuer..."
                break ;;
            3)
                if [ -f "/usr/share/applications/org.mozilla.firefox.desktop" ]; then
                    set_button_action "org.mozilla.firefox.desktop"
                else
                    set_button_action "firefox.desktop"
                fi
                read -rp "Appuyez sur Entrée pour continuer..."
                break ;;
            4) set_button_action "org.gnome.Settings.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            5) set_button_action "org.gnome.TextEditor.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            6) set_button_action "org.gnome.Software.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            7) set_button_action "org.gnome.SystemMonitor.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            8) set_button_action "org.gnome.Calculator.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            9) set_button_action "org.gnome.Calendar.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            10) set_button_action "org.gnome.tweaks.desktop"; read -rp "Appuyez sur Entrée pour continuer..."; break ;;
            0) break ;;
        esac
    done
}

menu_installed_apps() {
    local filter=""
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       📦 Applications Installées sur le Système                  ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        [ -n "$filter" ] && echo -e " ${YELLOW}Filtre actif : \"$filter\"${RESET} (entrez 'all' pour réinitialiser)"
        echo ""

        local names=()
        local ids=()
        local count=0

        while IFS=$'\t' read -r app_name app_id; do
            [ -z "$app_name" ] && continue
            if [ -n "$filter" ]; then
                if ! echo "$app_name $app_id" | grep -qi "$filter"; then
                    continue
                fi
            fi
            names+=("$app_name")
            ids+=("$app_id")
            count=$((count + 1))
            printf " %2d) %-28s ${CYAN}(%s)${RESET}\n" "$count" "$app_name" "$app_id"
        done < <(get_installed_apps_list)

        local total=${#names[@]}
        if [ "$total" -eq 0 ]; then
            echo -e " ${RED}Aucune application ne correspond au filtre \"$filter\".${RESET}"
        fi

        echo ""
        echo -e " - Entrez le ${BOLD}numéro${RESET} de l'application (ex: 1)"
        echo -e " - Ou un ${BOLD}mot-clé${RESET} pour filtrer la liste (ex: term, code, web)"
        echo -e " 0) Retour"
        echo ""
        read -rp "Votre choix : " ans

        if [ "$ans" = "0" ] || [ "$ans" = "q" ] || [ "$ans" = "retour" ]; then
            break
        elif [ "$ans" = "all" ] || [ "$ans" = "tout" ]; then
            filter=""
        elif [[ "$ans" =~ ^[0-9]+$ ]] && [ "$ans" -ge 1 ] && [ "$ans" -le "$total" ]; then
            local idx=$((ans - 1))
            local sel_name="${names[$idx]}"
            local sel_id="${ids[$idx]}"
            set_button_action "$sel_id"
            read -rp "Appuyez sur Entrée pour continuer..."
            break
        elif [ -n "$ans" ]; then
            filter="$ans"
        fi
    done
}

menu_button_action() {
    while true; do
        clear
        local launch_custom
        launch_custom="$(get_val launch-custom-app)"
        local current_id
        current_id="$(get_val custom-app-id)"
        local action_label
        action_label="$(get_button_action_label)"

        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}     🔘 Application (.desktop) du Bouton Arrera                  ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " Application actuelle : ${GREEN}${BOLD}${action_label}${RESET}"
        if [ "$launch_custom" = "true" ] && [ -n "$current_id" ] && [ "$current_id" != "overview" ] && [ "$current_id" != "activities" ]; then
            echo -e " Bouton Activités GNOME : ${CYAN}Réactivé automatiquement sur la Top Bar${RESET}"
        else
            echo -e " Bouton Activités GNOME : ${YELLOW}Fusionné dans le bouton Arrera (défaut)${RESET}"
        fi
        echo -e "------------------------------------------------------------------"
        echo -e " Choisissez l'application (.desktop) à ouvrir au clic sur le logo :"
        echo ""
        echo -e " 1) 🪟 ${BOLD}Vue Activités GNOME${RESET} (Par défaut - Vue d'ensemble des fenêtres)"
        echo -e " 2) ⚡ ${BOLD}Raccourcis rapides d'applications courantes (.desktop)${RESET}"
        echo -e "       (Fichiers, Terminal, Firefox, Paramètres, Calculatrice...)"
        echo -e " 3) 📦 ${BOLD}Sélectionner parmi les applications installées (.desktop)${RESET}"
        echo -e " 4) ⌨️  ${BOLD}Saisie manuelle d'un fichier .desktop${RESET}"
        echo ""
        echo -e " 0) Retour"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1)
                set_button_action "overview"
                read -rp "Appuyez sur Entrée pour continuer..."
                ;;
            2)
                menu_quick_apps
                ;;
            3)
                menu_installed_apps
                ;;
            4)
                echo ""
                echo -e "Exemples : org.gnome.Nautilus.desktop, com.visualstudio.code.desktop, org.gnome.Ptyxis.desktop..."
                read -rp "Entrez l'identifiant .desktop : " custom_in
                custom_in="$(echo "$custom_in" | xargs)"
                if [ -n "$custom_in" ]; then
                    if [[ ! "$custom_in" =~ \.desktop$ ]]; then
                        custom_in="${custom_in}.desktop"
                    fi
                    local found=false
                    for p in /usr/share/applications ~/.local/share/applications /var/lib/flatpak/exports/share/applications ~/.local/share/flatpak/exports/share/applications; do
                        if [ -f "$p/$custom_in" ]; then
                            found=true
                            break
                        fi
                    done
                    if [ "$found" = true ]; then
                        set_button_action "$custom_in"
                    else
                        echo -e "${YELLOW}⚠️  Avertissement : le fichier \"$custom_in\" n'a pas été trouvé dans les dossiers standards d'applications.${RESET}"
                        read -rp "Voulez-vous quand même enregistrer cet identifiant .desktop ? (o/N) : " confirm
                        if [[ "$confirm" =~ ^[oOyY]$ ]]; then
                            set_button_action "$custom_in"
                        else
                            echo -e "${RED}Configuration annulée.${RESET}"
                        fi
                    fi
                fi
                read -rp "Appuyez sur Entrée pour continuer..."
                ;;
            0) break ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# MENU INTERACTIF
# ------------------------------------------------------------------------------

menu_general() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       1. Général & Thème Visuel                                  ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " 1) theme-mode         : [$(get_val theme-mode)]"
        echo -e "    ${YELLOW}Style visuel du dock, du lanceur et d'Arrera Spot (material-expressive, vanilla-gnome, black, white)${NC}"
        echo -e " 2) logo-color         : [$(get_val logo-color)]"
        echo -e "    ${YELLOW}Couleur du logo Arrera (colored: suit l'accentuation GNOME, white, black)${NC}"
        echo -e " 3) Action bouton logo : [$(get_button_action_label)]"
        echo -e "    ${YELLOW}Action au clic sur le logo Arrera (Vue Activités, App Menu, Spot, Application...)${NC}"
        echo -e " 4) enable-shake-to-screenshot : [$(get_val enable-shake-to-screenshot)]"
        echo -e "    ${YELLOW}Capture d'écran en secouant le curseur de la souris (true/false)${NC}"
        echo -e " 5) enable-forge               : [$(get_val enable-forge)]"
        echo -e "    ${YELLOW}Activer l'extension Forge (tiling de fenêtres) (true/false)${NC}"
        echo -e " 6) enable-desktop-icons       : [$(get_val enable-desktop-icons)]"
        echo -e "    ${YELLOW}Activer l'extension Desktop Icone (icônes sur le bureau) (true/false)${NC}"
        echo ""
        echo -e " 0) Retour au menu principal"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1)
                echo -e "Choix : 1=material-expressive, 2=vanilla-gnome, 3=black, 4=white"
                read -rp "Mode : " v
                case "$v" in
                    1) set_val theme-mode "material-expressive" ;;
                    2) set_val theme-mode "vanilla-gnome" ;;
                    3) set_val theme-mode "black" ;;
                    4) set_val theme-mode "white" ;;
                esac
                ;;
            2)
                echo -e "Choix : 1=colored, 2=white, 3=black"
                read -rp "Couleur : " v
                case "$v" in
                    1) set_val logo-color "colored" ;;
                    2) set_val logo-color "white" ;;
                    3) set_val logo-color "black" ;;
                esac
                ;;
            3)
                menu_button_action
                ;;
            4)
                [ "$(get_val enable-shake-to-screenshot)" = "true" ] && set_val enable-shake-to-screenshot false || set_val enable-shake-to-screenshot true
                ;;
            5)
                [ "$(get_val enable-forge)" = "true" ] && set_val enable-forge false || set_val enable-forge true
                ;;
            6)
                [ "$(get_val enable-desktop-icons)" = "true" ] && set_val enable-desktop-icons false || set_val enable-desktop-icons true
                ;;
            0) break ;;
        esac
    done
}

menu_topbar() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       2. Barre Supérieure (Top Bar)                             ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " 1) topbar-theme            : [$(get_val topbar-theme)]"
        echo -e "    ${YELLOW}Apparence de la barre (vanilla, material-expressive, invisible, tinted-dark, tinted-light)${NC}"
        echo -e " 2) invisible-elements-color : [$(get_val invisible-elements-color)]"
        echo -e "    ${YELLOW}Couleur des éléments si invisible (auto: selon fond d'écran, white, black)${NC}"
        echo -e " 3) hide-top-bar            : [$(get_val hide-top-bar)]"
        echo -e "    ${YELLOW}Masquer totalement la barre supérieure (les indicateurs vont dans le dock)${NC}"
        echo -e " 4) keep-activities-button  : [$(get_val keep-activities-button)]"
        echo -e "    ${YELLOW}Conserver le bouton Activités natif à droite du logo Arrera${NC}"
        echo ""
        echo -e " 0) Retour au menu principal"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1)
                echo -e "Choix : 1=vanilla, 2=material-expressive, 3=invisible, 4=tinted-dark, 5=tinted-light"
                read -rp "Thème : " v
                case "$v" in
                    1) set_val topbar-theme "vanilla" ;;
                    2) set_val topbar-theme "material-expressive" ;;
                    3) set_val topbar-theme "invisible" ;;
                    4) set_val topbar-theme "tinted-dark" ;;
                    5) set_val topbar-theme "tinted-light" ;;
                esac
                ;;
            2)
                echo -e "Choix : 1=auto, 2=white, 3=black"
                read -rp "Couleur : " v
                case "$v" in
                    1) set_val invisible-elements-color "auto" ;;
                    2) set_val invisible-elements-color "white" ;;
                    3) set_val invisible-elements-color "black" ;;
                esac
                ;;
            3)
                [ "$(get_val hide-top-bar)" = "true" ] && set_val hide-top-bar false || set_val hide-top-bar true
                ;;
            4)
                [ "$(get_val keep-activities-button)" = "true" ] && set_val keep-activities-button false || set_val keep-activities-button true
                ;;
            0) break ;;
        esac
    done
}

menu_dock() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       3. Dock Arrera                                            ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " 1) position               : [$(get_val position)] (bottom, left, right)"
        echo -e " 2) autohide               : [$(get_val autohide)] (masquage automatique intelligent)"
        echo -e " 3) extend-on-maximize     : [$(get_val extend-on-maximize)] (s'étend en barre complète si maximisé)"
        echo -e " 4) always-bar-mode        : [$(get_val always-bar-mode)] (barre permanente de bord à bord)"
        echo -e " 5) bar-icons-alignment    : [$(get_val bar-icons-alignment)] (center, left)"
        echo -e " 6) icon-size              : [$(get_val icon-size)] (small, medium, large)"
        echo -e " 7) island-mode            : [$(get_val island-mode)] (fond transparent ancré au bureau en tuiles GNOME)"
        echo -e " 8) vertical-alignment     : [$(get_val vertical-alignment)] (top, center, bottom)"
        echo -e " 9) show-activities-button : [$(get_val show-activities-button)] (intégrer le bouton Arrera au dock)"
        echo -e "10) show-date-menu         : [$(get_val show-date-menu)] (intégrer date et horloge au dock)"
        echo -e "11) show-quick-settings    : [$(get_val show-quick-settings)] (intégrer Wi-Fi/volume/tiroir au dock)"
        echo -e "12) clock-position         : [$(get_val clock-position)] (top, between-logo-and-apps, bottom)"
        echo -e "13) date-format            : [$(get_val date-format)] (default, uppercase-date, uppercase-datetime)"
        echo -e "14) disable-overview-at-startup : [$(get_val disable-overview-at-startup)] (pas d'overview au login)"
        echo ""
        echo -e " 0) Retour au menu principal"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1)
                echo -e "Choix : 1=bottom, 2=left, 3=right"
                read -rp "Position : " v
                case "$v" in
                    1) set_val position "bottom" ;;
                    2) set_val position "left" ;;
                    3) set_val position "right" ;;
                esac
                ;;
            2) [ "$(get_val autohide)" = "true" ] && set_val autohide false || set_val autohide true ;;
            3) [ "$(get_val extend-on-maximize)" = "true" ] && set_val extend-on-maximize false || set_val extend-on-maximize true ;;
            4) [ "$(get_val always-bar-mode)" = "true" ] && set_val always-bar-mode false || set_val always-bar-mode true ;;
            5) [ "$(get_val bar-icons-alignment)" = "center" ] && set_val bar-icons-alignment "left" || set_val bar-icons-alignment "center" ;;
            6)
                echo -e "Choix : 1=small, 2=medium, 3=large"
                read -rp "Taille : " v
                case "$v" in
                    1) set_val icon-size "small" ;;
                    2) set_val icon-size "medium" ;;
                    3) set_val icon-size "large" ;;
                esac
                ;;
            7) [ "$(get_val island-mode)" = "true" ] && set_val island-mode false || set_val island-mode true ;;
            8)
                echo -e "Choix : 1=top, 2=center, 3=bottom"
                read -rp "Alignement : " v
                case "$v" in
                    1) set_val vertical-alignment "top" ;;
                    2) set_val vertical-alignment "center" ;;
                    3) set_val vertical-alignment "bottom" ;;
                esac
                ;;
            9) [ "$(get_val show-activities-button)" = "true" ] && set_val show-activities-button false || set_val show-activities-button true ;;
            10) [ "$(get_val show-date-menu)" = "true" ] && set_val show-date-menu false || set_val show-date-menu true ;;
            11) [ "$(get_val show-quick-settings)" = "true" ] && set_val show-quick-settings false || set_val show-quick-settings true ;;
            12)
                echo -e "Choix : 1=top, 2=between-logo-and-apps, 3=bottom"
                read -rp "Position horloge : " v
                case "$v" in
                    1) set_val clock-position "top" ;;
                    2) set_val clock-position "between-logo-and-apps" ;;
                    3) set_val clock-position "bottom" ;;
                esac
                ;;
            13)
                echo -e "Choix : 1=default, 2=uppercase-date, 3=uppercase-date-year, 4=uppercase-datetime"
                read -rp "Format : " v
                case "$v" in
                    1) set_val date-format "default" ;;
                    2) set_val date-format "uppercase-date" ;;
                    3) set_val date-format "uppercase-date-year" ;;
                    4) set_val date-format "uppercase-datetime" ;;
                esac
                ;;
            14) [ "$(get_val disable-overview-at-startup)" = "true" ] && set_val disable-overview-at-startup false || set_val disable-overview-at-startup true ;;
            0) break ;;
        esac
    done
}

menu_applauncher() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       4. Lanceur d'Applications (App Menu)                      ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        local rep="$(get_val replace-gnome-app-menu)"
        local status_desc="Arrera App Menu actif"
        [ "$rep" = "false" ] && status_desc="Menu d'applications GNOME par défaut actif"

        echo -e " 1) replace-gnome-app-menu   : [${rep}] (${GREEN}${status_desc}${RESET})"
        echo -e "    ${YELLOW}Basculer entre le menu d'applications Arrera et le menu GNOME par défaut${NC}"
        echo -e " 2) super-key-opens-launcher : [$(get_val super-key-opens-launcher)]"
        echo -e "    ${YELLOW}Ouvrir le menu d'apps avec la touche Super (au lieu de l'Overview)${NC}"
        echo -e " 3) compact-mode             : [$(get_val compact-mode)]"
        echo -e "    ${YELLOW}Mode popover compact au-dessus du dock ou au centre${NC}"
        echo -e " 4) menu-position            : [$(get_val menu-position)]"
        echo -e "    ${YELLOW}Position du menu (center, bottom-left, top-left, top-right)${NC}"
        echo ""
        echo -e " 5) 🔄 Rétablir le menu d'applications GNOME par défaut"
        echo -e " 6) 🚀 Activer le menu d'applications Arrera"
        echo ""
        echo -e " 0) Retour au menu principal"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1) [ "$(get_val replace-gnome-app-menu)" = "true" ] && set_val replace-gnome-app-menu false || set_val replace-gnome-app-menu true ;;
            2) [ "$(get_val super-key-opens-launcher)" = "true" ] && set_val super-key-opens-launcher false || set_val super-key-opens-launcher true ;;
            3) [ "$(get_val compact-mode)" = "true" ] && set_val compact-mode false || set_val compact-mode true ;;
            4)
                echo -e "Choix : 1=center, 2=bottom-left, 3=top-left, 4=top-right"
                read -rp "Position : " v
                case "$v" in
                    1) set_val menu-position "center" ;;
                    2) set_val menu-position "bottom-left" ;;
                    3) set_val menu-position "top-left" ;;
                    4) set_val menu-position "top-right" ;;
                esac
                ;;
            5)
                set_val replace-gnome-app-menu false
                set_val super-key-opens-launcher false
                echo -e "${GREEN}✅ Menu d'applications GNOME par défaut rétabli !${NC}"
                read -rp "Appuyez sur Entrée pour continuer..."
                ;;
            6)
                set_val replace-gnome-app-menu true
                set_val super-key-opens-launcher true
                echo -e "${GREEN}✅ Menu d'applications Arrera activé !${NC}"
                read -rp "Appuyez sur Entrée pour continuer..."
                ;;
            0) break ;;
        esac
    done
}

menu_spotlight() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       5. Arrera Spot (Barre Spotlight Super+Espace)              ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " 1) enable-arrera-spot : [$(get_val enable-arrera-spot)]"
        echo -e "    ${YELLOW}Activer la barre de recherche rapide Spotlight${NC}"
        echo -e " 2) spotlight-shortcut : [$(get_val spotlight-shortcut)]"
        echo -e "    ${YELLOW}Raccourci clavier (par défaut ['<Super>space'])${NC}"
        echo ""
        echo -e " 0) Retour au menu principal"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1) [ "$(get_val enable-arrera-spot)" = "true" ] && set_val enable-arrera-spot false || set_val enable-arrera-spot true ;;
            2)
                read -rp "Nouveau raccourci (ex: ['<Super>space'] ou ['<Alt>space']) : " v
                [ -n "$v" ] && $GSETTINGS_CMD set "$SCHEMA" spotlight-shortcut "$v"
                ;;
            0) break ;;
        esac
    done
}

menu_saveurs() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}       6. Gestion des Saveurs & Presets (.txt)                   ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo -e " 1) ${CYAN}Appliquer Design 1 : Bureau Moderne${NC} (Top Bar + Dock bas flottant)"
        echo -e " 2) ${CYAN}Appliquer Design 2 : Barre Unique${NC} (Dock bord à bord, Top Bar cachée)"
        echo -e " 3) ${CYAN}Appliquer Design 3 : Island Mode${NC} (Dock transparent latéral droit)"
        echo ""
        echo -e " 4) ${GREEN}Exporter la configuration actuelle dans un fichier .txt${NC}"
        echo -e " 5) ${MAGENTA}Importer et appliquer une saveur depuis un fichier .txt${NC}"
        echo ""
        echo -e " 0) Retour au menu principal"
        echo ""
        read -rp "Votre choix : " c
        case "$c" in
            1) apply_preset_1; read -rp "Appuyez sur Entrée pour continuer..." ;;
            2) apply_preset_2; read -rp "Appuyez sur Entrée pour continuer..." ;;
            3) apply_preset_3; read -rp "Appuyez sur Entrée pour continuer..." ;;
            4)
                read -rp "Nom du fichier d'export (défaut: saveur_export.txt) : " f
                [ -z "$f" ] && f="saveur_export.txt"
                export_to_file "$f"
                read -rp "Appuyez sur Entrée pour continuer..."
                ;;
            5)
                read -rp "Chemin du fichier .txt à importer : " f
                import_from_file "$f"
                read -rp "Appuyez sur Entrée pour continuer..."
                ;;
            0) break ;;
        esac
    done
}

main_menu() {
    while true; do
        clear
        echo -e "${BLUE}==================================================================${NC}"
        echo -e "${BOLD}      Arrera Desktop - Centre de Configuration & Saveurs         ${NC}"
        echo -e "${BLUE}==================================================================${NC}"
        echo ""
        echo -e " 1) 🎨 Thème & Style Général"
        echo -e " 2) 🔘 Action du bouton Arrera : [${GREEN}$(get_button_action_label)${RESET}]"
        echo -e " 3) 🖥️  Barre Supérieure (Top Bar)"
        echo -e " 4) 🚀 Dock Arrera"
        echo -e " 5) 📱 Lanceur d'Applications (App Menu)"
        echo -e " 6) 🔍 Arrera Spot (Barre Spotlight)"
        echo -e " 7) 🌟 Saveurs & Fichiers de Presets (.txt)"
        echo -e " 8) 📋 Afficher la liste complète des réglages"
        echo -e " 9) 🔄 Réinitialiser aux valeurs par défaut"
        echo ""
        echo -e " 0) Quitter"
        echo ""
        read -rp "Votre choix : " choice
        case "$choice" in
            1) menu_general ;;
            2) menu_button_action ;;
            3) menu_topbar ;;
            4) menu_dock ;;
            5) menu_applauncher ;;
            6) menu_spotlight ;;
            7) menu_saveurs ;;
            8) list_all_settings; read -rp "Appuyez sur Entrée pour revenir au menu..." ;;
            9) reset_defaults; read -rp "Appuyez sur Entrée pour continuer..." ;;
            0) exit 0 ;;
        esac
    done
}

# ------------------------------------------------------------------------------
# ROUTEUR LIGNE DE COMMANDE
# ------------------------------------------------------------------------------

case "$1" in
    list)
        list_all_settings
        ;;
    get)
        if [ -z "$2" ]; then
            echo -e "${RED}Usage: $0 get <clé>${NC}"
            exit 1
        fi
        get_val "$2"
        ;;
    set)
        if [ -z "$2" ] || [ -z "$3" ]; then
            echo -e "${RED}Usage: $0 set <clé> <valeur>${NC}"
            exit 1
        fi
        set_val "$2" "$3"
        echo -e "${GREEN}✅ $2 fixé à $3${NC}"
        ;;
    action)
        if [ -z "$2" ]; then
            echo -e "Action actuelle du bouton Arrera : ${BOLD}$(get_button_action_label)${RESET}"
        elif [ "$2" = "list" ]; then
            echo -e "${BOLD}Applications installées :${RESET}"
            get_installed_apps_list | while IFS=$'\t' read -r name id; do
                printf "  %-28s (%s)\n" "$name" "$id"
            done
        else
            set_button_action "$2"
        fi
        ;;
    appmenu)
        if [ "$2" = "gnome" ] || [ "$2" = "default" ]; then
            set_val replace-gnome-app-menu false
            set_val super-key-opens-launcher false
            echo -e "${GREEN}✅ Menu d'applications GNOME par défaut rétabli !${NC}"
        elif [ "$2" = "arrera" ]; then
            set_val replace-gnome-app-menu true
            set_val super-key-opens-launcher true
            echo -e "${GREEN}✅ Menu d'applications Arrera activé !${NC}"
        else
            echo -e "${RED}Usage: $0 appmenu [gnome|arrera]${NC}"
        fi
        ;;
    preset)
        case "$2" in
            1) apply_preset_1 ;;
            2) apply_preset_2 ;;
            3) apply_preset_3 ;;
            *) echo -e "${RED}Preset invalide. Choix : 1, 2 ou 3.${NC}"; exit 1 ;;
        esac
        ;;
    export)
        export_to_file "$2"
        ;;
    import)
        import_from_file "$2"
        ;;
    reset)
        reset_defaults
        ;;
    help|--help|-h)
        echo "Usage:"
        echo "  $0                  -> Menu interactif"
        echo "  $0 list             -> Lister les clés et valeurs"
        echo "  $0 get <clé>        -> Obtenir la valeur d'une clé"
        echo "  $0 set <clé> <val>  -> Modifier une valeur"
        echo "  $0 action [id|list] -> Consulter ou définir l'action du bouton Arrera"
        echo "  $0 preset <1|2|3>   -> Appliquer un preset officiel"
        echo "  $0 export <fichier> -> Exporter la configuration vers un fichier .txt"
        echo "  $0 import <fichier> -> Importer une saveur depuis un fichier .txt"
        echo "  $0 reset            -> Réinitialiser aux valeurs d'origine"
        ;;
    *)
        main_menu
        ;;
esac