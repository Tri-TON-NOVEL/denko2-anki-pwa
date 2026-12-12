"use strict";
// カードの管理：本のカードの画像の取り込み（ファイル・フォルダ）と、自分のカードの登録・編集・削除。
// 画像はこの端末の Cache Storage（imageCacheName）に、カードの id ごとに置く。

const builtinIds = new Set(deck.slice(0, builtinCount).map(card => String(card.id)));

async function putImage(id, blob) {
  const cache = await caches.open(imageCacheName);
  await cache.put(imageUrl(id), new Response(blob, { headers: { "Content-Type": blob.type || "image/webp" } }));
  const old = userImages.get(String(id));
  if (old) URL.revokeObjectURL(old);
  userImages.set(String(id), URL.createObjectURL(blob));
}
async function deleteImage(id) {
  try { await (await caches.open(imageCacheName)).delete(imageUrl(id)); } catch {}
  const old = userImages.get(String(id));
  if (old) URL.revokeObjectURL(old);
  userImages.delete(String(id));
}
async function imageBlob(id) {
  try {
    const response = await (await caches.open(imageCacheName)).match(imageUrl(id));
    return response ? await response.blob() : null;
  } catch { return null; }
}
async function loadUserImages() {
  if (!("caches" in window)) return;
  try {
    const cache = await caches.open(imageCacheName);
    for (const request of await cache.keys()) {
      const id = decodeURIComponent(request.url.split("/user-images/")[1] || "");
      const response = await cache.match(request);
      if (id && response) userImages.set(id, URL.createObjectURL(await response.blob()));
    }
  } catch {}
}
function saveCustomList(list) {
  localStorage.setItem(customKey, JSON.stringify(list.map(({ id, category, name, detail }) => ({ id, category, name, detail }))));
  setCustom(list);
  fillCategories();
}
// 自分のカードを消すときは、その回答記録とメモも消す（Driveの保存で「無効な回答記録」にならないように）
function forgetCard(id) {
  const keys = ["both", "name", "detail"].map(mode => mode + ":" + id);
  const nextStats = { ...stats };
  for (const key of keys) delete nextStats[key];
  localStorage.setItem(storageKey, JSON.stringify(nextStats));
  stats = nextStats;
  if (notes[id]) {
    const nextNotes = { ...notes };
    delete nextNotes[id];
    localStorage.setItem(notesKey, JSON.stringify(nextNotes));
    notes = nextNotes;
  }
}

// 大きな写真は、長い辺を 1200px までに縮めて JPEG にする（端末とDriveの容量を抑える）
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
      if (scale === 1 && file.size < 400 * 1024) { URL.revokeObjectURL(url); resolve(file); return; }
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error("画像を変換できませんでした。"))), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("画像として読み込めませんでした。")); };
    img.src = url;
  });
}

