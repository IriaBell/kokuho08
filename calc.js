// 国民健康保険料の計算ロジック（ブラウザと Node.js の両方で動きます）
//
// 計算は「月ごと」に行います。
//   1. 年度の4月〜翌3月の各月について、その月の加入状況のまま1年間加入したと
//      した場合の保険料（賦課限度額を含む）を出す
//   2. 12か月分を足して12で割り、区分ごとに100円未満を切り捨てる
// 1年間ずっと同じ状況なら、月ごとに計算しない場合と同じ金額になります。
(function (root) {
  "use strict";

  // 年齢区分（生年月日を入れない場合に使う、1年間通しての区分）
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

  var MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]; // 年度の月の並び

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

  // 「令和8年度」→ 2026
  function fiscalYearOf(s) {
    if (s.fiscalYear) return Number(s.fiscalYear);
    var m = /令和\s*(元|\d+)\s*年度/.exec(s.fiscalYearLabel || "");
    if (m) return 2018 + (m[1] === "元" ? 1 : Number(m[1]));
    var w = /(\d{4})/.exec(s.fiscalYearLabel || "");
    return w ? Number(w[1]) : new Date().getFullYear();
  }

  // ---- 日付（年月日を数値 YYYYMMDD で比べる） ----
  function toNum(d) { return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
  // 年齢に達する日（民法：誕生日の前日）
  function reachDate(b, years) { return new Date(Date.UTC(b.y + years, b.m - 1, b.d - 1)); }
  function birthday(b, years) { return new Date(Date.UTC(b.y + years, b.m - 1, b.d)); }
  // 年度の中の月の番号（4月=0 … 3月=11。年度より前は負、後は12以上）
  function fiscalIndex(d, fy) { return (d.getUTCFullYear() - fy) * 12 + d.getUTCMonth() - 3; }

  function parseBirth(v) {
    if (!v) return null;
    if (typeof v === "object" && v.y) return v;
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v));
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }

  // 1人分の、年度の中での年齢による扱い
  function ageProfile(m, fy) {
    var b = parseBirth(m.birth);
    if (b) {
      var bn = b.y * 10000 + b.m * 100 + b.d;
      return {
        // 6歳・18歳に達する日以後の最初の3月31日まで（年度単位）
        preschool: bn >= (fy - 6) * 10000 + 402,
        child: bn >= (fy - 18) * 10000 + 402,
        kaigoFrom: fiscalIndex(reachDate(b, 40), fy),      // 40歳に達した月から
        kaigoUntil: fiscalIndex(reachDate(b, 65), fy) - 1,  // 65歳に達した月の前月まで
        oldFrom: fiscalIndex(birthday(b, 75), fy),          // 75歳の誕生日の月から後期高齢者医療
        // 年金の計算は、所得の年の12月31日時点で65歳以上か
        pensionSenior: toNum(reachDate(b, 65)) <= (fy - 1) * 10000 + 1231
      };
    }
    var a = m.age || "adult";
    return {
      preschool: a === "preschool",
      child: a === "preschool" || a === "under18",
      kaigoFrom: a === "kaigo" ? -Infinity : Infinity,
      kaigoUntil: Infinity,
      oldFrom: a === "old" ? -Infinity : Infinity,
      pensionSenior: a === "senior" || a === "old"
    };
  }

  function memberIncome(m, s, pensionSenior, unemployed) {
    var wage = wageIncome(m.wage);
    if (unemployed) wage = Math.floor(wage * 30 / 100); // 非自発的失業の軽減
    var pension = pensionIncome(m.pension, pensionSenior);
    // 所得金額調整控除（給与と年金の両方がある場合）
    var adjust = 0;
    if (wage > 0 && pension > 0) {
      adjust = Math.max(0, Math.min(wage, 100000) + Math.min(pension, 100000) - 100000);
    }
    wage -= adjust;
    var other = Math.max(0, Math.floor(m.other || 0));
    var total = wage + pension + other;
    var pensionSpecial = pensionSenior ? Math.min(pension, s.reduction.pensionSpecialDeduction) : 0;
    var isEarner =
      (m.wage || 0) > s.reduction.earnerWageThreshold ||
      (m.pension || 0) > (pensionSenior
        ? s.reduction.earnerPensionThreshold65
        : s.reduction.earnerPensionThresholdUnder65);
    return {
      wage: wage, pension: pension, other: other, total: total,
      judge: total - pensionSpecial,
      levyBase: Math.max(0, total - basicDeductionFor(total, s.basicDeduction)),
      isEarner: isEarner
    };
  }

  // household = { members:[...], tokuteiPeriod }
  //   member = {
  //     kind: "kokuho"（国保に加入） / "head"（国保に加入していない世帯主） /
  //           "tokutei"（国保から後期高齢者医療へ移った同じ世帯の方）,
  //     birth: "YYYY-MM-DD"（生年月日。ないときは age の区分を1年間使う）, age,
  //     wage, pension, other,
  //     joinMonth:  加入した月（年度の番号 0=4月 … 11=3月）。ないときは4月から
  //     leaveMonth: 国保をぬける日がある月（その月からかからない）。ないときは年度末まで
  //     unemployed: true / unemployedFrom: 軽減が始まる月（前年度からなら 0）
  //     perinatal: { month: 出産（予定）月の番号, multiple: 多胎か }
  //   }
  function calculate(settings, household) {
    var s = settings;
    var fy = fiscalYearOf(s);

    var members = (household.members || []).map(function (m, i) {
      var p = ageProfile(m, fy);
      var isKokuho = m.kind === "kokuho";
      var from = isKokuho ? Math.max(0, m.joinMonth == null ? 0 : m.joinMonth) : 12;
      var until = isKokuho ? Math.min(11, m.leaveMonth == null ? 11 : m.leaveMonth - 1) : -1;
      until = Math.min(until, p.oldFrom - 1);
      var uFrom = m.unemployed ? Math.max(0, m.unemployedFrom == null ? 0 : m.unemployedFrom) : 12;
      var peri = null;
      if (isKokuho && m.perinatal && m.perinatal.month != null) {
        var st = m.perinatal.month - (m.perinatal.multiple ? 3 : 1);
        peri = { from: st, until: st + (m.perinatal.multiple ? 5 : 3) };
      }
      return Object.assign({}, m, {
        index: i, profile: p,
        insuredFrom: from, insuredUntil: until,
        unemployedFrom: uFrom, perinatalRange: peri,
        incFull: memberIncome(m, s, p.pensionSenior, false),
        incUnemp: memberIncome(m, s, p.pensionSenior, true)
      });
    });

    function insuredAt(m, k) { return k >= m.insuredFrom && k <= m.insuredUntil; }
    function kaigoAt(m, k) { return k >= m.profile.kaigoFrom && k <= m.profile.kaigoUntil; }
    function perinatalAt(m, k) { return !!m.perinatalRange && k >= m.perinatalRange.from && k <= m.perinatalRange.until; }
    function incomeAt(m, k) { return k >= m.unemployedFrom ? m.incUnemp : m.incFull; }
    // 国保から後期高齢者医療へ移った方（その月の時点）
    function tokuteiAt(m, k) {
      if (m.kind === "tokutei") return true;
      var o = m.profile.oldFrom;
      return m.kind === "kokuho" && o >= 1 && o <= 11 && m.insuredFrom < o &&
        m.insuredUntil === o - 1 && k >= o;
    }

    // 国保に加入している月がある人
    var start = 12;
    members.forEach(function (m) { if (m.insuredUntil >= m.insuredFrom) start = Math.min(start, m.insuredFrom); });
    if (start > 11) {
      var hasKokuho = members.some(function (m) { return m.kind === "kokuho"; });
      return { error: hasKokuho
        ? "この年度に国民健康保険に加入している月がありません。加入・脱退の月と生年月日を確かめてください。"
        : "国民健康保険に加入する方を1人以上入力してください。" };
    }

    // ---- 軽減（7割・5割・2割）の判定 ----
    // 年度の初め（年度の途中から加入した世帯は加入した月）の世帯で判定します。
    var r = s.reduction;
    var judgeTotal = 0, earners = 0, countForJudge = 0;
    members.forEach(function (m) {
      var inJudge = m.kind !== "kokuho" || insuredAt(m, start);
      if (!inJudge) return;
      var inc = m.unemployedFrom <= Math.max(start, m.insuredFrom) ? m.incUnemp : m.incFull;
      judgeTotal += inc.judge;
      if (inc.isEarner) earners += 1;
      if (m.kind !== "head") countForJudge += 1;
    });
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

    // ---- 月ごとの計算 ----
    var tokuteiNote = "";
    var monthly = MONTHS.map(function () { return 0; });
    var categories = s.categories.map(function (c) {
      return {
        id: c.id, name: c.name, cap: c.cap, applies: false, months: 0,
        levyBase: 0, incomePart: 0, perPersonPart: 0, adultPart: 0,
        householdPart: 0, subtotal: 0, capped: false, total: 0,
        _sum: { income: 0, person: 0, adult: 0, hh: 0, capped: 0, levy: 0 }
      };
    });

    for (var k = 0; k < 12; k++) {
      var insured = members.filter(function (m) { return insuredAt(m, k); });
      if (!insured.length) continue;
      var tok = members.filter(function (m) { return tokuteiAt(m, k); });

      // 特定世帯（国保1人＋後期高齢者医療へ移った方）の平等割軽減
      var hh = [1, 1];
      if (insured.length === 1 && tok.length > 0) {
        var autoMoved = tok.some(function (m) { return m.kind === "kokuho"; });
        var period = autoMoved ? "within5" : household.tokuteiPeriod;
        if (period === "5to8") { hh = [3, 4]; tokuteiNote = tokuteiNote || "特定継続世帯（平等割4分の1軽減）"; }
        else if (period !== "over8") { hh = [1, 2]; tokuteiNote = tokuteiNote || "特定世帯（平等割2分の1軽減）"; }
      }

      s.categories.forEach(function (c, ci) {
        var row = categories[ci];
        var targets = insured.filter(function (m) { return c.target === "kaigo" ? kaigoAt(m, k) : true; });
        if (!targets.length) return;
        row.applies = true;
        row.months += 1;

        var levy = 0;
        targets.forEach(function (m) { if (!perinatalAt(m, k)) levy += incomeAt(m, k).levyBase; });
        var income = Math.floor(levy * rateToPpm(c.incomeRate) / 1000000);

        var person = 0, adult = 0;
        targets.forEach(function (m) {
          if (perinatalAt(m, k)) return; // 産前産後：所得割・均等割がかからない
          if (c.under18Exempt && m.profile.child) return;
          var den = 10;
          if (c.preschoolHalf && m.profile.preschool) den *= 2;
          person += Math.floor(Math.round(c.perPerson) * (10 - cut) / den);
          if (c.adultExtra && !m.profile.child) {
            adult += Math.floor(Math.round(c.adultExtra) * (10 - cut) / 10);
          }
        });

        var useHh = c.target === "kaigo" ? [1, 1] : hh;
        var hhAmt = Math.floor(Math.round(c.perHousehold) * (10 - cut) * useHh[0] / (10 * useHh[1]));

        var sub = income + person + adult + hhAmt;
        if (sub > c.cap) row.capped = true;
        var capped = Math.min(sub, c.cap);
        row._sum.levy += levy; row._sum.income += income; row._sum.person += person;
        row._sum.adult += adult; row._sum.hh += hhAmt; row._sum.capped += capped;
        monthly[k] += capped / 12;
      });
    }

    categories.forEach(function (row) {
      var S = row._sum;
      row.levyBase = Math.floor(S.levy / 12);
      row.incomePart = Math.floor(S.income / 12);
      row.perPersonPart = Math.floor(S.person / 12);
      row.adultPart = Math.floor(S.adult / 12);
      row.householdPart = Math.floor(S.hh / 12);
      row.subtotal = row.incomePart + row.perPersonPart + row.adultPart + row.householdPart;
      row.total = floor100(Math.floor(S.capped / 12));
      delete row._sum;
    });

    var annual = categories.reduce(function (a, c) { return a + c.total; }, 0);
    var n = Math.max(1, Math.floor(s.installments || 1));
    var each = floor100(annual / n);
    var first = annual - each * (n - 1);
    var startMonth = s.installmentStartMonth || 7;
    var dueMonths = [];
    for (var i = 0; i < n; i++) dueMonths.push(((startMonth - 1 + i) % 12) + 1);

    // 1人ずつの加入期間などのまとめ
    var periods = members.map(function (m) {
      var p = m.profile;
      return {
        index: m.index, kind: m.kind,
        insuredMonths: Math.max(0, m.insuredUntil - m.insuredFrom + 1),
        insuredFrom: m.insuredFrom, insuredUntil: m.insuredUntil,
        kaigoFrom: Math.max(m.insuredFrom, p.kaigoFrom), kaigoUntil: Math.min(m.insuredUntil, p.kaigoUntil),
        movesToOld: m.kind === "kokuho" && p.oldFrom > m.insuredFrom && p.oldFrom <= 11 && m.insuredUntil === p.oldFrom - 1 ? p.oldFrom : null,
        unemployedFrom: m.unemployed ? m.unemployedFrom : null,
        perinatal: m.perinatalRange ? {
          from: Math.max(m.insuredFrom, m.perinatalRange.from),
          until: Math.min(m.insuredUntil, m.perinatalRange.until)
        } : null,
        preschool: p.preschool, child: p.child
      };
    });

    return {
      annual: annual,
      monthlyAverage: Math.floor(annual / 12),
      monthly: monthly.map(function (v) { return Math.floor(v); }),
      installments: { count: n, first: first, rest: each, months: dueMonths },
      categories: categories,
      reduction: { cut: cut, judgeTotal: judgeTotal, limits: limits, earners: earners, count: countForJudge, month: start },
      tokuteiNote: tokuteiNote,
      periods: periods,
      fiscalYear: fy
    };
  }

  var api = {
    calculate: calculate, wageIncome: wageIncome, pensionIncome: pensionIncome,
    fiscalYearOf: fiscalYearOf, AGE_LABELS: AGE_LABELS, MONTHS: MONTHS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.KokuhoCalc = api;
})(this);
