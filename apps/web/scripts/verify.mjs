#!/usr/bin/env node
// Run the web checks in parallel and print the output of those that fail.
//
// Usage: node scripts/verify.mjs              everything; the browser tests run after the build
//        node scripts/verify.mjs lint types   only these
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const checks = {
  contract: ["api:check"],
  lint: ["lint"],
  types: ["typecheck"],
  unit: ["test"],
  build: ["build"],
  e2e: ["test:e2e"],
};
const chosen = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks);
const unknown = chosen.filter((name) => !checks[name]);
if (unknown.length) {
  console.error(`unknown checks: ${unknown.join(", ")}; choose from ${Object.keys(checks).join(", ")}`);
  process.exit(2);
}

function run(name) {
  const started = performance.now();
  return new Promise((resolve) => {
    // One fixed command string: npm is a .cmd file on Windows and needs a shell.
    const child = spawn(`npm run --silent ${checks[name][0]}`, { cwd: root, shell: true });
    let output = "";
    child.stdout.on("data", (data) => { output += data; });
    child.stderr.on("data", (data) => { output += data; });
    child.on("close", (status) => {
      if (status !== 0) console.log(`\n--- ${name} ---\n${output.trim()}`);
      resolve({ name, status, seconds: ((performance.now() - started) / 1000).toFixed(1) });
    });
  });
}

const build = chosen.includes("build") ? run("build") : Promise.resolve({ status: 0 });
const results = await Promise.all(chosen.map(async (name) => {
  if (name === "build") return build;
  if (name === "e2e" && (await build).status !== 0) return { name, status: 1, seconds: "0, not run" };
  return run(name);
}));
console.log("");
for (const { name, status, seconds } of results) console.log(`${status === 0 ? "PASS" : "FAIL"}: ${name} (${seconds}s)`);
process.exit(results.some((r) => r.status !== 0) ? 1 : 0);
