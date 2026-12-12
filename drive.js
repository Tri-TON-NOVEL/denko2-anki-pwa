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
  const validKeys = new Set(deck.flatMap(card =>
    ["both", "name", "detail"].map(mode => mode + ":" + card.id)
  ));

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

  function validateBackup(backup) {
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

  async function saveHistory(token) {
    const backup = { version: 1, history: JSON.parse(readLocal()) };
    validateBackup(backup);
    if (!Object.keys(backup.history).length) throw new Error("保存できる学習履歴がありません。");
    await uploadJson(token, filename, backup);
    return "Google Driveに保存しました。";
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
    const history = validateBackup(backup);
    const latest = readLocal();
    if (latest === JSON.stringify(history)) return "この端末はGoogle Driveの最新の履歴と同じです。";
    const date = new Date(file.createdTime).toLocaleString("ja-JP");
    if (Object.keys(JSON.parse(latest)).length &&
        !window.confirm(date + " に保存した履歴で、この端末の学習履歴を置き換えますか？")) {
      return "読み込みをキャンセルしました。";
    }
    localStorage.setItem(storageKey, JSON.stringify(history));
    stats = history;
    startRound();
    return "Google Driveから学習履歴を読み込みました。";
  }

  function applyPack(pack) {
    if (pack?.version !== 1 || !Array.isArray(pack.cards) || pack.cards.length !== deck.length) {
      throw new Error("カードデータの形式を確認できません。");
    }
    pack.cards.forEach((card, index) => {
      if (card?.id !== deck[index].id || typeof card.name !== "string" ||
          typeof card.category !== "string" || card.category !== deck[index].category ||
          typeof card.detail !== "string" || typeof card.image !== "string" ||
          !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(card.image)) {
        throw new Error("カードデータに読み込めない項目があります。");
      }
    });
    deck.splice(0, deck.length, ...pack.cards);
    startRound();
  }

  async function saveCards(token) {
    status.textContent = "カード画像を準備中…";
    const cards = [];
    for (const card of deck) {
      if (card.image) {
        cards.push(card);
        continue;
      }
      const response = await fetch("cards/" + card.id + ".webp");
      if (!response.ok) throw new Error("カード画像を読み込めませんでした。");
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      cards.push({ ...card, image: "data:image/webp;base64," + btoa(binary) });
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
      $("drive-settings").open = true;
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


