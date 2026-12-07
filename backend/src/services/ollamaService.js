const env = require("../config/env");
const { toStrictJsonSchema } = require("./jsonSchema");

async function analyzeWithOllama({ prompt, schema }) {
  const response = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.ollamaModel,
      messages: [{ role: "user", content: prompt }],
      stream: true,
      format: toStrictJsonSchema(schema),
    }),
    // Local CPU inference can take several minutes for a complete analysis.
    signal: AbortSignal.timeout(600000),
  });
  if (!response.ok) throw new Error(`Ollama request failed (HTTP ${response.status})`);
  if (!response.body) throw new Error("Ollama returned an empty response");
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let result;
  const readLine = (line) => {
    if (!line.trim()) return;
    const item = JSON.parse(line);
    if (item.error) throw new Error("Ollama generation failed");
    content += item.message?.content || "";
    if (item.done) result = item;
  };
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) readLine(line);
  }
  buffer += decoder.decode();
  if (buffer.trim()) readLine(buffer);
  if (!result || !content || (result.done_reason && result.done_reason !== "stop")) {
    throw new Error("Ollama returned an incomplete response");
  }
  return {
    parsed: JSON.parse(content),
    promptTokens: result.prompt_eval_count,
    responseTokens: result.eval_count,
  };
}

module.exports = { analyzeWithOllama };
