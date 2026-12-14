package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/Aphrodicez/go-shorturl-qr/internal/link"
)

const MaxBodyBytes = 1 << 20

const maxCodeLength = 16

type LinkService interface {
	Shorten(ctx context.Context, rawURL string) (link.Link, error)
	Get(ctx context.Context, code string) (link.Link, error)
	Update(ctx context.Context, code, rawURL string) (link.Link, error)
	Delete(ctx context.Context, code string) error
	Stats(ctx context.Context, code string) (link.Link, error)
}

type handler struct {
	svc           LinkService
	publicBaseURL string
}

// publicBaseURL is the site short links live on; empty turns QR codes off.
func NewHandler(svc LinkService, publicBaseURL string) http.Handler {
	h := &handler{svc: svc, publicBaseURL: strings.TrimSuffix(publicBaseURL, "/")}
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+healthPath, health)
	mux.HandleFunc("POST /shorten", h.create)
	mux.HandleFunc("GET /shorten/{code}", h.withCode(h.get))
	mux.HandleFunc("PUT /shorten/{code}", h.withCode(h.update))
	mux.HandleFunc("DELETE /shorten/{code}", h.withCode(h.delete))
	mux.HandleFunc("GET /shorten/{code}/stats", h.withCode(h.stats))
	mux.HandleFunc("GET /shorten/{code}/qr", h.withCode(h.qr))
	return mux
}

type urlRequest struct {
	URL string `json:"url"`
}

type linkResponse struct {
	ID        int64  `json:"id"`
	URL       string `json:"url"`
	ShortCode string `json:"shortCode"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

type statsResponse struct {
	linkResponse
	AccessCount int64 `json:"accessCount"`
}

type errorResponse struct {
	Error string `json:"error"`
}

func toLinkResponse(l link.Link) linkResponse {
	return linkResponse{
		ID:        l.ID,
		URL:       l.URL,
		ShortCode: l.ShortCode,
		CreatedAt: l.CreatedAt.UTC().Format(time.RFC3339),
		UpdatedAt: l.UpdatedAt.UTC().Format(time.RFC3339),
	}
}

func (h *handler) create(w http.ResponseWriter, r *http.Request) {
	url, ok := decodeURL(w, r)
	if !ok {
		return
	}
	l, err := h.svc.Shorten(r.Context(), url)
	if err != nil {
		writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, toLinkResponse(l))
}

func health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (h *handler) get(w http.ResponseWriter, r *http.Request, code string) {
	l, err := h.svc.Get(r.Context(), code)
	if err != nil {
		writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toLinkResponse(l))
}

func (h *handler) update(w http.ResponseWriter, r *http.Request, code string) {
	url, ok := decodeURL(w, r)
	if !ok {
		return
	}
	l, err := h.svc.Update(r.Context(), code, url)
	if err != nil {
		writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toLinkResponse(l))
}

func (h *handler) delete(w http.ResponseWriter, r *http.Request, code string) {
	if err := h.svc.Delete(r.Context(), code); err != nil {
		writeServiceError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *handler) stats(w http.ResponseWriter, r *http.Request, code string) {
	l, err := h.svc.Stats(r.Context(), code)
	if err != nil {
		writeServiceError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, statsResponse{linkResponse: toLinkResponse(l), AccessCount: l.AccessCount})
}

func (h *handler) withCode(next func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		code := r.PathValue("code")
		if !plausibleCode(code) {
			writeError(w, http.StatusNotFound, link.ErrNotFound.Error())
			return
		}
		next(w, r, code)
	}
}

func plausibleCode(code string) bool {
	if code == "" || len(code) > maxCodeLength {
		return false
	}
	for i := 0; i < len(code); i++ {
		c := code[i]
		if !('0' <= c && c <= '9' || 'A' <= c && c <= 'Z' || 'a' <= c && c <= 'z') {
			return false
		}
	}
	return true
}

func decodeURL(w http.ResponseWriter, r *http.Request) (string, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, MaxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	var req urlRequest
	if err := dec.Decode(&req); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeError(w, http.StatusBadRequest, "request body too large")
		} else {
			writeError(w, http.StatusBadRequest, `request body must be JSON like {"url": "https://..."}`)
		}
		return "", false
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "request body must contain a single JSON object")
		return "", false
	}
	return req.URL, true
}

func writeServiceError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, link.ErrInvalidURL):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, link.ErrNotFound):
		writeError(w, http.StatusNotFound, link.ErrNotFound.Error())
	default:
		// Log the real error but never send it to the client.
		slog.ErrorContext(r.Context(), "request failed", "method", r.Method, "path", r.URL.Path, "err", err)
		writeError(w, http.StatusInternalServerError, "internal server error")
	}
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, errorResponse{Error: msg})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
