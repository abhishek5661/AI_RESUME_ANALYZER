const env = require("../config/env");
const { toStrictJsonSchema } = require("./jsonSchema");

async function generateJson({ prompt, schema, name }) {
  if (!env.openaiApiKey) throw new Error("OPENAI_API_KEY is not configured");

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: env.openaiModel,
      input: prompt,
      store: false,
      text: { format: { type: "json_schema", name, strict: true, schema: toStrictJsonSchema(schema) } },
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) throw new Error(`OpenAI request failed (HTTP ${response.status})`);
  const result = await response.json();
  if (result.status !== "completed") throw new Error("OpenAI response was not completed");
  const content = (result.output || []).flatMap((item) => item.content || []);
  const text = content.filter((item) => item.type === "output_text").map((item) => item.text).join("");
  if (!text) throw new Error("OpenAI returned no structured output");

  return { parsed: JSON.parse(text), usage: result.usage || {} };
}

module.exports = { generateJson };
