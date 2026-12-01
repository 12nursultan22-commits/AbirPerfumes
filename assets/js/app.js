(function () {
  "use strict";

  var CFG = window.SHOP_CONFIG || {};
  var PRODUCTS = window.PRODUCTS || [];
  var SETS = window.SETS || [];
  var I18N = window.I18N || { ru: {}, kk: {} };
  var NOTES_KK = window.NOTES_KK || {};
  var CUR = CFG.currency || "₸";
  var PAGE = CFG.pageSize || 24;
  var SHOP = CFG.shopName || "Abir Perfumes";
  var LIQUID = { m: "#b9c3c7", w: "#e8c1b7", u: "#d9c7a3" };
  var byId = {};
  PRODUCTS.forEach(function (p) { byId[p.id] = p; });

  var $ = function (s) { return document.querySelector(s); };
  var fmt = function (n) { return n.toLocaleString("ru-RU").replace(/,/g, " ") + " " + CUR; };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var waLink = function (text) {
    return "https://wa.me/" + String(CFG.whatsapp || "").replace(/\D/g, "") + (text ? "?text=" + encodeURIComponent(text) : "");
  };

  // ---------- Язык ----------
  var lang = "ru";
  try { lang = localStorage.getItem("abir-lang") || ""; } catch (e) {}
  if (lang !== "ru" && lang !== "kk") {
    lang = /^kk/i.test(navigator.language || "") ? "kk" : "ru";
  }
  // строка для текущего языка; если перевода нет — русская
  function t(key) {
    var v = I18N[lang] && I18N[lang][key];
    return v !== undefined ? v : I18N.ru[key];
  }
  function hello() { return t("hello").replace("{shop}", SHOP); }
  function notes(p) {
    if (lang !== "kk") return p.notes || "";
    if (p.notesKk) return p.notesKk;
    return (p.notes || "").split(", ").map(function (n) { return NOTES_KK[n] || n; }).join(", ");
  }
  // название и описание набора: поля titleKk / descKk из админки, иначе словарь i18n.js
  function setInfo(s) {
    if (lang !== "kk") return { title: s.title, desc: s.desc || "" };
    var tr = (I18N.kk.sets && I18N.kk.sets[s.id]) || [];
    return { title: s.titleKk || tr[0] || s.title, desc: s.descKk || tr[1] || s.desc || "" };
  }

  // запоминаем русский текст страницы, чтобы вернуться к нему
  var staticEls = document.querySelectorAll("[data-i18n]");
  staticEls.forEach(function (el) { el.dataset.ru = el.innerHTML; });
  var phEls = document.querySelectorAll("[data-i18n-ph]");
  phEls.forEach(function (el) { el.dataset.ruPh = el.getAttribute("placeholder"); });
  var ariaEls = document.querySelectorAll("[data-i18n-aria]");
  ariaEls.forEach(function (el) { el.dataset.ruAria = el.getAttribute("aria-label"); });

  function applyStatic() {
    document.documentElement.lang = lang;
    staticEls.forEach(function (el) {
      var v = lang === "kk" ? I18N.kk[el.dataset.i18n] : null;
      el.innerHTML = v || el.dataset.ru;
    });
    phEls.forEach(function (el) {
      var v = lang === "kk" ? I18N.kk[el.dataset.i18nPh] : null;
      el.setAttribute("placeholder", v || el.dataset.ruPh);
    });
    ariaEls.forEach(function (el) {
      var v = lang === "kk" ? I18N.kk[el.dataset.i18nAria] : null;
      el.setAttribute("aria-label", v || el.dataset.ruAria);
    });
    document.querySelectorAll("[data-lang]").forEach(function (b) {
      b.classList.toggle("is-active", b.dataset.lang === lang);
      b.setAttribute("aria-pressed", b.dataset.lang === lang ? "true" : "false");
    });
    var h = hello();
    $("#waFloat").href = waLink(h);
    $("#waAsk").href = waLink(h + t("msgAsk"));
    $("#customSet").href = waLink(h + t("msgCustomSet"));
    $("#packAsk").href = waLink(h + t("msgPack"));
    var phone = String(CFG.whatsapp || "").replace(/\D/g, "");
    var phoneText = phone.length === 11 ? "+" + phone[0] + " " + phone.slice(1, 4) + " " + phone.slice(4, 7) + " " + phone.slice(7, 9) + " " + phone.slice(9) : "+" + phone;
    var links = '<a class="flink" href="' + waLink(h) + '" target="_blank" rel="noopener">' + ICON.wa + "<span>WhatsApp<small>" + phoneText + "</small></span></a>";
    if (CFG.instagram) links += '<a class="flink" href="' + esc(CFG.instagram) + '" target="_blank" rel="noopener">' + ICON.insta +
      "<span>Instagram<small>@" + esc(instaName()) + "</small></span></a>";
    $("#footerLinks").innerHTML = links;
    var insta = $("#aboutInsta");
    if (CFG.instagram) { insta.href = CFG.instagram; $("#aboutInstaText").textContent = t("instaText") + " · @" + instaName(); }
    else insta.hidden = true;
    renderStores();
    renderPack();
    ["m", "w", "u"].forEach(function (g) {
      var n = PRODUCTS.filter(function (p) { return p.gender === g; }).length;
      $("#count" + g.toUpperCase()).textContent = n + t("aromasCount");
    });
  }

  // ---------- Магазины ----------
  var ICON = {
    wa: '<svg viewBox="0 0 32 32" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3Zm0 23.7c-2 0-4-.5-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.7 10.7 0 1 1 16 26.7Z"/></svg>',
    insta: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>',
    pin: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>'
  };
  function instaName() {
    var m = String(CFG.instagram || "").match(/instagram\.com\/([^/?#]+)/);
    return m ? m[1] : "";
  }
  function tr(v) { return v && typeof v === "object" ? (v[lang] || v.ru) : (v || ""); }
  function renderStores() {
    var stores = CFG.stores || [];
    var city = lang === "kk" ? "Ақтөбе" : (CFG.city || "");
    $("#stores").innerHTML = stores.map(function (st) {
      return '<div class="store">' + ICON.pin +
        '<div class="store__text"><b>' + esc(tr(st.name)) + "</b><span>" + esc(tr(st.address)) + (city ? ", " + esc(city) : "") + "</span></div>" +
        (st.gis ? '<a class="btn btn--gis" href="' + esc(st.gis) + '" target="_blank" rel="noopener">' + t("open2gis") + "</a>" : "") +
        "</div>";
    }).join("");
    $("#footerStores").innerHTML = stores.map(function (st) {
      var inner = ICON.pin + "<span>" + esc(tr(st.name)) + "<small>" + esc(tr(st.address)) + "</small></span>";
      return st.gis
        ? '<a class="flink" href="' + esc(st.gis) + '" target="_blank" rel="noopener">' + inner + "</a>"
        : '<div class="flink">' + inner + "</div>";
    }).join("");
  }

  // ---------- Упаковка (настраивается в админке) ----------
  var packPhoto = 0;
  function renderPack() {
    var pk = CFG.packaging; if (!pk) return;
    var pack = $("#pack"), extras = $("#pay");
    pack.hidden = pk.show === false;
    if (extras) extras.classList.toggle("extras--no-pack", pk.show === false);
    if (pk.title && tr(pk.title)) $("#packTitle").textContent = tr(pk.title);
    if (pk.text && tr(pk.text)) $("#packText").textContent = tr(pk.text);
    var price = $("#packPrice");
    price.hidden = !pk.priceFrom;
    if (pk.priceFrom) price.textContent = t("packPriceFrom").replace("{price}", fmt(pk.priceFrom));
    var photos = pk.photos || [], media = $("#packMedia");
    if (!photos.length) return;
    if (packPhoto >= photos.length) packPhoto = 0;
    media.innerHTML = '<img class="pack__photo" src="' + esc(photos[packPhoto]) + '" alt="' + esc(tr(pk.title) || "") + '">' +
      (photos.length > 1 ? '<div class="pack__thumbs">' + photos.map(function (src, i) {
        return '<button type="button" class="' + (i === packPhoto ? "is-active" : "") + '" data-pack-photo="' + i + '" aria-label="Фото ' + (i + 1) + '">' +
          '<img src="' + esc(src) + '" alt="" loading="lazy"></button>';
      }).join("") + "</div>" : "");
    media.classList.add("pack__media--photo");
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pack-photo]"); if (!b) return;
    packPhoto = +b.dataset.packPhoto; renderPack();
  });

  function setLang(l) {
    if (l === lang) return;
    lang = l;
    try { localStorage.setItem("abir-lang", l); } catch (e) {}
    renderAll();
  }
  document.querySelectorAll("[data-lang]").forEach(function (b) {
    b.addEventListener("click", function () { setLang(b.dataset.lang); });
  });

  // ---------- Анимация логотипа при входе ----------
  (function intro() {
    var el = document.getElementById("intro"), body = document.body;
    var seen = false;
    try { seen = sessionStorage.getItem("abir-intro") === "1"; } catch (e) {}
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    function done() {
      if (!el || el.classList.contains("is-done")) return;
      el.classList.add("is-done"); body.classList.remove("is-loading");
      try { sessionStorage.setItem("abir-intro", "1"); } catch (e) {}
      setTimeout(function () { el.remove(); }, 900);
    }
    if (!el) return;
    if (seen || reduce) { el.remove(); body.classList.remove("is-loading"); return; }
    document.documentElement.style.setProperty("--hero-delay", "2.6s");
    el.addEventListener("click", done);
    setTimeout(done, 2900);
  })();

  $("#year").textContent = new Date().getFullYear();
  // «200+»: число ароматов, округлённое вниз до сотни
  $("#statTotal").textContent = (PRODUCTS.length >= 100 ? Math.floor(PRODUCTS.length / 100) * 100 : PRODUCTS.length) + "+";
  var brands = Array.from(new Set(PRODUCTS.map(function (p) { return p.brand; }))).sort(function (a, b) { return a.localeCompare(b); });
  $("#brandSelect").insertAdjacentHTML("beforeend", brands.map(function (b) {
    return '<option value="' + esc(b) + '">' + esc(b) + "</option>";
  }).join(""));

  // ---------- Карточка товара ----------
  var cardUI = {}; // id -> {vol, qty}
  function ui(id) { return cardUI[id] || (cardUI[id] = { vol: 5, qty: 1 }); }
  function total(p, u) { return (u.vol === 10 ? p.p10 : p.p5) * u.qty; }
  function gname(p) { return t("gender")[p.gender]; }

  function orderText(p, u) {
    return hello() + "\n" + t("msgOrder") + "\n" +
      p.brand + " — " + p.name + " (" + gname(p).toLowerCase() + ")\n" +
      t("volume") + ": " + u.vol + " " + t("ml") + "\n" +
      t("qty") + ": " + u.qty + "\n" +
      t("sum") + ": " + fmt(total(p, u));
  }
  function fullPriceText(p) { return p.fullPrice ? fmt(p.fullPrice) : t("priceOnRequest"); }
  function preorderText(p) {
    return hello() + "\n" + t("msgPre") + "\n" +
      p.brand + " — " + p.name + " (" + gname(p).toLowerCase() + ")\n" +
      t("volume") + ": " + (p.fullMl || 100) + " " + t("ml") + "\n" +
      t("price") + ": " + fullPriceText(p);
  }

  function cardHTML(p) {
    var u = ui(p.id), ml = " " + t("ml");
    var flags = (p.hit ? '<span class="flag flag--hit">' + t("hit") + "</span>" : "") +
      (p.isNew ? '<span class="flag flag--new">' + t("isNew") + "</span>" : "");
    var stockBadge = p.inStock ? '<span class="badge badge--in">' + t("inStock") + "</span>" : '<span class="badge badge--out">' + t("outStock") + "</span>";
    var sum = fmt(total(p, u));
    return '<article class="card" data-id="' + p.id + '" data-g="' + p.gender + '">' +
      '<div class="card__visual">' +
        '<div class="card__badges"><span class="badge">' + gname(p) + "</span>" + stockBadge + "</div>" +
        (p.photo
          ? '<img class="card__photo" src="' + esc(p.photo) + '" alt="' + esc(p.brand + " " + p.name) + '" loading="lazy">'
          : '<div class="bottle" style="--liquid:' + LIQUID[p.gender] + '"><div class="bottle__cap"></div><div class="bottle__neck"></div>' +
            '<div class="bottle__body"><span class="bottle__label">' + esc(p.brand.split(" ")[0]) + "</span></div></div>") +
        (flags ? '<div class="card__flags">' + flags + "</div>" : "") +
      "</div>" +
      '<div class="card__brand">' + esc(p.brand) + "</div>" +
      '<h3 class="card__name">' + esc(p.name) + "</h3>" +
      '<p class="card__notes">' + esc(notes(p)) + "</p>" +
      '<div class="vol">' +
        '<button type="button" data-vol="5" class="' + (u.vol === 5 ? "is-active" : "") + '"><span>5' + ml + "</span><b>" + fmt(p.p5) + "</b></button>" +
        '<button type="button" data-vol="10" class="' + (u.vol === 10 ? "is-active" : "") + '"><span>10' + ml + "</span><b>" + fmt(p.p10) + "</b></button>" +
      "</div>" +
      '<div class="qty"><button type="button" data-q="-1" aria-label="' + t("less") + '">−</button><span>' + u.qty +
      '</span><button type="button" data-q="1" aria-label="' + t("more") + '">+</button></div>' +
      '<div class="card__order">' +
        (p.inStock
          ? '<a class="btn btn--dark" data-order target="_blank" rel="noopener" href="' + esc(waLink(orderText(p, u))) + '">' + t("order") + ' · <span data-sum>' + sum + "</span></a>"
          : '<span class="btn btn--disabled">' + t("noDecant") + "</span>") +
      "</div>" +
      '<div class="full">' +
        '<div class="full__info"><span>' + t("fullBottle") + " " + (p.fullMl || 100) + ml + "</span><b>" + fullPriceText(p) + "</b></div>" +
        '<a class="btn btn--pre" target="_blank" rel="noopener" href="' + esc(waLink(preorderText(p))) + '">' + t("preorder") + "</a>" +
      "</div></article>";
  }

  // одна и та же карточка может быть в «Хитах», «Новинках» и в каталоге — обновляем все копии
  function syncCards(id) {
    var p = byId[id], u = ui(id), sum = fmt(total(p, u));
    document.querySelectorAll('.card[data-id="' + id + '"]').forEach(function (c) {
      c.querySelectorAll("[data-vol]").forEach(function (b) { b.classList.toggle("is-active", +b.dataset.vol === u.vol); });
      c.querySelector(".qty span").textContent = u.qty;
      c.querySelectorAll("[data-sum]").forEach(function (s) { s.textContent = sum; });
      var o = c.querySelector("[data-order]"); if (o) o.href = waLink(orderText(p, u));
    });
  }

  document.addEventListener("click", function (e) {
    var card = e.target.closest(".card"); if (!card) return;
    var id = +card.dataset.id, u = ui(id);
    var v = e.target.closest("[data-vol]"), q = e.target.closest("[data-q]");
    if (v) u.vol = +v.dataset.vol;
    else if (q) u.qty = Math.max(1, Math.min(20, u.qty + +q.dataset.q));
    else return;
    syncCards(id);
  });

  // ---------- Фильтрация каталога ----------
  var state = { gender: "all", q: "", brand: "", sort: "default", shown: PAGE };

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = PRODUCTS.filter(function (p) {
      if (state.gender === "hit") { if (!p.hit) return false; }
      else if (state.gender === "new") { if (!p.isNew) return false; }
      else if (state.gender === "arab") { if (!p.arab) return false; }
      else if (state.gender !== "all" && p.gender !== state.gender) return false;
      if (state.brand && p.brand !== state.brand) return false;
      if (q) {
        var kk = (p.notesKk || "") + " " + (p.notes || "").split(", ").map(function (n) { return NOTES_KK[n] || ""; }).join(" ");
        if ((p.brand + " " + p.name + " " + p.notes + " " + kk).toLowerCase().indexOf(q) === -1) return false;
      }
      return true;
    });
    if (state.sort === "price-asc") list.sort(function (a, b) { return a.p5 - b.p5 || a.id - b.id; });
    if (state.sort === "price-desc") list.sort(function (a, b) { return b.p5 - a.p5 || a.id - b.id; });
    if (state.sort === "name") list.sort(function (a, b) { return (a.brand + a.name).localeCompare(b.brand + b.name); });
    return list;
  }

  function render() {
    var list = filtered();
    $("#grid").innerHTML = list.slice(0, state.shown).map(cardHTML).join("");
    $("#empty").hidden = list.length > 0;
    $("#moreBtn").parentElement.hidden = list.length <= state.shown;
    $("#resultInfo").textContent = t("found") + list.length;
  }
  function resetPage() { state.shown = PAGE; render(); }

  function setGender(g) {
    state.gender = g;
    document.querySelectorAll("#genderTabs .tab").forEach(function (tab) {
      tab.classList.toggle("is-active", tab.dataset.gender === g);
    });
    resetPage();
  }

  $("#genderTabs").addEventListener("click", function (e) {
    var tab = e.target.closest(".tab"); if (tab) setGender(tab.dataset.gender);
  });
  document.querySelectorAll("[data-nav-gender]").forEach(function (el) {
    el.addEventListener("click", function (e) {
      e.preventDefault();
      setGender(el.dataset.navGender);
      $("#catalog").scrollIntoView({ behavior: "smooth" });
    });
  });
  var timer;
  $("#search").addEventListener("input", function (e) {
    clearTimeout(timer);
    timer = setTimeout(function () { state.q = e.target.value; resetPage(); }, 150);
  });
  $("#brandSelect").addEventListener("change", function (e) { state.brand = e.target.value; resetPage(); });
  $("#sortSelect").addEventListener("change", function (e) { state.sort = e.target.value; resetPage(); });
  $("#moreBtn").addEventListener("click", function () { state.shown += PAGE; render(); });

  // ---------- Хиты и Новинки ----------
  function renderRows() {
    $("#hitsRow").innerHTML = PRODUCTS.filter(function (p) { return p.hit; }).map(cardHTML).join("");
    $("#newRow").innerHTML = PRODUCTS.filter(function (p) { return p.isNew; }).map(cardHTML).join("");
  }
  document.querySelectorAll(".row-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      var row = document.getElementById(b.dataset.row);
      row.scrollBy({ left: +b.dataset.dir * row.clientWidth * 0.75, behavior: "smooth" });
    });
  });

  // ---------- Сет-наборы ----------
  var LIQ = ["#c9935f", "#e8c1b7", "#b9c3c7", "#d9b98a", "#a8754a"];
  function setText(s) {
    return hello() + "\n" + t("msgSet").replace("{title}", setInfo(s).title) + "\n" +
      s.items.map(function (id) { var p = byId[id]; return "— " + p.brand + " " + p.name + ", " + s.vol + " " + t("ml"); }).join("\n") +
      "\n" + t("setPrice") + ": " + fmt(s.price);
  }
  function setHTML(s) {
    var info = setInfo(s), ml = " " + t("ml");
    var bottles = s.items.map(function (id, i) {
      return '<div class="bottle" style="--liquid2:' + LIQ[i % LIQ.length] + '"><div class="bottle__cap"></div><div class="bottle__neck"></div><div class="bottle__body"></div></div>';
    }).join("");
    var inStock = s.items.every(function (id) { return byId[id].inStock; });
    var save = s.oldPrice > s.price ? '<span class="set__save">−' + Math.round((1 - s.price / s.oldPrice) * 100) + "%</span>" : "";
    return '<article class="set" data-set="' + s.id + '">' + save +
      '<div class="set__box">' + bottles + "</div>" +
      '<div class="set__count">' + s.items.length + " × " + s.vol + ml + "</div>" +
      "<h3>" + esc(info.title) + "</h3>" +
      '<p class="set__desc">' + esc(info.desc) + "</p>" +
      '<ul class="set__list">' + s.items.map(function (id) {
        var p = byId[id]; return "<li><span>" + esc(p.brand + " — " + p.name) + "</span><span>" + s.vol + ml + "</span></li>";
      }).join("") + "</ul>" +
      '<div class="set__price"><b>' + fmt(s.price) + "</b>" + (s.oldPrice > s.price ? "<s>" + fmt(s.oldPrice) + "</s>" : "") + "</div>" +
      '<div class="card__order">' +
        (inStock
          ? '<a class="btn btn--dark" target="_blank" rel="noopener" href="' + esc(waLink(setText(s))) + '">' + t("order") + " · " + fmt(s.price) + "</a>"
          : '<span class="btn btn--disabled">' + t("setOut") + "</span>") +
      "</div></article>";
  }
  function renderSets() {
    var visible = SETS.filter(function (s) {
      return s.show !== false && s.items.every(function (id) { return byId[id]; });
    });
    $("#setsGrid").innerHTML = visible.map(setHTML).join("");
    $("#setsGrid").classList.toggle("sets__grid--single", visible.length === 1);
    $("#sets").hidden = visible.length === 0;
  }

  function renderAll() {
    applyStatic();
    renderRows();
    renderSets();
    render();
  }
  renderAll();
})();
