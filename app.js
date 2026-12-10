(function () {
  "use strict";
  var S = window.KOKUHO_SETTINGS;
  var Calc = window.KokuhoCalc;
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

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

  var AGE_BY_KIND = {
    kokuho: ["adult", "kaigo", "senior", "under18", "preschool"],
    head: ["adult", "kaigo", "senior", "old"],
    tokutei: ["old"]
  };

  function yen(n) { return Number(n).toLocaleString("ja-JP") + "円"; }

  // 「1,234」「１２３４」「300万」などを数値にする
  function parseYen(text) {
    if (!text) return 0;
    var t = String(text).replace(/[０-９]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    }).replace(/[,，、\s円]/g, "").replace(/．/g, ".");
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

  // ---- 人の入力欄 ----
  var list = $("#members");
  var tpl = $("#member-template");

  function fillAges(card, keep) {
    var kind = $("[name=kind]", card).value;
    var sel = $("[name=age]", card);
    var prev = keep ? sel.value : null;
    sel.innerHTML = "";
    AGE_BY_KIND[kind].forEach(function (a) {
      var o = document.createElement("option");
      o.value = a; o.textContent = Calc.AGE_LABELS[a];
      sel.appendChild(o);
    });
    if (prev && AGE_BY_KIND[kind].indexOf(prev) >= 0) sel.value = prev;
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
  }

  function addMember() {
    var card = tpl.content.firstElementChild.cloneNode(true);
    fillAges(card, false);
    $("[name=kind]", card).addEventListener("change", function () { fillAges(card, true); renumber(); });
    $(".remove", card).addEventListener("click", function () { card.remove(); renumber(); });
    $$("input[type=text]", card).forEach(function (inp) {
      inp.addEventListener("blur", function () {
        var v = parseYen(inp.value);
        if (inp.value !== "" && !isNaN(v)) inp.value = v.toLocaleString("ja-JP");
      });
    });
    list.appendChild(card);
    renumber();
    return card;
  }

  $("#add-member").addEventListener("click", function () {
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

  // ---- 計算 ----
  function readMembers() {
    var errors = [];
    var members = $$(".member", list).map(function (card, i) {
      function num(name, label) {
        var v = parseYen($("[name=" + name + "]", card).value);
        if (isNaN(v)) errors.push((i + 1) + "人目の「" + label + "」は数字で入力してください。");
        return v || 0;
      }
      return {
        kind: $("[name=kind]", card).value,
        age: $("[name=age]", card).value,
        wage: num("wage", "給与の収入"),
        pension: num("pension", "公的年金の収入"),
        other: num("other", "その他の所得"),
        unemployed: $("[name=unemployed]", card).checked
      };
    });
    return { members: members, errors: errors };
  }

  function cell(tr, text) {
    var td = document.createElement("td");
    td.textContent = text;
    tr.appendChild(td);
    return td;
  }

  $("#calc").addEventListener("click", function () {
    var input = readMembers();
    var err = $("#error");
    if (input.errors.length) { err.textContent = input.errors.join(" "); return; }
    var r = Calc.calculate(S, { members: input.members, tokuteiPeriod: $("#tokutei-period").value });
    if (r.error) { err.textContent = r.error; $("#result").classList.add("hidden"); return; }
    err.textContent = "";

    $("#annual").textContent = yen(r.annual);
    $("#annual2").textContent = yen(r.annual);
    $("#per-installment").textContent =
      "年" + r.installments.count + "回払い：第1期 " + yen(r.installments.first) +
      "、第2期以降 " + yen(r.installments.rest) + "（月平均 約" + yen(r.monthlyAverage) + "）";

    var tag = $("#reduction-tag");
    tag.innerHTML = "";
    var t = document.createElement("span");
    t.className = "tag" + (r.reduction.cut ? "" : " warn");
    t.textContent = r.reduction.cut ? "均等割・平等割が" + r.reduction.cut + "割軽減されます" : "所得による軽減はありません";
    tag.appendChild(t);
    if (r.tokuteiNote) {
      var t2 = document.createElement("span");
      t2.className = "tag"; t2.style.marginLeft = "8px"; t2.textContent = r.tokuteiNote;
      tag.appendChild(t2);
    }

    var body = $("#breakdown");
    body.innerHTML = "";
    r.categories.forEach(function (c) {
      var tr = document.createElement("tr");
      cell(tr, c.name);
      if (!c.applies) {
        cell(tr, "−"); cell(tr, "−"); cell(tr, "−"); cell(tr, "対象外");
      } else {
        cell(tr, yen(c.incomePart));
        cell(tr, yen(c.perPersonPart + c.adultPart));
        cell(tr, yen(c.householdPart));
        var td = cell(tr, yen(c.total));
        if (c.capped) {
          var s = document.createElement("div");
          s.className = "note"; s.textContent = "上限額 " + yen(c.cap) + " に達しています";
          td.appendChild(s);
        }
      }
      body.appendChild(tr);
    });

    var d = $("#reduction-detail");
    var L = r.reduction.limits;
    d.innerHTML = "";
    [
      "判定に使う世帯の所得合計：" + yen(r.reduction.judgeTotal) + "（65歳以上の方の年金所得からは15万円を差し引いています）",
      "判定に数える人数（国保の方＋後期高齢者医療に移った方）：" + r.reduction.count + "人",
      "給与・年金を受け取っている方の人数：" + r.reduction.earners + "人",
      "7割軽減になる所得：" + yen(L.seven) + " 以下",
      "5割軽減になる所得：" + yen(L.five) + " 以下",
      "2割軽減になる所得：" + yen(L.two) + " 以下"
    ].forEach(function (line) {
      var p = document.createElement("div"); p.textContent = "・" + line; d.appendChild(p);
    });

    $("#result").classList.remove("hidden");
    $("#result").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  addMember();
})();
