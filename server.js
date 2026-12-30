const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const AppError = require("./core/AppError");
const CONFIG = require("./static/config");
const AuthService = require("./services/AuthService");
const GeminiRecipeService = require("./services/GeminiRecipeService");
const JsonFileRecipeRepository = require("./repositories/JsonFileRecipeRepository");
const RecipeService = require("./services/RecipeService");

const ROOT = __dirname;
const PRIVATE_DIR = path.join(ROOT, "private");
const STATIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/static/config.js", ["static/config.js", "text/javascript; charset=utf-8"]],
  ["/static/validation.js", ["static/validation.js", "text/javascript; charset=utf-8"]]
]);

function readSecret(name) {
  const contents = fs.readFileSync(path.join(PRIVATE_DIR, "secrets.js"), "utf8");
  const match = contents.match(new RegExp(`(?:const|let|var)\\s+${name}\\s*=\\s*["']([^"']*)["']`));
  if (!match || !match[1]) throw new Error(`Missing ${name} in private/secrets.js.`);
  return match[1];
}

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

function decodePath(pathname) {
  try {
    return pathname.split("/").map((part) => decodeURIComponent(part));
  } catch {
    throw new AppError(400, "Адреса запиту має неправильний формат.");
  }
}

function createApplication() {
  const password = readSecret("password");
  const adminPassword = readSecret("adminPassword");
  const geminiAPIKey = readSecret("geminiAPIKey");
  const instructions = fs.readFileSync(path.join(PRIVATE_DIR, "ai-instructions.md"), "utf8");
  const sessionSecret = process.env.SESSION_SECRET || crypto.createHash("sha256").update(`${password}\0${adminPassword}\0${geminiAPIKey}`).digest("hex");
  const authService = new AuthService(password, adminPassword, sessionSecret);
  const repository = new JsonFileRecipeRepository(path.join(ROOT, "database", "recipes.json"));
  const recipeService = new RecipeService(repository, new GeminiRecipeService(geminiAPIKey, instructions));

  async function handleApi(request, response, url) {
    if (request.method === "POST" && url.pathname === CONFIG.apiLoginPath) {
      const body = await readJsonBody(request);
      const role = authService.authenticatePassword(body.password);
      if (!role) {
        sendJson(response, 401, { error: "Не той пароль. Спробуй ще раз!" });
        return;
      }
      sendJson(response, 200, { authenticated: true, role }, {
        "Set-Cookie": authService.createSessionCookie(role, Boolean(request.socket.encrypted))
      });
      return;
    }

    if (request.method === "POST" && url.pathname === CONFIG.apiLogoutPath) {
      sendJson(response, 200, { authenticated: false }, {
        "Set-Cookie": authService.clearSessionCookie(Boolean(request.socket.encrypted))
      });
      return;
    }

    if (request.method === "GET" && url.pathname === CONFIG.apiSessionPath) {
      const role = authService.getRole(request.headers.cookie);
      if (!role) {
        sendJson(response, 401, { authenticated: false });
        return;
      }
      sendJson(response, 200, { authenticated: true, role });
      return;
    }

    const role = authService.getRole(request.headers.cookie);
    if (!role) {
      sendJson(response, 401, { error: "Увійди, щоб продовжити." });
      return;
    }
    const requireRole = (requiredRole) => {
      if (role !== requiredRole) {
        const message = requiredRole === "admin"
          ? "Видаляти рецепти може лише супер-адмін."
          : "Ця дія доступна лише звичайному користувачу.";
        throw new AppError(403, message);
      }
    };

    if (request.method === "GET" && url.pathname === CONFIG.apiRecipesPath) {
      sendJson(response, 200, { recipes: recipeService.list().map((recipe) => recipe.toJSON()) });
      return;
    }

    if (request.method === "POST" && url.pathname === CONFIG.apiRecipesPath) {
      requireRole("user");
      const body = await readJsonBody(request);
      const recipe = recipeService.create(body.adventureName);
      sendJson(response, 201, { recipe: recipe.toJSON() });
      return;
    }

    if (request.method === "POST" && url.pathname === CONFIG.apiImportRecipesPath) {
      requireRole("user");
      const body = await readJsonBody(request);
      const importedRecipes = recipeService.importLegacy(body.recipes);
      sendJson(response, 200, { recipes: importedRecipes.map((recipe) => recipe.toJSON()) });
      return;
    }

    const recipePathPrefix = `${CONFIG.apiRecipesPath}/`;
    if (!url.pathname.startsWith(recipePathPrefix)) {
      sendJson(response, 404, { error: "Сторінку не знайдено." });
      return;
    }
    const parts = decodePath(url.pathname.slice(recipePathPrefix.length));
    const recipeId = parts[0];
    if (!recipeId) {
      sendJson(response, 404, { error: "Сторінку не знайдено." });
      return;
    }

    if (request.method === "PATCH" && parts.length === 1) {
      requireRole("user");
      const body = await readJsonBody(request);
      const recipe = recipeService.rename(recipeId, body.adventureName);
      sendJson(response, 200, { recipe: recipe.toJSON() });
      return;
    }

    if (request.method === "DELETE" && parts.length === 1) {
      requireRole("admin");
      recipeService.delete(recipeId);
      response.writeHead(204, { "Cache-Control": "no-store" });
      response.end();
      return;
    }

    if (request.method === "POST" && parts.length === 2 && parts[1] === CONFIG.apiIngredientSegment) {
      requireRole("user");
      const body = await readJsonBody(request);
      const recipe = recipeService.addIngredient(recipeId, body.ingredient);
      sendJson(response, 200, { recipe: recipe.toJSON() });
      return;
    }

    if (request.method === "DELETE" && parts.length === 3 && parts[1] === CONFIG.apiIngredientSegment) {
      requireRole("user");
      const index = Number(parts[2]);
      const recipe = recipeService.removeIngredient(recipeId, index);
      sendJson(response, 200, { recipe: recipe.toJSON() });
      return;
    }

    if (request.method === "POST" && parts.length === 2 && parts[1] === CONFIG.apiGenerateSegment) {
      requireRole("user");
      sendJson(response, 200, await recipeService.generate(recipeId));
      return;
    }

    sendJson(response, 404, { error: "Сторінку не знайдено." });
  }

  return http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host || CONFIG.serverHost}`);
    try {
      if (url.pathname.startsWith(`${CONFIG.apiPrefix}/`)) {
        await handleApi(request, response, url);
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
