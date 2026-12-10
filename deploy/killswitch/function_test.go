package killswitch

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/cloudevents/sdk-go/v2/event"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestShouldStop(t *testing.T) {
	tests := []struct {
		name string
		data string
		want bool
	}{
		{"below budget", `{"costAmount": 4.99, "budgetAmount": 10}`, false},
		{"at budget", `{"costAmount": 10, "budgetAmount": 10}`, true},
		{"above budget", `{"costAmount": 12.5, "budgetAmount": 10}`, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := shouldStop([]byte(tt.data))
			require.NoError(t, err)
			assert.Equal(t, tt.want, got)
		})
	}
}

func TestShouldStop_Malformed(t *testing.T) {
	for _, data := range []string{`not json`, `{}`, `{"costAmount": 20}`, `{"costAmount": 20, "budgetAmount": 0}`} {
		got, err := shouldStop([]byte(data))
		assert.Error(t, err, data)
		assert.False(t, got, data)
	}
}

type fakeDisabler struct{ projects []string }

func (f *fakeDisabler) Disable(_ context.Context, project string) error {
	f.projects = append(f.projects, project)
	return nil
}

func pubsubEvent(t *testing.T, budget string) event.Event {
	t.Helper()
	e := event.New()
	e.SetID("1")
	e.SetSource("test")
	e.SetType("google.cloud.pubsub.topic.v1.messagePublished")
	body, err := json.Marshal(map[string]any{"message": map[string]any{"data": []byte(budget)}})
	require.NoError(t, err)
	require.NoError(t, e.SetData(event.ApplicationJSON, body))
	return e
}

func TestHandle(t *testing.T) {
	over := `{"costAmount": 11, "budgetAmount": 10}`
	under := `{"costAmount": 3, "budgetAmount": 10}`

	t.Run("over budget disables billing", func(t *testing.T) {
		d := &fakeDisabler{}
		require.NoError(t, handle(context.Background(), pubsubEvent(t, over), d, "shorturl-prod", false))
		assert.Equal(t, []string{"shorturl-prod"}, d.projects)
	})
	t.Run("under budget does nothing", func(t *testing.T) {
		d := &fakeDisabler{}
		require.NoError(t, handle(context.Background(), pubsubEvent(t, under), d, "shorturl-prod", false))
		assert.Empty(t, d.projects)
	})
	t.Run("dry run does nothing", func(t *testing.T) {
		d := &fakeDisabler{}
		require.NoError(t, handle(context.Background(), pubsubEvent(t, over), d, "shorturl-prod", true))
		assert.Empty(t, d.projects)
	})
	t.Run("malformed message does nothing", func(t *testing.T) {
		d := &fakeDisabler{}
		assert.Error(t, handle(context.Background(), pubsubEvent(t, `oops`), d, "shorturl-prod", false))
		assert.Empty(t, d.projects)
	})
	t.Run("missing project is an error", func(t *testing.T) {
		d := &fakeDisabler{}
		assert.Error(t, handle(context.Background(), pubsubEvent(t, over), d, "", false))
		assert.Empty(t, d.projects)
	})
}
