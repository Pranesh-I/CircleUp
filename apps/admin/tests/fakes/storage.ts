import { randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";

/** Object storage behind its proxy, as a browser sees it when it loads a picture (docs/local-object-storage.md): only signed links, until they expire. */
export class FakeStorage {
  origin = "";
  readonly objects = new Map<string, { bytes: Buffer; type: string }>();
  readonly #links = new Map<string, { name: string; expires: number }>();
  #server?: http.Server;

  sign(name: string, seconds: number): { method: string; url: string; headers: Record<string, string>; expireTime: string } {
    const signature = randomBytes(16).toString("hex");
    const expires = Date.now() + seconds * 1000;
    this.#links.set(signature, { name, expires });
    return { method: "GET", url: `${this.origin}/circleup-media/${name}?X-Amz-Expires=${seconds}&X-Amz-Signature=${signature}`, headers: {}, expireTime: new Date(expires).toISOString() };
  }

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      const url = new URL(request.url!, this.origin);
      const link = this.#links.get(url.searchParams.get("X-Amz-Signature") ?? "");
      const object = link && this.objects.get(link.name);
      if (!link || request.method !== "GET" || url.pathname !== `/circleup-media/${link.name}` || link.expires <= Date.now()) return response.writeHead(403).end();
      // A cookie, a token or the address of a report has no business here.
      if (request.headers.cookie || request.headers.authorization || request.headers.referer) return response.writeHead(400).end();
      if (!object) return response.writeHead(404).end();
      return response.writeHead(200, { "content-type": object.type }).end(object.bytes);
    });
    await new Promise<void>((resolve) => this.#server!.listen(port, "127.0.0.1", resolve));
    this.origin = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    return this;
  }
}
