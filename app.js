// PULSE 3.0 — local-first training journal.
// Existing PULSE v2 records are kept and upgraded in place.
const $ = (id) => document.getElementById(id);
const DB_NAME = "pulse-local-db";
const DB_VERSION = 1;
const STORE = "app";
const FALLBACK_KEY = "pulse-local-data-v1";

const EXERCISES = [
  { name: "Жим лежачи", category: "Груди", equipment: "Штанга" },
  { name: "Віджимання від підлоги", category: "Груди", equipment: "Власна вага" },
  { name: "Жим гантелей лежачи", category: "Груди", equipment: "Гантелі" },
  { name: "Тяга верхнього блока", category: "Спина", equipment: "Тренажер" },
  { name: "Тяга гантелі в нахилі", category: "Спина", equipment: "Гантелі" },
  { name: "Підтягування", category: "Спина", equipment: "Турнік" },
  { name: "Присідання", category: "Ноги", equipment: "Власна вага / штанга" },
  { name: "Румунська тяга", category: "Ноги", equipment: "Гантелі / штанга" },
  { name: "Випади", category: "Ноги", equipment: "Власна вага / гантелі" },
  { name: "Жим гантелей над головою", category: "Плечі", equipment: "Гантелі" },
  { name: "Махи гантелями в сторони", category: "Плечі", equipment: "Гантелі" },
  { name: "Згинання рук з гантелями", category: "Руки", equipment: "Гантелі" },
  { name: "Розгинання рук на блоці", category: "Руки", equipment: "Тренажер" },
  { name: "Планка", category: "Кор", equipment: "Власна вага" },
  { name: "Скручування", category: "Кор", equipment: "Власна вага" },
  { name: "Ходьба / біг", category: "Кардіо", equipment: "Без обладнання" }
];

const STARTER_ROUTINES = [
  { id: "starter-full", title: "Повне тіло", description: "Базовий набір вправ на різні групи м’язів.", category: "Загальне", exercises: ["Присідання", "Віджимання від підлоги", "Тяга гантелі в нахилі", "Планка"] },
  { id: "starter-upper", title: "Верхня частина", description: "Вправи для грудей, спини, плечей і рук.", category: "Верх", exercises: ["Жим лежачи", "Тяга верхнього блока", "Жим гантелей над головою", "Згинання рук з гантелями"] },
  { id: "starter-move", title: "Рух і кор", description: "Простий набір для загальної рухової активності.", category: "Рух", exercises: ["Ходьба / біг", "Випади", "Планка", "Скручування"] }
];

let db = null;
let profile = null;
let workouts = [];
let routines = [];
let settings = { theme: "light" };
let currentPage = "home";
let workoutTab = "log";
let currentPeriod = 7;
let calendarDate = new Date();
let selectedCalendarDate = null;
let workoutStartedAt = null;
let timerInterval = null;
let timerEndsAt = 0;
let timerRemaining = 90;
let timerRunning = false;
let toastTimeout = null;

