// Run the app against the fakes: `node tests/fakes/serve.ts dev` or `... start` (built app).
// Any username signs in. Nothing is stored and nothing leaves this computer.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FakeGateway } from "./gateway.ts";
import { FakeOidc } from "./oidc.ts";
import { FakeStorage } from "./storage.ts";

const mode = process.argv[2] === "start" ? "start" : "dev";
const port = process.env.PORT ?? "3200";
const appOrigin = `http://localhost:${port}`;
const root = fileURLToPath(new URL("../..", import.meta.url));

const oidc = await new FakeOidc(appOrigin).start(Number(process.env.FAKE_OIDC_PORT ?? 4210));
const storage = await new FakeStorage().start(Number(process.env.FAKE_STORAGE_PORT ?? 4310));
const gateway = await new FakeGateway(oidc, storage).start(Number(process.env.FAKE_GATEWAY_PORT ?? 4110));

if (mode === "dev") {
  const world = gateway.worldOf("demo.priya");
  world.register("demo.priya", "Priya Shah");
  world.setPlatformAdmin("demo.priya");
  world.register("demo.omar", "Omar Haddad");
  world.setRole(world.addOrganization("Riverside Club"), "demo.omar", "ADMIN");
  world.addOrganization("Hill School", "DE");
  world.register("demo.ravi", "Ravi Kumar");
  world.setRole(world.addOrganization("Lake Rowers"), "demo.ravi", "MEMBER");
  const hikers = world.addGroup("Weekend Hikers", ["demo.ravi", "demo.omar"]);
  world.addReport("demo.omar", hikers, "PHOTO", { category: "INAPPROPRIATE_CONTENT", details: "This does not belong here." });
  world.addReport("demo.omar", hikers, "ACCOUNT", { subject: "demo.ravi", category: "SPAM" });
  console.log(`Sign in as "demo.priya" (platform administrator), "demo.omar" (administrator of Riverside Club) or "demo.ravi" (no administrator).`);
}

// Started through Node directly, not npm, so that stopping this process also stops the app.
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "--hostname", "localhost", "--port", port], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, APP_ORIGIN: appOrigin, GATEWAY_URL: gateway.origin, STORAGE_ORIGIN: storage.origin, OIDC_ISSUER: oidc.origin, OIDC_CLIENT_ID: oidc.clientId, OIDC_CLIENT_SECRET: "" },
});
app.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.kill());
process.on("exit", () => app.kill());
