package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/Aphrodicez/go-shorturl-qr/internal/link"
	"github.com/stretchr/testify/require"
)

var fixedTime = time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)

func sampleLink() link.Link {
	return link.Link{
		ID: 1, URL: "https://a.com", ShortCode: "abc1234", AccessCount: 10,
		CreatedAt: fixedTime, UpdatedAt: fixedTime,
	}
}

type fakeService struct {
	err       error
	lastURL   string
	called    bool
	getCalled bool
}

func (f *fakeService) result(url string) (link.Link, error) {
	f.called = true
	f.lastURL = url
	if f.err != nil {
		return link.Link{}, f.err
	}
	l := sampleLink()
	if url != "" {
		l.URL = url
	}
	return l, nil
}

func (f *fakeService) Shorten(_ context.Context, url string) (link.Link, error) {
	if err := link.ValidateURL(url); err != nil {
		f.called = true
		return link.Link{}, err
	}
	return f.result(url)
}
func (f *fakeService) Get(_ context.Context, _ string) (link.Link, error) {
	f.getCalled = true
	return f.result("")
}
func (f *fakeService) Update(_ context.Context, _, url string) (link.Link, error) {
	if err := link.ValidateURL(url); err != nil {
		f.called = true
		return link.Link{}, err
	}
	return f.result(url)
}
func (f *fakeService) Delete(_ context.Context, _ string) error {
	_, err := f.result("")
	return err
}
func (f *fakeService) Stats(_ context.Context, _ string) (link.Link, error) { return f.result("") }

func do(t *testing.T, svc LinkService, method, target, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	NewHandler(svc, "").ServeHTTP(rec, req)
	return rec
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m), "body: %s", rec.Body.String())
	return m
}

func requireLinkFields(t *testing.T, m map[string]any) {
	t.Helper()
	for _, k := range []string{"id", "url", "shortCode", "createdAt", "updatedAt"} {
		require.Contains(t, m, k)
	}
}

func requireError(t *testing.T, rec *httptest.ResponseRecorder, status int) {
	t.Helper()
	require.Equal(t, status, rec.Code, "body: %s", rec.Body.String())
	m := decode(t, rec)
	require.NotEmpty(t, m["error"])
}

func TestCreate_201(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodPost, "/shorten", `{"url":"https://a.com"}`)

	require.Equal(t, http.StatusCreated, rec.Code)
	require.Equal(t, "application/json", rec.Header().Get("Content-Type"))
	m := decode(t, rec)
	requireLinkFields(t, m)
	require.Equal(t, "https://a.com", m["url"])
	require.NotContains(t, m, "accessCount")
}

func TestCreate_400_InvalidURL(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodPost, "/shorten", `{"url":"example.com"}`)
	requireError(t, rec, http.StatusBadRequest)
}

func TestCreate_400_BadBodies(t *testing.T) {
	bodies := map[string]string{
		"not json":      `not json`,
		"empty object":  `{}`,
		"empty body":    ``,
		"json string":   `""`,
		"unknown field": `{"url":"https://a.com","extra":1}`,
		"two objects":   `{"url":"https://a.com"}{"url":"https://b.com"}`,
		"too large":     `{"url":"https://a.com/` + strings.Repeat("a", 2<<20) + `"}`,
	}
	for name, body := range bodies {
		t.Run(name, func(t *testing.T) {
			svc := &fakeService{}
			rec := do(t, svc, http.MethodPost, "/shorten", body)
			requireError(t, rec, http.StatusBadRequest)
		})
	}
}

func TestCreate_500_HidesInternalError(t *testing.T) {
	rec := do(t, &fakeService{err: errors.New("db password is hunter2")}, http.MethodPost, "/shorten", `{"url":"https://a.com"}`)

	requireError(t, rec, http.StatusInternalServerError)
	require.NotContains(t, rec.Body.String(), "hunter2")
}

func TestGet_200(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodGet, "/shorten/abc1234", "")

	require.Equal(t, http.StatusOK, rec.Code)
	m := decode(t, rec)
	requireLinkFields(t, m)
	require.NotContains(t, m, "accessCount")
}

func TestGet_404(t *testing.T) {
	rec := do(t, &fakeService{err: link.ErrNotFound}, http.MethodGet, "/shorten/abc1234", "")
	requireError(t, rec, http.StatusNotFound)
}

func TestUpdate_200(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodPut, "/shorten/abc1234", `{"url":"https://b.com"}`)

	require.Equal(t, http.StatusOK, rec.Code)
	m := decode(t, rec)
	requireLinkFields(t, m)
	require.Equal(t, "https://b.com", m["url"])
}

func TestUpdate_400(t *testing.T) {
	for _, body := range []string{`{"url":"ftp://b.com"}`, `not json`, `{}`} {
		rec := do(t, &fakeService{}, http.MethodPut, "/shorten/abc1234", body)
		requireError(t, rec, http.StatusBadRequest)
	}
}

func TestUpdate_404(t *testing.T) {
	rec := do(t, &fakeService{err: link.ErrNotFound}, http.MethodPut, "/shorten/abc1234", `{"url":"https://b.com"}`)
	requireError(t, rec, http.StatusNotFound)
}

func TestDelete_204(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodDelete, "/shorten/abc1234", "")

	require.Equal(t, http.StatusNoContent, rec.Code)
	require.Empty(t, rec.Body.String())
}

func TestDelete_404(t *testing.T) {
	rec := do(t, &fakeService{err: link.ErrNotFound}, http.MethodDelete, "/shorten/abc1234", "")
	requireError(t, rec, http.StatusNotFound)
}

func TestStats_200(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodGet, "/shorten/abc1234/stats", "")

	require.Equal(t, http.StatusOK, rec.Code)
	m := decode(t, rec)
	requireLinkFields(t, m)
	require.EqualValues(t, 10, m["accessCount"])
}

func TestStats_404(t *testing.T) {
	rec := do(t, &fakeService{err: link.ErrNotFound}, http.MethodGet, "/shorten/abc1234/stats", "")
	requireError(t, rec, http.StatusNotFound)
}

func TestOddCodes_404(t *testing.T) {
	for _, target := range []string{"/shorten/%00", "/shorten/" + strings.Repeat("a", 200), "/shorten/ab%2Fcd"} {
		t.Run(target[:min(len(target), 20)], func(t *testing.T) {
			svc := &fakeService{err: link.ErrNotFound}
			rec := do(t, svc, http.MethodGet, target, "")
			requireError(t, rec, http.StatusNotFound)
		})
	}
}

func TestOddCodes_NotPassedToService(t *testing.T) {
	svc := &fakeService{}
	rec := do(t, svc, http.MethodGet, "/shorten/"+strings.Repeat("a", 200), "")

	require.Equal(t, http.StatusNotFound, rec.Code)
	require.False(t, svc.called, "an overlong code should be rejected before the service")
}

func TestTimesAreRFC3339(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodGet, "/shorten/abc1234", "")
	m := decode(t, rec)

	for _, k := range []string{"createdAt", "updatedAt"} {
		_, err := time.Parse(time.RFC3339, fmt.Sprint(m[k]))
		require.NoError(t, err, "%s = %v", k, m[k])
	}
}

func TestWrongMethod_405(t *testing.T) {
	rec := do(t, &fakeService{}, http.MethodPatch, "/shorten/abc1234", "")
	require.Equal(t, http.StatusMethodNotAllowed, rec.Code)
}
