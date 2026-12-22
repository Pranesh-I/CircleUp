# Status: feat/web (Wave 1, member web)

Tasks CU-041 to CU-046. The repository defines no complete acceptance criteria per task, so
the criteria below were written before each task was started. They derive from the
[implementation requirements](../requirements/implementation-requirements.md), the
[ADR register](../adr/README.md), the [business rules](../requirements/business-rules-v1.md)
and the [API contracts](../api-contracts.md).

Status values: OPEN, DONE, BLOCKED. DONE means every criterion was met and its checks ran
and passed.

| Task | Status | Evidence |
| --- | --- | --- |
| CU-041 | DONE | `tests/unit/api-client.test.ts`, `tests/unit/config.test.ts`, contract drift check, production build |
| CU-042 | OPEN | |
| CU-043 | OPEN | |
| CU-044 | OPEN | |
| CU-045 | OPEN | |
| CU-046 | OPEN | |

## Acceptance criteria

### CU-041: scaffold

1. A Next.js, TypeScript (strict) and Tailwind app in `apps/web` builds for production, with
   exact, locked dependencies and no known vulnerability.
2. The API types are generated from the frozen `openapi.v1.json`, and a check detects drift.
3. The API client creates one `Idempotency-Key` per user action and repeats it on a retry. A
   write without a key is refused before it is sent.
4. Every failure, including one that is not in the gateway's format, becomes one error type.
5. The route layout separates public pages from member pages. Every page has a
   Content-Security-Policy with a nonce per request.
6. The app refuses to start with missing or unsafe configuration. No setting reaches the browser.
