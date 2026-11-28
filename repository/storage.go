package repository

import (
	"errors"

	"github.com/jiangtejie/infinite-canvas-pro/model"
	"gorm.io/gorm"
)

// SaveStorageObject 保存存储对象记录。
func SaveStorageObject(object model.StorageObject) (model.StorageObject, error) {
	db, err := DB()
	if err != nil {
		return model.StorageObject{}, err
	}
	return object, db.Save(&object).Error
}

// GetStorageObject 根据 ID 获取存储对象。
func GetStorageObject(id string) (model.StorageObject, error) {
	db, err := DB()
	if err != nil {
		return model.StorageObject{}, err
	}
	var object model.StorageObject
	err = db.First(&object, "id = ?", id).Error
	return object, err
}

// FindStorageObjectByChecksum 按 owner + provider + 内容摘要找已有对象，用于上传去重。
func FindStorageObjectByChecksum(providerID string, createdBy string, checksum string) (model.StorageObject, bool, error) {
	db, err := DB()
	if err != nil {
		return model.StorageObject{}, false, err
	}
	var object model.StorageObject
	err = db.Where(
		"provider_id = ? AND created_by = ? AND sha256 = ?",
		providerID,
		createdBy,
		checksum,
	).Order("created_at").First(&object).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return model.StorageObject{}, false, nil
	}
	if err != nil {
		return model.StorageObject{}, false, err
	}
	return object, true, nil
}

// DeleteStorageObjectRecord 删除存储对象记录（软删除）。
func DeleteStorageObjectRecord(id string) error {
	db, err := DB()
	if err != nil {
		return err
	}
	return db.Delete(&model.StorageObject{}, "id = ?", id).Error
}
