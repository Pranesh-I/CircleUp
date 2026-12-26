import { createApiClient } from "@/lib/api/client";

export const refusal = (status: number, reason: string) => Response.json({ error: { reason, message: `The server said ${reason}` } }, { status });

/** The API with prepared answers, in this order. The last one repeats. An Error means that there is no connection. */
export function fakeApi(...answers: (unknown | Response | Error)[]) {
  const sent: { what: string; key: string | null; body?: unknown }[] = [];
  const api = createApiClient({
    baseUrl: "https://api.test",
    fetch: async (request) => {
      const text = await request.text();
      sent.push({ what: `${request.method} ${new URL(request.url).pathname}`, key: request.headers.get("Idempotency-Key"), ...(text && { body: JSON.parse(text) as unknown }) });
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return answer instanceof Response ? answer.clone() : Response.json(answer ?? {});
    },
  });
  return { api, sent };
}
export const offline = () => new TypeError("Network request failed");
