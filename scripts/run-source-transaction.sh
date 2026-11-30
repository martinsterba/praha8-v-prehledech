#!/usr/bin/env bash
# Každý zdroj se aktualizuje samostatně. Při chybě vrátíme data přesně
# do stavu před tímto zdrojem, nikoliv před celým denním během.
set -euo pipefail
backup="$(mktemp -d)"
trap 'rm -rf -- "$backup"' EXIT
cp -a data "$backup/"
if "$@"; then
  exit 0
else
  rc=$?
  echo "::warning::Zdroj selhal (exit $rc); vracím poslední platné datové soubory."
  rm -rf -- data
  mv -- "$backup/data" data
  exit "$rc"
fi
