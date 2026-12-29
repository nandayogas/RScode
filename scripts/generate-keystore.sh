#!/usr/bin/env bash
# Generate a NEW Android release keystore on the owner's machine.
# The generated file and its passwords are secrets: never commit or share them.
set -euo pipefail

KEYSTORE_PATH="${KEYSTORE_PATH:-$HOME/rscode-release.jks}"
KEY_ALIAS="${KEY_ALIAS:-rscode}"
VALIDITY_DAYS="${VALIDITY_DAYS:-10000}"

if ! command -v keytool >/dev/null 2>&1; then
  echo "keytool tidak ditemukan. Install JDK 17+ dulu." >&2
  exit 1
fi

if [[ -e "$KEYSTORE_PATH" ]]; then
  echo "Menolak menimpa keystore yang sudah ada: $KEYSTORE_PATH" >&2
  echo "Backup file itu. Kehilangan release keystore bisa membuat update aplikasi tidak bisa ditandatangani dengan identitas yang sama." >&2
  exit 1
fi

mkdir -p "$(dirname "$KEYSTORE_PATH")"

# Passwords are prompted by keytool (or supplied by the owner through the
# environment for automation). They are never written by this script.
keytool -genkeypair \
  -v \
  -keystore "$KEYSTORE_PATH" \
  -alias "$KEY_ALIAS" \
  -keyalg RSA \
  -keysize 4096 \
  -validity "$VALIDITY_DAYS"

chmod 600 "$KEYSTORE_PATH" 2>/dev/null || true
echo "Keystore dibuat di: $KEYSTORE_PATH"
echo "Simpan backup terenkripsi di tempat aman. Jangan commit, jangan kirim ke siapa pun."
