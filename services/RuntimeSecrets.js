const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const PRIVATE_DIR = path.join(ROOT, "private");
const ENV_NAMES = {
  password: "RECIPE_USER_PASSWORD",
  adminPassword: "RECIPE_ADMIN_PASSWORD",
  geminiAPIKey: "GEMINI_API_KEY"
};

function readSecret(name) {
  const environmentName = ENV_NAMES[name];
  if (!environmentName) throw new Error(`Unknown secret name: ${name}.`);
  const environmentValue = process.env[environmentName];
  if (environmentValue) return environmentValue;

  const secretFile = path.join(PRIVATE_DIR, "secrets.js");
  if (!fs.existsSync(secretFile)) throw new Error(`Missing ${environmentName} environment variable.`);
  const contents = fs.readFileSync(secretFile, "utf8");
  const match = contents.match(new RegExp(`(?:const|let|var)\\s+${name}\\s*=\\s*["']([^"']*)["']`));
  if (!match || !match[1]) throw new Error(`Missing ${name} in private/secrets.js.`);
  return match[1];
}

function readGeminiInstructions() {
  if (process.env.GEMINI_INSTRUCTIONS) return process.env.GEMINI_INSTRUCTIONS;
  const instructionsFile = path.join(PRIVATE_DIR, "ai-instructions.md");
  if (!fs.existsSync(instructionsFile)) throw new Error("Missing GEMINI_INSTRUCTIONS environment variable.");
  return fs.readFileSync(instructionsFile, "utf8");
}

module.exports = { readSecret, readGeminiInstructions };
