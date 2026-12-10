package quota

import (
	"context"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Aphrodicez/go-shorturl-qr/internal/db"
	"github.com/Aphrodicez/go-shorturl-qr/internal/dbtest"
	"github.com/Aphrodicez/go-shorturl-qr/migrations"
)

func TestIncrement_Concurrent(t *testing.T) {
	if testing.Short() {
		t.Skip("integration test: needs Docker")
	}
	ctx := context.Background()
	pool, cleanup, err := dbtest.Start(ctx)
	require.NoError(t, err)
	defer cleanup()
	require.NoError(t, db.Migrate(ctx, pool, migrations.FS))
	c := NewPostgresCounter(pool)

	const n = 50
	var wg sync.WaitGroup
	errs := make(chan error, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := c.Increment(ctx); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		require.NoError(t, err)
	}

	count, err := c.Increment(ctx)
	require.NoError(t, err)
	require.EqualValues(t, n+1, count)
}
