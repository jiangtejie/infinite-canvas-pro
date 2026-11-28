package service

import (
	"context"
	"encoding/hex"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jiangtejie/infinite-canvas-pro/model"
)

func TestStorageObjectKeyLayout(t *testing.T) {
	webdav := model.StorageProvider{Type: model.StorageProviderTypeWebDAV, PathPrefix: "canvas"}
	key := storageObjectKey(webdav, "u1", "clip.mp4", "application/octet-stream", "id1")
	if matched, _ := regexp.MatchString(`^canvas/u1/\d{4}/\d{2}/\d{2}/id1\.mp4$`, key); !matched {
		t.Fatalf("WebDAV object key = %q", key)
	}

	s3 := model.StorageProvider{Type: model.StorageProviderTypeS3}
	if key := storageObjectKey(s3, "u1", "photo.png", "application/octet-stream", "id2"); !strings.HasSuffix(key, "/id2.png") {
		t.Fatalf("S3 object key = %q", key)
	}
}

func TestUploadStorageObjectStreamRejectsUnknownSize(t *testing.T) {
	if _, err := UploadStorageObjectStream(context.Background(), "a.png", "image/png", 0, strings.NewReader("x"), nil); err == nil {
		t.Fatal("stream upload without size should fail before touching storage")
	}
}

func TestPresignS3URLUsesQuerySignature(t *testing.T) {
	provider := model.StorageProvider{
		Type: model.StorageProviderTypeS3, Endpoint: "https://s3.example.com", Bucket: "media",
		AccessKeyID: "access-key", SecretAccessKey: "secret-key", Region: "auto",
	}
	raw, err := presignS3URL(provider, "canvas/u1/a b.png", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	query := parsed.Query()
	if query.Get("X-Amz-Algorithm") != "AWS4-HMAC-SHA256" {
		t.Fatalf("algorithm = %q", query.Get("X-Amz-Algorithm"))
	}
	if !strings.HasPrefix(query.Get("X-Amz-Credential"), "access-key/") || !strings.Contains(query.Get("X-Amz-Credential"), "/s3/aws4_request") {
		t.Fatalf("credential = %q", query.Get("X-Amz-Credential"))
	}
	if query.Get("X-Amz-Expires") != "900" || query.Get("X-Amz-SignedHeaders") != "host" {
		t.Fatalf("expires/signed headers = %q / %q", query.Get("X-Amz-Expires"), query.Get("X-Amz-SignedHeaders"))
	}
	signature := query.Get("X-Amz-Signature")
	if len(signature) != 64 {
		t.Fatalf("signature length = %d", len(signature))
	}
	if _, err := hex.DecodeString(signature); err != nil {
		t.Fatalf("signature is not hex: %v", err)
	}
	if !strings.HasSuffix(parsed.EscapedPath(), "/media/canvas/u1/a%20b.png") {
		t.Fatalf("path = %q", parsed.EscapedPath())
	}
}
