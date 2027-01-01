import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import AppError from "../../core/AppError.js";
import CONFIG from "../../static/config.js";
import AuthService from "../../services/AuthService.js";
import GeminiRecipeService from "../../services/GeminiRecipeService.js";
import NetlifyBlobRecipeRepository from "../../repositories/NetlifyBlobRecipeRepository.js";
import RecipeApi from "../../services/RecipeApi.js";
import RecipeService from "../../services/RecipeService.js";
import RuntimeSecrets from "../../services/RuntimeSecrets.js";

const { readGeminiInstructions, readSecret } = RuntimeSecrets;

const password = readSecret("password");
const adminPassword = readSecret("adminPassword");
const geminiAPIKey = readSecret("geminiAPIKey");
const sessionSecret = process.env.SESSION_SECRET
  || crypto.createHash("sha256").update(`${password}\0${adminPassword}\0${geminiAPIKey}`).digest("hex");
const authService = new AuthService(password, adminPassword, sessionSecret);
const repository = new NetlifyBlobRecipeRepository(getStore("recipe-book"));
const recipeService = new RecipeService(
  repository,
  new GeminiRecipeService(geminiAPIKey, readGeminiInstructions())
);
const recipeApi = new RecipeApi(authService, recipeService);

async function readJsonBody(request) {
  const body = await request.text();
  if (Buffer.byteLength(body, "utf8") > CONFIG.maxRequestBodyBytes) {
    throw new AppError(413, "Запит завеликий.");
  }
  if (!body) return {};
  try {
    const parsed = JSON.parse(body);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new AppError(400, "Запит має бути JSON-об’єктом.");
    }
    return parsed;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, "Запит має неправильний формат.");
  }
}

function jsonResponse(status, body, extraHeaders = {}) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8"
  });
  for (const [name, value] of Object.entries(extraHeaders)) headers.set(name, value);
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

export default async function handler(request) {
  try {
    const url = new URL(request.url);
    const result = await recipeApi.handle({
      method: request.method,
      pathname: url.pathname,
      cookieHeader: request.headers.get("cookie") || "",
      isSecure: url.protocol === "https:",
      readBody: () => readJsonBody(request)
    });
    return jsonResponse(result.status, result.body, result.headers);
  } catch (error) {
    if (error instanceof AppError) return jsonResponse(error.status, { error: error.message });
    console.error("Netlify API request failed.", error);
    return jsonResponse(500, { error: "На локальній кухні сталася помилка. Спробуй ще раз." });
  }
}

export const config = {
  path: "/api/*"
};
