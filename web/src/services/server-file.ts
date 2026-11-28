import type { UserS3StorageProvider, UserWebDAVStorageProvider } from "@/services/image-storage";
import { withRequestTimeout } from "./request-timeout";

export const SERVER_FILE_UPLOAD_TIMEOUT_MS = 10 * 60_000;

export type ServerFileRecord = {
    url: string;
    storageKey: string;
    bytes?: number;
    mimeType?: string;
    width?: number;
    height?: number;
    durationMs?: number;
};

type ApiPayload<T> = { code?: number; msg?: string; data?: T };

export async function uploadWebDAVDirect<T extends ServerFileRecord>(provider: UserWebDAVStorageProvider, blob: Blob, filename: string): Promise<T | null> {
    const direct = await import("@/services/webdav-direct-storage");
    return (await direct.persistDirectWebDAV(provider, blob, filename)) as T | null;
}

export async function uploadS3Direct<T extends ServerFileRecord>(provider: UserS3StorageProvider, blob: Blob, filename: string): Promise<T | null> {
    const direct = await import("@/services/s3-direct-storage");
    return (await direct.persistDirectS3(provider, blob, filename)) as T | null;
}

export async function postServerFile<T extends ServerFileRecord>(blob: Blob, filename: string, providerPayload: object | null, token: string, errorMessage: string): Promise<T> {
    const formData = new FormData();
    formData.append("file", blob, filename);
    if (providerPayload) formData.append("provider", JSON.stringify(providerPayload));
    return withRequestTimeout(SERVER_FILE_UPLOAD_TIMEOUT_MS, undefined, async (signal) => {
        const response = await fetch("/api/v1/files", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: formData, signal });
        const payload = (await response.json().catch(() => null)) as ApiPayload<T> | null;
        if (!response.ok || payload?.code !== 0 || !payload.data) throw new Error(payload?.msg || errorMessage);
        return payload.data;
    });
}

export async function deleteWebDAVDirect(provider: UserWebDAVStorageProvider, storageKey: string): Promise<boolean> {
    const direct = await import("@/services/webdav-direct-storage");
    return direct.deletePersistedDirectWebDAV(provider, storageKey);
}

export async function deleteServerObject(id: string, providerPayload: object | null, token: string, errorMessage: string): Promise<void> {
    const response = await fetch(`/api/v1/files/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(providerPayload ? { provider: providerPayload } : {}),
    });
    const payload = (await response.json().catch(() => null)) as ApiPayload<unknown> | null;
    if (!response.ok || payload?.code !== 0) throw new Error(payload?.msg || errorMessage);
}
