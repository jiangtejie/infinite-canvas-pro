package service

import (
	"errors"
	"net/http"
	"reflect"
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
)

func TestBuildMidjourneyChannelURL(t *testing.T) {
	channel := model.ModelChannel{Protocol: "midjourney", BaseURL: "https://api.teamorouter.ai"}
	if got := BuildMidjourneyChannelURL(channel, "/mj/submit/imagine"); got != "https://api.teamorouter.ai/mj/submit/imagine" {
		t.Fatalf("url = %s", got)
	}
	channel.BaseURL = "https://api.teamorouter.ai/v1"
	if got := BuildMidjourneyChannelURL(channel, "/mj/task/1/fetch"); got != "https://api.teamorouter.ai/mj/task/1/fetch" {
		t.Fatalf("url with /v1 = %s", got)
	}
}

func TestIsMidjourneyChannel(t *testing.T) {
	if !IsMidjourneyChannel(model.ModelChannel{Protocol: "MidJourney"}) {
		t.Fatal("protocol should match case-insensitively")
	}
	if IsMidjourneyChannel(model.ModelChannel{Protocol: "openai"}) {
		t.Fatal("openai must not match")
	}
}

func TestMidjourneyModels(t *testing.T) {
	models := MidjourneyModels()
	if len(models) != 1 || models[0] != "mj_imagine" {
		t.Fatalf("models = %#v", models)
	}
}

func TestTeamorouterMidjourneyURLUsesRootPath(t *testing.T) {
	for _, host := range []string{"https://api.teamorouter.ai", "https://api.teamorouter.com"} {
		for _, baseURL := range []string{host, host + "/v1"} {
			for _, protocol := range []string{"midjourney", " MidJourney "} {
				for _, path := range []string{"/mj/submit/imagine", "/mj/task/1/fetch"} {
					channel := model.ModelChannel{Protocol: protocol, BaseURL: baseURL}
					if got, want := BuildModelChannelURL(channel, path), host+path; got != want {
						t.Errorf("BuildModelChannelURL(%q, %q, %q) = %q, want %q", protocol, baseURL, path, got, want)
					}
				}
			}
		}
	}
}

func TestTeamorouterMidjourneyDiscoveryUsesImagineModel(t *testing.T) {
	stubProtocolAdminHTTP(t, func(*http.Request) (*http.Response, error) {
		t.Error("Midjourney model discovery requested the general model catalogue")
		return nil, errors.New("network forbidden")
	})
	for _, baseURL := range []string{"https://api.teamorouter.ai/v1", "https://api.teamorouter.com"} {
		channel := model.ModelChannel{Protocol: " MidJourney ", BaseURL: baseURL, APIKey: "test-key"}
		got, err := AdminChannelModels(nil, channel)
		if err != nil || !reflect.DeepEqual(got.Models, []string{"mj_imagine"}) || len(got.VideoModelSpecs) != 0 {
			t.Errorf("AdminChannelModels(%q) = %#v, %v", baseURL, got, err)
		}
		models, err := fetchAdminChannelModels(channel)
		if err != nil || !reflect.DeepEqual(models, []string{"mj_imagine"}) {
			t.Errorf("fetchAdminChannelModels(%q) = %v, %v", baseURL, models, err)
		}
	}
}
