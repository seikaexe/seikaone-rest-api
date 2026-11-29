#!/usr/bin/env bash
# Membuat tunnel lokal + rute DNS untuk https://seikaone.my.id (satu-satunya domain).
# Prasyarat: cloudflared terpasang, domain seikaone.my.id sudah aktif di akun Cloudflare Anda.
set -euo pipefail

TUNNEL_NAME="${TUNNEL_NAME:-sakurasoft}"

cloudflared tunnel login
cloudflared tunnel create "$TUNNEL_NAME"
cloudflared tunnel route dns "$TUNNEL_NAME" seikaone.my.id
echo
echo "Selesai. Salin ~/.cloudflared/<TUNNEL_ID>.json ke deploy/cloudflare/cloudflared/ (JANGAN commit),"
echo "salin config.example.yml menjadi config.yml, isi <TUNNEL_ID>, lalu jalankan:"
echo "  docker compose -f docker-compose.prod.yml up -d --build"