const icon = (name, cls = "icon") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const uid = () => (crypto?.randomUUID ? crypto.randomUUID() : `pulse-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const escapeHtml = (value = "") => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (value = "P") => String(value).trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase() || "P";
const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const dateKey = value => {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmtDate = (value, options = { day: "numeric", month: "short", year: "numeric" }) => new Intl.DateTimeFormat("uk-UA", options).format(new Date(value));
const fmtTime = value => new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
const plural = (value, forms) => {
  const n = Math.abs(value) % 100, last = n % 10;
  if (n > 10 && n < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
};
const formatNumber = value => new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }).format(value);

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.remove("show"), 2800);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("IndexedDB недоступний"));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Не вдалося відкрити сховище"));
  });
}

function normalizeWorkout(workout) {
  const exercises = Array.isArray(workout?.exercises) ? workout.exercises : [];
  return {
    id: String(workout?.id || uid()),
    title: String(workout?.title || "Тренування"),
    performed_at: workout?.performed_at || new Date().toISOString(),
    notes: String(workout?.notes || ""),
    duration_sec: Math.max(0, num(workout?.duration_sec)),
    exercises: exercises.map(ex => {
      const match = EXERCISES.find(item => item.name.toLowerCase() === String(ex?.name || "").toLowerCase());
      return {
        name: String(ex?.name || "Вправа"),
        category: String(ex?.category || match?.category || "Інше"),
        sets: (Array.isArray(ex?.sets) ? ex.sets : []).map((set, index) => ({
          set_number: index + 1,
          reps: Math.max(0, num(set?.reps)),
          weight_kg: set?.weight_kg === null || set?.weight_kg === "" || set?.weight_kg === undefined ? null : Math.max(0, num(set.weight_kg)),
          completed: set?.completed !== false
        }))
      };
    })
  };
}

async function readState() {
  let value = null;
  try {
    db = await openDatabase();
    value = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get("main");
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } catch (error) {
    console.warn("PULSE: IndexedDB недоступний, пробую localStorage.", error);
  }
  if (!value) {
    try {
      const raw = localStorage.getItem(FALLBACK_KEY);
      value = raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.warn("PULSE: localStorage недоступний.", error);
    }
  }
  if (!value) return null;
  return {
    profile: value.profile ? { full_name: String(value.profile.full_name || value.profile.name || ""), created_at: value.profile.created_at || null, updated_at: value.profile.updated_at || null } : null,
    workouts: (Array.isArray(value.workouts) ? value.workouts : []).map(normalizeWorkout),
    routines: Array.isArray(value.routines) ? value.routines : [],
    settings: { theme: value.settings?.theme === "dark" ? "dark" : "light" }
  };
}

async function writeState() {
  const payload = { profile, workouts, routines, settings, updatedAt: new Date().toISOString(), appVersion: 3 };
  let saved = false;
  if (db) {
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(payload, "main");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      saved = true;
    } catch (error) {
      console.warn("PULSE: помилка IndexedDB, переходжу на localStorage.", error);
    }
  }
  if (!saved) {
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(payload));
      saved = true;
    } catch (error) {
      toast("Не вдалося зберегти дані. Зроби резервну копію або звільни місце.");
      throw error;
    }
  }
}

function showWelcome() {
  $("welcome-screen").classList.remove("hidden");
  $("app").classList.add("hidden");
}
function showApp() {
  $("welcome-screen").classList.add("hidden");
  $("app").classList.remove("hidden");
}
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  const dark = settings.theme === "dark";
  $("theme-icon").innerHTML = `<use href="#i-${dark ? "sun" : "moon"}"></use>`;
  const themeAction = dark ? "Увімкнути світлу тему" : "Увімкнути темну тему";
  $("theme-toggle").title = themeAction;
  $("theme-toggle").setAttribute("aria-label", themeAction);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111410" : "#f5f6f2");
}
function fillProfile() {
  const name = profile?.full_name || "Спортсмене";
  $("welcome-user").textContent = name;
  $("avatar-button").textContent = initials(name);
  $("profile-avatar").textContent = initials(name);
  $("profile-heading").textContent = name;
  $("profile-name").value = profile?.full_name || "";
}
function startApp() {
  if (!profile) return showWelcome();
  showApp();
  fillProfile();
  applyTheme();
  const now = new Date();
  $("top-date").textContent = fmtDate(now, { weekday: "long", day: "numeric", month: "long" }).toUpperCase();
  renderAll();
  navigate(currentPage, false);
}

$("welcome-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("welcome-name").value.trim();
  if (!name) return toast("Вкажи ім’я, щоб створити профіль.");
  profile = { ...(profile || {}), full_name: name, created_at: profile?.created_at || new Date().toISOString() };
  try {
    await writeState();
    startApp();
    toast("Твій простір PULSE готовий.");
  } catch (error) {
    toast("Не вдалося зберегти профіль у браузері.");
  }
});

function navigate(page, updateHistory = true) {
  if (!$("page-" + page)) return;
  currentPage = page;
  document.querySelectorAll(".page").forEach(el => el.classList.toggle("active", el.id === `page-${page}`));
  document.querySelectorAll(".nav-item[data-page], .mobile-nav-item[data-page]").forEach(el => el.classList.toggle("active", el.dataset.page === page));
  const titles = { home: "Огляд", workouts: "Тренування", progress: "Прогрес", calendar: "Календар", profile: "Профіль і дані" };
  $("page-heading").textContent = titles[page] || "PULSE";
  if (page === "progress") renderProgress();
  if (page === "calendar") renderCalendar();
  if (page === "workouts") renderWorkoutPanel();
  if (updateHistory && location.hash !== `#${page}`) history.replaceState(null, "", `#${page}`);
}

document.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    navigate(pageButton.dataset.page);
    if (pageButton.dataset.workoutTab) setWorkoutTab(pageButton.dataset.workoutTab);
    return;
  }
  const actionButton = event.target.closest("[data-action='new-workout']");
  if (actionButton) openWorkout();
  const routineButton = event.target.closest("[data-start-routine]");
  if (routineButton) {
    const routine = [...STARTER_ROUTINES, ...routines].find(item => item.id === routineButton.dataset.startRoutine);
    if (routine) openWorkout(routine);
  }
  const libraryButton = event.target.closest("[data-add-library]");
  if (libraryButton) {
    const exercise = EXERCISES.find(item => item.name === libraryButton.dataset.addLibrary);
    if (exercise) openWorkout({ title: exercise.name, exercises: [exercise.name] });
  }
});

$("avatar-button").addEventListener("click", () => navigate("profile"));
$("theme-toggle").addEventListener("click", async () => {
  settings.theme = settings.theme === "dark" ? "light" : "dark";
  applyTheme();
  await writeState();
});

$("profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("profile-name").value.trim();
  if (!name) return toast("Ім’я не може бути порожнім.");
  profile = { ...profile, full_name: name, updated_at: new Date().toISOString() };
  await writeState();
  fillProfile();
  toast("Профіль оновлено.");
});

