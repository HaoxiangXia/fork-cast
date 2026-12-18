package main

import (
	"context"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/HaoxiangXia/fork-cast/server/internal/app"
	"github.com/HaoxiangXia/fork-cast/server/internal/config"
	"github.com/HaoxiangXia/fork-cast/server/internal/engine"
	"github.com/HaoxiangXia/fork-cast/server/internal/store"
	webassets "github.com/HaoxiangXia/fork-cast/server/web"
)

func main() {
	cfg := config.Load()

	st, err := store.Open(cfg.DBPath, config.StatsRetentionDays)
	if err != nil {
		log.Fatalf("open sqlite store failed: %v", err)
	}
	defer func() { _ = st.Close() }()

	webFS, err := webassets.DistFS()
	if err != nil {
		log.Printf("warning: embedded web dist unavailable: %v", err)
	}

	eng := engine.New(cfg, nil)
	srv := app.New(cfg, st, eng, webFS)

	publicAddr := net.JoinHostPort(cfg.Host, cfg.Port)
	publicServer := &http.Server{
		Addr:              publicAddr,
		Handler:           srv.PublicHandler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	var adminServer *http.Server
	if cfg.AdminAddr != "" {
		adminServer = &http.Server{
			Addr:              cfg.AdminAddr,
			Handler:           srv.AdminHandler(),
			ReadHeaderTimeout: 5 * time.Second,
			ReadTimeout:       10 * time.Second,
			WriteTimeout:      15 * time.Second,
			IdleTimeout:       30 * time.Second,
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("fork-cast v%s public server listening on http://%s (mock=%v, db=%s)", config.Version, publicAddr, cfg.MockMode, cfg.DBPath)
		if err := publicServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("public server error: %v", err)
		}
	}()

	if adminServer != nil {
		go func() {
			log.Printf("fork-cast v%s admin stats server listening on http://%s (token_auth=%v)", config.Version, cfg.AdminAddr, cfg.StatsToken != "")
			if err := adminServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
				log.Fatalf("admin server error: %v", err)
			}
		}()
	}

	<-ctx.Done()
	log.Println("shutting down fork-cast...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = publicServer.Shutdown(shutdownCtx)
	if adminServer != nil {
		_ = adminServer.Shutdown(shutdownCtx)
	}
}
