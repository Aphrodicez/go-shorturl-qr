package httpapi

import (
	"net/http"

	"github.com/Aphrodicez/go-shorturl-qr/internal/link"
	qrcode "github.com/skip2/go-qrcode"
)

const qrSize = 256

func (h *handler) qr(w http.ResponseWriter, r *http.Request, code string) {
	if h.publicBaseURL == "" {
		writeError(w, http.StatusNotFound, link.ErrNotFound.Error())
		return
	}
	// Stats, not Get: showing a QR code is not a visit.
	if _, err := h.svc.Stats(r.Context(), code); err != nil {
		writeServiceError(w, r, err)
		return
	}
	png, err := qrcode.Encode(h.publicBaseURL+"/"+code, qrcode.Medium, qrSize)
	if err != nil {
		writeServiceError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	_, _ = w.Write(png)
}
