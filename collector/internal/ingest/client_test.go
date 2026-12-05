package ingest

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/elephancy/rps/collector/internal/store"
)

func TestSignatureMatchesNodeCrypto(t *testing.T) {
	// Expected bytes from node:crypto on the original UTF-8 test fixture.
	body := []byte("{\n  \"dateKey\": \"2026-12-04\", \"displayName\": \"مهند\"\n}")
	const timestamp = "1796385600"
	const want = "sha256=8515e73784530ab5807ec4348eeff33bfe38da1408c88c29e5dc23560be7c0b3"
	if got := signature([]byte("test-secret"), timestamp, body); got != want {
		t.Fatalf("signature = %s, want %s", got, want)
	}
	if signature([]byte("test-secret"), timestamp, append(body, '\n')) == want {
		t.Fatal("signature accepted different body bytes")
	}
}

func TestPushSignsExactJSONSentAsPOST(t *testing.T) {
	const secret = "local-test-secret"
	snapshot := store.Snapshot{
		DateKey: "2026-12-04", GeneratedAt: time.Date(2026, 12, 4, 13, 0, 0, 0, time.UTC),
		Participants: []store.ParticipantTotal{{
			ParticipantKey: "aabb009988776655", PushNameHint: "مهند", TodayReacts: 4, AllTimeReacts: 14,
		}},
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/api/group-reacts/ingest" || r.Header.Get("Content-Type") != "application/json" {
			t.Errorf("unexpected request %s %s (%s)", r.Method, r.URL, r.Header.Get("Content-Type"))
		}
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			t.Error(err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		timestamp := r.Header.Get("X-Ingest-Timestamp")
		unix, err := strconv.ParseInt(timestamp, 10, 64)
		if err != nil || time.Since(time.Unix(unix, 0)).Abs() > 5*time.Second {
			t.Errorf("expected a fresh Unix-second timestamp, got %q", timestamp)
		}
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(timestamp + "."))
		mac.Write(raw)
		expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
		if !hmac.Equal([]byte(r.Header.Get("X-Ingest-Signature")), []byte(expected)) {
			t.Error("signature does not match the bytes received")
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		var got store.Snapshot
		if err := json.Unmarshal(raw, &got); err != nil || !bytes.Contains(raw, []byte("مهند")) ||
			got.DateKey != snapshot.DateKey || !got.GeneratedAt.Equal(snapshot.GeneratedAt) ||
			len(got.Participants) != 1 || got.Participants[0] != snapshot.Participants[0] {
			t.Errorf("unexpected payload: %s (%v)", raw, err)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	client, err := New(server.URL+"/api/", secret, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := client.Push(t.Context(), snapshot); err != nil {
		t.Fatal(err)
	}
}

func TestPushDoesNotFollowRedirectsOrExposeResponseContent(t *testing.T) {
	var redirected atomic.Bool
	destination := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		redirected.Store(true)
	}))
	defer destination.Close()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", destination.URL)
		w.WriteHeader(http.StatusTemporaryRedirect)
		_, _ = io.WriteString(w, "response body must not enter logs")
	}))
	defer server.Close()
	client, err := New(server.URL, "local-secret", true)
	if err != nil {
		t.Fatal(err)
	}
	err = client.Push(t.Context(), store.Snapshot{})
	if err == nil || err.Error() != "reaction ingest returned HTTP 307" || redirected.Load() {
		t.Fatalf("expected a sanitized redirect error, got %v, redirected=%v", err, redirected.Load())
	}
}

func TestIngestURLProtectsSimulationAndLiveTraffic(t *testing.T) {
	for _, tc := range []struct {
		url       string
		localOnly bool
	}{
		{"https://example.com", true},
		{"http://192.0.2.1", false},
		{"http://user:password@localhost", true},
		{"http://localhost/?secret=value", true},
		{"http://localhost/#fragment", true},
		{"http://localhost/path", true},
	} {
		if _, err := New(tc.url, "secret", tc.localOnly); err == nil {
			t.Errorf("accepted %q", tc.url)
		}
	}
}
