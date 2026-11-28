package repository

import (
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
)

func TestListUserCanvasProjectMetasSkipsDeletedAndProjectData(t *testing.T) {
	setupVideoTaskDB(t)
	db, err := DB()
	if err != nil {
		t.Fatal(err)
	}
	rows := []model.CanvasProject{
		{UserID: "canvas-meta-user", ID: "active", ProjectData: `{"id":"active","nodes":[]}`, CreatedAt: "2026-11-28T00:00:00Z", UpdatedAt: "2026-11-28T01:00:00Z"},
		{UserID: "canvas-meta-user", ID: "deleted", ProjectData: `{}`, CreatedAt: "2026-11-28T00:00:00Z", UpdatedAt: "2026-11-28T02:00:00Z", DeletedAt: "2026-11-28T03:00:00Z"},
		{UserID: "canvas-meta-other", ID: "other", ProjectData: `{}`, CreatedAt: "2026-11-28T00:00:00Z", UpdatedAt: "2026-11-28T04:00:00Z"},
	}
	for _, row := range rows {
		if err := db.Create(&row).Error; err != nil {
			t.Fatal(err)
		}
	}

	metas, err := ListUserCanvasProjectMetas("canvas-meta-user")
	if err != nil {
		t.Fatal(err)
	}
	if len(metas) != 1 || metas[0].ID != "active" || metas[0].UpdatedAt != "2026-11-28T01:00:00Z" {
		t.Fatalf("metas = %+v", metas)
	}

	data, found, err := GetUserCanvasProjectData("canvas-meta-user", "active")
	if err != nil || !found || data != `{"id":"active","nodes":[]}` {
		t.Fatalf("project data = %q, found=%v, err=%v", data, found, err)
	}
	if _, found, err := GetUserCanvasProjectData("canvas-meta-user", "deleted"); err != nil || found {
		t.Fatalf("deleted project should not be found: found=%v err=%v", found, err)
	}
}
