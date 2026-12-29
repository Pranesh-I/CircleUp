#!/usr/bin/env node
// Run the admin checks in parallel and print the output of those that fail.
//
// Usage: node scripts/verify.mjs              everything
//        node scripts/verify.mjs lint types   only these
//
// "build" also type-checks every file, tests included, so "types" is only for quick checks
// without a build. The browser tests run last and alone: on a busy computer they time out.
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
const chosen = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks).filter((name) => name !== "types");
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
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`${status === 0 ? "PASS" : "FAIL"}: ${name} (${seconds}s)`);
      resolve({ name, status });
    });
  });
}

const results = [];
// The build and the type check write the same generated files, so they take turns.
if (chosen.includes("types")) results.push(await run("types"));
results.push(...await Promise.all(chosen.filter((name) => name !== "types" && name !== "e2e").map(run)));
if (chosen.includes("e2e")) {
  const built = results.find((r) => r.name === "build")?.status ?? 0;
  if (built !== 0) console.log("FAIL: e2e (not run, because the build failed)");
  results.push(built === 0 ? await run("e2e") : { name: "e2e", status: 1 });
}
process.exit(results.some((r) => r.status !== 0) ? 1 : 0);
