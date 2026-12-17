# Dùng chung cho 4 service Rust: ngữ cảnh build là thư mục của từng service, BIN là tên chương trình trong Cargo.toml
FROM rust:1.97-slim-bookworm AS build
WORKDIR /src
COPY . .
ARG BIN
RUN cargo build --release --locked && cp "target/release/$BIN" /service

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 evora && mkdir -p /data && chown evora /data
COPY --from=build /service /usr/local/bin/service
USER evora
WORKDIR /data
CMD ["service"]
