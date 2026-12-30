const AppError = require("../core/AppError");
const CONFIG = require("../static/config");
const Recipe = require("../entities/Recipe");

class RecipeService {
  constructor(repository, geminiRecipeService) {
    this.repository = repository;
    this.geminiRecipeService = geminiRecipeService;
  }

  list() {
    return this.repository.list();
  }

  create(adventureName) {
    return this.repository.save(Recipe.create(adventureName));
  }

  rename(id, adventureName) {
    const recipe = this.requireRecipe(id);
    recipe.setAdventureName(adventureName);
    return this.repository.save(recipe);
  }

  addIngredient(id, ingredient) {
    const recipe = this.requireRecipe(id);
    recipe.addIngredient(ingredient);
    return this.repository.save(recipe);
  }

  removeIngredient(id, index) {
    const recipe = this.requireRecipe(id);
    recipe.removeIngredient(index);
    return this.repository.save(recipe);
  }

  async generate(id) {
    const recipe = this.requireRecipe(id);
    if (recipe.ingredients.length < CONFIG.minIngredients || recipe.ingredients.length > CONFIG.maxIngredients) {
      throw new AppError(400, `Для рецепта потрібно від ${CONFIG.minIngredients} до ${CONFIG.maxIngredients} продуктів.`);
    }
    const result = await this.geminiRecipeService.generate(recipe.adventureName, recipe.ingredients);
    if (result.kind === "blocked") {
      if (result.field === "adventureName" || result.field === "all") {
        recipe.setAdventureName("Нова пригода");
      }
      if (result.field === "ingredients" || result.field === "all") {
        recipe.clearIngredients();
      }
      return { blocked: true, field: result.field, recipe: this.repository.save(recipe) };
    }
    recipe.setResult(result);
    return { blocked: false, recipe: this.repository.save(recipe) };
  }

  delete(id) {
    if (!this.repository.delete(id)) throw new AppError(404, "Рецепт не знайдено.");
  }

  importLegacy(data) {
    if (!Array.isArray(data) || data.length > CONFIG.maxImportedRecipes) {
      throw new AppError(400, "Список старих рецептів має неправильний формат.");
    }
    const imported = data.map((item) => Recipe.from(item));
    const currentIds = new Set(this.repository.list().map((recipe) => recipe.id));
    const newRecipes = imported.filter((recipe) => !currentIds.has(recipe.id));
    return this.repository.saveMany(newRecipes);
  }

  requireRecipe(id) {
    const recipe = this.repository.findById(id);
    if (!recipe) throw new AppError(404, "Рецепт не знайдено.");
    return recipe;
  }
}

module.exports = RecipeService;
