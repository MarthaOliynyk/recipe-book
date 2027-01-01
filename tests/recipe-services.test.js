const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const zlib = require("node:zlib");
const AuthService = require("../services/AuthService");
const Recipe = require("../entities/Recipe");
const JsonFileRecipeRepository = require("../repositories/JsonFileRecipeRepository");
const RecipeService = require("../services/RecipeService");
const RecipeApi = require("../services/RecipeApi");
const RecipeValidation = require("../static/validation");
const GeminiRecipeService = require("../services/GeminiRecipeService");
const NetlifyBlobRecipeRepository = require("../repositories/NetlifyBlobRecipeRepository");
const { readGeminiInstructions } = require("../services/RuntimeSecrets");

function createTestRepository(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "recipe-book-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return new JsonFileRecipeRepository(path.join(directory, "recipes.json"));
}

test("recipe service stores drafts, requires five ingredients, generates, and deletes", async (t) => {
  const repository = createTestRepository(t);
  let generateCalls = 0;
  const gemini = {
    async startGeneration() {
      generateCalls += 1;
      return { status: "pending", id: "interaction-1" };
    },
    async getGeneration() {
      return {
        status: "completed",
        result: {
          kind: "real",
          dishName: "Смачний мікс",
          intro: "Проста страва.",
          quest: "Збери кошик!",
          steps: ["Помий продукти.", "Змішай усе.", "Поклич дорослого."],
          adultNote: "Гаряче готує дорослий."
        }
      };
    }
  };
  const service = new RecipeService(repository, gemini);
  const draft = await service.create("Сніданок чемпіона");
  assert.equal((await service.rename(draft.id, "Сніданок для друзів")).adventureName, "Сніданок для друзів");

  await assert.rejects(service.generate(draft.id), (error) => error.status === 400);
  assert.equal(generateCalls, 0);

  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    await service.addIngredient(draft.id, ingredient);
  }
  const started = await service.generate(draft.id);
  assert.equal(started.status, "pending");
  assert.equal(started.recipe.generationInteractionId, "interaction-1");
  assert.equal((await service.generate(draft.id)).status, "pending");
  assert.equal(generateCalls, 1);
  const generated = await service.pollGeneration(draft.id);
  assert.equal(generated.status, "completed");
  assert.equal(generated.blocked, false);
  assert.equal(generated.recipe.result.dishName, "Смачний мікс");
  assert.equal(new JsonFileRecipeRepository(repository.filePath).findById(draft.id).result.kind, "real");
  assert.equal(new JsonFileRecipeRepository(repository.filePath).findById(draft.id).generationInteractionId, null);

  await service.delete(draft.id);
  assert.equal(repository.list().length, 0);
});

test("recipe names allow the selected alphabet and punctuation with at most three digits", async (t) => {
  const service = new RecipeService(createTestRepository(t), { generate: async () => ({ kind: "blocked", field: "all" }) });
  assert.equal(RecipeValidation.isValidRecipeName("Піца-2!"), true);
  assert.equal(RecipeValidation.isValidRecipeName("Chef's Meal? 123"), true);
  assert.equal(RecipeValidation.isValidRecipeName("Dish 1234"), false);
  assert.equal(RecipeValidation.isValidRecipeName("123"), false);
  assert.equal(RecipeValidation.isValidRecipeName("Meal @ 2"), false);
  await assert.rejects(service.create("Dish 1234"), (error) => error.status === 400);

  const legacyRecipe = new Recipe({ adventureName: "Old @ title" });
  assert.equal(legacyRecipe.adventureName, "Old @ title");
});

test("ingredient validation keeps quantities and normalizes extra spaces", async (t) => {
  const service = new RecipeService(createTestRepository(t), { generate: async () => ({ kind: "blocked", field: "all" }) });
  const recipe = await service.create("Breakfast");
  assert.equal(RecipeValidation.isValidIngredient("2 eggs"), true);
  assert.equal(RecipeValidation.isValidIngredient("кефір 2,5%"), true);
  assert.equal(RecipeValidation.isValidIngredient("борошно 250 г"), true);
  assert.equal(RecipeValidation.isValidIngredient("12345"), false);
  assert.equal(RecipeValidation.isValidIngredient("apple 🍎"), false);

  const updated = await service.addIngredient(recipe.id, "  2   eggs  ");
  assert.equal(updated.ingredients[0], "2 eggs");
});

