const VALIDATION_CONFIG = typeof module !== "undefined" && module.exports
  ? require("./config")
  : globalThis.RecipeConfig;
const recipeNamePattern = new RegExp(
  String.raw`^ *(?=.*[\p{Script=Latin}\p{Script=Cyrillic}])(?=(?:[^0-9]*[0-9]){0,${VALIDATION_CONFIG.maxNameDigits}}[^0-9]*$)[\p{Script=Latin}\p{Script=Cyrillic}\p{M}0-9 '’ʼ!?-]+ *$`,
  "u"
);
const ingredientPattern = /^ *(?=.*[\p{Script=Latin}\p{Script=Cyrillic}])[\p{Script=Latin}\p{Script=Cyrillic}\p{M}0-9 ,.%()'’ʼ-]+ *$/u;

function isValidRecipeName(value) {
  if (typeof value !== "string") return false;
  const name = value.trim();
  return name.length > 0 && name.length <= VALIDATION_CONFIG.maxNameLength && recipeNamePattern.test(name);
}

function normalizeIngredient(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/gu, " ");
}

function isValidIngredient(value) {
  const ingredient = normalizeIngredient(value);
  return ingredient.length > 0
    && ingredient.length <= VALIDATION_CONFIG.maxIngredientLength
    && /[\p{Script=Latin}\p{Script=Cyrillic}]/u.test(ingredient)
    && ingredientPattern.test(ingredient);
}

const RECIPE_VALIDATION = { recipeNamePattern, ingredientPattern, isValidRecipeName, isValidIngredient, normalizeIngredient };
if (typeof module !== "undefined" && module.exports) module.exports = RECIPE_VALIDATION;
else globalThis.RecipeValidation = RECIPE_VALIDATION;
