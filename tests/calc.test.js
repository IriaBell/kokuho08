// 実行方法: node tests/calc.test.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { calculate, wageIncome, pensionIncome } = require("../calc.js");

// rates.js を読み込む（window.KOKUHO_SETTINGS = ... の形式）
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "rates.js"), "utf8"), ctx);
const S = ctx.window.KOKUHO_SETTINGS;

let passed = 0;
function test(name, fn) { fn(); passed++; console.log("ok - " + name); }

test("給与所得の計算", () => {
  assert.strictEqual(wageIncome(650000), 0);
  assert.strictEqual(wageIncome(1150000), 500000);
  assert.strictEqual(wageIncome(1900000), 1250000);
  assert.strictEqual(wageIncome(3000000), 2020000);
  assert.strictEqual(wageIncome(5000000), 3560000);
  assert.strictEqual(wageIncome(10000000), 8050000);
});

test("年金所得の計算", () => {
  assert.strictEqual(pensionIncome(2000000, true), 900000);
  assert.strictEqual(pensionIncome(1000000, true), 0);
  assert.strictEqual(pensionIncome(1000000, false), 400000);
});

test("鈴鹿市公式サイトの計算例（令和8年度）と一致する", () => {
  const r = calculate(S, {
    members: [
      { kind: "kokuho", age: "kaigo", other: 3000000 },     // 太郎 45歳 営業所得300万円
      { kind: "kokuho", age: "adult", wage: 1150000 },     // 花子 38歳 給与所得50万円
      { kind: "kokuho", age: "under18" },                  // 一郎 10歳
      { kind: "kokuho", age: "preschool" }                 // 二郎 5歳
    ]
  });
  const by = Object.fromEntries(r.categories.map(c => [c.id, c]));
  assert.strictEqual(by.iryo.incomePart, 220968);
  assert.strictEqual(by.iryo.perPersonPart, 116550);
  assert.strictEqual(by.iryo.total, 361100);
  assert.strictEqual(by.koureisha.incomePart, 73920);
  assert.strictEqual(by.koureisha.perPersonPart, 38150);
  assert.strictEqual(by.koureisha.total, 119400);
  assert.strictEqual(by.kaigo.incomePart, 69390);
  assert.strictEqual(by.kaigo.total, 87500);
  assert.strictEqual(by.kodomo.incomePart, 6864);
  assert.strictEqual(by.kodomo.perPersonPart, 2156);
  assert.strictEqual(by.kodomo.adultPart, 252);
  assert.strictEqual(by.kodomo.total, 10000);
  assert.strictEqual(r.annual, 578000);
  assert.strictEqual(r.installments.first, 64400);
  assert.strictEqual(r.installments.rest, 64200);
  assert.strictEqual(r.reduction.cut, 0);
});

test("所得なし単身（7割軽減）", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", age: "adult" }] });
  assert.strictEqual(r.reduction.cut, 7);
  const by = Object.fromEntries(r.categories.map(c => [c.id, c]));
  assert.strictEqual(by.iryo.perPersonPart, 9990);
  assert.strictEqual(by.iryo.householdPart, 7080);
  assert.strictEqual(by.iryo.total, 17000);
  assert.strictEqual(by.kaigo.applies, false);
});

test("年金収入200万円の65歳単身は2割軽減（15万円特別控除を反映）", () => {
  // 年金所得90万 − 15万 = 75万 > 43万 + 31万×1 = 74万 → 5割には届かず2割
  const r = calculate(S, { members: [{ kind: "kokuho", age: "senior", pension: 2000000 }] });
  assert.strictEqual(r.reduction.judgeTotal, 750000);
  assert.strictEqual(r.reduction.cut, 2);
});

test("賦課限度額で頭打ち", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", age: "kaigo", other: 30000000 }] });
  const by = Object.fromEntries(r.categories.map(c => [c.id, c]));
  assert.strictEqual(by.iryo.total, 670000);
  assert.strictEqual(by.iryo.capped, true);
  assert.strictEqual(r.annual, 670000 + 260000 + 170000 + 30000);
});

test("特定世帯は平等割が半分", () => {
  const r = calculate(S, {
    members: [
      { kind: "kokuho", age: "senior", pension: 3000000 },
      { kind: "tokutei", age: "old", pension: 3000000 }
    ]
  });
  const by = Object.fromEntries(r.categories.map(c => [c.id, c]));
  assert.strictEqual(by.iryo.householdPart, 11800);
  assert.ok(r.tokuteiNote.includes("2分の1"));
});

test("国保加入者がいないとエラー", () => {
  assert.ok(calculate(S, { members: [] }).error);
});

console.log(`\n${passed} 件すべて成功`);
