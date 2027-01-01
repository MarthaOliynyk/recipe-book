const crypto = require("node:crypto");
const AppError = require("../core/AppError");
const CONFIG = require("../static/config");
const RecipeValidation = require("../static/validation");

function validateText(value, label, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new AppError(400, `${label} має містити від 1 до ${maxLength} символів.`);
  }
  return value.trim();
}

function normalizeResult(result) {
  if (result === null || result === undefined) return null;
  if (result.kind !== "real" && result.kind !== "fantasy") {
    throw new AppError(400, "Результат рецепта має неправильний формат.");
  }

  const fields = ["dishName", "intro", "quest", "adultNote"];
  if (fields.some((field) => typeof result[field] !== "string" || !result[field].trim())) {
    throw new AppError(400, "У результаті рецепта бракує тексту.");
  }
  if (!Array.isArray(result.steps) || result.steps.length < 3 || result.steps.length > 6 || result.steps.some((step) => typeof step !== "string" || !step.trim())) {
    throw new AppError(400, "Кроки рецепта мають неправильний формат.");
  }

  return {
    kind: result.kind,
    dishName: result.dishName.trim(),
    intro: result.intro.trim(),
    quest: result.quest.trim(),
    steps: result.steps.map((step) => step.trim()),
    adultNote: result.adultNote.trim()
  };
}

class Recipe {
  constructor({
    id = crypto.randomUUID(),
    adventureName,
    ingredients = [],
    result = null,
    generationInteractionId = null,
    createdAt,
    updatedAt
  } = {}) {
    this.id = typeof id === "string" && id ? id : crypto.randomUUID();
    this.adventureName = validateText(adventureName, "Назва пригоди", CONFIG.maxNameLength);
    if (!Array.isArray(ingredients) || ingredients.length > CONFIG.maxIngredients) {
      throw new AppError(400, `У рецепті має бути не більше ${CONFIG.maxIngredients} продуктів.`);
    }
    this.ingredients = ingredients.map((ingredient) => {
      if (typeof ingredient !== "string" || !ingredient.trim() || ingredient.trim().length > CONFIG.maxIngredientLength) {
        throw new AppError(400, `Кожен продукт має містити від 1 до ${CONFIG.maxIngredientLength} символів.`);
      }
      return ingredient.trim();
    });
    this.result = normalizeResult(result);
    this.generationInteractionId = typeof generationInteractionId === "string" && generationInteractionId
      ? generationInteractionId
      : null;
    const now = new Date().toISOString();
    this.createdAt = typeof createdAt === "string" && !Number.isNaN(Date.parse(createdAt)) ? createdAt : now;
    this.updatedAt = typeof updatedAt === "string" && !Number.isNaN(Date.parse(updatedAt)) ? updatedAt : this.createdAt;
  }

  static create(adventureName) {
    const recipe = new Recipe({ adventureName });
    recipe.setAdventureName(adventureName);
    return recipe;
  }

  addIngredient(value) {
    const ingredient = RecipeValidation.normalizeIngredient(
      validateText(value, "Назва продукту", CONFIG.maxIngredientLength)
    );
    if (!RecipeValidation.isValidIngredient(ingredient)) {
      throw new AppError(400, "Продукт може містити літери, цифри, пробіли, дефіс, апостроф, кому, крапку, %, дужки.");
    }
    if (this.ingredients.some((item) => item.toLocaleLowerCase("uk") === ingredient.toLocaleLowerCase("uk"))) {
      throw new AppError(409, "Такий продукт уже є у кошику.");
    }
    if (this.ingredients.length >= CONFIG.maxIngredients) {
      throw new AppError(400, `Можна додати не більше ${CONFIG.maxIngredients} продуктів.`);
    }
    this.ingredients.push(ingredient);
    this.clearResult();
    this.updatedAt = new Date().toISOString();
    return this;
  }

  setAdventureName(value) {
    const name = validateText(value, "Назва пригоди", CONFIG.maxNameLength);
    if (!RecipeValidation.isValidRecipeName(name)) {
      throw new AppError(400, `Назва може містити літери, пробіли, дефіс, апостроф, !, ?, до ${CONFIG.maxNameDigits} цифр і мати хоча б одну літеру.`);
    }
    this.adventureName = name;
    this.clearResult();
    this.updatedAt = new Date().toISOString();
    return this;
  }

  removeIngredient(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.ingredients.length) {
      throw new AppError(404, "Продукт не знайдено.");
    }
    this.ingredients.splice(index, 1);
    this.clearResult();
    this.updatedAt = new Date().toISOString();
    return this;
  }

  clearIngredients() {
    this.ingredients = [];
    this.clearResult();
    this.updatedAt = new Date().toISOString();
    return this;
  }

  clearResult() {
    this.result = null;
    this.generationInteractionId = null;
    return this;
  }

  setGenerationInteractionId(id) {
    if (typeof id !== "string" || !id) {
      throw new AppError(400, "Завдання генерації має неправильний формат.");
    }
    this.generationInteractionId = id;
    this.updatedAt = new Date().toISOString();
    return this;
  }

  clearGenerationInteractionId() {
    this.generationInteractionId = null;
    this.updatedAt = new Date().toISOString();
    return this;
  }

  setResult(result) {
    this.result = normalizeResult(result);
    this.generationInteractionId = null;
    this.updatedAt = new Date().toISOString();
    return this;
  }

  toJSON() {
    return {
      id: this.id,
      adventureName: this.adventureName,
      ingredients: [...this.ingredients],
      result: this.result,
      generationInteractionId: this.generationInteractionId,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  }

  static from(data) {
    return new Recipe(data);
  }
}

module.exports = Recipe;
