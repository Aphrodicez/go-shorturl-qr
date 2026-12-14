package quota

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgxpool"
)

type PostgresCounter struct {
	pool *pgxpool.Pool
}

func NewPostgresCounter(pool *pgxpool.Pool) *PostgresCounter {
	return &PostgresCounter{pool: pool}
}

// Increment adds one to today's (UTC) count in a single statement and returns the new count.
func (c *PostgresCounter) Increment(ctx context.Context) (int64, error) {
	var count int64
	err := c.pool.QueryRow(ctx, `
		INSERT INTO daily_quota (day, count) VALUES ((now() AT TIME ZONE 'UTC')::date, 1)
		ON CONFLICT (day) DO UPDATE SET count = daily_quota.count + 1
		RETURNING count`).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("increment daily quota: %w", err)
	}
	return count, nil
}
