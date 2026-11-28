package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jiangtejie/infinite-canvas-pro/model"
	"github.com/jiangtejie/infinite-canvas-pro/repository"
	"github.com/robfig/cron/v3"
	"gorm.io/gorm"
)

const maxStorageObjectKeyLength = 191

func validateStorageObjectKey(objectKey string) error {
	if utf8.RuneCountInString(objectKey) > maxStorageObjectKeyLength {
		return errors.New("对象路径过长，请缩短存储路径前缀")
	}
	return nil
}

// UploadedStorageObject 上传存储对象返回结果。
type UploadedStorageObject struct {
	ID         string `json:"id"`
	URL        string `json:"url"`
	StorageKey string `json:"storageKey"`
	Bytes      int64  `json:"bytes"`
	MimeType   string `json:"mimeType"`
}

type DirectStorageObjectInput struct {
	Provider  StorageObjectProviderInput `json:"provider"`
	ObjectKey string                     `json:"objectKey"`
	MimeType  string                     `json:"mimeType"`
	Bytes     int64                      `json:"bytes"`
}

// DownloadedStorageObject 下载存储对象结果。
type DownloadedStorageObject struct {
	Object        model.StorageObject
	Stream        io.ReadCloser
	StatusCode    int
	ContentLength int64
	ContentRange  string
	AcceptRanges  bool
}

type storageObjectStream struct {
	Body          io.ReadCloser
	StatusCode    int
	ContentLength int64
	ContentRange  string
	AcceptRanges  bool
}

// StorageCapacityResult 存储容量统计结果。
type StorageCapacityResult struct {
	Bytes        int64  `json:"bytes"`
	LimitBytes   int64  `json:"limitBytes"`
	OverLimit    bool   `json:"overLimit"`
	CheckedAt    string `json:"checkedAt"`
	ProviderName string `json:"providerName"`
}

const defaultStorageCapacityLimitBytes int64 = 9 * 1024 * 1024 * 1024

var (
	storageCapacityCron *cron.Cron
	storageCapacityOnce sync.Once
	storageCapacityMu   sync.Mutex
)

const userStorageProviderCacheTTL = 30 * time.Second

type cachedUserStorageProvider struct {
	value    string
	found    bool
	expireAt time.Time
}

// userStorageProviderCache 缓存用户存储配置列：媒体下载每个请求都要解析 provider，不能每个请求读整行大字段。
var userStorageProviderCache = struct {
	sync.Mutex
	items map[string]cachedUserStorageProvider
}{items: map[string]cachedUserStorageProvider{}}

func userStorageProviderForOwner(userID string) (string, bool) {
	userID = strings.TrimSpace(userID)
	if userID == "" {
		return "", false
	}
	nowTime := time.Now()
	userStorageProviderCache.Lock()
	item, ok := userStorageProviderCache.items[userID]
	userStorageProviderCache.Unlock()
	if ok && nowTime.Before(item.expireAt) {
		return item.value, item.found
	}
	raw, found, err := repository.GetUserStorageProvider(userID)
	if err != nil {
		return "", false
	}
	userStorageProviderCache.Lock()
	userStorageProviderCache.items[userID] = cachedUserStorageProvider{value: raw, found: found, expireAt: nowTime.Add(userStorageProviderCacheTTL)}
	userStorageProviderCache.Unlock()
	return raw, found
}

func invalidateUserStorageProviderCache(userID string) {
	userID = strings.TrimSpace(userID)
	if userID == "" {
		return
	}
	userStorageProviderCache.Lock()
	delete(userStorageProviderCache.items, userID)
	userStorageProviderCache.Unlock()
}

// HasAdminStorageProvider 检查管理员是否配置了有效的对象存储。
func HasAdminStorageProvider(storage model.PrivateStorageSetting) bool {
	for _, provider := range storage.Providers {
		if provider.Enabled && storageProviderConfigured(provider) {
			return true
		}
	}
	return false
}

func canUseGlobalStorage(ctx context.Context, storage model.PrivateStorageSetting) bool {
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" || user.Role == model.UserRoleGuest {
		return false
	}
	return user.Role == model.UserRoleAdmin || storage.AllowUserGlobalProvider
}

// HasActiveCloudStorage 判断当前请求是否有可用的云存储。
func HasActiveCloudStorage(ctx context.Context) (bool, error) {
	settings, err := repository.GetSettings()
	if err != nil {
		return false, err
	}
	settings = normalizeSettings(settings)
	storage := normalizePrivateStorageSetting(settings.Private.Storage)
	if canUseGlobalStorage(ctx, storage) && HasAdminStorageProvider(storage) {
		return true, nil
	}
	if storage.AllowUserProvider {
		user, ok := UserFromContext(ctx)
		if ok && user.ID != "" {
			if raw, found := userStorageProviderForOwner(user.ID); found {
				for _, provider := range userStorageProvidersForOwner(raw, user.ID) {
					if provider.Enabled && storageProviderConfigured(provider) {
						return true, nil
					}
				}
			}
		}
	}
	return false, nil
}