function allSets(list) {
  return list.reduce((total, workout) => total + (workout.exercises || []).reduce((sum, exercise) => sum + (exercise.sets || []).length, 0), 0);
}
function totalVolume(list) {
  return list.reduce((total, workout) => total + (workout.exercises || []).reduce((sum, exercise) => sum + (exercise.sets || []).reduce((sub, set) => sub + (set.weight_kg == null ? 0 : num(set.weight_kg) * num(set.reps)), 0), 0), 0);
}
function weekStart(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
function thisWeekWorkouts() {
  const start = weekStart();
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return workouts.filter(workout => new Date(workout.performed_at) >= start && new Date(workout.performed_at) < end);
}
function renderAll() {
  renderHome();
  renderWorkoutList();
  renderProgress();
  renderCalendar();
  updateNavCounts();
  renderWorkoutPanel();
}
function updateNavCounts() {
  $("nav-workout-count").textContent = workouts.length;
  $("log-tab-count").textContent = workouts.length;
}

function renderHome() {
  const recent = [...workouts].sort((a, b) => new Date(b.performed_at) - new Date(a.performed_at)).slice(0, 4);
  const week = thisWeekWorkouts();
  $("metric-workouts").textContent = workouts.length;
  $("metric-sets").textContent = allSets(workouts);
  $("metric-volume").innerHTML = `${formatNumber(totalVolume(workouts))} <em>кг</em>`;
  $("week-total").textContent = week.length;
  $("week-subtitle").textContent = week.length ? `${week.length} ${plural(week.length, ["запис", "записи", "записів"])} цього тижня` : "Тиждень тільки починається";
  $("recent-list").innerHTML = recent.length ? recent.map(workoutRow).join("") : emptyState("Поки немає записів", "Створи перше тренування, щоб почати історію.");
  renderWeekChart();
  renderHomeRoutines();
  updateNavCounts();
}

function workoutSummary(workout) {
  const exercises = workout.exercises || [];
  const sets = exercises.reduce((n, exercise) => n + (exercise.sets || []).length, 0);
  const details = `${exercises.length} ${plural(exercises.length, ["вправа", "вправи", "вправ"])} · ${sets} ${plural(sets, ["підхід", "підходи", "підходів"])}`;
  return { exercises: exercises.length, sets, details };
}
function workoutRow(workout) {
  const summary = workoutSummary(workout);
  const date = new Date(workout.performed_at);
  return `<div class="workout-record">
    <div class="record-mark">${icon("workout")}</div>
    <div class="record-main"><strong>${escapeHtml(workout.title)}</strong><small>${escapeHtml(fmtDate(date))} · ${fmtTime(date)}</small></div>
    <div class="record-meta">${summary.details}</div>
    <div class="record-actions"><button type="button" data-view-workout="${escapeHtml(workout.id)}" aria-label="Переглянути тренування" title="Переглянути">${icon("arrow")}</button><button type="button" data-delete-workout="${escapeHtml(workout.id)}" aria-label="Видалити тренування" title="Видалити">${icon("trash")}</button></div>
  </div>`;
}
function emptyState(title, message) {
  return `<div class="empty-state"><strong>${escapeHtml(title)}</strong>${escapeHtml(message)}</div>`;
}

function renderWeekChart() {
  const start = weekStart();
  const values = [];
  const labels = ["пн", "вт", "ср", "чт", "пт", "сб", "нд"];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    values.push({ key: dateKey(d), label: labels[i], count: workouts.filter(w => dateKey(w.performed_at) === dateKey(d)).length, today: dateKey(d) === dateKey(new Date()) });
  }
  const max = Math.max(1, ...values.map(item => item.count));
  $("week-chart").innerHTML = values.map(item => {
    const h = item.count ? Math.max(10, item.count / max * 100) : 3;
    return `<div class="week-bar-col"><div class="week-bar-track"><div class="week-bar ${item.count ? "active" : ""} ${item.today ? "today" : ""}" style="height:${h}%" title="${item.count} тренувань"></div></div><span>${item.label}</span></div>`;
  }).join("");
  $("week-days").textContent = `${values.filter(item => item.count).length} активних ${plural(values.filter(item => item.count).length, ["день", "дні", "днів"])}`;
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  $("week-range").textContent = `${start.getDate()}–${end.getDate()} ${new Intl.DateTimeFormat("uk-UA", { month: "short" }).format(end)}`;
}

function renderHomeRoutines() {
  const homePlans = [...routines.slice(0, 2), ...STARTER_ROUTINES].slice(0, 3);
  $("home-routines").innerHTML = homePlans.map(routine => routineCard(routine, true)).join("");
}
function routineCard(routine, compact = false) {
  const exercises = routine.exercises || [];
  const desc = routine.description || `${exercises.length} ${plural(exercises.length, ["вправа", "вправи", "вправ"])}`;
  return `<article class="routine-card"><div class="routine-top"><span class="routine-symbol">${icon("repeat")}</span><span class="micro-label">${escapeHtml(routine.category || "MY PLAN")}</span></div><h4>${escapeHtml(routine.title)}</h4><p>${escapeHtml(desc)}${compact ? ` · ${exercises.length} вправ` : ""}</p><button class="routine-start" data-start-routine="${escapeHtml(routine.id)}">Почати план ${icon("arrow")}</button></article>`;
}

