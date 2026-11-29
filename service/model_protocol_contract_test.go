package service

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sort"
	"strings"
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
)

func TestModelProtocolAuthContract(t *testing.T) {
	for _, protocol := range []string{"", "openai", " GEMINI ", "grok2api", "minimax", "apimart", "kie", "mimo", " AUTODL ", "ark", "unknown"} {
		request := httptest.NewRequest(http.MethodPost, "https://upstream.invalid", nil)
		request.Header.Set("Authorization", "existing authorization")
		request.Header.Set("x-goog-api-key", "existing google key")
		channel := model.ModelChannel{Protocol: protocol, APIKey: "test-key", BaseURL: "https://api.kie.ai"}
		SetModelChannelAuthHeader(request, channel)
		wantAuthorization, wantGoogle := "Bearer test-key", "existing google key"
		if protocol == " GEMINI " {
			wantAuthorization, wantGoogle = "existing authorization", "test-key"
		}
		if protocol == " AUTODL " {
			wantAuthorization = "test-key"
		}
		if request.Header.Get("Authorization") != wantAuthorization || request.Header.Get("x-goog-api-key") != wantGoogle {
			t.Errorf("%q auth changed: %v", protocol, request.Header)
		}
	}
}

func TestModelProtocolStaticDiscoveryPrecedence(t *testing.T) {
	stubProtocolAdminHTTP(t, func(*http.Request) (*http.Response, error) {
		t.Error("static model discovery performed network I/O")
		return nil, errors.New("network forbidden")
	})
	mimo := MiMoModels()
	kie := kieMarketModels()
	sort.Strings(mimo)
	sort.Strings(kie)
	tests := []struct {
		name, protocol, baseURL string
		want                    []string
	}{
		{"minimax before URL inference", "minimax", "https://xiaomimimo.com/kie.ai", []string{"MiniMax-H3", "speech-2.8-hd", "speech-2.8-turbo", "speech-2.6-hd", "speech-2.6-turbo", "speech-02-hd", "speech-02-turbo", "speech-01-hd", "speech-01-turbo"}},
		{"mimo URL before explicit kie", "kie", "https://xiaomimimo.com", mimo},
		{"mimo before kie URL", "mimo", "https://api.kie.ai", mimo},
		{"kie URL inference", "openai", "https://api.kie.ai", kie},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got, err := AdminChannelModels(nil, model.ModelChannel{Protocol: test.protocol, BaseURL: test.baseURL, APIKey: "test-key"})
			if err != nil || !reflect.DeepEqual(got.Models, test.want) {
				t.Fatalf("got %v, %v; want %v", got.Models, err, test.want)
			}
		})
	}
}

func TestModelProtocolGeminiDiscoveryContract(t *testing.T) {
	calls := 0
	stubProtocolAdminHTTP(t, func(request *http.Request) (*http.Response, error) {
		calls++
		if request.URL.Path != "/v1beta/models" || request.Header.Get("x-goog-api-key") != "test-key" || request.Header.Get("Authorization") != "" {
			t.Errorf("unexpected Gemini request: %s %v", request.URL, request.Header)
		}
		if calls == 1 {
			if request.URL.RawQuery != "" {
				t.Errorf("first page query: %s", request.URL.RawQuery)
			}
			return protocolAdminResponse(`{"models":[{"name":"models/z","supportedGenerationMethods":["generateContent"]},{"name":"models/embed-text","supportedGenerationMethods":["generateContent"]},{"name":"models/no-method"},{"name":"models/veo-a"}],"nextPageToken":"a+b x"}`), nil
		}
		if calls != 2 || request.URL.RawQuery != "pageToken=a%2Bb+x" {
			t.Errorf("unexpected continuation: %s", request.URL)
		}
		return protocolAdminResponse(`{"models":[{"name":"models/a","supportedGenerationMethods":["predictLongRunning"]},{"name":"models/z","supportedGenerationMethods":["generateContent"]},{"name":"models/imagen-b"}]}`), nil
	})
	// Gemini must win even when the URL also looks like a KIE channel.
	got, err := AdminChannelModels(nil, model.ModelChannel{Protocol: "gemini", BaseURL: "https://api.kie.ai/v1beta", APIKey: "test-key"})
	want := []string{"a", "imagen-b", "veo-a", "z"}
	if err != nil || !reflect.DeepEqual(got.Models, want) || calls != 2 {
		t.Fatalf("Gemini discovery got %v, %v, %d calls; want %v, 2 calls", got.Models, err, calls, want)
	}
}

