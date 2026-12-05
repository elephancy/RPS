FROM golang:1.27.4-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
COPY vendor/ vendor/
COPY cmd/ cmd/
COPY internal/ internal/
RUN CGO_ENABLED=0 go build -mod=vendor -trimpath -ldflags="-s -w" -o /wa-reactions ./cmd/wa-reactions
RUN mkdir -m 0700 /state

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /wa-reactions /wa-reactions
COPY --from=build --chown=65532:65532 /state /data
ENV DATA_DIR=/data
USER 65532:65532
ENTRYPOINT ["/wa-reactions"]
