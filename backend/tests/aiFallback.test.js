const { test, mock } = require("node:test");
const assert = require("node:assert/strict");

const envPath = require.resolve("../src/config/env");
const googlePath = require.resolve("@google/genai");
const openaiPath = require.resolve("../src/services/openaiService");
const ollamaPath = require.resolve("../src/services/ollamaService");
const realGoogle = require(googlePath);
const env = { geminiApiKey: "test", geminiModel: "gemini-test", openaiApiKey: "test", openaiModel: "gpt-test", ollamaModel: "qwen-test" };
require.cache[envPath] = { id: envPath, filename: envPath, loaded: true, exports: env };

let geminiGenerate;
class FakeGoogle {
  constructor() { this.models = { generateContent: (...args) => geminiGenerate(...args) }; }
}
require.cache[googlePath].exports = { ...realGoogle, GoogleGenAI: FakeGoogle };

const analysis = {
  atsScore: 70, scoreBreakdown: { keywords: 15, formatting: 20, impact: 15, clarity: 20 },
  issues: [{ title: "Issue", severity: "low", explanation: "Explanation", fix: "Fix" }],
  strengths: [{ title: "Strength", evidence: "Evidence" }],
  bulletRewrites: [], keywordsPresent: [], keywordsMissing: [], summary: "Summary",
};
const parsedResume = {
  basics: { name: "Test", title: "", location: "", email: "", phone: "", links: [] },
  summary: "", experience: [], education: [], skills: [], projects: [],
  certifications: [], languages: [], interests: [],
};

test("Analysis falls back from GPT to Ollama to Gemini; parsing remains Gemini first", async () => {
  let fallbackCalls = 0;
  let openaiFails = false;
  let ollamaCalls = 0;
  let ollamaFails = false;
  require.cache[openaiPath] = { id: openaiPath, filename: openaiPath, loaded: true, exports: {
    generateJson: async ({ name }) => {
      fallbackCalls++;
      if (openaiFails && name === "resume_analysis") throw new Error("unavailable");
      return { parsed: name === "resume_analysis" ? analysis : parsedResume, usage: { input_tokens: 10, output_tokens: 20 } };
    },
  } };
  require.cache[ollamaPath] = { id: ollamaPath, filename: ollamaPath, loaded: true, exports: {
    analyzeWithOllama: async () => {
      ollamaCalls++;
      if (ollamaFails) throw new Error("unavailable");
      return { parsed: analysis, promptTokens: 30, responseTokens: 40 };
    },
  } };
  const { analyzeResume } = require("../src/services/geminiService");
  const { parseResume } = require("../src/services/structuredParser");
  let geminiCalls = 0;
  geminiGenerate = async () => { geminiCalls++; return { text: JSON.stringify(analysis), usageMetadata: { promptTokenCount: 4 } }; };
  const result = await analyzeResume({ rawText: "example" });
  assert.equal(result.model, "gpt-test");
  assert.equal(result.promptTokens, 10);
  assert.equal(geminiCalls, 0);
  assert.equal(ollamaCalls, 0);
  openaiFails = true;
  const local = await analyzeResume({ rawText: "example" });
  assert.equal(local.model, "ollama/qwen-test");
  assert.equal(local.promptTokens, 30);
  assert.equal(geminiCalls, 0);
  ollamaFails = true;
  assert.equal((await analyzeResume({ rawText: "example" })).model, "gemini-test");
  assert.equal(geminiCalls, 1);
  geminiGenerate = async () => ({ text: JSON.stringify(parsedResume) });
  assert.equal((await parseResume("example")).basics.name, "Test");
  assert.equal(fallbackCalls, 3);
  geminiGenerate = async () => { throw new Error("unavailable"); };
  await assert.rejects(analyzeResume({ rawText: "example" }), /analysis is unavailable/);
  assert.equal((await parseResume("example")).basics.name, "Test");
  assert.equal(fallbackCalls, 5);
});

test("Ollama receives a structured schema and returns token counts", async () => {
  delete require.cache[ollamaPath];
  const restore = mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "http://127.0.0.1:11434/api/chat");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "qwen-test");
    assert.equal(body.stream, true);
    assert.equal(body.format.type, "object");
    const lines = [
      JSON.stringify({ done: false, message: { content: '{"value":' } }),
      JSON.stringify({ done: true, done_reason: "stop", message: { content: '"ok"}' }, prompt_eval_count: 4, eval_count: 8 }),
    ].join("\n");
    return { ok: true, body: (async function* () { yield Buffer.from(lines.slice(0, 13)); yield Buffer.from(lines.slice(13)); })() };
  });
  try {
    const { analyzeWithOllama } = require("../src/services/ollamaService");
    const result = await analyzeWithOllama({ prompt: "test", schema: { type: "OBJECT", properties: { value: { type: "STRING" } } } });
    assert.equal(result.parsed.value, "ok");
    assert.equal(result.promptTokens, 4);
    assert.equal(result.responseTokens, 8);
  } finally { restore.mock.restore(); }
});

test("OpenAI request uses strict schema and handles returned output", async () => {
  delete require.cache[openaiPath];
  const restore = mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.deepEqual(body.text.format.schema.required, ["value"]);
    assert.equal(body.text.format.schema.additionalProperties, false);
    return { ok: true, json: async () => ({ status: "completed", output: [{ content: [{ type: "output_text", text: '{"value":"ok"}' }] }], usage: {} }) };
  });
  try {
    const { generateJson } = require("../src/services/openaiService");
    const result = await generateJson({ prompt: "test", name: "test", schema: { type: "OBJECT", properties: { value: { type: "STRING" } } } });
    assert.equal(result.parsed.value, "ok");
  } finally { restore.mock.restore(); }
});