// PublicStorageConfig 返回公开存储配置。
func PublicStorageConfig() (model.PublicStorageConfig, error) {
	settings, err := repository.GetSettings()
	if err != nil {
		return model.PublicStorageConfig{}, err
	}
	settings = normalizeSettings(settings)
	storage := normalizePrivateStorageSetting(settings.Private.Storage)

	mode := "local_indexeddb"
	if HasAdminStorageProvider(storage) {
		mode = "server_sqlite_s3"
	} else if storage.AllowUserProvider {
		mode = "hybrid"
	}

	return model.PublicStorageConfig{PublicStorageSetting: model.PublicStorageSetting{Mode: mode, AllowUserProvider: storage.AllowUserProvider, AllowUserGlobalProvider: storage.AllowUserGlobalProvider}, AutoSyncAllAssets: storage.AutoSyncAllAssets}, nil
}

// StorageObjectInfo 获取存储对象元数据。
func StorageObjectInfo(id string) (model.StorageObject, error) {
	return repository.GetStorageObject(id)
}

// SaveCurrentUserStorageProvider 保存用户配置的存储提供商。
func SaveCurrentUserStorageProvider(ctx context.Context, incoming UserStorageProviders) (UserConfigPayload, error) {
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" {
		return UserConfigPayload{}, errors.New("请先登录")
	}
	config, _, err := repository.GetUserConfig(user.ID)
	if err != nil {
		return UserConfigPayload{}, err
	}
	providers := readUserStorageProviders(config.StorageProvider)
	if incoming.S3 != nil {
		provider := *incoming.S3
		provider.Type = model.StorageProviderTypeS3
		providers.S3 = &provider
	}
	if incoming.WebDAV != nil {
		provider := *incoming.WebDAV
		provider.Type = model.StorageProviderTypeWebDAV
		providers.WebDAV = &provider
	}
	if err := validateUserStorageProviderTypes(providers); err != nil {
		return UserConfigPayload{}, err
	}
	raw, err := json.Marshal(providers)
	if err != nil {
		return UserConfigPayload{}, err
	}
	current := now()
	if config.UserID == "" {
		config.UserID = user.ID
		config.CreatedAt = current
	}
	config.StorageProvider = string(raw)
	config.UpdatedAt = current
	if _, err := repository.SaveUserConfig(config); err != nil {
		return UserConfigPayload{}, err
	}
	invalidateUserStorageProviderCache(user.ID)
	return CurrentUserConfig(ctx)
}

const maxStorageDedupeBytes int64 = 16 << 20

// UploadStorageObject 上传对象到存储。
func UploadStorageObject(ctx context.Context, filename string, contentType string, data []byte) (UploadedStorageObject, error) {
	return UploadStorageObjectWithProvider(ctx, filename, contentType, data, nil)
}

// UploadStorageObjectWithProvider 上传内存对象到存储（可选用户自定义 Provider）。
func UploadStorageObjectWithProvider(ctx context.Context, filename string, contentType string, data []byte, providerInput *StorageObjectProviderInput) (UploadedStorageObject, error) {
	sum := sha256.Sum256(data)
	return uploadStorageObject(ctx, filename, contentType, int64(len(data)), bytes.NewReader(data), providerInput, hex.EncodeToString(sum[:]))
}

// UploadStorageObjectStream 流式上传对象：小文件先缓冲以支持内容去重，大文件直接流到存储，避免整块读进内存。
func UploadStorageObjectStream(ctx context.Context, filename string, contentType string, size int64, body io.Reader, providerInput *StorageObjectProviderInput) (UploadedStorageObject, error) {
	if size <= 0 {
		return UploadedStorageObject{}, errors.New("缺少文件大小")
	}
	if size <= maxStorageDedupeBytes {
		data, err := io.ReadAll(io.LimitReader(body, size))
		if err != nil {
			return UploadedStorageObject{}, err
		}
		if int64(len(data)) != size {
			return UploadedStorageObject{}, errors.New("上传内容不完整")
		}
		return UploadStorageObjectWithProvider(ctx, filename, contentType, data, providerInput)
	}
	return uploadStorageObject(ctx, filename, contentType, size, body, providerInput, "")
}

func uploadStorageObject(ctx context.Context, filename string, contentType string, size int64, body io.Reader, providerInput *StorageObjectProviderInput, knownSHA string) (UploadedStorageObject, error) {
	storage := normalizePrivateStorageSetting(repository.GetPrivateStorageSetting())
	usingUserProvider := providerInput != nil && storage.AllowUserProvider
	var provider model.StorageProvider
	var err error
	if usingUserProvider {
		provider = normalizeUserStorageProvider(*providerInput, ctx)
		if !provider.Enabled || !storageProviderConfigured(provider) {
			return UploadedStorageObject{}, errors.New("用户对象存储配置不完整")
		}
	} else {
		if !canUseGlobalStorage(ctx, storage) {
			return UploadedStorageObject{}, errors.New("服务端对象存储未启用")
		}
		provider, err = selectStorageProvider(storage)
		if err != nil {
			return UploadedStorageObject{}, errors.New("服务端对象存储未启用")
		}
	}
	userID := "anonymous"
	if user, ok := UserFromContext(ctx); ok && user.ID != "" {
		userID = user.ID
	}
	objectID := uuid.NewString()
	objectKey := storageObjectKey(provider, userID, filename, contentType, objectID)
	if err := validateStorageObjectKey(objectKey); err != nil {
		return UploadedStorageObject{}, err
	}
	if knownSHA != "" {
		if existing, ok := dedupedStorageObject(provider, userID, knownSHA); ok {
			return existing, nil
		}
	}
	reader := body
	hasher := sha256.New()
	if knownSHA == "" {
		reader = io.TeeReader(body, hasher)
	}
	if err := putStorageObject(provider, objectKey, contentType, reader, size); err != nil {
		return UploadedStorageObject{}, err
	}
	sum := knownSHA
	if sum == "" {
		sum = hex.EncodeToString(hasher.Sum(nil))
	}
	publicURL := objectURL(provider, objectKey)
	object := model.StorageObject{
		ID: objectID, ProviderID: provider.ID, Bucket: provider.Bucket, ObjectKey: objectKey, PublicURL: publicURL,
		MimeType: contentType, Bytes: size, SHA256: sum, CreatedBy: userID, CreatedAt: now(),
	}
	if _, err := repository.SaveStorageObject(object); err != nil {
		return UploadedStorageObject{}, err
	}
	url := "/api/files/" + objectID + "/content"
	if publicURL != "" {
		url = publicURL
	}
	return UploadedStorageObject{ID: objectID, URL: url, StorageKey: "server:" + objectID, Bytes: size, MimeType: contentType}, nil
}

