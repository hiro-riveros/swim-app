# Imagen de Swim-App: un binario Go estático, con la web dentro, en una imagen mínima.

FROM node:24.24.0-slim AS web
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npm run build

FROM golang:1.27.5 AS server
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend ./
COPY --from=web /src/out ./internal/web/dist
RUN CGO_ENABLED=0 go build -tags web -trimpath -ldflags="-s -w" -o /swim ./cmd/swim

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /swim /swim
EXPOSE 8090
ENTRYPOINT ["/swim"]
