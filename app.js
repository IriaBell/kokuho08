(function () {
  "use strict";
  var S = window.KOKUHO_SETTINGS;
  var Calc = window.KokuhoCalc;
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  var MAX_MEMBERS = 10;

  // 料率の更新ページから「確認」で開いたときは、入力中の料率を使う
  if (/[?&]preview=1/.test(location.search)) {
    try {
      var p = JSON.parse(localStorage.getItem("kokuhoPreview"));
      if (p && p.categories) {
        S = p;
        var bar = document.createElement("div");
        bar.className = "notice";
        bar.style.cssText = "margin:0;border-radius:0;text-align:center;font-weight:bold";
        bar.textContent = "確認用の表示です（料率の更新ページで入力した料率で計算しています。まだ公開されていません）";
        document.body.insertBefore(bar, document.body.firstChild);
      }
    } catch (e) { /* 読めなければ通常の料率を使う */ }
  }

  var FY = Calc.fiscalYearOf(S);
  var MONTHS = Calc.MONTHS; // 4,5,…,12,1,2,3

  function yen(n) { return Number(n).toLocaleString("ja-JP") + "円"; }
  function wareki(y) {
    if (y >= 2019) return "令和" + (y === 2019 ? "元" : y - 2018) + "年";
    if (y >= 1989) return "平成" + (y === 1989 ? "元" : y - 1988) + "年";
    return y + "年";
  }
  // 年度の中の月の番号（0=4月）→「10月」「令和9年1月」
  function monthLabel(k) { return MONTHS[((k % 12) + 12) % 12] + "月"; }
  function monthLabelLong(k) {
    var y = FY + Math.floor((k + 3) / 12);
    return wareki(y) + monthLabel(k);
  }

  // 「1,234」「１２３４」「300万」などを数値にする
  function toHalf(t) {
    return String(t).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  }
  function parseYen(text) {
    if (!text) return 0;
    var t = toHalf(text).replace(/[,，、\s円]/g, "").replace(/．/g, ".");
    var man = /万$/.test(t);
    t = t.replace(/万$/, "");
    var v = parseFloat(t);
    if (!isFinite(v) || v < 0) return NaN;
    return Math.round(man ? v * 10000 : v);
  }

  // ---- 画面に年度などを表示 ----
  $$("[data-fy]").forEach(function (el) { el.textContent = S.fiscalYearLabel; });
  $$("[data-income-year]").forEach(function (el) { el.textContent = S.incomeYearLabel; });
  $$("[data-updated]").forEach(function (el) { el.textContent = S.updatedAt; });
  $$("[data-contact]").forEach(function (el) { el.textContent = S.contact; });
  $$("[data-source]").forEach(function (el) { el.href = S.sourceUrl; });
  document.title = "鈴鹿市 国民健康保険料 試算（" + S.fiscalYearLabel + "）";

  // ---- 生年月日 ----
  var ERA_START = { T: 1911, S: 1925, H: 1988, R: 2018, AD: 0 };
  function readBirth(card) {
    var era = $("[name=era]", card).value;
    var yText = toHalf($("[name=by]", card).value.trim());
    var m = +$("[name=bm]", card).value, d = +$("[name=bd]", card).value;
    if (!era && !yText && !m && !d) return { empty: true };
    var n = /^\d{1,4}$/.test(yText) ? +yText : NaN;
    if (!era || !n || !m || !d) return { error: true };
    var y = era === "AD" ? n : ERA_START[era] + n;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1 || y < 1900) return { error: true };
    return { y: y, m: m, d: d, iso: y + "-" + m + "-" + d };
  }
  function ageOn(b, y, m, d) {
    var a = y - b.y;
    if (m < b.m || (m === b.m && d < b.d)) a -= 1;
    return a;
  }

  // ---- 人の入力欄 ----
  var list = $("#members");
  var tpl = $("#member-template");

  function fillSelect(sel, items, placeholder) {
    sel.innerHTML = "";
    if (placeholder) {
      var o0 = document.createElement("option"); o0.value = ""; o0.textContent = placeholder; sel.appendChild(o0);
    }
    items.forEach(function (it) {
      var o = document.createElement("option");
      o.value = it[0]; o.textContent = it[1];
      sel.appendChild(o);
    });
  }

  function monthItems(from, to, long) {
    var out = [];
    for (var k = from; k <= to; k++) out.push([k, long ? monthLabelLong(k) : monthLabel(k)]);
    return out;
  }

  function setupCard(card) {
    var range = function (a, b) { var r = []; for (var i = a; i <= b; i++) r.push([i, String(i)]); return r; };
    fillSelect($("[name=bm]", card), range(1, 12), "−");
    fillSelect($("[name=bd]", card), range(1, 31), "−");
    fillSelect($("[name=joinMonth]", card), monthItems(1, 11, false));
    fillSelect($("[name=leaveMonth]", card), monthItems(1, 11, false));
    fillSelect($("[name=unempFrom]", card),
      [["prev", "前年度（" + wareki(FY - 1).replace("年", "") + "年度）中"]].concat(monthItems(0, 11, false)));
    // 年度に影響する出産月：多胎で3か月前から6か月 → 年度の2か月前〜年度の3か月後
    fillSelect($("[name=periMonth]", card), monthItems(-2, 14, true));
    $("[name=periMonth]", card).value = "0";
  }

  function updateCard(card) {
    var kind = $("[name=kind]", card).value;
    card.dataset.kind = kind;
    $(".birth", card).classList.toggle("hidden", kind === "tokutei");
    $(".extras", card).classList.toggle("hidden", kind === "tokutei");
    $$(".only-kokuho", card).forEach(function (el) { el.classList.toggle("hidden", kind !== "kokuho"); });
    // チェックした項目だけ、月の欄を出す
    [["join", "joinMonth"], ["leave", "leaveMonth"], ["unemployed", "unempFrom"], ["perinatal", "periMonth"]].forEach(function (pair) {
      var on = $("[name=" + pair[0] + "]", card).checked;
      $("[name=" + pair[1] + "]", card).closest(".sub-field").classList.toggle("hidden", !on);
      if (pair[0] === "perinatal") $("[name=multiple]", card).closest(".sub-field").classList.toggle("hidden", !on);
    });
    var n = $$(".opt:not(.hidden) > .check input:checked", card).length;
    $(".extras-count", card).textContent = n ? "（" + n + "件）" : "";

    // 年齢の表示
    var out = $(".age-out", card);
    var b = readBirth(card);
    if (b.empty) { out.textContent = ""; return; }
    if (b.error) { out.textContent = "元号・年・月・日をすべて入れてください"; return; }
    var age = ageOn(b, FY, 4, 1);
    out.textContent = wareki(FY) + "4月1日時点で " + age + "歳";
  }

  function renumber() {
    var cards = $$(".member", list);
    cards.forEach(function (c, i) {
      $(".member-title", c).textContent = (i + 1) + "人目";
      $(".remove", c).classList.toggle("hidden", cards.length === 1);
    });
    var hasTokutei = cards.some(function (c) { return $("[name=kind]", c).value === "tokutei"; });
    var kokuhoCount = cards.filter(function (c) { return $("[name=kind]", c).value === "kokuho"; }).length;
    $("#tokutei-box").classList.toggle("hidden", !(hasTokutei && kokuhoCount === 1));
    var add = $("#add-member");
    add.disabled = cards.length >= MAX_MEMBERS;
    add.lastChild.textContent = cards.length >= MAX_MEMBERS ? " 10人まで入力できます" : " 人を追加する";
  }

  function addMember() {
    var card = tpl.content.firstElementChild.cloneNode(true);
    setupCard(card);
    card.addEventListener("change", function () { updateCard(card); renumber(); });
    card.addEventListener("input", function (e) { if (e.target.name === "by") updateCard(card); });
    $(".remove", card).addEventListener("click", function () {
      card.remove(); renumber();
      var first = $(".member select", list); if (first) first.focus();
    });
    $$(".yen input", card).forEach(function (inp) {
      inp.addEventListener("blur", function () {
        var v = parseYen(inp.value);
        if (inp.value !== "" && !isNaN(v)) inp.value = v.toLocaleString("ja-JP");
      });
    });
    list.appendChild(card);
    updateCard(card);
    renumber();
    return card;
  }

  $("#add-member").addEventListener("click", function () {
    if ($$(".member", list).length >= MAX_MEMBERS) return;
    var card = addMember();
    $("select", card).focus();
  });
  $("#reset").addEventListener("click", function () {
    if (!confirm("入力した内容をすべて消しますか？")) return;
    list.innerHTML = "";
    addMember();
    $("#result").classList.add("hidden");
    $("#error").textContent = "";
  });
  $("#print").addEventListener("click", function () { window.print(); });
  // 印刷するときは、閉じている「くわしい内容」も開いて印刷する
  var openedForPrint = [];
  window.addEventListener("beforeprint", function () {
    openedForPrint = $$("#result details:not([open])");
    openedForPrint.forEach(function (d) { d.open = true; });
  });
  window.addEventListener("afterprint", function () {
    openedForPrint.forEach(function (d) { d.open = false; });
    openedForPrint = [];
  });

  // ---- 計算 ----
  function readMembers() {
    var errors = [];
    var members = $$(".member", list).map(function (card, i) {
      var who = (i + 1) + "人目";
      function num(name, label) {
        var v = parseYen($("[name=" + name + "]", card).value);
        if (isNaN(v)) errors.push(who + "の「" + label + "」は数字で入力してください。");
        return v || 0;
      }
      var kind = $("[name=kind]", card).value;
      var m = {
        kind: kind,
        wage: num("wage", "給与の収入"),
        pension: num("pension", "公的年金の収入"),
        other: num("other", "その他の所得")
      };
      if (kind === "tokutei") {
        m.age = "old";
        return m;
      }
      var b = readBirth(card);
      if (b.empty) errors.push(who + "の生年月日を入力してください。");
      else if (b.error) errors.push(who + "の生年月日が正しくありません。元号・年・月・日を確かめてください。");
      else if (b.y * 10000 + b.m * 100 + b.d > (FY + 1) * 10000 + 331) errors.push(who + "の生年月日が年度の終わりより後になっています。");
      else m.birth = b.iso;

      var checked = function (n) { return $("[name=" + n + "]", card).checked; };
      var val = function (n) { return $("[name=" + n + "]", card).value; };
      if (kind === "kokuho") {
        if (checked("join")) m.joinMonth = +val("joinMonth");
        if (checked("leave")) m.leaveMonth = +val("leaveMonth");
        if (m.joinMonth != null && m.leaveMonth != null && m.leaveMonth <= m.joinMonth) {
          errors.push(who + "の「ぬける月」は「加入した月」より後の月にしてください。");
        }
        if (checked("perinatal")) m.perinatal = { month: +val("periMonth"), multiple: checked("multiple") };
      }
      if (checked("unemployed")) {
        m.unemployed = true;
        m.unemployedFrom = val("unempFrom") === "prev" ? 0 : +val("unempFrom");
      }
      return m;
    });
    return { members: members, errors: errors };
  }

  function cell(tr, text) {
    var td = document.createElement("td");
    td.textContent = text;
    tr.appendChild(td);
    return td;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function span(a, b) { return a === b ? monthLabel(a) : monthLabel(a) + "〜" + monthLabel(b); }

  $("#calc").addEventListener("click", function () {
    var input = readMembers();
    var err = $("#error");
    if (input.errors.length) { err.textContent = input.errors.join(" "); $("#result").classList.add("hidden"); return; }
    var r = Calc.calculate(S, { members: input.members, tokuteiPeriod: $("#tokutei-period").value });
    if (r.error) { err.textContent = r.error; $("#result").classList.add("hidden"); return; }
    err.textContent = "";

    $("#annual").textContent = yen(r.annual);
    $("#annual2").textContent = yen(r.annual);
    $("#per-installment").textContent =
      r.installments.count + "回に分けて納めます（月平均 約" + yen(r.monthlyAverage) + "）";

    // 軽減の判子
    var tag = $("#reduction-tag");
    tag.innerHTML = "";
    if (r.reduction.cut) {
      var st = el("span", "stamp press");
      st.setAttribute("role", "img");
      st.setAttribute("aria-label", "均等割・平等割が" + r.reduction.cut + "割軽減されます");
      st.innerHTML = "<span>" + r.reduction.cut + "割<br>軽減</span>";
      tag.appendChild(st);
      var cap = el("span", "caption", "均等割・平等割");
      cap.setAttribute("aria-hidden", "true");
      tag.appendChild(cap);
    } else {
      tag.appendChild(el("p", "no-reduction", "所得による軽減はありません"));
    }
    if (r.tokuteiNote) tag.appendChild(el("span", "sub", r.tokuteiNote));

    // 納期ごとの金額
    var inst = $("#installments");
    inst.innerHTML = "";
    inst.style.setProperty("--n", r.installments.count);
    r.installments.months.forEach(function (mon, i) {
      var box = el("div", "inst");
      var amt = i === 0 ? r.installments.first : r.installments.rest;
      box.innerHTML = "<b>第" + (i + 1) + "期<i>" + mon + "月</i></b><span>" +
        Number(amt).toLocaleString("ja-JP") + "<small>円</small></span>";
      inst.appendChild(box);
    });
    var partial = r.periods.some(function (p) { return p.kind === "kokuho" && p.insuredMonths > 0 && p.insuredMonths < 12; });
    $("#installment-note").textContent = partial
      ? "年度の途中で加入・脱退がある場合、実際の納期と1回あたりの金額は納入通知書でご確認ください。"
      : "納期限は各月の末日（12月は25日）です。";

    // 区分ごとの内訳
    var body = $("#breakdown");
    body.innerHTML = "";
    var labels = ["所得割", "均等割", "平等割"];
    r.categories.forEach(function (c) {
      var tr = document.createElement("tr");
      var name = cell(tr, c.name);
      if (c.applies && c.months < 12) name.appendChild(el("span", "months-tag", c.months + "か月分"));
      var parts = c.applies
        ? [yen(c.incomePart), yen(c.perPersonPart + c.adultPart), yen(c.householdPart)]
        : ["−", "−", "−"];
      parts.forEach(function (v, i) {
        var td = cell(tr, v);
        td.className = "part";
        td.setAttribute("data-label", labels[i]);
      });
      if (!c.applies) {
        tr.className = "off";
        cell(tr, "対象外");
      } else {
        var td = cell(tr, yen(c.total));
        if (c.capped) {
          td.appendChild(el("span", "cap", c.months < 12
            ? "上限額（年 " + yen(c.cap) + " の" + c.months + "か月分）に達しています"
            : "上限額 " + yen(c.cap) + " に達しています"));
        }
      }
      body.appendChild(tr);
    });

    // 1人ずつの加入期間
    var ol = $("#periods");
    ol.innerHTML = "";
    r.periods.forEach(function (p) {
      var li = el("li");
      li.appendChild(el("b", null, (p.index + 1) + "人目"));
      var lines = [];
      if (p.kind === "head") lines.push("国保に加入していない世帯主（軽減の判定に所得を含めます）");
      else if (p.kind === "tokutei") lines.push("後期高齢者医療（軽減の判定と平等割の軽減に含めます）");
      else {
        if (p.insuredMonths === 0) lines.push("この年度に国保に加入している月はありません");
        else if (p.insuredMonths === 12) lines.push("4月〜3月の12か月加入");
        else lines.push(span(p.insuredFrom, p.insuredUntil) + "の" + p.insuredMonths + "か月加入");
        if (p.movesToOld != null) lines.push(monthLabel(p.movesToOld) + "から75歳で後期高齢者医療に移ります");
        if (p.insuredMonths > 0 && p.kaigoFrom <= p.kaigoUntil) {
          var km = p.kaigoUntil - p.kaigoFrom + 1;
          lines.push(km === p.insuredMonths ? "介護分がかかります" : "介護分は" + span(p.kaigoFrom, p.kaigoUntil) + "の" + km + "か月");
        }
        if (p.preschool) lines.push("未就学児のため均等割が半分");
        else if (p.child) lines.push("18歳までのため子ども分の均等割がかかりません");
        if (p.perinatal && p.perinatal.from <= p.perinatal.until) {
          lines.push("産前産後の軽減：" + span(p.perinatal.from, p.perinatal.until) + "は所得割・均等割がかかりません");
        }
      }
      if (p.unemployedFrom != null) {
        lines.push("非自発的失業の軽減：" + (p.unemployedFrom === 0 ? "1年間" : monthLabel(p.unemployedFrom) + "から") + "給与所得を3割で計算");
      }
      li.appendChild(el("span", null, lines.join("。")));
      ol.appendChild(li);
    });

    // 月ごとの保険料
    var mon = $("#months");
    mon.innerHTML = "";
    r.monthly.forEach(function (v, k) {
      var d = el("div", "mon" + (v ? "" : " zero"));
      d.innerHTML = "<b>" + monthLabel(k) + "</b><span>" + (v ? Number(v).toLocaleString("ja-JP") + "<small>円</small>" : "−") + "</span>";
      mon.appendChild(d);
    });

    // 軽減の判定
    var d = $("#reduction-detail");
    var L = r.reduction.limits;
    d.innerHTML = "";
    var ul = el("ul");
    d.appendChild(ul);
    [
      "判定する時点：" + (r.reduction.month === 0 ? "年度の初め（4月1日）" : monthLabel(r.reduction.month) + "（世帯が国保に加入した月）"),
      "判定に使う世帯の所得合計：" + yen(r.reduction.judgeTotal) + "（65歳以上の方の年金所得からは15万円を差し引いています）",
      "判定に数える人数（国保の方＋後期高齢者医療に移った方）：" + r.reduction.count + "人",
      "給与・年金を受け取っている方の人数：" + r.reduction.earners + "人",
      "7割軽減になる所得：" + yen(L.seven) + " 以下",
      "5割軽減になる所得：" + yen(L.five) + " 以下",
      "2割軽減になる所得：" + yen(L.two) + " 以下"
    ].forEach(function (line) { ul.appendChild(el("li", null, line)); });

    var res = $("#result");
    res.classList.remove("hidden");
    var smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    res.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    res.focus({ preventScroll: true });
  });

  addMember();
})();
