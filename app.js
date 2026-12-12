"use strict";
const deck = window.DECK;
const builtinCount = deck.length; // 本のカード（deck.js）の枚数。そのあとに自分で登録したカードを足す
const $ = id => document.getElementById(id);
const storageKey = "denko2-study-v1";
// 自分で登録したカード（画像は userImages と同じ保存場所）。[{ id: "u…", category, name, detail, custom: true }]
const customKey = "denko2-custom-cards-v1";
// 端末に取り込んだ画像（カードの id → 表示用のURL）。本のカードは番号のファイル名、自分のカードは登録時の画像
const userImages = new Map();
const imageCacheName = "denko2-user-images";
const imageUrl = id => new URL("./user-images/" + encodeURIComponent(id), location.href).href;
function imageOf(card) {
  return userImages.get(String(card.id)) || card.image || (card.custom ? "" : "cards/" + card.id + ".webp");
}
function readCustom() {
  try {
    const list = JSON.parse(localStorage.getItem(customKey) || "[]");
    return Array.isArray(list) ? list.filter(card => typeof card?.id === "string" && typeof card.name === "string") : [];
  } catch { return []; }
}
function setCustom(list) {
  deck.splice(builtinCount, deck.length - builtinCount, ...list.map(card => ({ ...card, custom: true })));
}
setCustom(readCustom());
let stats = {};
let queue = [];
let position = 0;
let revealed = false;
let shownCardId = null; // 名称の検索リンクを、カードが変わったら閉じるため
// 勉強（画像・名称・メモ・URLを出してページをめくる）とチェック（答えを隠して正解・不正解を付ける）
let study = localStorage.getItem("denko2-view") === "study";
let roundTotal = 0;
let roundCorrect = 0;
try { stats = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; }
catch { $("notice").textContent = "学習履歴を読み込めませんでした。"; }

// カードごとのメモと関連URL（自分で書く）。{ [カードの id]: { memo: "…", links: ["https://…", …] } }
const notesKey = "denko2-notes-v1";
let notes = {};
try { notes = JSON.parse(localStorage.getItem(notesKey) || "{}") || {}; } catch { notes = {}; }
function noteOf(card) {
  const note = notes[card.id] || {};
  return { memo: typeof note.memo === "string" ? note.memo : "", links: Array.isArray(note.links) ? note.links : [] };
}
function saveNote(card, note) {
  const next = { ...notes };
  if (note.memo.trim() || note.links.length) next[card.id] = { memo: note.memo, links: note.links };
  else delete next[card.id];
  try {
    localStorage.setItem(notesKey, JSON.stringify(next));
    notes = next;
    $("notes-status").textContent = "";
    return true;
  } catch {
    $("notes-status").textContent = "メモを保存できません。ブラウザーの保存設定を確認してください。";
    return false;
  }
}
// http・https のURLだけを受け付ける（「www.」で始まるものは https を補う）
function normalizeUrl(text) {
  let value = text.trim();
  if (/^www\./i.test(value)) value = "https://" + value;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch { return null; }
}
function renderNotes(card) {
  const note = noteOf(card);
  if (document.activeElement !== $("memo")) $("memo").value = note.memo;
  $("links").replaceChildren(...note.links.map((href, index) => {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "削除";
    remove.setAttribute("aria-label", "このURLを削除");
    remove.addEventListener("click", () => {
      if (!window.confirm("このURLを削除しますか？\n" + href)) return;
      const current = noteOf(card);
      saveNote(card, { ...current, links: current.links.filter((_, i) => i !== index) });
      renderNotes(card);
    });
    const item = document.createElement("li");
    item.append(link, remove);
    return item;
  }));
}

function fillCategories() {
  const select = $("category");
  const current = select.value;
  select.replaceChildren(new Option("すべて", ""));
  for (const category of new Set(deck.map(card => card.category))) select.add(new Option(category, category));
  select.value = [...select.options].some(option => option.value === current) ? current : "";
}
fillCategories();

