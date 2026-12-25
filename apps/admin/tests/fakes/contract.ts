import { readFileSync } from "node:fs";
import { Ajv, type ValidateFunction } from "ajv";
import addFormats from "ajv-formats";

type Json = Record<string, unknown>;
interface Operation {
  operationId: string;
  parameters?: Json[];
  requestBody?: { content: { "application/json": { schema: Json } } };
  responses: Record<string, { content?: { "application/json": { schema: Json } } }>;
}
export interface Match {
  operation: string;
  path: Record<string, string>;
}
interface Route {
  method: string;
  pattern: RegExp;
  names: string[];
  literals: number;
  operation: Operation;
}

const document = JSON.parse(readFileSync(new URL("../../../../gateway/openapi/openapi.v1.json", import.meta.url), "utf8")) as Json & {
  paths: Record<string, Record<string, Operation>>;
};

/** Refuse fields the contract does not know, as the gateway does. */
function strict(node: unknown): void {
  if (!node || typeof node !== "object") return;
  const schema = node as Json;
  if (schema.type === "object" && schema.properties && schema.additionalProperties === undefined) schema.additionalProperties = false;
  Object.values(schema).forEach(strict);
}
strict((document.components as Json).schemas);

const ajv = new Ajv({ strict: false });
(addFormats as unknown as (instance: Ajv) => void)(ajv);
ajv.addSchema(document, "api");
const compiled = new Map<string, ValidateFunction>();

function problems(schema: Json, value: unknown): string | undefined {
  const reference = String(schema.$ref);
  if (!reference.startsWith("#/")) throw new Error("expected a named schema");
  let validate = compiled.get(reference);
  if (!validate) compiled.set(reference, (validate = ajv.compile({ $ref: `api${reference}` })));
  return validate(value) ? undefined : ajv.errorsText(validate.errors);
}

const routes: Route[] = Object.entries(document.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({
  method: method.toUpperCase(),
  pattern: new RegExp(`^${path.replace(/\{\w+\}/g, "([^/]+)")}$`),
  names: [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!),
  literals: path.split("/").filter((s) => !s.startsWith("{")).length,
  operation,
}))).sort((a, b) => b.literals - a.literals);
const byId = new Map(routes.map((route) => [route.operation.operationId, route.operation]));

export function match(method: string, pathname: string): Match | undefined {
  for (const route of routes) {
    const values = route.method === method ? route.pattern.exec(pathname) : null;
    if (values) {
      return { operation: route.operation.operationId, path: Object.fromEntries(route.names.map((name, i) => [name, decodeURIComponent(values[i + 1]!)])) };
    }
  }
  return undefined;
}

export function requestProblems(operationId: string, query: URLSearchParams, body: unknown): string | undefined {
  const { parameters = [], requestBody } = byId.get(operationId)!;
  const known = parameters.filter((p) => p.in === "query").map((p) => p.name);
  for (const name of query.keys()) if (!known.includes(name)) return `Unknown query parameter: ${name}`;
  if (!requestBody) return body === undefined || JSON.stringify(body) === "{}" ? undefined : "This operation takes no request body";
  return problems(requestBody.content["application/json"].schema, body);
}

/** The success status, after checking the body. A mistake in the fake must not hide one in the app. */
export function checkResponse(operationId: string, body: unknown): number {
  const { responses } = byId.get(operationId)!;
  const [status, response] = Object.entries(responses).find(([code]) => code.startsWith("2"))!;
  const wrong = problems(response.content!["application/json"].schema, body);
  if (wrong) throw new Error(`the fake's ${operationId} response breaks the contract: ${wrong}`);
  return Number(status);
}
