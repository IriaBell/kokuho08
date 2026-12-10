(function () {
  "use strict";
  var original = JSON.parse(JSON.stringify(window.KOKUHO_SETTINGS));
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  $("#current-fy").textContent = original.fiscalYearLabel;
  $("#current-updated").textContent = original.updatedAt;

  // ---- 入力欄の一覧（path は設定ファイル内の場所） ----
  var general = [
    { path: "fiscalYearLabel", label: "年度", hint: "例：令和9年度", type: "text" },
    { path: "incomeYearLabel", label: "所得の年", hint: "年度の前の年。例：令和9年度なら「令和8年」", type: "text" },
    { path: "updatedAt", label: "料率の発表日（市のページの更新日）", hint: "例：2027-04-01", type: "text" },
    { path: "sourceUrl", label: "市の料率ページのアドレス（URL）", type: "text" },
    { path: "contact", label: "お問い合わせ先", type: "text" },
    { path: "installments", label: "納期の回数", hint: "鈴鹿市は年9回", type: "int", unit: "回" },
    { path: "basicDeduction", label: "所得割の基礎控除", hint: "所得から差し引く金額（令和8年度は43万円）", type: "int", unit: "円" }
  ];
  var catFields = [
    { key: "incomeRate", label: "所得割率", type: "rate", unit: "％" },
    { key: "perPerson", label: "均等割額（1人あたり）", type: "int", unit: "円" },
    { key: "perHousehold", label: "平等割額（1世帯あたり）", type: "int", unit: "円" },
    { key: "cap", label: "賦課限度額（上限）", type: "int", unit: "円" }
  ];
  var reductionFields = [
    { path: "reduction.base", label: "7割軽減の基準額", hint: "令和8年度は43万円", type: "int", unit: "円" },
    { path: "reduction.half", label: "5割軽減：加入者1人あたりの加算額", hint: "令和8年度は31万円", type: "int", unit: "円" },
    { path: "reduction.twenty", label: "2割軽減：加入者1人あたりの加算額", hint: "令和8年度は57万円", type: "int", unit: "円" },
    { path: "reduction.earnerAdd", label: "給与・年金を受け取る方が2人以上のときの加算額（1人あたり）", hint: "令和8年度は10万円", type: "int", unit: "円" },
    { path: "reduction.pensionSpecialDeduction", label: "65歳以上の年金所得から差し引く額", hint: "令和8年度は15万円", type: "int", unit: "円" },
    { path: "reduction.earnerWageThreshold", label: "「給与を受け取る方」に数える給与収入（この金額をこえる方）", type: "int", unit: "円" },
    { path: "reduction.earnerPensionThresholdUnder65", label: "「年金を受け取る方」に数える年金収入（65歳未満）", type: "int", unit: "円" },
    { path: "reduction.earnerPensionThreshold65", label: "「年金を受け取る方」に数える年金収入（65歳以上）", type: "int", unit: "円" }
  ];

  function get(obj, path) {
    return path.split(".").reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function set(obj, path, value) {
    var keys = path.split("."), last = keys.pop();
    keys.reduce(function (o, k) { return o[k]; }, obj)[last] = value;
  }
  function show(v, f) {
    if (f.type === "int") return Number(v).toLocaleString("ja-JP");
    return String(v);
  }

  var form = $("#form");
  var fields = []; // { input, path, def, wrap }

  function makeSection(title, num, note) {
    var sec = document.createElement("section");
    sec.className = "card";
    var head = document.createElement("div");
    head.className = "step";
    var n = document.createElement("div"); n.className = "num"; n.textContent = num;
    var box = document.createElement("div");
    var h = document.createElement("h2"); h.textContent = title;
    box.appendChild(h);
    if (note) { var p = document.createElement("p"); p.className = "note"; p.textContent = note; box.appendChild(p); }
    head.appendChild(n); head.appendChild(box);
    sec.appendChild(head);
    form.appendChild(sec);
    return box;
  }

  function addField(parent, def, path) {
    var wrap = document.createElement("div");
    wrap.className = "field";
    var label = document.createElement("label");
    label.textContent = def.label + " ";
    var was = document.createElement("span");
    was.className = "was";
    was.textContent = "（いまの値：" + show(get(original, path), def) + (def.unit || "") + "）";
    label.appendChild(was);
    if (def.hint) { var sm = document.createElement("small"); sm.textContent = def.hint; label.appendChild(sm); }
    var row = document.createElement("span");
    row.className = "yen";
    var input = document.createElement("input");
    input.type = "text";
    input.inputMode = def.type === "text" ? "text" : "decimal";
    input.value = def.type === "int" ? show(get(original, path), def) : String(get(original, path));
    row.appendChild(input);
    if (def.unit) { var u = document.createElement("span"); u.textContent = def.unit; row.appendChild(u); }
    label.appendChild(row);
    wrap.appendChild(label);
    parent.appendChild(wrap);
    var f = { input: input, path: path, def: def, wrap: wrap };
    input.addEventListener("input", function () { mark(f); });
    fields.push(f);
  }

  function parse(f) {
    var raw = f.input.value.trim().replace(/[０-９．]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
    if (f.def.type === "text") {
      if (!raw) throw new Error("「" + f.def.label + "」が空です。");
      return raw;
    }
    var t = raw.replace(/[,，、\s円％%回]/g, "");
    if (!/^\d+(\.\d+)?$/.test(t)) throw new Error("「" + f.def.label + "」は数字で入力してください。");
    var v = Number(t);
    if (f.def.type === "int") {
      if (v !== Math.floor(v)) throw new Error("「" + f.def.label + "」は小数を使わずに入力してください。");
      return v;
    }
    if (v >= 100) throw new Error("「" + f.def.label + "」は％の数字です（例：8.37）。");
    return v;
  }

  function mark(f) {
    var changed;
    try { changed = parse(f) !== get(original, f.path); } catch (e) { changed = true; }
    f.wrap.classList.toggle("changed", changed);
  }

  // ---- フォームを組み立てる ----
  var box1 = makeSection("年度と基本の情報", "1-1", "年度が変わったら必ず書き換えてください。");
  general.forEach(function (d) { addField(box1, d, d.path); });

  original.categories.forEach(function (c, i) {
    var box = makeSection(c.name, "1-" + (i + 2),
      c.id === "kodomo" ? "18歳未満の方の均等割は全額軽減されます。その分は下の「18歳以上均等割」として18歳以上の方にかかります。" : null);
    catFields.forEach(function (d) { addField(box, d, "categories." + i + "." + d.key); });
    if (c.id === "kodomo") {
      addField(box, { label: "18歳以上均等割（18歳以上の方1人あたり）", type: "int", unit: "円" }, "categories." + i + ".adultExtra");
    }
  });

  var boxR = makeSection("所得が少ない世帯の軽減（7割・5割・2割）の基準", "1-" + (original.categories.length + 2),
    "国が決める金額です。市の「保険料の軽減と減免」のページで確認してください。変わらない年もあります。");
  reductionFields.forEach(function (d) { addField(boxR, d, d.path); });

  // ---- 入力内容から新しい設定を作る ----
  function build() {
    var s = JSON.parse(JSON.stringify(original));
    var errors = [];
    fields.forEach(function (f) {
      try { set(s, f.path, parse(f)); }
      catch (e) { errors.push(e.message); }
    });
    if (errors.length) throw new Error(errors.join("\n"));
    return s;
  }

  function fileText(s) {
    return "// =====================================================================\n" +
      "//  国民健康保険料の料率設定ファイル\n" +
      "//  このファイルは「料率の更新ページ（admin.html）」で作り直せます。\n" +
      "//  手で書き換える必要はありません。\n" +
      "// =====================================================================\n" +
      "window.KOKUHO_SETTINGS = " + JSON.stringify(s, null, 2) + ";\n";
  }

  $("#preview").addEventListener("click", function () {
    var s;
    try { s = build(); } catch (e) { alert(e.message); return; }
    try { localStorage.setItem("kokuhoPreview", JSON.stringify(s)); }
    catch (e) { alert("このブラウザでは確認画面を開けませんでした。"); return; }
    window.open("index.html?preview=1", "_blank");
  });

  $("#download").addEventListener("click", function () {
    var msg = $("#msg");
    var s;
    try { s = build(); } catch (e) { msg.textContent = e.message; return; }
    msg.textContent = "";
    var blob = new Blob([fileText(s)], { type: "text/javascript;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "rates.js";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    alert("「rates.js」を保存しました。\n次は、このファイルをGitHubにアップロードしてください（更新マニュアルの手順3）。\n\n※ファイル名が「rates (1).js」のようになっていたら、「rates.js」に名前を変えてからアップロードしてください。");
  });
})();
