package ingest

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/elephancy/rps/collector/internal/store"
)

const ingestPath = "/api/group-reacts/ingest"

type Client struct {
	endpoint string
	secret   []byte
	http     *http.Client
}

func New(baseURL, secret string, localOnly bool) (*Client, error) {
	base, err := url.Parse(baseURL)
	if err != nil || base.Hostname() == "" || base.User != nil || base.ForceQuery || base.RawQuery != "" ||
		base.Fragment != "" || (base.Scheme != "https" && base.Scheme != "http") {
		return nil, errors.New("RPS_API_URL must be an HTTP(S) base URL without credentials, query, or fragment")
	}
	host := base.Hostname()
	loopback := strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback()
	if localOnly && !loopback {
		return nil, errors.New("simulation requires a loopback RPS_API_URL")
	}
	if base.Scheme == "http" && !loopback {
		return nil, errors.New("RPS_API_URL must use HTTPS outside loopback")
	}
	if strings.TrimSpace(secret) == "" {
		return nil, errors.New("REACT_INGEST_SECRET is required")
	}
	switch strings.TrimRight(base.Path, "/") {
	case "", "/api":
		base.Path = ingestPath
	default:
		return nil, errors.New("RPS_API_URL must point to the server origin or /api")
	}
	base.RawPath = ""

	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	if loopback {
		// Check the address passed to the socket, including a locally resolved hostname.
		dialer := &net.Dialer{Timeout: 5 * time.Second, Control: restrictToLoopback}
		transport.DialContext = dialer.DialContext
	}
	return &Client{
		endpoint: base.String(),
		secret:   []byte(secret),
		http: &http.Client{
			Timeout:       15 * time.Second,
			Transport:     transport,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}, nil
}

func (c *Client) Push(ctx context.Context, snapshot store.Snapshot) error {
	body, err := json.Marshal(snapshot)
	if err != nil {
		return errors.New("could not encode reaction snapshot")
	}
	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, bytes.NewReader(body))
	if err != nil {
		return errors.New("could not create ingest request")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Ingest-Timestamp", timestamp)
	req.Header.Set("X-Ingest-Signature", signature(c.secret, timestamp, body))
	resp, err := c.http.Do(req)
	if err != nil {
		return errors.New("could not reach reaction ingest endpoint")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("reaction ingest returned HTTP %d", resp.StatusCode)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	return nil
}

func restrictToLoopback(_, address string, _ syscall.RawConn) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil || !net.ParseIP(host).IsLoopback() {
		return errors.New("ingest socket address must be loopback")
	}
	return nil
}

func signature(secret []byte, timestamp string, body []byte) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(timestamp + "."))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}
