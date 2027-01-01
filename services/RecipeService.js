const AppError = require("../core/AppError");
const CONFIG = require("../static/config");
const Recipe = require("../entities/Recipe");

class RecipeService {
  constructor(repository, geminiRecipeService) {
    this.repository = repository;
    this.geminiRecipeService = geminiRecipeService;
  }

  async list() {
    return this.repository.list();
  }

  async create(adventureName) {
    return this.repository.save(Recipe.create(adventureName));
  }

  async rename(id, adventureName) {
    const recipe = await this.requireRecipe(id);
    const expectedUpdatedAt = recipe.updatedAt;
    recipe.setAdventureName(adventureName);
    return this.repository.save(recipe, expectedUpdatedAt);
  }

  async addIngredient(id, ingredient) {
    const recipe = await this.requireRecipe(id);
    const expectedUpdatedAt = recipe.updatedAt;
    recipe.addIngredient(ingredient);
    return this.repository.save(recipe, expectedUpdatedAt);
  }

  async removeIngredient(id, index) {
    const recipe = await this.requireRecipe(id);
    const expectedUpdatedAt = recipe.updatedAt;
    recipe.removeIngredient(index);
    return this.repository.save(recipe, expectedUpdatedAt);
  }

  async generate(id) {
    const recipe = await this.requireRecipe(id);
    if (recipe.generationInteractionId) return { status: "pending", recipe };
    if (recipe.ingredients.length < CONFIG.minIngredients || recipe.ingredients.length > CONFIG.maxIngredients) {
      throw new AppError(400, `Для рецепта потрібно від ${CONFIG.minIngredients} до ${CONFIG.maxIngredients} продуктів.`);
    }
    const expectedUpdatedAt = recipe.updatedAt;
    const generation = await this.geminiRecipeService.startGeneration(recipe.adventureName, recipe.ingredients);
    if (generation.status === "completed") {
      return this.finishGeneration(recipe, expectedUpdatedAt, generation.result);
    }
    if (generation.status !== "pending" || typeof generation.id !== "string" || !generation.id) {
      throw new AppError(502, "Не вдалося запустити генерацію. Спробуй ще раз.");
    }
    recipe.setGenerationInteractionId(generation.id);
    return { status: "pending", recipe: await this.repository.save(recipe, expectedUpdatedAt) };
  }

  async pollGeneration(id) {
    const recipe = await this.requireRecipe(id);
    if (!recipe.generationInteractionId) {
      return recipe.result
        ? { status: "completed", blocked: false, recipe }
        : { status: "idle", recipe };
    }
    const expectedUpdatedAt = recipe.updatedAt;
    const generation = await this.geminiRecipeService.getGeneration(recipe.generationInteractionId);
    if (generation.status === "pending") return { status: "pending", recipe };
    if (generation.status === "failed") {
      recipe.clearGenerationInteractionId();
      await this.repository.save(recipe, expectedUpdatedAt);
      throw new AppError(502, "ШІ не зміг скласти рецепт. Спробуй ще раз.");
    }
    return this.finishGeneration(recipe, expectedUpdatedAt, generation.result);
  }

  async finishGeneration(recipe, expectedUpdatedAt, result) {
    if (result.kind === "blocked") {
      if (result.field === "adventureName" || result.field === "all") {
        recipe.setAdventureName("Нова пригода");
      }
      if (result.field === "ingredients" || result.field === "all") {
        recipe.clearIngredients();
      }
      return {
        status: "blocked",
        blocked: true,
        field: result.field,
        recipe: await this.repository.save(recipe, expectedUpdatedAt)
      };
    }
    recipe.setResult(result);
    return {
      status: "completed",
      blocked: false,
      recipe: await this.repository.save(recipe, expectedUpdatedAt)
    };
  }

  async delete(id) {
    if (!await this.repository.delete(id)) throw new AppError(404, "Рецепт не знайдено.");
  }

  async importLegacy(data) {
    if (!Array.isArray(data) || data.length > CONFIG.maxImportedRecipes) {
      throw new AppError(400, "Список старих рецептів має неправильний формат.");
    }
    const imported = data.map((item) => Recipe.from({ ...item, generationInteractionId: null }));
    const currentIds = new Set((await this.repository.list()).map((recipe) => recipe.id));
    const newRecipes = imported.filter((recipe) => !currentIds.has(recipe.id));
    return this.repository.saveMany(newRecipes);
  }

  async requireRecipe(id) {
    const recipe = await this.repository.findById(id);
    if (!recipe) throw new AppError(404, "Рецепт не знайдено.");
    return recipe;
  }
}

module.exports = RecipeService;