test("browser config scripts expose the shared validation", () => {
  const browser = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static", "config.js"), "utf8"), browser);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "static", "validation.js"), "utf8"), browser);

  assert.equal(browser.RecipeConfig.maxNameDigits, 3);
  assert.equal(browser.RecipeValidation.isValidRecipeName("Піца-2!"), true);
  assert.equal(browser.RecipeValidation.isValidIngredient("кефір 2,5%"), true);
});

test("recipe service clears moderated ingredient text from the saved draft", async (t) => {
  const repository = createTestRepository(t);
  let generateCalls = 0;
  const service = new RecipeService(repository, {
    async startGeneration() {
      generateCalls += 1;
      return { status: "pending", id: "interaction-blocked" };
    },
    async getGeneration() {
      return { status: "completed", result: { kind: "blocked", field: "ingredients" } };
    }
  });
  const draft = await service.create("Дружній сніданок");
  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    await service.addIngredient(draft.id, ingredient);
  }

  await service.generate(draft.id);
  const result = await service.pollGeneration(draft.id);
  assert.equal(generateCalls, 1);
  assert.equal(result.blocked, true);
  assert.equal(result.field, "ingredients");
  assert.deepEqual(result.recipe.ingredients, []);
  assert.deepEqual(repository.findById(draft.id).ingredients, []);
  assert.equal(result.recipe.adventureName, "Дружній сніданок");
});

test("recipe service replaces a moderated adventure name and keeps the products", async (t) => {
  const service = new RecipeService(createTestRepository(t), {
    async startGeneration() {
      return { status: "pending", id: "interaction-blocked-name" };
    },
    async getGeneration() {
      return { status: "completed", result: { kind: "blocked", field: "adventureName" } };
    }
  });
  const draft = await service.create("Назва для перевірки");
  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    await service.addIngredient(draft.id, ingredient);
  }

  await service.generate(draft.id);
  const result = await service.pollGeneration(draft.id);
  assert.equal(result.recipe.adventureName, "Нова пригода");
  assert.equal(result.recipe.ingredients.length, 5);
});

test("failed background generation clears its job so the user can retry", async (t) => {
  let startCalls = 0;
  const service = new RecipeService(createTestRepository(t), {
    async startGeneration() {
      startCalls += 1;
      return { status: "pending", id: `interaction-${startCalls}` };
    },
    async getGeneration() {
      return { status: "failed" };
    }
  });
  const draft = await service.create("Перевірка повтору");
  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    await service.addIngredient(draft.id, ingredient);
  }

  await service.generate(draft.id);
  await assert.rejects(service.pollGeneration(draft.id), (error) => error.status === 502);
  assert.equal((await service.requireRecipe(draft.id)).generationInteractionId, null);
  assert.equal((await service.generate(draft.id)).status, "pending");
  assert.equal(startCalls, 2);
});

test("Gemini background request retries temporary 503 responses", async (t) => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let calls = 0;
  let requestBody;
  global.fetch = async (url, options) => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 503 };
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      status: 200,
      async json() {
        return { id: "interaction-1", status: "in_progress" };
      }
    };
  };

  const service = new GeminiRecipeService("test-key", "test instructions");
  const result = await service.startGeneration("Сніданок", ["яблуко", "йогурт", "мед", "банан", "вівсянка"]);
  assert.equal(calls, 2);
  assert.equal(requestBody.background, true);
  assert.equal(result.status, "pending");
  assert.equal(result.id, "interaction-1");
});

test("Gemini background request stops after two failed attempts", async (t) => {
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  t.after(() => {
    global.fetch = originalFetch;
    console.error = originalConsoleError;
  });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return { ok: false, status: 503 };
  };
  console.error = () => {};

  const service = new GeminiRecipeService("test-key", "test instructions");
  await assert.rejects(
    service.startGeneration("Сніданок", ["яблуко", "йогурт", "мед", "банан", "вівсянка"]),
    (error) => error.status === 502
  );
  assert.equal(calls, 2);
});

test("Gemini background request reports timeout without retrying", async (t) => {
  const originalFetch = global.fetch;
  const originalConsoleError = console.error;
  t.after(() => {
    global.fetch = originalFetch;
    console.error = originalConsoleError;
  });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    const error = new Error("request timed out");
    error.name = "TimeoutError";
    throw error;
  };
  console.error = () => {};

  const service = new GeminiRecipeService("test-key", "test instructions");
  await assert.rejects(
    service.startGeneration("Сніданок", ["яблуко", "йогурт", "мед", "банан", "вівсянка"]),
    (error) => error.status === 502 && error.message.includes("запустити генерацію")
  );
  assert.equal(calls, 1);
});

