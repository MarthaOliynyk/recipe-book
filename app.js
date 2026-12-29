const STORAGE_KEY = "smachna-pryhoda-recipes";
const $ = (selector) => document.querySelector(selector);

const loginScreen = $("#login-screen");
const appScreen = $("#app-screen");
const loginForm = $("#login-form");
const loginPassword = $("#login-password");
const loginError = $("#login-error");
const passwordToggle = $("#toggle-password");
const recipeList = $("#recipe-list");
const ingredientInput = $("#ingredient-input");
const ingredientList = $("#ingredient-list");
const generateButton = $("#generate-button");
const toast = $("#toast");

let recipes = [];
let draft = { name: "", ingredients: [] };
let currentRecipe = null;
let toastTimer;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 4000);
}

function showScreen(screenId) {
  ["home-screen", "wizard-screen", "loading-screen", "result-screen"].forEach((id) => {
    $(`#${id}`).hidden = id !== screenId;
  });
  toast.hidden = true;
}

function readRecipes() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return [];

  const parsed = JSON.parse(saved);
  if (!Array.isArray(parsed)) {
    throw new Error("Збережені рецепти мають неправильний формат.");
  }
  return parsed;
}

function saveRecipes(nextRecipes) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextRecipes));
    recipes = nextRecipes;
    return true;
  } catch (error) {
    console.error("Не вдалося зберегти рецепти.", error);
    showToast("Не вдалося зберегти рецепт у цьому браузері.", true);
    return false;
  }
}

function renderRecipes() {
  $("#recipe-count").textContent = recipes.length;
  if (recipes.length === 0) {
    recipeList.innerHTML = `<div class="empty-book">
      <span class="empty-book-emoji" aria-hidden="true">📖</span>
      <h3>Тут ще немає пригод</h3>
      <p>Створи перший рецепт і додай його до своєї книги!</p>
    </div>`;
    return;
  }

  recipeList.innerHTML = recipes.map((recipe, index) => `<article class="saved-recipe">
    <button class="saved-recipe-open" type="button" data-open-recipe="${escapeHtml(recipe.id)}">
      <span class="saved-recipe-number">${String(index + 1).padStart(2, "0")}</span>
      <span class="saved-recipe-copy">
        <span class="saved-recipe-title">${escapeHtml(recipe.adventureName)}</span>
        <span class="saved-recipe-dish">${recipe.result.kind === "fantasy" ? "🌙 Фантазія · " : ""}${escapeHtml(recipe.result.dishName)}</span>
      </span>
      <span class="saved-recipe-arrow" aria-hidden="true">↗</span>
    </button>
    <button class="saved-recipe-delete" type="button" data-delete-recipe="${escapeHtml(recipe.id)}" aria-label="Видалити рецепт ${escapeHtml(recipe.adventureName)}">×</button>
  </article>`).join("");
}

function startRecipe() {
  draft = { name: "", ingredients: [] };
  $("#recipe-name").value = "";
  ingredientInput.value = "";
  updateIngredientList();
  $("#recipe-name-form").hidden = false;
  $("#ingredients-step").hidden = true;
  $("#wizard-kicker").textContent = "КРОК 1 З 2";
  $(".step-dot:nth-child(1)").classList.add("active");
  $(".step-dot:nth-child(3)").classList.remove("active");
  showScreen("wizard-screen");
  $("#recipe-name").focus();
}

function updateIngredientList() {
  const count = draft.ingredients.length;
  $("#ingredient-count").textContent = count;
  const remaining = Math.max(0, 5 - count);
  $("#ingredient-hint").textContent = remaining > 0
    ? `Ще потрібно ${remaining}`
    : count === 10 ? "Усе готово!" : "Можна додати ще";
  generateButton.disabled = count < 5 || count > 10;
  $("#add-ingredient-button").disabled = count >= 10;
  ingredientInput.disabled = count >= 10;

  ingredientList.innerHTML = draft.ingredients.map((ingredient, index) => `<li class="ingredient-chip">
    <span>${escapeHtml(ingredient)}</span>
    <button type="button" data-remove-ingredient="${index}" aria-label="Прибрати ${escapeHtml(ingredient)}">×</button>
  </li>`).join("");
}

