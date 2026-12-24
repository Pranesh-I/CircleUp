import type { Schemas } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

/**
 * PUT bytes straight to storage. XMLHttpRequest, because fetch cannot report progress. Sends exactly the signed
 * headers, and no cookie. Failures say nothing about the address, which is a secret.
 */
export function sendFile(request: Schemas["SignedRequest"], bytes: ArrayBuffer, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<number> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new ApiError(0, "NETWORK", "The transfer was interrupted"));
    if (signal.aborted) return failed();
    const transfer = new XMLHttpRequest();
    transfer.open(request.method, request.url);
    for (const [name, value] of Object.entries(request.headers)) transfer.setRequestHeader(name, value);
    transfer.upload.onprogress = ({ loaded, total }) => { if (total) onProgress(loaded / total); };
    transfer.onload = () => resolve(transfer.status);
    transfer.onerror = failed;
    transfer.onabort = failed;
    signal.addEventListener("abort", () => transfer.abort(), { once: true });
    transfer.send(bytes);
  });
}
