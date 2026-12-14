package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Aphrodicez/go-shorturl-qr/internal/db"
	"github.com/Aphrodicez/go-shorturl-qr/internal/httpapi"
	"github.com/Aphrodicez/go-shorturl-qr/internal/link"
	"github.com/Aphrodicez/go-shorturl-qr/internal/quota"
	"github.com/Aphrodicez/go-shorturl-qr/internal/shortcode"
	"github.com/Aphrodicez/go-shorturl-qr/migrations"
)

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("connect to database: %w", err)
	}
	defer pool.Close()

	// 10 s because a sleeping Neon database needs a few seconds to wake up.
	startCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := pool.Ping(startCtx); err != nil {
		return fmt.Errorf("ping database: %w", err)
	}
	if err := db.Migrate(startCtx, pool, migrations.FS); err != nil {
		return err
	}

	svc := link.NewService(link.NewPostgresStore(pool), shortcode.Generate)
	handler := httpapi.WithDailyLimit(httpapi.NewHandler(svc, cfg.PublicBaseURL), quota.NewPostgresCounter(pool), cfg.DailyLimit)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		slog.Info("listening", "addr", srv.Addr, "dailyLimit", cfg.DailyLimit)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}

	slog.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	if err := <-errCh; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	slog.Info("stopped")
	return nil
}