function getIngredientIcon(ingredient, index) {
  const name = ingredient.toLocaleLowerCase("uk");
  const icons = [
    { words: ["яблук", "apple"], emoji: "🍎" },
    { words: ["банан", "banana"], emoji: "🍌" },
    { words: ["полуниц", "клубниц", "суниц", "strawber"], emoji: "🍓" },
    { words: ["апельсин", "orange"], emoji: "🍊" },
    { words: ["лимон", "lemon"], emoji: "🍋" },
    { words: ["груш", "pear"], emoji: "🍐" },
    { words: ["виноград", "grape"], emoji: "🍇" },
    { words: ["авокад", "avocado"], emoji: "🥑" },
    { words: ["моркв", "carrot"], emoji: "🥕" },
    { words: ["помідор", "томат", "tomato"], emoji: "🍅" },
    { words: ["огір", "cucumber"], emoji: "🥒" },
    { words: ["цибул", "onion"], emoji: "🧅" },
    { words: ["часник", "garlic"], emoji: "🧄" },
    { words: ["картоп", "potato"], emoji: "🥔" },
    { words: ["яйц", "egg"], emoji: "🥚" },
    { words: ["молок", "йогурт", "кефір", "вершк"], emoji: "🥛" },
    { words: ["сир", "cheese"], emoji: "🧀" },
    { words: ["хліб", "булк", "bread"], emoji: "🍞" },
    { words: ["мед", "honey"], emoji: "🍯" },
    { words: ["рис", "rice"], emoji: "🍚" },
    { words: ["макарон", "паста", "спагет"], emoji: "🍝" },
    { words: ["гриб", "mushroom"], emoji: "🍄" },
    { words: ["шоколад", "chocolate"], emoji: "🍫" },
    { words: ["курк", "курят", "chicken"], emoji: "🍗" },
    { words: ["м'яс", "ялович", "свинин"], emoji: "🥩" },
    { words: ["риб", "лосос", "тунец", "fish"], emoji: "🐟" },
    { words: ["сіль", "salt"], emoji: "🧂" },
    { words: ["борош", "flour"], emoji: "🌾" }
  ];
  const match = icons.find((item) => item.words.some((word) => name.includes(word)));
  const playfulIcons = ["🦄", "🦖", "🐙", "🚀", "🍄", "🛸", "🎈", "🐸"];
  return match ? match.emoji : playfulIcons[index % playfulIcons.length];
}

function displayResult(recipe) {
  currentRecipe = recipe;
  $("#result-adventure-name").textContent = recipe.adventureName;
  const mode = $("#result-mode");
  mode.textContent = recipe.result.kind === "fantasy"
    ? "🌙 ФАНТАСТИЧНА СТРАВА · ЛИШЕ ДЛЯ УЯВИ"
    : "🥕 СПРАВЖНЯ КУЛІНАРНА ПРИГОДА";
  mode.classList.toggle("fantasy", recipe.result.kind === "fantasy");
  $("#result-dish-name").textContent = recipe.result.dishName;
  $("#result-intro").textContent = recipe.result.intro;
  $("#result-quest").textContent = recipe.result.quest;
  $("#result-adult-note").textContent = recipe.result.adultNote;
  $("#result-ingredients").replaceChildren(...recipe.ingredients.map((ingredient, index) => {
    const item = document.createElement("li");
    const icon = document.createElement("span");
    icon.className = "ingredient-result-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = getIngredientIcon(ingredient, index);
    const text = document.createElement("span");
    text.className = "ingredient-result-text";
    text.textContent = ingredient;
    item.append(icon, text);
    return item;
  }));
  $("#result-steps").replaceChildren(...recipe.result.steps.map((step) => {
    const item = document.createElement("li");
    item.textContent = step;
    return item;
  }));
  showScreen("result-screen");
}

async function handleLogin(event) {
  event.preventDefault();
  const button = $("#login-button");
  button.disabled = true;
  loginError.hidden = true;

  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: loginPassword.value })
    });
    const result = await response.json();
    if (!response.ok) {
      loginError.textContent = response.status === 401
        ? "Не той пароль. Спробуй ще раз!"
        : result.error || "Не вдалося увійти. Спробуй ще раз.";
      loginError.hidden = false;
      loginPassword.select();
      return;
    }

    loginScreen.hidden = true;
    appScreen.hidden = false;
    try {
      recipes = readRecipes();
    } catch (error) {
      console.error("Не вдалося прочитати рецепти.", error);
      recipes = [];
      showToast("Не вдалося прочитати книгу рецептів. Дані в браузері не змінено.", true);
    }
    renderRecipes();
    showScreen("home-screen");
  } catch (error) {
    console.error("Не вдалося підключитися до локальної кухні.", error);
    loginError.textContent = "Кухня не відповідає. Перезапусти node server.js і спробуй знову.";
    loginError.hidden = false;
  } finally {
    button.disabled = false;
  }
}

