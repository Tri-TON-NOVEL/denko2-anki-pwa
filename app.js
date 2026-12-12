"use strict";
const deck = window.DECK;
const $ = id => document.getElementById(id);
const storageKey = "denko2-study-v1";
let stats = {};
let queue = [];
let position = 0;
let revealed = false;
let roundTotal = 0;
let roundCorrect = 0;
try { stats = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; }
catch { $("notice").textContent = "学習履歴を読み込めませんでした。"; }

for (const category of new Set(deck.map(card => card.category))) {
  $("category").add(new Option(category, category));
}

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
  $("shuffle").textContent = position >= queue.length && queue.length ? "もう一度" : "シャッフル";
  if (!card) {
    $("tag").textContent = "";
    $("position").textContent = queue.length ? queue.length + " / " + queue.length : "";
    $("prompt").textContent = queue.length ? "練習終了　" + roundTotal + "問回答・" + roundCorrect + "問正解" : "条件に該当するカードがありません。";
    return;
  }
  $("tag").textContent = card.category;
  $("position").textContent = (position + 1) + " / " + queue.length;
  $("prompt").textContent = mode === "detail" ? "この写真・図記号の用途や意味は？" :
    mode === "name" || !card.detail ? "この写真・図記号の名称は？" : "この写真・図記号の名称と用途・意味は？";
  $("figure").src = card.image || ("cards/" + card.id + ".webp");
  $("answer").hidden = !revealed;
  $("name").textContent = revealed ? card.name : "";
  $("detail").textContent = revealed && mode !== "name" ? card.detail : "";
  $("detail").hidden = !$("detail").textContent;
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
  if (event.key !== storageKey && event.key !== null) return;
  try { stats = JSON.parse(localStorage.getItem(storageKey) || "{}") || {}; render(); } catch {}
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
  navigator.serviceWorker.register("sw.js").then(registration => {
    if (registration.installing) registration.installing.addEventListener("statechange", event => {
      if (event.target.state === "redundant" && !registration.active) $("offline").textContent = "オフラインの準備に失敗しました。";
    });
    return navigator.serviceWorker.ready;
  }).then(() => { $("offline").textContent = "オフラインで利用できます"; })
    .catch(() => { $("offline").textContent = "オフラインの準備に失敗しました。"; });
} else {
  $("offline").textContent = "PWAとして使うには、付属の起動ファイルを開いてください。";
}
startRound();

