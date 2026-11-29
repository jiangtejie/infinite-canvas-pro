package handler

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func AIVideosList(w http.ResponseWriter, r *http.Request) {
	if strings.TrimSpace(r.URL.Query().Get("model")) == "" {
		Fail(w, "缺少模型名称")
		return
	}
	proxyAIGetRequest(w, r, videoListProxyPath(r))
}

func videoListProxyPath(r *http.Request) string {
	values := url.Values{}
	for _, key := range []string{"limit", "order", "after"} {
		if value := strings.TrimSpace(r.URL.Query().Get(key)); value != "" {
			values.Set(key, value)
		}
	}
	if encoded := values.Encode(); encoded != "" {
		return "/videos?" + encoded
	}
	return "/videos"
}

func AIVideoRequest(w http.ResponseWriter, r *http.Request, id string) {
	proxyAIGetRequest(w, r, "/videos/"+url.PathEscape(id)+"/request")
}

func AIVideoDelete(w http.ResponseWriter, r *http.Request, id string) {
	startedAt := time.Now()
	user, ok := service.UserFromContext(r.Context())
	if !ok {
		Fail(w, "未登录或权限不足")
		return
	}
	modelName := strings.TrimSpace(r.URL.Query().Get("model"))
	if modelName == "" {
		Fail(w, "缺少模型名称")
		return
	}
	channel, _, err := selectAIRequestChannel(user, modelName, r.Header.Get("X-Model-Channel-ID"), r.Header.Get(userModelChannelHeader), true)
	if err != nil {
		failAIChannelSelect(w, err, "AI 接口请求失败")
		return
	}
	upstreamPath := resolveAIProxyPath(channel, modelName, "/videos/"+url.PathEscape(id))
	request, err := http.NewRequestWithContext(r.Context(), http.MethodDelete, service.BuildModelChannelURL(channel, upstreamPath), nil)
	if err != nil {
		Fail(w, "AI 接口请求失败")
		return
	}
	service.SetModelChannelAuthHeader(request, channel)
	copyAIResponse(w, request, channel, aiLogContext{
		StartedAt:       startedAt,
		Endpoint:        "/videos/delete",
		Method:          http.MethodDelete,
		Model:           modelName,
		Channel:         channel,
		UserID:          user.ID,
		UserDisplayName: firstNonEmpty(user.DisplayName, user.Username),
	}, nil)
}

func videoContentProxyPath(r *http.Request, id string) string {
	path := "/videos/" + url.PathEscape(id) + "/content"
	if variant := strings.TrimSpace(r.URL.Query().Get("variant")); variant != "" {
		return path + "?variant=" + url.QueryEscape(variant)
	}
	return path
}
