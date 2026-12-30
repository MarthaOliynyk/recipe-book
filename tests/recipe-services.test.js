const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const AuthService = require("../services/AuthService");
const Recipe = require("../entities/Recipe");
const JsonFileRecipeRepository = require("../repositories/JsonFileRecipeRepository");
const RecipeService = require("../services/RecipeService");
const RecipeValidation = require("../static/validation");
const GeminiRecipeService = require("../services/GeminiRecipeService");

function createTestRepository(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "recipe-book-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return new JsonFileRecipeRepository(path.join(directory, "recipes.json"));
}

test("recipe service stores drafts, requires five ingredients, generates, and deletes", async (t) => {
  const repository = createTestRepository(t);
  let generateCalls = 0;
  const gemini = {
    async generate() {
      generateCalls += 1;
      return {
        kind: "real",
        dishName: "Смачний мікс",
        intro: "Проста страва.",
        quest: "Збери кошик!",
        steps: ["Помий продукти.", "Змішай усе.", "Поклич дорослого."],
        adultNote: "Гаряче готує дорослий."
      };
    }
  };
  const service = new RecipeService(repository, gemini);
  const draft = service.create("Сніданок чемпіона");
  assert.equal(service.rename(draft.id, "Сніданок для друзів").adventureName, "Сніданок для друзів");

  await assert.rejects(service.generate(draft.id), (error) => error.status === 400);
  assert.equal(generateCalls, 0);

  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    service.addIngredient(draft.id, ingredient);
  }
  const generated = await service.generate(draft.id);
  assert.equal(generated.blocked, false);
  assert.equal(generated.recipe.result.dishName, "Смачний мікс");
  assert.equal(new JsonFileRecipeRepository(repository.filePath).findById(draft.id).result.kind, "real");

  service.delete(draft.id);
  assert.equal(repository.list().length, 0);
});

test("recipe names allow the selected alphabet and punctuation with at most three digits", (t) => {
  const service = new RecipeService(createTestRepository(t), { generate: async () => ({ kind: "blocked", field: "all" }) });
  assert.equal(RecipeValidation.isValidRecipeName("Піца-2!"), true);
  assert.equal(RecipeValidation.isValidRecipeName("Chef's Meal? 123"), true);
  assert.equal(RecipeValidation.isValidRecipeName("Dish 1234"), false);
  assert.equal(RecipeValidation.isValidRecipeName("123"), false);
  assert.equal(RecipeValidation.isValidRecipeName("Meal @ 2"), false);
  assert.throws(() => service.create("Dish 1234"), (error) => error.status === 400);

  const legacyRecipe = new Recipe({ adventureName: "Old @ title" });
  assert.equal(legacyRecipe.adventureName, "Old @ title");
});

test("ingredient validation keeps quantities and normalizes extra spaces", (t) => {
  const service = new RecipeService(createTestRepository(t), { generate: async () => ({ kind: "blocked", field: "all" }) });
  const recipe = service.create("Breakfast");
  assert.equal(RecipeValidation.isValidIngredient("2 eggs"), true);
  assert.equal(RecipeValidation.isValidIngredient("кефір 2,5%"), true);
  assert.equal(RecipeValidation.isValidIngredient("борошно 250 г"), true);
  assert.equal(RecipeValidation.isValidIngredient("12345"), false);
  assert.equal(RecipeValidation.isValidIngredient("apple 🍎"), false);

  const updated = service.addIngredient(recipe.id, "  2   eggs  ");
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
    async generate() {
      generateCalls += 1;
      return { kind: "blocked", field: "ingredients" };
    }
  });
  const draft = service.create("Дружній сніданок");
  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    service.addIngredient(draft.id, ingredient);
  }

  const result = await service.generate(draft.id);
  assert.equal(generateCalls, 1);
  assert.equal(result.blocked, true);
  assert.equal(result.field, "ingredients");
  assert.deepEqual(result.recipe.ingredients, []);
  assert.deepEqual(repository.findById(draft.id).ingredients, []);
  assert.equal(result.recipe.adventureName, "Дружній сніданок");
});

test("recipe service replaces a moderated adventure name and keeps the products", async (t) => {
  const service = new RecipeService(createTestRepository(t), {
    async generate() {
      return { kind: "blocked", field: "adventureName" };
    }
  });
  const draft = service.create("Назва для перевірки");
  for (const ingredient of ["яблуко", "йогурт", "мед", "банан", "вівсянка"]) {
    service.addIngredient(draft.id, ingredient);
  }

  const result = await service.generate(draft.id);
  assert.equal(result.recipe.adventureName, "Нова пригода");
  assert.equal(result.recipe.ingredients.length, 5);
});

test("Gemini text request retries temporary 503 responses", async (t) => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 503 };
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          steps: [{
            type: "model_output",
            content: [{
              type: "text",
              text: JSON.stringify({
                kind: "real",
                dishName: "Яблучна страва",
                intro: "Простий рецепт.",
                quest: "Знайди яблуко.",
                steps: ["Помий яблуко.", "Наріж яблуко.", "Поклич дорослого."],
                adultNote: "Готуй поруч із дорослим."
              })
            }]
          }]
        };
      }
    };
  };

  const service = new GeminiRecipeService("test-key", "test instructions");
  const result = await service.generate("Сніданок", ["яблуко", "йогурт", "мед", "банан", "вівсянка"]);
  assert.equal(calls, 2);
  assert.equal(result.dishName, "Яблучна страва");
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