function renderWorkoutList() {
  const sorted = [...workouts].sort((a, b) => new Date(b.performed_at) - new Date(a.performed_at));
  $("workout-list").innerHTML = sorted.length ? sorted.map(workoutRow).join("") : emptyState("Журнал поки порожній", "Натисни «Створити», щоб додати перший запис.");
  updateNavCounts();
}
function renderWorkoutPanel() {
  document.querySelectorAll(".workout-panel").forEach(el => el.classList.toggle("active", el.id === `workout-panel-${workoutTab}`));
  document.querySelectorAll(".tab[data-workout-tab]").forEach(el => el.classList.toggle("active", el.dataset.workoutTab === workoutTab));
  if (workoutTab === "plans") {
    $("starter-routines").innerHTML = STARTER_ROUTINES.map(item => routineCard(item)).join("");
    $("custom-routines").innerHTML = routines.length ? routines.map(item => `<article class="routine-card"><div class="routine-top"><span class="routine-symbol">${icon("book")}</span><button class="mini-icon-button" type="button" data-delete-routine="${escapeHtml(item.id)}" aria-label="Видалити план">${icon("trash")}</button></div><h4>${escapeHtml(item.title)}</h4><p>${(item.exercises || []).length} вправ · Власний план</p><button class="routine-start" data-start-routine="${escapeHtml(item.id)}">Почати план ${icon("arrow")}</button></article>`).join("") : emptyState("Тут будуть твої плани", "Під час збереження тренування можна створити власний шаблон.");
  }
  if (workoutTab === "library") renderExerciseLibrary();
  if (workoutTab === "log") filterWorkoutList();
}
function setWorkoutTab(tab) {
  if (!["log", "plans", "library"].includes(tab)) return;
  workoutTab = tab;
  renderWorkoutPanel();
}
function filterWorkoutList() {
  const query = ($("workout-search").value || "").trim().toLocaleLowerCase("uk-UA");
  const filtered = [...workouts].filter(w => w.title.toLocaleLowerCase("uk-UA").includes(query)).sort((a, b) => new Date(b.performed_at) - new Date(a.performed_at));
  $("workout-list").innerHTML = filtered.length ? filtered.map(workoutRow).join("") : emptyState("Нічого не знайдено", query ? "Спробуй іншу назву." : "Тут поки немає тренувань.");
  $("workout-result-count").textContent = `${filtered.length} ${plural(filtered.length, ["запис", "записи", "записів"])}`;
}
$("workout-search").addEventListener("input", filterWorkoutList);
$("workout-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-workout-tab]");
  if (button) setWorkoutTab(button.dataset.workoutTab);
});

function renderExerciseLibrary() {
  const query = ($("exercise-search").value || "").trim().toLocaleLowerCase("uk-UA");
  const category = $("exercise-filter").value;
  const filtered = EXERCISES.filter(ex => (category === "all" || ex.category === category) && `${ex.name} ${ex.category} ${ex.equipment}`.toLocaleLowerCase("uk-UA").includes(query));
  $("exercise-library").innerHTML = filtered.length ? filtered.map(ex => `<article class="library-item"><span class="record-mark">${icon("workout")}</span><div><strong>${escapeHtml(ex.name)}</strong><small>${escapeHtml(ex.category)} · ${escapeHtml(ex.equipment)}</small></div><button type="button" data-add-library="${escapeHtml(ex.name)}" aria-label="Додати ${escapeHtml(ex.name)}">${icon("plus")}</button></article>`).join("") : emptyState("Немає збігів", "Зміни пошуковий запит або фільтр.");
}
$("exercise-search").addEventListener("input", renderExerciseLibrary);
$("exercise-filter").addEventListener("change", renderExerciseLibrary);

/* Progress */
function workoutsInPeriod(period = currentPeriod) {
  if (period === "all") return workouts;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - Number(period) + 1);
  return workouts.filter(w => new Date(w.performed_at) >= start);
}
function renderProgress() {
  if (!$('period-workouts')) return;
  const filtered = workoutsInPeriod();
  const labels = { 7: "Останні 7 днів", 30: "Останні 30 днів", 90: "Останні 90 днів", all: "За весь час" };
  $("period-workouts").textContent = filtered.length;
  $("period-sets").textContent = allSets(filtered);
  $("period-volume").innerHTML = `${formatNumber(totalVolume(filtered))} <em>кг</em>`;
  $("period-description").textContent = labels[currentPeriod];
  renderProgressChart();
  renderPersonalRecords(filtered);
  renderTrainingMix(filtered);
}
$("period-tabs").addEventListener("click", event => {
  const button = event.target.closest("[data-period]");
  if (!button) return;
  currentPeriod = button.dataset.period === "all" ? "all" : Number(button.dataset.period);
  document.querySelectorAll(".period").forEach(el => el.classList.toggle("active", el === button));
  renderProgress();
});

