// PULSE — локальний спортивний щоденник.
// Дані зберігаються локально у профілі браузера: IndexedDB + localStorage fallback.
// Жодні персональні дані не надсилаються на сервер.
const $ = (id) => document.getElementById(id);
const DB_NAME = "pulse-local-db";
const DB_VERSION = 1;
const STORE = "app";
const FALLBACK_KEY = "pulse-local-data-v1";
let db = null;
let state = { profile: null, workouts: [] };
let workouts = [];
let profile = null;
let user = null;
let currentRange = 3;
let calendarDate = new Date();
let selectedCalendarDate = null;
let exerciseCount = 0;

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}
function dateKey(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function fmtDate(value, opts={day:"numeric",month:"long",year:"numeric"}) {
  return new Intl.DateTimeFormat("uk-UA",opts).format(new Date(value));
}
function escapeHtml(value="") {
  return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function initials(name) {
  return (name||"P").trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase();
}
function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("IndexedDB недоступний"));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Не вдалося відкрити локальну базу"));
  });
}
async function readState() {
  try {
    db = await openDatabase();
    const value = await new Promise((resolve,reject) => {
      const tx = db.transaction(STORE,"readonly");
      const req = tx.objectStore(STORE).get("main");
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (value) return value;
  } catch (e) {
    console.warn("PULSE: IndexedDB недоступний, використовую localStorage.", e);
  }
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.error(e);
    return null;
  }
}
async function writeState() {
  const payload = { profile, workouts, updatedAt: new Date().toISOString() };
  let saved = false;
  if (db) {
    try {
      await new Promise((resolve,reject) => {
        const tx = db.transaction(STORE,"readwrite");
        tx.objectStore(STORE).put(payload,"main");
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      saved = true;
    } catch (e) {
      console.warn("PULSE: помилка IndexedDB, пробую localStorage.",e);
    }
  }
  if (!saved) {
    try {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(payload));
      saved = true;
    } catch (e) {
      toast("Не вдалося зберегти дані. Перевір вільне місце браузера.");
      throw e;
    }
  }
}
function showAuth() { $("auth-screen").classList.remove("hidden"); $("app").classList.add("hidden"); }
function showApp() { $("auth-screen").classList.add("hidden"); $("app").classList.remove("hidden"); }
function fillProfile() {
  const name = profile?.full_name || "";
  $("welcome-name").textContent = (name || "Спортсмене") + " 👋";
  $("avatar-button").textContent = initials(name);
  $("profile-avatar").textContent = initials(name);
  $("profile-heading").textContent = name || "Мій профіль";
  $("profile-email").textContent = profile?.email || "Локальний профіль цього браузера";
  $("profile-name").value = name;
  $("profile-age").value = profile?.age ?? "";
  $("profile-height").value = profile?.height_cm ?? "";
  $("profile-weight").value = profile?.weight_kg ?? "";
}
async function startApp() {
  if (!profile) return showAuth();
  workouts = Array.isArray(workouts) ? workouts : [];
  showApp();
  $("today-label").textContent = fmtDate(new Date(),{weekday:"long",day:"numeric",month:"long"}).toUpperCase();
  fillProfile();
  renderAll();
}
$("auth-form").addEventListener("submit", async e => {
  e.preventDefault();
  const name = $("auth-name").value.trim();
  const email = $("auth-email").value.trim();
  if (!name) return toast("Вкажи своє ім’я.");
  profile = { ...(profile || {}), full_name:name, email, created_at:profile?.created_at || new Date().toISOString() };
  await writeState();
  await startApp();
  toast("Локальний профіль створено.");
});
$("signout").addEventListener("click", () => {
  // Вихід лише приховує щоденник; дані не видаляються з браузера.
  showAuth();
  $("auth-name").value = profile?.full_name || "";
  $("auth-email").value = profile?.email || "";
  $("auth-title").innerHTML = "Твій прогрес<br>починається тут.";
  $("auth-submit").textContent = "Відкрити мій профіль";
});
$("avatar-button").addEventListener("click",()=>navigate("profile"));
document.querySelectorAll("[data-page]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.page)));
document.querySelectorAll("[data-action='new-workout']").forEach(b=>b.addEventListener("click",openWorkout));

function navigate(page) {
  document.querySelectorAll(".page").forEach(p=>p.classList.remove("active"));
  $("page-"+page).classList.add("active");
  document.querySelectorAll(".nav-item[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===page));
  const titles={home:"Огляд",workouts:"Тренування",stats:"Статистика",calendar:"Календар",profile:"Профіль"};
  $("page-title").textContent=titles[page];
  if(page==="stats")renderStats();
  if(page==="calendar")renderCalendar();
}
function numOrNull(v){return v===""?null:Number(v)}
$("profile-form").addEventListener("submit",async e=>{
  e.preventDefault();
  profile={...profile,full_name:$("profile-name").value.trim(),age:numOrNull($("profile-age").value),height_cm:numOrNull($("profile-height").value),weight_kg:numOrNull($("profile-weight").value),updated_at:new Date().toISOString()};
  await writeState();fillProfile();toast("Профіль збережено на цьому пристрої.");
});
function countExercises(list){return list.reduce((n,w)=>n+(w.exercises?.length||0),0)}
function countSets(list){return list.reduce((n,w)=>n+(w.exercises||[]).reduce((m,e)=>m+(e.sets?.length||0),0),0)}
function renderAll(){renderHome();renderWorkoutList();renderStats();renderCalendar()}
function renderHome(){
  const now=new Date();
  $("total-workouts").textContent=workouts.length;
  $("total-exercises").textContent=countExercises(workouts);
  $("month-workouts").textContent=workouts.filter(w=>{const d=new Date(w.performed_at);return d.getMonth()===now.getMonth()&&d.getFullYear()===now.getFullYear()}).length;
  const recent=workouts.slice().sort((a,b)=>new Date(b.performed_at)-new Date(a.performed_at)).slice(0,5);
  $("recent-list").innerHTML=recent.length?recent.map(workoutRow).join(""):'<div class="list-empty">Поки немає тренувань. Створи перший запис!</div>';
  bindWorkoutActions();
}
function workoutRow(w){
  const ex=w.exercises||[];
  return `<div class="workout-card"><div><div class="workout-date">${fmtDate(w.performed_at)} · ${new Date(w.performed_at).toLocaleTimeString("uk-UA",{hour:"2-digit",minute:"2-digit"})}</div><h3>${escapeHtml(w.title)}</h3><div class="workout-meta">${ex.length} вправ · ${ex.reduce((n,e)=>n+(e.sets?.length||0),0)} підходів</div></div><div class="workout-actions"><button class="icon-btn" data-view="${w.id}" title="Переглянути" aria-label="Переглянути">↗</button><button class="icon-btn" data-delete="${w.id}" title="Видалити" aria-label="Видалити">×</button></div></div>`;
}
function renderWorkoutList(){
  const sorted=workouts.slice().sort((a,b)=>new Date(b.performed_at)-new Date(a.performed_at));
  $("workout-list").innerHTML=sorted.length?sorted.map(workoutRow).join(""):'<div class="panel list-empty">Тут поки порожньо. Натисни «Створити», щоб додати перше тренування.</div>';
  bindWorkoutActions();
}
function bindWorkoutActions(){
  document.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>deleteWorkout(b.dataset.delete));
  document.querySelectorAll("[data-view]").forEach(b=>b.onclick=()=>viewWorkout(b.dataset.view));
}
function openWorkout(){
  exerciseCount=0;$("workout-form").reset();
  $("workout-date").value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  $("exercise-editor").innerHTML="";addExercise();$("workout-dialog").showModal();
}
$("close-workout").addEventListener("click",()=>$("workout-dialog").close());
$("cancel-workout").addEventListener("click",()=>$("workout-dialog").close());
$("add-exercise").addEventListener("click",addExercise);
function addExercise(){
  exerciseCount++;
  const card=document.createElement("div");card.className="exercise-card";
  card.innerHTML=`<div class="exercise-card-head"><input class="exercise-name" placeholder="Назва вправи (наприклад, присідання)" required maxlength="100"><button type="button" class="mini-btn remove-exercise" title="Видалити вправу" aria-label="Видалити вправу">×</button></div><div class="set-head"><span>№</span><span>Повторення</span><span>Вага, кг</span><span></span></div><div class="sets"></div><div class="exercise-bottom"><button type="button" class="add-set">＋ Додати підхід</button><span class="muted tiny">Вага — необов’язково</span></div>`;
  $("exercise-editor").append(card);
  card.querySelector(".remove-exercise").onclick=()=>card.remove();
  card.querySelector(".add-set").onclick=()=>addSet(card);
  addSet(card);
}
function addSet(card){
  const sets=card.querySelector(".sets"),n=sets.children.length+1,row=document.createElement("div");
  row.className="set-row";
  row.innerHTML=`<span>${n}</span><input class="reps" type="number" min="0" max="10000" inputmode="numeric" placeholder="10" required><input class="weight" type="number" min="0" max="10000" step="0.1" inputmode="decimal" placeholder="—"><button type="button" class="mini-btn" aria-label="Видалити підхід">×</button>`;
  row.querySelector("button").onclick=()=>{row.remove();[...sets.children].forEach((r,i)=>r.querySelector("span").textContent=i+1)};
  sets.append(row);
}
$("workout-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const title=$("workout-title").value.trim(),cards=[...$("exercise-editor").querySelectorAll(".exercise-card")];
  const exercises=cards.map(c=>({name:c.querySelector(".exercise-name").value.trim(),sets:[...c.querySelectorAll(".set-row")].map((r,i)=>({set_number:i+1,reps:Number(r.querySelector(".reps").value),weight_kg:numOrNull(r.querySelector(".weight").value)}))}));
  if(!title||!exercises.length||exercises.some(x=>!x.name||!x.sets.length||x.sets.some(s=>rInvalid(s.reps))))return toast("Заповни назву тренування, вправи та повторення.");
  workouts.push({id:crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random(),title,performed_at:new Date($("workout-date").value).toISOString(),notes:$("workout-notes").value.trim(),exercises});
  try{await writeState();$("workout-dialog").close();renderAll();toast("Тренування збережено на цьому пристрої.")}catch(e){toast("Не вдалося зберегти дані. Зроби резервну копію або звільни місце.")}
});
function rInvalid(v){return !Number.isFinite(v)||v<0}
async function deleteWorkout(id){
  if(!confirm("Видалити це тренування?"))return;
  workouts=workouts.filter(w=>w.id!==id);await writeState();renderAll();toast("Тренування видалено.");
}
function viewWorkout(id){
  const w=workouts.find(x=>x.id===id);if(!w)return;
  const details=(w.exercises||[]).map(ex=>`${ex.name}: ${(ex.sets||[]).map(s=>`${s.reps} повт.${s.weight_kg!=null?" · "+s.weight_kg+" кг":""}`).join(", ")}`).join("\n");
  alert(`${w.title}\n${fmtDate(w.performed_at)}\n\n${details}${w.notes?"\n\nНотатка: "+w.notes:""}`);
}
$("range-tabs").addEventListener("click",e=>{
  const b=e.target.closest("[data-range]");if(!b)return;
  currentRange=b.dataset.range==="all"?"all":Number(b.dataset.range);
  document.querySelectorAll(".range").forEach(x=>x.classList.toggle("active",x===b));renderStats();
});
function inRange(w){
  if(currentRange==="all")return true;
  const d=new Date(w.performed_at),cut=new Date();cut.setHours(0,0,0,0);cut.setDate(cut.getDate()-Number(currentRange)+1);return d>=cut;
}
function renderStats(){
  if(!$("period-workouts"))return;
  const list=workouts.filter(inRange),labels={3:"Останні 3 дні",7:"Останні 7 днів",30:"Останні 30 днів",90:"Останні 3 місяці",365:"Останній рік",all:"За весь час"};
  $("period-workouts").textContent=list.length;$("period-exercises").textContent=countExercises(list);$("period-sets").textContent=countSets(list);$("period-label").textContent=labels[currentRange];
  renderChart(list);renderExerciseProgress(list);
}
function renderChart(list){
  const days=currentRange==="all"?30:Math.min(Number(currentRange),30),points=[];
  for(let i=days-1;i>=0;i--){const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-i);const key=dateKey(d);points.push({key,label:days<=7?new Intl.DateTimeFormat("uk-UA",{weekday:"short"}).format(d):d.getDate(),count:list.filter(w=>dateKey(w.performed_at)===key).length})}
  const max=Math.max(1,...points.map(p=>p.count));
  $("activity-chart").innerHTML=points.map(p=>`<div class="bar-col"><div class="bar ${p.key===dateKey(new Date())?"today":""}" style="height:${Math.max(3,p.count/max*100)}%" title="${p.count} тренувань"></div><span>${p.label}</span></div>`).join("");
}
function renderExerciseProgress(list){
  const map=new Map();
  list.forEach(w=>(w.exercises||[]).forEach(ex=>{const key=ex.name.toLowerCase();if(!map.has(key))map.set(key,{name:ex.name,records:[]});const reps=(ex.sets||[]).reduce((n,s)=>n+s.reps,0);map.get(key).records.push({date:w.performed_at,reps,sets:ex.sets.length})}));
  const rows=[...map.values()].slice(0,12);
  $("exercise-progress").innerHTML=rows.length?rows.map(x=>{x.records.sort((a,b)=>new Date(b.date)-new Date(a.date));const latest=x.records[0],previous=x.records[1],diff=previous?latest.reps-previous.reps:null;return `<div class="progress-row"><div><strong>${escapeHtml(x.name)}</strong><small>${fmtDate(latest.date)} · ${latest.sets} підходів</small></div><div style="text-align:right"><strong>${latest.reps} повт.</strong><small>${diff===null?"Перше зафіксоване":(diff>0?"+":"")+diff+" до попереднього запису"}</small></div></div>`}).join(""):'<div class="list-empty">Додай тренування, щоб побачити прогрес.</div>';
}
$("prev-month").addEventListener("click",()=>{calendarDate.setMonth(calendarDate.getMonth()-1);renderCalendar()});
$("next-month").addEventListener("click",()=>{calendarDate.setMonth(calendarDate.getMonth()+1);renderCalendar()});
function renderCalendar(){
  const y=calendarDate.getFullYear(),m=calendarDate.getMonth(),first=new Date(y,m,1),days=new Date(y,m+1,0).getDate(),offset=(first.getDay()+6)%7;
  $("calendar-month").textContent=new Intl.DateTimeFormat("uk-UA",{month:"long",year:"numeric"}).format(first);
  const names=["Пн","Вт","Ср","Чт","Пт","Сб","Нд"];let html=names.map(n=>`<div class="weekday">${n}</div>`).join("");
  for(let i=0;i<offset;i++)html+='<button class="calendar-day" disabled></button>';
  for(let d=1;d<=days;d++){const date=new Date(y,m,d),key=dateKey(date),has=workouts.some(w=>dateKey(w.performed_at)===key);html+=`<button class="calendar-day ${has?"has-workout":""} ${selectedCalendarDate===key?"selected":""}" data-day="${key}">${d}</button>`}
  $("calendar-grid").innerHTML=html;
  document.querySelectorAll("[data-day]").forEach(b=>b.onclick=()=>{selectedCalendarDate=b.dataset.day;renderCalendar();const day=workouts.filter(w=>dateKey(w.performed_at)===selectedCalendarDate);$("calendar-day-list").innerHTML=day.length?`<strong>${fmtDate(selectedCalendarDate)}</strong><div class="workout-list" style="margin-top:12px">${day.map(w=>`<div><strong>${escapeHtml(w.title)}</strong><div class="workout-meta">${(w.exercises||[]).length} вправ</div></div>`).join("")}</div>`:`<strong>${fmtDate(selectedCalendarDate)}</strong><p>На цей день тренувань не записано.</p>`});
}
$("export-data").addEventListener("click",()=>{
  const blob=new Blob([JSON.stringify({app:"PULSE",version:2,profile,workouts,exported_at:new Date().toISOString()},null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="pulse-backup.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast("Резервну копію підготовлено.");
});
$("import-data").addEventListener("change",async e=>{
  const file=e.target.files?.[0];if(!file)return;
  try{
    const data=JSON.parse(await file.text());
    if(!data||!data.profile||!Array.isArray(data.workouts))throw new Error("Файл не схожий на резервну копію PULSE.");
    if(!confirm("Імпортувати резервну копію? Поточні дані буде замінено."))return;
    profile=data.profile;workouts=data.workouts;await writeState();fillProfile();renderAll();toast("Резервну копію імпортовано.");
  }catch(err){toast(err.message||"Не вдалося прочитати файл.");}finally{e.target.value=""}
});
async function init(){
  if("serviceWorker" in navigator && location.protocol!=="file:")navigator.serviceWorker.register("./service-worker.js").catch(()=>{});
  const saved=await readState();
  if(saved){profile=saved.profile||null;workouts=Array.isArray(saved.workouts)?saved.workouts:[];}
  if(profile){$("auth-name").value=profile.full_name||"";$("auth-email").value=profile.email||"";await startApp();}
  else showAuth();
}
init().catch(e=>{console.error(e);showAuth();toast("Не вдалося відкрити локальні дані браузера.")});