function score(card) {
  return stats[$("mode").value + ":" + card.id] || { total: 0, correct: 0 };
}
function percentage(correct, total) {
  if (!total) return "—";
  return (correct === total ? 100 : Math.floor(correct / total * 100)) + "%";
}
function matches(card) {
  const category = $("category").value;
  const mode = $("mode").value;
  const filter = $("rate").value;
  if (category && category !== card.category) return false;
  if (mode === "detail" && !card.detail) return false;
  const { total, correct } = score(card);
  if (filter === "all") return true;
  if (filter === "new") return total === 0;
  if (filter === "perfect") return total > 0 && correct === total;
  return total > 0 && correct * 100 < total * Number(filter);
}
function startRound(shuffle = false) {
  queue = deck.filter(matches);
  if (shuffle) {
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [queue[i], queue[j]] = [queue[j], queue[i]];
    }
  }
  position = 0;
  roundTotal = 0;
  roundCorrect = 0;
  revealed = false;
  render();
}
function render() {
  const mode = $("mode").value;
  const logs = deck.map(score);
  const total = logs.reduce((sum, item) => sum + item.total, 0);
  const correct = logs.reduce((sum, item) => sum + item.correct, 0);
  const eligible = mode === "detail" ? deck.filter(card => card.detail).length : deck.length;
  $("studied").textContent = logs.filter(item => item.total).length + " / " + eligible;
  $("overall").textContent = percentage(correct, total);
  $("attempts").textContent = String(total);
  const card = queue[position];
  $("quiz-body").hidden = !card;
  $("shuffle").textContent = !study && position >= queue.length && queue.length ? "もう一度" : "シャッフル";
  $("prompt").hidden = study && !!card;
  $("study-controls").hidden = !study;
  $("check-controls").hidden = study;
  if (!card) {
    $("tag").textContent = "";
    $("position").textContent = queue.length ? queue.length + " / " + queue.length : "";
    $("prompt").textContent = queue.length ? "練習終了　" + roundTotal + "問回答・" + roundCorrect + "問正解" : "条件に該当するカードがありません（「設定」の出題条件を確かめてください）。";
    return;
  }
  $("tag").textContent = card.category;
  $("position").textContent = (position + 1) + " / " + queue.length;
  $("prompt").textContent = mode === "detail" ? "この写真・図記号の用途や意味は？" :
    mode === "name" || !card.detail ? "この写真・図記号の名称は？" : "この写真・図記号の名称と用途・意味は？";
  const src = imageOf(card);
  if (src) $("figure").src = src; else $("figure").removeAttribute("src");
  $("figure").hidden = !src;
  $("figure-missing").hidden = true;
  const shown = revealed || study; // 勉強モードは、はじめから答え・メモ・URLまで出す
  $("answer").hidden = !shown;
  $("name").textContent = shown ? card.name : "";
  if (shownCardId !== card.id) { shownCardId = card.id; $("name-search").hidden = true; $("name").setAttribute("aria-expanded", "false"); }
  $("detail").textContent = shown && (study || mode !== "name") ? card.detail : "";
  $("detail").hidden = !$("detail").textContent;
  $("notes").hidden = !shown;
  if (shown) renderNotes(card);
  $("prev").disabled = position <= 0;
  $("next").disabled = position >= queue.length - 1;
  $("reveal").hidden = revealed;
  $("wrong").hidden = !revealed;
  $("correct").hidden = !revealed;
  const past = score(card);
  $("record").textContent = past.total ? "このカードの正答率 " + percentage(past.correct, past.total) + "（" + past.correct + " / " + past.total + "）" : "このカードは未回答";
}
function advance() {
  if (!queue[position]) return;
  position++;
  revealed = false;
  render();
  ($("quiz-body").hidden ? $("shuffle") : $("reveal")).focus();
}
function grade(correct) {
  const card = queue[position];
  if (!card || !revealed) return;
  const key = $("mode").value + ":" + card.id;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}") || {};
    const past = saved[key] || { total: 0, correct: 0 };
    const next = { ...saved, [key]: { total: past.total + 1, correct: past.correct + Number(correct) } };
    localStorage.setItem(storageKey, JSON.stringify(next));
    stats = next;
    $("notice").textContent = "";
  } catch {
    $("notice").textContent = "回答を保存できません。ブラウザーの保存設定を確認してください。";
    return;
  }
  roundTotal++;
  roundCorrect += Number(correct);
  advance();
}
for (const id of ["category","rate","mode"]) $(id).addEventListener("change", () => startRound());
$("shuffle").addEventListener("click", () => startRound(true));
$("skip").addEventListener("click", advance);
$("reveal").addEventListener("click", () => { revealed = true; render(); $("correct").focus(); });
$("wrong").addEventListener("click", () => grade(false));
$("correct").addEventListener("click", () => grade(true));
window.addEventListener("storage", event => {
  if (event.key === notesKey) { try { notes = JSON.parse(event.newValue || "{}") || {}; render(); } catch {} return; }
  if (event.key !== storageKey && event.key !== null) return;
  try { stats = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; render(); } catch {}
});
$("memo").addEventListener("input", () => {
  const card = queue[position];
  if (card) saveNote(card, { ...noteOf(card), memo: $("memo").value });
});
$("link-form").addEventListener("submit", event => {
  event.preventDefault();
  const card = queue[position];
  if (!card) return;
  const href = normalizeUrl($("link-input").value);
  if (!href) { $("notes-status").textContent = "http:// か https:// で始まるURLを入力してください。"; $("link-input").focus(); return; }
  const current = noteOf(card);
  if (current.links.includes(href)) { $("notes-status").textContent = "このURLはもう追加されています。"; return; }
  if (saveNote(card, { ...current, links: [...current.links, href] })) $("link-input").value = "";
  renderNotes(card);
});
let installPrompt;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  $("install").hidden = false;
});
$("install").addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  installPrompt = null;
  $("install").hidden = true;
});
window.addEventListener("appinstalled", () => { $("install").hidden = true; });
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  $("offline").textContent = "オフラインの準備中…";
  // 開くたびにサーバーの sw.js を確かめる（あや綴りと同じ）。新しい Service Worker に替わったら、一度だけ読み直して版をそろえる
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  const reloadForUpdate = () => {
    if (reloading) return;
    if ($("settings").open) { $("settings").addEventListener("close", reloadForUpdate, { once: true }); return; } // 設定を書いている途中は待つ
    reloading = true;
    location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) reloadForUpdate(); });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(registration => {
    if (registration.installing) registration.installing.addEventListener("statechange", event => {
      if (event.target.state === "redundant" && !registration.active) $("offline").textContent = "オフラインの準備に失敗しました。";
    });
    registration.update().catch(() => {});
    // アプリを閉じずに裏へ回して、また前へ出したときも確かめる
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") registration.update().catch(() => {});
    });
    return navigator.serviceWorker.ready;
  }).then(() => { $("offline").textContent = "オフラインで利用できます"; })
    .catch(() => { $("offline").textContent = "オフラインの準備に失敗しました。"; });
} else {
  $("offline").textContent = "PWAとして使うには、付属の起動ファイルを開いてください。";
}
startRound();