function chartBuckets() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  if (currentPeriod === 7) {
    const start = new Date(today); start.setDate(start.getDate() - 6);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start); d.setDate(start.getDate() + i);
      return { start: d, end: new Date(d.getTime() + 86400000), label: new Intl.DateTimeFormat("uk-UA", { weekday: "short" }).format(d) };
    });
  }
  if (currentPeriod === 30 || currentPeriod === 90) {
    const count = currentPeriod === 30 ? 5 : 13;
    const span = currentPeriod === 30 ? 6 : 7;
    const start = new Date(today); start.setDate(start.getDate() - (count * span - 1));
    return Array.from({ length: count }, (_, i) => {
      const d = new Date(start); d.setDate(start.getDate() + i * span);
      const end = new Date(d); end.setDate(d.getDate() + span);
      return { start: d, end, label: `${d.getDate()}/${d.getMonth() + 1}` };
    });
  }
  const start = new Date(today.getFullYear(), today.getMonth() - 5, 1);
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    return { start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1), label: new Intl.DateTimeFormat("uk-UA", { month: "short" }).format(d) };
  });
}
function renderProgressChart() {
  const buckets = chartBuckets().map(bucket => ({ ...bucket, count: workouts.filter(w => {
    const d = new Date(w.performed_at); return d >= bucket.start && d < bucket.end;
  }).length }));
  const width = 760, height = 210, left = 26, right = 18, top = 17, bottom = 33;
  const chartHeight = height - top - bottom;
  const max = Math.max(1, ...buckets.map(b => b.count));
  const gap = buckets.length > 9 ? 12 : 20;
  const barWidth = Math.max(12, (width - left - right - gap * (buckets.length - 1)) / buckets.length);
  let bars = "", grid = "";
  for (let i = 0; i < 4; i++) {
    const y = top + (chartHeight / 3) * i;
    grid += `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" stroke="var(--line)" stroke-width="1"/>`;
  }
  buckets.forEach((bucket, i) => {
    const x = left + i * (barWidth + gap);
    const h = bucket.count ? Math.max(5, bucket.count / max * chartHeight) : 2;
    const y = top + chartHeight - h;
    bars += `<rect x="${x}" y="${y}" width="${barWidth}" height="${h}" rx="5" fill="${bucket.count ? "var(--accent-dark)" : "var(--line-strong)"}" opacity="${bucket.count ? 1 : .65}"/><text x="${x + barWidth / 2}" y="${height - 8}" fill="var(--muted)" text-anchor="middle" font-size="10" font-family="Arial,sans-serif">${escapeHtml(bucket.label)}</text>`;
    if (bucket.count) bars += `<text x="${x + barWidth / 2}" y="${Math.max(11, y - 6)}" fill="var(--muted)" text-anchor="middle" font-size="9" font-family="Arial,sans-serif">${bucket.count}</text>`;
  });
  $("progress-chart").innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Графік кількості тренувань за період">${grid}${bars}</svg>`;
}
function renderPersonalRecords(list) {
  const map = new Map();
  list.forEach(workout => (workout.exercises || []).forEach(exercise => {
    const key = exercise.name.toLocaleLowerCase("uk-UA");
    if (!map.has(key)) map.set(key, { name: exercise.name, bestWeight: null, bestReps: 0, date: workout.performed_at, sets: 0 });
    const item = map.get(key);
    (exercise.sets || []).forEach(set => {
      item.sets++;
      if (set.weight_kg != null && (item.bestWeight == null || num(set.weight_kg) > item.bestWeight)) {
        item.bestWeight = num(set.weight_kg); item.date = workout.performed_at;
      }
      if (num(set.reps) > item.bestReps) item.bestReps = num(set.reps);
    });
  }));
  const rows = [...map.values()].sort((a, b) => (b.bestWeight ?? 0) - (a.bestWeight ?? 0)).slice(0, 6);
  $("personal-records").innerHTML = rows.length ? rows.map(item => `<div class="workout-record"><div class="record-mark">${icon("award")}</div><div class="record-main"><strong>${escapeHtml(item.name)}</strong><small>${fmtDate(item.date)} · ${item.sets} ${plural(item.sets, ["підхід", "підходи", "підходів"])}</small></div><div class="record-meta">${item.bestWeight == null ? `${item.bestReps} повт.` : `${formatNumber(item.bestWeight)} кг`}</div></div>`).join("") : emptyState("Ще немає результатів", "Записи з вправами з’являться тут.");
}
function exerciseCategory(exercise) {
  const known = EXERCISES.find(item => item.name.toLowerCase() === String(exercise.name || "").toLowerCase());
  return exercise.category || known?.category || "Інше";
}
function renderTrainingMix(list) {
  const counts = new Map();
  list.forEach(workout => (workout.exercises || []).forEach(exercise => {
    const category = exerciseCategory(exercise);
    counts.set(category, (counts.get(category) || 0) + 1);
  }));
  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7);
  const max = Math.max(1, ...entries.map(entry => entry[1]));
  $("training-mix").innerHTML = entries.length ? entries.map(([name, count]) => `<div class="mix-row"><span class="mix-name">${escapeHtml(name)}</span><span class="mix-track"><span class="mix-fill" style="display:block;width:${count / max * 100}%"></span></span><span class="mix-count">${count}</span></div>`).join("") : emptyState("Поки немає даних", "Додай кілька вправ у журнал.");
}