func storageObjectKey(provider model.StorageProvider, userID string, filename string, contentType string, objectID string) string {
	ext := path.Ext(filename)
	if ext == "" {
		ext = extensionForContentType(contentType)
	}
	if provider.Type == model.StorageProviderTypeWebDAV && ext == ".bin" && strings.HasPrefix(strings.ToLower(contentType), "video/mp4") {
		ext = ".mp4"
	}
	return strings.Trim(strings.Trim(provider.PathPrefix, "/")+"/"+userID+"/"+time.Now().Format("2006/01/02")+"/"+objectID+ext, "/")
}

func dedupedStorageObject(provider model.StorageProvider, userID string, checksum string) (UploadedStorageObject, bool) {
	if provider.ID == "" || checksum == "" || userID == "" || userID == "anonymous" {
		return UploadedStorageObject{}, false
	}
	object, found, err := repository.FindStorageObjectByChecksum(provider.ID, userID, checksum)
	if err != nil || !found {
		return UploadedStorageObject{}, false
	}
	url := "/api/files/" + object.ID + "/content"
	if object.PublicURL != "" {
		url = object.PublicURL
	}
	return UploadedStorageObject{ID: object.ID, URL: url, StorageKey: "server:" + object.ID, Bytes: object.Bytes, MimeType: object.MimeType}, true
}

// RegisterDirectStorageObject 登记浏览器已直传至用户 WebDAV 的对象。
func RegisterDirectStorageObject(ctx context.Context, input DirectStorageObjectInput) (UploadedStorageObject, error) {
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" || user.Role == model.UserRoleGuest {
		return UploadedStorageObject{}, errors.New("请先登录")
	}
	storage := normalizePrivateStorageSetting(repository.GetPrivateStorageSetting())
	if !storage.AllowUserProvider || (input.Provider.Type != model.StorageProviderTypeWebDAV && input.Provider.Type != model.StorageProviderTypeS3) {
		return UploadedStorageObject{}, errors.New("用户对象存储未启用")
	}
	provider := normalizeUserStorageProvider(input.Provider, ctx)
	if !provider.Enabled || !storageProviderConfigured(provider) {
		return UploadedStorageObject{}, errors.New("用户 WebDAV 配置不完整")
	}
	objectKey, err := cleanStoragePath(input.ObjectKey)
	if err != nil {
		return UploadedStorageObject{}, err
	}
	prefix := strings.Trim(path.Join(provider.PathPrefix, user.ID), "/") + "/"
	if !strings.HasPrefix(objectKey, prefix) {
		return UploadedStorageObject{}, errors.New("WebDAV 对象路径无效")
	}
	if err := validateStorageObjectKey(objectKey); err != nil {
		return UploadedStorageObject{}, err
	}
	contentType := strings.TrimSpace(input.MimeType)
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	if input.Bytes < 0 {
		return UploadedStorageObject{}, errors.New("文件大小无效")
	}
	objectID := uuid.NewString()
	publicURL := objectURL(provider, objectKey)
	object := model.StorageObject{
		ID: objectID, ProviderID: provider.ID, Bucket: provider.Bucket, ObjectKey: objectKey, PublicURL: publicURL, MimeType: contentType,
		Bytes: input.Bytes, Direct: true, CreatedBy: user.ID, CreatedAt: now(),
	}
	if _, err := repository.SaveStorageObject(object); err != nil {
		return UploadedStorageObject{}, err
	}
	url := "/api/files/" + objectID + "/content"
	if provider.Type == model.StorageProviderTypeWebDAV {
		url += "?direct=1"
	}
	if publicURL != "" {
		url = publicURL
	}
	return UploadedStorageObject{
		ID: objectID, URL: url, StorageKey: "server:" + objectID,
		Bytes: input.Bytes, MimeType: contentType,
	}, nil
}

const presignedUploadExpires = 15 * time.Minute

