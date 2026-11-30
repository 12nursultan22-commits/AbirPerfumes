(function () {
  "use strict";

  var CFG = window.SHOP_CONFIG || {};
  var PRODUCTS = window.PRODUCTS || [];
  var SETS = window.SETS || [];
  var CUR = CFG.currency || "₸";
  var PAGE = CFG.pageSize || 24;
  var SHOP = CFG.shopName || "Abir Perfumes";
  var GENDER = { m: "Мужской", w: "Женский", u: "Унисекс" };
  var LIQUID = { m: "#b9c3c7", w: "#e8c1b7", u: "#d9c7a3" };
  var byId = {}, setById = {};
  PRODUCTS.forEach(function (p) { byId[p.id] = p; });
  SETS.forEach(function (s) { setById[s.id] = s; });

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
  var hello = "Здравствуйте! Пишу с сайта " + SHOP + ".";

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

  // ---------- Ссылки WhatsApp ----------
  $("#year").textContent = new Date().getFullYear();
  $("#statTotal").textContent = PRODUCTS.length;
  $("#headerOrder").href = waLink(hello + " Хочу сделать заказ: ");
  $("#waFloat").href = waLink(hello);
  $("#waAsk").href = waLink(hello + " Хочу уточнить наличие / предзаказ аромата: ");
  $("#customSet").href = waLink(hello + " Хочу собрать свой набор из ароматов: ");
  var links = '<a href="' + waLink(hello) + '" target="_blank" rel="noopener">WhatsApp</a>';
  if (CFG.instagram) links += '<a href="' + esc(CFG.instagram) + '" target="_blank" rel="noopener">Instagram</a>';
  if (CFG.city) links += "<span>" + esc(CFG.city) + "</span>";
  $("#footerLinks").innerHTML = links;

  ["m", "w", "u"].forEach(function (g) {
    var n = PRODUCTS.filter(function (p) { return p.gender === g; }).length;
    $("#count" + g.toUpperCase()).textContent = n + " ароматов";
  });
  var brands = Array.from(new Set(PRODUCTS.map(function (p) { return p.brand; }))).sort(function (a, b) { return a.localeCompare(b); });
  $("#brandSelect").insertAdjacentHTML("beforeend", brands.map(function (b) {
    return '<option value="' + esc(b) + '">' + esc(b) + "</option>";
  }).join(""));

  // ---------- Карточка товара ----------
  var cardUI = {}; // id -> {vol, qty}
  function ui(id) { return cardUI[id] || (cardUI[id] = { vol: 5, qty: 1 }); }
  function total(p, u) { return (u.vol === 10 ? p.p10 : p.p5) * u.qty; }

  function orderText(p, u) {
    return hello + "\nХочу заказать (распив):\n" +
      p.brand + " — " + p.name + " (" + GENDER[p.gender].toLowerCase() + ")\n" +
      "Объём: " + u.vol + " мл\n" +
      "Количество: " + u.qty + "\n" +
      "Сумма: " + fmt(total(p, u));
  }
  function fullPriceText(p) { return p.fullPrice ? fmt(p.fullPrice) : "цена по запросу"; }
  function preorderText(p) {
    return hello + "\nХочу оформить ПРЕДЗАКАЗ полного флакона:\n" +
      p.brand + " — " + p.name + " (" + GENDER[p.gender].toLowerCase() + ")\n" +
      "Объём: " + (p.fullMl || 100) + " мл\n" +
      "Цена: " + fullPriceText(p);
  }

  function cardHTML(p) {
    var u = ui(p.id);
    var flags = (p.hit ? '<span class="flag flag--hit">Хит</span>' : "") + (p.isNew ? '<span class="flag flag--new">Новинка</span>' : "");
    var stockBadge = p.inStock ? '<span class="badge badge--in">В наличии</span>' : '<span class="badge badge--out">Нет в наличии</span>';
    var sum = fmt(total(p, u));
    return '<article class="card" data-id="' + p.id + '" data-g="' + p.gender + '">' +
      '<div class="card__visual">' +
        '<div class="card__badges"><span class="badge">' + GENDER[p.gender] + "</span>" + stockBadge + "</div>" +
        '<div class="bottle" style="--liquid:' + LIQUID[p.gender] + '"><div class="bottle__cap"></div><div class="bottle__neck"></div>' +
        '<div class="bottle__body"><span class="bottle__label">' + esc(p.brand.split(" ")[0]) + "</span></div></div>" +
        (flags ? '<div class="card__flags">' + flags + "</div>" : "") +
      "</div>" +
      '<div class="card__brand">' + esc(p.brand) + "</div>" +
      '<h3 class="card__name">' + esc(p.name) + "</h3>" +
      '<p class="card__notes">' + esc(p.notes) + "</p>" +
      '<div class="vol">' +
        '<button type="button" data-vol="5" class="' + (u.vol === 5 ? "is-active" : "") + '"><span>5 мл</span><b>' + fmt(p.p5) + "</b></button>" +
        '<button type="button" data-vol="10" class="' + (u.vol === 10 ? "is-active" : "") + '"><span>10 мл</span><b>' + fmt(p.p10) + "</b></button>" +
      "</div>" +
      '<div class="qty"><button type="button" data-q="-1" aria-label="Меньше">−</button><span>' + u.qty + '</span><button type="button" data-q="1" aria-label="Больше">+</button></div>' +
      '<div class="card__order">' +
        (p.inStock
          ? '<a class="btn btn--dark" data-order target="_blank" rel="noopener" href="' + esc(waLink(orderText(p, u))) + '">Заказать · <span data-sum>' + sum + "</span></a>"
          : '<span class="btn btn--disabled">Распива нет в наличии</span>') +
      "</div>" +
      '<div class="full">' +
        '<div class="full__info"><span>Полный флакон ' + (p.fullMl || 100) + ' мл</span><b>' + fullPriceText(p) + "</b></div>" +
        '<a class="btn btn--pre" target="_blank" rel="noopener" href="' + esc(waLink(preorderText(p))) + '">Предзаказ</a>' +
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
      if (state.gender !== "all" && p.gender !== state.gender) return false;
      if (state.brand && p.brand !== state.brand) return false;
      if (q && (p.brand + " " + p.name + " " + p.notes).toLowerCase().indexOf(q) === -1) return false;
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
    $("#resultInfo").textContent = "Найдено: " + list.length;
  }
  function resetPage() { state.shown = PAGE; render(); }

  function setGender(g) {
    state.gender = g;
    document.querySelectorAll("#genderTabs .tab").forEach(function (t) {
      t.classList.toggle("is-active", t.dataset.gender === g);
    });
    resetPage();
  }

  $("#genderTabs").addEventListener("click", function (e) {
    var t = e.target.closest(".tab"); if (t) setGender(t.dataset.gender);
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
  $("#hitsRow").innerHTML = PRODUCTS.filter(function (p) { return p.hit; }).map(cardHTML).join("");
  $("#newRow").innerHTML = PRODUCTS.filter(function (p) { return p.isNew; }).map(cardHTML).join("");
  document.querySelectorAll(".row-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      var row = document.getElementById(b.dataset.row);
      row.scrollBy({ left: +b.dataset.dir * row.clientWidth * 0.75, behavior: "smooth" });
    });
  });

  // ---------- Сет-наборы ----------
  var LIQ = ["#c9935f", "#e8c1b7", "#b9c3c7", "#d9b98a", "#a8754a"];
  function setText(s) {
    return hello + "\nХочу заказать набор «" + s.title + "»:\n" +
      s.items.map(function (id) { var p = byId[id]; return "— " + p.brand + " " + p.name + ", " + s.vol + " мл"; }).join("\n") +
      "\nЦена набора: " + fmt(s.price);
  }
  function setHTML(s) {
    var bottles = s.items.map(function (id, i) {
      return '<div class="bottle" style="--liquid2:' + LIQ[i % LIQ.length] + '"><div class="bottle__cap"></div><div class="bottle__neck"></div><div class="bottle__body"></div></div>';
    }).join("");
    var inStock = s.items.every(function (id) { return byId[id] && byId[id].inStock; });
    var save = s.oldPrice > s.price ? '<span class="set__save">−' + Math.round((1 - s.price / s.oldPrice) * 100) + "%</span>" : "";
    return '<article class="set" data-set="' + s.id + '">' + save +
      '<div class="set__box">' + bottles + "</div>" +
      '<div class="set__count">' + s.items.length + " × " + s.vol + " мл</div>" +
      "<h3>" + esc(s.title) + "</h3>" +
      '<p class="set__desc">' + esc(s.desc) + "</p>" +
      '<ul class="set__list">' + s.items.map(function (id) {
        var p = byId[id]; return p ? "<li><span>" + esc(p.brand + " — " + p.name) + "</span><span>" + s.vol + " мл</span></li>" : "";
      }).join("") + "</ul>" +
      '<div class="set__price"><b>' + fmt(s.price) + "</b>" + (s.oldPrice > s.price ? "<s>" + fmt(s.oldPrice) + "</s>" : "") + "</div>" +
      '<div class="card__order">' +
        (inStock
          ? '<a class="btn btn--dark" target="_blank" rel="noopener" href="' + esc(waLink(setText(s))) + '">Заказать · ' + fmt(s.price) + "</a>"
          : '<span class="btn btn--disabled">Временно нет в наличии</span>') +
      "</div></article>";
  }
  $("#setsGrid").innerHTML = SETS.filter(function (s) {
    return s.items.every(function (id) { return byId[id]; });
  }).map(setHTML).join("");

  render();
})();
