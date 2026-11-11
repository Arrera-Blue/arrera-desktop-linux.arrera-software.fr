#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -d "${SCRIPT_DIR}/schemas" ]; then
    SCHEMAS_DIR="${SCRIPT_DIR}/schemas"
elif [ -d "${SCRIPT_DIR}/../schemas" ]; then
    SCHEMAS_DIR="$(cd "${SCRIPT_DIR}/../schemas" && pwd)"
else
    echo "❌ Erreur : Dossier 'schemas/' introuvable"
    exit 1
fi

XML_FILE="${SCHEMAS_DIR}/org.gnome.shell.extensions.arrera-desktop.gschema.xml"
USER_GLIB_DIR="${HOME}/.local/share/glib-2.0/schemas"

echo "==> Compilation des schémas locaux dans ${SCHEMAS_DIR}..."
glib-compile-schemas "${SCHEMAS_DIR}"

if [ -f "${XML_FILE}" ]; then
    mkdir -p "${USER_GLIB_DIR}" 2>/dev/null || true
    if [ -d "${USER_GLIB_DIR}" ]; then
        echo "==> Enregistrement dans ${USER_GLIB_DIR} pour 'gsettings'..."
        cp "${XML_FILE}" "${USER_GLIB_DIR}/" 2>/dev/null || true
        glib-compile-schemas "${USER_GLIB_DIR}" 2>/dev/null || true
    fi
fi

echo "✅ Schémas GSettings compilés avec succès pour Arrera Desktop !"