func TestTeamorouterDiscoveryUsesVideoCatalogue(t *testing.T) {
	for _, protocol := range []string{"openai", "gemini"} {
		for _, baseURL := range []string{"https://api.teamorouter.ai/v1", "https://api.teamorouter.com/v1"} {
			protocol := protocol
			baseURL := baseURL
			t.Run(protocol+" "+baseURL, func(t *testing.T) {
				calls := 0
				stubProtocolAdminHTTP(t, func(request *http.Request) (*http.Response, error) {
					calls++
					if request.URL.Path != "/v1/models" || request.Header.Get("Authorization") != "Bearer test-key" {
						t.Errorf("unexpected catalogue request: %s %v", request.URL, request.Header)
					}
					if request.URL.Query().Get("type") == "video" {
						return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"name":"Seedance 2.0","offline":false,"constraints":{"durations":["4s","5s","15s"],"resolutions":["480p","720p","1080p","4k"],"aspect_ratios":["16:9","9:16","1:1","4:3","3:4","21:9"],"prompt_character_limit":2500,"model_type":"text-to-video","image_input":false,"video_input":false,"audio_input":false,"audio":true,"audio_configurable":true,"end_image_input":false,"reference_images":false}}},{"id":"offline-video","model_spec":{"offline":true}}]}`), nil
					}
					return protocolAdminResponse(`{"data":[{"id":"deepseek-flash"},{"id":"gpt-image-2"},{"id":"seedance-2.0"},{"id":"MiniMax-H3"}]}`), nil
				})
				got, err := AdminChannelModels(nil, model.ModelChannel{Protocol: protocol, BaseURL: baseURL, APIKey: "test-key"})
				want := []string{"deepseek-flash", "gpt-image-2", "seedance-2-0-text-to-video-basic"}
				wantSpec := model.TeamorouterVideoModelSpec{
					Name:                 "Seedance 2.0",
					Durations:            []string{"4s", "5s", "15s"},
					Resolutions:          []string{"480p", "720p", "1080p", "4k"},
					AspectRatios:         []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
					PromptCharacterLimit: 2500,
					ModelType:            "text-to-video",
					Audio:                true,
					AudioConfigurable:    true,
				}
				if err != nil || !reflect.DeepEqual(got.Models, want) || calls != 2 {
					t.Fatalf("got %v, %v, %d calls; want %v, 2 calls", got.Models, err, calls, want)
				}
				if spec, ok := got.VideoModelSpecs["seedance-2-0-text-to-video-basic"]; !ok || !reflect.DeepEqual(spec, wantSpec) {
					t.Fatalf("video spec = %#v, %v; want %#v", spec, ok, wantSpec)
				}
				if _, ok := got.VideoModelSpecs["offline-video"]; ok {
					t.Fatal("offline video model spec should be filtered")
				}
			})
		}
	}
}

func TestTeamorouterDiscoveryFillsSpecsFromCatalogue(t *testing.T) {
	calls := 0
	stubProtocolAdminHTTP(t, func(request *http.Request) (*http.Response, error) {
		calls++
		switch {
		case request.URL.Query().Get("type") == "video":
			return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"offline":false}}]}`), nil
		case request.URL.Path == "/v1/videos/catalog":
			return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"name":"Seedance 2.0","constraints":{"durations":["4s","15s"],"resolutions":["720p","4k"],"aspect_ratios":["16:9"],"audio":true,"audio_configurable":true}}}]}`), nil
		default:
			return protocolAdminResponse(`{"data":[{"id":"deepseek-flash"}]}`), nil
		}
	})
	got, err := AdminChannelModels(nil, model.ModelChannel{Protocol: "gemini", BaseURL: "https://api.teamorouter.com", APIKey: "test-key"})
	if err != nil || calls != 3 {
		t.Fatalf("got %v, %v, %d calls; want catalogue fallback in 3 calls", got.Models, err, calls)
	}
	spec := got.VideoModelSpecs["seedance-2-0-text-to-video-basic"]
	if !reflect.DeepEqual(spec.Durations, []string{"4s", "15s"}) || !reflect.DeepEqual(spec.Resolutions, []string{"720p", "4k"}) || !reflect.DeepEqual(spec.AspectRatios, []string{"16:9"}) || !spec.AudioConfigurable {
		t.Fatalf("catalogue spec = %#v", spec)
	}
}

func TestTeamorouterGeminiVideoURLUsesV1(t *testing.T) {
	for _, host := range []string{"https://api.teamorouter.ai", "https://api.teamorouter.com"} {
		for _, baseURL := range []string{host, host + "/v1", host + "/v1beta"} {
			for _, path := range []string{"/videos", "/videos/vid_1", "/videos/vid_1/content"} {
				got := BuildModelChannelURL(model.ModelChannel{Protocol: "gemini", BaseURL: baseURL}, path)
				if want := host + "/v1" + path; got != want {
					t.Errorf("BuildModelChannelURL(%q, %q) = %q, want %q", baseURL, path, got, want)
				}
			}
		}
	}
}

func TestTeamorouterGeminiImageURLKeepsV1Beta(t *testing.T) {
	const path = "/v1beta/models/gemini-nano-banana-2.1:generateContent"
	for _, host := range []string{"https://api.teamorouter.ai", "https://api.teamorouter.com"} {
		for _, baseURL := range []string{host, host + "/v1", host + "/v1beta"} {
			got := BuildModelChannelURL(model.ModelChannel{Protocol: "gemini", BaseURL: baseURL}, path)
			if want := host + path; got != want {
				t.Errorf("BuildModelChannelURL(%q, %q) = %q, want %q", baseURL, path, got, want)
			}
		}
	}
}

func TestModelProtocolConfigTestsDoNotGenerate(t *testing.T) {
	stubProtocolAdminHTTP(t, func(*http.Request) (*http.Response, error) {
		t.Error("configuration-only test performed an upstream generation")
		return nil, errors.New("network forbidden")
	})
	tests := []struct{ protocol, baseURL, model, want string }{
		{"minimax", "https://api.example/api/plan/v3", "seedance", "MiniMax-H3 是异步视频模型，请在视频创作台测试生成。"},
		{"minimax", "https://api.example/api/plan/v3", "speech-2.8-hd", "MiniMax TTS 模型配置格式已通过。后台不会执行付费语音生成，请在画布中验证实际生成。"},
		{"ark", "https://api.example/api/plan/v3", "deployment", "Agent Plan / Seedance 视频模型配置格式已通过。后台测试不会调用视频生成接口，因此未验证 API Key、套餐额度或模型权限；请在画布中使用视频生成验证。"},
		{"gemini", "https://api.example", "veo-3", "模型列表与渠道配置有效；图片、视频和语音模型未执行付费生成测试。"},
		{"gemini", "https://api.example", "gemini-image", "模型列表与渠道配置有效；图片、视频和语音模型未执行付费生成测试。"},
		{"gemini", "https://api.example", "mimo-v2.5-tts-voiceclone", "MiMo VoiceClone 需要画布连接 MP3/WAV 参考音频，后台不发送克隆样本，因此未执行上游生成测试。"},
	}
	for _, test := range tests {
		channel := model.ModelChannel{Protocol: test.protocol, BaseURL: test.baseURL, APIKey: "test-key"}
		got, err := AdminTestChannelModel(nil, channel, test.model)
		if err != nil || got != test.want {
			t.Errorf("%s/%s: got %q, %v; want %q", test.protocol, test.model, got, err, test.want)
		}
	}
}

func TestModelProtocolGenerationTestPrecedence(t *testing.T) {
	tests := []struct {
		name, protocol, model, path, authorization, googleKey, response string
	}{
		{"GLM before Gemini", "gemini", "glm-tts", "/audio/speech", "Bearer test-key", "", "audio"},
		{"MiMo before Gemini", "gemini", "mimo-v2.5-tts", "/chat/completions", "Bearer test-key", "", `{"choices":[{"message":{"audio":{"data":"AAAA"}}}]}`},
		{"Gemini text", "gemini", "gemini-text", "/v1beta/models/gemini-text:generateContent", "", "test-key", `{"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}`},
		{"compatible text", "openai", "text-model", "/v1/chat/completions", "Bearer test-key", "", `{"choices":[{"message":{"content":"ok"}}]}`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			calls := 0
			stubProtocolAdminHTTP(t, func(request *http.Request) (*http.Response, error) {
				calls++
				if request.URL.Path != test.path || request.Header.Get("Authorization") != test.authorization || request.Header.Get("x-goog-api-key") != test.googleKey {
					t.Errorf("generation test route changed: %s %v", request.URL, request.Header)
				}
				return protocolAdminResponse(test.response), nil
			})
			got, err := AdminTestChannelModel(nil, model.ModelChannel{Protocol: test.protocol, BaseURL: "https://upstream.invalid", APIKey: "test-key"}, test.model)
			if calls != 1 {
				t.Fatalf("got %q, %v, %d calls", got, err, calls)
			}
			if err != nil || got != "ok" {
				t.Fatalf("got %q, %v; want ok", got, err)
			}
		})
	}
}

type protocolAdminTransport func(*http.Request) (*http.Response, error)

func (transport protocolAdminTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport(request)
}

func stubProtocolAdminHTTP(t *testing.T, transport protocolAdminTransport) {
	t.Helper()
	previous := adminModelHTTPClient
	adminModelHTTPClient = &http.Client{Transport: transport}
	t.Cleanup(func() { adminModelHTTPClient = previous })
}

func protocolAdminResponse(body string) *http.Response {
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: io.NopCloser(strings.NewReader(body))}
}
