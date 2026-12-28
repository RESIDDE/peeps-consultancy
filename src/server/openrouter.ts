import { z } from "zod";

/**
 * Asks a model on OpenRouter for an answer in a fixed shape. A plain `fetch`, like
 * `email.ts`, so there is no SDK to keep current.
 *
 * - `OPENROUTER_API_KEY`: required. Server-side only.
 * - `OPENROUTER_MODEL`: optional. Must accept files and structured outputs.
 */
const DEFAULT_MODEL = "openai/gpt-6.2-sol";

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "file"; file: { filename: string; file_data: string } }
  | { type: "image_url"; image_url: { url: string } };

export class AiError extends Error {}

export const aiConfigured = () => !!process.env.OPENROUTER_API_KEY;
export const aiModel = () => process.env.OPENROUTER_MODEL || DEFAULT_MODEL;

export async function askForJson<T extends z.ZodType>({
  name,
  schema,
  system,
  content,
  maxTokens = 12000,
}: {
  name: string;
  schema: T;
  system: string;
  content: ContentPart[];
  maxTokens?: number;
}): Promise<z.infer<T>> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AiError("OPENROUTER_API_KEY is not set.");

  // The providers' strict modes reject this annotation.
  const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema) };
  delete jsonSchema.$schema;

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(120_000),
    body: JSON.stringify({
      model: aiModel(),
      messages: [
        { role: "system", content: system },
        { role: "user", content },
      ],
      max_tokens: maxTokens,
      reasoning: { effort: "low" },
      response_format: { type: "json_schema", json_schema: { name, strict: true, schema: jsonSchema } },
      plugins: [{ id: "file-parser", pdf: { engine: "native" } }],
      // CVs are personal data: only providers that neither keep nor train on them.
      provider: { require_parameters: true, data_collection: "deny", zdr: true },
    }),
  });

  const body = await res.json().catch(() => null);
  const choice = body?.choices?.[0];
  // A 200 can still carry an error, at the top level or on the choice.
  const error = body?.error ?? choice?.error;
  if (!res.ok || error) throw new AiError(`${name}: OpenRouter ${error?.code ?? res.status}: ${error?.message ?? "no detail"}`);
  if (choice?.finish_reason === "length") throw new AiError(`${name}: the reply was cut off.`);
  if (choice?.finish_reason === "content_filter") throw new AiError(`${name}: ${body.provider ?? "the provider"}'s safety filter stopped the reply.`);
  if (process.env.NODE_ENV !== "production") console.info(`[ai] ${name}: $${body.usage?.cost}, ${body.usage?.completion_tokens} tokens out`);

  let json: unknown;
  try {
    json = JSON.parse(choice?.message?.content ?? "");
  } catch {
    throw new AiError(`${name}: the reply was not JSON.`);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new AiError(`${name}: the reply had the wrong shape.`);
  return parsed.data;
}