/* Workout editor */
function fillExerciseSelect() {
  const groups = [...new Set(EXERCISES.map(item => item.category))];
  $("exercise-choice").innerHTML = `<option value="">Обери вправу…</option>${groups.map(group => `<optgroup label="${escapeHtml(group)}">${EXERCISES.filter(item => item.category === group).map(item => `<option value="${escapeHtml(item.name)}">${escapeHtml(item.name)}</option>`).join("")}</optgroup>`).join("")}<option value="__custom__">+ Власна вправа…</option>`;
}
function openWorkout(routine = null) {
  stopTimer();
  $("workout-form").reset();
  $("exercise-editor").innerHTML = "";
  $("workout-date").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  $("workout-title").value = routine?.title || "";
  $("exercise-counter").textContent = "0 вправ";
  $("routine-name-wrap").classList.add("hidden");
  $("routine-name").value = routine?.title ? `${routine.title} — мій план` : "Мій план";
  workoutStartedAt = Date.now();
  timerRemaining = 90; updateTimerDisplay();
  fillExerciseSelect();
  if (routine?.exercises?.length) {
    routine.exercises.forEach(name => {
      const exercise = EXERCISES.find(item => item.name === name) || { name, category: "Інше" };
      addExerciseCard(exercise.name, exercise.category);
    });
  }
  if (routine?.name && !routine?.exercises) addExerciseCard(routine.name, "Інше");
  $("workout-dialog").showModal();
}
function previousExerciseSummary(name) {
  const previous = [...workouts].sort((a, b) => new Date(b.performed_at) - new Date(a.performed_at))
    .flatMap(workout => (workout.exercises || []).map(exercise => ({ workout, exercise })))
    .find(item => item.exercise.name.toLocaleLowerCase("uk-UA") === name.toLocaleLowerCase("uk-UA"));
  if (!previous) return "";
  const sets = previous.exercise.sets || [];
  const reps = sets.reduce((sum, set) => sum + num(set.reps), 0);
  const loads = sets.map(set => set.weight_kg).filter(value => value != null).map(Number);
  const load = loads.length ? ` · до ${formatNumber(Math.max(...loads))} кг` : "";
  return `Попередній запис: ${sets.length} ${plural(sets.length, ["підхід", "підходи", "підходів"])} · ${reps} повт.${load}`;
}
function addExerciseCard(name, category = "Інше") {
  const card = document.createElement("article");
  card.className = "exercise-card";
  card.dataset.category = category;
  const previous = previousExerciseSummary(name);
  card.innerHTML = `<div class="exercise-card-head"><div><strong>${escapeHtml(name)}</strong><small>${escapeHtml(category)}</small>${previous ? `<em class="previous-note">${escapeHtml(previous)}</em>` : ""}</div><button type="button" class="mini-icon-button remove-exercise" aria-label="Видалити вправу">${icon("close")}</button></div><div class="set-head"><span>№</span><span>ПОВТОРЕННЯ</span><span>ВАГА, КГ</span><span>ГОТОВО</span><span></span></div><div class="sets"></div><button type="button" class="add-set-button">${icon("plus")} Додати підхід</button>`;
  card.querySelector(".remove-exercise").addEventListener("click", () => { card.remove(); updateExerciseCounter(); });
  card.querySelector(".add-set-button").addEventListener("click", () => addSetRow(card));
  $("exercise-editor").append(card);
  addSetRow(card);
  updateExerciseCounter();
}
function addSetRow(card) {
  const sets = card.querySelector(".sets");
  const row = document.createElement("div");
  row.className = "set-row";
  row.innerHTML = `<span class="set-number">${sets.children.length + 1}</span><input class="set-reps" type="number" min="1" max="1000" step="1" inputmode="numeric" placeholder="10" aria-label="Повторення" required><input class="set-weight" type="number" min="0" max="10000" step="0.1" inputmode="decimal" placeholder="—" aria-label="Вага у кілограмах"><button type="button" class="set-complete" aria-label="Позначити підхід виконаним">${icon("check")}</button><button type="button" class="set-delete" aria-label="Видалити підхід">${icon("close")}</button>`;
  row.querySelector(".set-complete").addEventListener("click", () => {
    const button = row.querySelector(".set-complete");
    button.classList.toggle("done");
    if (button.classList.contains("done")) startTimer();
  });
  row.querySelector(".set-delete").addEventListener("click", () => {
    row.remove();
    [...sets.children].forEach((item, index) => item.querySelector(".set-number").textContent = index + 1);
  });
  sets.append(row);
}
function updateExerciseCounter() {
  const count = $("exercise-editor").querySelectorAll(".exercise-card").length;
  $("exercise-counter").textContent = `${count} ${plural(count, ["вправа", "вправи", "вправ"])}`;
}
$("add-exercise").addEventListener("click", () => {
  const value = $("exercise-choice").value;
  if (!value) return toast("Спочатку обери вправу зі списку.");
  if (value === "__custom__") {
    const name = prompt("Назва власної вправи:");
    if (!name?.trim()) return;
    addExerciseCard(name.trim().slice(0, 80), "Інше");
    $("exercise-choice").value = "";
    return;
  }
  const exercise = EXERCISES.find(item => item.name === value);
  if (!exercise) return;
  const already = [...$("exercise-editor").querySelectorAll(".exercise-card strong")].some(el => el.textContent === value);
  if (already) return toast("Ця вправа вже є в тренуванні.");
  addExerciseCard(exercise.name, exercise.category);
  $("exercise-choice").value = "";
});
$("save-as-routine").addEventListener("change", event => $("routine-name-wrap").classList.toggle("hidden", !event.target.checked));
$("close-workout").addEventListener("click", () => { stopTimer(); $("workout-dialog").close(); });
$("cancel-workout").addEventListener("click", () => { stopTimer(); $("workout-dialog").close(); });

