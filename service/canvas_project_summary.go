package service

import (
	"context"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"sync"

	"github.com/jiangtejie/infinite-canvas-pro/repository"
)

// CanvasProjectSummary 画布列表摘要：只带卡片需要的统计与预览，不传 nodes/chatSessions。
type CanvasProjectSummary struct {
	ID              string                     `json:"id"`
	Title           string                     `json:"title"`
	CreatedAt       string                     `json:"createdAt"`
	UpdatedAt       string                     `json:"updatedAt"`
	Domain          string                     `json:"domain,omitempty"`
	NodeCount       int                        `json:"nodeCount"`
	ConnectionCount int                        `json:"connectionCount"`
	Previews        []CanvasProjectPreview     `json:"previews,omitempty"`
	Film            *CanvasProjectFilmSummary  `json:"film,omitempty"`
	Comic           *CanvasProjectComicSummary `json:"comic,omitempty"`
	StorageKeys     []string                   `json:"storageKeys,omitempty"`
}

type CanvasProjectPreview struct {
	NodeID     string `json:"nodeId"`
	NodeType   string `json:"nodeType"`
	Title      string `json:"title,omitempty"`
	Content    string `json:"content,omitempty"`
	StorageKey string `json:"storageKey,omitempty"`
}

type CanvasProjectFilmSummary struct {
	Scenes int `json:"scenes"`
	Shots  int `json:"shots"`
	Videos int `json:"videos"`
}

type CanvasProjectComicSummary struct {
	Pages    int    `json:"pages"`
	Composed int    `json:"composed"`
	Missing  int    `json:"missing"`
	Stage    string `json:"stage"`
}

const canvasSummaryCacheLimit = 1000

var canvasSummaryCache = struct {
	sync.Mutex
	items map[string]CanvasProjectSummary
}{items: map[string]CanvasProjectSummary{}}

func CurrentUserCanvasProjectSummaries(ctx context.Context) ([]CanvasProjectSummary, error) {
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" {
		return nil, errors.New("请先登录")
	}
	metas, err := repository.ListUserCanvasProjectMetas(user.ID)
	if err != nil {
		return nil, err
	}
	summaries := make([]CanvasProjectSummary, 0, len(metas))
	for _, meta := range metas {
		summaries = append(summaries, cachedCanvasProjectSummary(user.ID, meta))
	}
	return summaries, nil
}

func CurrentUserCanvasProject(ctx context.Context, id string) (json.RawMessage, error) {
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" {
		return nil, errors.New("请先登录")
	}
	data, found, err := repository.GetUserCanvasProjectData(user.ID, strings.TrimSpace(id))
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, errors.New("画布不存在")
	}
	return json.RawMessage(data), nil
}

func cachedCanvasProjectSummary(userID string, meta repository.CanvasProjectMeta) CanvasProjectSummary {
	cacheKey := userID + "\x00" + meta.ID + "\x00" + meta.UpdatedAt
	canvasSummaryCache.Lock()
	cached, ok := canvasSummaryCache.items[cacheKey]
	canvasSummaryCache.Unlock()
	if ok {
		return cached
	}
	data, found, err := repository.GetUserCanvasProjectData(userID, meta.ID)
	if err != nil || !found {
		return CanvasProjectSummary{ID: meta.ID, UpdatedAt: meta.UpdatedAt}
	}
	summary := buildCanvasProjectSummary(meta.ID, meta.UpdatedAt, data)
	canvasSummaryCache.Lock()
	if len(canvasSummaryCache.items) >= canvasSummaryCacheLimit {
		canvasSummaryCache.items = map[string]CanvasProjectSummary{}
	}
	canvasSummaryCache.items[cacheKey] = summary
	canvasSummaryCache.Unlock()
	return summary
}

type canvasSummaryNode struct {
	ID       string
	Type     string
	Title    string
	Metadata map[string]any
}

func buildCanvasProjectSummary(projectID string, updatedAt string, data string) CanvasProjectSummary {
	summary := CanvasProjectSummary{ID: projectID, UpdatedAt: updatedAt}
	var root map[string]any
	if json.Unmarshal([]byte(data), &root) != nil {
		return summary
	}
	summary.ID = summaryFirst(projectID, summaryString(root, "id"))
	summary.Title = summaryString(root, "title")
	summary.CreatedAt = summaryString(root, "createdAt")
	summary.UpdatedAt = summaryFirst(updatedAt, summaryString(root, "updatedAt"))
	summary.Domain = summaryString(root, "domain")

	nodes := summaryList(root, "nodes")
	summary.NodeCount = len(nodes)
	summary.ConnectionCount = len(summaryList(root, "connections"))
	parsed := make([]canvasSummaryNode, 0, len(nodes))
	for _, raw := range nodes {
		node, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		parsed = append(parsed, canvasSummaryNode{
			ID: summaryString(node, "id"), Type: summaryString(node, "type"),
			Title: summaryString(node, "title"), Metadata: summaryMap(node, "metadata"),
		})
	}

	switch summary.Domain {
	case "film":
		film := &CanvasProjectFilmSummary{}
		for _, node := range parsed {
			switch node.Type {
			case "filmScene":
				film.Scenes++
			case "filmShot":
				film.Shots++
				shot := summaryMap(node.Metadata, "filmShot")
				if summaryString(shot, "videoUrl") != "" || summaryString(shot, "videoStorageKey") != "" {
					film.Videos++
				}
			}
		}
		summary.Film = film
	case "comic":
		summary.Comic, summary.Previews = comicCanvasProjectSummary(root, parsed)
	default:
		summary.Previews = generalCanvasPreviews(parsed)
	}
	summary.StorageKeys = collectCanvasStorageKeys(root)
	return summary
}

