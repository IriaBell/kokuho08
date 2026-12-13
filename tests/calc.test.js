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

const byId = r => Object.fromEntries(r.categories.map(c => [c.id, c]));

test("生年月日で入れても公式の計算例と同じになる", () => {
  const r = calculate(S, {
    members: [
      { kind: "kokuho", birth: "1980-06-01", other: 3000000 },
      { kind: "kokuho", birth: "1987-06-01", wage: 1150000 },
      { kind: "kokuho", birth: "2015-06-01" },
      { kind: "kokuho", birth: "2020-06-01" }
    ]
  });
  assert.strictEqual(r.annual, 578000);
  assert.strictEqual(r.fiscalYear, 2026);
});

test("未就学児の判定は4月2日生まれが境目", () => {
  const a = calculate(S, { members: [{ kind: "kokuho", birth: "2020-04-02" }] });
  const b = calculate(S, { members: [{ kind: "kokuho", birth: "2020-04-01" }] });
  assert.strictEqual(a.periods[0].preschool, true);
  assert.strictEqual(b.periods[0].preschool, false);
});

test("10月に加入すると6か月分（月割）", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1995-05-05", joinMonth: 6 }] });
  const by = byId(r);
  assert.strictEqual(by.iryo.months, 6);
  assert.strictEqual(by.iryo.total, 8500); // (9,990 + 7,080) × 6/12 = 8,535
  assert.strictEqual(r.monthly[0], 0);
});

test("脱退した月の分はかからない（9月に脱退 → 4〜8月の5か月）", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1995-05-05", leaveMonth: 5 }] });
  assert.strictEqual(byId(r).iryo.months, 5);
});

test("年度の途中で40歳になると、その月から介護分がかかる", () => {
  // 1986年10月15日生まれ → 2026年10月14日に40歳 → 10月〜3月の6か月
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1986-10-15" }] });
  assert.strictEqual(byId(r).kaigo.months, 6);
  assert.strictEqual(byId(r).iryo.months, 12);
});

test("年度の途中で65歳になると、その前月で介護分が終わる", () => {
  // 1961年9月1日生まれ → 2026年8月31日に65歳 → 介護分は4〜7月の4か月
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1961-09-01" }] });
  assert.strictEqual(byId(r).kaigo.months, 4);
});

test("75歳の誕生日の月から後期高齢者医療に移り、残る方は特定世帯になる", () => {
  // 1951年8月10日生まれ → 2026年8月から後期高齢者医療（国保は4〜7月）
  const r = calculate(S, {
    members: [
      { kind: "kokuho", birth: "1951-08-10", pension: 3000000 },
      { kind: "kokuho", birth: "1955-01-20", pension: 3000000 }
    ]
  });
  assert.strictEqual(r.periods[0].insuredMonths, 4);
  assert.strictEqual(r.periods[0].movesToOld, 4);
  assert.ok(r.tokuteiNote.includes("特定世帯"));
  // 平等割：4か月は全額、8か月は半分 → 23,600 × (4 + 8/2) / 12
  assert.strictEqual(byId(r).iryo.householdPart, Math.floor((23600 * 4 + 11800 * 8) / 12));
});

test("産前産後：出産月の前月から4か月、所得割と均等割がかからない", () => {
  const base = calculate(S, { members: [{ kind: "kokuho", birth: "1994-07-07", wage: 3000000 }] });
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1994-07-07", wage: 3000000, perinatal: { month: 6 } }] });
  assert.deepStrictEqual([r.periods[0].perinatal.from, r.periods[0].perinatal.until], [5, 8]);
  assert.strictEqual(byId(r).iryo.perPersonPart, 33300 * 8 / 12);
  assert.strictEqual(byId(r).iryo.householdPart, byId(base).iryo.householdPart);
  assert.ok(r.annual < base.annual);
});

test("産前産後（多胎）：出産月の3か月前から6か月", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1994-07-07", perinatal: { month: 6, multiple: true } }] });
  assert.deepStrictEqual([r.periods[0].perinatal.from, r.periods[0].perinatal.until], [3, 8]);
});

test("非自発的失業：軽減が始まる月から給与所得を3割で計算", () => {
  const all = calculate(S, { members: [{ kind: "kokuho", birth: "1985-05-05", wage: 4000000, unemployed: true, unemployedFrom: 0 }] });
  const half = calculate(S, { members: [{ kind: "kokuho", birth: "1985-05-05", wage: 4000000, unemployed: true, unemployedFrom: 6 }] });
  const none = calculate(S, { members: [{ kind: "kokuho", birth: "1985-05-05", wage: 4000000 }] });
  assert.ok(all.annual < half.annual && half.annual < none.annual);
  assert.strictEqual(byId(half).iryo.incomePart,
    Math.floor((byId(all).iryo.incomePart * 6 + byId(none).iryo.incomePart * 6) / 12));
});

test("納期は7月から翌年3月までの9回", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1990-01-01" }] });
  assert.deepStrictEqual(r.installments.months, [7, 8, 9, 10, 11, 12, 1, 2, 3]);
});

test("賦課限度額も月割にする（10月加入・6か月 → 医療分の上限は33万5千円）", () => {
  const r = calculate(S, { members: [{ kind: "kokuho", birth: "1980-05-05", other: 30000000, joinMonth: 6 }] });
  const by = byId(r);
  assert.strictEqual(by.iryo.capped, true);
  assert.strictEqual(by.iryo.total, 670000 * 6 / 12);
  assert.strictEqual(by.kaigo.total, 170000 * 6 / 12);
});

console.log(`\n${passed} 件すべて成功`);
