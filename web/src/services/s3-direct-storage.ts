"use client";

import { presignStorageUpload, registerDirectStorageObject, type RegisteredStorageObject } from "@/services/api/storage";
import type { UserS3StorageProvider } from "@/services/image-storage";
import { useUserStore } from "@/stores/use-user-store";

const capabilities = new Map<string, "supported" | "unavailable">();
// 小文件走服务端中转更稳，直传只处理值得省一跳的大文件。
const MIN_DIRECT_BYTES = 1 << 20;

class S3DirectUnavailableError extends Error {
    constructor(message = "当前 S3/R2 不允许浏览器直传") {
        super(message);
        this.name = "S3DirectUnavailableError";
    }
}

function providerKey(provider: UserS3StorageProvider) {
    return [provider.endpoint, provider.bucket, provider.accessKeyId, provider.pathPrefix].join("\n");
}

/** 浏览器直传 S3/R2 后登记索引；失败（多为桶未配 CORS）时返回 null，由调用方回退服务端中转。 */
export async function persistDirectS3(provider: UserS3StorageProvider, blob: Blob, filename: string): Promise<RegisteredStorageObject | null> {
    const token = useUserStore.getState().token;
    const key = providerKey(provider);
    // 直传对象只有配置了公开访问域名才读得到；否则回退服务端中转，避免登记出无法访问的文件。
    if (!token || !provider.publicBaseUrl || blob.size < MIN_DIRECT_BYTES || capabilities.get(key) === "unavailable") return null;
    const contentType = blob.type || "application/octet-stream";
    try {
        const presigned = await presignStorageUpload(token, { provider, filename, contentType, size: blob.size });
        const response = await fetch(presigned.url, {
            method: presigned.method || "PUT",
            headers: presigned.headers,
            body: blob,
        });
        if (!response.ok) {
            await response.body?.cancel();
            throw new S3DirectUnavailableError("对象存储直传失败：" + response.status);
        }
        await response.body?.cancel();
        capabilities.set(key, "supported");
        return await registerDirectStorageObject(token, {
            provider,
            objectKey: presigned.objectKey,
            mimeType: contentType,
            bytes: blob.size,
        });
    } catch {
        // 直传依赖对象存储桶的 CORS 配置，失败后本会话不再重试，直接走服务端中转。
        capabilities.set(key, "unavailable");
        return null;
    }
}