$("workout-form").addEventListener("submit", async event => {
  event.preventDefault();
  const title = $("workout-title").value.trim();
  const cards = [...$("exercise-editor").querySelectorAll(".exercise-card")];
  if (!title) return toast("Додай назву тренування.");
  if (!cards.length) return toast("Додай хоча б одну вправу.");
  const exercises = cards.map(card => ({
    name: card.querySelector(".exercise-card-head strong").textContent,
    category: card.dataset.category || "Інше",
    sets: [...card.querySelectorAll(".set-row")].map((row, index) => ({
      set_number: index + 1,
      reps: Number(row.querySelector(".set-reps").value),
      weight_kg: row.querySelector(".set-weight").value === "" ? null : Number(row.querySelector(".set-weight").value),
      completed: row.querySelector(".set-complete").classList.contains("done")
    }))
  }));
  const invalid = exercises.some(exercise => !exercise.sets.length || exercise.sets.some(set => !Number.isFinite(set.reps) || set.reps < 1 || (set.weight_kg !== null && (!Number.isFinite(set.weight_kg) || set.weight_kg < 0))));
  if (invalid) return toast("Перевір кількість повторень і значення ваги.");
  const performedAt = new Date($("workout-date").value);
  if (Number.isNaN(performedAt.getTime())) return toast("Перевір дату тренування.");
  workouts.push(normalizeWorkout({ id: uid(), title, performed_at: performedAt.toISOString(), notes: $("workout-notes").value.trim(), duration_sec: Math.round((Date.now() - workoutStartedAt) / 1000), exercises }));
  if ($("save-as-routine").checked) {
    const routineName = $("routine-name").value.trim() || title;
    routines.push({ id: uid(), title: routineName, description: "Створено з твого тренування.", category: "Власний план", exercises: exercises.map(ex => ex.name) });
  }
  try {
    await writeState();
    stopTimer();
    $("workout-dialog").close();
    renderAll();
    toast("Тренування збережено.");
  } catch (error) {
    toast("Не вдалося зберегти тренування. Спробуй експортувати дані.");
  }
});

/* Rest timer */
function updateTimerDisplay() {
  const seconds = Math.max(0, timerRemaining);
  $("timer-value").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  $("timer-toggle").textContent = timerRunning ? "Пауза" : (timerRemaining < 90 ? "Продовжити" : "Почати відпочинок");
}
function startTimer() {
  if (timerRunning) return;
  if (timerRemaining <= 0) timerRemaining = 90;
  timerRunning = true;
  timerEndsAt = Date.now() + timerRemaining * 1000;
  updateTimerDisplay();
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    timerRemaining = Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
    updateTimerDisplay();
    if (timerRemaining <= 0) {
      stopTimer(false);
      toast("Час відпочинку завершився.");
      timerRemaining = 90;
      updateTimerDisplay();
    }
  }, 250);
}
function stopTimer(reset = true) {
  clearInterval(timerInterval);
  timerInterval = null;
  timerRunning = false;
  if (reset) timerRemaining = 90;
  updateTimerDisplay();
}
$("workout-dialog").addEventListener("close", () => stopTimer());
$("timer-toggle").addEventListener("click", () => {
  if (timerRunning) {
    timerRemaining = Math.max(0, Math.ceil((timerEndsAt - Date.now()) / 1000));
    stopTimer(false);
  } else startTimer();
});

/* Details, deletion and plans */
document.addEventListener("click", async event => {
  const view = event.target.closest("[data-view-workout]");
  if (view) showWorkoutDetails(view.dataset.viewWorkout);
  const remove = event.target.closest("[data-delete-workout]");
  if (remove) await deleteWorkout(remove.dataset.deleteWorkout);
  const deleteRoutine = event.target.closest("[data-delete-routine]");
  if (deleteRoutine) await removeRoutine(deleteRoutine.dataset.deleteRoutine);
});
function showWorkoutDetails(id) {
  const workout = workouts.find(item => item.id === id);
  if (!workout) return;
  $("detail-title").textContent = workout.title;
  const summary = workoutSummary(workout);
  const date = new Date(workout.performed_at);
  const head = `<p class="detail-notes">${escapeHtml(fmtDate(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))} · ${fmtTime(date)} · ${summary.details}</p>`;
  const exercises = (workout.exercises || []).map(ex => `<div class="detail-exercise"><h4>${escapeHtml(ex.name)}</h4>${(ex.sets || []).map(set => `<span class="detail-set">${set.reps} повт.${set.weight_kg == null ? "" : ` · ${formatNumber(set.weight_kg)} кг`}${set.completed ? ` · Виконано` : ""}</span>`).join("")}</div>`).join("");
  const notes = workout.notes ? `<p class="detail-notes">${escapeHtml(workout.notes)}</p>` : "";
  $("detail-content").innerHTML = head + exercises + notes;
  $("detail-dialog").showModal();
}
$("close-detail").addEventListener("click", () => $("detail-dialog").close());
async function deleteWorkout(id) {
  if (!confirm("Видалити цей запис тренування?")) return;
  workouts = workouts.filter(item => item.id !== id);
  await writeState();
  renderAll();
  toast("Запис видалено.");
}
async function removeRoutine(id) {
  if (!confirm("Видалити цей план? Записи тренувань не зміняться.")) return;
  routines = routines.filter(item => item.id !== id);
  await writeState();
  renderWorkoutPanel();
  renderHomeRoutines();
  toast("План видалено.");
}