async function createRecipe() {
  showScreen("loading-screen");
  try {
    const response = await fetch("/api/generate-recipe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adventureName: draft.name,
        ingredients: draft.ingredients
      })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "ШІ не зміг придумати рецепт. Спробуй ще раз.");
    }
    if (result.recipe.kind === "blocked") {
      showScreen("wizard-screen");
      $("#recipe-name-form").hidden = true;
      $("#ingredients-step").hidden = false;
      showToast("Ай-ай-ай! Давай без поганих слів. Заміни цей продукт.", true);
      return;
    }

    const recipe = {
      id: crypto.randomUUID(),
      adventureName: draft.name,
      ingredients: [...draft.ingredients],
      result: result.recipe,
      createdAt: new Date().toISOString()
    };
    const stored = saveRecipes([recipe, ...recipes]);
    displayResult(recipe);
    if (!stored) showToast("Рецепт готовий, але не зберігся в книзі.", true);
  } catch (error) {
    console.error("Не вдалося створити рецепт.", error);
    showScreen("wizard-screen");
    $("#recipe-name-form").hidden = true;
    $("#ingredients-step").hidden = false;
    showToast(error.message || "Не вдалося зв'язатися з ШІ. Спробуй пізніше.", true);
  }
}

loginForm.addEventListener("submit", handleLogin);

passwordToggle.addEventListener("click", () => {
  const showing = loginPassword.type === "text";
  loginPassword.type = showing ? "password" : "text";
  passwordToggle.textContent = showing ? "Показати" : "Сховати";
  passwordToggle.setAttribute("aria-pressed", String(!showing));
});

$("#logout-button").addEventListener("click", () => {
  appScreen.hidden = true;
  loginScreen.hidden = false;
  loginForm.reset();
  loginPassword.type = "password";
  passwordToggle.textContent = "Показати";
  passwordToggle.setAttribute("aria-pressed", "false");
  loginError.hidden = true;
  loginPassword.focus();
});

$("#create-recipe-button").addEventListener("click", startRecipe);

$("#recipe-name-form").addEventListener("submit", (event) => {
  event.preventDefault();
  draft.name = $("#recipe-name").value.trim();
  if (!draft.name) return;

  $("#recipe-name-form").hidden = true;
  $("#ingredients-step").hidden = false;
  $("#wizard-kicker").textContent = "КРОК 2 З 2";
  $(".step-dot:nth-child(3)").classList.add("active");
  ingredientInput.focus();
});

$("#ingredient-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const ingredient = ingredientInput.value.trim();
  if (!ingredient || draft.ingredients.length >= 10) return;
  if (draft.ingredients.some((item) => item.toLocaleLowerCase("uk") === ingredient.toLocaleLowerCase("uk"))) {
    showToast("Такий продукт уже є у кошику.", true);
    ingredientInput.select();
    return;
  }

  draft.ingredients.push(ingredient);
  ingredientInput.value = "";
  updateIngredientList();
  ingredientInput.focus();
});

ingredientList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-ingredient]");
  if (!button) return;
  draft.ingredients.splice(Number(button.dataset.removeIngredient), 1);
  updateIngredientList();
});

$("#wizard-back-button").addEventListener("click", () => {
  if (!$("#ingredients-step").hidden) {
    $("#ingredients-step").hidden = true;
    $("#recipe-name-form").hidden = false;
    $("#wizard-kicker").textContent = "КРОК 1 З 2";
    $(".step-dot:nth-child(3)").classList.remove("active");
    $("#recipe-name").focus();
    return;
  }
  showScreen("home-screen");
});

$("#generate-button").addEventListener("click", createRecipe);

recipeList.addEventListener("click", (event) => {
  const openButton = event.target.closest("[data-open-recipe]");
  if (openButton) {
    const recipe = recipes.find((item) => item.id === openButton.dataset.openRecipe);
    if (recipe) displayResult(recipe);
    return;
  }

  const deleteButton = event.target.closest("[data-delete-recipe]");
  if (!deleteButton) return;
  const recipe = recipes.find((item) => item.id === deleteButton.dataset.deleteRecipe);
  if (!recipe || !window.confirm(`Видалити пригоду «${recipe.adventureName}»?`)) return;
  const nextRecipes = recipes.filter((item) => item.id !== recipe.id);
  if (saveRecipes(nextRecipes)) renderRecipes();
});

$("#result-home-button").addEventListener("click", () => {
  renderRecipes();
  showScreen("home-screen");
});
$("#result-done-button").addEventListener("click", () => {
  renderRecipes();
  showScreen("home-screen");
});
