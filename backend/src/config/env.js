const dotenv = require("dotenv");
const path = require("path");

const envPath = path.resolve(__dirname, "../../.env");

const result = dotenv.config({ path: envPath });

console.log("ENV file path:", envPath);
console.log("ENV file loaded:", !result.error);

const required = ["MONGO_URI", "JWT_SECRET"];

const missing = required.filter((key) => !process.env[key]);

if (missing.length) {
  console.error(`Missing required env vars: ${missing.join(", ")}`);
  process.exit(1);
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  cookieName: process.env.COOKIE_NAME || "arr_token",

  clientOrigins: (
    process.env.CLIENT_ORIGIN ||
    "http://localhost:5173,http://localhost:5174"
  )
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),

  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  geminiFallbackModel: process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash-lite",
  openaiApiKey: process.env.OPENAI_API_KEY || "",
  openaiModel: process.env.OPENAI_MODEL || "gpt-4o-mini",
  ollamaModel: process.env.OLLAMA_MODEL || "qwen2.5:3b",
  isProd: process.env.NODE_ENV === "production",
};

console.log("Configuration exported successfully");
console.log("Mongo URI loaded:", Boolean(module.exports.mongoUri));
