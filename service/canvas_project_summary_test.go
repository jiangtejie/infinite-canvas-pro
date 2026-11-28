package service

import (
	"testing"
)

func TestBuildCanvasProjectSummaryPreviewsAndStats(t *testing.T) {
	data := `{
		"id": "p1",
		"title": "测试画布",
		"createdAt": "2026-11-28T00:00:00Z",
		"updatedAt": "2026-11-28T01:00:00Z",
		"nodes": [
			{"id": "img1", "type": "image", "title": "图一", "metadata": {"content": "https://cdn.example.com/a.png", "storageKey": "server:s1"}},
			{"id": "img2", "type": "image", "metadata": {"content": "https://cdn.example.com/b.png", "storageKey": "image:i2"}},
			{"id": "shot1", "type": "filmShot", "metadata": {"filmShot": {"imageUrl": "https://cdn.example.com/shot.png", "storageKey": "server:shot", "videoUrl": "https://cdn.example.com/shot.mp4"}}}
		],
		"connections": [{"id": "c1"}, {"id": "c2"}]
	}`
	summary := buildCanvasProjectSummary("p1", "2026-11-28T01:00:00Z", data)
	if summary.Title != "测试画布" || summary.NodeCount != 3 || summary.ConnectionCount != 2 {
		t.Fatalf("unexpected summary: %+v", summary)
	}
	if len(summary.Previews) != 3 {
		t.Fatalf("previews = %+v", summary.Previews)
	}
	if summary.Previews[2].Content != "https://cdn.example.com/shot.png" || summary.Previews[2].StorageKey != "server:shot" {
		t.Fatalf("film shot preview = %+v", summary.Previews[2])
	}
	wantKeys := []string{"image:i2", "server:s1", "server:shot"}
	if len(summary.StorageKeys) != len(wantKeys) {
		t.Fatalf("storage keys = %v", summary.StorageKeys)
	}
	for index, key := range wantKeys {
		if summary.StorageKeys[index] != key {
			t.Fatalf("storage keys = %v", summary.StorageKeys)
		}
	}
	if summary.Film != nil || summary.Comic != nil {
		t.Fatalf("general canvas should not carry film/comic stats: %+v", summary)
	}
}

func TestBuildCanvasProjectSummaryFilmCounts(t *testing.T) {
	data := `{
		"id": "f1", "title": "影视", "domain": "film",
		"nodes": [
			{"id": "s1", "type": "filmScene"},
			{"id": "s2", "type": "filmScene"},
			{"id": "shot1", "type": "filmShot", "metadata": {"filmShot": {"videoUrl": "https://cdn.example.com/1.mp4"}}},
			{"id": "shot2", "type": "filmShot", "metadata": {"filmShot": {"videoStorageKey": "server:v2"}}},
			{"id": "shot3", "type": "filmShot"}
		]
	}`
	summary := buildCanvasProjectSummary("f1", "2026-11-28T01:00:00Z", data)
	if summary.Film == nil || summary.Film.Scenes != 2 || summary.Film.Shots != 3 || summary.Film.Videos != 2 {
		t.Fatalf("film summary = %+v", summary.Film)
	}
}

func TestBuildCanvasProjectSummaryComicPages(t *testing.T) {
	data := `{
		"id": "c1", "title": "漫画", "domain": "comic",
		"comic": {"bookNodeId": "book1", "stage": "script"},
		"nodes": [
			{"id": "book1", "type": "comic", "metadata": {"comicBook": {"pageNodeIds": ["page1", "page2", "missing"], "coverNodeId": "page2"}}},
			{"id": "page1", "type": "comicPage", "metadata": {"comicPage": {"pageImage": {"url": "https://cdn.example.com/1.png", "storageKey": "server:c1"}}}},
			{"id": "page2", "type": "comicPage", "metadata": {"comicPage": {}}}
		]
	}`
	summary := buildCanvasProjectSummary("c1", "2026-11-28T01:00:00Z", data)
	if summary.Comic == nil {
		t.Fatal("comic summary is missing")
	}
	if summary.Comic.Pages != 3 || summary.Comic.Missing != 1 || summary.Comic.Composed != 1 || summary.Comic.Stage != "script" {
		t.Fatalf("comic summary = %+v", summary.Comic)
	}
	if len(summary.Previews) != 2 || summary.Previews[0].NodeID != "page2" || summary.Previews[1].NodeID != "page1" {
		t.Fatalf("comic previews should put cover first: %+v", summary.Previews)
	}
}
