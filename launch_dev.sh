#!/bin/bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${ROOT_DIR}"

RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${BLUE}==================================================================${NC}"
echo -e "${BLUE}        Arrera Desktop - Lancement Session de Test Dev            ${NC}"
echo -e "${BLUE}==================================================================${NC}"

# 1. Vérification de la dépendance essentielle : dbus-run-session
if ! command -v dbus-run-session >/dev/null 2>&1; then
    echo -e "${RED}❌ L'outil 'dbus-run-session' est introuvable sur votre système !${NC}"
    echo -e "👉 Exécutez : ${GREEN}sudo dnf install -y dbus-daemon${NC}"
    exit 1
fi

# 2. Détection de la version de GNOME Shell
GNOME_VER=$(gnome-shell --version 2>/dev/null | awk '{print int($3)}')
if [ -n "$GNOME_VER" ] && [ "$GNOME_VER" -ge 49 ]; then
    NESTED_FLAGS="--devkit --wayland"
    # Sur Fedora / GNOME 50, mutter-devkit est le viewer qui ouvre la fenêtre graphique
    if [ ! -f /usr/libexec/mutter-devkit ] && ! command -v mutter-devkit >/dev/null 2>&1; then
        echo -e "${RED}❌ Le paquet 'mutter-devkit' est manquant !${NC}"
        echo -e "${YELLOW}Sur Fedora / GNOME 50, Mutter nécessite le paquet 'mutter-devkit' pour ouvrir la fenêtre graphique de test.${NC}"
        echo -e "Sans ce paquet, GNOME Shell démarre en tâche de fond mais aucune fenêtre ne s'affiche à l'écran."
        echo ""
        echo -e "👉 Pour l'installer, lancez : ${GREEN}sudo dnf install -y mutter-devkit${NC}"
        echo ""
        exit 1
    fi
else
    NESTED_FLAGS="--nested --wayland"
fi

# 3. Recompiler les schémas GSettings locaux
echo "==> Compilation du schéma GSettings local..."
glib-compile-schemas --strict schemas/
./build_locale.sh

# 4. Enregistrer dans le cache utilisateur glib si accessible
mkdir -p "$HOME/.local/share/glib-2.0/schemas" 2>/dev/null || true
if [ -d "$HOME/.local/share/glib-2.0/schemas" ]; then
    cp schemas/org.gnome.shell.extensions.arrera-desktop.gschema.xml "$HOME/.local/share/glib-2.0/schemas/" 2>/dev/null || true
    glib-compile-schemas "$HOME/.local/share/glib-2.0/schemas" 2>/dev/null || true
fi

# 5. S'assurer que le mode sans échec de GNOME Shell est levé
rm -f "/run/user/$(id -u)/gnome-shell-disable-extensions" 2>/dev/null || true

# La session de test a ses propres réglages (dconf), séparés de ceux de la vraie session :
# la liste des extensions et les raccourcis du développeur ne sont jamais modifiés.
DEV_CONFIG_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/arrera-desktop-dev/config"
mkdir -p "${DEV_CONFIG_DIR}"
echo "==> Réglages de la session de test : ${DEV_CONFIG_DIR}"

# 6. Optimisations de performance pour le lancement :
# - Désactiver AT-SPI bridge
# - Désactiver l'attente du portail GTK
# - Éviter le blocage de 25s de xdg-desktop-portal cherchant org.freedesktop.secrets
export NO_AT_BRIDGE=1
export GTK_USE_PORTAL=0
export G_MESSAGES_DEBUG=""
export MUTTER_DEBUG_DUMMY_MODE_SPECS="1280x720"

DUMMY_DBUS_DIR="$(mktemp -d /tmp/dbus-dummy.XXXXXX 2>/dev/null || true)"
if [ -n "$DUMMY_DBUS_DIR" ] && [ -d "$DUMMY_DBUS_DIR" ]; then
    mkdir -p "${DUMMY_DBUS_DIR}/dbus-1/services"
    cat << 'EOF' > "${DUMMY_DBUS_DIR}/dbus-1/services/org.freedesktop.secrets.service"
[D-BUS Service]
Name=org.freedesktop.secrets
Exec=/usr/bin/false
EOF

    # Charger ce dossier de travail plutôt que la version installée par le RPM :
    # GNOME Shell exige un dossier portant le nom de l'UUID et garde le premier trouvé.
    mkdir -p "${DUMMY_DBUS_DIR}/gnome-shell/extensions"
    ln -s "${ROOT_DIR}" "${DUMMY_DBUS_DIR}/gnome-shell/extensions/arrera-desktop@linux.arrera-software.fr"

    export XDG_DATA_DIRS="${DUMMY_DBUS_DIR}:${XDG_DATA_DIRS:-/usr/local/share/:/usr/share/}"
    trap 'rm -rf "${DUMMY_DBUS_DIR}" 2>/dev/null || true' EXIT
else
    echo -e "${RED}❌ Impossible de créer le dossier temporaire de la session de test${NC}"
    exit 1
fi

echo -e "${GREEN}==> Lancement de la fenêtre de test GNOME Shell ($NESTED_FLAGS)...${NC}"
echo -e "${YELLOW}La fenêtre 'Mutter Development Kit' va s'ouvrir. Fermez-la pour quitter.${NC}"
echo ""

# 7. Lancement de la session imbriquée Wayland
# Pas de 'exec' ici : sinon le nettoyage prévu par 'trap' ne serait jamais exécuté
XDG_CONFIG_HOME="${DEV_CONFIG_DIR}" dbus-run-session -- bash -c '
    gsettings set org.gnome.shell disable-user-extensions false
    gsettings set org.gnome.shell enabled-extensions "['"'arrera-desktop@linux.arrera-software.fr'"']"
    exec gnome-shell "$@"
' gnome-shell ${NESTED_FLAGS}
