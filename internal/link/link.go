package link

import (
	"errors"
	"time"
)

type Link struct {
	ID          int64
	URL         string
	ShortCode   string
	AccessCount int64
	CreatedAt   time.Time
	UpdatedAt   time.Time
}

var (
	ErrNotFound   = errors.New("link not found")
	ErrInvalidURL = errors.New("invalid url")
	ErrCodeTaken  = errors.New("short code already taken")
)
