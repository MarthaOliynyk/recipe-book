const CONFIG = window.RecipeConfig;
const RecipeValidation = window.RecipeValidation;
const LEGACY_STORAGE_KEY = CONFIG.legacyRecipesStorageKey;
const $ = (selector) => document.querySelector(selector);
const recipeApiPath = (id) => `${CONFIG.apiRecipesPath}/${encodeURIComponent(id)}`;
const ingredientsApiPath = (id) => `${recipeApiPath(id)}/${CONFIG.apiIngredientSegment}`;
const ingredientApiPath = (id, index) => `${ingredientsApiPath(id)}/${index}`;
const generateApiPath = (id) => `${recipeApiPath(id)}/${CONFIG.apiGenerateSegment}`;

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
const recipeNameInput = $("#recipe-name");

let recipes = [];
let draftRecipe = null;
let currentRole = null;
let toastTimer;
const generationPollIntervalMs = 2000;
const generationMaxWaitMs = 3 * 60 * 1000;

document.title = CONFIG.appTitle;
document.querySelectorAll("[data-app-name]").forEach((element) => {
  element.textContent = CONFIG.appName;
});
document.querySelector("[data-app-home-link]").setAttribute("aria-label", `${CONFIG.appName} — головна`);

recipeNameInput.maxLength = CONFIG.maxNameLength;
recipeNameInput.pattern = RecipeValidation.recipeNamePattern.source;
recipeNameInput.title = `Літери, пробіли, дефіс, апостроф, ! або ?; не більше ${CONFIG.maxNameDigits} цифр і хоча б одна літера.`;
ingredientInput.maxLength = CONFIG.maxIngredientLength;
ingredientInput.pattern = RecipeValidation.ingredientPattern.source;
ingredientInput.title = "Літери, цифри, пробіли, дефіс, апостроф, кома, крапка, %, дужки.";
$("#ingredient-guide").textContent = `Додай від ${CONFIG.minIngredients} до ${CONFIG.maxIngredients} продуктів. По одному — і тисни «Додати».`;
$("#ingredient-max-count").textContent = CONFIG.maxIngredients;

function updateRecipeNameValidity() {
  const isEmpty = !recipeNameInput.value.trim();
  recipeNameInput.setCustomValidity(
    !isEmpty && !RecipeValidation.isValidRecipeName(recipeNameInput.value)
      ? `Використовуй лише дозволені символи, не більше ${CONFIG.maxNameDigits} цифр і хоча б одну літеру.`
      : ""
  );
}

recipeNameInput.addEventListener("input", updateRecipeNameValidity);

function updateIngredientValidity() {
  const isEmpty = !ingredientInput.value.trim();
  ingredientInput.setCustomValidity(
    !isEmpty && !RecipeValidation.isValidIngredient(ingredientInput.value)
      ? "Введи продукт літерами й цифрами; можна використовувати дефіс, апостроф, кому, крапку, %, дужки."
      : ""
  );
}

ingredientInput.addEventListener("input", updateIngredientValidity);

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers["Content-Type"] = "application/json";
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  let result = {};
  if (response.status !== 204) {
    try {
      result = await response.json();
    } catch {
      throw new Error("Сервер повернув незрозумілу відповідь.");
    }
  }
  if (!response.ok) {
    const error = new Error(result.error || "Не вдалося виконати запит.");
    error.status = response.status;
    throw error;
  }
  return result;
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

