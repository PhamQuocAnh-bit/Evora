# Giao diện đã build + Caddy (HTTPS, chuyển tiếp /api). Ngữ cảnh build là thư mục gốc dự án
FROM node:22-alpine AS build
WORKDIR /src
COPY Front-end/package.json Front-end/package-lock.json ./
RUN npm ci
COPY Front-end/ ./
# Mã công khai của ứng dụng Google / Facebook, không phải khóa bí mật; trống thì tắt nút đăng nhập đó
ARG GOOGLE_CLIENT_ID=
ARG FACEBOOK_APP_ID=
RUN VITE_DATA_MODE=api VITE_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" VITE_FACEBOOK_APP_ID="$FACEBOOK_APP_ID" npm run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/dist /srv
