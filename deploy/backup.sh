#!/bin/sh
# Sao lưu 4 database và kho tệp vào deploy/backup/<thời điểm>, giữ 7 bản gần nhất
set -eu
cd "$(dirname "$0")"
umask 077
out="backup/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$out"
for name in identity event file notification; do
  docker compose exec -T db pg_dump -U evora -Fc "evora-$name" > "$out/$name.dump"
done
docker compose exec -T file tar -C /data -cf - . > "$out/files.tar"
ls -1dt backup/*/ | tail -n +8 | xargs -r rm -r
echo "Đã sao lưu vào $out"
