FROM golang:1.22-alpine AS builder
WORKDIR /app
COPY go.mod ./
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /chat-service ./cmd/chat-service

FROM alpine:3.20
WORKDIR /app
RUN apk add --no-cache ca-certificates
COPY --from=builder /chat-service /app/chat-service
RUN mkdir -p /app/data
ENV PORT=4100
ENV DATA_FILE=/app/data/chat-store.json
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:4100/health || exit 1
CMD ["/app/chat-service"]
