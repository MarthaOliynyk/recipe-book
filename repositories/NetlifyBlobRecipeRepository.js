const AppError = require("../core/AppError");
const Recipe = require("../entities/Recipe");

const RECIPES_KEY = "recipes.json";
const MAX_WRITE_ATTEMPTS = 5;

class NetlifyBlobRecipeRepository {
  constructor(store) {
    if (!store || typeof store.getWithMetadata !== "function" || typeof store.setJSON !== "function") {
      throw new Error("NetlifyBlobRecipeRepository requires a Netlify Blobs store.");
    }
    this.store = store;
  }

  async list() {
    const snapshot = await this.readSnapshot();
    return snapshot.recipes.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  async findById(id) {
    return (await this.list()).find((recipe) => recipe.id === id) || null;
  }

  async save(recipe, expectedUpdatedAt) {
    await this.update((recipes) => {
      const index = recipes.findIndex((item) => item.id === recipe.id);
      if (expectedUpdatedAt !== undefined && (index === -1 || recipes[index].updatedAt !== expectedUpdatedAt)) {
        throw new AppError(409, "Рецепт уже змінився в іншій вкладці. Онови сторінку й спробуй ще раз.");
      }
      if (index === -1) recipes.push(recipe);
      else recipes[index] = recipe;
      return { recipes, result: recipe };
    });
    return recipe;
  }

  async saveMany(recipesToSave) {
    return this.update((recipes) => {
      const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
      for (const recipe of recipesToSave) recipesById.set(recipe.id, recipe);
      const updatedRecipes = [...recipesById.values()];
      return { recipes: updatedRecipes, result: updatedRecipes };
    });
  }

  async delete(id) {
    return this.update((recipes) => {
      const remaining = recipes.filter((recipe) => recipe.id !== id);
      if (remaining.length === recipes.length) return { recipes, result: false, write: false };
      return { recipes: remaining, result: true };
    });
  }

  async readSnapshot() {
    const snapshot = await this.store.getWithMetadata(RECIPES_KEY, {
      consistency: "strong",
      type: "json"
    });
    const data = snapshot?.data ?? [];
    if (!Array.isArray(data)) {
      throw new AppError(500, "Файл книги рецептів у Netlify має неправильний формат.");
    }
    return {
      recipes: data.map((item) => Recipe.from(item)),
      etag: snapshot?.etag
    };
  }

  async update(operation) {
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
      const snapshot = await this.readSnapshot();
      const { recipes, result, write = true } = operation(snapshot.recipes);
      if (!write) return result;

      const options = snapshot.etag
        ? { onlyIfMatch: snapshot.etag }
        : { onlyIfNew: true };
      const outcome = await this.store.setJSON(
        RECIPES_KEY,
        recipes.map((recipe) => recipe.toJSON()),
        options
      );
      if (outcome.modified) return result;
    }
    throw new AppError(503, "Зараз інший запит оновлює книгу рецептів. Зачекай і спробуй ще раз.");
  }
}

module.exports = NetlifyBlobRecipeRepository;
