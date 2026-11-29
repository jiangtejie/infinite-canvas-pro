package router

import (
	"net/http"
	"testing"
)

func TestScriptProjectRoutesAreRegistered(t *testing.T) {
	routes := New().Routes()
	expected := [][2]string{
		{http.MethodGet, "/api/v1/script/projects"},
		{http.MethodPost, "/api/v1/script/projects"},
		{http.MethodGet, "/api/v1/script/projects/:id"},
		{http.MethodPost, "/api/v1/script/projects/:id/changes"},
		{http.MethodDelete, "/api/v1/script/projects/:id"},
		{http.MethodGet, "/api/v1/script/projects/:id/versions"},
		{http.MethodPost, "/api/v1/script/projects/:id/versions"},
		{http.MethodGet, "/api/v1/script/projects/:id/versions/:versionId"},
		{http.MethodPost, "/api/v1/script/projects/:id/versions/:versionId/restore"},
		{http.MethodDelete, "/api/v1/script/projects/:id/versions/:versionId"},
	}
	registered := make(map[string]bool, len(routes))
	for _, route := range routes {
		registered[route.Method+" "+route.Path] = true
	}
	for _, route := range expected {
		if !registered[route[0]+" "+route[1]] {
			t.Errorf("missing route %s %s", route[0], route[1])
		}
	}
}

func TestTeamorouterVideoRoutesRegistered(t *testing.T) {
	registered := make(map[string]bool)
	for _, route := range New().Routes() {
		registered[route.Method+" "+route.Path] = true
	}
	expected := [][2]string{
		{http.MethodPost, "/api/v1/videos"},
		{http.MethodGet, "/api/v1/videos"},
		{http.MethodGet, "/api/v1/videos/:id"},
		{http.MethodGet, "/api/v1/videos/:id/content"},
		{http.MethodGet, "/api/v1/videos/:id/request"},
		{http.MethodDelete, "/api/v1/videos/:id"},
		{http.MethodPost, "/api/v1/videos/quote"},
		{http.MethodGet, "/api/v1/videos/conversations"},
		{http.MethodPost, "/api/v1/videos/conversations"},
		{http.MethodPatch, "/api/v1/videos/conversations/:id"},
		{http.MethodDelete, "/api/v1/videos/conversations/:id"},
	}
	for _, route := range expected {
		if !registered[route[0]+" "+route[1]] {
			t.Errorf("missing route %s %s", route[0], route[1])
		}
	}
}
