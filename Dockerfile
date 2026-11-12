FROM node:24-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web ./
RUN npm run build

FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
COPY --from=web /src/web/dist web/dist
RUN CGO_ENABLED=0 go build -trimpath -o /studio .

# Berisi sertifikat CA untuk memanggil OpenRouter dan Fish, tanpa shell.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /studio /studio
ENTRYPOINT ["/studio", "-data", "/data"]
CMD ["-addr", "0.0.0.0:8443", "-tls-cert", "/tls/cert.pem", "-tls-key", "/tls/key.pem"]
