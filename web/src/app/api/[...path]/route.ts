import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 300;

type RouteContext = {
    params: Promise<{ path: string[] }>;
};

function proxyHeaders(request: NextRequest) {
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    headers.delete("connection");
    headers.delete("expect");
    headers.set("x-forwarded-host", request.nextUrl.host);
    headers.set("x-forwarded-proto", request.nextUrl.protocol.replace(":", ""));
    return headers;
}

function responseHeaders(response: Response) {
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    headers.delete("transfer-encoding");
    return headers;
}

// Go 侧压缩会被这里解码，客户端拿不到；压缩必须在代理这一层做。
const COMPRESSIBLE_TYPE = /^(?:application\/(?:json|javascript|xml|x-ndjson)|text\/(?!event-stream)|image\/svg\+xml)/i;

function canCompress(request: NextRequest, response: Response) {
    if (!response.body || response.status !== 200) return false;
    if (response.headers.get("content-encoding")) return false;
    if (!/\bgzip\b/.test(request.headers.get("accept-encoding") || "")) return false;
    return COMPRESSIBLE_TYPE.test(response.headers.get("content-type") || "");
}

async function proxy(request: NextRequest, context: RouteContext) {
    const { path } = await context.params;
    const apiBaseUrl = process.env.API_BASE_URL || "http://127.0.0.1:8080";
    const target = `${apiBaseUrl.replace(/\/$/, "")}/api/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
    const hasBody = request.method !== "GET" && request.method !== "HEAD";

    try {
        const response = await fetch(target, {
            method: request.method,
            headers: proxyHeaders(request),
            body: hasBody ? request.body : undefined,
            duplex: hasBody ? "half" : undefined,
            redirect: "manual",
            signal: request.headers.get("X-Canvas-Node-Request") === "true" ? request.signal : undefined,
        } as RequestInit & { duplex?: "half" });

        const headers = responseHeaders(response);
        const body = canCompress(request, response) && response.body
            ? response.body.pipeThrough(new CompressionStream("gzip"))
            : response.body;
        if (body !== response.body) {
            headers.set("content-encoding", "gzip");
            headers.append("vary", "accept-encoding");
        }
        return new Response(body, {
            status: response.status,
            statusText: response.statusText,
            headers,
        });
    } catch (error) {
        console.error("Failed to proxy", target, error);
        return Response.json({ code: 1, data: null, msg: "接口连接失败，请确认后端服务已启动" }, { status: 502 });
    }
}

export const GET = proxy;
export const HEAD = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
export const OPTIONS = proxy;
