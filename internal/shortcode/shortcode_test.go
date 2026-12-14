package shortcode

import (
	"strings"
	"sync"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGenerate_Length(t *testing.T) {
	code, err := Generate()

	require.NoError(t, err)
	require.Len(t, code, 7)
}

func TestGenerate_Alphabet(t *testing.T) {
	for i := 0; i < 1000; i++ {
		code, err := Generate()
		require.NoError(t, err)

		for _, r := range code {
			require.True(t, strings.ContainsRune(Alphabet, r), "unexpected rune %q in code %q", r, code)
		}
	}
}

func TestGenerate_NoObviousRepeats(t *testing.T) {
	codes_map := make(map[string]bool)
	for i := 0; i < 10000; i++ {
		code, err := Generate()
		require.NoError(t, err)

		require.False(t, codes_map[code], "unexpected repeated code %q", code)
		codes_map[code] = true
	}
}

func TestGenerate_Concurrent(t *testing.T) {
	const goroutines, perGoroutine = 100, 100

	var wg sync.WaitGroup
	errs := make(chan error, goroutines*perGoroutine)

	for i := 0; i < goroutines; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < perGoroutine; j++ {
				if _, err := Generate(); err != nil {
					errs <- err
				}
			}
		}()
	}

	wg.Wait()
	close(errs)

	for err := range errs {
		require.NoError(t, err)
	}
}
