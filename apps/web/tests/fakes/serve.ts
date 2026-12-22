// Run the app against the fakes: `node tests/fakes/serve.ts dev` or `... start` (built app).
// Any username signs in. Nothing is stored and nothing leaves this computer.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FakeOidc } from "./oidc.ts";

const mode = process.argv[2] === "start" ? "start" : "dev";
const port = process.env.PORT ?? "3000";
const appOrigin = `http://localhost:${port}`;
const root = fileURLToPath(new URL("../..", import.meta.url));

const oidc = await new FakeOidc(appOrigin).start(Number(process.env.FAKE_OIDC_PORT ?? 4200));

// Started through Node directly, not npm, so that stopping this process also stops the app.
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "--hostname", "localhost", "--port", port], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    APP_ORIGIN: appOrigin,
    GATEWAY_URL: "http://127.0.0.1:4100",
    OIDC_ISSUER: oidc.origin,
    OIDC_CLIENT_ID: oidc.clientId,
    OIDC_CLIENT_SECRET: "",
  },
});
app.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.kill());
process.on("exit", () => app.kill());