function renderRecipes() {
  $("#recipe-count").textContent = recipes.length;
  if (recipes.length === 0) {
    const emptyTitle = currentRole === "admin" ? "Поки що немає рецептів" : "Тут ще немає пригод";
    const emptyMessage = currentRole === "admin"
      ? "Нові рецепти з’являться тут після створення звичайним користувачем."
      : "Створи перший рецепт і додай його до своєї книги!";
    recipeList.innerHTML = `<div class="empty-book">
      <span class="empty-book-emoji" aria-hidden="true">📖</span>
      <h3>${emptyTitle}</h3>
      <p>${emptyMessage}</p>
    </div>`;
    return;
  }

  recipeList.innerHTML = recipes.map((recipe, index) => {
    const canOpenRecipe = currentRole !== "admin" || Boolean(recipe.result);
    const dish = recipe.result
      ? `${recipe.result.kind === "fantasy" ? "🌙 Фантазія · " : ""}${escapeHtml(recipe.result.dishName)}`
      : `Чернетка · ${recipe.ingredients.length} продуктів`;
    const openAttributes = canOpenRecipe
      ? `data-open-recipe="${escapeHtml(recipe.id)}"`
      : `disabled aria-label="Чернетку може продовжити звичайний користувач"`;
    const deleteButton = currentRole === "admin"
      ? `<button class="saved-recipe-delete" type="button" data-delete-recipe="${escapeHtml(recipe.id)}" aria-label="Видалити рецепт ${escapeHtml(recipe.adventureName)}">×</button>`
      : "";
    return `<article class="saved-recipe">
      <button class="saved-recipe-open" type="button" ${openAttributes}>
        <span class="saved-recipe-number">${String(index + 1).padStart(2, "0")}</span>
        <span class="saved-recipe-copy">
          <span class="saved-recipe-title">${escapeHtml(recipe.adventureName)}</span>
          <span class="saved-recipe-dish">${dish}</span>
        </span>
        <span class="saved-recipe-arrow" aria-hidden="true">↗</span>
      </button>
      ${deleteButton}
    </article>`;
  }).join("");
}

function setCurrentRole(role) {
  if (role !== "user" && role !== "admin") throw new Error("Сервер повернув невідому роль користувача.");
  currentRole = role;
  $("#create-recipe-button").hidden = role !== "user";
}

function upsertRecipe(recipe) {
  const index = recipes.findIndex((item) => item.id === recipe.id);
  if (index === -1) recipes = [recipe, ...recipes];
  else recipes[index] = recipe;
}

async function loadRecipes() {
  const response = await api(CONFIG.apiRecipesPath);
  recipes = response.recipes;
  if (currentRole === "user") {
    try {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy !== null) {
        const savedRecipes = JSON.parse(legacy);
        if (!Array.isArray(savedRecipes)) throw new Error("Старі рецепти мають неправильний формат.");
        if (savedRecipes.length > 0) {
          const imported = await api(CONFIG.apiImportRecipesPath, {
            method: "POST",
            body: JSON.stringify({ recipes: savedRecipes })
          });
          recipes = imported.recipes;
        }
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    } catch (error) {
      console.error("Не вдалося перенести старі рецепти на локальний сервер.", error);
      showToast("Не вдалося перенести старі рецепти. Дані в браузері залишилися.", true);
    }
  }
  renderRecipes();
}

function setWizardStep(step) {
  const showIngredients = step === "ingredients";
  $("#recipe-name-form").hidden = showIngredients;
  $("#ingredients-step").hidden = !showIngredients;
  $("#wizard-kicker").textContent = showIngredients ? "КРОК 2 З 2" : "КРОК 1 З 2";
  $(".step-dot:nth-child(1)").classList.add("active");
  $(".step-dot:nth-child(3)").classList.toggle("active", showIngredients);
}

function startRecipe() {
  draftRecipe = null;
  recipeNameInput.value = "";
  updateRecipeNameValidity();
  ingredientInput.value = "";
  updateIngredientValidity();
  updateIngredientList();
  setWizardStep("name");
  showScreen("wizard-screen");
  $("#recipe-name").focus();
}

