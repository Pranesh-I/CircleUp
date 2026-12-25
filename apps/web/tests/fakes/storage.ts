import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

interface Link { method: "GET" | "PUT"; name: string; expires: number; headers: Record<string, string>; byteSize?: number }
interface SignedRequest { method: string; url: string; headers: Record<string, string>; expireTime: string }

/**
 * Object storage behind its proxy, as a browser sees it (docs/local-object-storage.md): only signed links,
 * each for one request until it expires, and answers that only pages of the web app may read.
 */
export class FakeStorage {
  origin = "";
  readonly objects = new Map<string, { bytes: Buffer; type: string }>();
  readonly #links = new Map<string, Link>();
  readonly #appOrigin: string;
  #server?: http.Server;

  constructor(appOrigin: string) {
    this.#appOrigin = appOrigin;
  }

  sign(method: "GET" | "PUT", name: string, seconds: number, headers: Record<string, string> = {}, byteSize?: number): SignedRequest {
    const signature = randomBytes(16).toString("hex");
    const expires = Date.now() + seconds * 1000;
    this.#links.set(signature, { method, name, expires, headers, byteSize });
    return { method, url: `${this.origin}/circleup-media/${name}?X-Amz-Expires=${seconds}&X-Amz-Signature=${signature}`, headers, expireTime: new Date(expires).toISOString() };
  }

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      this.#handle(request, response).catch(() => { response.destroy(); });
    });
    this.#server.keepAliveTimeout = 120_000;
    await new Promise<void>((resolve) => this.#server!.listen(port, "127.0.0.1", resolve));
    this.origin = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.#server?.closeAllConnections();
    await new Promise((resolve) => this.#server?.close(resolve));
  }

  async #handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const url = new URL(request.url!, this.origin);
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    if (request.headers.origin === this.#appOrigin) {
      response.setHeader("access-control-allow-origin", this.#appOrigin);
      response.setHeader("vary", "Origin");
    }
    const end = (status: number, body?: Buffer) => { response.writeHead(status).end(body); };
    if (request.method === "OPTIONS") {
      response.setHeader("access-control-allow-methods", "GET, HEAD, PUT");
      response.setHeader("access-control-allow-headers", String(request.headers["access-control-request-headers"] ?? ""));
      return end(204);
    }
    const link = this.#links.get(url.searchParams.get("X-Amz-Signature") ?? "");
    if (!link || link.method !== request.method || url.pathname !== `/circleup-media/${link.name}` || link.expires <= Date.now()) return end(403);
    // A cookie or token of the app has no business here.
    if (request.headers.cookie || request.headers.authorization) return end(400);
    if (request.method === "GET") {
      const object = this.objects.get(link.name);
      if (!object) return end(404);
      response.setHeader("content-type", object.type);
      return end(200, object.bytes);
    }
    if (Object.entries(link.headers).some(([name, value]) => request.headers[name] !== value) || bytes.length !== link.byteSize) return end(403);
    if (createHash("sha256").update(bytes).digest("base64") !== link.headers["x-amz-checksum-sha256"]) return end(400);
    if (this.objects.has(link.name)) return end(412);
    this.objects.set(link.name, { bytes, type: link.headers["content-type"]! });
    return end(200);
  }
}