test("Gemini generation polling parses completed interaction output", async (t) => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let requestUrl;
  let requestMethod;
  global.fetch = async (url, options) => {
    requestUrl = url;
    requestMethod = options.method;
    return {
      ok: true,
      async json() {
        return {
          status: "completed",
          output_text: JSON.stringify({
            kind: "real",
            dishName: "Яблучна страва",
            intro: "Простий рецепт.",
            quest: "Знайди яблуко.",
            steps: ["Помий яблуко.", "Наріж яблуко.", "Поклич дорослого."],
            adultNote: "Готуй поруч із дорослим."
          })
        };
      }
    };
  };

  const service = new GeminiRecipeService("test-key", "test instructions");
  const result = await service.getGeneration("interaction-1");
  assert.equal(requestUrl, "https://generativelanguage.googleapis.com/v1beta/interactions/interaction-1");
  assert.equal(requestMethod, "GET");
  assert.equal(result.status, "completed");
  assert.equal(result.result.dishName, "Яблучна страва");
});

test("auth service assigns roles and signs role-bearing expiring cookies", () => {
  const auth = new AuthService("test-password", "test-admin-password", crypto.randomBytes(32).toString("hex"));
  assert.equal(auth.authenticatePassword("test-password"), "user");
  assert.equal(auth.authenticatePassword("test-admin-password"), "admin");
  assert.equal(auth.authenticatePassword("wrong-password"), null);
  assert.equal(auth.verifyPassword("test-password"), true);
  assert.equal(auth.verifyPassword("wrong-password"), false);

  const cookie = auth.createSessionCookie("admin").split(";")[0];
  assert.equal(auth.getRole(cookie), "admin");
  assert.equal(auth.isAuthenticated(cookie), true);
  assert.equal(auth.isAuthenticated(`${cookie}x`), false);
  assert.equal(auth.getRole(`${cookie}x`), null);
  assert.equal(auth.isAuthenticated(""), false);
});

test("recipe API keeps create and delete permissions separated by role", async (t) => {
  const service = new RecipeService(createTestRepository(t), { generate: async () => ({}) });
  const auth = new AuthService("user-password", "admin-password", "session-secret");
  const api = new RecipeApi(auth, service);
  const login = async (password) => api.handle({
    method: "POST",
    pathname: "/api/login",
    readBody: async () => ({ password })
  });
  const userCookie = (await login("user-password")).headers["Set-Cookie"].split(";")[0];
  const adminCookie = (await login("admin-password")).headers["Set-Cookie"].split(";")[0];
  const create = (cookieHeader) => api.handle({
    method: "POST",
    pathname: "/api/recipes",
    cookieHeader,
    readBody: async () => ({ adventureName: "Сніданок" })
  });

  const created = await create(userCookie);
  assert.equal(created.status, 201);
  await assert.rejects(create(adminCookie), (error) => error.status === 403);
  await assert.rejects(api.handle({
    method: "DELETE",
    pathname: `/api/recipes/${created.body.recipe.id}`,
    cookieHeader: userCookie
  }), (error) => error.status === 403);
  assert.equal((await api.handle({
    method: "DELETE",
    pathname: `/api/recipes/${created.body.recipe.id}`,
    cookieHeader: adminCookie
  })).status, 204);
});

test("unauthenticated session checks are successful but recipe data stays protected", async (t) => {
  const service = new RecipeService(createTestRepository(t), {
    async startGeneration() {
      return { status: "pending", id: "unused" };
    }
  });
  const auth = new AuthService("user-password", "admin-password", "session-secret");
  const api = new RecipeApi(auth, service);

  const session = await api.handle({ method: "GET", pathname: "/api/session" });
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, { authenticated: false });
  const recipes = await api.handle({ method: "GET", pathname: "/api/recipes" });
  assert.equal(recipes.status, 401);
});

