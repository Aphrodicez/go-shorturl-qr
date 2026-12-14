package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

type config struct {
	DatabaseURL string
	Port        string
	DailyLimit  int64
	// Where the frontend serves short links; QR codes are off when empty.
	PublicBaseURL string
}

func loadConfig(getenv func(string) string) (config, error) {
	cfg := config{
		DatabaseURL:   getenv("DATABASE_URL"),
		Port:          getenv("PORT"),
		DailyLimit:    500,
		PublicBaseURL: getenv("PUBLIC_BASE_URL"),
	}
	if cfg.DatabaseURL == "" {
		return config{}, errors.New("DATABASE_URL is required")
	}
	if cfg.Port == "" {
		cfg.Port = "8080"
	}
	if v := getenv("DAILY_REQUEST_LIMIT"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n < 0 {
			return config{}, fmt.Errorf("DAILY_REQUEST_LIMIT must be a whole number >= 0, got %q", v)
		}
		cfg.DailyLimit = n
	}
	if cfg.PublicBaseURL != "" && !strings.HasPrefix(cfg.PublicBaseURL, "https://") && !strings.HasPrefix(cfg.PublicBaseURL, "http://") {
		return config{}, fmt.Errorf("PUBLIC_BASE_URL must start with http:// or https://, got %q", cfg.PublicBaseURL)
	}
	return cfg, nil
}
