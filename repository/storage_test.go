package repository

import (
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
)

func TestGetUserStorageProviderReadsProviderColumn(t *testing.T) {
	setupVideoTaskDB(t)
	db, err := DB()
	if err != nil {
		t.Fatal(err)
	}
	provider := `{"s3":{"enabled":true,"endpoint":"https://s3.example.com"}}`
	row := model.UserConfig{
		UserID:          "storage-provider-user",
		StorageProvider: provider,
		AssetData:       `{"assets":[{"id":"a1"}]}`,
	}
	if err := db.Create(&row).Error; err != nil {
		t.Fatal(err)
	}
	raw, found, err := GetUserStorageProvider("storage-provider-user")
	if err != nil || !found || raw != provider {
		t.Fatalf("GetUserStorageProvider() = %q, %v, %v", raw, found, err)
	}
	if _, found, err := GetUserStorageProvider("storage-provider-missing"); err != nil || found {
		t.Fatalf("missing user should not be found: found=%v err=%v", found, err)
	}
}

func TestStorageObjectOwnerChecksumIndexExists(t *testing.T) {
	setupVideoTaskDB(t)
	db, err := DB()
	if err != nil {
		t.Fatal(err)
	}
	if !db.Migrator().HasIndex(&model.StorageObject{}, "idx_storage_objects_owner_sha") {
		t.Fatal("storage objects owner/checksum index was not created")
	}
}

func TestFindStorageObjectByChecksumScopesOwnerAndProvider(t *testing.T) {
	setupVideoTaskDB(t)
	db, err := DB()
	if err != nil {
		t.Fatal(err)
	}
	object := model.StorageObject{
		ID: "storage-object-1", ProviderID: "provider-1", ObjectKey: "k/1.png",
		SHA256: "checksum-1", CreatedBy: "checksum-user", CreatedAt: "2026-11-28T00:00:00Z",
	}
	if err := db.Create(&object).Error; err != nil {
		t.Fatal(err)
	}
	found, ok, err := FindStorageObjectByChecksum("provider-1", "checksum-user", "checksum-1")
	if err != nil || !ok || found.ID != object.ID {
		t.Fatalf("FindStorageObjectByChecksum() = %+v, %v, %v", found, ok, err)
	}
	for _, tc := range []struct{ provider, owner, checksum string }{
		{"provider-2", "checksum-user", "checksum-1"},
		{"provider-1", "other-user", "checksum-1"},
		{"provider-1", "checksum-user", "checksum-2"},
	} {
		if _, ok, err := FindStorageObjectByChecksum(tc.provider, tc.owner, tc.checksum); err != nil || ok {
			t.Fatalf("unexpected match for %+v: ok=%v err=%v", tc, ok, err)
		}
	}
}