test("recipe API starts and polls background generation for the user role", async (t) => {
  const repository = createTestRepository(t);
  const recipe = Recipe.create("Смачний сніданок");
  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    recipe.addIngredient(ingredient);
  }
  await repository.save(recipe);
  const service = new RecipeService(repository, {
    async startGeneration() {
      return { status: "pending", id: "interaction-api-test" };
    },
    async getGeneration() {
      return {
        status: "completed",
        result: {
          kind: "real",
          dishName: "Смачний сніданок",
          intro: "Проста страва.",
          quest: "Збери кошик.",
          steps: ["Помий продукти.", "Змішай усе.", "Поклич дорослого."],
          adultNote: "Гаряче готує дорослий."
        }
      };
    }
  });
  const auth = new AuthService("user-password", "admin-password", "session-secret");
  const api = new RecipeApi(auth, service);
  const login = await api.handle({
    method: "POST",
    pathname: "/api/login",
    readBody: async () => ({ password: "user-password" })
  });
  const cookieHeader = login.headers["Set-Cookie"].split(";")[0];
  const path = `/api/recipes/${recipe.id}/generate`;
  const started = await api.handle({ method: "POST", pathname: path, cookieHeader });
  assert.equal(started.body.status, "pending");
  assert.equal(started.body.recipe.generationInteractionId, undefined);

  const completed = await api.handle({ method: "GET", pathname: path, cookieHeader });
  assert.equal(completed.body.status, "completed");
  assert.equal(completed.body.recipe.result.dishName, "Смачний сніданок");
});

test("Netlify Blobs repository retries conditional-write conflicts without losing recipes", async () => {
  let stored = null;
  let etag = "initial";
  let conflictOnce = true;
  const concurrentRecipe = Recipe.create("Паралельний рецепт");
  const store = {
    async getWithMetadata() {
      return stored === null ? null : { data: structuredClone(stored), etag };
    },
    async setJSON(key, value, options) {
      if (conflictOnce) {
        conflictOnce = false;
        stored = [concurrentRecipe.toJSON()];
        etag = "concurrent";
        return { modified: false };
      }
      if (options.onlyIfNew && stored !== null) return { modified: false };
      if (options.onlyIfMatch && options.onlyIfMatch !== etag) return { modified: false };
      stored = structuredClone(value);
      etag = `etag-${Date.now()}`;
      return { modified: true };
    }
  };
  const repository = new NetlifyBlobRecipeRepository(store);

  const saved = await repository.save(Recipe.create("Мій рецепт"));
  const recipes = await repository.list();
  assert.deepEqual(recipes.map((recipe) => recipe.adventureName).sort(), ["Мій рецепт", "Паралельний рецепт"]);

  const stale = await repository.findById(saved.id);
  const current = await repository.findById(saved.id);
  current.addIngredient("яблуко");
  current.updatedAt = new Date(Date.parse(stale.updatedAt) + 1000).toISOString();
  await repository.save(current, stale.updatedAt);
  stale.setAdventureName("Застаріла зміна");
  let conflict;
  try {
    await repository.save(stale, stale.updatedAt);
  } catch (error) {
    conflict = error;
  }
  assert.equal(conflict.status, 409);
  assert.equal((await repository.findById(saved.id)).ingredients[0], "яблуко");
});

test("recipe repository rejects stale edits instead of overwriting newer recipe changes", async (t) => {
  const repository = createTestRepository(t);
  const initial = await repository.save(Recipe.create("Сніданок"));
  const stale = await repository.findById(initial.id);
  const current = await repository.findById(initial.id);
  current.addIngredient("яблуко");
  current.updatedAt = new Date(Date.parse(initial.updatedAt) + 1000).toISOString();
  await repository.save(current, initial.updatedAt);
  stale.setAdventureName("Інша назва");

  let conflict;
  try {
    await repository.save(stale, initial.updatedAt);
  } catch (error) {
    conflict = error;
  }
  assert.equal(conflict.status, 409);
  assert.equal(repository.findById(initial.id).adventureName, "Сніданок");
});

test("runtime secrets can load compressed Gemini instructions", (t) => {
  const originalCompressed = process.env.GEMINI_INSTRUCTIONS_GZIP_BASE64;
  const originalPlain = process.env.GEMINI_INSTRUCTIONS;
  t.after(() => {
    if (originalCompressed === undefined) delete process.env.GEMINI_INSTRUCTIONS_GZIP_BASE64;
    else process.env.GEMINI_INSTRUCTIONS_GZIP_BASE64 = originalCompressed;
    if (originalPlain === undefined) delete process.env.GEMINI_INSTRUCTIONS;
    else process.env.GEMINI_INSTRUCTIONS = originalPlain;
  });

  const instructions = "Test instructions\nWith multiple lines.";
  process.env.GEMINI_INSTRUCTIONS_GZIP_BASE64 = zlib.gzipSync(instructions).toString("base64");
  delete process.env.GEMINI_INSTRUCTIONS;
  assert.equal(readGeminiInstructions(), instructions);
});
