package link

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

const MaxCodeAttempts = 5

type CodeGenerator func() (string, error)

type Service struct {
	store Store
	gen   CodeGenerator
}

func NewService(store Store, gen CodeGenerator) *Service {
	return &Service{store: store, gen: gen}
}

func (s *Service) Shorten(ctx context.Context, rawURL string) (Link, error) {
	url, err := cleanURL(rawURL)
	if err != nil {
		return Link{}, err
	}

	for attempt := 1; attempt <= MaxCodeAttempts; attempt++ {
		code, err := s.gen()
		if err != nil {
			return Link{}, fmt.Errorf("generate code: %w", err)
		}
		l, err := s.store.Create(ctx, url, code)
		if errors.Is(err, ErrCodeTaken) {
			continue
		}
		return l, err
	}
	return Link{}, fmt.Errorf("no free short code after %d attempts", MaxCodeAttempts)
}

func (s *Service) Get(ctx context.Context, code string) (Link, error) {
	return s.store.GetAndCount(ctx, code)
}

func (s *Service) Update(ctx context.Context, code, rawURL string) (Link, error) {
	url, err := cleanURL(rawURL)
	if err != nil {
		return Link{}, err
	}
	return s.store.Update(ctx, code, url)
}

func (s *Service) Delete(ctx context.Context, code string) error {
	return s.store.Delete(ctx, code)
}

func (s *Service) Stats(ctx context.Context, code string) (Link, error) {
	return s.store.Stats(ctx, code)
}

func cleanURL(raw string) (string, error) {
	if err := ValidateURL(raw); err != nil {
		return "", err
	}
	return strings.TrimSpace(raw), nil
}
