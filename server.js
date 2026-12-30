const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const AppError = require("./core/AppError");
const CONFIG = require("./static/config");
const AuthService = require("./services/AuthService");
const GeminiRecipeService = require("./services/GeminiRecipeService");
const JsonFileRecipeRepository = require("./repositories/JsonFileRecipeRepository");
const RecipeApi = require("./services/RecipeApi");
const RecipeService = require("./services/RecipeService");
const { readGeminiInstructions, readSecret } = require("./services/RuntimeSecrets");

const ROOT = __dirname;
const STATIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/static/config.js", ["static/config.js", "text/javascript; charset=utf-8"]],
  ["/static/validation.js", ["static/validation.js", "text/javascript; charset=utf-8"]]
]);

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  response.end(JSON.stringify(value));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    let tooLarge = false;
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      if (tooLarge) return;
      size += Buffer.byteLength(chunk);
      if (size > CONFIG.maxRequestBodyBytes) {
        tooLarge = true;
        body = "";
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(new AppError(413, "Запит завеликий."));
        return;
      }
      if (!body) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(body);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          reject(new AppError(400, "Запит має бути JSON-об’єктом."));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new AppError(400, "Запит має неправильний формат."));
      }
    });
    request.on("error", reject);
  });
}

function createApplication() {
  const password = readSecret("password");
  const adminPassword = readSecret("adminPassword");
  const geminiAPIKey = readSecret("geminiAPIKey");
  const instructions = readGeminiInstructions();
  const sessionSecret = process.env.SESSION_SECRET || crypto.createHash("sha256").update(`${password}\0${adminPassword}\0${geminiAPIKey}`).digest("hex");
  const authService = new AuthService(password, adminPassword, sessionSecret);
  const repository = new JsonFileRecipeRepository(path.join(ROOT, "database", "recipes.json"));
  const recipeService = new RecipeService(repository, new GeminiRecipeService(geminiAPIKey, instructions));
  const recipeApi = new RecipeApi(authService, recipeService);

  return http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host || CONFIG.serverHost}`);
    try {
      if (url.pathname.startsWith(`${CONFIG.apiPrefix}/`)) {
        const result = await recipeApi.handle({
          method: request.method,
          pathname: url.pathname,
          cookieHeader: request.headers.cookie,
          isSecure: Boolean(request.socket.encrypted),
          readBody: () => readJsonBody(request)
        });
        if (result.status === 204) {
          response.writeHead(204, { "Cache-Control": "no-store", ...result.headers });
          response.end();
          return;
        }
        sendJson(response, result.status, result.body, result.headers);
        return;
      }

      const file = STATIC_FILES.get(url.pathname);
      if (!file || request.method !== "GET") {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      const contents = fs.readFileSync(path.join(ROOT, file[0]));
      response.writeHead(200, {
        "Content-Type": file[1],
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "same-origin"
      });
      response.end(contents);
    } catch (error) {
      if (response.headersSent || response.destroyed) return;
      if (error instanceof AppError) {
        sendJson(response, error.status, { error: error.message });
        return;
      }
      console.error("Request failed.", error);
      sendJson(response, 500, { error: "На локальній кухні сталася помилка. Спробуй ще раз." });
    }
  });
}

if (require.main === module) {
  const server = createApplication();
  const port = Number(process.env.PORT) || CONFIG.serverPort;
  server.listen(port, CONFIG.serverHost, () => {
    console.log(`${CONFIG.appName} працює: http://${CONFIG.serverHost}:${port}`);
  });
}

module.exports = { createApplication };