/* Calendar */
$("prev-month").addEventListener("click", () => { calendarDate.setMonth(calendarDate.getMonth() - 1); renderCalendar(); });
$("next-month").addEventListener("click", () => { calendarDate.setMonth(calendarDate.getMonth() + 1); renderCalendar(); });
function renderCalendar() {
  if (!$('calendar-grid')) return;
  const year = calendarDate.getFullYear(), month = calendarDate.getMonth();
  const first = new Date(year, month, 1), days = new Date(year, month + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  $("calendar-month").textContent = new Intl.DateTimeFormat("uk-UA", { month: "long", year: "numeric" }).format(first);
  const names = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
  let html = names.map(name => `<div class="weekday">${name}</div>`).join("");
  for (let i = 0; i < offset; i++) html += '<button class="calendar-day" disabled aria-hidden="true"></button>';
  for (let day = 1; day <= days; day++) {
    const date = new Date(year, month, day), key = dateKey(date);
    const hasWorkout = workouts.some(item => dateKey(item.performed_at) === key);
    const selected = selectedCalendarDate === key;
    html += `<button class="calendar-day ${hasWorkout ? "has-workout" : ""} ${selected ? "selected" : ""}" data-calendar-day="${key}" aria-label="${day}${hasWorkout ? ", є тренування" : ""}" aria-pressed="${selected}">${day}</button>`;
  }
  $("calendar-grid").innerHTML = html;
  if (!selectedCalendarDate) selectedCalendarDate = dateKey(new Date());
  renderCalendarDay();
}
function renderCalendarDay() {
  const key = selectedCalendarDate;
  if (!key) return;
  $("selected-day-title").textContent = fmtDate(`${key}T12:00:00`, { day: "numeric", month: "long", year: "numeric" });
  const dayWorkouts = workouts.filter(item => dateKey(item.performed_at) === key).sort((a, b) => new Date(a.performed_at) - new Date(b.performed_at));
  $("calendar-day-list").innerHTML = dayWorkouts.length ? dayWorkouts.map(item => `<div class="day-entry"><strong>${escapeHtml(item.title)}</strong><small>${fmtTime(item.performed_at)} · ${workoutSummary(item).details}</small></div>`).join("") : `<p>На цю дату записів немає.</p>`;
}
document.addEventListener("click", event => {
  const day = event.target.closest("[data-calendar-day]");
  if (!day) return;
  selectedCalendarDate = day.dataset.calendarDay;
  document.querySelectorAll("[data-calendar-day]").forEach(button => {
    const selected = button === day;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  renderCalendarDay();
});

/* Backup and reset */
$("export-data").addEventListener("click", () => {
  const backup = { app: "PULSE", version: 3, profile, workouts, routines, settings, exported_at: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = `pulse-backup-${dateKey(new Date())}.json`;
  document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Резервну копію підготовлено.");
});
$("import-data").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || !data.profile || !Array.isArray(data.workouts)) throw new Error("Файл не схожий на резервну копію PULSE.");
    if (!confirm("Імпортувати резервну копію? Поточні дані буде замінено.")) return;
    profile = { full_name: String(data.profile.full_name || data.profile.name || "Спортсмен") };
    workouts = data.workouts.map(normalizeWorkout);
    routines = Array.isArray(data.routines) ? data.routines : [];
    settings = { theme: data.settings?.theme === "dark" ? "dark" : "light" };
    await writeState();
    fillProfile(); applyTheme(); renderAll();
    toast("Резервну копію імпортовано.");
  } catch (error) {
    toast(error.message || "Не вдалося прочитати файл.");
  } finally {
    event.target.value = "";
  }
});
$("reset-data").addEventListener("click", async () => {
  if (!confirm("Видалити профіль, усі тренування та плани з цього браузера? Цю дію не можна скасувати.")) return;
  profile = null; workouts = []; routines = []; settings = { theme: "light" };
  try {
    if (db) await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete("main"); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    localStorage.removeItem(FALLBACK_KEY);
  } catch (error) { console.warn(error); }
  showWelcome();
  $("welcome-name").value = "";
  toast("Локальні дані видалено.");
});

async function init() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("./service-worker.js").catch(error => console.warn("PULSE: service worker не зареєстровано", error));
  const saved = await readState();
  if (saved) {
    profile = saved.profile;
    workouts = saved.workouts;
    routines = saved.routines;
    settings = saved.settings;
  }
  const hashPage = location.hash.replace("#", "");
  if (["home", "workouts", "progress", "calendar", "profile"].includes(hashPage)) currentPage = hashPage;
  if (profile?.full_name) {
    $("welcome-name").value = profile.full_name;
    startApp();
  } else {
    showWelcome();
  }
}

init().catch(error => {
  console.error("PULSE init error", error);
  showWelcome();
  toast("Не вдалося відкрити локальні дані браузера.");
});