// 設定（表示・出題・サーバ・カード登録のタブ）は「設定」ボタンの画面にまとめる
$("settings-open").addEventListener("click", () => {
  window.refreshManage?.();
  $("settings").showModal();
});
$("settings-close").addEventListener("click", () => $("settings").close());
$("settings").addEventListener("click", event => { if (event.target === $("settings")) $("settings").close(); });
// ---------- 勉強モード ----------
function turn(step) {
  if (!study || !queue.length) return;
  const next = Math.min(queue.length - 1, Math.max(0, position + step));
  if (next === position) return;
  position = next;
  render();
}
function setView(toStudy) {
  study = toStudy;
  try { localStorage.setItem("denko2-view", study ? "study" : "check"); } catch {}
  $("view-study").setAttribute("aria-pressed", String(study));
  $("view-check").setAttribute("aria-pressed", String(!study));
  revealed = false;
  if (position >= queue.length) position = Math.max(0, queue.length - 1);
  render();
}
$("view-study").addEventListener("click", () => setView(true));
$("view-check").addEventListener("click", () => setView(false));
$("prev").addEventListener("click", () => turn(-1));
$("next").addEventListener("click", () => turn(1));
// ←→ キーでめくる（文字を入力しているとき・設定を開いているときは除く）
document.addEventListener("keydown", event => {
  if (!study || $("settings").open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
  if (event.key === "ArrowLeft") { event.preventDefault(); turn(-1); }
  if (event.key === "ArrowRight") { event.preventDefault(); turn(1); }
});
// 画像を左右にスワイプしてめくる
let touchX = null, touchY = null;
$("figure").parentElement.addEventListener("touchstart", event => {
  touchX = event.touches[0].clientX; touchY = event.touches[0].clientY;
}, { passive: true });
$("figure").parentElement.addEventListener("touchend", event => {
  if (touchX === null) return;
  const dx = event.changedTouches[0].clientX - touchX, dy = event.changedTouches[0].clientY - touchY;
  touchX = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) turn(dx < 0 ? 1 : -1);
}, { passive: true });
setView(study);
// 画像が見つからない（cards フォルダを置いていないサイトで、まだ取り込んでいない）ときは、取り込み方を出す
$("figure").addEventListener("error", () => { $("figure").hidden = true; $("figure-missing").hidden = false; });
$("figure").addEventListener("load", () => { $("figure").hidden = false; $("figure-missing").hidden = true; });
// 名称を押すと、その名称で Google 検索・ChatGPT・Gemini に聞くボタンを出す（出すボタンは「設定」→「表示」で選ぶ）
const searchKey = "denko2-search-buttons";
const searchNames = ["google", "chatgpt", "gemini"];
function searchPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(searchKey) || "{}") || {}; } catch {}
  return Object.fromEntries(searchNames.map(name => [name, saved[name] !== false])); // はじめはすべて出す
}
const askText = name => "第二種電気工事士の「" + name + "」について、用途と特徴をわかりやすく教えてください。";
function applySearchPrefs() {
  const prefs = searchPrefs();
  for (const name of searchNames) $("search-" + name).hidden = !prefs[name];
  for (const box of document.querySelectorAll("[data-search]")) box.checked = prefs[box.dataset.search];
  const any = searchNames.some(name => prefs[name]);
  $("name").classList.toggle("name-button", any);
  $("name").disabled = !any;
  if (!any) $("name-search").hidden = true;
}
$("name").addEventListener("click", () => {
  const card = queue[position];
  if (!card) return;
  const name = card.name.trim();
  $("search-google").href = "https://www.google.com/search?q=" + encodeURIComponent(name);
  $("search-chatgpt").href = "https://chatgpt.com/?q=" + encodeURIComponent(askText(name));
  $("search-note").textContent = "";
  const open = $("name-search").hidden;
  $("name-search").hidden = !open;
  $("name").setAttribute("aria-expanded", String(open));
});
// Gemini は質問を URL で渡せないので、質問をコピーしてから開く（入力欄に貼り付ける）
$("search-gemini").addEventListener("click", () => {
  const card = queue[position];
  if (!card) return;
  const text = askText(card.name.trim());
  navigator.clipboard?.writeText(text).then(
    () => { $("search-note").textContent = "質問をコピーしました。Gemini の入力欄に貼り付けてください。"; },
    () => { $("search-note").textContent = "質問：" + text; });
});
for (const box of document.querySelectorAll("[data-search]")) {
  box.addEventListener("change", () => {
    const prefs = searchPrefs();
    prefs[box.dataset.search] = box.checked;
    try { localStorage.setItem(searchKey, JSON.stringify(prefs)); } catch {}
    applySearchPrefs();
  });
}
applySearchPrefs();

// ---------- 設定のタブ（表示・出題・サーバ・カード登録） ----------
function showTab(tab) {
  for (const button of document.querySelectorAll(".settings-tabs [data-tab]")) {
    button.setAttribute("aria-selected", String(button.dataset.tab === tab));
  }
  for (const section of document.querySelectorAll(".settings-section[data-tab]")) section.hidden = section.dataset.tab !== tab;
  try { localStorage.setItem("denko2-settings-tab", tab); } catch {}
}
for (const button of document.querySelectorAll(".settings-tabs [data-tab]")) {
  button.addEventListener("click", () => showTab(button.dataset.tab));
}
showTab(localStorage.getItem("denko2-settings-tab") || "view");
