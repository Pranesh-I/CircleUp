// Run the app against the fakes: `node tests/fakes/serve.ts dev` or `... start` (built app).
// Any username signs in. Nothing is stored and nothing leaves this computer.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FakeGateway } from "./gateway.ts";
import { FakeOidc } from "./oidc.ts";

const mode = process.argv[2] === "start" ? "start" : "dev";
const port = process.env.PORT ?? "3200";
const appOrigin = `http://localhost:${port}`;
const root = fileURLToPath(new URL("../..", import.meta.url));

const oidc = await new FakeOidc(appOrigin).start(Number(process.env.FAKE_OIDC_PORT ?? 4210));
const gateway = await new FakeGateway(oidc).start(Number(process.env.FAKE_GATEWAY_PORT ?? 4110));

if (mode === "dev") {
  gateway.register("priya", "Priya Shah");
  gateway.setPlatformAdmin("priya");
  gateway.register("omar", "Omar Haddad");
  gateway.setRole(gateway.addOrganization("Riverside Club"), "omar", "ADMIN");
  gateway.register("ravi", "Ravi Kumar");
  console.log(`Sign in as "priya" (platform administrator), "omar" (administrator of Riverside Club) or "ravi" (no administrator).`);
}

// Started through Node directly, not npm, so that stopping this process also stops the app.
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "--hostname", "localhost", "--port", port], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, APP_ORIGIN: appOrigin, GATEWAY_URL: gateway.origin, OIDC_ISSUER: oidc.origin, OIDC_CLIENT_ID: oidc.clientId, OIDC_CLIENT_SECRET: "" },
});
app.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.kill());
process.on("exit", () => app.kill());
