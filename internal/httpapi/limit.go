package httpapi

import (
	"context"
	"log/slog"
	"net/http"
)

// Not /healthz: Cloud Run reserves paths ending in z.
const healthPath = "/health"

type Counter interface {
	Increment(ctx context.Context) (int64, error)
}

// WithDailyLimit answers 429 once more than limit requests were made today, by all clients together.
// A limit of 0 turns it off.
func WithDailyLimit(next http.Handler, c Counter, limit int64) http.Handler {
	if limit <= 0 {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == healthPath {
			next.ServeHTTP(w, r)
			return
		}
		count, err := c.Increment(r.Context())
		if err != nil {
			slog.ErrorContext(r.Context(), "daily limit", "err", err)
			writeError(w, http.StatusInternalServerError, "internal server error")
			return
		}
		if count > limit {
			writeError(w, http.StatusTooManyRequests, "daily request limit reached, try again tomorrow")
			return
		}
		next.ServeHTTP(w, r)
	})
}