(() => {
  const status = $("manage-status");
  const say = text => { status.textContent = text; };

  function updateCount() {
    const n = [...userImages.keys()].filter(id => builtinIds.has(id)).length;
    $("import-count").textContent = n ? "取り込んだ本のカードの画像：" + n + " / " + builtinCount + "枚" : "";
    $("import-clear").hidden = !n;
  }

  // ---------- 本のカードの画像の取り込み ----------
  async function importFiles(fileList) {
    const files = [...fileList];
    if (!files.length) return;
    if (!("caches" in window)) { say("この端末のブラウザーでは画像を保存できません。"); return; }
    let added = 0;
    const skipped = [];
    say("画像を取り込み中…");
    for (const file of files) {
      const match = /^(\d+)\.(webp|png|jpe?g)$/i.exec(file.name);
      if (!match || !builtinIds.has(String(Number(match[1]))) || !file.type.startsWith("image/")) {
        skipped.push(file.name);
        continue;
      }
      try {
        await putImage(String(Number(match[1])), file);
        added++;
      } catch {
        say("画像を保存できませんでした（端末の空き容量を確認してください）。" + added + "枚は取り込み済みです。");
        updateCount();
        render();
        return;
      }
    }
    updateCount();
    render();
    say(added + "枚の画像を取り込みました。" +
      (skipped.length ? "番号の名前でない・番号が合わないファイル " + skipped.length + "件は飛ばしました。" : ""));
  }
  for (const id of ["import-files", "import-folder"]) {
    $(id).addEventListener("change", async event => {
      await importFiles(event.target.files);
      event.target.value = "";
    });
  }
  // フォルダの選択に対応していないブラウザー（iPhone など）では、ボタンを出さない
  if (!("webkitdirectory" in document.createElement("input"))) $("import-folder-label").hidden = true;
  $("import-clear").addEventListener("click", async () => {
    if (!window.confirm("この端末に取り込んだ本のカードの画像を消しますか？\n（自分のカードの画像は消えません）")) return;
    for (const id of [...userImages.keys()]) if (builtinIds.has(id)) await deleteImage(id);
    updateCount();
    render();
    say("取り込んだ画像を消しました。");
  });

  // ---------- 自分のカード ----------
  let editing = null; // 編集中のカードの id
  let pickedImage = null;
  const form = $("custom-form");

  function fillCategoryList() {
    $("custom-categories").replaceChildren(...[...new Set(deck.map(card => card.category))].map(name => new Option(name)));
  }
  function resetForm() {
    editing = null;
    pickedImage = null;
    form.reset();
    $("custom-preview").hidden = true;
    $("custom-preview").removeAttribute("src");
    $("custom-title").textContent = "自分のカードを登録する";
    $("custom-submit").textContent = "登録";
    $("custom-cancel").hidden = true;
  }
  $("custom-image").addEventListener("change", async () => {
    const file = $("custom-image").files[0];
    if (!file) return;
    try {
      pickedImage = await shrinkImage(file);
      $("custom-preview").src = URL.createObjectURL(pickedImage);
      $("custom-preview").hidden = false;
      say("");
    } catch (error) {
      pickedImage = null;
      say(error.message);
    }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const category = $("custom-category").value.trim() || "自分のカード";
    const name = $("custom-name").value.trim();
    const detail = $("custom-detail").value.trim();
    if (!editing && !pickedImage) { say("問題の画像を選んでください。"); return; }
    if (!name) { say("答え（名称）を入力してください。"); $("custom-name").focus(); return; }
    const list = readCustom();
    const id = editing || "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      if (pickedImage) await putImage(id, pickedImage);
    } catch {
      say("画像を保存できませんでした（端末の空き容量を確認してください）。");
      return;
    }
    const card = { id, category, name, detail };
    const index = list.findIndex(item => item.id === id);
    if (index >= 0) list[index] = card; else list.push(card);
    saveCustomList(list);
    say(editing ? "「" + name + "」を書き直しました。" : "「" + name + "」を登録しました。");
    resetForm();
    refresh();
    startRound();
  });
  $("custom-cancel").addEventListener("click", () => { resetForm(); say(""); });

  function edit(card) {
    editing = card.id;
    pickedImage = null;
    $("custom-category").value = card.category;
    $("custom-name").value = card.name;
    $("custom-detail").value = card.detail || "";
    $("custom-image").value = "";
    const src = userImages.get(card.id);
    if (src) { $("custom-preview").src = src; $("custom-preview").hidden = false; }
    $("custom-title").textContent = "自分のカードを書き直す（画像は、選び直したときだけ変わります）";
    $("custom-submit").textContent = "登録";
    $("custom-cancel").hidden = false;
    $("custom-title").scrollIntoView({ behavior: "smooth", block: "start" });
    $("custom-name").focus({ preventScroll: true });
  }
  async function remove(card) {
    if (!window.confirm("自分のカード「" + card.name + "」を削除しますか？\nこのカードの回答記録とメモも消えます。")) return;
    saveCustomList(readCustom().filter(item => item.id !== card.id));
    await deleteImage(card.id);
    forgetCard(card.id);
    if (editing === card.id) resetForm();
    refresh();
    startRound();
    say("「" + card.name + "」を削除しました。");
  }
  function refresh() {
    fillCategoryList();
    $("custom-list").replaceChildren(...readCustom().map(card => {
      const img = document.createElement("img");
      img.alt = "";
      const src = userImages.get(card.id);
      if (src) img.src = src;
      const text = document.createElement("div");
      text.className = "custom-text";
      const small = document.createElement("small");
      small.textContent = card.category;
      text.append(small, card.name);
      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.textContent = "編集";
      editButton.addEventListener("click", () => edit(card));
      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "wrong";
      removeButton.textContent = "削除";
      removeButton.addEventListener("click", () => remove(card));
      const item = document.createElement("li");
      item.append(img, text, editButton, removeButton);
      return item;
    }));
  }
  window.refreshManage = () => { updateCount(); refresh(); };

  loadUserImages().then(() => { updateCount(); refresh(); render(); });
})();
