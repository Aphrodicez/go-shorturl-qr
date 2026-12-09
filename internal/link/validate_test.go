package link

import (
	"errors"
	"strings"
	"testing"
)

func TestValidateURL(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		wantErr bool
	}{
		{"https with path", "https://www.example.com/some/long/url", false},
		{"http with query and fragment", "http://example.com?q=1#frag", false},
		{"empty", "", true},
		{"no scheme", "example.com", true},
		{"ftp scheme", "ftp://example.com", true},
		{"no host", "http://", true},
		{"only spaces", "   ", true},
		{"too long", "https://" + strings.Repeat("a", 2100), true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidateURL(tt.input)
			if tt.wantErr && !errors.Is(err, ErrInvalidURL) {
				t.Fatalf("ValidateURL(%q) = %v, want ErrInvalidURL", tt.input, err)
			}
			if !tt.wantErr && err != nil {
				t.Fatalf("ValidateURL(%q) = %v, want nil", tt.input, err)
			}
		})
	}
}
