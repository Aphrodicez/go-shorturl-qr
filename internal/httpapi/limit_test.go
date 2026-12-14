package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
)

type fakeCounter struct {
	count int64
	err   error
	calls int
}

func (c *fakeCounter) Increment(context.Context) (int64, error) {
	c.calls++
	if c.err != nil {
		return 0, c.err
	}
	c.count++
	return c.count, nil
}

func okHandler(called *bool) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*called = true
		w.WriteHeader(http.StatusOK)
	})
}

func serve(h http.Handler, path string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	return rec
}

func TestDailyLimit_UnderAndAtLimit(t *testing.T) {
	c := &fakeCounter{count: 1}
	var called bool
	h := WithDailyLimit(okHandler(&called), c, 3)

	require.Equal(t, http.StatusOK, serve(h, "/shorten/abc1234").Code)
	require.Equal(t, http.StatusOK, serve(h, "/shorten/abc1234").Code)
	require.True(t, called)
}

func TestDailyLimit_OverLimit_429(t *testing.T) {
	c := &fakeCounter{count: 3}
	var called bool
	h := WithDailyLimit(okHandler(&called), c, 3)

	rec := serve(h, "/shorten/abc1234")

	require.Equal(t, http.StatusTooManyRequests, rec.Code)
	require.JSONEq(t, `{"error":"daily request limit reached, try again tomorrow"}`, rec.Body.String())
	require.Equal(t, "application/json", rec.Header().Get("Content-Type"))
	require.False(t, called)
}

func TestDailyLimit_CounterError_500(t *testing.T) {
	c := &fakeCounter{err: errors.New("db down")}
	var called bool
	h := WithDailyLimit(okHandler(&called), c, 3)

	rec := serve(h, "/shorten/abc1234")

	require.Equal(t, http.StatusInternalServerError, rec.Code)
	require.NotContains(t, rec.Body.String(), "db down")
	require.False(t, called)
}

func TestDailyLimit_Zero_Disabled(t *testing.T) {
	c := &fakeCounter{count: 1000}
	var called bool
	h := WithDailyLimit(okHandler(&called), c, 0)

	require.Equal(t, http.StatusOK, serve(h, "/shorten/abc1234").Code)
	require.Zero(t, c.calls)
}

func TestHealth_NotCountedAndNoService(t *testing.T) {
	c := &fakeCounter{count: 1000}
	svc := &fakeService{}
	h := WithDailyLimit(NewHandler(svc, ""), c, 3)

	rec := serve(h, "/health")

	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, `{"status":"ok"}`, rec.Body.String())
	require.Zero(t, c.calls)
	require.False(t, svc.called)
}
