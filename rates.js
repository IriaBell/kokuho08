// =====================================================================
//  国民健康保険料の料率設定ファイル
//  このファイルは「料率の更新ページ（admin.html）」で作り直せます。
//  手で書き換える必要はありません。
// =====================================================================
window.KOKUHO_SETTINGS = {
  "fiscalYearLabel": "令和8年度",
  "incomeYearLabel": "令和7年",
  "updatedAt": "2026-04-01",
  "sourceUrl": "https://www.city.suzuka.lg.jp/kurashi/nenkin/1002121/1002147/1002148.html",
  "contact": "鈴鹿市役所 保険年金課 保険料グループ　電話 059-382-9290",
  "installments": 9,
  "categories": [
    {
      "id": "iryo",
      "name": "医療分",
      "target": "all",
      "incomeRate": 8.37,
      "perPerson": 33300,
      "perHousehold": 23600,
      "cap": 670000,
      "preschoolHalf": true,
      "under18Exempt": false,
      "adultExtra": 0
    },
    {
      "id": "koureisha",
      "name": "高齢分（後期高齢者支援金分）",
      "target": "all",
      "incomeRate": 2.8,
      "perPerson": 10900,
      "perHousehold": 7400,
      "cap": 260000,
      "preschoolHalf": true,
      "under18Exempt": false,
      "adultExtra": 0
    },
    {
      "id": "kaigo",
      "name": "介護分（40〜64歳の方のみ）",
      "target": "kaigo",
      "incomeRate": 2.7,
      "perPerson": 12400,
      "perHousehold": 5800,
      "cap": 170000,
      "preschoolHalf": false,
      "under18Exempt": false,
      "adultExtra": 0
    },
    {
      "id": "kodomo",
      "name": "子ども分（子ども・子育て支援金分）",
      "target": "all",
      "incomeRate": 0.26,
      "perPerson": 1078,
      "perHousehold": 735,
      "cap": 30000,
      "preschoolHalf": false,
      "under18Exempt": true,
      "adultExtra": 126
    }
  ],
  "basicDeduction": 430000,
  "reduction": {
    "base": 430000,
    "earnerAdd": 100000,
    "half": 310000,
    "twenty": 570000,
    "pensionSpecialDeduction": 150000,
    "earnerWageThreshold": 550000,
    "earnerPensionThresholdUnder65": 600000,
    "earnerPensionThreshold65": 1250000
  }
};
