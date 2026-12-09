package link

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

type fakeStore struct {
	links       map[string]Link
	takenCodes  map[string]bool
	createCalls int
	calls       int
	err         error
}

func newFakeStore() *fakeStore {
	return &fakeStore{links: map[string]Link{}, takenCodes: map[string]bool{}}
}

func (f *fakeStore) Create(_ context.Context, url, code string) (Link, error) {
	f.calls++
	f.createCalls++
	if f.takenCodes[code] {
		return Link{}, ErrCodeTaken
	}
	now := time.Now()
	l := Link{ID: int64(len(f.links) + 1), URL: url, ShortCode: code, CreatedAt: now, UpdatedAt: now}
	f.links[code] = l
	return l, nil
}

func (f *fakeStore) lookup(code string) (Link, error) {
	f.calls++
	if f.err != nil {
		return Link{}, f.err
	}
	l, ok := f.links[code]
	if !ok {
		return Link{}, ErrNotFound
	}
	return l, nil
}

func (f *fakeStore) GetAndCount(_ context.Context, code string) (Link, error) {
	l, err := f.lookup(code)
	if err != nil {
		return Link{}, err
	}
	l.AccessCount++
	f.links[code] = l
	return l, nil
}

func (f *fakeStore) Update(_ context.Context, code, url string) (Link, error) {
	l, err := f.lookup(code)
	if err != nil {
		return Link{}, err
	}
	l.URL = url
	l.UpdatedAt = time.Now()
	f.links[code] = l
	return l, nil
}

func (f *fakeStore) Delete(_ context.Context, code string) error {
	if _, err := f.lookup(code); err != nil {
		return err
	}
	delete(f.links, code)
	return nil
}

func (f *fakeStore) Stats(_ context.Context, code string) (Link, error) {
	return f.lookup(code)
}

func scriptedGen(codes ...string) (CodeGenerator, *int) {
	calls := 0
	return func() (string, error) {
		code := codes[calls%len(codes)]
		calls++
		return code, nil
	}, &calls
}

func TestShorten_Valid(t *testing.T) {
	store := newFakeStore()
	gen, calls := scriptedGen("abc1234")
	svc := NewService(store, gen)

	l, err := svc.Shorten(context.Background(), "https://a.com")

	require.NoError(t, err)
	require.Equal(t, "abc1234", l.ShortCode)
	require.Equal(t, "https://a.com", l.URL)
	require.Equal(t, 1, *calls)
}

func TestShorten_InvalidURL(t *testing.T) {
	store := newFakeStore()
	gen, _ := scriptedGen("abc1234")
	svc := NewService(store, gen)

	_, err := svc.Shorten(context.Background(), "example.com")

	require.ErrorIs(t, err, ErrInvalidURL)
	require.Zero(t, store.calls)
}

func TestShorten_RetriesOnCollision(t *testing.T) {
	store := newFakeStore()
	store.takenCodes["taken01"] = true
	store.takenCodes["taken02"] = true
	gen, calls := scriptedGen("taken01", "taken02", "free003")
	svc := NewService(store, gen)

	l, err := svc.Shorten(context.Background(), "https://a.com")

	require.NoError(t, err)
	require.Equal(t, "free003", l.ShortCode)
	require.Equal(t, 3, *calls)
}

func TestShorten_GivesUpAfterMaxAttempts(t *testing.T) {
	store := newFakeStore()
	store.takenCodes["taken01"] = true
	gen, calls := scriptedGen("taken01")
	svc := NewService(store, gen)

	_, err := svc.Shorten(context.Background(), "https://a.com")

	require.Error(t, err)
	require.NotErrorIs(t, err, ErrInvalidURL, "a collision must not look like a client error")
	require.Equal(t, MaxCodeAttempts, *calls)
	require.Equal(t, MaxCodeAttempts, store.createCalls)
}

func TestShorten_GeneratorError(t *testing.T) {
	boom := errors.New("no entropy")
	svc := NewService(newFakeStore(), func() (string, error) { return "", boom })

	_, err := svc.Shorten(context.Background(), "https://a.com")

	require.ErrorIs(t, err, boom)
}

func TestShorten_TrimsURL(t *testing.T) {
	gen, _ := scriptedGen("abc1234")
	svc := NewService(newFakeStore(), gen)

	l, err := svc.Shorten(context.Background(), "  https://a.com  ")

	require.NoError(t, err)
	require.Equal(t, "https://a.com", l.URL)
}

func TestUpdate_InvalidURL(t *testing.T) {
	store := newFakeStore()
	gen, _ := scriptedGen("abc1234")
	svc := NewService(store, gen)

	_, err := svc.Update(context.Background(), "abc1234", "ftp://a.com")

	require.ErrorIs(t, err, ErrInvalidURL)
	require.Zero(t, store.calls)
}

func TestUpdate_TrimsURL(t *testing.T) {
	store := newFakeStore()
	gen, _ := scriptedGen("abc1234")
	svc := NewService(store, gen)
	_, err := svc.Shorten(context.Background(), "https://old.com")
	require.NoError(t, err)

	l, err := svc.Update(context.Background(), "abc1234", "  https://a.com  ")

	require.NoError(t, err)
	require.Equal(t, "https://a.com", l.URL)
}

func TestGetUpdateDeleteStats_PassThroughNotFound(t *testing.T) {
	gen, _ := scriptedGen("abc1234")
	svc := NewService(newFakeStore(), gen)
	ctx := context.Background()

	_, err := svc.Get(ctx, "missing")
	require.ErrorIs(t, err, ErrNotFound)
	_, err = svc.Update(ctx, "missing", "https://a.com")
	require.ErrorIs(t, err, ErrNotFound)
	require.ErrorIs(t, svc.Delete(ctx, "missing"), ErrNotFound)
	_, err = svc.Stats(ctx, "missing")
	require.ErrorIs(t, err, ErrNotFound)
}

func TestGet_CountsAccess(t *testing.T) {
	gen, _ := scriptedGen("abc1234")
	svc := NewService(newFakeStore(), gen)
	ctx := context.Background()
	_, err := svc.Shorten(ctx, "https://a.com")
	require.NoError(t, err)

	_, err = svc.Get(ctx, "abc1234")
	require.NoError(t, err)
	l, err := svc.Stats(ctx, "abc1234")

	require.NoError(t, err)
	require.EqualValues(t, 1, l.AccessCount)
}
