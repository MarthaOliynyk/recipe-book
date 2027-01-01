const RECIPE_CONFIG = {
  appName: "Смачна пригода",
  appTitle: "Смачна пригода — рецепти з холодильника",
  apiPrefix: "/api",
  apiLoginPath: "/api/login",
  apiLogoutPath: "/api/logout",
  apiSessionPath: "/api/session",
  apiRecipesPath: "/api/recipes",
  apiImportRecipesPath: "/api/recipes/import",
  apiIngredientSegment: "ingredients",
  apiGenerateSegment: "generate",
  minIngredients: 5,
  maxIngredients: 10,
  maxNameLength: 50,
  maxNameDigits: 3,
  maxIngredientLength: 60,
  legacyRecipesStorageKey: "smachna-pryhoda-recipes",
  geminiName: "Gemini",
  geminiEndpoint: "https://generativelanguage.googleapis.com/v1beta/interactions",
  geminiModel: "gemini-helium",
  geminiApiRevision: "2026-05-20",
  geminiTimeoutMs: 15000,
  sessionCookieName: "recipe_session",
  sessionDurationMs: 24 * 60 * 60 * 1000,
  serverHost: "127.0.0.1",
  serverPort: 3000,
  maxRequestBodyBytes: 2 * 1024 * 1024,
  maxImportedRecipes: 500
};

if (typeof module !== "undefined" && module.exports) module.exports = RECIPE_CONFIG;
else globalThis.RecipeConfig = RECIPE_CONFIG;
