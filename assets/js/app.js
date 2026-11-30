(function () {
  "use strict";

  var CFG = window.SHOP_CONFIG || {};
  var PRODUCTS = window.PRODUCTS || [];
  var CUR = CFG.currency || "₸";
  var PAGE = CFG.pageSize || 24;
  var GENDER = { m: "Мужской", w: "Женский", u: "Унисекс" };
  var LIQUID = { m: "#b9c3c7", w: "#e8c1b7", u: "#d9c7a3" };
  var SETS = window.SETS || [];
  var byId = {}, setById = {};
  PRODUCTS.forEach(function (p) { byId[p.id] = p; });
  SETS.forEach(function (s) { setById[s.id] = s; });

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

  // ---------- Состояние ----------
  var state = { gender: "all", q: "", brand: "", stock: "", sort: "default", shown: PAGE };
  var cardUI = {}; // id -> {vol, qty}
  var cart = load();

  function load() {
    try { return JSON.parse(localStorage.getItem("abir-cart")) || []; } catch (e) { return []; }
  }
  function save() {
    try { localStorage.setItem("abir-cart", JSON.stringify(cart)); } catch (e) {}
  }

  // ---------- Инициализация ----------
  $("#year").textContent = new Date().getFullYear();
  $("#statTotal").textContent = PRODUCTS.length;
  ["m", "w", "u"].forEach(function (g) {
    var n = PRODUCTS.filter(function (p) { return p.gender === g; }).length;
    $("#count" + g.toUpperCase()).textContent = n + " ароматов";
  });
  var brands = Array.from(new Set(PRODUCTS.map(function (p) { return p.brand; }))).sort(function (a, b) { return a.localeCompare(b); });
  $("#brandSelect").insertAdjacentHTML("beforeend", brands.map(function (b) {
    return '<option value="' + esc(b) + '">' + esc(b) + "</option>";
  }).join(""));

  var hello = "Здравствуйте! Пишу с сайта " + (CFG.shopName || "Abir Perfumes") + ".";
  $("#waFloat").href = waLink(hello);
  $("#customSet").href = waLink(hello + " Хочу собрать свой набор из ароматов: ");
  $("#waAsk").href = waLink(hello + " Хочу уточнить наличие / предзаказ аромата: ");
  var links = '<a href="' + waLink(hello) + '" target="_blank" rel="noopener">WhatsApp</a>';
  if (CFG.instagram) links += '<a href="' + esc(CFG.instagram) + '" target="_blank" rel="noopener">Instagram</a>';
  if (CFG.city) links += "<span>" + esc(CFG.city) + "</span>";
  $("#footerLinks").innerHTML = links;

  // ---------- Фильтрация ----------
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = PRODUCTS.filter(function (p) {
      if (state.gender !== "all" && p.gender !== state.gender) return false;
      if (state.brand && p.brand !== state.brand) return false;
      if (state.stock === "in" && !p.inStock) return false;
      if (state.stock === "pre" && p.inStock) return false;
      if (q && (p.brand + " " + p.name + " " + p.notes).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    if (state.sort === "price-asc") list.sort(function (a, b) { return a.p5 - b.p5 || a.id - b.id; });
    if (state.sort === "price-desc") list.sort(function (a, b) { return b.p5 - a.p5 || a.id - b.id; });
    if (state.sort === "name") list.sort(function (a, b) { return (a.brand + a.name).localeCompare(b.brand + b.name); });
    return list;
  }

  function cardHTML(p) {
    var ui = cardUI[p.id] || (cardUI[p.id] = { vol: 5, qty: 1 });
    var flags = (p.hit ? '<span class="flag flag--hit">Хит</span>' : "") + (p.isNew ? '<span class="flag flag--new">Новинка</span>' : "");
    var stockBadge = p.inStock ? '<span class="badge badge--in">В наличии</span>' : '<span class="badge badge--pre">Предзаказ</span>';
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
        '<button type="button" data-vol="5" class="' + (ui.vol === 5 ? "is-active" : "") + '"><span>5 мл</span><b>' + fmt(p.p5) + "</b></button>" +
        '<button type="button" data-vol="10" class="' + (ui.vol === 10 ? "is-active" : "") + '"><span>10 мл</span><b>' + fmt(p.p10) + "</b></button>" +
      "</div>" +
      '<div class="card__actions">' +
        '<div class="qty"><button type="button" data-q="-1" aria-label="Меньше">−</button><span>' + ui.qty + '</span><button type="button" data-q="1" aria-label="Больше">+</button></div>' +
        (p.inStock
          ? '<button type="button" class="btn btn--dark" data-add>В корзину</button>'
          : '<button type="button" class="btn btn--pre" data-add>Предзаказ</button>') +
      "</div></article>";
  }

  function render() {
    var list = filtered();
    var part = list.slice(0, state.shown);
    $("#grid").innerHTML = part.map(cardHTML).join("");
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

  // ---------- События каталога ----------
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
  $("#stockSelect").addEventListener("change", function (e) { state.stock = e.target.value; resetPage(); });
  $("#sortSelect").addEventListener("change", function (e) { state.sort = e.target.value; resetPage(); });
  $("#moreBtn").addEventListener("click", function () { state.shown += PAGE; render(); });

  document.addEventListener("click", function (e) {
    var card = e.target.closest(".card"); if (!card) return;
    var id = +card.dataset.id, ui = cardUI[id], p = byId[id];
    var v = e.target.closest("[data-vol]");
    var q = e.target.closest("[data-q]");
    if (v) {
      ui.vol = +v.dataset.vol;
      syncCards(id);
    } else if (q) {
      ui.qty = Math.max(1, Math.min(20, ui.qty + +q.dataset.q));
      syncCards(id);
    } else if (e.target.closest("[data-add]")) {
      addToCart(p, ui.vol, ui.qty);
      ui.qty = 1; syncCards(id);
    }
  });

  // одна и та же карточка может быть в «Хитах», «Новинках» и в каталоге — синхронизируем
  function syncCards(id) {
    var ui = cardUI[id];
    document.querySelectorAll('.card[data-id="' + id + '"]').forEach(function (c) {
      c.querySelectorAll("[data-vol]").forEach(function (b) { b.classList.toggle("is-active", +b.dataset.vol === ui.vol); });
      c.querySelector(".qty span").textContent = ui.qty;
    });
  }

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
  function setHTML(s) {
    var bottles = s.items.map(function (id, i) {
      return '<div class="bottle" style="--liquid2:' + LIQ[i % LIQ.length] + '"><div class="bottle__cap"></div><div class="bottle__neck"></div><div class="bottle__body"></div></div>';
    }).join("");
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
      '<button type="button" class="btn btn--dark btn--block" data-add-set>В корзину</button></article>';
  }
  $("#setsGrid").innerHTML = SETS.map(setHTML).join("");
  $("#setsGrid").addEventListener("click", function (e) {
    var b = e.target.closest("[data-add-set]"); if (!b) return;
    var s = setById[b.closest(".set").dataset.set];
    var item = cart.find(function (i) { return i.set === s.id; });
    if (item) item.qty += 1; else cart.push({ set: s.id, qty: 1 });
    save(); renderCart(); bump();
    toast("Добавлен набор «" + s.title + "»");
  });

  // ---------- Корзина ----------
  function bump() { var btn = $("#cartOpen"); btn.classList.remove("bump"); void btn.offsetWidth; btn.classList.add("bump"); }
  function addToCart(p, vol, qty) {
    var item = cart.find(function (i) { return i.id === p.id && i.vol === vol; });
    if (item) item.qty += qty; else cart.push({ id: p.id, vol: vol, qty: qty });
    save(); renderCart(); bump();
    toast((p.inStock ? "Добавлено: " : "Предзаказ: ") + p.brand + " " + p.name + ", " + vol + " мл × " + qty);
  }

  function price(i) {
    if (i.set) return setById[i.set].price * i.qty;
    var p = byId[i.id]; return (i.vol === 10 ? p.p10 : p.p5) * i.qty;
  }
  function isPre(i) {
    if (i.set) return setById[i.set].items.some(function (id) { return byId[id] && !byId[id].inStock; });
    return !byId[i.id].inStock;
  }

  function renderCart() {
    cart = cart.filter(function (i) { return i.set ? setById[i.set] : byId[i.id]; });
    var count = cart.reduce(function (s, i) { return s + i.qty; }, 0);
    var total = cart.reduce(function (s, i) { return s + price(i); }, 0);
    $("#cartCount").textContent = count;
    $("#cartEmpty").hidden = cart.length > 0;
    $("#orderForm").hidden = cart.length === 0;
    $("#cartTotal").textContent = fmt(total);
    $("#preNote").hidden = !cart.some(isPre);
    $("#cartItems").innerHTML = cart.map(function (i, idx) {
      if (i.set) {
        var s = setById[i.set];
        var meta = "Набор " + s.items.length + " × " + s.vol + " мл: " + s.items.map(function (id) { return byId[id] ? byId[id].name : ""; }).join(", ");
        return '<div class="citem" data-idx="' + idx + '">' +
          '<div><div class="citem__title">Набор «' + esc(s.title) + "»</div>" +
          '<div class="citem__meta">' + esc(meta) + (isPre(i) ? ' · <span class="badge badge--pre">Предзаказ</span>' : "") + "</div></div>" +
          '<div class="citem__price">' + fmt(price(i)) + "</div>" +
          '<div class="citem__ctrl"><div class="qty"><button type="button" data-cq="-1">−</button><span>' + i.qty +
          '</span><button type="button" data-cq="1">+</button></div></div>' +
          '<div style="text-align:right"><button type="button" class="link-btn" data-remove>Удалить</button></div></div>';
      }
      var p = byId[i.id];
      return '<div class="citem" data-idx="' + idx + '">' +
        '<div><div class="citem__title">' + esc(p.brand) + " — " + esc(p.name) + "</div>" +
        '<div class="citem__meta">' + i.vol + " мл · " + GENDER[p.gender] +
        (p.inStock ? "" : ' · <span class="badge badge--pre">Предзаказ</span>') + "</div></div>" +
        '<div class="citem__price">' + fmt(price(i)) + "</div>" +
        '<div class="citem__ctrl"><div class="qty"><button type="button" data-cq="-1">−</button><span>' + i.qty +
        '</span><button type="button" data-cq="1">+</button></div></div>' +
        '<div style="text-align:right"><button type="button" class="link-btn" data-remove>Удалить</button></div>' +
        "</div>";
    }).join("");
  }

  $("#cartItems").addEventListener("click", function (e) {
    var row = e.target.closest(".citem"); if (!row) return;
    var idx = +row.dataset.idx, cq = e.target.closest("[data-cq]");
    if (cq) {
      cart[idx].qty += +cq.dataset.cq;
      if (cart[idx].qty < 1) cart.splice(idx, 1);
    } else if (e.target.closest("[data-remove]")) {
      cart.splice(idx, 1);
    } else return;
    save(); renderCart();
  });
  $("#cartClear").addEventListener("click", function () {
    if (confirm("Очистить корзину?")) { cart = []; save(); renderCart(); }
  });

  function openCart() {
    $("#drawer").classList.add("is-open"); $("#drawer").setAttribute("aria-hidden", "false");
    $("#overlay").hidden = false; document.body.style.overflow = "hidden";
  }
  function closeCart() {
    $("#drawer").classList.remove("is-open"); $("#drawer").setAttribute("aria-hidden", "true");
    $("#overlay").hidden = true; document.body.style.overflow = "";
  }
  $("#cartOpen").addEventListener("click", openCart);
  $("#cartClose").addEventListener("click", closeCart);
  $("#overlay").addEventListener("click", closeCart);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeCart(); });

  // ---------- Оформление в WhatsApp ----------
  function line(i, n) {
    if (i.set) {
      var s = setById[i.set];
      return n + ". Набор «" + s.title + "» (" + s.items.map(function (id) { return byId[id].brand + " " + byId[id].name; }).join(", ") +
        "; по " + s.vol + " мл) × " + i.qty + " = " + fmt(price(i));
    }
    var p = byId[i.id];
    return n + ". " + p.brand + " — " + p.name + " (" + GENDER[p.gender].toLowerCase() + "), " +
      i.vol + " мл × " + i.qty + " = " + fmt(price(i));
  }

  $("#orderForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = new FormData(e.target);
    var inStock = cart.filter(function (i) { return !isPre(i); });
    var pre = cart.filter(isPre);
    var total = cart.reduce(function (s, i) { return s + price(i); }, 0);
    var msg = ["Здравствуйте! Новый заказ с сайта " + (CFG.shopName || "Abir Perfumes") + ":", ""];
    if (inStock.length) {
      msg.push("🛍 В наличии:");
      inStock.forEach(function (i, n) { msg.push(line(i, n + 1)); });
      msg.push("");
    }
    if (pre.length) {
      msg.push("⏳ Предзаказ:");
      pre.forEach(function (i, n) { msg.push(line(i, n + 1)); });
      msg.push("");
    }
    msg.push("Итого: " + fmt(total), "");
    msg.push("Имя: " + f.get("name"));
    msg.push("Телефон: " + f.get("phone"));
    msg.push("Получение: " + f.get("delivery"));
    if (f.get("address")) msg.push("Адрес: " + f.get("address"));
    if (f.get("comment")) msg.push("Комментарий: " + f.get("comment"));
    window.open(waLink(msg.join("\n")), "_blank");
  });

  // ---------- Уведомления ----------
  var tt;
  function toast(text) {
    var t = $("#toast"); t.textContent = text; t.classList.add("is-show");
    clearTimeout(tt); tt = setTimeout(function () { t.classList.remove("is-show"); }, 2200);
  }

  render();
  renderCart();
})();
