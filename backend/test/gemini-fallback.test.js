const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { Type } = require("@google/genai");

const analysis = {
  atsScore: 70,
  scoreBreakdown: { keywords: 20, formatting: 20, impact: 15, clarity: 15 },
  issues: [{ title: "Impact", severity: "medium", explanation: "Missing metrics", fix: "Add metrics" }],
  strengths: [{ title: "Clear", evidence: "Clear sections" }],
  summary: "A solid start.",
};

function loadService(service, generateContent) {
  const servicePath = require.resolve(`../src/services/${service}`);
  delete require.cache[servicePath];
  const originalLoad = Module._load;
  Module._load = function (request, parent, ...args) {
    if (parent?.filename === servicePath) {
      if (request === "@google/genai") {
        return { Type, GoogleGenAI: class { models = { generateContent }; } };
      }
      if (request === "../config/env") {
        return { geminiApiKey: "test", geminiModel: "primary", geminiFallbackModel: "fallback" };
      }
      if (request === "./openaiService") return { generateJson: async () => { throw new Error("not configured"); } };
      if (request === "./ollamaService") return { analyzeWithOllama: async () => { throw new Error("not available"); } };
    }
    return originalLoad.call(this, request, parent, ...args);
  };
  try {
    return require(servicePath);
  } finally {
    Module._load = originalLoad;
  }
}

test("analysis falls back to the second Gemini model on 503", async () => {
  const calls = [];
  const service = loadService("geminiService", async ({ model }) => {
    calls.push(model);
    if (model === "primary") throw Object.assign(new Error("busy"), { status: 503 });
    return { text: JSON.stringify(analysis), usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 } };
  });
  const result = await service.analyzeResume({ rawText: "Example resume" });
  assert.deepEqual(calls, ["primary", "primary", "fallback"]);
  assert.equal(result.model, "fallback");
  assert.equal(result.analysis.atsScore, 70);
});

test("structured parsing falls back when the primary Gemini model is busy", async () => {
  const calls = [];
  const service = loadService("structuredParser", async ({ model }) => {
    calls.push(model);
    if (model === "primary") throw Object.assign(new Error("busy"), { status: 503 });
    return { text: JSON.stringify({ basics: { name: "Alex" } }) };
  });
  const result = await service.parseResume("Example resume");
  assert.deepEqual(calls, ["primary", "primary", "fallback"]);
  assert.equal(result.basics.name, "Alex");
});

test("analysis falls back when the primary Gemini model times out with 504", async () => {
  const calls = [];
  const service = loadService("geminiService", async ({ model }) => {
    calls.push(model);
    if (model === "primary") throw Object.assign(new Error("deadline exceeded"), { status: 504 });
    return { text: JSON.stringify(analysis) };
  });
  const result = await service.analyzeResume({ rawText: "Example resume" });
  assert.deepEqual(calls, ["primary", "primary", "fallback"]);
  assert.equal(result.model, "fallback");
});

test("structured parsing falls back on a client-side timeout", async () => {
  const calls = [];
  const service = loadService("structuredParser", async ({ model }) => {
    calls.push(model);
    if (model === "primary") throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
    return { text: JSON.stringify({ basics: { name: "Alex" } }) };
  });
  const result = await service.parseResume("Example resume");
  assert.deepEqual(calls, ["primary", "primary", "fallback"]);
  assert.equal(result.basics.name, "Alex");
});

test("a non-capacity Gemini error does not trigger the fallback model", async () => {
  const calls = [];
  const service = loadService("geminiService", async ({ model }) => {
    calls.push(model);
    throw Object.assign(new Error("bad key"), { status: 403 });
  });
  await assert.rejects(service.analyzeResume({ rawText: "Example resume" }), /unavailable/);
  assert.deepEqual(calls, ["primary", "primary"]);
});
