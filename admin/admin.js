/* Админка Abir Perfumes.
 * Сайт лежит на GitHub Pages, сервера нет. Админка сохраняет изменения прямо в репозиторий
 * через GitHub API, после чего GitHub сам пересобирает сайт (1–2 минуты).
 * Ключ доступа к GitHub (токен) хранится в admin/auth.json в зашифрованном виде:
 * расшифровать его можно только правильными логином и паролем (PBKDF2 + AES-GCM в браузере). */
(function () {
  "use strict";

  var OWNER = "12nursultan22-commits";
  var REPO = "AbirPerfumes";
  var API = "https://api.github.com";
  var REPO_PATH = "/repos/" + OWNER + "/" + REPO;
  var FILES = { catalog: "assets/js/products.js", config: "assets/js/config.js", auth: "admin/auth.json" };
  var ITERATIONS = 310000;
  var SESSION_KEY = "abir-admin-token";
  var GENDER = { m: "Мужской", w: "Женский", u: "Унисекс", a: "Арабский" };

  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  var state = {
    token: null,
    branch: null,
    auth: null,          // содержимое admin/auth.json
    authSha: null,
    products: [],
    sets: [],
    config: {},
    sha: { catalog: null, config: null },
    photos: {},          // id аромата -> новое фото (data URL), ещё не загруженное
    packPhotos: [],      // фото упаковки: путь в репозитории или data URL нового фото
    dirty: { catalog: false, config: false }
  };

  // ---------- мелочи ----------
  var enc = new TextEncoder(), dec = new TextDecoder();
  function bytesToB64(bytes) {
    var s = "", chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }
  function b64ToBytes(b64) {
    var s = atob(String(b64).replace(/\s/g, "")), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function textToB64(text) { return bytesToB64(enc.encode(text)); }
  function b64ToText(b64) { return dec.decode(b64ToBytes(b64)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return Number(n || 0).toLocaleString("ru-RU").replace(/,/g, " ") + " ₸"; }
  function num(v) { var n = parseInt(String(v).replace(/\s/g, ""), 10); return isNaN(n) ? 0 : n; }
  function sessionGet() { try { return sessionStorage.getItem(SESSION_KEY); } catch (e) { return null; } }
  function sessionSet(v) { try { sessionStorage.setItem(SESSION_KEY, v); } catch (e) {} }
  function sessionDel() { try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }

  var toastTimer;
  function toast(text, isError) {
    var t = $("#toast");
    t.textContent = text; t.classList.toggle("is-error", !!isError); t.classList.add("is-show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove("is-show"); }, isError ? 6000 : 3500);
  }
  function showScreen(id) {
    ["screenLoading", "screenLogin", "screenSetup", "screenMain"].forEach(function (s) { $("#" + s).hidden = s !== id; });
  }
  function showError(el, text) {
    el.textContent = text; el.hidden = !text;
    if (text && el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  // ---------- шифрование ключа доступа ----------
  function deriveKey(login, password, salt, iterations) {
    var material = enc.encode(login.trim().toLowerCase() + "\u0000" + password);
    return crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
        base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  async function sealToken(token, login, password) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await deriveKey(login, password, salt, ITERATIONS);
    var data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, enc.encode(JSON.stringify({ token: token }))));
    return {
      note: "Зашифрованный ключ доступа админки. Без логина и пароля он бесполезен.",
      v: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS,
      salt: bytesToB64(salt), iv: bytesToB64(iv), data: bytesToB64(data),
      updated: new Date().toISOString()
    };
  }
  async function openToken(auth, login, password) {
    var key = await deriveKey(login, password, b64ToBytes(auth.salt), auth.iterations || ITERATIONS);
    var plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(auth.iv) }, key, b64ToBytes(auth.data));
    return JSON.parse(dec.decode(plain)).token;
  }

  // ---------- GitHub API ----------
  async function gh(path, opts) {
    opts = opts || {};
    var headers = { "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (opts.auth !== false && state.token) headers.Authorization = "Bearer " + state.token;
    if (opts.body) headers["Content-Type"] = "application/json";
    var res;
    try {
      res = await fetch(API + path, { method: opts.method || "GET", headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: "no-store" });
    } catch (e) {
      var ne = new Error("Нет связи с GitHub. Проверьте интернет и попробуйте ещё раз."); ne.status = 0; throw ne;
    }
    if (res.status === 404 && opts.allow404) return null;
    if (!res.ok) {
      var msg = "";
      try { msg = (await res.json()).message || ""; } catch (e) {}
      var err = new Error(msg || ("Ошибка GitHub " + res.status)); err.status = res.status; throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  function encodePath(p) { return p.split("/").map(encodeURIComponent).join("/"); }
  function getFile(path, auth) {
    return gh(REPO_PATH + "/contents/" + encodePath(path) + (state.branch ? "?ref=" + encodeURIComponent(state.branch) : ""), { allow404: true, auth: auth });
  }
  async function putFile(path, b64, message, sha) {
    var body = { message: message, content: b64 };
    if (state.branch) body.branch = state.branch;
    if (sha) body.sha = sha;
    var res = await gh(REPO_PATH + "/contents/" + encodePath(path), { method: "PUT", body: body });
    return res.content.sha;
  }
  // ---------- надёжное сохранение: повтор при задержке GitHub и слияние правок ----------
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // база для слияния: как файл выглядел, когда мы его последний раз прочитали или записали
  function snapshot(kind) {
    state.base = state.base || {};
    if (kind === "catalog") state.base.catalog = { products: clone(state.products), sets: clone(state.sets) };
    else state.base.config = clone(state.config);
  }
  // слияние списков по id: свои изменения важнее, чужие правки в остальных записях сохраняются
  function mergeById(base, local, remote) {
    var B = {}, L = {}, R = {};
    base.forEach(function (x) { B[x.id] = x; }); local.forEach(function (x) { L[x.id] = x; }); remote.forEach(function (x) { R[x.id] = x; });
    var pick = {};
    local.forEach(function (x) {
      if (!(x.id in B) || !same(x, B[x.id])) pick[x.id] = x;          // добавлено или изменено здесь
      else if (x.id in R) pick[x.id] = R[x.id];                         // не трогали — берём свежее
    });
    remote.forEach(function (x) { if (!(x.id in B) && !(x.id in L)) pick[x.id] = x; }); // добавлено на другом устройстве
    var baseKept = base.map(function (x) { return x.id; }).filter(function (id) { return id in L; });
    var localKnown = local.map(function (x) { return x.id; }).filter(function (id) { return id in B; });
    var order;
    if (!same(baseKept, localKnown)) {
      order = local.map(function (x) { return x.id; });                 // порядок меняли здесь
      remote.forEach(function (x) { if (!(x.id in B) && !(x.id in L)) order.push(x.id); });
    } else {
      order = remote.map(function (x) { return x.id; }).filter(function (id) { return id in pick; });
      local.forEach(function (x, i) {                                    // новые отсюда — рядом с соседом
        if (x.id in B || order.indexOf(x.id) !== -1) return;
        var prev = -1;
        for (var k = i - 1; k >= 0; k--) { var at = order.indexOf(local[k].id); if (at !== -1) { prev = at; break; } }
        order.splice(prev + 1, 0, x.id);
      });
    }
    return order.filter(function (id) { return id in pick; }).map(function (id) { return pick[id]; });
  }
  function mergeConfig(base, local, remote) {
    var out = clone(remote);
    Object.keys(local).forEach(function (k) { if (!same(local[k], base[k])) out[k] = local[k]; });
    return out;
  }
  async function saveSiteFile(kind, message) {
    var path = FILES[kind], build = kind === "catalog" ? buildCatalogJs : buildConfigJs, merged = false;
    for (var attempt = 0; attempt < 6; attempt++) {
      try {
        var sha = await putFile(path, textToB64(build()), message, state.sha[kind]);
        state.sha[kind] = sha; state.known[kind].push(sha); snapshot(kind);
        return merged;
      } catch (e) {
        if (e.status !== 409 && e.status !== 422) throw e;
        await sleep(1500 + attempt * 1500);
        var cur = await getFile(path);
        if (!cur) throw e;
        if (state.known[kind].indexOf(cur.sha) !== -1) {
          // это наша же версия: либо GitHub ещё показывает старую (подождём и повторим),
          // либо уже последнюю, которую записали мы сами — тогда сохраняем поверх неё
          var mine = state.known[kind][state.known[kind].length - 1];
          if (cur.sha === mine) state.sha[kind] = mine;
          continue;
        }
        // файл изменили с другого устройства — объединяем
        var remote = readJsFile(b64ToText(cur.content));
        if (kind === "catalog") {
          var rp = remote.PRODUCTS || [], rs = remote.SETS || [];
          state.products = mergeById(state.base.catalog.products, state.products, rp);
          state.sets = mergeById(state.base.catalog.sets, state.sets, rs);
          state.base.catalog = { products: clone(rp), sets: clone(rs) };
        } else {
          var rc = remote.SHOP_CONFIG || {};
          state.config = mergeConfig(state.base.config, state.config, rc);
          state.base.config = clone(rc);
        }
        state.sha[kind] = cur.sha; state.known[kind].push(cur.sha); merged = true;
      }
    }
    var err = new Error("GitHub не принял сохранение. Подождите минуту и нажмите «Опубликовать» ещё раз — ваши изменения на месте.");
    err.status = 0; throw err;
  }
  // новые файлы (фото): короткий повтор, если GitHub не успел
  async function putNewFile(path, b64, message) {
    for (var attempt = 0; attempt < 4; attempt++) {
      try { return await putFile(path, b64, message); }
      catch (e) { if ((e.status !== 409 && e.status !== 422) || attempt === 3) throw e; await sleep(1500 + attempt * 1500); }
    }
  }

  function readJsFile(text) {
    var w = {};
    new Function("window", text)(w); // файлы сайта задают window.PRODUCTS, window.SETS, window.SHOP_CONFIG
    return w;
  }
  function friendly(e) {
    if (!e) return "Неизвестная ошибка";
    if (e.status === 401) return "GitHub не принял ключ доступа: токен недействителен или истёк. Настройте доступ заново.";
    if (e.status === 403) return "У токена нет прав на запись. Создайте токен с правом Contents: Read and write.";
    if (e.status === 409 || e.status === 422) return "Файлы на GitHub изменились, пока вы работали. Обновите страницу и повторите изменения.";
    return e.message || String(e);
  }

  // ---------- запуск ----------
  async function start() {
    showScreen("screenLoading");
    try {
      var file = await getFile(FILES.auth, false);
      if (file) { state.auth = JSON.parse(b64ToText(file.content)); state.authSha = file.sha; }
    } catch (e) {
      $("#loadingText").textContent = "Не удалось связаться с GitHub. Обновите страницу. (" + friendly(e) + ")";
      return;
    }
    if (!state.auth) { openSetup(false); return; }
    var saved = sessionGet();
    if (saved) {
      state.token = saved;
      try { await enterAdmin(); return; } catch (e) { state.token = null; sessionDel(); }
    }
    showScreen("screenLogin");
    setTimeout(function () { $("#loginName").focus(); }, 50);
  }

  async function checkAccess() {
    var repo = await gh(REPO_PATH);
    if (!repo.permissions || !repo.permissions.push) {
      var e = new Error("У этого токена нет права записи в репозиторий AbirPerfumes."); e.status = 403; throw e;
    }
    state.branch = repo.default_branch;
  }

  async function loadData() {
    var files = await Promise.all([getFile(FILES.catalog), getFile(FILES.config)]);
    if (!files[0] || !files[1]) throw new Error("Не найдены файлы сайта в репозитории.");
    var cat = readJsFile(b64ToText(files[0].content));
    var cfg = readJsFile(b64ToText(files[1].content));
    state.products = cat.PRODUCTS || [];
    state.sets = cat.SETS || [];
    state.config = cfg.SHOP_CONFIG || {};
    state.sha.catalog = files[0].sha;
    state.sha.config = files[1].sha;
    state.known = { catalog: [files[0].sha], config: [files[1].sha] };
    snapshot("catalog"); snapshot("config");
    state.photos = {};
    state.packPhotos = ((state.config.packaging || {}).photos || []).slice();
    state.dirty = { catalog: false, config: false };
  }

  async function enterAdmin() {
    await checkAccess();
    await loadData();
    sessionSet(state.token);
    showScreen("screenMain");
    renderAll();
  }

  // ---------- вход ----------
  $("#loginForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var btn = $("#loginBtn"), err = $("#loginError");
    showError(err, ""); btn.disabled = true; btn.textContent = "Проверяем…";
    try {
      var token;
      try { token = await openToken(state.auth, $("#loginName").value, $("#loginPass").value); }
      catch (x) { throw new Error("Неверный логин или пароль."); }
      state.token = token;
      await enterAdmin();
      $("#loginPass").value = "";
    } catch (x) {
      state.token = null;
      showError(err, x.status ? friendly(x) : x.message);
    } finally {
      btn.disabled = false; btn.textContent = "Войти";
    }
  });
  $("#toSetup").addEventListener("click", function () { openSetup(true); });
  $("#toLogin").addEventListener("click", function () { showScreen("screenLogin"); });

  // ---------- первая настройка / сброс ----------
  function openSetup(isReset) {
    $("#toLogin").hidden = !isReset || !state.auth;
    showScreen("screenSetup");
  }
  $("#setupForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var btn = $("#setupBtn"), err = $("#setupError");
    var token = $("#setupToken").value.trim(), login = $("#setupLogin").value.trim();
    var pass = $("#setupPass").value, pass2 = $("#setupPass2").value;
    showError(err, "");
    if (login.length < 3) return showError(err, "Логин — не короче 3 символов.");
    if (pass.length < 8) return showError(err, "Пароль — не короче 8 символов.");
    if (pass !== pass2) return showError(err, "Пароли не совпадают.");
    btn.disabled = true; btn.textContent = "Сохраняем…";
    state.token = token;
    try {
      await checkAccess();
      var sealed = await sealToken(token, login, pass);
      var existing = await getFile(FILES.auth);
      state.authSha = await putFile(FILES.auth, textToB64(JSON.stringify(sealed, null, 2) + "\n"), "Админка: настройка доступа", existing && existing.sha);
      state.auth = sealed;
      await loadData();
      sessionSet(token);
      $("#setupToken").value = ""; $("#setupPass").value = ""; $("#setupPass2").value = "";
      showScreen("screenMain");
      renderAll();
      toast("Готово! Админка настроена. Запомните логин и пароль.");
    } catch (x) {
      state.token = null;
      showError(err, x.status === 401 ? "GitHub не принял этот токен. Проверьте, что скопировали его целиком." : friendly(x));
    } finally {
      btn.disabled = false; btn.textContent = "Сохранить и войти";
    }
  });

  $("#logoutBtn").addEventListener("click", function () {
    if (hasChanges() && !confirm("Есть неопубликованные изменения. Выйти без публикации?")) return;
    state.dirty = { catalog: false, config: false }; state.photos = {};
    sessionDel(); state.token = null;
    location.reload();
  });

  // ---------- вкладки ----------
  $("#tabs").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tab]"); if (!b) return;
    $$("#tabs [data-tab]").forEach(function (x) { x.classList.toggle("is-active", x === b); });
    $("#tabProducts").hidden = b.dataset.tab !== "products";
    $("#tabSets").hidden = b.dataset.tab !== "sets";
    $("#tabSettings").hidden = b.dataset.tab !== "settings";
    $("#tabPackaging").hidden = b.dataset.tab !== "packaging";
    if (b.dataset.tab === "packaging") renderPackaging();
    if (b.dataset.tab === "settings") renderSettings();
  });

  function renderAll() {
    renderProducts();
    renderSets();
    renderSettings();
    renderPackaging();
    renderPublishBar();
  }

  // ---------- изменения и публикация ----------
  function hasChanges() { return state.dirty.catalog || state.dirty.config || Object.keys(state.photos).length > 0; }
  function markDirty(what) { state.dirty[what] = true; renderPublishBar(); }
  function renderPublishBar() {
    $("#publishBar").hidden = !hasChanges();
  }
  window.addEventListener("beforeunload", function (e) {
    if (hasChanges()) { e.preventDefault(); e.returnValue = ""; }
  });

  $("#publishBtn").addEventListener("click", async function () {
    var btn = this;
    btn.disabled = true; btn.textContent = "Публикуем…";
    try {
      // 1) новые фото
      var ids = Object.keys(state.photos);
      for (var i = 0; i < ids.length; i++) {
        var p = findProduct(+ids[i]); if (!p) { delete state.photos[ids[i]]; continue; }
        var m = state.photos[ids[i]].match(/^data:image\/(png|jpeg);base64,(.+)$/);
        if (!m) continue;
        var path = "assets/img/products/" + p.id + "-" + Date.now().toString(36) + (m[1] === "png" ? ".png" : ".jpg");
        await putNewFile(path, m[2], "Фото: " + p.brand + " " + p.name);
        p.photo = path;
        delete state.photos[ids[i]];
        state.dirty.catalog = true;
      }
      // 2) каталог
      var mergedAny = false;
      if (state.dirty.catalog) {
        mergedAny = (await saveSiteFile("catalog", "Админка: обновлён каталог")) || mergedAny;
        state.dirty.catalog = false;
      }
      // 3) новые фото упаковки
      var pk = state.config.packaging;
      if (pk) {
        for (var j = 0; j < state.packPhotos.length; j++) {
          var pm = String(state.packPhotos[j]).match(/^data:image\/(png|jpeg);base64,(.+)$/);
          if (!pm) continue;
          var ppath = "assets/img/packaging/pack-" + Date.now().toString(36) + j + (pm[1] === "png" ? ".png" : ".jpg");
          await putNewFile(ppath, pm[2], "Фото упаковки");
          state.packPhotos[j] = ppath;
          state.dirty.config = true;
        }
        pk.photos = state.packPhotos.slice();
      }
      // 4) настройки
      if (state.dirty.config) {
        mergedAny = (await saveSiteFile("config", "Админка: обновлены настройки")) || mergedAny;
        state.dirty.config = false;
      }
      renderAll();
      toast(mergedAny
        ? "Опубликовано! Заодно подтянули правки, сделанные с другого устройства. На сайте — через 1–2 минуты."
        : "Опубликовано! На сайте изменения появятся через 1–2 минуты.");
    } catch (x) {
      toast(friendly(x), true);
    } finally {
      btn.disabled = false; btn.textContent = "Опубликовать на сайте";
      renderPublishBar();
    }
  });

  // ---------- сборка файлов сайта ----------
  var PRODUCT_KEYS = ["id", "brand", "name", "gender", "notes", "notesKk", "tier", "p5", "p10", "inStock", "hit", "isNew", "fullMl", "fullPrice", "photo"];
  // бренды, которые сами отмечаются как «арабские» при добавлении нового аромата
  var ARAB_BRANDS = ["lattafa", "afnan", "armaf", "rasasi", "ajmal", "al haramain", "swiss arabian", "amouage", "arabian oud", "ard al zaafaran", "al rehab", "maison alhambra", "khadlaj", "fragrance world", "paris corner", "nabeel", "asdaaf", "zimaya", "al wataniah", "riiffs", "emir", "french avenue"];
  function cleanProduct(p) {
    var o = {};
    PRODUCT_KEYS.forEach(function (k) {
      if (p[k] === undefined || p[k] === null || p[k] === "") return;
      o[k] = p[k];
    });
    Object.keys(p).forEach(function (k) { if (!(k in o) && PRODUCT_KEYS.indexOf(k) === -1 && p[k] !== undefined) o[k] = p[k]; });
    return o;
  }
  var SET_KEYS = ["id", "title", "titleKk", "desc", "descKk", "vol", "items", "price", "oldPrice", "show"];
  function cleanSet(s) {
    var o = {};
    SET_KEYS.forEach(function (k) { if (s[k] !== undefined && s[k] !== null && s[k] !== "") o[k] = s[k]; });
    return o;
  }
  function buildCatalogJs() {
    return "/* Каталог Abir Perfumes.\n" +
      " * Этот файл обновляется из админки (/admin/). Можно править и вручную.\n" +
      " * gender: m — мужской, w — женский, u — унисекс\n" +
      " * hit: true — показывать в «Хитах», isNew: true — в «Новинках»\n" +
      " * p5 / p10 — цены распива за 5 мл и 10 мл, inStock: false — распива сейчас нет (кнопка «Заказать» неактивна)\n" +
      " * fullMl / fullPrice — объём и цена полного флакона для предзаказа (fullPrice: 0 — «цена по запросу»)\n" +
      " * notesKk — ноты на казахском (если нет — переводятся по словарю), photo — путь к фото флакона */\n" +
      "window.PRODUCTS = [\n" + state.products.map(function (p) { return "  " + JSON.stringify(cleanProduct(p)); }).join(",\n") + "\n];\n\n" +
      "/* Сет-наборы: items — id ароматов из списка выше, vol — объём каждого аромата в наборе,\n" +
      " * price — цена набора, oldPrice — цена без скидки (зачёркнутая).\n" +
      " * show: true — набор показывается на сайте, false — скрыт. titleKk / descKk — название и описание на казахском. */\n" +
      "window.SETS = [\n" + state.sets.map(function (s) { return "  " + JSON.stringify(cleanSet(s)); }).join(",\n") + "\n];\n";
  }
  function buildConfigJs() {
    var c = state.config, known = ["whatsapp", "currency", "shopName", "instagram", "city", "stores", "packaging", "pageSize"];
    var stores = JSON.stringify(c.stores || [], null, 2).replace(/\n/g, "\n  ");
    var out = "/* Настройки магазина. Обновляются из админки (/admin/) — можно править и вручную. */\n" +
      "window.SHOP_CONFIG = {\n" +
      "  // Номер WhatsApp в международном формате, только цифры (без +, пробелов и скобок)\n" +
      "  whatsapp: " + JSON.stringify(c.whatsapp || "") + ",\n" +
      "  // Валюта, которая показывается рядом с ценой\n" +
      "  currency: " + JSON.stringify(c.currency || "₸") + ",\n" +
      "  // Название магазина в сообщении\n" +
      "  shopName: " + JSON.stringify(c.shopName || "Abir Perfumes") + ",\n" +
      "  // Instagram (оставьте пустым, чтобы скрыть)\n" +
      "  instagram: " + JSON.stringify(c.instagram || "") + ",\n" +
      "  // Город для подвала сайта\n" +
      "  city: " + JSON.stringify(c.city || "") + ",\n" +
      "  // Магазины: название и адрес на двух языках, ссылка на 2GIS (пусто — кнопки 2GIS не будет)\n" +
      "  stores: " + stores + ",\n";
    if (c.packaging) {
      out += "  // Блок «Упаковка в наличии»: show — показывать ли, тексты на двух языках,\n" +
        "  // priceFrom — цена «от» (0 — не показывать), photos — фото вариантов упаковки\n" +
        "  packaging: " + JSON.stringify(c.packaging, null, 2).replace(/\n/g, "\n  ") + ",\n";
    }
    Object.keys(c).forEach(function (k) {
      if (known.indexOf(k) === -1) out += "  " + k + ": " + JSON.stringify(c[k]) + ",\n";
    });
    out += "  // Сколько товаров показывать за раз\n  pageSize: " + (c.pageSize || 24) + "\n};\n";
    return out;
  }

  // ---------- ароматы ----------
  function findProduct(id) { for (var i = 0; i < state.products.length; i++) if (state.products[i].id === id) return state.products[i]; return null; }
  function photoSrc(p) { return state.photos[p.id] || (p.photo ? "../" + p.photo : ""); }
  function thumbHTML(p) {
    var src = photoSrc(p);
    return '<span class="row__thumb">' + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : '<span class="mini-bottle"></span>') + "</span>";
  }

  var orderMode = false, movedId = null;
  function visibleProducts() {
    var q = $("#pSearch").value.trim().toLowerCase(), g = $("#pGender").value, f = $("#pFilter").value;
    return state.products.filter(function (p) {
      if (g && p.gender !== g) return false;
      if (f === "hit" && !p.hit) return false;
      if (f === "new" && !p.isNew) return false;
      if (f === "out" && p.inStock !== false) return false;
      if (f === "photo" && !photoSrc(p)) return false;
      if (f === "nophoto" && photoSrc(p)) return false;
      if (q && (p.brand + " " + p.name).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }
  function indexOfId(id) { for (var i = 0; i < state.products.length; i++) if (state.products[i].id === id) return i; return -1; }
  // поставить аромат на место pos (1…N) во всём каталоге
  function moveTo(id, pos) {
    var from = indexOfId(id); if (from < 0) return;
    var item = state.products.splice(from, 1)[0];
    pos = Math.max(1, Math.min(state.products.length + 1, pos | 0));
    state.products.splice(pos - 1, 0, item);
    movedId = id; markDirty("catalog");
  }
  // на одно место вверх/вниз среди видимых (с учётом фильтра)
  function moveStep(id, dir) {
    var vis = visibleProducts(), i = -1;
    for (var k = 0; k < vis.length; k++) if (vis[k].id === id) i = k;
    var j = i + dir; if (i < 0 || j < 0 || j >= vis.length) return;
    var a = indexOfId(id), b = indexOfId(vis[j].id), tmp = state.products[a];
    state.products[a] = state.products[b]; state.products[b] = tmp;
    movedId = id; markDirty("catalog");
  }
  function renderProducts() {
    var list = visibleProducts();
    if (orderMode) return renderOrder(list);
    $("#countProducts").textContent = "(" + state.products.length + ")";
    $("#pInfo").textContent = "Показано: " + list.length + " из " + state.products.length + ". Нажмите на аромат, чтобы изменить.";
    $("#pList").innerHTML = list.map(function (p) {
      var tags = (p.hit ? '<span class="tag tag--hit">Хит</span>' : "") +
        (p.isNew ? '<span class="tag tag--new">Новинка</span>' : "") +
        (p.inStock === false ? '<span class="tag tag--out">Нет распива</span>' : "") +
        (state.photos[p.id] ? '<span class="tag tag--edit">Новое фото</span>' : "");
      return '<button type="button" class="row" data-id="' + p.id + '">' + thumbHTML(p) +
        '<span class="row__main"><span class="row__brand">' + esc(p.brand) + "</span>" +
        '<span class="row__name">' + esc(p.name) + "</span>" +
        '<span class="row__meta">' + GENDER[p.gender] + "</span>" +
        (tags ? '<span class="tags">' + tags + "</span>" : "") + "</span>" +
        '<span class="row__price"><b>' + fmt(p.p5) + "</b>5 мл · " + fmt(p.p10) + "</span></button>";
    }).join("") || '<p class="muted">Ничего не найдено.</p>';
  }
  function renderOrder(list) {
    $("#countProducts").textContent = "(" + state.products.length + ")";
    $("#pInfo").textContent = "Показано: " + list.length + " из " + state.products.length + ". Номер — место аромата на сайте.";
    $("#pList").innerHTML = list.map(function (p, i) {
      return '<div class="row row--order' + (p.id === movedId ? " is-moved" : "") + '" data-oid="' + p.id + '">' +
        '<input class="pos" type="number" min="1" max="' + state.products.length + '" value="' + (indexOfId(p.id) + 1) + '" aria-label="Место" inputmode="numeric">' +
        thumbHTML(p) +
        '<span class="row__main"><span class="row__brand">' + esc(p.brand) + "</span>" +
        '<span class="row__name">' + esc(p.name) + "</span>" +
        '<span class="row__meta">' + GENDER[p.gender] + (p.hit ? " · Хит" : "") + (p.isNew ? " · Новинка" : "") + "</span></span>" +
        '<span class="order-btns">' +
          '<button type="button" data-mv="top" title="В начало"' + (i === 0 ? " disabled" : "") + ">⤒</button>" +
          '<button type="button" data-mv="up" title="Выше"' + (i === 0 ? " disabled" : "") + ">↑</button>" +
          '<button type="button" data-mv="bottom" title="В конец"' + (i === list.length - 1 ? " disabled" : "") + ">⤓</button>" +
          '<button type="button" data-mv="down" title="Ниже"' + (i === list.length - 1 ? " disabled" : "") + ">↓</button>" +
        "</span></div>";
    }).join("") || '<p class="muted">Ничего не найдено.</p>';
  }
  function afterMove(id) {
    renderProducts();
    var row = document.querySelector('[data-oid="' + id + '"]');
    if (row) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  $("#orderMode").addEventListener("click", function () {
    orderMode = !orderMode; movedId = null;
    this.setAttribute("aria-pressed", orderMode ? "true" : "false");
    $("#orderHint").hidden = !orderMode;
    $("#addProduct").hidden = orderMode;
    renderProducts();
  });
  ["#pSearch", "#pGender", "#pFilter"].forEach(function (s) { $(s).addEventListener("input", renderProducts); });
  $("#pList").addEventListener("click", function (e) {
    if (orderMode) {
      var b = e.target.closest("[data-mv]"); if (!b || b.disabled) return;
      var id = +b.closest("[data-oid]").dataset.oid, vis = visibleProducts(), mv = b.dataset.mv;
      if (mv === "up") moveStep(id, -1);
      else if (mv === "down") moveStep(id, 1);
      else if (mv === "top") moveTo(id, indexOfId(vis[0].id) + 1);
      else if (mv === "bottom") moveTo(id, indexOfId(vis[vis.length - 1].id) + 1);
      afterMove(id);
      return;
    }
    var r = e.target.closest("[data-id]"); if (r) openProduct(findProduct(+r.dataset.id));
  });
  $("#pList").addEventListener("change", function (e) {
    var inp = e.target.closest(".pos"); if (!inp || !orderMode) return;
    var id = +inp.closest("[data-oid]").dataset.oid;
    moveTo(id, num(inp.value));
    afterMove(id);
    toast("Аромат поставлен на место " + (indexOfId(id) + 1) + ".");
  });
  $("#addProduct").addEventListener("click", function () { openProduct(null); });

  var editing = null, editPhoto = null; // editPhoto: undefined — без изменений, "" — убрать, dataURL — новое
  function openProduct(p) {
    editing = p;
    editPhoto = undefined;
    $("#productDlgTitle").textContent = p ? "Изменить аромат" : "Новый аромат";
    $("#fBrand").value = p ? p.brand : "";
    $("#fName").value = p ? p.name : "";
    $("#fGender").value = p ? p.gender : "u";
    $("#fPos").value = p ? indexOfId(p.id) + 1 : "";
    $("#fPos").placeholder = p ? "" : "пусто — в конец своей группы";
    $("#fPos").max = state.products.length + (p ? 0 : 1);
    $("#fNotes").value = p ? (p.notes || "") : "";
    $("#fNotesKk").value = p ? (p.notesKk || "") : "";
    $("#fP5").value = p ? p.p5 : "";
    $("#fP10").value = p ? p.p10 : "";
    $("#fInStock").checked = p ? p.inStock !== false : true;
    $("#fFullMl").value = p ? (p.fullMl || 100) : 100;
    $("#fFullPrice").value = p ? (p.fullPrice || 0) : 0;
    $("#fHit").checked = !!(p && p.hit);
    $("#fNew").checked = !!(p && p.isNew);
    $("#productDelete").hidden = !p;
    $("#fPhoto").value = "";
    showError($("#productError"), "");
    renderPhotoPreview();
    $("#productDlg").showModal();
    $("#productDlg .dlg__body").scrollTop = 0;
  }
  function renderPhotoPreview() {
    var src = editPhoto !== undefined ? editPhoto : (editing ? photoSrc(editing) : "");
    $("#fPhotoPreview").innerHTML = src ? '<img src="' + esc(src) + '" alt="">' : '<span class="mini-bottle"></span>';
    $("#fPhotoRemove").hidden = !src;
  }
  $("#fPhoto").addEventListener("change", async function () {
    var file = this.files && this.files[0]; if (!file) return;
    try { editPhoto = await resizeImage(file, 900); renderPhotoPreview(); }
    catch (e) { toast("Не удалось открыть это фото. Попробуйте другое (JPG или PNG).", true); }
  });
  // новый аромат арабского бренда — тип «Арабский» выбирается сам
  $("#fBrand").addEventListener("input", function () {
    if (editing) return;
    if (ARAB_BRANDS.indexOf(this.value.trim().toLowerCase()) !== -1) $("#fGender").value = "a";
  });
  $("#fPhotoRemove").addEventListener("click", function () { editPhoto = ""; renderPhotoPreview(); });

  function resizeImage(file, max) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
        var c = document.createElement("canvas"); c.width = w; c.height = h;
        var ctx = c.getContext("2d");
        var png = /png|webp|gif/i.test(file.type);
        if (!png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); }
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(png ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.86));
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("bad image")); };
      img.src = url;
    });
  }

  $("#productForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("#productError");
    var data = {
      brand: $("#fBrand").value.trim(),
      name: $("#fName").value.trim(),
      gender: $("#fGender").value,
      notes: $("#fNotes").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean).join(", "),
      notesKk: $("#fNotesKk").value.split(",").map(function (s) { return s.trim(); }).filter(Boolean).join(", "),
      p5: num($("#fP5").value),
      p10: num($("#fP10").value),
      inStock: $("#fInStock").checked,
      fullMl: num($("#fFullMl").value) || 100,
      fullPrice: num($("#fFullPrice").value),
      hit: $("#fHit").checked,
      isNew: $("#fNew").checked
    };
    if (!data.brand || !data.name) return showError(err, "Укажите бренд и название.");
    if (!data.p5 || !data.p10) return showError(err, "Укажите цены за 5 мл и 10 мл.");
    var p = editing;
    if (!p) {
      p = { id: state.products.reduce(function (m, x) { return Math.max(m, x.id); }, 0) + 1 };
      // новый аромат — в конец своей группы (мужские / женские / унисекс)
      var lastIdx = -1;
      state.products.forEach(function (x, i) { if (x.gender === data.gender) lastIdx = i; });
      state.products.splice(lastIdx + 1, 0, p);
    }
    Object.keys(data).forEach(function (k) { p[k] = data[k]; });
    if (!p.notesKk) delete p.notesKk;
    delete p.arab;
    var wantPos = Math.min(num($("#fPos").value), state.products.length);
    if (wantPos && wantPos !== indexOfId(p.id) + 1) moveTo(p.id, wantPos);
    if (editPhoto === "") { delete p.photo; delete state.photos[p.id]; }
    else if (editPhoto) { state.photos[p.id] = editPhoto; }
    markDirty("catalog");
    $("#productDlg").close();
    renderProducts();
    toast((editing ? "Изменения сохранены" : "Аромат добавлен") + ". Нажмите «Опубликовать на сайте», когда закончите.");
  });

  $("#productDelete").addEventListener("click", function () {
    var p = editing; if (!p) return;
    var inSets = state.sets.filter(function (s) { return s.items.indexOf(p.id) !== -1; });
    var q = "Удалить «" + p.brand + " " + p.name + "» из каталога?" +
      (inSets.length ? "\nОн также будет убран из наборов: " + inSets.map(function (s) { return s.title; }).join(", ") + "." : "");
    if (!confirm(q)) return;
    state.products = state.products.filter(function (x) { return x !== p; });
    inSets.forEach(function (s) { s.items = s.items.filter(function (id) { return id !== p.id; }); });
    delete state.photos[p.id];
    markDirty("catalog");
    $("#productDlg").close();
    renderProducts(); renderSets();
    toast("Аромат удалён. Нажмите «Опубликовать на сайте».");
  });

  // ---------- наборы ----------
  function renderSets() {
    $("#countSets").textContent = "(" + state.sets.filter(function (s) { return s.show !== false; }).length + "/" + state.sets.length + ")";
    $("#sList").innerHTML = state.sets.map(function (s) {
      var names = s.items.map(function (id) { var p = findProduct(id); return p ? p.name : "—"; }).join(", ");
      return '<div class="row" data-set="' + esc(s.id) + '">' +
        '<span class="row__thumb"><span class="mini-bottle"></span></span>' +
        '<span class="row__main"><span class="row__name">' + esc(s.title) + "</span>" +
        '<span class="row__meta">' + s.items.length + " × " + (s.vol || 5) + " мл: " + esc(names) + "</span>" +
        '<span class="tags">' + (s.show !== false ? '<span class="tag tag--new">На сайте</span>' : '<span class="tag tag--off">Скрыт</span>') + "</span></span>" +
        '<span class="row__price"><b>' + fmt(s.price) + "</b>" + (s.oldPrice > s.price ? "<s>" + fmt(s.oldPrice) + "</s>" : "") + "</span></div>";
    }).join("") || '<p class="muted">Наборов пока нет.</p>';
  }
  $("#sList").addEventListener("click", function (e) {
    var r = e.target.closest("[data-set]"); if (!r) return;
    openSet(state.sets.filter(function (s) { return s.id === r.dataset.set; })[0]);
  });
  $("#addSet").addEventListener("click", function () { openSet(null); });

  var editingSet = null, setItems = [];
  function openSet(s) {
    editingSet = s;
    setItems = s ? s.items.slice() : [];
    $("#setDlgTitle").textContent = s ? "Изменить набор" : "Новый набор";
    $("#sShow").checked = s ? s.show !== false : true;
    $("#sTitle").value = s ? s.title : "";
    $("#sTitleKk").value = s ? (s.titleKk || "") : "";
    $("#sDesc").value = s ? (s.desc || "") : "";
    $("#sDescKk").value = s ? (s.descKk || "") : "";
    $("#sVol").value = String(s ? (s.vol || 5) : 5);
    $("#sPrice").value = s ? s.price : "";
    $("#sOldPrice").value = s && s.oldPrice ? s.oldPrice : "";
    $("#sAddSearch").value = "";
    $("#sAddResults").innerHTML = "";
    $("#setDelete").hidden = !s;
    showError($("#setError"), "");
    renderSetItems();
    $("#setDlg").showModal();
  }
  function renderSetItems() {
    $("#sItems").innerHTML = setItems.map(function (id, i) {
      var p = findProduct(id);
      return '<span class="chip">' + esc(p ? p.brand + " — " + p.name : "удалён") + '<button type="button" data-remove="' + i + '" aria-label="Убрать">×</button></span>';
    }).join("") || '<span class="muted small">Пока пусто — добавьте ароматы через поиск ниже.</span>';
  }
  $("#sItems").addEventListener("click", function (e) {
    var b = e.target.closest("[data-remove]"); if (!b) return;
    setItems.splice(+b.dataset.remove, 1); renderSetItems();
  });
  $("#sAddSearch").addEventListener("input", function () {
    var q = this.value.trim().toLowerCase();
    if (q.length < 2) { $("#sAddResults").innerHTML = ""; return; }
    var found = state.products.filter(function (p) {
      return setItems.indexOf(p.id) === -1 && (p.brand + " " + p.name).toLowerCase().indexOf(q) !== -1;
    }).slice(0, 8);
    $("#sAddResults").innerHTML = found.map(function (p) {
      return '<button type="button" data-add="' + p.id + '">+ ' + esc(p.brand + " — " + p.name) + "</button>";
    }).join("") || '<span class="muted small">Не найдено</span>';
  });
  $("#sAddResults").addEventListener("click", function (e) {
    var b = e.target.closest("[data-add]"); if (!b) return;
    setItems.push(+b.dataset.add);
    $("#sAddSearch").value = ""; $("#sAddResults").innerHTML = "";
    renderSetItems();
  });
  $("#sCalc").addEventListener("click", function () {
    var vol = +$("#sVol").value;
    var sum = setItems.reduce(function (t, id) { var p = findProduct(id); return t + (p ? (vol === 10 ? p.p10 : p.p5) : 0); }, 0);
    $("#sOldPrice").value = sum;
    if (!$("#sPrice").value) $("#sPrice").value = Math.round(sum * 0.85 / 100) * 100;
  });
  $("#setForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("#setError");
    if (!$("#sTitle").value.trim()) return showError(err, "Укажите название набора.");
    if (setItems.length < 2) return showError(err, "Добавьте в набор хотя бы 2 аромата.");
    if (!num($("#sPrice").value)) return showError(err, "Укажите цену набора.");
    var s = editingSet;
    if (!s) {
      var max = state.sets.reduce(function (m, x) { var n = parseInt(String(x.id).replace(/\D/g, ""), 10) || 0; return Math.max(m, n); }, 0);
      s = { id: "s" + (max + 1) };
      state.sets.push(s);
    }
    s.title = $("#sTitle").value.trim();
    s.titleKk = $("#sTitleKk").value.trim();
    s.desc = $("#sDesc").value.trim();
    s.descKk = $("#sDescKk").value.trim();
    s.vol = +$("#sVol").value;
    s.items = setItems.slice();
    s.price = num($("#sPrice").value);
    s.oldPrice = num($("#sOldPrice").value);
    s.show = $("#sShow").checked;
    markDirty("catalog");
    $("#setDlg").close();
    renderSets();
    toast("Набор сохранён. Нажмите «Опубликовать на сайте», когда закончите.");
  });
  $("#setDelete").addEventListener("click", function () {
    var s = editingSet; if (!s) return;
    if (!confirm("Удалить набор «" + s.title + "»? Можно вместо этого просто скрыть его (снять галочку «Показывать на сайте»).")) return;
    state.sets = state.sets.filter(function (x) { return x !== s; });
    markDirty("catalog");
    $("#setDlg").close();
    renderSets();
  });

  // закрытие диалогов
  $$("[data-close]").forEach(function (b) {
    b.addEventListener("click", function () { b.closest("dialog").close(); });
  });

  // ---------- упаковка ----------
  var PACK_DEFAULT = {
    show: true,
    title: { ru: "Упаковка в наличии", kk: "Қаптама бар" },
    text: {
      ru: "Красиво упакуем аромат или набор — готовый подарок к празднику. Варианты упаковки уточняйте в WhatsApp.",
      kk: "Хош иісті немесе жиынтықты әдемі қаптап береміз — мерекеге дайын сыйлық. Қаптама түрлерін WhatsApp-та нақтылаңыз."
    },
    priceFrom: 0, photos: []
  };
  function renderPackaging() {
    var pk = state.config.packaging || PACK_DEFAULT;
    $("#pkShow").checked = pk.show !== false;
    $("#pkTitle").value = (pk.title || {}).ru || "";
    $("#pkTitleKk").value = (pk.title || {}).kk || "";
    $("#pkText").value = (pk.text || {}).ru || "";
    $("#pkTextKk").value = (pk.text || {}).kk || "";
    $("#pkPrice").value = pk.priceFrom || 0;
    renderPackPhotos();
  }
  function renderPackPhotos() {
    $("#pkPhotos").innerHTML = state.packPhotos.map(function (src, i) {
      var isNew = /^data:/.test(src);
      return '<div class="pk-photo"><img src="' + esc(isNew ? src : "../" + src) + '" alt="">' +
        '<button type="button" data-pk-del="' + i + '" aria-label="Убрать фото">×</button>' +
        (isNew ? '<span class="tag tag--edit">Новое</span>' : "") + "</div>";
    }).join("") || '<span class="muted small">Фото пока нет.</span>';
    $("#pkAddLabel").hidden = state.packPhotos.length >= 6;
  }
  $("#pkPhotos").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pk-del]"); if (!b) return;
    state.packPhotos.splice(+b.dataset.pkDel, 1);
    ensurePackaging().photos = state.packPhotos.filter(function (x) { return !/^data:/.test(x); });
    markDirty("config"); renderPackPhotos();
  });
  $("#pkFile").addEventListener("change", async function () {
    var files = Array.prototype.slice.call(this.files || []);
    for (var i = 0; i < files.length && state.packPhotos.length < 6; i++) {
      try { state.packPhotos.push(await resizeImage(files[i], 1000)); }
      catch (e) { toast("Не удалось открыть одно из фото. Попробуйте JPG или PNG.", true); }
    }
    this.value = "";
    markDirty("config"); renderPackPhotos();
  });
  function ensurePackaging() {
    if (!state.config.packaging) state.config.packaging = JSON.parse(JSON.stringify(PACK_DEFAULT));
    return state.config.packaging;
  }
  $("#packForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var pk = ensurePackaging();
    pk.show = $("#pkShow").checked;
    pk.title = { ru: $("#pkTitle").value.trim(), kk: $("#pkTitleKk").value.trim() };
    pk.text = { ru: $("#pkText").value.trim(), kk: $("#pkTextKk").value.trim() };
    pk.priceFrom = num($("#pkPrice").value);
    markDirty("config");
    toast("Упаковка сохранена. Нажмите «Опубликовать на сайте».");
  });

  // ---------- настройки ----------
  function formatPhone(d) {
    d = String(d || "").replace(/\D/g, "");
    return d.length === 11 ? "+" + d[0] + " " + d.slice(1, 4) + " " + d.slice(4, 7) + " " + d.slice(7) : d;
  }
  var storesDraft = [];
  function renderSettings() {
    var c = state.config;
    $("#cfgWhatsapp").value = formatPhone(c.whatsapp);
    $("#cfgInstagram").value = c.instagram || "";
    storesDraft = JSON.parse(JSON.stringify(c.stores || []));
    renderStoresEdit();
  }
  function renderStoresEdit() {
    $("#storesEdit").innerHTML = storesDraft.map(function (st, i) {
      var n = st.name || {}, a = st.address || {};
      return '<div class="store-edit" data-i="' + i + '">' +
        '<div class="store-edit__head">Магазин ' + (i + 1) + '<button class="btn btn--danger btn--sm" type="button" data-del-store="' + i + '">Удалить</button></div>' +
        '<div class="grid2"><label>Название<input data-k="name.ru" value="' + esc(n.ru) + '"></label>' +
        '<label>Название на казахском<input data-k="name.kk" value="' + esc(n.kk) + '"></label></div>' +
        '<div class="grid2"><label>Адрес<input data-k="address.ru" value="' + esc(a.ru) + '"></label>' +
        '<label>Адрес на казахском<input data-k="address.kk" value="' + esc(a.kk) + '"></label></div>' +
        '<label>Ссылка на 2GIS (необязательно)<input data-k="gis" type="url" value="' + esc(st.gis) + '" placeholder="https://2gis.kz/aktobe/…"></label>' +
        "</div>";
    }).join("");
  }
  $("#storesEdit").addEventListener("input", function (e) {
    var inp = e.target.closest("[data-k]"); if (!inp) return;
    var st = storesDraft[+inp.closest("[data-i]").dataset.i], k = inp.dataset.k.split(".");
    if (k.length === 2) { st[k[0]] = st[k[0]] || {}; st[k[0]][k[1]] = inp.value; } else st[k[0]] = inp.value;
  });
  $("#storesEdit").addEventListener("click", function (e) {
    var b = e.target.closest("[data-del-store]"); if (!b) return;
    storesDraft.splice(+b.dataset.delStore, 1); renderStoresEdit();
  });
  $("#addStore").addEventListener("click", function () {
    storesDraft.push({ name: { ru: "", kk: "" }, address: { ru: "", kk: "" }, gis: "" }); renderStoresEdit();
  });
  $("#settingsForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var phone = $("#cfgWhatsapp").value.replace(/\D/g, "");
    if (phone.length === 11 && phone[0] === "8") phone = "7" + phone.slice(1);
    if (phone.length !== 11) { toast("Номер WhatsApp должен быть из 11 цифр, например +7 775 517 8434.", true); return; }
    state.config.whatsapp = phone;
    state.config.instagram = $("#cfgInstagram").value.trim().replace(/\?.*$/, "");
    state.config.stores = storesDraft.filter(function (st) { return (st.name && (st.name.ru || st.name.kk)) || (st.address && st.address.ru); })
      .map(function (st) { return { name: st.name || {}, address: st.address || {}, gis: (st.gis || "").trim() }; });
    markDirty("config");
    renderSettings();
    toast("Настройки сохранены. Нажмите «Опубликовать на сайте».");
  });

  $("#passForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var err = $("#passError"), login = $("#newLogin").value.trim(), pass = $("#newPass").value;
    showError(err, "");
    if (login.length < 3) return showError(err, "Логин — не короче 3 символов.");
    if (pass.length < 8) return showError(err, "Пароль — не короче 8 символов.");
    if (pass !== $("#newPass2").value) return showError(err, "Пароли не совпадают.");
    var btn = e.submitter || $("#passForm button[type=submit]");
    btn.disabled = true;
    try {
      var sealed = await sealToken(state.token, login, pass);
      var cur = await getFile(FILES.auth);
      state.authSha = await putFile(FILES.auth, textToB64(JSON.stringify(sealed, null, 2) + "\n"), "Админка: смена логина и пароля", cur && cur.sha);
      state.auth = sealed;
      $("#passForm").reset();
      toast("Логин и пароль изменены.");
    } catch (x) {
      showError(err, friendly(x));
    } finally {
      btn.disabled = false;
    }
  });

  if (!window.crypto || !crypto.subtle) {
    $("#loadingText").textContent = "Этот браузер слишком старый для админки. Откройте её в свежем Chrome или Safari.";
    return;
  }
  start();
})();
