import { apiDelete, apiGet, apiPost } from "@/services/api/request";
import type { UserStorageProvider } from "@/services/image-storage";

export type RegisteredStorageObject = {
    url: string;
    storageKey: string;
    bytes: number;
    mimeType: string;
};

export type StorageObjectInfo = {
    id: string;
    objectKey: string;
    publicUrl: string;
    mimeType: string;
    bytes: number;
    direct: boolean;
};

export function getStorageObjectInfo(id: string) {
    return apiGet<StorageObjectInfo>(`/api/files/${encodeURIComponent(id)}`);
}

export type PresignedStorageUpload = {
    url: string;
    method: string;
    headers: Record<string, string>;
    objectKey: string;
    expiresIn: number;
};

export function registerDirectStorageObject(
    token: string,
    payload: { provider: UserStorageProvider; objectKey: string; mimeType: string; bytes: number },
) {
    return apiPost<RegisteredStorageObject>("/api/v1/files/direct", payload, token);
}

export function presignStorageUpload(
    token: string,
    payload: { provider: UserStorageProvider; filename: string; contentType: string; size: number },
) {
    return apiPost<PresignedStorageUpload>("/api/v1/files/presign", payload, token);
}

export function deleteDirectStorageObjectRecord(token: string, id: string) {
    return apiDelete<boolean>(`/api/v1/files/${encodeURIComponent(id)}/record`, token);
}
