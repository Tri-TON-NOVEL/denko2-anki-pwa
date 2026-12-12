"use strict";

(() => {
  const status = $("drive-status");
  const save = $("drive-save");
  const load = $("drive-load");
  const input = $("drive-client");
  const scope = "https://www.googleapis.com/auth/drive.appdata";
  const filename = "denko2-study-v1.json";
  const packFilename = "denko2-cards-v1.json";
  const cardSave = $("drive-cards-save");
  const cardLoad = $("drive-cards-load");
  const packKey = new URL("./drive-card-pack.json", location.href).href;
  const endpoint = "https://www.googleapis.com/drive/v3/files";
  const upload = "https://www.googleapis.com/upload/drive/v3/files";
  // 回答記録・メモのキーに使えるカードの id（本のカード＋自分のカード。読み込むファイルにある自分のカードも足す）
  const idSet = (extra = []) => new Set([...deck.map(card => String(card.id)), ...extra.map(String)]);
  const keySet = ids => new Set([...ids].flatMap(id => ["both", "name", "detail"].map(mode => mode + ":" + id)));
  const imagePattern = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;
  const toDataUrl = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("画像を読み込めませんでした。"));
    reader.readAsDataURL(blob);
  });

  input.value = localStorage.getItem("denko2-drive-client") || "";
  const readLocal = () => localStorage.getItem(storageKey) || "{}";

  function authorize(clientId) {
    return new Promise((resolve, reject) => {
      const oauth = window.google?.accounts?.oauth2;
      if (!oauth) {
        reject(new Error("Googleの認証を読み込めません。通信を確認してページを再読み込みしてください。"));
        return;
      }
      oauth.initTokenClient({
        client_id: clientId,
        scope,
        include_granted_scopes: false,
        callback(response) {
          if (!response.access_token || !oauth.hasGrantedAllScopes(response, scope)) {
            reject(new Error("Google Driveへのアクセスが許可されませんでした。"));
            return;
          }
          resolve(response.access_token);
        },
        error_callback() {
          reject(new Error("Googleの認証画面を開けないか、認証が中断されました。"));
        }
      }).requestAccessToken({ prompt: "select_account" });
    });
  }

  async function driveRequest(url, token, options = {}) {
    const response = await fetch(url, {
      ...options,
      cache: "no-store",
      headers: { ...options.headers, Authorization: "Bearer " + token }
    });
    if (!response.ok) {
      throw new Error("Google Driveとの通信に失敗しました（HTTP " + response.status + "）。");
    }
    return response.json();
  }

  function validateBackup(backup, ids = idSet()) {
    const validKeys = keySet(ids);
    const history = backup?.history;
    if (backup?.version !== 1 || !history || Array.isArray(history) || typeof history !== "object") {
      throw new Error("学習履歴ファイルの形式を確認できません。");
    }
    for (const [key, result] of Object.entries(history)) {
      if (!validKeys.has(key) || !Number.isSafeInteger(result?.total) ||
          !Number.isSafeInteger(result?.correct) || result.correct < 0 ||
          result.total < result.correct) {
        throw new Error("学習履歴ファイルに無効な回答記録があります。");
      }
    }
    return history;
  }

  // メモ・関連URL（あとから足した項目。前の保存ファイルにはないので、ないときは null）

  function validateNotes(value, cardIds = idSet()) {
    if (value === undefined) return null;
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("メモの形式を確認できません。");
    for (const [id, note] of Object.entries(value)) {
      if (!cardIds.has(id) || typeof note?.memo !== "string" || !Array.isArray(note.links) ||
          note.links.some(href => typeof href !== "string" || normalizeUrl(href) !== href)) {
        throw new Error("メモに読み込めない項目があります。");
      }
    }
    return value;
  }

  // 自分のカード（画像つき）。前の版の保存ファイルにはないので、ないときは null
  function validateCustom(value) {
    if (value === undefined) return null;
    if (!Array.isArray(value)) throw new Error("自分のカードの形式を確認できません。");
    for (const card of value) {
      if (typeof card?.id !== "string" || !/^u[0-9a-z]+$/.test(card.id) || typeof card.name !== "string" ||
          typeof card.category !== "string" || typeof card.detail !== "string" ||
          (card.image !== "" && !imagePattern.test(card.image))) {
        throw new Error("自分のカードに読み込めない項目があります。");
      }
    }
    return value;
  }
  async function customForBackup() {
    const list = [];
    for (const card of readCustom()) {
      const blob = await imageBlob(card.id);
      list.push({ id: card.id, category: card.category, name: card.name, detail: card.detail || "", image: blob ? await toDataUrl(blob) : "" });
    }
    return list;
  }

  async function saveHistory(token) {
    status.textContent = "保存する内容を準備中…";
    const custom = await customForBackup();
    const backup = { version: 1, history: JSON.parse(readLocal()), notes, custom };
    validateBackup(backup);
    validateNotes(backup.notes);
    validateCustom(backup.custom);
    if (!Object.keys(backup.history).length && !Object.keys(notes).length && !custom.length) {
      throw new Error("保存できる学習履歴・メモ・自分のカードがありません。");
    }
    await uploadJson(token, filename, backup);
    return "Google Driveに保存しました（学習履歴・メモ・自分のカード " + custom.length + "枚）。";
  }

  async function uploadJson(token, name, data) {
    const boundary = "denko_" + crypto.randomUUID();
    const metadata = { name, parents: ["appDataFolder"], mimeType: "application/json" };
    const body = [
      "--" + boundary, "Content-Type: application/json; charset=UTF-8", "", JSON.stringify(metadata),
      "--" + boundary, "Content-Type: application/json; charset=UTF-8", "", JSON.stringify(data),
      "--" + boundary + "--", ""
    ].join("\r\n");
    await driveRequest(upload + "?uploadType=multipart&fields=id", token, {
      method: "POST",
      headers: { "Content-Type": "multipart/related; boundary=" + boundary },
      body
    });
  }

  async function latestFile(token, name) {
    const params = new URLSearchParams({
      spaces: "appDataFolder", orderBy: "createdTime desc",
      q: "name = '" + name + "' and trashed = false",
      fields: "files(id,createdTime)", pageSize: "1"
    });
    const { files } = await driveRequest(endpoint + "?" + params, token);
    return files[0];
  }

  async function loadHistory(token) {
    const file = await latestFile(token, filename);
    if (!file) return "このGoogle Driveに保存された学習履歴はありません。";
    const backup = await driveRequest(endpoint + "/" + encodeURIComponent(file.id) + "?alt=media", token);
    const custom = validateCustom(backup.custom);
    // 読み込むカードの範囲：本のカード＋（ファイルに自分のカードがあればそれ、なければ今の自分のカード）
    const ids = idSet(custom ? custom.map(card => card.id) : []);
    if (custom) for (const card of deck.slice(builtinCount)) if (!custom.some(item => item.id === card.id)) ids.delete(String(card.id));
    const history = validateBackup(backup, ids);
    const savedNotes = validateNotes(backup.notes, ids);
    const latest = readLocal();
    const sameNotes = !savedNotes || JSON.stringify(savedNotes) === JSON.stringify(notes);
    const sameCustom = !custom || JSON.stringify(custom.map(({ image, ...rest }) => rest)) ===
      JSON.stringify(readCustom().map(({ id, category, name, detail }) => ({ id, category, name, detail: detail || "" })));
    if (latest === JSON.stringify(history) && sameNotes && sameCustom) return "この端末はGoogle Driveの最新の保存と同じです。";
    const date = new Date(file.createdTime).toLocaleString("ja-JP");
    const what = "学習履歴" + (savedNotes ? "・メモ" : "") + (custom ? "・自分のカード" : "");
    if ((Object.keys(JSON.parse(latest)).length || Object.keys(notes).length || readCustom().length) &&
        !window.confirm(date + " に保存した内容で、この端末の" + what + "を置き換えますか？")) {
      return "読み込みをキャンセルしました。";
    }
    if (custom) {
      status.textContent = "自分のカードを読み込み中…";
      for (const card of readCustom()) if (!custom.some(item => item.id === card.id)) await deleteImage(card.id);
      for (const card of custom) {
        if (card.image) await putImage(card.id, await (await fetch(card.image)).blob());
        else await deleteImage(card.id);
      }
      saveCustomList(custom.map(({ image, ...rest }) => rest));
    }
    localStorage.setItem(storageKey, JSON.stringify(history));
    stats = history;
    if (savedNotes) { localStorage.setItem(notesKey, JSON.stringify(savedNotes)); notes = savedNotes; }
    window.refreshManage?.();
    startRound();
    return "Google Driveから" + what + "を読み込みました。";
  }

  // 本のカード（deck.js の353枚）だけをまとめる。自分のカードは学習履歴と一緒に保存する
  function applyPack(pack) {
    if (pack?.version !== 1 || !Array.isArray(pack.cards) || pack.cards.length !== builtinCount) {
      throw new Error("カードデータの形式を確認できません。");
    }
    pack.cards.forEach((card, index) => {
      if (card?.id !== deck[index].id || typeof card.name !== "string" ||
          typeof card.category !== "string" || card.category !== deck[index].category ||
          typeof card.detail !== "string" || typeof card.image !== "string" ||
          !imagePattern.test(card.image)) {
        throw new Error("カードデータに読み込めない項目があります。");
      }
    });
    deck.splice(0, builtinCount, ...pack.cards);
    startRound();
  }

  // 画像は、取り込んだ画像 → Driveから読み込んだ画像 → cards フォルダ の順に使う
  async function saveCards(token) {
    status.textContent = "カード画像を準備中…";
    const cards = [];
    let missing = 0;
    for (const card of deck.slice(0, builtinCount)) {
      const { custom, ...plain } = card;
      const imported = await imageBlob(card.id);
      if (imported) { cards.push({ ...plain, image: await toDataUrl(imported) }); continue; }
      if (card.image) { cards.push(plain); continue; }
      let response = null;
      try { response = await fetch("cards/" + card.id + ".webp"); } catch {}
      if (!response?.ok) { missing++; continue; }
      cards.push({ ...plain, image: await toDataUrl(await response.blob()) });
    }
    if (missing) {
      throw new Error("画像のないカードが " + missing + "枚あります。先に「本のカードの画像を取り込む」で cards フォルダの画像を取り込んでください。");
    }
    await uploadJson(token, packFilename, { version: 1, cards });
    return cards.length + "枚のカードをGoogle Driveに保存しました。";
  }

  async function loadCards(token) {
    const file = await latestFile(token, packFilename);
    if (!file) return "このGoogle Driveに保存されたカードはありません。";
    const pack = await driveRequest(endpoint + "/" + encodeURIComponent(file.id) + "?alt=media", token);
    applyPack(pack);
    try {
      const cache = await caches.open("denko2-user-cards");
      await cache.put(packKey, new Response(JSON.stringify(pack)));
    } catch {
      return "カードを読み込みました。この端末にオフライン用のコピーを保存できませんでした。";
    }
    return pack.cards.length + "枚のカードをGoogle Driveから読み込みました。";
  }

  if ("caches" in window) {
    caches.open("denko2-user-cards")
      .then(cache => cache.match(packKey))
      .then(response => response?.json())
      .then(pack => { if (pack && !save.disabled) applyPack(pack); })
      .catch(() => {});
  }

  async function run(action) {
    const clientId = input.value.trim();
    if (!clientId.endsWith(".apps.googleusercontent.com")) {

      input.focus();
      status.textContent = "設定にGoogle OAuthクライアントIDを入力してください。";
      return;
    }
    cardSave.disabled = cardLoad.disabled = save.disabled = load.disabled = true;
    status.textContent = "Google Driveに接続中…";
    try {
      localStorage.setItem("denko2-drive-client", clientId);
      status.textContent = await action(await authorize(clientId));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      cardSave.disabled = cardLoad.disabled = save.disabled = load.disabled = false;
    }
  }

  save.addEventListener("click", () => run(saveHistory));
  load.addEventListener("click", () => run(loadHistory));
  cardSave.addEventListener("click", () => run(saveCards));
  cardLoad.addEventListener("click", () => run(loadCards));
})();


