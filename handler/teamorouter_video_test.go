package handler

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func teamorouterChannels() []model.ModelChannel {
	return []model.ModelChannel{
		{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://api.teamorouter.ai", APIKey: "sk-teamo"},
		{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://api.teamorouter.com", APIKey: "sk-teamo"},
	}
}

func TestTeamorouterVideoUsesOpenAIVideosPath(t *testing.T) {
	google := model.ModelChannel{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://generativelanguage.googleapis.com", APIKey: "k"}
	for _, teamo := range teamorouterChannels() {
		for _, path := range []string{"/videos", "/videos/vid_1", "/videos/vid_1/content"} {
			if got := resolveAIProxyPath(teamo, "seedance-2-0-mini-text-to-video-basic", path); got != path {
				t.Fatalf("%s video path %q rewritten to %q, want unchanged OpenAI-Videos path", teamo.BaseURL, path, got)
			}
		}
		if got := resolveAIProxyPath(teamo, "gemini-3.1-flash-image", "/images/generations"); !strings.Contains(got, "generateContent") {
			t.Fatalf("%s image path = %q, want gemini generateContent", teamo.BaseURL, got)
		}
	}
	if got := resolveAIProxyPath(google, "veo-3.1-generate", "/videos"); !strings.Contains(got, "predictLongRunning") {
		t.Fatalf("google video path = %q, want gemini predictLongRunning", got)
	}
}

func TestTeamorouterVideoPrepareKeepsBody(t *testing.T) {
	body := `{"model":"seedance-2-0-mini-text-to-video-basic","prompt":"p","seconds":"5","size":"1280x720"}`
	for _, channel := range teamorouterChannels() {
		input := aiProtocolRequest{mode: aiProtocolVideoRequest, channel: channel, body: []byte(body), contentType: "application/json", endpoint: "/videos", modelName: "seedance-2-0-mini-text-to-video-basic"}
		out, id, err := prepareAIProtocolRequest(input)
		if err != nil {
			t.Fatalf("%s prepare err: %v", channel.BaseURL, err)
		}
		if id != "model:teamorouter-video" {
			t.Fatalf("%s prepared by %q, want model:teamorouter-video", channel.BaseURL, id)
		}
		if string(out.body) != body {
			t.Fatalf("%s teamo video body mutated: %s", channel.BaseURL, out.body)
		}
	}
}

func TestTeamorouterVideoResponsePassthrough(t *testing.T) {
	payload := []byte(`{"id":"v","object":"video","status":"completed"}`)
	for _, channel := range teamorouterChannels() {
		got := transformAIProtocolVideoPayload(payload, nil, channel, "m", true)
		if string(got) != string(payload) {
			t.Fatalf("%s teamo video response transformed: %s", channel.BaseURL, got)
		}
	}
}

func TestVideoConversationListPathForwardsCursor(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/v1/videos/conversations?model=m&limit=50&cursor=abc&other=1", nil)
	if got, want := videoConversationListPath(request), "/videos/conversations?cursor=abc&limit=50"; got != want {
		t.Fatalf("videoConversationListPath = %q, want %q", got, want)
	}
}

func TestVideoListProxyPathForwardsCursorParams(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/v1/videos?model=m&limit=20&order=asc&after=last-1&other=1", nil)
	if got, want := videoListProxyPath(request), "/videos?after=last-1&limit=20&order=asc"; got != want {
		t.Fatalf("videoListProxyPath = %q, want %q", got, want)
	}
}

func TestVideoContentProxyPathForwardsVariant(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/v1/videos/v1/content?variant=video", nil)
	if got, want := videoContentProxyPath(request, "v1"), "/videos/v1/content?variant=video"; got != want {
		t.Fatalf("videoContentProxyPath = %q, want %q", got, want)
	}
}

func TestVideoProxyRequestHeadersForwardIdempotencyKey(t *testing.T) {
	source := httptest.NewRequest("POST", "https://local.invalid/api/v1/videos", nil)
	source.Header.Set("Content-Type", "application/json")
	source.Header.Set("Idempotency-Key", "teamorouter-key-1")
	target := httptest.NewRequest("POST", "https://api.teamorouter.com/v1/videos", nil)
	copyVideoRequestHeaders(source, target)
	if got := target.Header.Get("Idempotency-Key"); got != "teamorouter-key-1" {
		t.Fatalf("Idempotency-Key = %q", got)
	}
	if got := target.Header.Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q", got)
	}
}

func TestTeamorouterVideoProxyPreservesUpstreamErrors(t *testing.T) {
	for _, channel := range teamorouterChannels() {
		for _, endpoint := range []string{"/videos", "/videos/quote", "/videos/v1/request", "/videos/v1/content?variant=video", "/videos/conversations"} {
			if !isTeamorouterVideoProxy(channel, endpoint) {
				t.Fatalf("%s endpoint %q should preserve upstream status", channel.BaseURL, endpoint)
			}
		}
		if isTeamorouterVideoProxy(channel, "/images/generations") {
			t.Fatalf("%s image endpoint should not preserve video status", channel.BaseURL)
		}
	}
	google := model.ModelChannel{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://generativelanguage.googleapis.com", APIKey: "k"}
	if isTeamorouterVideoProxy(google, "/videos") {
		t.Fatal("google channel should not use teamorouter status passthrough")
	}
}

func TestPayloadHasNeedsConsent(t *testing.T) {
	for _, payload := range []string{
		`{"needs_consent":{}}`,
		`{"data":{"needs_consent":{}}}`,
		`{"status":"needs_consent"}`,
		`{"error":{"code":"needs_consent","message":"confirm"}}`,
	} {
		if !payloadHasNeedsConsent([]byte(payload)) {
			t.Fatalf("payload %s should be treated as needs_consent", payload)
		}
	}
	for _, payload := range []string{`{"error":{"code":"invalid_request"}}`, `{"status":"queued"}`, ``} {
		if payloadHasNeedsConsent([]byte(payload)) {
			t.Fatalf("payload %s should not be treated as needs_consent", payload)
		}
	}
}

func TestWriteUpstreamResponseForwardsStatusAndRetryAfter(t *testing.T) {
	recorder := httptest.NewRecorder()
	header := http.Header{}
	header.Set("Content-Type", "application/json")
	header.Set("Retry-After", "5")
	writeUpstreamResponse(recorder, http.StatusTooManyRequests, header, []byte(`{"error":{"code":"rate_limited"}}`))
	if recorder.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", recorder.Code)
	}
	if got := recorder.Header().Get("Retry-After"); got != "5" {
		t.Fatalf("Retry-After = %q, want 5", got)
	}
	if got := recorder.Header().Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q", got)
	}
	if !strings.Contains(recorder.Body.String(), "rate_limited") {
		t.Fatalf("body = %s", recorder.Body.String())
	}
}
