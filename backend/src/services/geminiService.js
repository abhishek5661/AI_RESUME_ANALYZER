const { GoogleGenAI, Type } = require("@google/genai");
const { z } = require("zod");

const env = require("../config/env");
const ApiError = require("../utils/ApiError");
const { generateJson } = require("./openaiService");
const { analyzeWithOllama } = require("./ollamaService");

const ai = env.geminiApiKey
  ? new GoogleGenAI({ apiKey: env.geminiApiKey })
  : null;

const responseSchema = {
  type: Type.OBJECT,

  required: [
    "atsScore",
    "scoreBreakdown",
    "issues",
    "strengths",
    "bulletRewrites",
    "keywordsPresent",
    "keywordsMissing",
    "summary",
  ],

  properties: {
    atsScore: {
      type: Type.NUMBER,
      description: "ATS-readiness score from 0 to 100",
    },

    scoreBreakdown: {
      type: Type.OBJECT,
      required: ["keywords", "formatting", "impact", "clarity"],
      properties: {
        keywords: {
          type: Type.NUMBER,
          description: "0–25",
        },
        formatting: {
          type: Type.NUMBER,
          description: "0–25",
        },
        impact: {
          type: Type.NUMBER,
          description: "0–25",
        },
        clarity: {
          type: Type.NUMBER,
          description: "0–25",
        },
      },
    },

    issues: {
      type: Type.ARRAY,
      description: "Exactly 5 prioritized issues",
      items: {
        type: Type.OBJECT,
        required: ["title", "severity", "explanation", "fix"],
        properties: {
          title: { type: Type.STRING },
          severity: {
            type: Type.STRING,
            enum: ["low", "medium", "high"],
          },
          explanation: { type: Type.STRING },
          fix: { type: Type.STRING },
        },
      },
    },

    strengths: {
      type: Type.ARRAY,
      description: "Exactly 5 strengths",
      items: {
        type: Type.OBJECT,
        required: ["title", "evidence"],
        properties: {
          title: { type: Type.STRING },
          evidence: { type: Type.STRING },
        },
      },
    },

    bulletRewrites: {
      type: Type.ARRAY,
      description: "5–10 weak bullets rewritten to be stronger and ATS-friendly",
      items: {
        type: Type.OBJECT,
        required: [
          "section",
          "original",
          "rewritten",
          "rationale",
        ],
        properties: {
          section: { type: Type.STRING },
          original: { type: Type.STRING },
          rewritten: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
      },
    },

    keywordsPresent: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },

    keywordsMissing: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },

    summary: {
      type: Type.STRING,
      description: "One short paragraph overall verdict",
    },
  },
};
const analysisValidator = z.object({
  atsScore: z.number().min(0).max(100),

  scoreBreakdown: z.object({
    keywords: z.number().min(0).max(25),
    formatting: z.number().min(0).max(25),
    impact: z.number().min(0).max(25),
    clarity: z.number().min(0).max(25),
  }),

  issues: z
    .array(
      z.object({
        title: z.string(),
        severity: z.enum(["low", "medium", "high"]),
        explanation: z.string(),
        fix: z.string(),
      })
    )
    .min(1),

  strengths: z
    .array(
      z.object({
        title: z.string(),
        evidence: z.string(),
      })
    )
    .min(1),

  bulletRewrites: z
    .array(
      z.object({
        section: z.string(),
        original: z.string(),
        rewritten: z.string(),
        rationale: z.string(),
      })
    )
    .default([]),

  keywordsPresent: z.array(z.string()).default([]),

  keywordsMissing: z.array(z.string()).default([]),

  summary: z.string(),
});

function buildPrompt({ rawText, targetRole }) {
  return [
    "You are a senior technical recruiter and ATS expert reviewing a resume.",
    targetRole
      ? `Target role: ${targetRole}.`
      : "No specific target role was provided – assess for the role the candidate appears to be aiming for.",
    "",
    "Score the resume from 0–100 based on ATS readiness (keyword match, parseable formatting, quantified impact, clarity).",
    "Return exactly 5 prioritized issues, 5 standout strengths, and 5–10 weak bullets rewritten to be stronger, quantified, and ATS-friendly.",
    "Rewrites must preserve the original meaning. Each rewrite needs a one-line rationale.",
    "Identify keywords clearly present and notable keywords missing for the apparent target role.",
    "Be specific and evidence-based – cite phrasing from the resume in explanations.",
    "",
    "RESUME TEXT:",
    "----------",
    rawText,
    "----------",
  ].join("\n");
}

async function callGemini(prompt, model) {
  const result = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }],
      },
    ],
    config: {
      httpOptions: { timeout: 20000, retryOptions: { attempts: 1 } },
      responseMimeType: "application/json",
      responseSchema,
      temperature: 0.4,
    },
  });

  const text =
    typeof result.text === "function"
      ? result.text()
      : result.text;

  if (!text) throw new Error("Empty response from Gemini");

  return {
    text,
    usage: result.usageMetadata || {},
  };
}

async function analyzeResume({ rawText, targetRole }) {
  const prompt = buildPrompt({ rawText, targetRole });

  let openaiFailed = false;
  if (env.openaiApiKey) {
    try {
      const { parsed, usage } = await generateJson({ prompt, schema: responseSchema, name: "resume_analysis" });
      return {
        analysis: analysisValidator.parse(parsed),
        model: env.openaiModel,
        promptTokens: usage.input_tokens,
        responseTokens: usage.output_tokens,
      };
    } catch (err) {
      openaiFailed = true;
      console.error("OpenAI analysis failed:", err.message);
    }
  }

  let ollamaFailed = false;
  if (!env.isProd) {
    try {
      const { parsed, promptTokens, responseTokens } = await analyzeWithOllama({ prompt, schema: responseSchema });
      return {
        analysis: analysisValidator.parse(parsed),
        model: `ollama/${env.ollamaModel}`,
        promptTokens,
        responseTokens,
      };
    } catch (err) {
      ollamaFailed = true;
      console.error("Ollama analysis failed:", err.message);
    }
  }

  let lastErr;

  const models = [...new Set([env.geminiModel, env.geminiFallbackModel].filter(Boolean))];
  for (const model of ai ? models : []) {
    const attempts = model === env.geminiModel ? 2 : 1;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const { text, usage } = await callGemini(prompt, model);

        const parsed = JSON.parse(text);

        const validated = analysisValidator.parse(parsed);

        return {
          analysis: validated,
          model,
          promptTokens: usage.promptTokenCount,
          responseTokens: usage.candidatesTokenCount,
        };
      } catch (err) {
        lastErr = err;

        if (attempt === attempts) break;
      }
    }
    // A second model can help with model-specific capacity or quota errors.
    if (![429, 503].includes(Number(lastErr?.status))) break;
  }

  if (lastErr) console.error("Gemini analysis failed:", lastErr.message);
  if (openaiFailed || ollamaFailed || lastErr) throw ApiError.internal("Resume analysis is unavailable. Check the AI providers and try again.");
  throw ApiError.internal("Resume analysis is unavailable. Check the AI provider configuration.");
}

module.exports = { analyzeResume };
