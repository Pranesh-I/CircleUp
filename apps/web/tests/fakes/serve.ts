// Run the app against the fakes: `node tests/fakes/serve.ts dev` or `... start` (built app).
// Any username signs in. Nothing is stored and nothing leaves this computer.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FakeGateway } from "./gateway.ts";
import { FakeLiveKit } from "./livekit.ts";
import { FakeMap } from "./map.ts";
import { FakeOidc } from "./oidc.ts";
import { FakeStorage } from "./storage.ts";

const mode = process.argv[2] === "start" ? "start" : "dev";
const port = process.env.PORT ?? "3000";
const appOrigin = `http://localhost:${port}`;
const root = fileURLToPath(new URL("../..", import.meta.url));

const oidc = await new FakeOidc(appOrigin).start(Number(process.env.FAKE_OIDC_PORT ?? 4200));
const storage = await new FakeStorage(appOrigin).start(Number(process.env.FAKE_STORAGE_PORT ?? 4300));
// LIVEKIT_ORIGIN="" shows the app without calls.
const livekit = process.env.LIVEKIT_ORIGIN === "" ? undefined : await new FakeLiveKit().start(Number(process.env.FAKE_LIVEKIT_PORT ?? 4500));
const gateway = await new FakeGateway(oidc, storage, livekit).start(Number(process.env.FAKE_GATEWAY_PORT ?? 4100));
const map = await new FakeMap().start(Number(process.env.FAKE_MAP_PORT ?? 4400));

if (mode === "dev") {
  gateway.register("asha", "Asha");
  gateway.register("ravi", "Ravi");
  const hikers = gateway.createGroup("Weekend hikers", ["asha", "ravi"]);
  ["Morning at the ridge", "Lake view", "Last light", "The long way down"].forEach((caption, i) => gateway.addPhoto(hikers, i % 2 ? "ravi" : "asha", caption, i));
  gateway.addExpense(hikers, "asha", "Train tickets", "100000", ["asha", "ravi"]);
  gateway.addEvent(hikers, "ravi", "Sunrise walk", 3 * 1440, { place: { name: "Old bridge" }, reminderMinutesBefore: [60] });
  gateway.pinAs(hikers, "ravi", "Meeting point", 12.9716, 77.5946);
  gateway.shareAs(hikers, "ravi", 12.975, 77.6);
  console.log(`Sign in as "asha" or "ravi", who have accounts, or as anybody else to register.
Registration link: ${appOrigin}/onboarding#${gateway.inviteToOrganization()}
Contact verification code: 123456`);
}

// Started through Node directly, not npm, so that stopping this process also stops the app.
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "--hostname", "localhost", "--port", port], {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    APP_ORIGIN: appOrigin,
    GATEWAY_URL: gateway.origin,
    STORAGE_ORIGIN: storage.origin,
    MAP_ORIGIN: process.env.MAP_ORIGIN ?? map.origin,
    LIVEKIT_ORIGIN: livekit?.origin ?? "",
    OIDC_ISSUER: oidc.origin,
    OIDC_CLIENT_ID: oidc.clientId,
    OIDC_CLIENT_SECRET: "",
  },
});
app.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => app.kill());
process.on("exit", () => app.kill());
