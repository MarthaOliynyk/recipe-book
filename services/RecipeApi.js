const AppError = require("../core/AppError");
const CONFIG = require("../static/config");

function decodePath(pathname) {
  try {
    return pathname.split("/").map((part) => decodeURIComponent(part));
  } catch {
    throw new AppError(400, "Адреса запиту має неправильний формат.");
  }
}

function serializeRecipe(recipe) {
  const { generationInteractionId, ...data } = recipe.toJSON();
  return data;
}

function serializeGeneration(result) {
  return result.recipe ? { ...result, recipe: serializeRecipe(result.recipe) } : result;
}

class RecipeApi {
  constructor(authService, recipeService) {
    this.authService = authService;
    this.recipeService = recipeService;
  }

  async handle({ method, pathname, cookieHeader = "", isSecure = false, readBody }) {
    if (method === "POST" && pathname === CONFIG.apiLoginPath) {
      const body = await readBody();
      const role = this.authService.authenticatePassword(body.password);
      if (!role) return { status: 401, body: { error: "Не той пароль. Спробуй ще раз!" } };
      return {
        status: 200,
        body: { authenticated: true, role },
        headers: { "Set-Cookie": this.authService.createSessionCookie(role, isSecure) }
      };
    }

    if (method === "POST" && pathname === CONFIG.apiLogoutPath) {
      return {
        status: 200,
        body: { authenticated: false },
        headers: { "Set-Cookie": this.authService.clearSessionCookie(isSecure) }
      };
    }

    if (method === "GET" && pathname === CONFIG.apiSessionPath) {
      const role = this.authService.getRole(cookieHeader);
      if (!role) return { status: 200, body: { authenticated: false } };
      return { status: 200, body: { authenticated: true, role } };
    }

    const role = this.authService.getRole(cookieHeader);
    if (!role) return { status: 401, body: { error: "Увійди, щоб продовжити." } };
    const requireRole = (requiredRole) => {
      if (role !== requiredRole) {
        const message = requiredRole === "admin"
          ? "Видаляти рецепти може лише супер-адмін."
          : "Ця дія доступна лише звичайному користувачу.";
        throw new AppError(403, message);
      }
    };

    if (method === "GET" && pathname === CONFIG.apiRecipesPath) {
      const recipes = await this.recipeService.list();
      return { status: 200, body: { recipes: recipes.map(serializeRecipe) } };
    }

    if (method === "POST" && pathname === CONFIG.apiRecipesPath) {
      requireRole("user");
      const body = await readBody();
      const recipe = await this.recipeService.create(body.adventureName);
      return { status: 201, body: { recipe: serializeRecipe(recipe) } };
    }

    if (method === "POST" && pathname === CONFIG.apiImportRecipesPath) {
      requireRole("user");
      const body = await readBody();
      const recipes = await this.recipeService.importLegacy(body.recipes);
      return { status: 200, body: { recipes: recipes.map(serializeRecipe) } };
    }

    const recipePathPrefix = `${CONFIG.apiRecipesPath}/`;
    if (!pathname.startsWith(recipePathPrefix)) {
      return { status: 404, body: { error: "Сторінку не знайдено." } };
    }
    const parts = decodePath(pathname.slice(recipePathPrefix.length));
    const recipeId = parts[0];
    if (!recipeId) return { status: 404, body: { error: "Сторінку не знайдено." } };

    if (method === "PATCH" && parts.length === 1) {
      requireRole("user");
      const body = await readBody();
      const recipe = await this.recipeService.rename(recipeId, body.adventureName);
      return { status: 200, body: { recipe: serializeRecipe(recipe) } };
    }

    if (method === "DELETE" && parts.length === 1) {
      requireRole("admin");
      await this.recipeService.delete(recipeId);
      return { status: 204, body: null };
    }

    if (method === "POST" && parts.length === 2 && parts[1] === CONFIG.apiIngredientSegment) {
      requireRole("user");
      const body = await readBody();
      const recipe = await this.recipeService.addIngredient(recipeId, body.ingredient);
      return { status: 200, body: { recipe: serializeRecipe(recipe) } };
    }

    if (method === "DELETE" && parts.length === 3 && parts[1] === CONFIG.apiIngredientSegment) {
      requireRole("user");
      const index = Number(parts[2]);
      const recipe = await this.recipeService.removeIngredient(recipeId, index);
      return { status: 200, body: { recipe: serializeRecipe(recipe) } };
    }

    if (method === "POST" && parts.length === 2 && parts[1] === CONFIG.apiGenerateSegment) {
      requireRole("user");
      return { status: 200, body: serializeGeneration(await this.recipeService.generate(recipeId)) };
    }

    if (method === "GET" && parts.length === 2 && parts[1] === CONFIG.apiGenerateSegment) {
      requireRole("user");
      return { status: 200, body: serializeGeneration(await this.recipeService.pollGeneration(recipeId)) };
    }

    return { status: 404, body: { error: "Сторінку не знайдено." } };
  }
}

module.exports = RecipeApi;
