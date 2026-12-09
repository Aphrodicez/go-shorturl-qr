package link

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/require"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"
)

var testPool *pgxpool.Pool

func TestMain(m *testing.M) {
	os.Exit(runTests(m))
}

func runTests(m *testing.M) int {
	flag.Parse() // testing.Short() reads flags
	if !testing.Short() {
		ctx := context.Background()
		pool, cleanup, err := startPostgres(ctx)
		if err != nil {
			fmt.Fprintln(os.Stderr, "start postgres:", err)
			return 1
		}
		defer cleanup()
		testPool = pool
	}
	return m.Run()
}

func startPostgres(ctx context.Context) (*pgxpool.Pool, func(), error) {
	ctr, err := postgres.Run(ctx, "postgres:16",
		postgres.WithDatabase("shorturl"),
		postgres.WithUsername("shorturl"),
		postgres.WithPassword("shorturl"),
		postgres.WithInitScripts(filepath.Join("..", "..", "migrations", "001_create_urls.sql")),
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
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		_ = ctr.Terminate(ctx)
		return nil, nil, err
	}
	return pool, func() { pool.Close(); _ = ctr.Terminate(ctx) }, nil
}

func newTestStore(t *testing.T) *PostgresStore {
	t.Helper()
	if testPool == nil {
		t.Skip("integration test: needs Docker (skipped with -short)")
	}
	_, err := testPool.Exec(context.Background(), "TRUNCATE urls RESTART IDENTITY")
	require.NoError(t, err)
	return NewPostgresStore(testPool)
}

func TestCreate_ReturnsRow(t *testing.T) {
	s := newTestStore(t)

	l, err := s.Create(context.Background(), "https://a.com", "abc1234")

	require.NoError(t, err)
	require.Positive(t, l.ID)
	require.Equal(t, "https://a.com", l.URL)
	require.Equal(t, "abc1234", l.ShortCode)
	require.Zero(t, l.AccessCount)
	require.Equal(t, l.CreatedAt, l.UpdatedAt)
}

func TestCreate_DuplicateCode(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	_, err := s.Create(ctx, "https://a.com", "abc1234")
	require.NoError(t, err)

	_, err = s.Create(ctx, "https://b.com", "abc1234")

	require.ErrorIs(t, err, ErrCodeTaken)
}

func TestGetAndCount_Increments(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	_, err := s.Create(ctx, "https://a.com", "abc1234")
	require.NoError(t, err)

	var l Link
	for i := 0; i < 3; i++ {
		l, err = s.GetAndCount(ctx, "abc1234")
		require.NoError(t, err)
	}

	require.EqualValues(t, 3, l.AccessCount)
	require.Equal(t, "https://a.com", l.URL)
}

func TestGetAndCount_Concurrent(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	_, err := s.Create(ctx, "https://a.com", "abc1234")
	require.NoError(t, err)

	const n = 50
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.GetAndCount(ctx, "abc1234"); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		require.NoError(t, err)
	}

	l, err := s.Stats(ctx, "abc1234")
	require.NoError(t, err)
	require.EqualValues(t, n, l.AccessCount)
}

func TestUpdate_ChangesURLAndUpdatedAt(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	before, err := s.Create(ctx, "https://a.com", "abc1234")
	require.NoError(t, err)
	_, err = s.GetAndCount(ctx, "abc1234")
	require.NoError(t, err)
	time.Sleep(10 * time.Millisecond)

	after, err := s.Update(ctx, "abc1234", "https://b.com")

	require.NoError(t, err)
	require.Equal(t, "https://b.com", after.URL)
	require.True(t, after.UpdatedAt.After(after.CreatedAt), "updatedAt should move forward")
	require.Equal(t, before.ID, after.ID)
	require.Equal(t, before.ShortCode, after.ShortCode)
	require.True(t, before.CreatedAt.Equal(after.CreatedAt))
	require.EqualValues(t, 1, after.AccessCount)
}

func TestDelete_ThenNotFound(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	_, err := s.Create(ctx, "https://a.com", "abc1234")
	require.NoError(t, err)

	require.NoError(t, s.Delete(ctx, "abc1234"))

	_, err = s.Stats(ctx, "abc1234")
	require.ErrorIs(t, err, ErrNotFound)
}

func TestMissingCode_AllMethods(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()

	_, err := s.GetAndCount(ctx, "nope123")
	require.ErrorIs(t, err, ErrNotFound)
	_, err = s.Update(ctx, "nope123", "https://a.com")
	require.ErrorIs(t, err, ErrNotFound)
	require.ErrorIs(t, s.Delete(ctx, "nope123"), ErrNotFound)
	_, err = s.Stats(ctx, "nope123")
	require.ErrorIs(t, err, ErrNotFound)
}

func TestStats_DoesNotIncrement(t *testing.T) {
	s := newTestStore(t)
	ctx := context.Background()
	_, err := s.Create(ctx, "https://a.com", "abc1234")
	require.NoError(t, err)

	_, err = s.Stats(ctx, "abc1234")
	require.NoError(t, err)
	l, err := s.Stats(ctx, "abc1234")
	require.NoError(t, err)

	require.Zero(t, l.AccessCount)
}
