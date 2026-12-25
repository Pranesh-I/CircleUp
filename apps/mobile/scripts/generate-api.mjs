#!/usr/bin/env node
// Generate the TypeScript API types from the gateway's OpenAPI document.
//
// Usage: node scripts/generate-api.mjs [--check]
import fs from "node:fs/promises";
import openapiTS, { astToString } from "openapi-typescript";

const source = new URL("../../../gateway/openapi/openapi.v1.json", import.meta.url);
const target = new URL("../src/lib/api/schema.ts", import.meta.url);

const ast = await openapiTS(JSON.parse(await fs.readFile(source, "utf8")));
const generated = `// Generated from gateway/openapi/openapi.v1.json by scripts/generate-api.mjs. Do not edit.\n${astToString(ast)}`
  .replaceAll("\r\n", "\n");

if (process.argv.includes("--check")) {
  const current = await fs.readFile(target, "utf8").catch(() => "");
  if (current.replaceAll("\r\n", "\n") !== generated) {
    console.error("src/lib/api/schema.ts does not match the contract. Run: npm run api:generate");
    process.exit(1);
  }
  console.log("API types match the contract");
} else {
  await fs.writeFile(target, generated);
}