// PresignedStorageUpload 浏览器直传对象存储所需的预签名信息。
type PresignedStorageUpload struct {
	URL       string            `json:"url"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	ObjectKey string            `json:"objectKey"`
	ExpiresIn int               `json:"expiresIn"`
}

// PresignUserStorageUpload 为登录用户签发 S3/R2 直传地址；直传成功后仍需调用直传登记接口建索引。
func PresignUserStorageUpload(ctx context.Context, filename string, contentType string, size int64, providerInput StorageObjectProviderInput) (PresignedStorageUpload, error) {
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" || user.Role == model.UserRoleGuest {
		return PresignedStorageUpload{}, errors.New("请先登录")
	}
	storage := normalizePrivateStorageSetting(repository.GetPrivateStorageSetting())
	if !storage.AllowUserProvider || providerInput.Type != model.StorageProviderTypeS3 {
		return PresignedStorageUpload{}, errors.New("用户 S3 直传未启用")
	}
	provider := normalizeUserStorageProvider(providerInput, ctx)
	if !provider.Enabled || !storageProviderConfigured(provider) {
		return PresignedStorageUpload{}, errors.New("用户对象存储配置不完整")
	}
	if size < 0 {
		return PresignedStorageUpload{}, errors.New("文件大小无效")
	}
	if strings.TrimSpace(provider.PublicBaseURL) == "" {
		return PresignedStorageUpload{}, errors.New("请先配置对象存储公开访问域名")
	}
	if strings.TrimSpace(contentType) == "" {
		contentType = "application/octet-stream"
	}
	objectKey := storageObjectKey(provider, user.ID, filename, contentType, uuid.NewString())
	if err := validateStorageObjectKey(objectKey); err != nil {
		return PresignedStorageUpload{}, err
	}
	uploadURL, err := presignS3URL(provider, objectKey, presignedUploadExpires)
	if err != nil {
		return PresignedStorageUpload{}, err
	}
	return PresignedStorageUpload{
		URL: uploadURL, Method: http.MethodPut, Headers: map[string]string{"Content-Type": contentType},
		ObjectKey: objectKey, ExpiresIn: int(presignedUploadExpires.Seconds()),
	}, nil
}

// DeleteStorageObject 删除存储对象。
func DeleteStorageObject(ctx context.Context, id string, providerInput *StorageObjectProviderInput) error {
	object, err := repository.GetStorageObject(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if user, ok := UserFromContext(ctx); ok && object.CreatedBy != "" && object.CreatedBy != user.ID {
		return errors.New("无权删除该对象")
	}
	settings, err := repository.GetSettings()
	if err != nil {
		return err
	}
	storage := normalizePrivateStorageSetting(settings.Private.Storage)
	providers := storage.Providers
	if object.CreatedBy != "" && object.CreatedBy != "anonymous" {
		if raw, found := userStorageProviderForOwner(object.CreatedBy); found {
			providers = append(userStorageProvidersForOwner(raw, object.CreatedBy), providers...)
		}
	}
	if providerInput != nil && storage.AllowUserProvider {
		providers = append([]model.StorageProvider{normalizeUserStorageProvider(*providerInput, ctx)}, providers...)
	}
	provider, ok := findStorageProviderForObject(object, providers)
	if !ok {
		return errors.New("对象存储配置不存在")
	}
	if err := deleteStorageObjectData(provider, object.ObjectKey); err != nil {
		return err
	}
	return repository.DeleteStorageObjectRecord(id)
}

// DeleteDirectStorageObjectRecord 删除已由浏览器直接删除的 WebDAV 对象索引。
func DeleteDirectStorageObjectRecord(ctx context.Context, id string) error {
	object, err := repository.GetStorageObject(id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	user, ok := UserFromContext(ctx)
	if !ok || user.ID == "" || object.CreatedBy != user.ID || !object.Direct {
		return errors.New("无权删除该对象记录")
	}
	return repository.DeleteStorageObjectRecord(id)
}

// MeasureUserStorageProvider 统计用户存储提供商的已用容量。
func MeasureUserStorageProvider(ctx context.Context, providerInput StorageObjectProviderInput) (StorageCapacityResult, error) {
	provider := normalizeUserStorageProvider(providerInput, ctx)
	bytes, err := measureStorageProvider(provider)
	if err != nil {
		return StorageCapacityResult{}, err
	}
	checkedAt := now()
	return StorageCapacityResult{Bytes: bytes, LimitBytes: defaultStorageCapacityLimitBytes, OverLimit: bytes >= defaultStorageCapacityLimitBytes, CheckedAt: checkedAt, ProviderName: provider.Name}, nil
}

// MeasureAdminStorageProvider 管理员统计存储容量。
func MeasureAdminStorageProvider(index int, providerInput *model.StorageProvider) (StorageCapacityResult, error) {
	settings, err := repository.GetSettings()
	if err != nil {
		return StorageCapacityResult{}, err
	}
	settings = normalizeSettings(settings)
	storage := settings.Private.Storage
	if index < 0 || index >= len(storage.Providers) {
		return StorageCapacityResult{}, errors.New("对象存储配置不存在")
	}
	provider := storage.Providers[index]
	if providerInput != nil {
		provider = normalizeStorageProvider(*providerInput)
		provider.SecretAccessKey = storage.Providers[index].SecretAccessKey
		provider.Password = storage.Providers[index].Password
		if strings.TrimSpace(providerInput.SecretAccessKey) != "" {
			provider.SecretAccessKey = providerInput.SecretAccessKey
		}
		if strings.TrimSpace(providerInput.Password) != "" {
			provider.Password = providerInput.Password
		}
	}
	bytes, err := measureStorageProvider(provider)
	if err != nil {
		return StorageCapacityResult{}, err
	}
	checkedAt := now()
	limit := storage.CapacityLimitBytes
	if limit <= 0 {
		limit = defaultStorageCapacityLimitBytes
	}
	provider.CapacityBytes = bytes
	provider.CapacityCheckedAt = checkedAt
	provider.CapacityExceeded = bytes >= limit
	if provider.CapacityExceeded {
		provider.Enabled = false
	}
	storage.Providers[index] = provider
	settings.Private.Storage = storage
	if _, err := repository.SaveSettings(settings, now()); err != nil {
		return StorageCapacityResult{}, err
	}
	return StorageCapacityResult{Bytes: bytes, LimitBytes: limit, OverLimit: provider.CapacityExceeded, CheckedAt: checkedAt, ProviderName: provider.Name}, nil
}

// MeasureAllEnabledStorageProviders 统计所有启用的存储提供商的容量。
func MeasureAllEnabledStorageProviders() {
	settings, err := repository.GetSettings()
	if err != nil {
		log.Printf("storage capacity settings load failed err=%v", err)
		return
	}
	settings = normalizeSettings(settings)
	storage := settings.Private.Storage
	changed := false
	for i, provider := range storage.Providers {
		if !provider.Enabled {
			continue
		}
		bytes, err := measureStorageProvider(provider)
		if err != nil {
			log.Printf("storage capacity measure failed provider=%s err=%v", provider.Name, err)
			continue
		}
		provider.CapacityBytes = bytes
		provider.CapacityCheckedAt = now()
		provider.CapacityExceeded = bytes >= storage.CapacityLimitBytes
		if provider.CapacityExceeded {
			provider.Enabled = false
		}
		storage.Providers[i] = provider
		changed = true
	}
	if changed {
		settings.Private.Storage = storage
		if _, err := repository.SaveSettings(settings, now()); err != nil {
			log.Printf("storage capacity settings save failed err=%v", err)
		}
	}
}

// StartStorageCapacityScheduler 启动存储容量定时统计。
func StartStorageCapacityScheduler() {
	storageCapacityOnce.Do(func() {
		storageCapacityCron = cron.New()
		storageCapacityCron.Start()
	})
	RefreshStorageCapacityScheduler()
}

// RefreshStorageCapacityScheduler 刷新存储容量定时统计计划。
func RefreshStorageCapacityScheduler() {
	storageCapacityMu.Lock()
	defer storageCapacityMu.Unlock()
	if storageCapacityCron == nil {
		return
	}
	for _, entry := range storageCapacityCron.Entries() {
		storageCapacityCron.Remove(entry.ID)
	}
	settings, err := repository.GetSettings()
	if err != nil {
		log.Printf("load storage capacity setting failed err=%v", err)
		return
	}
	setting := normalizePrivateStorageSetting(settings.Private.Storage).CapacityCheck
	if setting.Enabled == nil || !*setting.Enabled {
		return
	}
	if _, err := storageCapacityCron.AddFunc(setting.Cron, MeasureAllEnabledStorageProviders); err != nil {
		log.Printf("add storage capacity cron failed cron=%s err=%v", setting.Cron, err)
	}
}

// DownloadStorageObject 下载存储对象内容。
func DownloadStorageObject(id string, rangeHeader string) (DownloadedStorageObject, error) {
	object, err := repository.GetStorageObject(id)
	if err != nil {
		return DownloadedStorageObject{}, err
	}

	providers := []model.StorageProvider{}
	if object.CreatedBy != "" && object.CreatedBy != "anonymous" {
		if raw, found := userStorageProviderForOwner(object.CreatedBy); found {
			providers = append(providers, userStorageProvidersForOwner(raw, object.CreatedBy)...)
		}
	}
	providers = append(providers, normalizePrivateStorageSetting(repository.GetPrivateStorageSetting()).Providers...)
	if provider, ok := findStorageProviderForObject(object, providers); ok && storageProviderConfigured(provider) {
		var stream storageObjectStream
		var readErr error
		switch provider.Type {
		case model.StorageProviderTypeS3:
			stream, readErr = getS3ObjectStream(provider, object.ObjectKey, rangeHeader)
		case model.StorageProviderTypeWebDAV:
			stream, readErr = getWebDAVObjectStream(provider, object.ObjectKey, object.Bytes, rangeHeader)
		}
		if readErr == nil && stream.Body != nil {
			return downloadedStorageObject(object, stream), nil
		}
	}

	if object.PublicURL != "" {
		request, err := http.NewRequest(http.MethodGet, object.PublicURL, nil)
		if err != nil {
			return DownloadedStorageObject{}, err
		}
		if strings.TrimSpace(rangeHeader) != "" {
			request.Header.Set("Range", rangeHeader)
		}
		response, err := SafeProxyHTTPClient().Do(request)
		if err != nil {
			return DownloadedStorageObject{}, err
		}
		if !storageDownloadStatus(response.StatusCode) {
			body, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
			_ = response.Body.Close()
			return DownloadedStorageObject{}, fmt.Errorf("对象存储读取失败: %s %s", response.Status, string(body))
		}
		return downloadedStorageObject(object, httpStorageObjectStream(response, response.Header.Get("Accept-Ranges") != "")), nil
	}

	return DownloadedStorageObject{}, errors.New("无法读取对象存储文件")
}

func downloadedStorageObject(object model.StorageObject, stream storageObjectStream) DownloadedStorageObject {
	return DownloadedStorageObject{
		Object: object, Stream: stream.Body, StatusCode: stream.StatusCode,
		ContentLength: stream.ContentLength, ContentRange: stream.ContentRange, AcceptRanges: stream.AcceptRanges,
	}
}

func httpStorageObjectStream(response *http.Response, acceptRanges bool) storageObjectStream {
	return storageObjectStream{
		Body: response.Body, StatusCode: response.StatusCode, ContentLength: response.ContentLength,
		ContentRange: response.Header.Get("Content-Range"), AcceptRanges: acceptRanges,
	}
}

func storageDownloadStatus(status int) bool {
	return status >= 200 && status < 300 || status == http.StatusRequestedRangeNotSatisfiable
}

type storageByteRange struct {
	offset int64
	length int64
}

func parseStorageByteRange(value string, size int64) (storageByteRange, bool) {
	value = strings.TrimSpace(value)
	if size <= 0 || !strings.HasPrefix(strings.ToLower(value), "bytes=") {
		return storageByteRange{}, false
	}
	value = strings.TrimSpace(value[len("bytes="):])
	if value == "" || strings.Contains(value, ",") {
		return storageByteRange{}, false
	}
	parts := strings.SplitN(value, "-", 2)
	if len(parts) != 2 {
		return storageByteRange{}, false
	}
	if parts[0] == "" {
		suffix, err := strconv.ParseInt(parts[1], 10, 64)
		if err != nil || suffix <= 0 {
			return storageByteRange{}, false
		}
		if suffix > size {
			suffix = size
		}
		return storageByteRange{offset: size - suffix, length: suffix}, true
	}
	start, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || start < 0 || start >= size {
		return storageByteRange{}, false
	}
	end := size - 1
	if parts[1] != "" {
		end, err = strconv.ParseInt(parts[1], 10, 64)
		if err != nil || end < start {
			return storageByteRange{}, false
		}
		if end >= size {
			end = size - 1
		}
	}
	return storageByteRange{offset: start, length: end - start + 1}, true
}

// selectStorageProvider 按权重选择一个启用的存储提供商。
func selectStorageProvider(storage model.PrivateStorageSetting) (model.StorageProvider, error) {
	var candidates []model.StorageProvider
	for _, provider := range storage.Providers {
		if provider.Enabled && storageProviderConfigured(provider) {
			for i := 0; i < provider.Weight; i++ {
				candidates = append(candidates, provider)
			}
		}
	}
	if len(candidates) == 0 {
		return model.StorageProvider{}, errors.New("没有可用对象存储配置")
	}
	return candidates[int(time.Now().UnixNano())%len(candidates)], nil
}

func storageProviderConfigured(provider model.StorageProvider) bool {
	if provider.Endpoint == "" {
		return false
	}
	switch provider.Type {
	case model.StorageProviderTypeS3:
		return provider.Bucket != "" && provider.AccessKeyID != "" && provider.SecretAccessKey != ""
	case model.StorageProviderTypeWebDAV:
		return provider.Username != "" && provider.Password != ""
	default:
		return false
	}
}

func putStorageObject(provider model.StorageProvider, objectKey string, contentType string, body io.Reader, size int64) error {
	switch provider.Type {
	case model.StorageProviderTypeS3:
		return putS3Object(provider, objectKey, contentType, body, size)
	case model.StorageProviderTypeWebDAV:
		return putWebDAVObject(provider, objectKey, body, size)
	default:
		return errors.New("存储类型不支持")
	}
}

func deleteStorageObjectData(provider model.StorageProvider, objectKey string) error {
	switch provider.Type {
	case model.StorageProviderTypeS3:
		return deleteS3Object(provider, objectKey)
	case model.StorageProviderTypeWebDAV:
		return deleteWebDAVObject(provider, objectKey)
	default:
		return errors.New("存储类型不支持")
	}
}

func measureStorageProvider(provider model.StorageProvider) (int64, error) {
	switch provider.Type {
	case model.StorageProviderTypeS3:
		return measureS3Provider(provider)
	case model.StorageProviderTypeWebDAV:
		return measureWebDAVProvider(provider)
	default:
		return 0, errors.New("存储类型不支持")
	}
}

// putS3Object 上传对象到 S3 兼容存储。
func putS3Object(provider model.StorageProvider, objectKey string, contentType string, body io.Reader, size int64) error {
	request, err := newS3Request(http.MethodPut, provider, objectKey, body, size)
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", contentType)
	response, err := SafeProxyHTTPClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("对象存储上传失败: %s %s", response.Status, string(body))
	}
	return nil
}

// getS3ObjectStream 从 S3 兼容存储流式读取对象。
func getS3ObjectStream(provider model.StorageProvider, objectKey string, rangeHeader string) (storageObjectStream, error) {
	request, err := newS3Request(http.MethodGet, provider, objectKey, nil, 0)
	if err != nil {
		return storageObjectStream{}, err
	}
	if strings.TrimSpace(rangeHeader) != "" {
		request.Header.Set("Range", rangeHeader)
	}
	response, err := SafeProxyHTTPClient().Do(request)
	if err != nil {
		return storageObjectStream{}, err
	}
	if !storageDownloadStatus(response.StatusCode) {
		_ = response.Body.Close()
		return storageObjectStream{}, fmt.Errorf("对象读取失败: %s", response.Status)
	}
	return httpStorageObjectStream(response, true), nil
}

// deleteS3Object 从 S3 兼容存储删除对象。
func deleteS3Object(provider model.StorageProvider, objectKey string) error {
	request, err := newS3Request(http.MethodDelete, provider, objectKey, nil, 0)
	if err != nil {
		return err
	}
	response, err := SafeProxyHTTPClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("对象存储删除失败: %s %s", response.Status, string(body))
	}
	return nil
}

// measureS3Provider 统计 S3 存储桶的总容量。
func measureS3Provider(provider model.StorageProvider) (int64, error) {
	if provider.Endpoint == "" || provider.Bucket == "" || provider.AccessKeyID == "" || provider.SecretAccessKey == "" {
		return 0, errors.New("对象存储配置不完整")
	}
	var total int64
	var token string
	for {
		query := url.Values{}
		query.Set("list-type", "2")
		if token != "" {
			query.Set("continuation-token", token)
		}
		request, err := newS3RequestWithQuery(http.MethodGet, provider, "", query, nil, 0)
		if err != nil {
			return 0, err
		}
		response, err := SafeProxyHTTPClient().Do(request)
		if err != nil {
			return 0, err
		}
		body, readErr := io.ReadAll(io.LimitReader(response.Body, 32*1024*1024))
		_ = response.Body.Close()
		if readErr != nil {
			return 0, readErr
		}
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return 0, fmt.Errorf("对象存储容量统计失败: %s %s", response.Status, string(body))
		}
		var result listBucketResult
		if err := xml.Unmarshal(body, &result); err != nil {
			return 0, err
		}
		for _, item := range result.Contents {
			total += item.Size
		}
		if !result.IsTruncated || strings.TrimSpace(result.NextContinuationToken) == "" {
			return total, nil
		}
		token = result.NextContinuationToken
	}
}

func newS3Request(method string, provider model.StorageProvider, objectKey string, body io.Reader, contentLength int64) (*http.Request, error) {
	return newS3RequestWithQuery(method, provider, objectKey, nil, body, contentLength)
}

func newS3RequestWithQuery(method string, provider model.StorageProvider, objectKey string, query url.Values, body io.Reader, contentLength int64) (*http.Request, error) {
	endpoint, err := url.Parse(strings.TrimRight(provider.Endpoint, "/"))
	if err != nil {
		return nil, err
	}
	escapedKey := strings.TrimLeft(objectKey, "/")
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/" + provider.Bucket + "/" + escapedKey
	if query != nil {
		endpoint.RawQuery = query.Encode()
	}
	request, err := http.NewRequest(method, endpoint.String(), body)
	if err != nil {
		return nil, err
	}
	if contentLength > 0 {
		request.ContentLength = contentLength
	}
	signS3Request(request, provider, escapedKey)
	return request, nil
}

func signS3Request(request *http.Request, provider model.StorageProvider, objectKey string) {
	nowTime := time.Now().UTC()
	amzDate := nowTime.Format("20060102T150405Z")
	dateStamp := nowTime.Format("20060102")
	payloadHash := "UNSIGNED-PAYLOAD"
	region := provider.Region
	if region == "" {
		region = "auto"
	}
	request.Header.Set("Host", request.URL.Host)
	request.Header.Set("X-Amz-Date", amzDate)
	request.Header.Set("X-Amz-Content-Sha256", payloadHash)
	canonicalURI := "/" + provider.Bucket + "/" + strings.ReplaceAll(url.PathEscape(objectKey), "%2F", "/")
	canonicalHeaders := "host:" + request.URL.Host + "\n" + "x-amz-content-sha256:" + payloadHash + "\n" + "x-amz-date:" + amzDate + "\n"
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalRequest := request.Method + "\n" + canonicalURI + "\n" + request.URL.RawQuery + "\n" + canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash
	scope := dateStamp + "/" + region + "/s3/aws4_request"
	stringToSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex([]byte(canonicalRequest))
	signature := hex.EncodeToString(hmacSHA256(signingKey(provider.SecretAccessKey, dateStamp, region), []byte(stringToSign)))
	request.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+provider.AccessKeyID+"/"+scope+", SignedHeaders="+signedHeaders+", Signature="+signature)
}

// presignS3URL 生成查询参数签名的 PUT 地址；只签 host，载荷用 UNSIGNED-PAYLOAD。
func presignS3URL(provider model.StorageProvider, objectKey string, expires time.Duration) (string, error) {
	endpoint, err := url.Parse(strings.TrimRight(provider.Endpoint, "/"))
	if err != nil || endpoint.Host == "" {
		return "", errors.New("对象存储地址无效")
	}
	key := strings.TrimLeft(objectKey, "/")
	endpoint.Path = strings.TrimRight(endpoint.Path, "/") + "/" + provider.Bucket + "/" + key
	nowTime := time.Now().UTC()
	amzDate := nowTime.Format("20060102T150405Z")
	dateStamp := nowTime.Format("20060102")
	region := provider.Region
	if region == "" {
		region = "auto"
	}
	scope := dateStamp + "/" + region + "/s3/aws4_request"
	query := url.Values{}
	query.Set("X-Amz-Algorithm", "AWS4-HMAC-SHA256")
	query.Set("X-Amz-Credential", provider.AccessKeyID+"/"+scope)
	query.Set("X-Amz-Date", amzDate)
	query.Set("X-Amz-Expires", strconv.Itoa(int(expires.Seconds())))
	query.Set("X-Amz-SignedHeaders", "host")
	endpoint.RawQuery = query.Encode()
	canonicalURI := "/" + provider.Bucket + "/" + strings.ReplaceAll(url.PathEscape(key), "%2F", "/")
	canonicalRequest := http.MethodPut + "\n" + canonicalURI + "\n" + endpoint.RawQuery + "\n" + "host:" + endpoint.Host + "\n\n" + "host\nUNSIGNED-PAYLOAD"
	stringToSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex([]byte(canonicalRequest))
	signature := hex.EncodeToString(hmacSHA256(signingKey(provider.SecretAccessKey, dateStamp, region), []byte(stringToSign)))
	endpoint.RawQuery = endpoint.RawQuery + "&X-Amz-Signature=" + signature
	return endpoint.String(), nil
}

func signingKey(secret string, dateStamp string, region string) []byte {
	kDate := hmacSHA256([]byte("AWS4"+secret), []byte(dateStamp))
	kRegion := hmacSHA256(kDate, []byte(region))
	kService := hmacSHA256(kRegion, []byte("s3"))
	return hmacSHA256(kService, []byte("aws4_request"))
}

func hmacSHA256(key []byte, data []byte) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write(data)
	return mac.Sum(nil)
}

func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func objectURL(provider model.StorageProvider, objectKey string) string {
	if provider.PublicBaseURL == "" {
		return ""
	}
	return strings.TrimRight(provider.PublicBaseURL, "/") + "/" + strings.TrimLeft(objectKey, "/")
}

func normalizeUserStorageProvider(input StorageObjectProviderInput, ctx context.Context) model.StorageProvider {
	owner := "anonymous"
	if user, ok := UserFromContext(ctx); ok && user.ID != "" {
		owner = user.ID
	}
	return normalizeUserStorageProviderForOwner(input, owner)
}

func normalizeUserStorageProviderForOwner(input StorageObjectProviderInput, owner string) model.StorageProvider {
	enabled := true
	if input.Enabled != nil {
		enabled = *input.Enabled
	}
	return normalizeStorageProvider(model.StorageProvider{
		Name:            input.Name,
		Type:            input.Type,
		Endpoint:        input.Endpoint,
		Region:          input.Region,
		Bucket:          input.Bucket,
		AccessKeyID:     input.AccessKeyID,
		SecretAccessKey: input.SecretAccessKey,
		PublicBaseURL:   input.PublicBaseURL,
		PathPrefix:      input.PathPrefix,
		Username:        input.Username,
		Password:        input.Password,
		Weight:          1,
		Enabled:         enabled,
		OwnerUserID:     owner,
	})
}

func userStorageProvidersForOwner(raw string, owner string) []model.StorageProvider {
	inputs := readUserStorageProviders(raw)
	providers := make([]model.StorageProvider, 0, 2)
	if inputs.S3 != nil {
		input := *inputs.S3
		input.Type = model.StorageProviderTypeS3
		providers = append(providers, normalizeUserStorageProviderForOwner(input, owner))
	}
	if inputs.WebDAV != nil {
		input := *inputs.WebDAV
		input.Type = model.StorageProviderTypeWebDAV
		providers = append(providers, normalizeUserStorageProviderForOwner(input, owner))
	}
	return providers
}

func validateUserStorageProviderTypes(providers UserStorageProviders) error {
	s3Enabled := providers.S3 != nil && (providers.S3.Enabled == nil || *providers.S3.Enabled)
	webDAVEnabled := providers.WebDAV != nil && (providers.WebDAV.Enabled == nil || *providers.WebDAV.Enabled)
	if s3Enabled && webDAVEnabled {
		return safeMessageError{message: "S3/R2 与 WebDAV 不能同时启用"}
	}
	return nil
}

func findStorageProviderForObject(object model.StorageObject, providers []model.StorageProvider) (model.StorageProvider, bool) {
	for _, provider := range providers {
		if object.ProviderID != "" && provider.ID == object.ProviderID {
			return provider, true
		}
		if object.Bucket != "" && provider.Bucket == object.Bucket {
			if object.PublicURL == "" || provider.PublicBaseURL == "" || strings.HasPrefix(object.PublicURL, strings.TrimRight(provider.PublicBaseURL, "/")+"/") {
				return provider, true
			}
		}
	}
	return model.StorageProvider{}, false
}

type listBucketResult struct {
	XMLName               xml.Name `xml:"ListBucketResult"`
	IsTruncated           bool     `xml:"IsTruncated"`
	NextContinuationToken string   `xml:"NextContinuationToken"`
	Contents              []struct {
		Size int64 `xml:"Size"`
	} `xml:"Contents"`
}

func extensionForContentType(contentType string) string {
	switch strings.ToLower(strings.Split(contentType, ";")[0]) {
	case "image/jpeg":
		return ".jpg"
	case "image/webp":
		return ".webp"
	case "image/png":
		return ".png"
	default:
		return ".bin"
	}
}
