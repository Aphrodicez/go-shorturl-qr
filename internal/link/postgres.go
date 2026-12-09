package link

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const pgUniqueViolation = "23505"

const linkColumns = "id, url, short_code, access_count, created_at, updated_at"

type PostgresStore struct {
	pool *pgxpool.Pool
}

func NewPostgresStore(pool *pgxpool.Pool) *PostgresStore {
	return &PostgresStore{pool: pool}
}

var _ Store = (*PostgresStore)(nil)

func (s *PostgresStore) Create(ctx context.Context, url, code string) (Link, error) {
	row := s.pool.QueryRow(ctx,
		`INSERT INTO urls (url, short_code) VALUES ($1, $2) RETURNING `+linkColumns,
		url, code)
	l, err := scanLink(row)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == pgUniqueViolation {
			return Link{}, ErrCodeTaken
		}
		return Link{}, fmt.Errorf("create link: %w", err)
	}
	return l, nil
}

// The increment happens inside one UPDATE, so concurrent requests never lose a count.
func (s *PostgresStore) GetAndCount(ctx context.Context, code string) (Link, error) {
	row := s.pool.QueryRow(ctx,
		`UPDATE urls SET access_count = access_count + 1 WHERE short_code = $1 RETURNING `+linkColumns,
		code)
	return wrapNotFound(scanLink(row))
}

func (s *PostgresStore) Update(ctx context.Context, code, url string) (Link, error) {
	row := s.pool.QueryRow(ctx,
		`UPDATE urls SET url = $2, updated_at = now() WHERE short_code = $1 RETURNING `+linkColumns,
		code, url)
	return wrapNotFound(scanLink(row))
}

func (s *PostgresStore) Delete(ctx context.Context, code string) error {
	tag, err := s.pool.Exec(ctx, `DELETE FROM urls WHERE short_code = $1`, code)
	if err != nil {
		return fmt.Errorf("delete link: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PostgresStore) Stats(ctx context.Context, code string) (Link, error) {
	row := s.pool.QueryRow(ctx, `SELECT `+linkColumns+` FROM urls WHERE short_code = $1`, code)
	return wrapNotFound(scanLink(row))
}

func scanLink(row pgx.Row) (Link, error) {
	var l Link
	err := row.Scan(&l.ID, &l.URL, &l.ShortCode, &l.AccessCount, &l.CreatedAt, &l.UpdatedAt)
	return l, err
}

func wrapNotFound(l Link, err error) (Link, error) {
	if errors.Is(err, pgx.ErrNoRows) {
		return Link{}, ErrNotFound
	}
	if err != nil {
		return Link{}, fmt.Errorf("query link: %w", err)
	}
	return l, nil
}
