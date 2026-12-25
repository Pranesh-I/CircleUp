#!/usr/bin/env node
// Run the mobile checks in parallel and print the output of those that fail. None needs a phone.
//
// Usage: node scripts/verify.mjs              everything
//        node scripts/verify.mjs lint types   only these
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const checks = { contract: "api:check", lint: "lint", types: "typecheck", unit: "test", bundle: "bundle" };
const chosen = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks);
const unknown = chosen.filter((name) => !checks[name]);
if (unknown.length) {
  console.error(`unknown checks: ${unknown.join(", ")}; choose from ${Object.keys(checks).join(", ")}`);
  process.exit(2);
}
const results = await Promise.all(chosen.map((name) => new Promise((resolve) => {
  const started = performance.now();
  // One fixed command string: npm is a .cmd file on Windows and needs a shell.
  const child = spawn(`npm run --silent ${checks[name]}`, { cwd: root, shell: true });
  let output = "";
  child.stdout.on("data", (data) => { output += data; });
  child.stderr.on("data", (data) => { output += data; });
  child.on("close", (status) => {
    if (status !== 0) console.log(`\n--- ${name} ---\n${output.trim()}`);
    console.log(`${status === 0 ? "PASS" : "FAIL"}: ${name} (${((performance.now() - started) / 1000).toFixed(1)}s)`);
    resolve(status);
  });
})));
process.exit(results.some((status) => status !== 0) ? 1 : 0);
