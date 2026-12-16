# Imagen de Swim-App: un binario Go estático en una imagen mínima.

FROM golang:1.27.5 AS server
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY embed.go web_embed.go web_none.go ./
COPY migrations ./migrations
COPY cmd ./cmd
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /swim ./cmd/swim

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /swim /swim
EXPOSE 8090
ENTRYPOINT ["/swim"]
