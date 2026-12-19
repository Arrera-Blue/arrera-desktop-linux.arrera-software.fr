#!/bin/bash
# Gestion des traductions
#   ./build_locale.sh [dossier]  -> compile po/*.po (par défaut dans ./locale)
#   ./build_locale.sh --update   -> met à jour le modèle et les .po depuis le code
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
DOMAIN="arrera-desktop"

if [ "${1:-}" = "--update" ]; then
    xgettext --from-code=UTF-8 --language=JavaScript --keyword=_ --add-comments=Translators \
        --package-name="${DOMAIN}" --output="po/${DOMAIN}.pot" ./*.js
    for po in po/*.po; do
        msgmerge --quiet --update --backup=none "${po}" "po/${DOMAIN}.pot"
    done
    exit 0
fi

DEST="${1:-locale}"
for po in po/*.po; do
    lang="$(basename "${po}" .po)"
    mkdir -p "${DEST}/${lang}/LC_MESSAGES"
    msgfmt --check -o "${DEST}/${lang}/LC_MESSAGES/${DOMAIN}.mo" "${po}"
done
