package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/finall/chat-service/internal/api"
	"github.com/finall/chat-service/internal/auth"
	"github.com/finall/chat-service/internal/config"
	"github.com/finall/chat-service/internal/realtime"
	"github.com/finall/chat-service/internal/store"
)

func main() {
	cfg := config.Load()

	st, err := store.Open(cfg.DataFile)
	if err != nil {
		log.Fatalf("[chat-service] failed to open store: %v", err)
	}

	hub := realtime.NewHub()
	verifier := auth.NewVerifier(cfg.JWTSecret, cfg.AllowDevHeaders)
	serverAPI := api.NewServer(st, hub, verifier, cfg.CORSOrigins)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           serverAPI.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("[chat-service] listening on http://localhost:%s (data=%s)", cfg.Port, cfg.DataFile)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("[chat-service] server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	log.Println("[chat-service] shutting down gracefully...")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	log.Println("[chat-service] stopped")
}
