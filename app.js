(() => {
  'use strict';

  const CATEGORIES = [
    'Income', 'Housing', 'Food & Dining', 'Software & SaaS',
    'Utilities', 'Transport', 'Healthcare', 'Debt & Loans',
    'Taxes & Fees', 'Operations', 'Entertainment', 'Shopping',
    'Transfers & Banking', 'Other'
  ];

  const ESSENTIAL_CATS = new Set(['Housing', 'Utilities', 'Healthcare', 'Debt & Loans', 'Taxes & Fees', 'Operations']);

  // High-precision word-boundary rules evaluated in priority order (zero random guessing)
  const CLASSIFIER_RULES = [
    ['Housing', /\b(rent|lease|mortgage|landlord|apartment|lofts?|condo|hoa|housing|society\s+maint|property\s+mgmt)\b/i],
    ['Debt & Loans', /\b(loan|emi|interest|student\s+loan|credit\s+card|cc\s+bill|debt|installment|repayment|financing)\b/i],
    ['Taxes & Fees', /\b(tax|taxes|gst|vat|tds|irs|commission|bank\s+fee|service\s+charge|wire\s+fee|overdraft|late\s+fee|penalty|stamp\s+duty)\b/i],
    ['Transfers & Banking', /\b(imps|neft|rtgs|upi|wire|transfer|atm|cash|cheque|check|reversal|self\s+transfer|bank\s+transfer|ach\s+transfer)\b/i],
    ['Healthcare', /\b(hospital|clinic|doctor|pharmacy|medical|medicine|dental|dentist|vision|optical|health|diagnostics|lab|gym|fitness|workout|apollo|cvs|walgreens)\b/i],
    ['Utilities', /\b(electric|electricity|power|grid|water\s+bill|gas\s+bill|internet|broadband|fiber|fiberline|wifi|telecom|cellular|mobile|airtel|jio|verizon|comcast|utility|utilities|phone\s+bill|recharge|bills?)\b/i],
    ['Software & SaaS', /\b(saas|cloud|cloudhost|aws|azure|gcp|github|figma|adobe|creative\s+cloud|notion|slack|zoom|openai|chatgpt|anthropic|hosting|domain|erp|crm|analytics|software|app\s+store|google\s+play|icloud|dropbox|cloud\s+storage)\b/i],
    ['Food & Dining', /\b(grocery|groceries|supermarket|restaurant|cafe|coffee|roasters?|dining|bakery|pizza|burger|sushi|food|starbucks|mcdonald|chipotle|whole\s+foods|whole\s+harvest|trader\s+market|trader\s+joe|zomato|swiggy|ubereats|doordash|grubhub|instacart|blinkit|zepto|dmart|takeout|delivery)\b/i],
    ['Transport', /\b(uber|lyft|ola|rapido|taxi|cab|fuel|petrol|diesel|gas\s+station|shell|chevron|exxon|transit|metro\s+rail|rail|train|bus|flight|airline|parking|toll|fastag|fleet|auto\s+repair)\b/i],
    ['Operations', /\b(payroll|contractors?|vendor|supplier|consulting|invoice|inv|packaging|logistics|freight|courier|shipping|fedex|ups|dhl|equipment|office\s+supplies|camera\s+lens)\b/i],
    ['Entertainment', /\b(netflix|spotify|youtube|disney|hulu|hbo|prime\s+video|stream|streamflx|cinema|movie|theater|concert|ticket|music|bookmyshow|steam|playstation|xbox|nintendo|games?)\b/i],
    ['Shopping', /\b(amazon|flipkart|walmart|target|costco|ikea|best\s+buy|electronics|flagship\s+store|apparel|clothing|fashion|shoes|nike|zara|mall|store|retail|merch|shop|shopping|purchase|myntra|debit\s+card)\b/i]
  ];
  const BENFORD_EXPECTED = [0, 30.103, 17.609, 12.494, 9.691, 7.918, 6.695, 5.799, 5.115, 4.576];
  const DWELL_DELAY_MS = 1000;

  const PRESETS = {
    baseline:    { returnRate: 8.0,  vol: 16, infl: 3.0, shock: 0  },
    stagflation: { returnRate: 3.5,  vol: 22, infl: 8.5, shock: 15 },
    crash:       { returnRate: 6.5,  vol: 32, infl: 2.5, shock: 35 },
    jobloss:     { returnRate: 7.0,  vol: 20, infl: 3.5, shock: 25 },
    ratesurge:   { returnRate: 5.0,  vol: 24, infl: 6.0, shock: 20 }
  };

  function safeStorageGet(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch (_) { return fallback; }
  }
  function safeStorageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (_) {}
  }

  const state = {
    profileId: 'freelancer',
    transactions: [],
    killedSubs: new Set(),
    activeTab: 'overview',
    anomalyFilter: 'ALL',
    ledgerSort: { key: 'date', dir: -1 },
    ledgerSearch: '',
    ledgerCat: 'ALL',
    ledgerPage: 1,
    trendView: 'auto',
    mcParams: {
      initial: 25000,
      contrib: 1200,
      returnRate: 8.0,
      vol: 16,
      infl: 3.0,
      shock: 0,
      years: 10,
      paths: 15000
    },
    mcResult: null,
    mcDirty: true,
    mcRunId: 0,
    analytics: null,
    merchantRules: (() => {
      const clean = Object.create(null);
      try {
        const raw = JSON.parse(localStorage.getItem('aegis_merchant_rules') || '{}');
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          for (const [k, v] of Object.entries(raw)) {
            if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && CATEGORIES.includes(v)) clean[k] = v;
          }
        }
      } catch (_) {}
      return clean;
    })(),
    hover: { trend: -1, mc: -1, hist: -1, benford: -1 },
    theme: safeStorageGet('aegis_theme', 'dark'),
    contrast: safeStorageGet('aegis_contrast', 'standard')
  };

  // Cached theme palette (avoids repeated getComputedStyle flushes during canvas drawing)
  const pal = {
    bgSolid: '#0b1120',
    text: '#f1f5f9',
    textMuted: '#94a3b8',
    border: 'rgba(148, 163, 184, 0.14)',
    borderHover: 'rgba(148, 163, 184, 0.30)',
    chartGrid: 'rgba(148, 163, 184, 0.12)',
    chartHoverBand: 'rgba(148, 163, 184, 0.08)',
    accent: '#38bdf8',
    accent2: '#818cf8',
    accent3: '#c084fc',
    good: '#34d399',
    warn: '#fbbf24',
    bad: '#fb7185',
    highContrast: false
  };

  function refreshPaletteCache() {
    const cs = getComputedStyle(document.documentElement);
    const get = (v) => cs.getPropertyValue(v).trim();
    pal.bgSolid = get('--bg-solid');
    pal.text = get('--text');
    pal.textMuted = get('--text-muted');
    pal.border = get('--border');
    pal.borderHover = get('--border-hover');
    pal.chartGrid = get('--chart-grid');
    pal.chartHoverBand = get('--chart-hover-band');
    pal.accent = get('--accent');
    pal.accent2 = get('--accent-2');
    pal.accent3 = get('--accent-3');
    pal.good = get('--good');
    pal.warn = get('--warn');
    pal.bad = get('--bad');
    pal.highContrast = document.documentElement.dataset.contrast === 'high';
  }

  const $ = (id) => document.getElementById(id);
  const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const fmtCurrency = (v, compact = false) => {
    const abs = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (compact) {
      if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 1e10 ? 1 : 2)}B`;
      if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 1e8 ? 0 : abs >= 1e7 ? 1 : 2)}M`;
      if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(abs >= 1e5 ? 0 : 1)}k`;
    }
    return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  };
  const fmtMoneyExact = (v) => {
    const sign = v < 0 ? '-' : '';
    return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function vibrate(ms = 8) {
    if (navigator.vibrate) try { navigator.vibrate(ms); } catch (_) {}
  }

  function updateSliderFill(el) {
    const min = Number(el.min || 0);
    const max = Number(el.max || 100);
    const val = Number(el.value || 0);
    const pct = max === min ? 0 : ((val - min) / (max - min)) * 100;
    el.style.setProperty('--pct', `${Math.min(100, Math.max(0, pct)).toFixed(2)}%`);
  }

  function buildSandboxData(profileId) {
    const rows = [];
    let uid = 1;
    const add = (date, desc, amount, category) => {
      rows.push({ id: `${profileId}_${uid++}`, date, desc, amount: Number(amount.toFixed(2)), category });
    };
    const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

    if (profileId === 'freelancer') {
      const incomes = [6420, 4180, 7890, 5210, 8640, 6150];
      months.forEach((m, i) => {
        add(`${m}-02`, `CLIENT STRIPE PAYOUT #${104 + i}`, incomes[i] * 0.65, 'Income');
        add(`${m}-18`, `DESIGN RETAINER DEPOSIT`, incomes[i] * 0.35, 'Income');
        add(`${m}-01`, 'METRO LOFTS RENT ACH', -1850, 'Housing');
        add(`${m}-04`, 'FIBERLINE GIGABIT INTERNET', -(74 + i * 3.5), 'Utilities');
        add(`${m}-06`, 'CLOUDHOST PRO SUITE', -49.99, 'Software & SaaS');
        add(`${m}-08`, 'FIGMA + CREATIVE CLOUD', -64.99, 'Software & SaaS');
        add(`${m}-10`, 'STREAMFLX ULTRA 4K', -22.99, 'Entertainment');
        add(`${m}-12`, 'APEX FITNESS CLUB', -79.00, 'Healthcare');
        add(`${m}-14`, 'WHOLE HARVEST GROCERIES', -(168.42 + (i % 3) * 29.15), 'Food & Dining');
        add(`${m}-19`, 'CITY TRANSIT & FUEL', -(112.60 + i * 8.4), 'Transport');
        add(`${m}-21`, 'ARTISAN ROASTERS CAFE', -(42.80 + i * 4.1), 'Food & Dining');
        add(`${m}-24`, 'TRADER MARKET GROCERY', -(141.35 + (i % 2) * 18.7), 'Food & Dining');
        add(`${m}-26`, 'NEWSLETTER AI ANALYTICS', -(29.00 + i * 2.5), 'Software & SaaS');
      });
      add('2026-10-15', 'CAMERA LENS EQUIPMENT PRO', -1890.00, 'Operations');
      add('2026-11-12', 'APEX FITNESS CLUB', -79.00, 'Healthcare');
      add('2026-12-09', 'UNVERIFIED MERCH TRANSFER', -500.00, 'Shopping');
      return { rows, initial: 28000, contrib: 1400 };
    }

    if (profileId === 'smb') {
      const revs = [28400, 31200, 29750, 34600, 32900, 37800];
      months.forEach((m, i) => {
        add(`${m}-03`, `POS MERCHANT SETTLEMENT A`, revs[i] * 0.58, 'Income');
        add(`${m}-17`, `B2B WHOLESALE INVOICE WIRE`, revs[i] * 0.42, 'Income');
        add(`${m}-01`, 'COMMERCIAL WAREHOUSE LEASE', -4600, 'Housing');
        add(`${m}-05`, 'CLOUD ERP & INVENTORY PRO', -(380 + i * 18), 'Software & SaaS');
        add(`${m}-07`, 'GRID COMMERCIAL POWER', -(645.20 + i * 24.8), 'Utilities');
        add(`${m}-09`, 'LOGISTICS FREIGHT CARRIER', -(1942.50 + i * 115.3), 'Operations');
        add(`${m}-11`, 'PAYROLL & CONTRACTORS BATCH', -(11240 + i * 220), 'Operations');
        add(`${m}-15`, 'CRM AUTOMATION PLATFORM', -199.00, 'Software & SaaS');
        add(`${m}-19`, 'PACKAGING SUPPLY CO', -(1284.75 + (i % 3) * 173.4), 'Operations');
        add(`${m}-22`, 'FLEET FUEL & MAINTENANCE', -(488.30 + i * 19.2), 'Transport');
        add(`${m}-25`, 'ANALYTICS BI CLOUD SEAT', -149.00, 'Software & SaaS');
      });
      add('2026-09-28', 'APEX CONSULTING INV-881', -4000.00, 'Operations');
      add('2026-10-29', 'APEX CONSULTING INV-889', -4000.00, 'Operations');
      add('2026-11-28', 'SHELL VENDOR SERVICES', -8900.00, 'Operations');
      add('2026-12-09', 'LOGISTICS FREIGHT CARRIER', -2519.00, 'Operations');
      add('2026-12-10', 'LOGISTICS FREIGHT CARRIER', -2519.00, 'Operations');
      return { rows, initial: 82000, contrib: 5400 };
    }

    const salary = 4350;
    months.forEach((m, i) => {
      add(`${m}-01`, 'TECHCORP DIRECT DEPOSIT', salary * 0.5, 'Income');
      add(`${m}-15`, 'TECHCORP DIRECT DEPOSIT', salary * 0.5, 'Income');
      add(`${m}-02`, 'SHARED APARTMENT RENT', -1280, 'Housing');
      add(`${m}-05`, 'FEDERAL STUDENT LOAN AUTO', -445.00, 'Debt & Loans');
      add(`${m}-06`, 'METRO CELLULAR UNLIMITED', -(62 + i * 3.0), 'Utilities');
      add(`${m}-08`, 'MUSIC STREAM FAMILY', -16.99, 'Entertainment');
      add(`${m}-10`, 'CLOUD STORAGE + GAMES', -24.99, 'Software & SaaS');
      add(`${m}-11`, 'STREAMFLX STANDARD', -15.49, 'Entertainment');
      add(`${m}-14`, 'CAMPUS FRESH GROCERY', -(186.25 + (i % 3) * 21.4), 'Food & Dining');
      add(`${m}-18`, 'METRO RAIL PASS', -89.00, 'Transport');
      add(`${m}-22`, 'DELIVERY TAKEOUT APP', -(124.80 + i * 16.5), 'Food & Dining');
      add(`${m}-25`, 'PHARMACY & HEALTH', -(48.60 + (i % 2) * 14.2), 'Healthcare');
    });
    add('2026-11-18', 'METRO RAIL PASS', -89.00, 'Transport');
    add('2026-12-03', 'ELECTRONICS FLAGSHIP STORE', -1199.00, 'Shopping');
    return { rows, initial: 6500, contrib: 650 };
  }

  function saveMerchantRule(desc, category) {
    const key = normalizeMerchant(desc);
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype' || !CATEGORIES.includes(category)) return;
    state.merchantRules[key] = category;
    try { localStorage.setItem('aegis_merchant_rules', JSON.stringify(state.merchantRules)); } catch (_) {}
    updateClassifierStatus();
  }

  function updateClassifierStatus() {
    const customCount = Object.keys(state.merchantRules).length;
    $('nbStatus').textContent = `Smart Rules active • ${CLASSIFIER_RULES.length} deterministic category rule sets${customCount ? ` + ${customCount} custom merchant override${customCount === 1 ? '' : 's'}` : ''}`;
  }

  function predictCategory(desc, amount) {
    const num = Number(amount);
    const key = normalizeMerchant(desc);
    if (key && state.merchantRules[key]) {
      if (Number.isFinite(num) && num > 0 && state.merchantRules[key] !== 'Income') return 'Income';
      return state.merchantRules[key];
    }
    if (Number.isFinite(num) && num > 0) return 'Income';
    const text = String(desc || '').trim();
    if (!text) return 'Other';
    for (let i = 0; i < CLASSIFIER_RULES.length; i++) {
      if (CLASSIFIER_RULES[i][1].test(text)) return CLASSIFIER_RULES[i][0];
    }
    return 'Other';
  }

  function updateQuickAddAutoPreview() {
    const opt = $('qaAutoOpt');
    if (!opt) return;
    const desc = $('qaDesc').value.trim();
    const rawAmt = $('qaAmt').value.trim();
    const amt = rawAmt === '' ? -1 : Number(rawAmt);
    if (!desc && rawAmt === '') {
      opt.textContent = 'Auto-Classify';
    } else {
      opt.textContent = `Auto → ${predictCategory(desc, Number.isFinite(amt) ? amt : -1)}`;
    }
  }

  function normalizeMerchant(desc) {
    return String(desc || '')
      .toUpperCase()
      .replace(/[#*]\w+/g, '')
      .replace(/\b(POS|DEBIT|ACH|INV|BATCH|AUTO)\b/g, '')
      .replace(/\d+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function computeAnalytics() {
    const txs = state.transactions;
    const byMonth = {};
    const catSpend = {};
    let grossIncome = 0;
    let grossExpense = 0;

    const merchantMap = {};
    const expenses = [];
    for (let i = 0; i < txs.length; i++) {
      const tx = txs[i];
      const m = tx.date.slice(0, 7);
      if (!byMonth[m]) byMonth[m] = { month: m, income: 0, expense: 0, net: 0 };
      if (tx.amount >= 0) {
        grossIncome += tx.amount;
        byMonth[m].income += tx.amount;
      } else {
        const abs = Math.abs(tx.amount);
        grossExpense += abs;
        byMonth[m].expense += abs;
        catSpend[tx.category] = (catSpend[tx.category] || 0) + abs;
        const key = normalizeMerchant(tx.desc);
        if (!merchantMap[key]) merchantMap[key] = [];
        merchantMap[key].push(tx);
        expenses.push({ date: tx.date, desc: tx.desc, category: tx.category, abs, norm: key, ts: Date.parse(tx.date) || 0 });
      }
    }

    const subs = [];
    const rMonthly = 0.08 / 12;
    const tenYrFactor = (Math.pow(1 + rMonthly, 120) - 1) / rMonthly;

    Object.entries(merchantMap).forEach(([key, list]) => {
      if (list.length < 3) return;
      const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
      let validGaps = 0;
      for (let i = 1; i < sorted.length; i++) {
        const diff = (Date.parse(sorted[i].date) - Date.parse(sorted[i - 1].date)) / 86400000;
        if (diff >= 18 && diff <= 42) validGaps++;
      }
      if (validGaps < 2) return;
      const amounts = sorted.map((t) => Math.abs(t.amount));
      const latest = amounts[amounts.length - 1];
      const first = amounts[0];
      let sum = 0;
      for (let i = 0; i < amounts.length; i++) sum += amounts[i];
      const mean = sum / amounts.length;
      let varSum = 0;
      for (let i = 0; i < amounts.length; i++) varSum += (amounts[i] - mean) ** 2;
      const cv = Math.sqrt(varSum / amounts.length) / (mean || 1);
      if (cv > 0.28) return;

      const driftPct = first > 0 ? ((latest - first) / first) * 100 : 0;
      const cat = sorted[0].category;
      subs.push({
        id: key,
        name: sorted[0].desc,
        category: cat,
        essential: ESSENTIAL_CATS.has(cat),
        monthly: latest,
        count: sorted.length,
        driftPct,
        tenYrCost: latest * tenYrFactor
      });
    });

    subs.sort((a, b) => b.monthly - a.monthly);

    let reclaimedMonthly = 0;
    for (let i = 0; i < subs.length; i++) {
      if (state.killedSubs.has(subs[i].id)) reclaimedMonthly += subs[i].monthly;
    }
    const reclaimedTenYr = reclaimedMonthly * tenYrFactor;

    const months = Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month));
    const numMonths = Math.max(months.length, 1);
    for (let i = 0; i < months.length; i++) {
      months[i].expenseAdj = Math.max(0, months[i].expense - reclaimedMonthly);
      months[i].net = months[i].income - months[i].expenseAdj;
    }

    const adjExpense = Math.max(0, grossExpense - reclaimedMonthly * numMonths);
    const netCashflow = grossIncome - adjExpense;
    const savingsRate = grossIncome > 0 ? (netCashflow / grossIncome) * 100 : 0;

    const digitCounts = new Int32Array(10);
    let digitTotal = 0;
    let expSum = 0;
    for (let i = 0; i < expenses.length; i++) {
      const abs = expenses[i].abs;
      expSum += abs;
      const m = String(abs).replace(/^0+\.?0*/, '').match(/[1-9]/);
      if (m) {
        digitCounts[Number(m[0])]++;
        digitTotal++;
      }
    }

    let chiSq = 0;
    let madSum = 0;
    const benfordRows = [];
    for (let d = 1; d <= 9; d++) {
      const obsPct = digitTotal > 0 ? (digitCounts[d] / digitTotal) * 100 : 0;
      const expPct = BENFORD_EXPECTED[d];
      const expCount = (expPct / 100) * digitTotal;
      if (expCount > 0) chiSq += ((digitCounts[d] - expCount) ** 2) / expCount;
      madSum += Math.abs(obsPct - expPct) / 100;
      benfordRows.push({ digit: d, obsPct, expPct, count: digitCounts[d] });
    }
    const mad = madSum / 9;
    let bfVerdict = 'Close';
    if (mad > 0.015) bfVerdict = 'Non-Conforming';
    else if (mad > 0.012) bfVerdict = 'Marginal';
    else if (mad > 0.006) bfVerdict = 'Acceptable';

    const anomalies = [];
    const expMean = expSum / Math.max(expenses.length, 1);
    let expVar = 0;
    for (let i = 0; i < expenses.length; i++) expVar += (expenses[i].abs - expMean) ** 2;
    const expStd = Math.sqrt(expVar / Math.max(expenses.length, 1)) || 1;

    for (let i = 0; i < expenses.length; i++) {
      const e = expenses[i];
      const z = (e.abs - expMean) / expStd;
      if (z >= 2.2) {
        anomalies.push({
          type: 'Outlier',
          sev: z >= 3.2 ? 'high' : 'med',
          title: e.desc,
          date: e.date,
          amount: e.abs,
          detail: `Z-score ${z.toFixed(2)} above baseline mean (${fmtMoneyExact(expMean)})`
        });
      }
      if (e.abs >= 500 && e.abs % 500 === 0 && e.category !== 'Housing') {
        anomalies.push({
          type: 'Round Invoice',
          sev: e.abs >= 2000 ? 'high' : 'med',
          title: e.desc,
          date: e.date,
          amount: e.abs,
          detail: `Exact multiple of $500 outside housing leases — review invoice documentation`
        });
      }
    }

    expenses.sort((a, b) => a.ts - b.ts);
    let dupCount = 0;
    for (let i = 0; i < expenses.length && dupCount < 300; i++) {
      const limit = Math.min(expenses.length, i + 40);
      for (let j = i + 1; j < limit; j++) {
        const diffDays = (expenses[j].ts - expenses[i].ts) / 86400000;
        if (diffDays > 3) break;
        if (Math.abs(expenses[i].abs - expenses[j].abs) < 0.01 && expenses[i].norm === expenses[j].norm) {
          anomalies.push({
            type: 'Duplicate',
            sev: 'high',
            title: expenses[j].desc,
            date: expenses[j].date,
            amount: expenses[j].abs,
            detail: `Identical charge repeated within ${Math.round(diffDays * 24)}h of ${expenses[i].date}`
          });
          dupCount++;
          break;
        }
      }
    }

    for (let i = 0; i < subs.length; i++) {
      const s = subs[i];
      if (s.driftPct >= 10) {
        anomalies.push({
          type: 'Stealth Inflation',
          sev: s.driftPct >= 20 ? 'med' : 'low',
          title: s.name,
          date: 'Recurring',
          amount: s.monthly,
          detail: `Bill crept up +${s.driftPct.toFixed(1)}% over observed billing cycles`
        });
      }
    }

    const scoreSav = Math.min(40, Math.max(0, savingsRate * 1.4));
    const highCount = anomalies.filter((a) => a.sev === 'high').length;
    const scoreForensic = Math.max(0, 30 - highCount * 7 - (bfVerdict === 'Non-Conforming' ? 10 : 0));
    const activeSubsMonthly = subs.reduce((acc, s) => acc + (state.killedSubs.has(s.id) ? 0 : s.monthly), 0);
    const subRatio = grossIncome > 0 ? (activeSubsMonthly * numMonths) / grossIncome : 0;
    const scoreSub = Math.max(0, 30 - subRatio * 100);
    const healthScore = Math.round(Math.min(100, Math.max(12, scoreSav + scoreForensic + scoreSub)));

    state.analytics = {
      grossIncome,
      grossExpense,
      adjExpense,
      netCashflow,
      monthlyNetAvg: netCashflow / numMonths,
      savingsRate,
      months,
      catSpend,
      subs,
      reclaimedMonthly,
      reclaimedTenYr,
      benford: { rows: benfordRows, chiSq, mad, verdict: bfVerdict, total: digitTotal },
      anomalies,
      healthScore
    };
  }

  const animRafs = new WeakMap();
  function animateValue(el, target, formatter) {
    const prev = animRafs.get(el);
    if (prev) cancelAnimationFrame(prev);
    const start = Number(el.dataset.num || 0);
    el.dataset.num = String(target);
    if (Math.abs(target - start) < 0.01) {
      el.textContent = formatter(target);
      return;
    }
    const t0 = performance.now();
    const dur = 340;
    function step(now) {
      const p = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = formatter(start + (target - start) * eased);
      if (p < 1) animRafs.set(el, requestAnimationFrame(step));
      else animRafs.delete(el);
    }
    animRafs.set(el, requestAnimationFrame(step));
  }

  function renderOverview() {
    const a = state.analytics;
    animateValue($('kpiNetVal'), a.netCashflow, (v) => fmtCurrency(v));
    $('kpiNetFoot').textContent = `Monthly avg ${fmtCurrency(a.monthlyNetAvg)}`;
    $('kpiNetBadge').textContent = a.netCashflow >= 0 ? 'SURPLUS' : 'DEFICIT';
    $('kpiNetBadge').className = `badge ${a.netCashflow >= 0 ? 'good' : 'bad'}`;
    $('cardKpiNet').style.setProperty('--kpi-tone', a.netCashflow >= 0 ? 'var(--good)' : 'var(--bad)');

    animateValue($('kpiSavVal'), a.savingsRate, (v) => `${v.toFixed(1)}%`);
    const savTone = a.savingsRate >= 20 ? 'good' : a.savingsRate >= 10 ? 'warn' : 'bad';
    $('kpiSavBadge').textContent = a.savingsRate >= 20 ? 'STRONG' : a.savingsRate >= 10 ? 'MODERATE' : 'TIGHT';
    $('kpiSavBadge').className = `badge ${savTone}`;
    $('cardKpiSav').style.setProperty('--kpi-tone', `var(--${savTone})`);

    animateValue($('kpiFlagVal'), a.anomalies.length, (v) => `${Math.round(v)}`);
    $('kpiFlagFoot').textContent = `Benford: ${a.benford.verdict}`;
    const hasHigh = a.anomalies.some((x) => x.sev === 'high');
    $('kpiFlagBadge').textContent = hasHigh ? 'ACTION' : 'CLEAR';
    $('kpiFlagBadge').className = `badge ${hasHigh ? 'bad' : 'good'}`;
    $('cardKpiFlag').style.setProperty('--kpi-tone', hasHigh ? 'var(--bad)' : 'var(--good)');

    animateValue($('kpiSubVal'), a.reclaimedMonthly, (v) => `${fmtCurrency(v)}/mo`);
    $('kpiSubFoot').textContent = `10-yr compounded ${fmtCurrency(a.reclaimedTenYr)}`;
    $('kpiSubBadge').textContent = `${state.killedSubs.size} KILLED`;
    $('cardKpiSub').style.setProperty('--kpi-tone', state.killedSubs.size > 0 ? 'var(--good)' : 'var(--accent-2)');

    const circ = 2 * Math.PI * 50;
    const arc = $('healthArc');
    arc.style.strokeDashoffset = String(circ * (1 - a.healthScore / 100));
    arc.style.stroke = a.healthScore >= 75 ? 'var(--good)' : a.healthScore >= 50 ? 'var(--warn)' : 'var(--bad)';
    $('healthScore').textContent = String(a.healthScore);
    $('healthGrade').textContent = a.healthScore >= 85 ? 'EXCELLENT' : a.healthScore >= 70 ? 'SOLID' : a.healthScore >= 50 ? 'WATCH' : 'FRAGILE';

    const topCat = Object.entries(a.catSpend).sort((x, y) => y[1] - x[1])[0];
    const highFlags = a.anomalies.filter((x) => x.sev === 'high').length;
    const insights = [
      `Retaining ${a.savingsRate.toFixed(1)}% of gross inflow (${fmtCurrency(a.monthlyNetAvg)}/mo average surplus).`,
      topCat ? `Largest outflow driver is ${topCat[0]} at ${fmtCurrency(topCat[1])} (${((topCat[1] / Math.max(a.grossExpense, 1)) * 100).toFixed(1)}% of spend).` : 'No expenses recorded yet.',
      highFlags > 0 ? `${highFlags} high-severity forensic alert(s) detected; Benford MAD is ${a.benford.mad.toFixed(4)} (${a.benford.verdict}).` : `Forensic ledger checks clean with Benford MAD ${a.benford.mad.toFixed(4)} (${a.benford.verdict}).`,
      a.reclaimedMonthly > 0 ? `Kill-Switch active: redirecting ${fmtCurrency(a.reclaimedMonthly)}/mo (+${fmtCurrency(a.reclaimedTenYr)} over 10 yrs) into Stress-Tester.` : `Detected ${a.subs.length} recurring charges — test the Subscription Radar to reclaim long-term yield.`
    ];
    $('synthesisList').innerHTML = insights.map((txt) => `<li>${escHtml(txt)}</li>`).join('');

    renderSankey();
    drawTrendChart();
  }

  function allocateHeights(values, totalHeight, minHeight) {
    const n = values.length;
    if (!n) return [];
    const safeMin = Math.min(minHeight, totalHeight / n);
    const sum = values.reduce((a, b) => a + b, 0) || 1;
    const heights = values.map((v) => (v / sum) * totalHeight);
    const locked = new Array(n).fill(false);
    let changed = true;

    while (changed) {
      changed = false;
      let lockedTotal = 0;
      let unlockedValSum = 0;
      let unlockedCount = 0;
      for (let i = 0; i < n; i++) {
        if (locked[i]) lockedTotal += heights[i];
        else { unlockedValSum += values[i]; unlockedCount++; }
      }
      const rem = Math.max(0, totalHeight - lockedTotal);
      for (let i = 0; i < n; i++) {
        if (!locked[i]) {
          const h = unlockedValSum > 0 ? (values[i] / unlockedValSum) * rem : rem / Math.max(1, unlockedCount);
          if (h < safeMin) {
            heights[i] = safeMin;
            locked[i] = true;
            changed = true;
          } else {
            heights[i] = h;
          }
        }
      }
    }
    return heights;
  }

  // Outer-rounded, inner-flush pill paths eliminate sharp exposed corners at ribbon seams
  function leftRoundedRectPath(x, y, w, h, r) {
    const cr = Math.min(r, w, h / 2);
    return `M ${x + cr} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x + cr} ${y + h} Q ${x} ${y + h} ${x} ${y + h - cr} L ${x} ${y + cr} Q ${x} ${y} ${x + cr} ${y} Z`;
  }

  function rightRoundedRectPath(x, y, w, h, r) {
    const cr = Math.min(r, w, h / 2);
    return `M ${x} ${y} L ${x + w - cr} ${y} Q ${x + w} ${y} ${x + w} ${y + cr} L ${x + w} ${y + h - cr} Q ${x + w} ${y + h} ${x + w - cr} ${y + h} L ${x} ${y + h} Z`;
  }

  function renderSankey() {
    const svg = $('svgSankey');
    const a = state.analytics;
    const W = 720;
    const H = 284;
    const leftX = 118, rightX = 468, nodeW = 14;
    const padY = 16, usableH = H - padY * 2;
    const hc = pal.highContrast;

    const sortedCats = Object.entries(a.catSpend).sort((x, y) => y[1] - x[1]);
    const entries = sortedCats.slice(0, 5);
    const otherTotal = sortedCats.slice(5).reduce((s, e) => s + e[1], 0);
    if (otherTotal > 0.01) entries.push(['Other Expenses', otherTotal]);
    if (a.netCashflow > 0) entries.push(['Net Surplus', a.netCashflow]);

    if (!entries.length) {
      svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="${pal.textMuted}" font-size="13">Add transactions to visualize cashflow allocation</text>`;
      return;
    }

    const totalRight = entries.reduce((s, e) => s + e[1], 0) || 1;
    const n = entries.length;
    const leftGap = n > 1 ? 2.5 : 0;
    const rightGap = n > 1 ? 9 : 0;
    const availLeftH = usableH - leftGap * Math.max(n - 1, 0);
    const availRightH = usableH - rightGap * Math.max(n - 1, 0);
    const vals = entries.map((e) => e[1]);

    const leftHeights = allocateHeights(vals, availLeftH, 10);
    const rightHeights = allocateHeights(vals, availRightH, 18);

    const palette = [pal.accent, pal.accent2, pal.accent3, pal.warn, pal.bad, '#22d3ee', pal.good];

    let defs = '<defs>';
    for (let idx = 0; idx < n; idx++) {
      const name = entries[idx][0];
      const color = name === 'Net Surplus' ? pal.good : palette[idx % palette.length];
      defs += `<linearGradient id="skGrad${idx}" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${pal.accent}" stop-opacity="${hc ? 0.50 : 0.28}"/>
        <stop offset="55%" stop-color="${color}" stop-opacity="${hc ? 0.62 : 0.36}"/>
        <stop offset="100%" stop-color="${color}" stop-opacity="${hc ? 0.80 : 0.56}"/>
      </linearGradient>`;
    }
    defs += '</defs>';

    let ribbonsHtml = '';
    let curLeftY = padY;
    let curRightY = padY;
    const x1 = leftX + nodeW - 0.5;
    const x2 = rightX + 0.5;
    const span = x2 - x1;
    const c1 = x1 + span * 0.44;
    const c2 = x1 + span * 0.56;
    const denom = a.grossIncome > 0 ? a.grossIncome : totalRight;

    for (let idx = 0; idx < n; idx++) {
      const [name, val] = entries[idx];
      const lH = leftHeights[idx];
      const rH = rightHeights[idx];
      const color = name === 'Net Surplus' ? pal.good : palette[idx % palette.length];

      const y1a = curLeftY;
      const y1b = curLeftY + lH;
      const y2a = curRightY;
      const y2b = curRightY + rH;

      const fillPath = `M ${x1} ${y1a} C ${c1} ${y1a}, ${c2} ${y2a}, ${x2} ${y2a} L ${x2} ${y2b} C ${c2} ${y2b}, ${c1} ${y1b}, ${x1} ${y1b} Z`;
      const topCurve = `M ${x1} ${y1a + 0.4} C ${c1} ${y1a + 0.4}, ${c2} ${y2a + 0.4}, ${x2} ${y2a + 0.4}`;
      const botCurve = `M ${x1} ${y1b - 0.4} C ${c1} ${y1b - 0.4}, ${c2} ${y2b - 0.4}, ${x2} ${y2b - 0.4}`;
      const rightBar = rightRoundedRectPath(rightX, y2a, nodeW, rH, 5);
      const pct = ((val / denom) * 100).toFixed(1);

      ribbonsHtml += `<g class="sk-group" data-label="${escHtml(name)}" data-val="${fmtCurrency(val)}" data-pct="${pct}%">`;
      ribbonsHtml += `<path d="${fillPath}" fill="url(#skGrad${idx})"/>`;
      ribbonsHtml += `<path d="${topCurve}" fill="none" stroke="${color}" stroke-opacity="${hc ? 0.92 : 0.34}" stroke-width="${hc ? 1.4 : 0.9}"/>`;
      ribbonsHtml += `<path d="${botCurve}" fill="none" stroke="${color}" stroke-opacity="${hc ? 0.78 : 0.22}" stroke-width="${hc ? 1.2 : 0.8}"/>`;
      ribbonsHtml += `<path d="${rightBar}" fill="${color}"/>`;
      ribbonsHtml += `<text x="${rightX + nodeW + 11}" y="${y2a + rH / 2 + 4}" fill="${pal.text}" font-size="11.5" font-weight="600">${escHtml(name)} <tspan fill="${pal.textMuted}" font-family="ui-monospace,monospace" font-weight="500">(${pct}%)</tspan></text>`;
      ribbonsHtml += `</g>`;

      curLeftY += lH + leftGap;
      curRightY += rH + rightGap;
    }

    const leftBar = leftRoundedRectPath(leftX, padY, nodeW, usableH, 6);
    const leftNodeHtml =
      `<path d="${leftBar}" fill="${pal.accent}"/>` +
      `<text x="${leftX - 12}" y="${padY + usableH / 2 - 4}" text-anchor="end" fill="${pal.text}" font-size="12.5" font-weight="700">Total Inflow</text>` +
      `<text x="${leftX - 12}" y="${padY + usableH / 2 + 13}" text-anchor="end" fill="${pal.textMuted}" font-size="11" font-family="ui-monospace,monospace">${fmtCurrency(a.grossIncome)}</text>`;

    svg.innerHTML = defs + ribbonsHtml + leftNodeHtml;

    const groups = svg.querySelectorAll('.sk-group');
    const resetMsg = `Total inflow <strong>${fmtCurrency(a.grossIncome)}</strong> • Hover any flow to inspect breakdown`;
    $('sankeyCallout').innerHTML = resetMsg;

    const groupArr = Array.from(groups);
    let activeIdx = -1;
    const highlight = (idx) => {
      activeIdx = idx;
      if (idx < 0 || idx >= groupArr.length) {
        groupArr.forEach((o) => { o.style.opacity = '1'; });
        $('sankeyCallout').innerHTML = resetMsg;
        return;
      }
      const g = groupArr[idx];
      groupArr.forEach((o, i) => { o.style.opacity = i === idx ? '1' : '0.24'; });
      $('sankeyCallout').innerHTML = `<strong>${escHtml(g.dataset.label)}</strong> <span>${escHtml(g.dataset.val)} • ${escHtml(g.dataset.pct)} of gross inflow</span>`;
    };
    groupArr.forEach((g, idx) => {
      g.addEventListener('pointerenter', () => highlight(idx));
      g.addEventListener('pointerdown', () => highlight(idx));
      g.addEventListener('pointerleave', () => highlight(-1));
    });
    svg.onkeydown = (e) => {
      if (!groupArr.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        highlight(activeIdx < 0 ? 0 : (activeIdx + 1) % groupArr.length);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        highlight(activeIdx < 0 ? groupArr.length - 1 : (activeIdx - 1 + groupArr.length) % groupArr.length);
      } else if (e.key === 'Home') {
        e.preventDefault();
        highlight(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        highlight(groupArr.length - 1);
      } else if (e.key === 'Escape') {
        highlight(-1);
      }
    };
    svg.onblur = () => highlight(-1);
  }

  function setupCanvas(canvas, forcedW = 0, forcedH = 0) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = forcedW || Math.max(260, Math.floor(rect.width));
    const h = forcedH || Math.max(180, Math.floor(rect.height));
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawRoundedBar(ctx, x, y, w, h, r = 5) {
    if (h <= 0.5 || w <= 0.5) return;
    const rad = Math.min(r, w / 2, h);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
  }

  function drawLegend(ctx, items, xStart, y) {
    ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    let x = xStart;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      ctx.fillStyle = it.color;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y - 8, 9, 9, 2.5);
      else ctx.rect(x, y - 8, 9, 9);
      ctx.fill();
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(it.label, x + 14, y);
      x += ctx.measureText(it.label).width + 28;
    }
  }

  function niceScale(minVal, maxVal, tickCount = 4) {
    let lo = Math.min(0, minVal);
    let hi = Math.max(0, maxVal);
    if (hi - lo < 1) hi = lo + 1000;
    const rawStep = (hi - lo) / tickCount;
    const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const norm = rawStep / mag;
    let niceNorm = 1;
    if (norm <= 1) niceNorm = 1;
    else if (norm <= 2) niceNorm = 2;
    else if (norm <= 2.5) niceNorm = 2.5;
    else if (norm <= 5) niceNorm = 5;
    else niceNorm = 10;
    const step = niceNorm * mag;
    const niceMin = Math.floor(lo / step) * step;
    const niceMax = Math.ceil(hi / step) * step;
    const ticks = [];
    for (let v = niceMin; v <= niceMax + step * 0.001; v += step) {
      ticks.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    }
    return { min: niceMin, max: niceMax, step, ticks };
  }

  function getTrendSeries() {
    const months = state.analytics ? state.analytics.months : [];
    if (!months.length) return { series: [], mode: 'month' };
    let mode = state.trendView;
    if (mode === 'auto') {
      if (months.length <= 24) mode = 'month';
      else if (months.length <= 60) mode = 'quarter';
      else mode = 'year';
    }
    if (mode === 'month') {
      return {
        mode: 'month',
        series: months.map((m) => ({
          period: m.month,
          shortLabel: m.month.slice(2),
          income: m.income,
          expenseAdj: m.expenseAdj,
          net: m.net
        }))
      };
    }
    const grouped = new Map();
    for (let i = 0; i < months.length; i++) {
      const m = months[i];
      const yr = m.month.slice(0, 4);
      const key = mode === 'year' ? yr : `${yr} Q${Math.floor((Number(m.month.slice(5, 7)) - 1) / 3) + 1}`;
      let g = grouped.get(key);
      if (!g) {
        g = {
          period: key,
          shortLabel: mode === 'year' ? yr : `'${yr.slice(2)}Q${Math.floor((Number(m.month.slice(5, 7)) - 1) / 3) + 1}`,
          income: 0,
          expenseAdj: 0,
          net: 0
        };
        grouped.set(key, g);
      }
      g.income += m.income;
      g.expenseAdj += m.expenseAdj;
      g.net += m.net;
    }
    return { mode, series: Array.from(grouped.values()) };
  }

  function drawTrendChart(forcedW = 0, forcedH = 0) {
    const canvas = $('canvasTrend');
    const { series, mode } = getTrendSeries();
    const totalMonths = state.analytics ? state.analytics.months.length : 0;
    if (!series.length) return;

    const subEl = $('trendSub');
    if (subEl) {
      const unitName = mode === 'year' ? 'yearly' : mode === 'quarter' ? 'quarterly' : 'monthly';
      const autoNote = state.trendView === 'auto' && mode !== 'month' ? ` (auto-grouped from ${totalMonths} months)` : '';
      subEl.textContent = `${series.length} ${unitName} buckets${autoNote} • Scrub to inspect`;
    }

    const { ctx, w, h } = setupCanvas(canvas, forcedW, forcedH);
    const hc = pal.highContrast;

    let rawMax = 0;
    let rawMin = 0;
    for (let i = 0; i < series.length; i++) {
      const m = series[i];
      if (m.income > rawMax) rawMax = m.income;
      if (m.expenseAdj > rawMax) rawMax = m.expenseAdj;
      if (m.net > rawMax) rawMax = m.net;
      if (m.net < rawMin) rawMin = m.net;
    }
    const scale = niceScale(rawMin, rawMax || 1000, 4);

    ctx.font = '11px ui-monospace, monospace';
    let maxTickW = 42;
    for (let i = 0; i < scale.ticks.length; i++) {
      const tw = ctx.measureText(fmtCurrency(scale.ticks[i], true)).width;
      if (tw > maxTickW) maxTickW = tw;
    }

    const pad = { l: Math.max(58, Math.ceil(maxTickW) + 18), r: 18, t: 28, b: 30 };
    canvas._padL = pad.l;
    canvas._padR = pad.r;
    const cw = Math.max(1, w - pad.l - pad.r);
    const ch = Math.max(1, h - pad.t - pad.b);

    const n = series.length;
    const spanV = (scale.max - scale.min) || 1;
    const yOf = (v) => pad.t + ch - ((v - scale.min) / spanV) * ch;
    const slotW = cw / n;
    const denseMode = slotW < 15;
    const xOf = (i) => denseMode
      ? pad.l + (n === 1 ? cw / 2 : (i / (n - 1)) * cw)
      : pad.l + (i + 0.5) * slotW;
    canvas._isPointAxis = denseMode;

    drawLegend(ctx, [
      { label: 'Inflow', color: pal.good },
      { label: 'Outflow', color: pal.bad },
      { label: 'Net', color: pal.accent }
    ], pad.l, 13);

    // Horizontal grid & clean Y ticks
    ctx.strokeStyle = pal.chartGrid;
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = pal.textMuted;
    for (let i = 0; i < scale.ticks.length; i++) {
      const v = scale.ticks[i];
      const y = yOf(v);
      ctx.beginPath();
      ctx.setLineDash(v === 0 ? [] : [3, 4]);
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.fillText(fmtCurrency(v, true), pad.l - 10, y + 4);
    }

    const y0 = yOf(0);
    if (scale.min < 0) {
      ctx.strokeStyle = pal.borderHover;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pad.l, y0);
      ctx.lineTo(w - pad.r, y0);
      ctx.stroke();
    }

    const hoverIdx = state.hover.trend >= 0 && state.hover.trend < n ? state.hover.trend : -1;

    if (!denseMode) {
      // Hover column band
      if (hoverIdx >= 0) {
        const hx = pad.l + hoverIdx * slotW;
        ctx.fillStyle = pal.chartHoverBand;
        ctx.fillRect(hx + 1.5, pad.t, Math.max(0, slotW - 3), ch);
      }

      // Strictly bounded bars: never wider than slotW
      const barGap = Math.max(1.5, Math.min(6, slotW * 0.08));
      const barW = Math.min(24, Math.max(2, (slotW * 0.68 - barGap) / 2));

      for (let i = 0; i < n; i++) {
        const m = series[i];
        const cx = xOf(i);
        const active = hoverIdx === i;
        const incY = yOf(m.income);
        const expY = yOf(m.expenseAdj);
        const rad = Math.min(4, barW / 2);

        ctx.fillStyle = pal.good;
        ctx.globalAlpha = hc ? 0.94 : (active ? 0.96 : 0.72);
        drawRoundedBar(ctx, cx - barGap / 2 - barW, incY, barW, Math.max(0, y0 - incY), rad);

        ctx.fillStyle = pal.bad;
        ctx.globalAlpha = hc ? 0.94 : (active ? 0.96 : 0.72);
        drawRoundedBar(ctx, cx + barGap / 2, expY, barW, Math.max(0, y0 - expY), rad);
        ctx.globalAlpha = 1;
      }

      // Net cashflow line
      ctx.beginPath();
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = hc ? 3 : 2.4;
      if (hc) ctx.setLineDash([7, 4]);
      for (let i = 0; i < n; i++) {
        const x = xOf(i), y = yOf(series[i].net);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Show all dots only when <= 24 points; otherwise show only active hover marker
      for (let i = 0; i < n; i++) {
        const active = hoverIdx === i;
        if (n > 24 && !active) continue;
        const x = xOf(i), y = yOf(series[i].net);
        if (active && !hc) {
          ctx.beginPath();
          ctx.arc(x, y, 9, 0, Math.PI * 2);
          ctx.fillStyle = pal.accent;
          ctx.globalAlpha = 0.22;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.arc(x, y, active ? 5 : 3.2, 0, Math.PI * 2);
        ctx.fillStyle = pal.accent;
        ctx.fill();
        ctx.strokeStyle = pal.bgSolid;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    } else {
      // Dense time-series mode (> ~36 buckets): crisp lines with subtle area fills & hover crosshair
      const drawAreaLine = (getter, color, width, dash, fillAlpha) => {
        if (fillAlpha > 0 && !hc) {
          ctx.beginPath();
          ctx.moveTo(xOf(0), y0);
          for (let i = 0; i < n; i++) ctx.lineTo(xOf(i), yOf(getter(series[i])));
          ctx.lineTo(xOf(n - 1), y0);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.globalAlpha = fillAlpha;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        for (let i = 0; i < n; i++) {
          const x = xOf(i), y = yOf(getter(series[i]));
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };

      drawAreaLine((m) => m.income, pal.good, hc ? 2.2 : 1.75, [], 0.11);
      drawAreaLine((m) => m.expenseAdj, pal.bad, hc ? 2.2 : 1.75, hc ? [4, 3] : [], 0.09);
      drawAreaLine((m) => m.net, pal.accent, hc ? 2.8 : 2.2, hc ? [7, 4] : [], 0);

      if (hoverIdx >= 0) {
        const x = xOf(hoverIdx);
        ctx.beginPath();
        ctx.strokeStyle = pal.textMuted;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.moveTo(x, pad.t);
        ctx.lineTo(x, pad.t + ch);
        ctx.stroke();
        ctx.setLineDash([]);

        const m = series[hoverIdx];
        const pts = [
          [m.income, pal.good],
          [m.expenseAdj, pal.bad],
          [m.net, pal.accent]
        ];
        for (let k = 0; k < pts.length; k++) {
          ctx.beginPath();
          ctx.arc(x, yOf(pts[k][0]), 4.2, 0, Math.PI * 2);
          ctx.fillStyle = pts[k][1];
          ctx.fill();
          ctx.strokeStyle = pal.bgSolid;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    // Smart non-overlapping X-axis tick labels
    ctx.font = '11px ui-monospace, monospace';
    const sampleW = ctx.measureText(series[0].shortLabel).width;
    const minLabelGap = Math.max(sampleW + 16, 52);
    const maxLabels = Math.max(2, Math.floor(cw / minLabelGap));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    let lastLabelX = -Infinity;

    for (let i = 0; i < n; i++) {
      const isLast = i === n - 1;
      if (i % step !== 0 && !isLast) continue;
      const cx = xOf(i);
      if (cx - lastLabelX < minLabelGap * 0.85) continue;
      const active = hoverIdx === i;
      ctx.fillStyle = active ? pal.text : pal.textMuted;
      ctx.font = active ? '700 11px ui-monospace, monospace' : '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(series[i].shortLabel, cx, h - 10);
      lastLabelX = cx;
    }

    if (hoverIdx >= 0) {
      const m = series[hoverIdx];
      $('trendCallout').innerHTML = `<strong>${escHtml(m.period)}</strong> <span>Inflow ${fmtCurrency(m.income)} • Outflow ${fmtCurrency(m.expenseAdj)} • Net ${fmtCurrency(m.net)}</span>`;
    } else {
      const latest = series[n - 1];
      $('trendCallout').innerHTML = `<strong>Latest (${escHtml(latest.period)})</strong> <span>Inflow ${fmtCurrency(latest.income)} • Outflow ${fmtCurrency(latest.expenseAdj)} • Net ${fmtCurrency(latest.net)}</span>`;
    }
  }

  // Ultra-efficient single-worker Monte Carlo engine:
  // - Uses 1 persistent worker (~18MB overhead vs 180MB for 6 workers)
  // - Reuses a compact typed buffer (<= 6MB even at 50k paths x 30 yrs)
  // - Computes percentiles, CVaR, and histogram inside the worker (< 5KB sent back)
  // - Marsaglia Polar normal RNG + Mulberry32 PRNG (~3x faster than Box-Muller)
  function runSimulationEngine(cfg, scratchState) {
    const { paths, years, initial, monthlyContrib, mu, sigma, infl, shock } = cfg;
    const months = years * 12;
    const stepStride = years <= 12 ? 6 : 12;
    const checkpoints = Math.floor(months / stepStride) + 1;
    const needed = paths * checkpoints;

    if (!scratchState.buf || scratchState.buf.length < needed) {
      scratchState.buf = new Float32Array(needed);
    }
    const buf = scratchState.buf;

    // Fast seeded Mulberry32 + Marsaglia Polar Gaussian generator
    let seed = (Date.now() ^ (paths * 2654435761)) >>> 0;
    const nextU = () => {
      seed = (seed + 0x6D2B79F5) >>> 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let spare = null;
    const randn = () => {
      if (spare !== null) { const s = spare; spare = null; return s; }
      let u = 0, v = 0, s = 0;
      do {
        u = nextU() * 2 - 1;
        v = nextU() * 2 - 1;
        s = u * u + v * v;
      } while (s >= 1 || s === 0);
      const mul = Math.sqrt((-2.0 * Math.log(s)) / s);
      spare = v * mul;
      return u * mul;
    };

    const dt = 1 / 12;
    const drift = (mu - 0.5 * sigma * sigma) * dt;
    const volStep = sigma * Math.sqrt(dt);
    const inflMonthly = Math.pow(1 + infl, dt);
    const freezeMonths = shock >= 0.25 ? 4 : 0;
    const startW = initial * (1 - shock);
    const sampleCount = 12;
    const samples = Array.from({ length: sampleCount }, () => new Float32Array(checkpoints));

    let survived = 0;
    for (let p = 0; p < paths; p++) {
      let w = startW;
      let insolvent = w <= 0;
      let deflator = 1;
      buf[p] = w;
      if (p < sampleCount) samples[p][0] = w;

      for (let m = 1; m <= months; m++) {
        deflator *= inflMonthly;
        let z = randn();
        if (nextU() < 0.025) z *= 2.35;
        const growth = Math.exp(drift + volStep * z);
        const contrib = m <= freezeMonths ? 0 : monthlyContrib;
        w = w * growth + contrib;
        if (w <= 0) { w = 0; insolvent = true; }
        if (m % stepStride === 0) {
          const idx = m / stepStride;
          const realW = w / deflator;
          buf[idx * paths + p] = realW;
          if (p < sampleCount) samples[p][idx] = realW;
        }
      }
      if (!insolvent) survived++;
    }

    const p10 = new Array(checkpoints);
    const p50 = new Array(checkpoints);
    const p90 = new Array(checkpoints);
    const labels = new Array(checkpoints);
    const idx10 = Math.floor(paths * 0.10);
    const idx50 = Math.floor(paths * 0.50);
    const idx90 = Math.floor(paths * 0.90);

    for (let c = 0; c < checkpoints; c++) {
      const slice = buf.subarray(c * paths, (c + 1) * paths);
      slice.sort();
      p10[c] = slice[idx10];
      p50[c] = slice[idx50];
      p90[c] = slice[idx90];
      labels[c] = (c * stepStride) / 12;
    }

    const finals = buf.subarray((checkpoints - 1) * paths, checkpoints * paths);
    const tailCount = Math.max(1, Math.floor(paths * 0.05));
    let tailSum = 0;
    for (let i = 0; i < tailCount; i++) tailSum += finals[i];
    const cvar95 = tailSum / tailCount;

    const maxClip = finals[Math.floor(paths * 0.97)] || 1;
    const bins = 24;
    const binWidth = Math.max(1, maxClip / bins);
    const tailEdge = finals[tailCount];
    const hist = Array.from({ length: bins }, (_, i) => ({
      lo: i * binWidth,
      hi: (i + 1) * binWidth,
      count: 0,
      isTail: (i + 1) * binWidth <= tailEdge
    }));
    for (let i = 0; i < paths; i++) {
      const b = Math.min(bins - 1, Math.floor(finals[i] / binWidth));
      hist[b].count++;
    }

    return {
      survivalRate: (survived / paths) * 100,
      median: p50[checkpoints - 1],
      cvar95,
      p10, p50, p90, labels,
      samples: samples.map((s) => Array.from(s)),
      hist,
      totalPaths: paths,
      years
    };
  }

  const WORKER_SRC = `
    const scratch = { buf: null };
    const runEngine = ${runSimulationEngine.toString()};
    self.onmessage = function(e) {
      const res = runEngine(e.data, scratch);
      res.runId = e.data.runId;
      self.postMessage(res);
    };
  `;

  let mcWorker = null;
  let mcWorkerUrl = null;
  const localScratch = { buf: null };
  try {
    mcWorkerUrl = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'application/javascript' }));
    mcWorker = new Worker(mcWorkerUrl);
  } catch (_) {
    mcWorker = null;
  }

  let mcDebounce = null;
  function scheduleMonteCarlo(forceNow = false) {
    state.mcDirty = true;
    if (!forceNow && state.activeTab !== 'montecarlo') return;
    clearTimeout(mcDebounce);
    mcDebounce = setTimeout(runMonteCarlo, forceNow ? 0 : 90);
  }

  function applyMonteCarloResult(res) {
    state.mcResult = res;
    state.mcDirty = false;
    $('mcSurvival').textContent = `${res.survivalRate.toFixed(1)}%`;
    $('mcSurvival').style.color = res.survivalRate >= 85 ? 'var(--good)' : res.survivalRate >= 65 ? 'var(--warn)' : 'var(--bad)';
    $('mcMedian').textContent = fmtCurrency(res.median, true);
    $('mcCvar').textContent = fmtCurrency(res.cvar95, true);
    $('mcScope').textContent = `${Math.round(res.totalPaths / 1000)}k • ${res.years}y`;
    if (state.activeTab === 'montecarlo') {
      drawMCChart();
      drawHistChart();
    }
  }

  function buildMcPayload(runId) {
    const p = state.mcParams;
    const reclaimed = state.analytics ? state.analytics.reclaimedMonthly : 0;
    return {
      runId,
      paths: p.paths,
      years: p.years,
      initial: p.initial,
      monthlyContrib: p.contrib + reclaimed,
      mu: p.returnRate / 100,
      sigma: p.vol / 100,
      infl: p.infl / 100,
      shock: p.shock / 100
    };
  }

  function runMonteCarlo() {
    const runId = ++state.mcRunId;
    const payload = buildMcPayload(runId);

    if (!mcWorker) {
      const res = runSimulationEngine(payload, localScratch);
      applyMonteCarloResult(res);
      return;
    }

    mcWorker.onmessage = (ev) => {
      if (ev.data.runId !== state.mcRunId) return;
      applyMonteCarloResult(ev.data);
    };
    mcWorker.onerror = () => {
      mcWorker = null;
      const res = runSimulationEngine(payload, localScratch);
      applyMonteCarloResult(res);
    };
    mcWorker.postMessage(payload);
  }

  function ensureMonteCarloSync() {
    if (!state.mcResult || state.mcDirty) {
      const payload = buildMcPayload(++state.mcRunId);
      const res = runSimulationEngine(payload, localScratch);
      applyMonteCarloResult(res);
    }
  }

  function drawMCChart(forcedW = 0, forcedH = 0) {
    const res = state.mcResult;
    if (!res) return;
    const canvas = $('canvasMC');
    const { ctx, w, h } = setupCanvas(canvas, forcedW, forcedH);
    const pad = { l: 62, r: 20, t: 28, b: 30 };
    const cw = w - pad.l - pad.r;
    const ch = h - pad.t - pad.b;

    const maxV = Math.max(...res.p90, 1000) * 1.08;
    const n = res.labels.length;
    const xOf = (i) => pad.l + (i / Math.max(n - 1, 1)) * cw;
    const yOf = (v) => pad.t + ch - (Math.min(maxV, Math.max(0, v)) / maxV) * ch;
    const hc = pal.highContrast;

    drawLegend(ctx, [
      { label: 'P90 Upside', color: pal.good },
      { label: 'P50 Median', color: pal.accent },
      { label: 'P10 Downside', color: pal.bad }
    ], pad.l, 13);

    ctx.strokeStyle = pal.chartGrid;
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = pal.textMuted;

    for (let i = 0; i <= 4; i++) {
      const v = (maxV * i) / 4;
      const y = yOf(v);
      ctx.beginPath();
      ctx.setLineDash(i === 0 ? [] : [3, 4]);
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.fillText(fmtCurrency(v, true), pad.l - 10, y + 4);
    }

    const tickEvery = Math.max(1, Math.floor(n / 6));
    for (let i = 0; i < n; i += tickEvery) {
      ctx.textAlign = 'center';
      ctx.fillText(`Y${res.labels[i].toFixed(0)}`, xOf(i), h - 10);
    }

    ctx.beginPath();
    for (let i = 0; i < n; i++) i === 0 ? ctx.moveTo(xOf(i), yOf(res.p90[i])) : ctx.lineTo(xOf(i), yOf(res.p90[i]));
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(xOf(i), yOf(res.p10[i]));
    ctx.closePath();
    if (!hc) {
      const fanGrad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ch);
      fanGrad.addColorStop(0, pal.good);
      fanGrad.addColorStop(0.5, pal.accent);
      fanGrad.addColorStop(1, pal.bad);
      ctx.fillStyle = fanGrad;
      ctx.globalAlpha = 0.14;
    } else {
      ctx.fillStyle = pal.accent;
      ctx.globalAlpha = 0.12;
    }
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.strokeStyle = pal.accent2;
    ctx.lineWidth = 1;
    ctx.globalAlpha = hc ? 0.28 : 0.20;
    for (let k = 0; k < res.samples.length; k++) {
      const s = res.samples[k];
      ctx.beginPath();
      for (let i = 0; i < s.length; i++) i === 0 ? ctx.moveTo(xOf(i), yOf(s[i])) : ctx.lineTo(xOf(i), yOf(s[i]));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const strokeLine = (arr, color, width, dash = []) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      for (let i = 0; i < arr.length; i++) i === 0 ? ctx.moveTo(xOf(i), yOf(arr[i])) : ctx.lineTo(xOf(i), yOf(arr[i]));
      ctx.stroke();
      ctx.setLineDash([]);
    };

    strokeLine(res.p90, pal.good, hc ? 2.5 : 2, hc ? [8, 4] : [5, 4]);
    strokeLine(res.p50, pal.accent, hc ? 3.2 : 2.8, []);
    strokeLine(res.p10, pal.bad, hc ? 2.5 : 2, hc ? [3, 3] : [4, 4]);

    if (state.hover.mc >= 0 && state.hover.mc < n) {
      const i = state.hover.mc;
      const x = xOf(i);
      ctx.beginPath();
      ctx.strokeStyle = pal.textMuted;
      ctx.setLineDash([3, 3]);
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ch);
      ctx.stroke();
      ctx.setLineDash([]);
      const pts = [res.p90[i], res.p50[i], res.p10[i]];
      const cols = [pal.good, pal.accent, pal.bad];
      for (let idx = 0; idx < 3; idx++) {
        ctx.beginPath();
        ctx.arc(x, yOf(pts[idx]), 4.5, 0, Math.PI * 2);
        ctx.fillStyle = cols[idx];
        ctx.fill();
        ctx.strokeStyle = pal.bgSolid;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      $('mcCallout').innerHTML = `<strong>Year ${res.labels[i].toFixed(1)}</strong> <span>P90 ${fmtCurrency(res.p90[i], true)} • Median ${fmtCurrency(res.p50[i], true)} • P10 ${fmtCurrency(res.p10[i], true)}</span>`;
    }
  }

  function drawHistChart(forcedW = 0, forcedH = 0) {
    const res = state.mcResult;
    if (!res) return;
    const canvas = $('canvasHist');
    const { ctx, w, h } = setupCanvas(canvas, forcedW, forcedH);
    const pad = { l: 48, r: 18, t: 26, b: 28 };
    const cw = w - pad.l - pad.r;
    const ch = h - pad.t - pad.b;
    const hc = pal.highContrast;

    drawLegend(ctx, [
      { label: 'Core Distribution', color: pal.accent },
      { label: '5% Tail Risk', color: pal.bad }
    ], pad.l, 13);

    const maxC = Math.max(...res.hist.map((b) => b.count), 1);
    const bw = cw / res.hist.length;

    ctx.strokeStyle = pal.chartGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t + ch);
    ctx.lineTo(w - pad.r, pad.t + ch);
    ctx.stroke();

    for (let i = 0; i < res.hist.length; i++) {
      const b = res.hist[i];
      const bh = (b.count / maxC) * ch;
      const x = pad.l + i * bw + 1.5;
      const y = pad.t + ch - bh;
      const active = state.hover.hist === i;
      if (active) {
        ctx.fillStyle = pal.chartHoverBand;
        ctx.fillRect(pad.l + i * bw, pad.t, bw, ch);
      }
      ctx.fillStyle = b.isTail ? pal.bad : pal.accent;
      ctx.globalAlpha = active ? 1 : (hc ? 0.92 : 0.72);
      drawRoundedBar(ctx, x, y, Math.max(2, bw - 3), bh, 3);
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = pal.textMuted;
    ctx.font = '10.5px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(fmtCurrency(res.hist[0].lo, true), pad.l, h - 8);
    ctx.textAlign = 'center';
    ctx.fillText(fmtCurrency(res.hist[Math.floor(res.hist.length / 2)].lo, true), pad.l + cw / 2, h - 8);
    ctx.textAlign = 'right';
    ctx.fillText(fmtCurrency(res.hist[res.hist.length - 1].hi, true), w - pad.r, h - 8);

    if (state.hover.hist >= 0 && state.hover.hist < res.hist.length) {
      const b = res.hist[state.hover.hist];
      const pct = ((b.count / res.totalPaths) * 100).toFixed(2);
      $('histCallout').innerHTML = `<strong>${fmtCurrency(b.lo, true)} – ${fmtCurrency(b.hi, true)}</strong> <span>${pct}% probability (${b.count.toLocaleString()} paths)</span>`;
    }
  }

  function renderForensic() {
    const a = state.analytics;
    const bf = a.benford;
    $('bfChi').textContent = bf.chiSq.toFixed(2);
    $('bfMad').textContent = bf.mad.toFixed(4);
    $('bfGrade').textContent = bf.verdict;
    $('bfGrade').style.color = bf.verdict === 'Non-Conforming' ? 'var(--bad)' : bf.verdict === 'Marginal' ? 'var(--warn)' : 'var(--good)';

    if (state.activeTab === 'forensic') drawBenfordChart();

    const types = ['ALL', 'Outlier', 'Duplicate', 'Round Invoice', 'Stealth Inflation'];
    $('anomalyPills').innerHTML = types.map((t) => {
      const cnt = t === 'ALL' ? a.anomalies.length : a.anomalies.filter((x) => x.type === t).length;
      return `<button class="pill-btn ${state.anomalyFilter === t ? 'active' : ''}" type="button" data-afilter="${t}">${t} (${cnt})</button>`;
    }).join('');

    const filtered = state.anomalyFilter === 'ALL' ? a.anomalies : a.anomalies.filter((x) => x.type === state.anomalyFilter);
    const visibleAnoms = filtered.slice(0, 150);
    const extraNote = filtered.length > 150
      ? `<div class="queue-item sev-low"><div><div class="queue-title">Showing top 150 of ${filtered.length.toLocaleString()} alerts</div><div class="queue-meta">Export CSV/JSON to inspect the complete list.</div></div></div>`
      : '';
    $('anomalyQueue').innerHTML = visibleAnoms.length
      ? extraNote + visibleAnoms.map((x) => `
          <div class="queue-item sev-${x.sev}">
            <div>
              <div class="queue-title">${escHtml(x.title)} <span class="badge ${x.sev === 'high' ? 'bad' : x.sev === 'med' ? 'warn' : 'info'}">${escHtml(x.type)}</span></div>
              <div class="queue-meta">${escHtml(x.date)} • ${escHtml(x.detail)}</div>
            </div>
            <div class="queue-amt">${fmtMoneyExact(x.amount)}</div>
          </div>`).join('')
      : `<div class="queue-item sev-low"><div><div class="queue-title">No alerts in this filter</div><div class="queue-meta">Ledger passes current forensic threshold.</div></div></div>`;
  }

  function drawBenfordChart(forcedW = 0, forcedH = 0) {
    const bf = state.analytics ? state.analytics.benford : null;
    if (!bf) return;
    const canvas = $('canvasBenford');
    const { ctx, w, h } = setupCanvas(canvas, forcedW, forcedH);
    const pad = { l: 48, r: 18, t: 28, b: 30 };
    const cw = w - pad.l - pad.r;
    const ch = h - pad.t - pad.b;

    drawLegend(ctx, [
      { label: 'Observed', color: pal.accent },
      { label: 'Benford Curve', color: pal.warn },
      { label: 'Deviation >7%', color: pal.bad }
    ], pad.l, 13);

    const maxP = Math.max(36, ...bf.rows.map((r) => r.obsPct)) * 1.08;
    const yOf = (v) => pad.t + ch - (v / maxP) * ch;
    const step = cw / 9;
    const hc = pal.highContrast;

    ctx.strokeStyle = pal.chartGrid;
    ctx.fillStyle = pal.textMuted;
    ctx.font = '11px ui-monospace, monospace';
    for (let p = 0; p <= 4; p++) {
      const v = (maxP * p) / 4;
      const y = yOf(v);
      ctx.beginPath();
      ctx.setLineDash(p === 0 ? [] : [3, 4]);
      ctx.moveTo(pad.l, y);
      ctx.lineTo(w - pad.r, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.fillText(`${v.toFixed(0)}%`, pad.l - 8, y + 4);
    }

    if (state.hover.benford >= 0 && state.hover.benford < 9) {
      ctx.fillStyle = pal.chartHoverBand;
      ctx.fillRect(pad.l + state.hover.benford * step + 2, pad.t, Math.max(0, step - 4), ch);
    }

    for (let i = 0; i < bf.rows.length; i++) {
      const r = bf.rows[i];
      const cx = pad.l + i * step + step / 2;
      const bw = Math.min(34, step * 0.56);
      const dev = Math.abs(r.obsPct - r.expPct);
      const active = state.hover.benford === i;
      ctx.fillStyle = dev > 7 ? pal.bad : pal.accent;
      ctx.globalAlpha = active ? 1 : (hc ? 0.92 : 0.72);
      const y = yOf(r.obsPct);
      drawRoundedBar(ctx, cx - bw / 2, y, bw, Math.max(0, pad.t + ch - y), 4);
      ctx.globalAlpha = 1;

      ctx.fillStyle = active ? pal.text : pal.textMuted;
      ctx.font = active ? '700 11px ui-monospace, monospace' : '11px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(String(r.digit), cx, h - 10);
    }

    ctx.beginPath();
    ctx.strokeStyle = pal.warn;
    ctx.lineWidth = hc ? 3 : 2.4;
    if (hc) ctx.setLineDash([6, 4]);
    for (let i = 0; i < bf.rows.length; i++) {
      const cx = pad.l + i * step + step / 2;
      const y = yOf(bf.rows[i].expPct);
      i === 0 ? ctx.moveTo(cx, y) : ctx.lineTo(cx, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    for (let i = 0; i < bf.rows.length; i++) {
      const cx = pad.l + i * step + step / 2;
      const active = state.hover.benford === i;
      ctx.beginPath();
      ctx.arc(cx, yOf(bf.rows[i].expPct), active ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = pal.warn;
      ctx.fill();
      ctx.strokeStyle = pal.bgSolid;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    if (state.hover.benford >= 0 && state.hover.benford < 9) {
      const r = bf.rows[state.hover.benford];
      $('benfordCallout').innerHTML = `<strong>Digit ${r.digit}</strong> <span>Observed ${r.obsPct.toFixed(1)}% (${r.count}) • Benford Expected ${r.expPct.toFixed(1)}%</span>`;
    }
  }

  function renderSubs() {
    const a = state.analytics;
    $('subSummaryText').textContent = `${a.subs.length} recurring charges detected • ${fmtCurrency(a.reclaimedMonthly)}/mo reclaimed (${fmtCurrency(a.reclaimedTenYr)} 10-yr opportunity value)`;

    if (!a.subs.length) {
      $('subGrid').innerHTML = `<div class="queue-item sev-low"><div><div class="queue-title">No recurring subscriptions detected</div><div class="queue-meta">Import 3+ months of transactions to detect recurring billing cycles automatically.</div></div></div>`;
      return;
    }

    $('subGrid').innerHTML = a.subs.map((s) => {
      const killed = state.killedSubs.has(s.id);
      return `
        <div class="sub-card ${killed ? 'killed' : ''}">
          <div class="sub-head">
            <div>
              <div class="sub-name">${escHtml(s.name)}</div>
              <div class="sub-cadence">${escHtml(s.category)} • ${s.count} cycles${s.driftPct >= 5 ? ` • +${s.driftPct.toFixed(0)}% creep` : ''}</div>
            </div>
            <span class="badge ${s.essential ? 'info' : 'warn'}">${s.essential ? 'ESSENTIAL' : 'DISCRETIONARY'}</span>
          </div>
          <div class="sub-metrics">
            <div>
              <div class="sub-m-label">Monthly</div>
              <div class="sub-m-val">${fmtMoneyExact(s.monthly)}</div>
            </div>
            <div>
              <div class="sub-m-label">10-Yr Value @8%</div>
              <div class="sub-m-val">${fmtCurrency(s.tenYrCost)}</div>
            </div>
          </div>
          <button class="sub-toggle" type="button" data-sub-id="${escHtml(s.id)}">
            ${killed ? 'Restored to Savings • Click to Reactivate' : 'Kill Subscription & Redirect to Wealth'}
          </button>
        </div>`;
    }).join('');
  }

  function renderLedger() {
    const q = state.ledgerSearch.toLowerCase();
    const cat = state.ledgerCat;
    const { key, dir } = state.ledgerSort;

    document.querySelectorAll('table.ledger thead th[data-sort]').forEach((th) => {
      const btn = th.querySelector('.th-sort-btn');
      if (!btn) return;
      const base = th.dataset.label || btn.textContent.replace(/\s*[▲▼]$/, '');
      th.dataset.label = base;
      const active = th.dataset.sort === key;
      th.classList.toggle('sorted', active);
      th.setAttribute('aria-sort', active ? (dir === 1 ? 'ascending' : 'descending') : 'none');
      btn.textContent = active ? `${base} ${dir === 1 ? '▲' : '▼'}` : base;
    });

    const rows = state.transactions.filter((r) => {
      if (cat !== 'ALL' && r.category !== cat) return false;
      if (q && !(`${r.desc} ${r.date} ${r.category}`.toLowerCase().includes(q))) return false;
      return true;
    });

    rows.sort((a, b) => {
      if (key === 'amount') return (a.amount - b.amount) * dir;
      return String(a[key]).localeCompare(String(b[key])) * dir;
    });

    const PAGE_SIZE = 100;
    const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (state.ledgerPage > totalPages) state.ledgerPage = totalPages;
    if (state.ledgerPage < 1) state.ledgerPage = 1;
    const start = (state.ledgerPage - 1) * PAGE_SIZE;
    const pageRows = rows.slice(start, start + PAGE_SIZE);

    $('ledgerCount').textContent = `${rows.length.toLocaleString()} rows`;
    $('ledgerPageInfo').textContent = `${state.ledgerPage} / ${totalPages}`;
    $('btnPagePrev').disabled = state.ledgerPage <= 1;
    $('btnPageNext').disabled = state.ledgerPage >= totalPages;

    $('ledgerBody').innerHTML = pageRows.map((r) => {
      const opts = CATEGORIES.map((c) => `<option value="${escHtml(c)}"${c === r.category ? ' selected' : ''}>${escHtml(c)}</option>`).join('');
      return `
      <tr>
        <td style="font-family:var(--font-mono); white-space:nowrap;">${escHtml(r.date)}</td>
        <td>${escHtml(r.desc)}</td>
        <td>
          <select class="cat-select" data-tx-id="${escHtml(r.id)}" aria-label="Category for ${escHtml(r.desc)}">${opts}</select>
        </td>
        <td class="${r.amount >= 0 ? 'amt-pos' : 'amt-neg'}" style="text-align:right; white-space:nowrap;">
          ${r.amount >= 0 ? '+' : ''}${fmtMoneyExact(r.amount)}
        </td>
        <td style="text-align:center;">
          <button class="row-del" type="button" data-del-id="${escHtml(r.id)}" title="Delete row" aria-label="Delete ${escHtml(r.desc)}">&times;</button>
        </td>
      </tr>`;
    }).join('');
  }

  function parseCSV(text) {
    const rows = [];
    let cur = '', inQuotes = false, row = [];
    for (let i = 0; i < text.length; i++) {
      const ch = text[i], next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') { cur += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cur += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cur.trim()); cur = ''; }
        else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && next === '\n') i++;
          row.push(cur.trim());
          if (row.some((cell) => cell !== '')) rows.push(row);
          row = []; cur = '';
        } else cur += ch;
      }
    }
    if (cur !== '' || row.length) {
      row.push(cur.trim());
      if (row.some((c) => c !== '')) rows.push(row);
    }
    return rows;
  }

  const MONTH_MAP = { jan:'01', feb:'02', mar:'03', apr:'04', may:'05', jun:'06', jul:'07', aug:'08', sep:'09', oct:'10', nov:'11', dec:'12' };
  function parseDateToISO(raw) {
    const s = String(raw || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const dmyMon = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{2,4})$/);
    if (dmyMon) {
      const dd = dmyMon[1].padStart(2, '0');
      const mm = MONTH_MAP[dmyMon[2].slice(0, 3).toLowerCase()] || '01';
      const yy = dmyMon[3].length === 2 ? `20${dmyMon[3]}` : dmyMon[3];
      return `${yy}-${mm}-${dd}`;
    }
    const slash = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2,4})$/);
    if (slash) {
      const a = Number(slash[1]), b = Number(slash[2]);
      const yy = slash[3].length === 2 ? `20${slash[3]}` : slash[3];
      const mm = (a > 12 ? b : a).toString().padStart(2, '0');
      const dd = (a > 12 ? a : b).toString().padStart(2, '0');
      return `${yy}-${mm}-${dd}`;
    }
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    return '2026-12-01';
  }

  function parseMoney(raw) {
    if (raw == null || raw === '') return 0;
    const cleaned = String(raw).replace(/[$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
  function handleCSVImport(file) {
    if (!file || file.size > MAX_IMPORT_BYTES) {
      showToast('CSV file exceeds the 25 MB local safety limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCSV(String(reader.result || ''));
      if (parsed.length < 2) { showToast('CSV appears empty or invalid.'); return; }
      const header = parsed[0].map((h) => h.toLowerCase().trim());
      const iDate = header.findIndex((h) => h.includes('date'));
      const iDesc = header.findIndex((h) => h.includes('desc') || h.includes('merchant') || h.includes('name') || h.includes('particular') || h.includes('narration'));
      const iAmt  = header.findIndex((h) => h.includes('amount') || h.includes('val'));
      const iDep  = header.findIndex((h) => h.includes('deposit') || h.includes('credit') || h.includes('inflow'));
      const iWdr  = header.findIndex((h) => h.includes('withdraw') || h.includes('debit') || h.includes('outflow'));
      const iCat  = header.findIndex((h) => h.includes('cat'));

      const hasSplit = iDep >= 0 || iWdr >= 0;
      if (iDate < 0 || iDesc < 0 || (iAmt < 0 && !hasSplit)) {
        showToast('CSV must include date, description, and amount (or deposits/withdrawals) columns.');
        return;
      }

      const predCache = new Map();
      const imported = [];
      const tsBase = Date.now();
      for (let r = 1; r < parsed.length; r++) {
        const cols = parsed[r];
        let rawAmt = NaN;
        if (iAmt >= 0) {
          rawAmt = parseMoney(cols[iAmt]);
        } else {
          const dep = iDep >= 0 ? parseMoney(cols[iDep]) : 0;
          const wdr = iWdr >= 0 ? parseMoney(cols[iWdr]) : 0;
          if (Number.isFinite(dep) || Number.isFinite(wdr)) {
            rawAmt = (Number.isFinite(dep) ? Math.abs(dep) : 0) - (Number.isFinite(wdr) ? Math.abs(wdr) : 0);
          }
        }
        if (!Number.isFinite(rawAmt) || rawAmt === 0) continue;
        const desc = cols[iDesc] || 'Imported Transaction';
        const date = parseDateToISO(cols[iDate]);
        let cat;
        if (iCat >= 0 && CATEGORIES.includes(cols[iCat])) {
          cat = cols[iCat];
        } else if (rawAmt > 0) {
          cat = 'Income';
        } else {
          cat = predCache.get(desc);
          if (!cat) {
            cat = predictCategory(desc, rawAmt);
            predCache.set(desc, cat);
          }
        }
        imported.push({ id: `csv_${tsBase}_${r}`, date, desc, amount: Number(rawAmt.toFixed(2)), category: cat });
      }
      if (!imported.length) { showToast('No valid rows found in CSV.'); return; }
      state.transactions = imported;
      state.killedSubs.clear();
      state.ledgerPage = 1;
      state.hover.trend = -1;
      refreshAll();
      showToast(`Imported ${imported.length.toLocaleString()} transactions locally.`);
    };
    reader.readAsText(file);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCanvasPNG(canvasId, filename, title) {
    const src = $(canvasId);
    const out = document.createElement('canvas');
    const pad = 28;
    out.width = src.width + pad * 2;
    out.height = src.height + pad * 2 + 28;
    const ctx = out.getContext('2d');
    ctx.fillStyle = pal.bgSolid;
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = pal.text;
    ctx.font = 'bold 20px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(title, pad, pad + 14);
    ctx.drawImage(src, pad, pad + 32);
    out.toBlob((blob) => {
      if (blob) { downloadBlob(blob, filename); showToast(`Downloaded ${filename}`); }
    }, 'image/png');
  }

  function exportSankeySVG() {
    const svg = $('svgSankey').cloneNode(true);
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '720');
    bg.setAttribute('height', '284');
    bg.setAttribute('fill', pal.bgSolid);
    svg.insertBefore(bg, svg.firstChild);
    const str = new XMLSerializer().serializeToString(svg);
    downloadBlob(new Blob([str], { type: 'image/svg+xml' }), 'aegistwin-cashflow-sankey.svg');
    showToast('Downloaded aegistwin-cashflow-sankey.svg');
  }

  function toCSV(headers, rows) {
    const esc = (v) => {
      let s = String(v ?? '');
      // Prevent CSV Formula Injection (DDE) while preserving valid negative numbers
      if (/^[=+@\t\r]/.test(s) || (s.startsWith('-') && !Number.isFinite(Number(s)))) {
        s = "'" + s;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };
    return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  }

  function handleExportAction(type) {
    const a = state.analytics;
    if (!a) return;
    if (type === 'mc-png' || type === 'mc-csv' || type === 'hist-png') ensureMonteCarloSync();
    const mc = state.mcResult;

    if (type === 'synthesis-md') {
      const md = [
        `# AegisTwin Digital Twin Synthesis (${state.profileId})`,
        ``,
        `- **Health Score:** ${a.healthScore}/100`,
        `- **Net Cashflow:** ${fmtCurrency(a.netCashflow)} (${fmtCurrency(a.monthlyNetAvg)}/mo avg)`,
        `- **Savings Rate:** ${a.savingsRate.toFixed(1)}%`,
        `- **Forensic Alerts:** ${a.anomalies.length} (Benford: ${a.benford.verdict}, MAD ${a.benford.mad.toFixed(4)})`,
        `- **Reclaimed Yield:** ${fmtCurrency(a.reclaimedMonthly)}/mo (${fmtCurrency(a.reclaimedTenYr)} 10-yr @ 8%)`,
        ``,
        `## Diagnostics`,
        ...Array.from($('synthesisList').querySelectorAll('li')).map((li) => `- ${li.textContent}`)
      ].join('\n');
      downloadBlob(new Blob([md], { type: 'text/markdown' }), `aegistwin-synthesis-${state.profileId}.md`);
      showToast('Downloaded Synthesis Markdown.');
    } else if (type === 'kpi-json') {
      const payload = {
        profile: state.profileId,
        healthScore: a.healthScore,
        grossIncome: a.grossIncome,
        adjustedExpense: a.adjExpense,
        netCashflow: a.netCashflow,
        monthlyNetAvg: a.monthlyNetAvg,
        savingsRate: a.savingsRate,
        reclaimedMonthly: a.reclaimedMonthly,
        reclaimedTenYr: a.reclaimedTenYr,
        benford: { chiSq: a.benford.chiSq, mad: a.benford.mad, verdict: a.benford.verdict },
        anomalyCount: a.anomalies.length
      };
      downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `aegistwin-kpis-${state.profileId}.json`);
      showToast('Downloaded KPI Metrics JSON.');
    } else if (type === 'sankey-svg') {
      exportSankeySVG();
    } else if (type === 'trend-png') {
      exportCanvasPNG('canvasTrend', 'aegistwin-monthly-trend.png', 'Monthly Cashflow Trend');
    } else if (type === 'trend-csv') {
      const { series, mode } = getTrendSeries();
      const csv = toCSV(['Period', 'Inflow', 'Outflow_Adjusted', 'Net'], series.map((m) => [m.period, m.income.toFixed(2), m.expenseAdj.toFixed(2), m.net.toFixed(2)]));
      downloadBlob(new Blob([csv], { type: 'text/csv' }), `aegistwin-cashflow-${mode}.csv`);
      showToast(`Downloaded ${mode} cashflow trend CSV.`);
    } else if (type === 'mc-png') {
      exportCanvasPNG('canvasMC', 'aegistwin-monte-carlo.png', 'Stochastic Wealth Fan Chart (Real $)');
    } else if (type === 'mc-csv' && mc) {
      const csv = toCSV(['Year', 'P10_Real', 'P50_Median_Real', 'P90_Real'], mc.labels.map((y, i) => [y.toFixed(2), mc.p10[i].toFixed(2), mc.p50[i].toFixed(2), mc.p90[i].toFixed(2)]));
      downloadBlob(new Blob([csv], { type: 'text/csv' }), 'aegistwin-monte-carlo-percentiles.csv');
      showToast('Downloaded Monte Carlo percentiles CSV.');
    } else if (type === 'hist-png') {
      exportCanvasPNG('canvasHist', 'aegistwin-wealth-distribution.png', 'Terminal Real Wealth Distribution');
    } else if (type === 'benford-png') {
      exportCanvasPNG('canvasBenford', 'aegistwin-benford-audit.png', "Benford's Law First-Digit Audit");
    } else if (type === 'benford-csv') {
      const csv = toCSV(['Leading_Digit', 'Count', 'Observed_Pct', 'Benford_Expected_Pct'], a.benford.rows.map((r) => [r.digit, r.count, r.obsPct.toFixed(2), r.expPct.toFixed(3)]));
      downloadBlob(new Blob([csv], { type: 'text/csv' }), 'aegistwin-benford-audit.csv');
      showToast('Downloaded Benford table CSV.');
    } else if (type === 'anomalies-csv') {
      const csv = toCSV(['Type', 'Severity', 'Date', 'Merchant', 'Amount', 'Detail'], a.anomalies.map((x) => [x.type, x.sev, x.date, x.title, x.amount.toFixed(2), x.detail]));
      downloadBlob(new Blob([csv], { type: 'text/csv' }), 'aegistwin-forensic-anomalies.csv');
      showToast('Downloaded forensic anomalies CSV.');
    } else if (type === 'anomalies-json') {
      downloadBlob(new Blob([JSON.stringify(a.anomalies, null, 2)], { type: 'application/json' }), 'aegistwin-forensic-anomalies.json');
      showToast('Downloaded forensic anomalies JSON.');
    } else if (type === 'subs-csv') {
      const csv = toCSV(['Merchant', 'Category', 'Essential', 'Monthly_Cost', 'Ten_Yr_Value_8pct', 'Killed'], a.subs.map((s) => [s.name, s.category, s.essential, s.monthly.toFixed(2), s.tenYrCost.toFixed(2), state.killedSubs.has(s.id)]));
      downloadBlob(new Blob([csv], { type: 'text/csv' }), 'aegistwin-subscriptions.csv');
      showToast('Downloaded subscriptions CSV.');
    } else if (type === 'ledger-csv') {
      const csv = toCSV(['Date', 'Description', 'Category', 'Amount'], state.transactions.map((r) => [r.date, r.desc, r.category, r.amount.toFixed(2)]));
      downloadBlob(new Blob([csv], { type: 'text/csv' }), `aegistwin-ledger-${state.profileId}.csv`);
      showToast('Downloaded ledger CSV.');
    } else if (type === 'ledger-json') {
      downloadBlob(new Blob([JSON.stringify(state.transactions, null, 2)], { type: 'application/json' }), `aegistwin-ledger-${state.profileId}.json`);
      showToast('Downloaded ledger JSON.');
    }
  }

  function exportFullReportHTML() {
    ensureMonteCarloSync();
    const a = state.analytics;
    const mc = state.mcResult;
    drawTrendChart(840, 320);
    drawMCChart(840, 340);
    drawBenfordChart(840, 300);
    const imgTrend = $('canvasTrend').toDataURL('image/png');
    const imgMC = $('canvasMC').toDataURL('image/png');
    const imgBF = $('canvasBenford').toDataURL('image/png');
    const sankeyMarkup = $('svgSankey').outerHTML;

    requestAnimationFrame(() => {
      if (state.activeTab === 'overview') drawTrendChart();
      if (state.activeTab === 'montecarlo') { drawMCChart(); drawHistChart(); }
      if (state.activeTab === 'forensic') drawBenfordChart();
    });

    const safeBg = /^#[0-9a-fA-F]{3,8}$|^rgb\(\d+,\s*\d+,\s*\d+\)$/.test(pal.bgSolid) ? pal.bgSolid : '#0b1120';
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><title>AegisTwin Executive Report</title>
    <style>
      body{font-family:ui-sans-serif,system-ui,sans-serif;max-width:960px;margin:28px auto;padding:0 20px;color:#0f172a;background:#f8fafc;line-height:1.5}
      h1,h2{letter-spacing:-0.02em} .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0}
      .card{background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:14px} .val{font:700 1.4rem ui-monospace,monospace}
      img{width:100%;border-radius:10px;border:1px solid #cbd5e1;background:${safeBg}}
      table{width:100%;border-collapse:collapse;font-size:.86rem;background:#fff} th,td{padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:left}
      @media print{body{background:#fff}}
    </style></head><body>
      <h1>AegisTwin — Financial Digital Twin Executive Report</h1>
      <p>Generated locally on ${escHtml(new Date().toLocaleString())} • Profile: ${escHtml(state.profileId.toUpperCase())}</p>
      <div class="grid">
        <div class="card"><div>Health Score</div><div class="val">${a.healthScore}/100</div></div>
        <div class="card"><div>Net Cashflow</div><div class="val">${fmtCurrency(a.netCashflow)}</div></div>
        <div class="card"><div>Savings Rate</div><div class="val">${a.savingsRate.toFixed(1)}%</div></div>
        <div class="card"><div>MC Survival</div><div class="val">${mc ? mc.survivalRate.toFixed(1) + '%' : '--'}</div></div>
      </div>
      <h2>Cashflow Sankey</h2><div class="card" style="background:${safeBg}">${sankeyMarkup}</div>
      <h2>Monthly Cashflow Trend</h2><img src="${imgTrend}" alt="Monthly Trend"/>
      <h2>Monte Carlo Stress-Test (${mc ? mc.totalPaths.toLocaleString() : 0} Paths • ${mc ? mc.years : 0} Years)</h2>
      <p>Median Real Wealth: <strong>${mc ? fmtCurrency(mc.median) : '--'}</strong> • Tail CVaR (95%): <strong>${mc ? fmtCurrency(mc.cvar95) : '--'}</strong></p>
      <img src="${imgMC}" alt="Monte Carlo Fan Chart"/>
      <h2>Benford Forensic Audit</h2>
      <p>Chi-Square: <strong>${a.benford.chiSq.toFixed(2)}</strong> • Nigrini MAD: <strong>${a.benford.mad.toFixed(4)}</strong> (${escHtml(a.benford.verdict)})</p>
      <img src="${imgBF}" alt="Benford Audit"/>
      <h2>Forensic Alerts (${a.anomalies.length})</h2>
      <table><thead><tr><th>Type</th><th>Date</th><th>Item</th><th>Amount</th><th>Detail</th></tr></thead><tbody>
        ${a.anomalies.map((x) => `<tr><td>${escHtml(x.type)}</td><td>${escHtml(x.date)}</td><td>${escHtml(x.title)}</td><td>${fmtMoneyExact(x.amount)}</td><td>${escHtml(x.detail)}</td></tr>`).join('')}
      </tbody></table>
      <p style="margin-top:24px;font-size:.8rem;color:#475569">Educational simulation output — not licensed financial advice.</p>
    </body></html>`;

    downloadBlob(new Blob([html], { type: 'text/html' }), `aegistwin-report-${state.profileId}.html`);
    closeAllModals();
    showToast('Executive HTML Report downloaded.');
  }

  function exportFullReportJSON() {
    ensureMonteCarloSync();
    const bundle = {
      exportedAt: new Date().toISOString(),
      profileId: state.profileId,
      mcParams: state.mcParams,
      mcSummary: state.mcResult ? {
        survivalRate: state.mcResult.survivalRate,
        median: state.mcResult.median,
        cvar95: state.mcResult.cvar95,
        totalPaths: state.mcResult.totalPaths,
        years: state.mcResult.years
      } : null,
      analytics: state.analytics,
      killedSubs: [...state.killedSubs],
      transactions: state.transactions
    };
    downloadBlob(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }), `aegistwin-bundle-${state.profileId}.json`);
    closeAllModals();
    showToast('Complete JSON bundle downloaded.');
  }

  const VAULT_V2_ITERATIONS = 600000;
  const VAULT_V2_AAD = new TextEncoder().encode('aegistwin-vault-v2');
  const VALID_PROFILES = new Set(['freelancer', 'smb', 'grad']);

  function evaluatePassphrase(pass) {
    let score = 0;
    if (pass.length >= 12) score++;
    if (pass.length >= 16) score++;
    if (/[a-z]/.test(pass) && /[A-Z]/.test(pass)) score++;
    if (/\d/.test(pass)) score++;
    if (/[^A-Za-z0-9]/.test(pass)) score++;
    if (pass.length < 12) return { label: `Too short (${pass.length}/12 chars minimum)`, color: 'var(--bad)' };
    if (score <= 2) return { label: 'Fair — add numbers or symbols', color: 'var(--warn)' };
    if (score <= 4) return { label: 'Strong', color: 'var(--accent)' };
    return { label: 'Very Strong', color: 'var(--good)' };
  }

  async function deriveAesKey(passphrase, salt, iterations = VAULT_V2_ITERATIONS) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function exportVault() {
    if (!window.crypto || !window.crypto.subtle) {
      showToast('Web Crypto requires HTTPS or localhost to run AES-GCM encryption.');
      return;
    }
    const pass = $('vaultPass').value;
    if (pass.length < 12) { showToast('Use a passphrase of at least 12 characters.'); return; }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(pass, salt, VAULT_V2_ITERATIONS);
    const payload = JSON.stringify({
      profileId: state.profileId,
      transactions: state.transactions,
      killedSubs: [...state.killedSubs],
      mcParams: state.mcParams,
      merchantRules: state.merchantRules
    });
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: VAULT_V2_AAD },
      key,
      new TextEncoder().encode(payload)
    );
    const pkg = {
      format: 'aegistwin-vault-v2',
      iterations: VAULT_V2_ITERATIONS,
      salt: Array.from(salt),
      iv: Array.from(iv),
      data: Array.from(new Uint8Array(cipher))
    };
    $('vaultPass').value = '';
    downloadBlob(new Blob([JSON.stringify(pkg)], { type: 'application/json' }), `aegistwin-${state.profileId}.aegis`);
    closeAllModals();
    showToast('Encrypted .aegis v2 vault downloaded.');
  }

  async function importVault(file) {
    if (!window.crypto || !window.crypto.subtle) {
      showToast('Web Crypto requires HTTPS or localhost to decrypt .aegis vaults.');
      return;
    }
    if (!file || file.size > MAX_IMPORT_BYTES) {
      showToast('Vault file exceeds the 25 MB safety limit.');
      return;
    }
    const pass = $('vaultPass').value;
    if (pass.length < 6) { showToast('Enter your passphrase before selecting the .aegis file.'); return; }
    try {
      const pkg = JSON.parse(await file.text());
      const isV2 = pkg && pkg.format === 'aegistwin-vault-v2';
      const isV1 = pkg && pkg.format === 'aegistwin-vault-v1';
      if ((!isV2 && !isV1) || !Array.isArray(pkg.salt) || pkg.salt.length !== 16 || !Array.isArray(pkg.iv) || pkg.iv.length !== 12 || !Array.isArray(pkg.data) || !pkg.data.length) {
        throw new Error('Invalid vault structure');
      }
      const iters = isV2 ? Math.min(2000000, Math.max(210000, Number(pkg.iterations) || VAULT_V2_ITERATIONS)) : 210000;
      const key = await deriveAesKey(pass, new Uint8Array(pkg.salt), iters);
      const alg = isV2
        ? { name: 'AES-GCM', iv: new Uint8Array(pkg.iv), additionalData: VAULT_V2_AAD }
        : { name: 'AES-GCM', iv: new Uint8Array(pkg.iv) };
      const plain = await crypto.subtle.decrypt(alg, key, new Uint8Array(pkg.data));
      const restored = JSON.parse(new TextDecoder().decode(plain));
      if (!restored || typeof restored !== 'object') throw new Error('Invalid payload');

      state.profileId = VALID_PROFILES.has(restored.profileId) ? restored.profileId : 'freelancer';
      if (Array.isArray(restored.transactions)) {
        state.transactions = restored.transactions.slice(0, 100000).map((r, i) => ({
          id: typeof r.id === 'string' ? r.id.slice(0, 64) : `v_${i}`,
          date: parseDateToISO(r.date),
          desc: String(r.desc || 'Transaction').slice(0, 200),
          amount: Number.isFinite(Number(r.amount)) ? Number(Number(r.amount).toFixed(2)) : 0,
          category: CATEGORIES.includes(r.category) ? r.category : 'Other'
        }));
      }
      state.killedSubs = new Set(Array.isArray(restored.killedSubs) ? restored.killedSubs.filter((x) => typeof x === 'string') : []);
      if (restored.mcParams && typeof restored.mcParams === 'object') {
        const bounds = {
          initial: [1000, 250000], contrib: [-2000, 10000], returnRate: [-5, 18],
          vol: [4, 45], infl: [0, 14], shock: [0, 55], years: [3, 30], paths: [5000, 50000]
        };
        for (const [k, [lo, hi]] of Object.entries(bounds)) {
          const val = Number(restored.mcParams[k]);
          if (Number.isFinite(val)) state.mcParams[k] = Math.min(hi, Math.max(lo, val));
        }
      }
      if (restored.merchantRules && typeof restored.merchantRules === 'object' && !Array.isArray(restored.merchantRules)) {
        for (const [k, v] of Object.entries(restored.merchantRules)) {
          if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && CATEGORIES.includes(v)) {
            state.merchantRules[k] = v;
          }
        }
      }
      $('vaultPass').value = '';
      $('profileSelect').value = state.profileId;
      syncSlidersToState();
      refreshAll();
      closeAllModals();
      showToast('Vault decrypted and workspace restored.');
    } catch (_) {
      showToast('Decryption failed — check your passphrase or file.');
    }
  }

  async function wipeLocalData() {
    try {
      localStorage.removeItem('aegis_merchant_rules');
      localStorage.removeItem('aegis_theme');
      localStorage.removeItem('aegis_contrast');
    } catch (_) {}
    try {
      const db = await openIDB();
      await new Promise((resolve) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (_) {}
    state.merchantRules = Object.create(null);
    $('vaultPass').value = '';
    loadSandbox('freelancer');
    closeAllModals();
    showToast('All local browser storage and cached workspace wiped.');
  }

  function openIDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('No IDB')); return; }
      const req = indexedDB.open('aegistwin_db', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  let idbTimer = null;
  function persistIDB() {
    clearTimeout(idbTimer);
    idbTimer = setTimeout(async () => {
      if (state.transactions.length > 20000) return;
      try {
        const db = await openIDB();
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put({
          profileId: state.profileId,
          transactions: state.transactions,
          killedSubs: [...state.killedSubs],
          mcParams: state.mcParams
        }, 'workspace');
      } catch (_) {}
    }, 300);
  }

  async function loadIDB() {
    try {
      const db = await openIDB();
      return await new Promise((resolve) => {
        const req = db.transaction('kv', 'readonly').objectStore('kv').get('workspace');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) { return null; }
  }

  function applyThemeAndContrast() {
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.dataset.contrast = state.contrast;
    safeStorageSet('aegis_theme', state.theme);
    safeStorageSet('aegis_contrast', state.contrast);
    $('themeLabel').textContent = state.theme === 'dark' ? 'Dark' : 'Light';
    $('contrastLabel').textContent = state.contrast === 'high' ? 'High Contrast' : 'Standard';
    $('btnContrast').classList.toggle('active', state.contrast === 'high');
    $('btnContrast').setAttribute('aria-pressed', String(state.contrast === 'high'));

    refreshPaletteCache();

    if (state.analytics) {
      requestAnimationFrame(() => {
        if (state.activeTab === 'overview') { renderSankey(); drawTrendChart(); }
        else if (state.activeTab === 'montecarlo') { drawMCChart(); drawHistChart(); }
        else if (state.activeTab === 'forensic') { drawBenfordChart(); }
      });
    }
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.module').forEach((m) => m.classList.toggle('active', m.id === `tab-${tabId}`));
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const isAct = b.dataset.tab === tabId;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-selected', String(isAct));
      b.setAttribute('tabindex', isAct ? '0' : '-1');
    });
    document.querySelectorAll('.dock-btn').forEach((b) => {
      const isAct = b.dataset.tab === tabId;
      b.classList.toggle('active', isAct);
      if (isAct) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (window.innerWidth <= 720 && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    cancelDwell();
    vibrate(6);
    requestAnimationFrame(() => {
      if (tabId === 'overview') { renderSankey(); drawTrendChart(); }
      else if (tabId === 'montecarlo') {
        if (state.mcDirty || !state.mcResult) runMonteCarlo();
        else { drawMCChart(); drawHistChart(); }
      }
      else if (tabId === 'forensic') { drawBenfordChart(); }
    });
  }

  function syncSlidersToState() {
    const p = state.mcParams;
    const pairs = [
      ['slInitial', p.initial, 'valInitial', fmtCurrency(p.initial)],
      ['slContrib', p.contrib, 'valContrib', fmtCurrency(p.contrib)],
      ['slReturn', p.returnRate, 'valReturn', `${p.returnRate.toFixed(1)}%`],
      ['slVol', p.vol, 'valVol', `${p.vol}%`],
      ['slInfl', p.infl, 'valInfl', `${p.infl.toFixed(1)}%`],
      ['slShock', p.shock, 'valShock', `${p.shock}%`],
      ['slYears', p.years, 'valYears', `${p.years} yrs`],
      ['slPaths', p.paths, 'valPaths', p.paths.toLocaleString()]
    ];
    pairs.forEach(([id, val, valId, label]) => {
      const el = $(id);
      el.value = val;
      $(valId).textContent = label;
      updateSliderFill(el);
    });
  }

  function loadSandbox(profileId) {
    state.profileId = profileId;
    const data = buildSandboxData(profileId);
    state.transactions = data.rows;
    state.killedSubs.clear();
    state.hover.trend = -1;
    state.mcParams.initial = data.initial;
    state.mcParams.contrib = data.contrib;
    syncSlidersToState();
    refreshAll();
  }

  function refreshAll() {
    updateClassifierStatus();
    computeAnalytics();
    renderOverview();
    renderForensic();
    renderSubs();
    renderLedger();
    scheduleMonteCarlo(false);
    persistIDB();
  }

  function bindCanvasScrub(canvasId, getCount, hoverKey, drawFn, padL, padR, isPointAxis = false) {
    const canvas = $(canvasId);
    let pendingRaf = 0;
    let lastClientX = 0;

    const process = () => {
      pendingRaf = 0;
      const count = getCount();
      if (!count) return;
      const rect = canvas.getBoundingClientRect();
      const pL = typeof canvas._padL === 'number' ? canvas._padL : padL;
      const pR = typeof canvas._padR === 'number' ? canvas._padR : padR;
      const pointAxis = typeof canvas._isPointAxis === 'boolean' ? canvas._isPointAxis : isPointAxis;
      const plotW = Math.max(1, rect.width - pL - pR);
      const rel = Math.min(1, Math.max(0, (lastClientX - rect.left - pL) / plotW));
      const idx = pointAxis
        ? Math.min(count - 1, Math.round(rel * Math.max(count - 1, 0)))
        : Math.min(count - 1, Math.floor(rel * count));
      if (state.hover[hoverKey] !== idx) {
        state.hover[hoverKey] = idx;
        drawFn();
      }
    };

    const queue = (e) => {
      lastClientX = e.clientX;
      if (!pendingRaf) pendingRaf = requestAnimationFrame(process);
    };

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && canvas.setPointerCapture) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
      queue(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse' || (e.pointerType === 'touch' && e.isPrimary)) queue(e);
    }, { passive: true });
    canvas.addEventListener('pointerleave', () => {
      if (pendingRaf) { cancelAnimationFrame(pendingRaf); pendingRaf = 0; }
      if (state.hover[hoverKey] !== -1) {
        state.hover[hoverKey] = -1;
        drawFn();
      }
    });

    canvas.addEventListener('keydown', (e) => {
      const count = getCount();
      if (!count) return;
      let idx = state.hover[hoverKey];
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        idx = idx < 0 ? 0 : Math.min(count - 1, idx + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        idx = idx < 0 ? count - 1 : Math.max(0, idx - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        idx = 0;
      } else if (e.key === 'End') {
        e.preventDefault();
        idx = count - 1;
      } else if (e.key === 'Escape') {
        idx = -1;
      } else {
        return;
      }
      if (state.hover[hoverKey] !== idx) {
        state.hover[hoverKey] = idx;
        drawFn();
      }
    });
    canvas.addEventListener('blur', () => {
      if (state.hover[hoverKey] !== -1) {
        state.hover[hoverKey] = -1;
        drawFn();
      }
    });
  }

  // Low-CPU dwell tooltip: uses pointerover/pointerout delegation instead of global every-pixel pointermove
  let dwellTimer = null;
  let dwellTarget = null;
  let dwellPos = { x: 0, y: 0 };
  const dwellTip = $('dwellTip');

  function cancelDwell() {
    clearTimeout(dwellTimer);
    dwellTimer = null;
    dwellTarget = null;
    dwellTip.classList.remove('show');
    dwellTip.setAttribute('aria-hidden', 'true');
  }

  function showDwell(el, x, y) {
    const desc = el.getAttribute('data-desc');
    if (!desc) return;
    dwellTip.textContent = desc;
    dwellTip.classList.add('show');
    dwellTip.setAttribute('aria-hidden', 'false');
    const tw = dwellTip.offsetWidth || 260;
    const th = dwellTip.offsetHeight || 60;
    const left = Math.min(window.innerWidth - tw - 12, Math.max(12, x + 12));
    const top = (y + th + 20 > window.innerHeight) ? Math.max(12, y - th - 14) : y + 16;
    dwellTip.style.left = `${left}px`;
    dwellTip.style.top = `${top}px`;
  }

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const target = e.target.closest('[data-desc]');
    if (!target || target === dwellTarget) return;
    cancelDwell();
    dwellTarget = target;
    dwellPos = { x: e.clientX, y: e.clientY };
    dwellTimer = setTimeout(() => {
      if (dwellTarget === target) showDwell(target, dwellPos.x, dwellPos.y);
    }, DWELL_DELAY_MS);
  }, { passive: true });

  document.addEventListener('pointerout', (e) => {
    if (!dwellTarget) return;
    const next = e.relatedTarget ? e.relatedTarget.closest('[data-desc]') : null;
    if (next !== dwellTarget) cancelDwell();
  }, { passive: true });

  document.addEventListener('pointermove', (e) => {
    if (!dwellTarget || e.pointerType !== 'mouse') return;
    if (dwellTip.classList.contains('show')) {
      if (Math.hypot(e.clientX - dwellPos.x, e.clientY - dwellPos.y) > 14) {
        const t = dwellTarget;
        cancelDwell();
        dwellTarget = t;
        dwellPos = { x: e.clientX, y: e.clientY };
        dwellTimer = setTimeout(() => {
          if (dwellTarget === t) showDwell(t, dwellPos.x, dwellPos.y);
        }, DWELL_DELAY_MS);
      }
    } else {
      dwellPos = { x: e.clientX, y: e.clientY };
    }
  }, { passive: true });

  ['pointerdown', 'scroll', 'wheel'].forEach((ev) => window.addEventListener(ev, cancelDwell, { passive: true }));

  document.addEventListener('focusin', (e) => {
    if (document.documentElement.classList.contains('pointer-active')) return;
    const target = e.target.closest ? e.target.closest('[data-desc]') : null;
    if (!target || !target.matches(':focus-visible')) return;
    cancelDwell();
    dwellTarget = target;
    const rect = target.getBoundingClientRect();
    dwellTimer = setTimeout(() => {
      if (dwellTarget === target) showDwell(target, rect.left + rect.width / 2, rect.bottom);
    }, 450);
  });
  document.addEventListener('focusout', cancelDwell);

  const COMMANDS = [
    { label: 'Go to Overview & Sankey', group: 'Module', run: () => switchTab('overview') },
    { label: 'Go to Monte Carlo Stress-Tester', group: 'Module', run: () => switchTab('montecarlo') },
    { label: 'Go to Forensic Audit Lab', group: 'Module', run: () => switchTab('forensic') },
    { label: 'Go to Subscription Radar', group: 'Module', run: () => switchTab('subs') },
    { label: 'Go to Smart Ledger & CSV Import', group: 'Module', run: () => switchTab('ledger') },
    { label: 'Toggle Light / Dark Appearance', group: 'Theme', run: () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyThemeAndContrast(); } },
    { label: 'Toggle Standard / High Contrast', group: 'Theme', run: () => { state.contrast = state.contrast === 'high' ? 'standard' : 'high'; applyThemeAndContrast(); } },
    { label: 'Load Sandbox: Freelancer', group: 'Profile', run: () => { $('profileSelect').value = 'freelancer'; loadSandbox('freelancer'); } },
    { label: 'Load Sandbox: Small Business', group: 'Profile', run: () => { $('profileSelect').value = 'smb'; loadSandbox('smb'); } },
    { label: 'Load Sandbox: Recent Grad', group: 'Profile', run: () => { $('profileSelect').value = 'grad'; loadSandbox('grad'); } },
    { label: 'Run Stagflation Stress Preset', group: 'Simulation', run: () => { switchTab('montecarlo'); applyPreset('stagflation'); } },
    { label: 'Run Market Crash Stress Preset', group: 'Simulation', run: () => { switchTab('montecarlo'); applyPreset('crash'); } },
    { label: 'Run Rate Surge Stress Preset', group: 'Simulation', run: () => { switchTab('montecarlo'); applyPreset('ratesurge'); } },
    { label: 'Open Encrypted Local Vault', group: 'Security', run: () => openModal('modalVault') },
    { label: 'Export Full Executive Report', group: 'Export', run: () => openModal('modalReport') },
    { label: 'View Keyboard Shortcuts (?)', group: 'Help', run: () => openModal('modalShortcuts') }
  ];

  let cmdIndex = 0;
  let filteredCmds = COMMANDS;

  function renderCmdList() {
    const q = $('cmdInput').value.trim().toLowerCase();
    filteredCmds = COMMANDS.filter((c) => `${c.label} ${c.group}`.toLowerCase().includes(q));
    cmdIndex = Math.min(cmdIndex, Math.max(0, filteredCmds.length - 1));
    $('cmdList').innerHTML = filteredCmds.map((c, i) => `
      <li class="cmd-item ${i === cmdIndex ? 'selected' : ''}" data-cidx="${i}">
        <span>${escHtml(c.label)}</span>
        <span class="cmd-group">${escHtml(c.group)}</span>
      </li>`).join('');
  }

  let lastFocusedBeforeModal = null;

  function getFocusableIn(container) {
    return Array.from(container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.offsetParent !== null);
  }

  function openModal(id) {
    const alreadyOpen = document.querySelector('.modal-backdrop.open');
    if (!alreadyOpen) lastFocusedBeforeModal = document.activeElement;
    closeAllModals(false);
    cancelDwell();
    const modal = $(id);
    modal.classList.add('open');
    if (id === 'modalCmd') {
      $('cmdInput').value = '';
      cmdIndex = 0;
      renderCmdList();
      setTimeout(() => $('cmdInput').focus(), 20);
    } else if (id === 'modalVault') {
      $('vaultPass').value = '';
      $('vaultStrength').textContent = 'Passphrase strength: enter at least 12 characters';
      $('vaultStrength').style.color = 'var(--text-muted)';
      setTimeout(() => $('vaultPass').focus(), 20);
    } else {
      const focusables = getFocusableIn(modal);
      if (focusables.length) setTimeout(() => focusables[0].focus(), 20);
    }
  }

  function closeAllModals(restoreFocus = true) {
    const wasOpen = document.querySelector('.modal-backdrop.open');
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.remove('open'));
    if ($('vaultPass')) $('vaultPass').value = '';
    if (restoreFocus && wasOpen && lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
      lastFocusedBeforeModal.focus();
      lastFocusedBeforeModal = null;
    }
  }

  function applyPreset(name) {
    document.querySelectorAll('#mcPresets .pill-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === name));
    const preset = name === 'reset' ? PRESETS.baseline : PRESETS[name];
    if (!preset) return;
    Object.assign(state.mcParams, preset);
    if (name === 'reset') {
      state.mcParams.years = 10;
      state.mcParams.paths = 15000;
    }
    syncSlidersToState();
    scheduleMonteCarlo(true);
  }

  function bindEvents() {
    $('profileSelect').addEventListener('change', (e) => {
      loadSandbox(e.target.value);
      showToast('Sandbox profile loaded.');
    });

    $('btnTheme').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyThemeAndContrast();
      vibrate(8);
    });

    $('btnContrast').addEventListener('click', () => {
      state.contrast = state.contrast === 'high' ? 'standard' : 'high';
      applyThemeAndContrast();
      vibrate(8);
    });

    $('btnShortcuts').addEventListener('click', () => openModal('modalShortcuts'));
    $('btnCmd').addEventListener('click', () => openModal('modalCmd'));
    $('btnVault').addEventListener('click', () => openModal('modalVault'));
    $('btnReport').addEventListener('click', () => openModal('modalReport'));

    document.querySelectorAll('[data-close-modal]').forEach((b) => b.addEventListener('click', closeAllModals));
    document.querySelectorAll('.modal-backdrop').forEach((m) => {
      m.addEventListener('click', (e) => { if (e.target === m) closeAllModals(); });
    });

    const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
    tabBtns.forEach((b, idx) => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
      b.addEventListener('keydown', (e) => {
        let next = -1;
        if (e.key === 'ArrowRight') next = (idx + 1) % tabBtns.length;
        else if (e.key === 'ArrowLeft') next = (idx - 1 + tabBtns.length) % tabBtns.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = tabBtns.length - 1;
        if (next >= 0) {
          e.preventDefault();
          switchTab(tabBtns[next].dataset.tab);
          tabBtns[next].focus();
        }
      });
    });
    document.querySelectorAll('.dock-btn').forEach((b) => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });

    $('mcPresets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset]');
      if (btn) applyPreset(btn.dataset.preset);
    });

    const sliderMap = [
      ['slInitial', 'initial', 'valInitial', (v) => fmtCurrency(v)],
      ['slContrib', 'contrib', 'valContrib', (v) => fmtCurrency(v)],
      ['slReturn', 'returnRate', 'valReturn', (v) => `${v.toFixed(1)}%`],
      ['slVol', 'vol', 'valVol', (v) => `${v}%`],
      ['slInfl', 'infl', 'valInfl', (v) => `${v.toFixed(1)}%`],
      ['slShock', 'shock', 'valShock', (v) => `${v}%`],
      ['slYears', 'years', 'valYears', (v) => `${v} yrs`],
      ['slPaths', 'paths', 'valPaths', (v) => v.toLocaleString()]
    ];
    sliderMap.forEach(([id, key, valId, fmt]) => {
      $(id).addEventListener('input', (e) => {
        const num = Number(e.target.value);
        state.mcParams[key] = num;
        $(valId).textContent = fmt(num);
        updateSliderFill(e.target);
        scheduleMonteCarlo(false);
      });
    });

    $('anomalyPills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-afilter]');
      if (!btn) return;
      state.anomalyFilter = btn.dataset.afilter;
      renderForensic();
    });

    $('subGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sub-id]');
      if (!btn) return;
      const id = btn.dataset.subId;
      if (state.killedSubs.has(id)) {
        state.killedSubs.delete(id);
        showToast('Subscription reactivated.');
      } else {
        state.killedSubs.add(id);
        showToast('Subscription killed — savings redirected to Stress-Tester.');
      }
      vibrate(8);
      refreshAll();
    });

    $('btnKillNonEss').addEventListener('click', () => {
      const subs = state.analytics ? state.analytics.subs : [];
      let changed = 0;
      subs.forEach((s) => {
        if (!s.essential && !state.killedSubs.has(s.id)) {
          state.killedSubs.add(s.id);
          changed++;
        }
      });
      refreshAll();
      showToast(changed ? `Killed ${changed} discretionary subscription(s).` : 'All non-essential subscriptions already killed.');
    });

    $('btnRestoreSubs').addEventListener('click', () => {
      state.killedSubs.clear();
      refreshAll();
      showToast('All subscriptions restored.');
    });

    $('qaDesc').addEventListener('input', updateQuickAddAutoPreview);
    $('qaAmt').addEventListener('input', updateQuickAddAutoPreview);

    $('quickAddForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const date = $('qaDate').value;
      const desc = $('qaDesc').value.trim();
      const amt = Number($('qaAmt').value);
      if (!date || !desc || !Number.isFinite(amt)) return;
      const chosen = $('qaCat').value;
      const category = chosen === 'AUTO' ? predictCategory(desc, amt) : chosen;
      if (chosen !== 'AUTO') saveMerchantRule(desc, category);
      state.transactions.unshift({
        id: `tx_${Date.now()}`,
        date,
        desc,
        amount: Number(amt.toFixed(2)),
        category
      });
      $('qaDesc').value = '';
      $('qaAmt').value = '';
      $('qaCat').value = 'AUTO';
      updateQuickAddAutoPreview();
      refreshAll();
      showToast(`Added "${desc}" under ${category}.`);
    });

    $('ledgerSearch').addEventListener('input', (e) => {
      state.ledgerSearch = e.target.value;
      state.ledgerPage = 1;
      renderLedger();
    });

    $('ledgerCatFilter').addEventListener('change', (e) => {
      state.ledgerCat = e.target.value;
      state.ledgerPage = 1;
      renderLedger();
    });

    $('btnPagePrev').addEventListener('click', () => {
      if (state.ledgerPage > 1) { state.ledgerPage--; renderLedger(); }
    });

    $('btnPageNext').addEventListener('click', () => {
      state.ledgerPage++;
      renderLedger();
    });

    document.querySelectorAll('table.ledger thead th[data-sort]').forEach((th) => {
      const btn = th.querySelector('.th-sort-btn');
      if (!btn) return;
      btn.addEventListener('click', () => {
        const k = th.dataset.sort;
        if (state.ledgerSort.key === k) state.ledgerSort.dir *= -1;
        else { state.ledgerSort.key = k; state.ledgerSort.dir = k === 'date' || k === 'amount' ? -1 : 1; }
        renderLedger();
      });
    });

    $('ledgerBody').addEventListener('change', (e) => {
      const sel = e.target.closest('.cat-select');
      if (!sel) return;
      const tx = state.transactions.find((r) => r.id === sel.dataset.txId);
      if (!tx) return;
      tx.category = sel.value;
      saveMerchantRule(tx.desc, tx.category);
      refreshAll();
      showToast(`Updated to ${tx.category} & saved rule for "${normalizeMerchant(tx.desc) || tx.desc}".`);
    });

    $('ledgerBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-del-id]');
      if (!btn) return;
      state.transactions = state.transactions.filter((r) => r.id !== btn.dataset.delId);
      refreshAll();
      showToast('Transaction removed.');
    });

    const dz = $('csvDropzone');
    $('btnPickCsv').addEventListener('click', () => $('csvInput').click());
    $('csvInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleCSVImport(e.target.files[0]);
        e.target.value = '';
      }
    });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleCSVImport(e.dataTransfer.files[0]);
    });

    document.addEventListener('click', (e) => {
      const dl = e.target.closest('[data-export]');
      if (dl) handleExportAction(dl.dataset.export);
    });

    $('btnExportFullHtml').addEventListener('click', exportFullReportHTML);
    $('btnExportFullJson').addEventListener('click', exportFullReportJSON);

    $('vaultPass').addEventListener('input', (e) => {
      const res = evaluatePassphrase(e.target.value);
      $('vaultStrength').textContent = `Passphrase strength: ${res.label}`;
      $('vaultStrength').style.color = res.color;
    });
    $('btnVaultExport').addEventListener('click', exportVault);
    $('btnVaultImport').addEventListener('click', () => $('vaultFileInput').click());
    $('btnWipeLocal').addEventListener('click', wipeLocalData);
    $('vaultFileInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        importVault(e.target.files[0]);
        e.target.value = '';
      }
    });

    $('cmdInput').addEventListener('input', () => { cmdIndex = 0; renderCmdList(); });
    $('cmdInput').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        cmdIndex = (cmdIndex + 1) % Math.max(filteredCmds.length, 1);
        renderCmdList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        cmdIndex = (cmdIndex - 1 + Math.max(filteredCmds.length, 1)) % Math.max(filteredCmds.length, 1);
        renderCmdList();
      } else if (e.key === 'Enter' && filteredCmds[cmdIndex]) {
        e.preventDefault();
        const act = filteredCmds[cmdIndex];
        closeAllModals();
        act.run();
      }
    });

    $('cmdList').addEventListener('click', (e) => {
      const li = e.target.closest('[data-cidx]');
      if (!li) return;
      const act = filteredCmds[Number(li.dataset.cidx)];
      if (act) { closeAllModals(); act.run(); }
    });

    document.addEventListener('keydown', (e) => {
      const openModalEl = document.querySelector('.modal-backdrop.open');

      if (e.key === 'Escape') {
        closeAllModals();
        cancelDwell();
        return;
      }

      // Focus trap inside active modal
      if (openModalEl && e.key === 'Tab') {
        const focusables = getFocusableIn(openModalEl);
        if (focusables.length) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }

      // Ctrl+K / Cmd+K opens Command Palette anywhere
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        openModal('modalCmd');
        return;
      }

      if (openModalEl) return;

      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const tabs = ['overview', 'montecarlo', 'forensic', 'subs', 'ledger'];
      if (e.key === '/') {
        e.preventDefault();
        openModal('modalCmd');
      } else if (e.key === '?') {
        e.preventDefault();
        openModal('modalShortcuts');
      } else if (e.key === 't' || e.key === 'T') {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        applyThemeAndContrast();
      } else if (e.key === 'c' || e.key === 'C') {
        state.contrast = state.contrast === 'high' ? 'standard' : 'high';
        applyThemeAndContrast();
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        openModal('modalVault');
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        openModal('modalReport');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        switchTab('ledger');
        setTimeout(() => $('ledgerSearch').focus(), 20);
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        switchTab('ledger');
        setTimeout(() => $('qaDesc').focus(), 20);
      } else if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        const cur = tabs.indexOf(state.activeTab);
        const next = e.key === ']' ? (cur + 1) % tabs.length : (cur - 1 + tabs.length) % tabs.length;
        switchTab(tabs[next]);
      } else if (e.key >= '1' && e.key <= '5') {
        switchTab(tabs[Number(e.key) - 1]);
      }
    });

    $('trendGranularity').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tview]');
      if (!btn) return;
      state.trendView = btn.dataset.tview;
      state.hover.trend = -1;
      $('trendGranularity').querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      drawTrendChart();
    });

    bindCanvasScrub('canvasTrend', () => getTrendSeries().series.length, 'trend', drawTrendChart, 60, 18, false);
    bindCanvasScrub('canvasMC', () => state.mcResult ? state.mcResult.labels.length : 0, 'mc', drawMCChart, 62, 20, true);
    bindCanvasScrub('canvasHist', () => state.mcResult ? state.mcResult.hist.length : 0, 'hist', drawHistChart, 48, 18, false);
    bindCanvasScrub('canvasBenford', () => 9, 'benford', drawBenfordChart, 48, 18, false);

    if (window.ResizeObserver) {
      let resizeRaf = 0;
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          if (state.activeTab === 'overview') drawTrendChart();
          else if (state.activeTab === 'montecarlo') { drawMCChart(); drawHistChart(); }
          else if (state.activeTab === 'forensic') drawBenfordChart();
        });
      });
      document.querySelectorAll('.canvas-wrap').forEach((w) => ro.observe(w));
    }

    document.addEventListener('pointerdown', () => {
      document.documentElement.classList.add('pointer-active');
    }, { passive: true, capture: true });
    document.addEventListener('keydown', (e) => {
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        document.documentElement.classList.remove('pointer-active');
      }
    }, { capture: true });

    window.addEventListener('beforeunload', () => {
      if (mcWorker) mcWorker.terminate();
      if (mcWorkerUrl) URL.revokeObjectURL(mcWorkerUrl);
    });
  }

  async function init() {
    CATEGORIES.forEach((c) => {
      const o1 = document.createElement('option');
      o1.value = c; o1.textContent = c;
      $('qaCat').appendChild(o1);
      const o2 = document.createElement('option');
      o2.value = c; o2.textContent = c;
      $('ledgerCatFilter').appendChild(o2);
    });
    $('qaDate').value = new Date().toISOString().slice(0, 10);

    applyThemeAndContrast();
    bindEvents();

    const saved = await loadIDB();
    if (saved && Array.isArray(saved.transactions) && saved.transactions.length) {
      state.profileId = saved.profileId || 'freelancer';
      state.transactions = saved.transactions;
      state.killedSubs = new Set(saved.killedSubs || []);
      if (saved.mcParams) Object.assign(state.mcParams, saved.mcParams);
      $('profileSelect').value = state.profileId;
      syncSlidersToState();
      refreshAll();
    } else {
      loadSandbox('freelancer');
    }
  }

  init();
})();
