package handler

import (
	"encoding/json"
	"net/http"

	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func UserCanvasProjects(w http.ResponseWriter, r *http.Request) {
	projects, err := service.CurrentUserCanvasProjectSummaries(r.Context())
	if err != nil {
		FailError(w, err)
		return
	}
	OK(w, projects)
}

func UserCanvasProject(w http.ResponseWriter, r *http.Request, id string) {
	project, err := service.CurrentUserCanvasProject(r.Context(), id)
	if err != nil {
		FailError(w, err)
		return
	}
	OK(w, project)
}

func SaveUserCanvasProject(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil ||
		len(request.Data) == 0 {
		Fail(w, "数据内容不能为空")
		return
	}

	project, err := service.SaveCurrentUserCanvasProject(
		r.Context(),
		request.Data,
	)
	if err != nil {
		FailError(w, err)
		return
	}
	// 前端已经持有整份项目，回显只会让保存往返再传一遍大 JSON。
	OK(w, map[string]string{"id": project.ID, "updatedAt": project.UpdatedAt})
}

func SyncUserCanvasProjects(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Projects []json.RawMessage `json:"projects"`
	}
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		Fail(w, "画布项目参数无效")
		return
	}

	ids, err := service.SyncCurrentUserCanvasProjects(
		r.Context(),
		request.Projects,
	)
	if err != nil {
		FailError(w, err)
		return
	}
	OK(w, map[string][]string{"ids": ids})
}
