package db

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Aphrodicez/go-shorturl-qr/internal/dbtest"
	"github.com/Aphrodicez/go-shorturl-qr/migrations"
)

func TestMigrate_Twice(t *testing.T) {
	if testing.Short() {
		t.Skip("integration test: needs Docker")
	}
	ctx := context.Background()
	pool, cleanup, err := dbtest.Start(ctx)
	require.NoError(t, err)
	defer cleanup()

	require.NoError(t, Migrate(ctx, pool, migrations.FS))
	require.NoError(t, Migrate(ctx, pool, migrations.FS))

	for _, table := range []string{"urls", "daily_quota"} {
		var name *string
		err := pool.QueryRow(ctx, "SELECT to_regclass($1)::text", table).Scan(&name)
		require.NoError(t, err)
		require.NotNil(t, name, "table %s should exist", table)
	}
}
