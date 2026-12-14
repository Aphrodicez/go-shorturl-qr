package main

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func env(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestLoadConfig_Defaults(t *testing.T) {
	cfg, err := loadConfig(env(map[string]string{"DATABASE_URL": "postgres://x"}))

	require.NoError(t, err)
	require.Equal(t, config{DatabaseURL: "postgres://x", Port: "8080", DailyLimit: 500}, cfg)
}

func TestLoadConfig_Overrides(t *testing.T) {
	cfg, err := loadConfig(env(map[string]string{
		"DATABASE_URL": "postgres://x", "PORT": "9000", "DAILY_REQUEST_LIMIT": "0",
		"PUBLIC_BASE_URL": "https://short.example",
	}))

	require.NoError(t, err)
	require.Equal(t, "9000", cfg.Port)
	require.Zero(t, cfg.DailyLimit)
	require.Equal(t, "https://short.example", cfg.PublicBaseURL)
}

func TestLoadConfig_Errors(t *testing.T) {
	cases := map[string]map[string]string{
		"missing DATABASE_URL": {},
		"limit not a number":   {"DATABASE_URL": "postgres://x", "DAILY_REQUEST_LIMIT": "abc"},
		"negative limit":       {"DATABASE_URL": "postgres://x", "DAILY_REQUEST_LIMIT": "-1"},
		"base URL not http":    {"DATABASE_URL": "postgres://x", "PUBLIC_BASE_URL": "short.example"},
	}
	for name, m := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := loadConfig(env(m))
			require.Error(t, err)
		})
	}
}
