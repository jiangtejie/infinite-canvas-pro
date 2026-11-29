package handler

import (
	"bytes"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func AIVideoConversations(w http.ResponseWriter, r *http.Request) {
	if strings.TrimSpace(r.URL.Query().Get("model")) == "" {
		Fail(w, "缺少模型名称")
		return
	}
	switch r.Method {
	case http.MethodGet:
		proxyAIVideoExtension(w, r, http.MethodGet, videoConversationListPath(r), nil, "")
	case http.MethodPost:
		body, contentType, _, err := readAIRequest(r)
		if err != nil {
			Fail(w, "AI 接口请求失败")
			return
		}
		proxyAIVideoExtension(w, r, http.MethodPost, "/videos/conversations", body, contentType)
	default:
		Fail(w, "不支持的请求方法")
	}
}

func AIVideoConversation(w http.ResponseWriter, r *http.Request, id string) {
	if strings.TrimSpace(r.URL.Query().Get("model")) == "" {
		Fail(w, "缺少模型名称")
		return
	}
	path := "/videos/conversations/" + url.PathEscape(id)
	switch r.Method {
	case http.MethodPatch:
		body, contentType, _, err := readAIRequest(r)
		if err != nil {
			Fail(w, "AI 接口请求失败")
			return
		}
		proxyAIVideoExtension(w, r, http.MethodPatch, path, body, contentType)
	case http.MethodDelete:
		proxyAIVideoExtension(w, r, http.MethodDelete, path, nil, "")
	default:
		Fail(w, "不支持的请求方法")
	}
}

func videoConversationListPath(r *http.Request) string {
	values := url.Values{}
	for _, key := range []string{"limit", "cursor"} {
		if value := strings.TrimSpace(r.URL.Query().Get(key)); value != "" {
			values.Set(key, value)
		}
	}
	if encoded := values.Encode(); encoded != "" {
		return "/videos/conversations?" + encoded
	}
	return "/videos/conversations"
}

func proxyAIVideoExtension(w http.ResponseWriter, r *http.Request, method, path string, body []byte, contentType string) {
	startedAt := time.Now()
	user, ok := service.UserFromContext(r.Context())
	if !ok {
		Fail(w, "未登录或权限不足")
		return
	}
	modelName := strings.TrimSpace(r.URL.Query().Get("model"))
	channel, _, err := selectAIRequestChannel(user, modelName, r.Header.Get("X-Model-Channel-ID"), r.Header.Get(userModelChannelHeader), true)
	if err != nil {
		failAIChannelSelect(w, err, "AI 接口请求失败")
		return
	}
	upstreamPath := resolveAIProxyPath(channel, modelName, path)
	request, err := http.NewRequestWithContext(r.Context(), method, service.BuildModelChannelURL(channel, upstreamPath), bytes.NewReader(body))
	if err != nil {
		Fail(w, "AI 接口请求失败")
		return
	}
	service.SetModelChannelAuthHeader(request, channel)
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	copyAIResponse(w, request, channel, aiLogContext{
		StartedAt:       startedAt,
		Endpoint:        "/videos/conversations",
		Method:          method,
		Model:           modelName,
		Channel:         channel,
		UserID:          user.ID,
		UserDisplayName: firstNonEmpty(user.DisplayName, user.Username),
	}, nil)
}
