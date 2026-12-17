#!/bin/sh
# Tạo deploy/.env với khóa ngẫu nhiên. Đã có .env thì dừng, không ghi đè
set -eu
cd "$(dirname "$0")"
[ -e .env ] && { echo "Đã có .env, giữ nguyên."; exit 0; }
umask 077
key() { openssl rand -hex 32; }
sed -e "s/^DB_PASSWORD=.*/DB_PASSWORD=$(key)/" -e "s/^ACCESS_TOKEN_SECRET=.*/ACCESS_TOKEN_SECRET=$(key)/" \
    -e "s/^INTERNAL_SERVICE_KEY=.*/INTERNAL_SERVICE_KEY=$(key)/" -e "s/^FILE_URL_SECRET=.*/FILE_URL_SECRET=$(key)/" .env.example > .env
echo "Đã tạo .env. Mở bằng: nano .env rồi điền ADMIN_EMAIL, SMTP_USERNAME, SMTP_PASSWORD."