func comicCanvasProjectSummary(root map[string]any, nodes []canvasSummaryNode) (*CanvasProjectComicSummary, []CanvasProjectPreview) {
	comicMeta := summaryMap(root, "comic")
	comic := &CanvasProjectComicSummary{Stage: summaryFirst(summaryString(comicMeta, "stage"), "concept")}
	bookNodeID := summaryString(comicMeta, "bookNodeId")
	byID := make(map[string]canvasSummaryNode, len(nodes))
	for _, node := range nodes {
		byID[node.ID] = node
	}
	var pageNodeIDs []string
	coverNodeID := ""
	if book, ok := byID[bookNodeID]; ok && book.Type == "comic" {
		bookMeta := summaryMap(book.Metadata, "comicBook")
		coverNodeID = summaryString(bookMeta, "coverNodeId")
		for _, raw := range summaryList(bookMeta, "pageNodeIds") {
			if id, ok := raw.(string); ok && id != "" {
				pageNodeIDs = append(pageNodeIDs, id)
			}
		}
	}
	comic.Pages = len(pageNodeIDs)
	valid := make([]canvasSummaryNode, 0, len(pageNodeIDs))
	for _, id := range pageNodeIDs {
		node, ok := byID[id]
		if !ok || (node.Type != "comicPage" && !(node.Type == "image" && summaryString(node.Metadata, "content") != "")) {
			comic.Missing++
			continue
		}
		valid = append(valid, node)
		if node.Type == "comicPage" && summaryMap(summaryMap(node.Metadata, "comicPage"), "pageImage") != nil {
			comic.Composed++
		}
	}
	return comic, comicCanvasPreviews(valid, coverNodeID)
}

func comicCanvasPreviews(pages []canvasSummaryNode, coverNodeID string) []CanvasProjectPreview {
	ordered := pages
	for index, node := range pages {
		if node.ID != coverNodeID || index == 0 {
			continue
		}
		ordered = make([]canvasSummaryNode, 0, len(pages))
		ordered = append(ordered, node)
		ordered = append(ordered, pages[:index]...)
		ordered = append(ordered, pages[index+1:]...)
		break
	}
	previews := make([]CanvasProjectPreview, 0, 3)
	for _, node := range ordered {
		if len(previews) >= 3 {
			break
		}
		preview := CanvasProjectPreview{NodeID: node.ID, NodeType: node.Type, Title: node.Title}
		if node.Type == "comicPage" {
			pageImage := summaryMap(summaryMap(node.Metadata, "comicPage"), "pageImage")
			preview.Content = summaryString(pageImage, "url")
			preview.StorageKey = summaryString(pageImage, "storageKey")
		} else {
			preview.Content = summaryString(node.Metadata, "content")
			preview.StorageKey = summaryString(node.Metadata, "storageKey")
		}
		previews = append(previews, preview)
	}
	return previews
}

func generalCanvasPreviews(nodes []canvasSummaryNode) []CanvasProjectPreview {
	previews := make([]CanvasProjectPreview, 0, 3)
	for _, node := range nodes {
		if len(previews) >= 3 {
			break
		}
		preview := CanvasProjectPreview{NodeID: node.ID, NodeType: node.Type, Title: node.Title}
		switch node.Type {
		case "image":
			preview.Content = summaryString(node.Metadata, "content")
			preview.StorageKey = summaryString(node.Metadata, "storageKey")
		case "filmShot":
			shot := summaryMap(node.Metadata, "filmShot")
			preview.Content = summaryString(shot, "imageUrl")
			preview.StorageKey = summaryString(shot, "storageKey")
		case "comicPage":
			pageImage := summaryMap(summaryMap(node.Metadata, "comicPage"), "pageImage")
			preview.Content = summaryString(pageImage, "url")
			preview.StorageKey = summaryString(pageImage, "storageKey")
		default:
			continue
		}
		if preview.Content == "" && preview.StorageKey == "" {
			continue
		}
		previews = append(previews, preview)
	}
	return previews
}

func collectCanvasStorageKeys(root map[string]any) []string {
	keys := map[string]struct{}{}
	var walk func(value any)
	walk = func(value any) {
		switch item := value.(type) {
		case map[string]any:
			if key, ok := item["storageKey"].(string); ok && key != "" {
				keys[key] = struct{}{}
			}
			for _, child := range item {
				walk(child)
			}
		case []any:
			for _, child := range item {
				walk(child)
			}
		}
	}
	walk(root)
	result := make([]string, 0, len(keys))
	for key := range keys {
		result = append(result, key)
	}
	sort.Strings(result)
	return result
}

func summaryString(source map[string]any, key string) string {
	value, _ := source[key].(string)
	return value
}

func summaryMap(source map[string]any, key string) map[string]any {
	value, _ := source[key].(map[string]any)
	return value
}

func summaryList(source map[string]any, key string) []any {
	value, _ := source[key].([]any)
	return value
}

func summaryFirst(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}
