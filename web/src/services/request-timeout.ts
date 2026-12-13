export async function withRequestTimeout<T>(timeoutMs: number, signal: AbortSignal | undefined, request: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    const timer = globalThis.setTimeout(() => controller.abort(new DOMException("请求超时", "TimeoutError")), timeoutMs);
    try {
        return await request(controller.signal);
    } catch (error) {
        controller.signal.throwIfAborted();
        throw error;
    } finally {
        globalThis.clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
    }
}
