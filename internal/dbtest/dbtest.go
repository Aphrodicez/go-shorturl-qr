package dbtest

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"
)

func Start(ctx context.Context) (pool *pgxpool.Pool, cleanup func(), err error) {
	ctr, err := postgres.Run(ctx, "postgres:16",
		postgres.WithDatabase("shorturl"),
		postgres.WithUsername("shorturl"),
		postgres.WithPassword("shorturl"),
		testcontainers.WithWaitStrategy(
			wait.ForLog("database system is ready to accept connections").
				WithOccurrence(2).WithStartupTimeout(60*time.Second)),
	)
	if err != nil {
		return nil, nil, err
	}
	dsn, err := ctr.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		_ = ctr.Terminate(ctx)
		return nil, nil, err
	}
	pool, err = pgxpool.New(ctx, dsn)
	if err != nil {
		_ = ctr.Terminate(ctx)
		return nil, nil, err
	}
	return pool, func() { pool.Close(); _ = ctr.Terminate(ctx) }, nil
}
