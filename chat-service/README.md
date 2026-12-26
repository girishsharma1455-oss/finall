# Finall / NEXUS COLLAB — Chat Microservice (Go)

Standalone Golang microservice for real-time team chat implementing the core architecture from **NEXUS COLLAB**:

- **Zero external dependencies** in the starter runtime (Go 1.22 standard library only).
- **Workspace / tenant isolation** across every endpoint.
- **3 conversation types:** **Channels** (`public`, `private`, `project_linked`), **Chats** (`dm`), and **Groups** (`group`).
- **Saved contacts by email ID** with one-click DM creation.
- **Monotonic per-channel `sequence_number`** ordering & missed-event recovery (`?after_sequence=N`).
- **Idempotent message writes** (`Idempotency-Key` / `client_message_id` / `clientNonce`).
- **Transactional Outbox** (`GET /v1/outbox`) ready for Kafka publishers.
- **Real-time event fanout & presence** (`GET /v1/events` SSE stream, `GET /v1/presence`).
- **Production PostgreSQL schema** in `migrations/001_init.sql` + `Dockerfile` + `docker-compose.yml` (Postgres + Redis).

## Structure

```text
chat-service/
├── cmd/chat-service/main.go   # Entry point, HTTP server, graceful shutdown
├── internal/
│   ├── api/router.go          # REST /v1/* and /api/chat/* compatibility routes + SSE
│   ├── auth/jwt.go            # HS256 JWT verifier (+ optional dev headers)
│   ├── config/config.go       # Env configuration
│   ├── model/types.go         # Domain models & event envelopes
│   ├── realtime/hub.go        # Non-blocking workspace pub/sub hub & presence
│   └── store/
│       ├── store.go           # Durable JSON-backed store (seq, idempotency, outbox, contacts)
│       └── store_test.go      # Unit tests
├── migrations/001_init.sql    # PostgreSQL schema + indexes + outbox table
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

## Run Locally

### Option 1: Native Go
```powershell
winget install GoLang.Go   # if Go is not yet installed
cd D:\giri\finall\chat-service
go test ./...
go run ./cmd/chat-service
```

### Option 2: Docker Compose (Go + PostgreSQL + Redis)
```powershell
cd D:\giri\finall\chat-service
docker compose up --build
```

Service starts on **`http://localhost:4100`** (`/health`, `/ready`).

## Quick API Test (Dev Headers)
```powershell
Invoke-RestMethod -Uri 'http://localhost:4100/v1/channels' -Headers @{ 'X-User-Id'='u1'; 'X-Workspace-Id'='ws1'; 'X-User-Name'='Girish' }
```
