#!/bin/bash
# ==============================================================================
# install_dev_dependencies.sh - Installation des prérequis pour Arrera Desktop
# Permet de préparer l'environnement pour lancer launch_dev.sh et build.sh
# ==============================================================================

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
NC='\033[0m'

echo -e "${BLUE}==================================================================${NC}"
echo -e "${BLUE}  Arrera Desktop - Installation des dépendances de développement  ${NC}"
echo -e "${BLUE}==================================================================${NC}"
echo ""

# Vérifier si sudo est disponible
if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
else
    SUDO=""
fi

# Détection de la distribution
if [ -f /etc/os-release ]; then
    . /etc/os-release
    DISTRO_ID=$ID
    DISTRO_NAME=$PRETTY_NAME
else
    DISTRO_ID="unknown"
    DISTRO_NAME="Linux Inconnu"
fi

echo -e "Système détecté : ${YELLOW}${DISTRO_NAME}${NC}"
echo ""

install_fedora() {
    echo -e "==> Installation des paquets via ${GREEN}dnf${NC}..."
    echo -e "Paquets requis : dbus-daemon (pour dbus-run-session), mutter-devkit (fenêtre de test), glib2-devel, gettext, sassc, gnome-shell, gjs, gpaste, gnome-shell-extension-gpaste, rpm-build, rpmdevtools, rsync"
    echo ""
    $SUDO dnf install -y \
        dbus-daemon \
        mutter-devkit \
        glib2-devel \
        gettext \
        sassc \
        gnome-shell \
        gjs \
        gpaste \
        gnome-shell-extension-gpaste \
        rpm-build \
        rpmdevtools \
        rsync
}

install_debian_ubuntu() {
    echo -e "==> Installation des paquets via ${GREEN}apt${NC}..."
    $SUDO apt-get update
    $SUDO apt-get install -y \
        dbus-x11 \
        libglib2.0-bin \
        gettext \
        sassc \
        gnome-shell \
        gjs \
        rpm \
        rsync
}

install_arch() {
    echo -e "==> Installation des paquets via ${GREEN}pacman${NC}..."
    $SUDO pacman -Sy --noconfirm --needed \
        dbus \
        glib2 \
        gettext \
        sassc \
        gnome-shell \
        gjs \
        rpm-tools \
        rsync
}

install_opensuse() {
    echo -e "==> Installation des paquets via ${GREEN}zypper${NC}..."
    $SUDO zypper install -y \
        dbus-1 \
        glib2-devel \
        gettext-tools \
        sassc \
        gnome-shell \
        gjs \
        rpm-build \
        rsync
}

case "$DISTRO_ID" in
    fedora|rhel|centos|rocky|almalinux)
        install_fedora
        ;;
    ubuntu|debian|linuxmint|pop)
        install_debian_ubuntu
        ;;
    arch|manjaro|endeavouros)
        install_arch
        ;;
    opensuse*|suse)
        install_opensuse
        ;;
    *)
        if command -v dnf >/dev/null 2>&1; then
            install_fedora
        elif command -v apt-get >/dev/null 2>&1; then
            install_debian_ubuntu
        elif command -v pacman >/dev/null 2>&1; then
            install_arch
        else
            echo -e "${RED}Gestionnaire de paquets non reconnu automatiquement.${NC}"
            echo -e "Veuillez installer manuellement : dbus-run-session (paquet dbus-daemon ou dbus-x11), mutter-devkit, glib-compile-schemas, gnome-shell, gjs, rpmbuild."
            exit 1
        fi
        ;;
esac

echo ""
echo -e "${BLUE}==================================================================${NC}"
echo -e "${BLUE}             Vérification des outils requis                       ${NC}"
echo -e "${BLUE}==================================================================${NC}"

check_cmd() {
    local cmd=$1
    local purpose=$2
    if command -v "$cmd" >/dev/null 2>&1 || [ -f "/usr/libexec/$cmd" ]; then
        echo -e " [${GREEN}OK${NC}] $cmd ($purpose)"
    else
        echo -e " [${RED}MANQUANT${NC}] $cmd : non trouvé ($purpose)"
    fi
}

check_cmd "dbus-run-session" "Isolation D-Bus pour session de test imbriquée"
check_cmd "mutter-devkit" "Afficheur de fenêtre de test Mutter (GNOME 49/50)"
check_cmd "glib-compile-schemas" "Compilation des schémas GSettings"
check_cmd "msgfmt" "Compilation des traductions"
check_cmd "sassc" "Génération de stylesheet.css"
check_cmd "gnome-shell" "Compositor et environnement GNOME Shell"
check_cmd "gjs" "Moteur JavaScript GNOME"
check_cmd "gsettings" "Configuration des paramètres GNOME"
check_cmd "gpaste-client" "Démon et client GPaste (presse-papiers)"
check_cmd "rpmbuild" "Construction des paquets RPM (optionnel pour build.sh)"
check_cmd "rpmspec" "Lecture des specs RPM (optionnel pour build.sh)"

echo ""
echo -e "${GREEN}✅ Tout est prêt ! Vous pouvez maintenant exécuter :${NC}"
echo -e "   ${YELLOW}./launch_dev.sh${NC}"
echo ""
