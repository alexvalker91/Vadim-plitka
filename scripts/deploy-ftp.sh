#!/usr/bin/env bash
# Выгрузка dist/ на хостинг по FTPS (нужен lftp). Переменные:
#   FTP_HOST, FTP_USER, FTP_PASSWORD — доступ; FTP_DIR — папка сайта (например public_html)
#   FTP_PLAIN=yes — только если хостинг не умеет FTPS (пароль пойдёт без шифрования)
#
# Лишние файлы удаляются ТОЛЬКО в product/ и _astro/ — их целиком создаёт сборка.
# api/config.php, leads.log и всё прочее на хостинге не трогаются.
set -euo pipefail
: "${FTP_HOST:?не задан FTP_HOST}" "${FTP_USER:?не задан FTP_USER}" "${FTP_PASSWORD:?не задан FTP_PASSWORD}" "${FTP_DIR:?не задана FTP_DIR}"
cd "$(dirname "$0")/.."
[ -f dist/index.html ] && [ -d dist/product ] && [ -d dist/_astro ] || { echo "Нет полной сборки в dist/ — сначала npm run build" >&2; exit 1; }
# config.php с токеном из локальной копии выгружать нельзя — он живёт только на хостинге
rm -f dist/api/config.php

ssl=yes
[ "${FTP_PLAIN:-}" = yes ] && ssl=no
dir="${FTP_DIR%/}"
export LFTP_PASSWORD="$FTP_PASSWORD"
lftp <<LFTP
set cmd:fail-exit yes
set net:max-retries 3
set net:timeout 30
set ftp:list-options -a
set ftp:ssl-allow $ssl
set ftp:ssl-force $ssl
set ftp:ssl-protect-data $ssl
open --env-password -u "$FTP_USER" "$FTP_HOST"
mirror -R --parallel=4 dist/ "$dir/"
mirror -R --delete --parallel=4 dist/product/ "$dir/product/"
mirror -R --delete --parallel=4 dist/_astro/ "$dir/_astro/"
LFTP
echo "Выгружено на $FTP_HOST в $dir"