function updateIngredientList() {
  const ingredients = draftRecipe?.ingredients || [];
  const count = ingredients.length;
  $("#ingredient-count").textContent = count;
  const remaining = Math.max(0, CONFIG.minIngredients - count);
  $("#ingredient-hint").textContent = remaining > 0
    ? `Ще потрібно ${remaining}`
    : count === CONFIG.maxIngredients ? "Усе готово!" : "Можна додати ще";
  generateButton.disabled = count < CONFIG.minIngredients || count > CONFIG.maxIngredients;
  $("#add-ingredient-button").disabled = count >= CONFIG.maxIngredients;
  ingredientInput.disabled = count >= CONFIG.maxIngredients;

  ingredientList.innerHTML = ingredients.map((ingredient, index) => `<li class="ingredient-chip">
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

function createSvgElement(name, attributes = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

function addIngredientGlyph(parent, x, y, icon, rotation) {
  const glyph = createSvgElement("text", {
    x,
    y,
    transform: `rotate(${rotation} ${x} ${y})`,
    "font-family": '"Apple Color Emoji", "Segoe UI Emoji", sans-serif',
    "font-size": "25",
    "text-anchor": "middle",
    "dominant-baseline": "central"
  });
  glyph.textContent = icon;
  parent.append(glyph);
}

function getFantasyColor(index) {
  return ["#e978a0", "#8ab8dc", "#e7bd55", "#9e87c4"][index % 4];
}

function addMagicMotif(parent, x, y, color, size, rotation) {
  const points = [];
  for (let point = 0; point < 10; point += 1) {
    const radius = point % 2 === 0 ? size : size * 0.42;
    const angle = (Math.PI * point) / 5 - Math.PI / 2;
    points.push(`${Math.cos(angle) * radius} ${Math.sin(angle) * radius}`);
  }
  parent.append(createSvgElement("polygon", {
    points: points.join(" "),
    transform: `translate(${x} ${y}) rotate(${rotation})`,
    fill: color,
    stroke: "#fff8df",
    "stroke-width": "1.5",
    "stroke-linejoin": "round"
  }));
}

function createRecipeIllustration(recipe) {
  const isFantasy = recipe.result.kind === "fantasy";
  const svg = createSvgElement("svg", {
    id: "result-artwork",
    viewBox: "0 0 360 250",
    role: "img",
    "aria-label": `Малюнок до рецепта «${recipe.result.dishName}»`
  });
  const title = createSvgElement("title");
  title.textContent = `Ілюстрація: ${recipe.result.dishName}`;
  svg.append(title);
  svg.append(createSvgElement("rect", {
    x: "3",
    y: "3",
    width: "354",
    height: "244",
    rx: "24",
    fill: isFantasy ? "#e9e1f6" : "#e4efdc"
  }));
  svg.append(createSvgElement("circle", {
    cx: "34",
    cy: "35",
    r: "12",
    fill: isFantasy ? "#d6c6ee" : "#f4d77e",
    opacity: ".8"
  }));
  svg.append(createSvgElement("circle", {
    cx: "323",
    cy: "210",
    r: "17",
    fill: isFantasy ? "#d6c6ee" : "#c4dfc3",
    opacity: ".8"
  }));
  svg.append(createSvgElement("ellipse", {
    cx: "180",
    cy: "128",
    rx: "119",
    ry: "91",
    fill: isFantasy ? "#fffaff" : "#fffdf7",
    stroke: isFantasy ? "#b6a2d4" : "#e9d8a8",
    "stroke-width": "7"
  }));
  svg.append(createSvgElement("ellipse", {
    cx: "180",
    cy: "128",
    rx: "99",
    ry: "72",
    fill: isFantasy ? "#f5effc" : "#f7f1df",
    stroke: isFantasy ? "#ded2ee" : "#efe5cb",
    "stroke-width": "2"
  }));

  const ingredients = recipe.ingredients.slice(0, 10);
  ingredients.forEach((ingredient, index) => {
    const angle = (Math.PI * 2 * index) / Math.max(ingredients.length, 1) - Math.PI / 2;
    const x = 180 + Math.cos(angle) * 57;
    const y = 128 + Math.sin(angle) * 42;
    if (isFantasy) {
      addMagicMotif(svg, x, y, getFantasyColor(index), 9 + (index % 3) * 2, index * 13);
    } else {
      addIngredientGlyph(svg, x, y, getIngredientIcon(ingredient, index), index * 19 - 25);
    }
  });
  return svg;
}

function displayResult(recipe) {
  $("#result-adventure-name").textContent = recipe.adventureName;
  const mode = $("#result-mode");
  mode.textContent = recipe.result.kind === "fantasy"
    ? "🌙 ФАНТАСТИЧНА СТРАВА · ЛИШЕ ДЛЯ УЯВИ"
    : "🥕 СПРАВЖНЯ КУЛІНАРНА ПРИГОДА";
  mode.classList.toggle("fantasy", recipe.result.kind === "fantasy");
  $("#result-dish-name").textContent = recipe.result.dishName;
  $("#result-intro").textContent = recipe.result.intro;
  $("#result-quest").textContent = recipe.result.quest;
  $("#result-artwork").replaceWith(createRecipeIllustration(recipe));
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
    const session = await api(CONFIG.apiLoginPath, {
      method: "POST",
      body: JSON.stringify({ password: loginPassword.value })
    });
    setCurrentRole(session.role);
    await loadRecipes();
    loginScreen.hidden = true;
    appScreen.hidden = false;
    showScreen("home-screen");
    loginPassword.value = "";
  } catch (error) {
    loginError.textContent = error.status === 401
      ? "Не той пароль. Спробуй ще раз!"
      : error.message || "Не вдалося увійти. Спробуй ще раз.";
    loginError.hidden = false;
    if (error.status === 401) loginPassword.select();
  } finally {
    button.disabled = false;
  }
}

async function createRecipe() {
  if (!draftRecipe) return;
  generateButton.disabled = true;
  showScreen("loading-screen");
  try {
    let result = await api(generateApiPath(draftRecipe.id), { method: "POST" });
    const deadline = Date.now() + generationMaxWaitMs;
    while (result.status === "pending" && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, generationPollIntervalMs));
      result = await api(generateApiPath(draftRecipe.id), { method: "GET" });
      if (result.recipe) {
        draftRecipe = result.recipe;
        upsertRecipe(draftRecipe);
        renderRecipes();
      }
    }
    if (result.status === "pending") {
      throw new Error("Генерація ще триває. Натисни «Придумати страву» ще раз, щоб перевірити результат.");
    }
    if (result.status === "idle") {
      throw new Error("Не знайдено активної генерації. Спробуй ще раз.");
    }
    if (result.blocked) {
      draftRecipe = result.recipe;
      upsertRecipe(draftRecipe);
      renderRecipes();
      updateIngredientList();
      showScreen("wizard-screen");
      if (result.field === "adventureName" || result.field === "all") {
        setWizardStep("name");
        recipeNameInput.value = draftRecipe.adventureName;
        updateRecipeNameValidity();
        recipeNameInput.focus();
        showToast("Ай-ай-ай! Назву пригоди очистили. Придумай іншу, будь ласка.", true);
      } else {
        setWizardStep("ingredients");
        ingredientInput.focus();
        showToast("Ай-ай-ай! Ми очистили список продуктів. Додай їх знову без поганих слів.", true);
      }
      return;
    }
    draftRecipe = result.recipe;
    upsertRecipe(draftRecipe);
    renderRecipes();
    displayResult(draftRecipe);
  } catch (error) {
    console.error("Не вдалося створити рецепт.", error);
    showScreen("wizard-screen");
    setWizardStep("ingredients");
    showToast(error.message || "Не вдалося зв'язатися з ШІ. Спробуй пізніше.", true);
  } finally {
    generateButton.disabled = !draftRecipe
      || draftRecipe.ingredients.length < CONFIG.minIngredients
      || draftRecipe.ingredients.length > CONFIG.maxIngredients;
  }
}

loginForm.addEventListener("submit", handleLogin);

passwordToggle.addEventListener("click", () => {
  const showing = loginPassword.type === "text";
  loginPassword.type = showing ? "password" : "text";
  passwordToggle.textContent = showing ? "Показати" : "Сховати";
  passwordToggle.setAttribute("aria-pressed", String(!showing));
});

$("#logout-button").addEventListener("click", async () => {
  try {
    await api(CONFIG.apiLogoutPath, { method: "POST" });
    appScreen.hidden = true;
    loginScreen.hidden = false;
    recipes = [];
    draftRecipe = null;
    currentRole = null;
    $("#create-recipe-button").hidden = false;
    loginForm.reset();
    loginPassword.type = "password";
    passwordToggle.textContent = "Показати";
    passwordToggle.setAttribute("aria-pressed", "false");
    loginError.hidden = true;
    loginPassword.focus();
  } catch (error) {
    showToast(error.message || "Не вдалося вийти.", true);
  }
});

$("#create-recipe-button").addEventListener("click", startRecipe);

$("#recipe-name-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = $("#recipe-name-form button[type='submit']");
  button.disabled = true;
  try {
    const result = await api(draftRecipe ? recipeApiPath(draftRecipe.id) : CONFIG.apiRecipesPath, {
      method: draftRecipe ? "PATCH" : "POST",
      body: JSON.stringify({ adventureName: $("#recipe-name").value.trim() })
    });
    draftRecipe = result.recipe;
    upsertRecipe(draftRecipe);
    renderRecipes();
    ingredientInput.value = "";
    updateIngredientValidity();
    updateIngredientList();
    setWizardStep("ingredients");
    ingredientInput.focus();
  } catch (error) {
    showToast(error.message || "Не вдалося створити пригоду.", true);
  } finally {
    button.disabled = false;
  }
});

$("#ingredient-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!draftRecipe) return;
  const ingredient = ingredientInput.value.trim();
  if (!ingredient) return;
  const button = $("#add-ingredient-button");
  button.disabled = true;
  try {
    const result = await api(ingredientsApiPath(draftRecipe.id), {
      method: "POST",
      body: JSON.stringify({ ingredient })
    });
    draftRecipe = result.recipe;
    upsertRecipe(draftRecipe);
    renderRecipes();
    ingredientInput.value = "";
    updateIngredientValidity();
    updateIngredientList();
    ingredientInput.focus();
  } catch (error) {
    showToast(error.message || "Не вдалося додати продукт.", true);
    ingredientInput.select();
  } finally {
    button.disabled = draftRecipe?.ingredients.length >= CONFIG.maxIngredients;
  }
});

ingredientList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-remove-ingredient]");
  if (!button || !draftRecipe) return;
  button.disabled = true;
  try {
    const index = Number(button.dataset.removeIngredient);
    const result = await api(ingredientApiPath(draftRecipe.id, index), { method: "DELETE" });
    draftRecipe = result.recipe;
    upsertRecipe(draftRecipe);
    renderRecipes();
    updateIngredientList();
  } catch (error) {
    showToast(error.message || "Не вдалося прибрати продукт.", true);
    button.disabled = false;
  }
});

$("#wizard-back-button").addEventListener("click", () => {
  if (!$("#ingredients-step").hidden) {
    setWizardStep("name");
    recipeNameInput.value = draftRecipe?.adventureName || "";
    updateRecipeNameValidity();
    recipeNameInput.focus();
    return;
  }
  renderRecipes();
  showScreen("home-screen");
});

$("#generate-button").addEventListener("click", createRecipe);

recipeList.addEventListener("click", async (event) => {
  const openButton = event.target.closest("[data-open-recipe]");
  if (openButton) {
    const recipe = recipes.find((item) => item.id === openButton.dataset.openRecipe);
    if (!recipe) return;
    if (recipe.result) {
      displayResult(recipe);
      return;
    }
    draftRecipe = recipe;
    ingredientInput.value = "";
    updateIngredientValidity();
    updateIngredientList();
    setWizardStep("ingredients");
    showScreen("wizard-screen");
    ingredientInput.focus();
    return;
  }

  const deleteButton = event.target.closest("[data-delete-recipe]");
  if (!deleteButton) return;
  const recipe = recipes.find((item) => item.id === deleteButton.dataset.deleteRecipe);
  if (!recipe || !window.confirm(`Видалити пригоду «${recipe.adventureName}»?`)) return;
  deleteButton.disabled = true;
  try {
    await api(recipeApiPath(recipe.id), { method: "DELETE" });
    recipes = recipes.filter((item) => item.id !== recipe.id);
    renderRecipes();
  } catch (error) {
    showToast(error.message || "Не вдалося видалити пригоду.", true);
    deleteButton.disabled = false;
  }
});

$("#result-home-button").addEventListener("click", () => {
  renderRecipes();
  showScreen("home-screen");
});
$("#result-done-button").addEventListener("click", () => {
  renderRecipes();
  showScreen("home-screen");
});

async function restoreSession() {
  try {
    const session = await api(CONFIG.apiSessionPath);
    if (!session.authenticated) return;
    setCurrentRole(session.role);
    await loadRecipes();
    loginScreen.hidden = true;
    appScreen.hidden = false;
    showScreen("home-screen");
  } catch (error) {
    if (error.status !== 401) {
      loginError.textContent = error.message || "Не вдалося відкрити локальну книгу рецептів.";
      loginError.hidden = false;
    }
  }
}

restoreSession();
