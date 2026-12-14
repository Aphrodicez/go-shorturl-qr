package httpapi

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Aphrodicez/go-shorturl-qr/internal/link"
	"github.com/makiuchi-d/gozxing"
	"github.com/makiuchi-d/gozxing/qrcode"
	"github.com/stretchr/testify/require"
)

func getQR(t *testing.T, svc LinkService, base, target string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	NewHandler(svc, base).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
	return rec
}

func decodeQR(t *testing.T, img image.Image) string {
	t.Helper()
	bmp, err := gozxing.NewBinaryBitmapFromImage(img)
	require.NoError(t, err)
	res, err := qrcode.NewQRCodeReader().Decode(bmp, nil)
	require.NoError(t, err)
	return res.GetText()
}

func TestQR_EncodesShortURL(t *testing.T) {
	svc := &fakeService{}
	rec := getQR(t, svc, "https://short.example", "/shorten/abc1234/qr")

	require.Equal(t, http.StatusOK, rec.Code)
	require.Equal(t, "image/png", rec.Header().Get("Content-Type"))
	img, err := png.Decode(bytes.NewReader(rec.Body.Bytes()))
	require.NoError(t, err)
	require.Equal(t, 256, img.Bounds().Dx())
	require.Equal(t, "https://short.example/abc1234", decodeQR(t, img))
}

func TestQR_TrailingSlashInBase(t *testing.T) {
	rec := getQR(t, &fakeService{}, "https://short.example/", "/shorten/abc1234/qr")

	img, err := png.Decode(bytes.NewReader(rec.Body.Bytes()))
	require.NoError(t, err)
	require.Equal(t, "https://short.example/abc1234", decodeQR(t, img))
}

func TestQR_DoesNotCountAccess(t *testing.T) {
	svc := &fakeService{}
	getQR(t, svc, "https://short.example", "/shorten/abc1234/qr")

	require.True(t, svc.called)
	require.False(t, svc.getCalled, "QR must not go through Get, which counts an access")
}

func TestQR_UnknownCode_404(t *testing.T) {
	rec := getQR(t, &fakeService{err: link.ErrNotFound}, "https://short.example", "/shorten/abc1234/qr")
	requireError(t, rec, http.StatusNotFound)
}

func TestQR_NoBaseURL_404(t *testing.T) {
	svc := &fakeService{}
	rec := getQR(t, svc, "", "/shorten/abc1234/qr")

	requireError(t, rec, http.StatusNotFound)
	require.False(t, svc.called)
}
