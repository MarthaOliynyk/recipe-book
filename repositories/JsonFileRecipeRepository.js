const fs = require("node:fs");
const path = require("node:path");
const AppError = require("../core/AppError");
const Recipe = require("../entities/Recipe");

class JsonFileRecipeRepository {
  constructor(filePath) {
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, "[]\n", "utf8");
    }
  }

  list() {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    } catch (error) {
      console.error("Could not read the local recipe database.", error.message);
      throw new AppError(500, "Не вдалося прочитати локальну книгу рецептів.");
    }
    if (!Array.isArray(data)) {
      throw new AppError(500, "Файл локальної книги рецептів має неправильний формат.");
    }
    return data.map((item) => Recipe.from(item)).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  findById(id) {
    return this.list().find((recipe) => recipe.id === id) || null;
  }

  save(recipe, expectedUpdatedAt) {
    const recipes = this.list();
    const index = recipes.findIndex((item) => item.id === recipe.id);
    if (expectedUpdatedAt !== undefined && (index === -1 || recipes[index].updatedAt !== expectedUpdatedAt)) {
      throw new AppError(409, "Рецепт уже змінився в іншій вкладці. Онови сторінку й спробуй ще раз.");
    }
    if (index === -1) recipes.push(recipe);
    else recipes[index] = recipe;
    this.write(recipes);
    return recipe;
  }

  saveMany(recipesToSave) {
    const recipesById = new Map(this.list().map((recipe) => [recipe.id, recipe]));
    for (const recipe of recipesToSave) recipesById.set(recipe.id, recipe);
    const recipes = [...recipesById.values()];
    this.write(recipes);
    return recipes;
  }

  delete(id) {
    const recipes = this.list();
    const remaining = recipes.filter((recipe) => recipe.id !== id);
    if (remaining.length === recipes.length) return false;
    this.write(remaining);
    return true;
  }

  write(recipes) {
    fs.writeFileSync(this.filePath, `${JSON.stringify(recipes.map((recipe) => recipe.toJSON()), null, 2)}\n`, "utf8");
  }
}

module.exports = JsonFileRecipeRepository;
