// 国民健康保険料の計算ロジック（ブラウザと Node.js の両方で動きます）
(function (root) {
  "use strict";

  // 年齢区分
  //   preschool : 未就学児
  //   under18   : 小学生〜18歳になった年度の3月31日まで
  //   adult     : 18〜39歳
  //   kaigo     : 40〜64歳（介護分がかかる）
  //   senior    : 65〜74歳
  //   old       : 75歳以上（後期高齢者医療）
  var AGE_LABELS = {
    preschool: "未就学児（小学校入学前）",
    under18: "小学生〜18歳（18歳になった年度の3月31日まで）",
    adult: "18〜39歳",
    kaigo: "40〜64歳",
    senior: "65〜74歳",
    old: "75歳以上"
  };

  function isChild(age) { return age === "preschool" || age === "under18"; }
  function isPensionSenior(age) { return age === "senior" || age === "old"; }

  // 給与所得（令和7年分以降の給与所得控除）
  function wageIncome(revenue) {
    var x = Math.max(0, Math.floor(revenue || 0));
    if (x < 651000) return 0;
    if (x < 1900000) return x - 650000;
    if (x < 6600000) {
      var a = Math.floor(x / 4000) * 4000;
      if (x < 3600000) return Math.floor(a * 70 / 100) - 80000;
      return Math.floor(a * 80 / 100) - 440000;
    }
    if (x < 8500000) return Math.floor(x * 90 / 100) - 1100000;
    return x - 1950000;
  }

  // 公的年金等に係る雑所得（公的年金等以外の所得が1,000万円以下の場合）
  function pensionIncome(revenue, over65) {
    var x = Math.max(0, Math.floor(revenue || 0));
    var r;
    if (over65) {
      if (x <= 3300000) r = x - 1100000;
      else if (x <= 4100000) r = Math.floor(x * 75 / 100) - 275000;
      else if (x <= 7700000) r = Math.floor(x * 85 / 100) - 685000;
      else if (x <= 10000000) r = Math.floor(x * 95 / 100) - 1455000;
      else r = x - 1955000;
    } else {
      if (x <= 1300000) r = x - 600000;
      else if (x <= 4100000) r = Math.floor(x * 75 / 100) - 275000;
      else if (x <= 7700000) r = Math.floor(x * 85 / 100) - 685000;
      else if (x <= 10000000) r = Math.floor(x * 95 / 100) - 1455000;
      else r = x - 1955000;
    }
    return Math.max(0, r);
  }

  // 所得割の基礎控除（合計所得金額が2,400万円を超えると減ります）
  function basicDeductionFor(total, base) {
    if (total <= 24000000) return base;
    if (total <= 24500000) return 290000;
    if (total <= 25000000) return 150000;
    return 0;
  }

  function floor100(n) { return Math.floor(n / 100) * 100; }

  // 料率（%）を 100万分率の整数にして、小数の誤差を防ぐ
  function rateToPpm(percent) { return Math.round(Number(percent) * 10000); }

  function memberIncome(m, s) {
    var wage = wageIncome(m.wage);
    if (m.unemployed) wage = Math.floor(wage * 30 / 100); // 非自発的失業の軽減
    var pension = pensionIncome(m.pension, isPensionSenior(m.age));
    // 所得金額調整控除（給与と年金の両方がある場合）
    var adjust = 0;
    if (wage > 0 && pension > 0) {
      adjust = Math.max(0, Math.min(wage, 100000) + Math.min(pension, 100000) - 100000);
    }
    wage -= adjust;
    var other = Math.max(0, Math.floor(m.other || 0));
    var total = wage + pension + other;
    var pensionSpecial = isPensionSenior(m.age)
      ? Math.min(pension, s.reduction.pensionSpecialDeduction) : 0;
    var isEarner =
      (m.wage || 0) > s.reduction.earnerWageThreshold ||
      (m.pension || 0) > (isPensionSenior(m.age)
        ? s.reduction.earnerPensionThreshold65
        : s.reduction.earnerPensionThresholdUnder65);
    return {
      wage: wage, pension: pension, other: other, total: total,
      judge: total - pensionSpecial,
      levyBase: Math.max(0, total - basicDeductionFor(total, s.basicDeduction)),
      isEarner: isEarner
    };
  }

  // household = { members:[{kind, age, wage, pension, other, unemployed}], tokuteiPeriod }
  //   kind: "kokuho"（国保に加入） / "head"（国保に加入していない世帯主） /
  //         "tokutei"（国保から後期高齢者医療へ移った同じ世帯の方）
  function calculate(settings, household) {
    var s = settings;
    var members = (household.members || []).map(function (m) {
      return Object.assign({}, m, { inc: memberIncome(m, s) });
    });
    var insured = members.filter(function (m) { return m.kind === "kokuho"; });
    if (insured.length === 0) {
      return { error: "国民健康保険に加入する方を1人以上入力してください。" };
    }
    var tokutei = members.filter(function (m) { return m.kind === "tokutei"; });

    // ---- 軽減（7割・5割・2割）の判定 ----
    var r = s.reduction;
    var judgeTotal = 0, earners = 0;
    members.forEach(function (m) {
      judgeTotal += m.inc.judge;
      if (m.inc.isEarner) earners += 1;
    });
    var countForJudge = insured.length + tokutei.length;
    var earnerExtra = r.earnerAdd * Math.max(earners - 1, 0);
    var limits = {
      seven: r.base + earnerExtra,
      five: r.base + r.half * countForJudge + earnerExtra,
      two: r.base + r.twenty * countForJudge + earnerExtra
    };
    var cut = 0; // 軽減割合（10分の1単位）
    if (judgeTotal <= limits.seven) cut = 7;
    else if (judgeTotal <= limits.five) cut = 5;
    else if (judgeTotal <= limits.two) cut = 2;

    // ---- 特定世帯（国保1人＋後期高齢者医療へ移った方）の平等割軽減 ----
    var hhNum = 1, hhDen = 1, tokuteiNote = "";
    if (insured.length === 1 && tokutei.length > 0) {
      if (household.tokuteiPeriod === "5to8") { hhNum = 3; hhDen = 4; tokuteiNote = "特定継続世帯（平等割4分の1軽減）"; }
      else if (household.tokuteiPeriod !== "over8") { hhNum = 1; hhDen = 2; tokuteiNote = "特定世帯（平等割2分の1軽減）"; }
    }

    var categories = s.categories.map(function (c) {
      var targets = insured.filter(function (m) {
        return c.target === "kaigo" ? m.age === "kaigo" : true;
      });
      var row = {
        id: c.id, name: c.name, cap: c.cap, applies: targets.length > 0,
        levyBase: 0, incomePart: 0, perPersonPart: 0, adultPart: 0,
        householdPart: 0, subtotal: 0, capped: false, total: 0
      };
      if (!row.applies) return row;

      targets.forEach(function (m) { row.levyBase += m.inc.levyBase; });
      row.incomePart = Math.floor(row.levyBase * rateToPpm(c.incomeRate) / 1000000);

      targets.forEach(function (m) {
        if (c.under18Exempt && isChild(m.age)) return;
        var num = Math.round(c.perPerson) * (10 - cut);
        var den = 10;
        if (c.preschoolHalf && m.age === "preschool") den *= 2;
        row.perPersonPart += Math.floor(num / den);
        if (c.adultExtra && !isChild(m.age)) {
          row.adultPart += Math.floor(Math.round(c.adultExtra) * (10 - cut) / 10);
        }
      });

      var useHh = c.target === "kaigo" ? [1, 1] : [hhNum, hhDen];
      row.householdPart = Math.floor(
        Math.round(c.perHousehold) * (10 - cut) * useHh[0] / (10 * useHh[1]));

      row.subtotal = row.incomePart + row.perPersonPart + row.adultPart + row.householdPart;
      row.capped = row.subtotal > c.cap;
      row.total = floor100(Math.min(row.subtotal, c.cap));
      return row;
    });

    var annual = categories.reduce(function (a, c) { return a + c.total; }, 0);
    var n = Math.max(1, Math.floor(s.installments || 1));
    var each = floor100(annual / n);
    var first = annual - each * (n - 1);

    return {
      annual: annual,
      monthlyAverage: Math.floor(annual / 12),
      installments: { count: n, first: first, rest: each },
      categories: categories,
      reduction: { cut: cut, judgeTotal: judgeTotal, limits: limits, earners: earners, count: countForJudge },
      tokuteiNote: tokuteiNote,
      members: members
    };
  }

  var api = {
    calculate: calculate, wageIncome: wageIncome, pensionIncome: pensionIncome,
    AGE_LABELS: AGE_LABELS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.KokuhoCalc = api;
})(this);
