#!/bin/bash
# Génère stylesheet.css depuis styles/stylesheet.scss
#   ./build_css.sh          -> régénère stylesheet.css
#   ./build_css.sh --check  -> échoue si stylesheet.css n'est pas à jour (utilisé par la CI)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

if ! command -v sassc >/dev/null 2>&1; then
    echo "❌ 'sassc' est introuvable. Sur Fedora : sudo dnf install sassc" >&2
    exit 1
fi

TMP_CSS="$(mktemp)"
trap 'rm -f "${TMP_CSS}"' EXIT
# La ligne @charset ajoutée par sassc est inutile : GNOME Shell lit toujours de l'UTF-8
sassc --style expanded styles/stylesheet.scss | sed -e '1{/^@charset/d}' -e '$a\' > "${TMP_CSS}"

if [ "${1:-}" = "--check" ]; then
    if ! diff -q "${TMP_CSS}" stylesheet.css >/dev/null; then
        echo "❌ stylesheet.css n'est pas à jour : lancez ./build_css.sh" >&2
        exit 1
    fi
    echo "✅ stylesheet.css est à jour"
else
    cat "${TMP_CSS}" > stylesheet.css
    echo "✅ stylesheet.css généré"
fi
