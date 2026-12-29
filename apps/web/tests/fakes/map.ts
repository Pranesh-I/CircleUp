import http from "node:http";
import type { AddressInfo } from "node:net";

/** A map provider for tests: the current tiles, letters, and what a visitor from the web app's server tells it. */
export class FakeMap {
  origin = "";
  readonly requests: { path: string; headers: http.IncomingHttpHeaders }[] = [];
  mode: "ok" | "down" | "slow" | "huge" | "redirect" | "elsewhere" | "cut" = "ok";
  /** With "cut": so many connections end without an answer. */
  cuts = 0;
  #server?: http.Server;

  async start(port = 0): Promise<this> {
    this.#server = http.createServer((request, response) => {
      const path = request.url!;
      this.requests.push({ path, headers: request.headers });
      const send = (status: number, type: string, body: string | Buffer) => { response.writeHead(status, { "content-type": type }).end(body); };
      if (this.mode === "cut" && this.cuts > 0) { this.cuts -= 1; request.socket.destroy(); return; }
      if (this.mode === "slow") return;
      if (this.mode === "down") return send(503, "text/plain", "");
      if (this.mode === "redirect") { response.writeHead(302, { location: "http://127.0.0.1:9/secret" }).end(); return; }
      if (path === "/planet") {
        const place = this.mode === "elsewhere" ? "http://127.0.0.1:9/other" : `${this.origin}/planet/20261220_080001_pt`;
        return send(200, "application/json", JSON.stringify({ tilejson: "3.0.0", tiles: [`${place}/{z}/{x}/{y}.pbf`] }));
      }
      if (/^\/planet\/20261220_080001_pt\/\d+\/\d+\/\d+\.pbf$/.test(path)) return send(200, "application/x-protobuf", this.mode === "huge" ? Buffer.alloc(2_000_001) : Buffer.alloc(0));
      if (/^\/fonts\/Noto%20Sans%20Regular\/\d+-\d+\.pbf$/.test(path)) return send(200, "application/x-protobuf", Buffer.alloc(0));
      return send(404, "text/plain", "");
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
}
