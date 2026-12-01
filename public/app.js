const STRIPE_PAYMENT_LINK = 'https://buy.stripe.com/6oU3cwfdA5lE7IAg833ZK0x';

const PRESETS = {
  pet_waste: { stops: 45, price: 22, serviceMin: 10, driveMin: 8, miles: 2.5, costPerMile: 0.67, fixedCost: 350, growth: 6 },
  lawn:      { stops: 32, price: 55, serviceMin: 35, driveMin: 10, miles: 3.2, costPerMile: 0.72, fixedCost: 650, growth: 4 },
  pool:      { stops: 40, price: 42, serviceMin: 20, driveMin: 9, miles: 3.0, costPerMile: 0.67, fixedCost: 500, growth: 5 },
  bin:       { stops: 60, price: 20, serviceMin: 6,  driveMin: 5, miles: 1.5, costPerMile: 0.85, fixedCost: 550, growth: 8 }
};

const PLAYBOOK_PHASES = [
  {
    title: 'Weeks 1–4: Foundation & First 15 Stops',
    items: [
      { id: 'p1', text: 'Pick 1–2 tight zip codes (max 15-min radius)' },
      { id: 'p2', text: 'Set minimum per-visit price using RouteMargin' },
      { id: 'p3', text: 'Claim Google Business Profile & post 5 local photos' },
      { id: 'p4', text: 'Drop 50 neighbor door-hangers on existing streets' }
    ]
  },
  {
    title: 'Weeks 5–8: Density & Recurring Lock-In',
    items: [
      { id: 'p5', text: 'Group all stops into 2–3 dedicated route days' },
      { id: 'p6', text: 'Enable autopay & send automated post-visit texts' },
      { id: 'p7', text: 'Launch "Neighbor Discount" for same-street signups' },
      { id: 'p8', text: 'Follow up on every open quote within 48 hours' }
    ]
  },
  {
    title: 'Weeks 9–12: Margin Expansion',
    items: [
      { id: 'p9', text: 'Audit bottom 10% lowest-density stops & re-price' },
      { id: 'p10', text: 'Request Google reviews from your top 15 regulars' },
      { id: 'p11', text: 'Add 1 high-margin add-on (deodorizing / extra visit)' },
      { id: 'p12', text: 'Hit 50+ weekly stops with >70% gross margin' }
    ]
  }
];

let chartInstance = null;
let savedScenarios = [];
let completedTasks = {};
let capturedLeads = [];
let currentUser = null;
let authMode = 'login';
let syncTimer = null;

try {
  savedScenarios = JSON.parse(localStorage.getItem('rm_scenarios') || '[]');
  completedTasks = JSON.parse(localStorage.getItem('rm_tasks') || '{}');
  capturedLeads = JSON.parse(localStorage.getItem('rm_leads') || '[]');
} catch (e) {}

function fmtCurrency(v) {
  const r = Math.round(v);
  return (r < 0 ? '-$' : '$') + Math.abs(r).toLocaleString();
}

function getStripeCheckoutUrl() {
  if (!currentUser) return STRIPE_PAYMENT_LINK;
  const params = new URLSearchParams();
  if (currentUser.id) params.set('client_reference_id', currentUser.id);
  if (currentUser.email) params.set('prefilled_email', currentUser.email);
  return STRIPE_PAYMENT_LINK + '?' + params.toString();
}

function updateStripeLinks() {
  const url = getStripeCheckoutUrl();
  document.querySelectorAll('.stripe-checkout-link').forEach(a => {
    a.href = url;
  });
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  document.getElementById('toastMsg').textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
}

function copyText(text, label) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(label)).catch(() => fallbackCopy(text, label));
  } else {
    fallbackCopy(text, label);
  }
}

function fallbackCopy(text, label) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); showToast(label); } catch (e) {}
  document.body.removeChild(ta);
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  const target = document.getElementById('tab-' + tabName);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.nav-tab').forEach(btn => {
    if (btn.dataset.tab === tabName) {
      btn.classList.remove('tab-inactive');
      btn.classList.add('tab-active');
    } else {
      btn.classList.remove('tab-active');
      btn.classList.add('tab-inactive');
    }
  });
  document.getElementById('mobileMenu').classList.add('hidden');
}

function getInputs() {
  return {
    stops: Math.max(1, Number(document.getElementById('stopsInput').value) || 1),
    price: Math.max(1, Number(document.getElementById('priceInput').value) || 1),
    serviceMin: Math.max(1, Number(document.getElementById('serviceMinInput').value) || 1),
    driveMin: Math.max(0, Number(document.getElementById('driveMinInput').value) || 0),
    miles: Math.max(0, Number(document.getElementById('milesInput').value) || 0),
    costPerMile: Math.max(0, Number(document.getElementById('costPerMileInput').value) || 0),
    fixedCost: Math.max(0, Number(document.getElementById('fixedCostInput').value) || 0),
    growth: Math.max(0, Number(document.getElementById('growthInput').value) || 0)
  };
}

function calculateMetrics(inp) {
  const weeksPerMonth = 4.33;
  const weeklyRev = inp.stops * inp.price;
  const mrr = weeklyRev * weeksPerMonth;
  const annualRev = mrr * 12;

  const weeklyVehicleCost = inp.stops * inp.miles * inp.costPerMile;
  const monthlyVehicleCost = weeklyVehicleCost * weeksPerMonth;
  const netMonthly = mrr - monthlyVehicleCost - inp.fixedCost;
  const marginPct = mrr > 0 ? (netMonthly / mrr) * 100 : 0;

  const totalMinPerStop = inp.serviceMin + inp.driveMin;
  const weeklyHours = (inp.stops * totalMinPerStop) / 60;
  const monthlyHours = weeklyHours * weeksPerMonth;
  const hourlyRate = monthlyHours > 0 ? netMonthly / monthlyHours : 0;

  const workRatio = totalMinPerStop > 0 ? inp.serviceMin / totalMinPerStop : 0;
  const densityScore = Math.min(100, Math.max(0, Math.round(workRatio * 100 - Math.max(0, inp.miles - 1.5) * 4)));

  const contribPerStopMonthly = (inp.price - inp.miles * inp.costPerMile) * weeksPerMonth;
  const breakevenStops = contribPerStopMonthly > 0 ? Math.ceil(inp.fixedCost / contribPerStopMonthly) : null;

  return { mrr, annualRev, netMonthly, marginPct, weeklyHours, hourlyRate, densityScore, breakevenStops };
}

function updateCalculator() {
  const inp = getInputs();
  document.getElementById('stopsVal').textContent = inp.stops + ' stops';
  document.getElementById('priceVal').textContent = '$' + inp.price;

  const m = calculateMetrics(inp);
  document.getElementById('kpiMrr').textContent = fmtCurrency(m.mrr);
  document.getElementById('kpiAnnual').textContent = fmtCurrency(m.annualRev) + ' / year';
  document.getElementById('kpiNet').textContent = fmtCurrency(m.netMonthly);
  document.getElementById('kpiNet').className = 'text-2xl font-extrabold mt-1 ' + (m.netMonthly >= 0 ? 'text-brand-600' : 'text-rose-600');
  document.getElementById('kpiMargin').textContent = m.marginPct.toFixed(1) + '% net margin';
  document.getElementById('kpiHourly').textContent = fmtCurrency(m.hourlyRate) + '/hr';
  document.getElementById('kpiHours').textContent = m.weeklyHours.toFixed(1) + ' hrs / week';
  document.getElementById('kpiDensity').textContent = m.densityScore + ' / 100';
  document.getElementById('kpiDensityLabel').textContent = m.densityScore >= 70 ? 'Tight, profitable route' : (m.densityScore >= 45 ? 'Moderate windshield time' : 'Too much driving — cluster stops');
  document.getElementById('kpiBreakeven').textContent = m.breakevenStops === null ? 'Unprofitable' : (m.breakevenStops + ' stops');
  try { localStorage.setItem('rm_calc_inputs', JSON.stringify(inp)); } catch (e) {}

  const insightEl = document.getElementById('densityInsight');
  if (m.densityScore < 50) {
    insightEl.innerHTML = '<strong>Route Tip:</strong> You spend ' + inp.driveMin + ' min driving per ' + inp.serviceMin + ' min of paid work. Clustering 5–8 stops in a single neighborhood could lift your hourly rate by ~$12–18/hr.';
  } else {
    insightEl.innerHTML = '<strong>Strong Route Economics:</strong> At ' + inp.stops + ' weekly stops, your effective hourly rate is <strong>' + fmtCurrency(m.hourlyRate) + '/hr</strong>. Adding ' + inp.growth + ' net stops/month scales this cleanly.';
  }

  updateChart(inp);
}

function updateChart(inp) {
  const labels = [];
  const revSeries = [];
  const netSeries = [];
  for (let i = 0; i < 12; i++) {
    labels.push('M' + (i + 1));
    const s = inp.stops + inp.growth * i;
    const m = calculateMetrics({ ...inp, stops: s });
    revSeries.push(Math.round(m.mrr));
    netSeries.push(Math.round(m.netMonthly));
  }
  document.getElementById('month12Tag').textContent = 'Month 12: ' + fmtCurrency(revSeries[11]) + '/mo';

  const ctx = document.getElementById('projectionChart').getContext('2d');
  if (chartInstance) {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets[0].data = revSeries;
    chartInstance.data.datasets[1].data = netSeries;
    chartInstance.update();
    return;
  }
  if (typeof Chart === 'undefined') return;
  chartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Monthly Revenue ($)', data: revSeries, borderColor: '#0f172a', backgroundColor: 'rgba(15,23,42,0.06)', fill: true, tension: 0.3, borderWidth: 2.5 },
        { label: 'Net Profit ($)', data: netSeries, borderColor: '#059669', backgroundColor: 'rgba(5,150,105,0.12)', fill: true, tension: 0.3, borderWidth: 2.5 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'top', labels: { boxWidth: 12, font: { family: 'Inter', size: 12 } } } },
      scales: {
        y: { ticks: { callback: v => fmtCurrency(v) }, grid: { color: '#f1f5f9' } },
        x: { grid: { display: false } }
      }
    }
  });
}

function renderScenarios() {
  const container = document.getElementById('scenariosList');
  if (!savedScenarios.length) {
    container.innerHTML = '<p class="text-xs text-slate-500">No saved scenarios yet. Adjust the sliders and click "Save Scenario" to compare routes side-by-side.</p>';
    return;
  }
  let html = '<table class="w-full text-left text-xs"><thead class="text-slate-500 border-b border-slate-200"><tr><th class="py-2 pr-3">Stops</th><th class="py-2 pr-3">Price</th><th class="py-2 pr-3">MRR</th><th class="py-2 pr-3">Net/Mo</th><th class="py-2 pr-3">Hourly</th><th class="py-2">Density</th></tr></thead><tbody class="divide-y divide-slate-100">';
  savedScenarios.forEach(s => {
    html += '<tr><td class="py-2 pr-3 font-semibold">' + s.stops + '</td><td class="py-2 pr-3">$' + s.price + '</td><td class="py-2 pr-3">' + fmtCurrency(s.mrr) + '</td><td class="py-2 pr-3 font-bold text-brand-700">' + fmtCurrency(s.netMonthly) + '</td><td class="py-2 pr-3">' + fmtCurrency(s.hourlyRate) + '/hr</td><td class="py-2">' + s.densityScore + '/100</td></tr>';
  });
  html += '</tbody></table>';
  container.innerHTML = html;
}

function updateQuotePreview() {
  const biz = document.getElementById('qBizName').value || 'Your Service Business';
  const cust = document.getElementById('qCustName').value || 'Valued Customer';
  const svc = document.getElementById('qServiceType').value || 'Recurring Service';
  const freq = document.getElementById('qFreq').value;
  const price = Math.max(0, Number(document.getElementById('qPrice').value) || 0);
  const initFee = Math.max(0, Number(document.getElementById('qInitialFee').value) || 0);
  const notes = document.getElementById('qNotes').value;

  const mult = freq.includes('Twice') ? 8.66 : (freq.includes('Bi-Weekly') ? 2.16 : 4.33);
  const monthly = price * mult;
  const freqLabel = freq.split(' (')[0];

  document.getElementById('previewBiz').textContent = biz;
  document.getElementById('previewCust').textContent = 'Prepared for ' + cust;
  document.getElementById('previewMonthly').textContent = '$' + monthly.toFixed(2) + '/mo';
  document.getElementById('previewPlan').textContent = svc + ' — ' + freqLabel;
  document.getElementById('previewPerVisit').textContent = '$' + price.toFixed(2) + ' / visit';
  document.getElementById('previewInitial').textContent = '$' + initFee.toFixed(2);
  document.getElementById('previewNotes').textContent = notes;
  try { localStorage.setItem('rm_quote_inputs', JSON.stringify({ biz, cust, svc, freq, price, initFee, notes })); } catch (e) {}
}

function renderPlaybook() {
  const container = document.getElementById('playbookChecklist');
  let total = 0, done = 0;
  container.innerHTML = PLAYBOOK_PHASES.map(phase => {
    const itemsHtml = phase.items.map(item => {
      total++;
      const checked = !!completedTasks[item.id];
      if (checked) done++;
      return '<label class="flex items-start gap-2.5 p-2 rounded-xl hover:bg-slate-50 cursor-pointer text-xs">' +
        '<input type="checkbox" data-task-id="' + item.id + '" ' + (checked ? 'checked' : '') + ' class="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />' +
        '<span class="' + (checked ? 'line-through text-slate-400' : 'text-slate-700') + '">' + item.text + '</span></label>';
    }).join('');
    return '<div class="p-4 rounded-xl bg-slate-50/70 border border-slate-200 space-y-2"><h3 class="text-xs font-bold uppercase tracking-wider text-slate-800">' + phase.title + '</h3>' + itemsHtml + '</div>';
  }).join('');

  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  document.getElementById('playbookProgressBar').style.width = pct + '%';
  document.getElementById('playbookProgressText').textContent = pct + '%';
}

// --- Pro Feature Gating & Cloud Sync ---
function isHostedApiAvailable() {
  return window.location.protocol === 'https:' || window.location.hostname === 'localhost';
}

function isProUser() {
  return !!(currentUser && currentUser.is_pro);
}

function updateProGateUI() {
  const pro = isProUser();
  const qGate = document.getElementById('quotesProGate');
  const qContent = document.getElementById('quotesContent');
  const pGate = document.getElementById('playbookProGate');
  const pContent = document.getElementById('playbookContent');
  const upgBtn = document.getElementById('accountUpgradeBtn');
  const badges = document.querySelectorAll('.pro-badge');

  if (pro) {
    if (qGate) qGate.classList.add('hidden');
    if (qContent) qContent.classList.remove('pro-locked-blur');
    if (pGate) pGate.classList.add('hidden');
    if (pContent) pContent.classList.remove('pro-locked-blur');
    if (upgBtn) upgBtn.classList.add('hidden');
    badges.forEach(b => b.classList.add('hidden'));
  } else {
    if (qGate) qGate.classList.remove('hidden');
    if (qContent) qContent.classList.add('pro-locked-blur');
    if (pGate) pGate.classList.remove('hidden');
    if (pContent) pContent.classList.add('pro-locked-blur');
    if (upgBtn) upgBtn.classList.remove('hidden');
    badges.forEach(b => b.classList.remove('hidden'));
  }
}

function updateAuthUI() {
  const btnLabel = document.getElementById('authBtnLabel');
  const outView = document.getElementById('authSignedOutView');
  const inView = document.getElementById('authSignedInView');
  const title = document.getElementById('authModalTitle');
  if (currentUser) {
    btnLabel.textContent = currentUser.is_pro ? 'Pro Account' : 'Account';
    outView.classList.add('hidden');
    inView.classList.remove('hidden');
    title.textContent = 'Your RouteMargin Account';
    document.getElementById('accountEmailDisplay').textContent = currentUser.email;
    document.getElementById('accountTierDisplay').textContent = currentUser.is_pro
      ? 'Plan: RouteMargin Pro (Unlocked & Cloud Synced)'
      : 'Plan: Free (Upgrade via Stripe below to unlock Pro)';
  } else {
    btnLabel.textContent = 'Sign In';
    outView.classList.remove('hidden');
    inView.classList.add('hidden');
    title.textContent = authMode === 'login' ? 'Sign In to Cloud Sync' : 'Create Free Account';
  }
  updateStripeLinks();
  updateProGateUI();
}

function scheduleCloudSync() {
  if (!currentUser || !isHostedApiAvailable()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      const payload = {
        calc_inputs: getInputs(),
        quote_inputs: {
          biz: document.getElementById('qBizName').value,
          cust: document.getElementById('qCustName').value,
          svc: document.getElementById('qServiceType').value,
          freq: document.getElementById('qFreq').value,
          price: Number(document.getElementById('qPrice').value) || 0,
          initFee: Number(document.getElementById('qInitialFee').value) || 0,
          notes: document.getElementById('qNotes').value
        },
        scenarios: savedScenarios,
        playbook_tasks: completedTasks
      };
      await fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload)
      });
    } catch (err) {}
  }, 600);
}

async function loadCloudState() {
  if (!currentUser || !isHostedApiAvailable()) return;
  try {
    const res = await fetch('/api/state', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.calc_inputs && Object.keys(data.calc_inputs).length) {
      const c = data.calc_inputs;
      if (c.stops) document.getElementById('stopsInput').value = c.stops;
      if (c.price) document.getElementById('priceInput').value = c.price;
      if (c.serviceMin) document.getElementById('serviceMinInput').value = c.serviceMin;
      if (c.driveMin !== undefined) document.getElementById('driveMinInput').value = c.driveMin;
      if (c.miles !== undefined) document.getElementById('milesInput').value = c.miles;
      if (c.costPerMile !== undefined) document.getElementById('costPerMileInput').value = c.costPerMile;
      if (c.fixedCost !== undefined) document.getElementById('fixedCostInput').value = c.fixedCost;
      if (c.growth !== undefined) document.getElementById('growthInput').value = c.growth;
    }
    if (data.quote_inputs && Object.keys(data.quote_inputs).length) {
      const q = data.quote_inputs;
      if (q.biz) document.getElementById('qBizName').value = q.biz;
      if (q.cust) document.getElementById('qCustName').value = q.cust;
      if (q.svc) document.getElementById('qServiceType').value = q.svc;
      if (q.freq) document.getElementById('qFreq').value = q.freq;
      if (q.price !== undefined) document.getElementById('qPrice').value = q.price;
      if (q.initFee !== undefined) document.getElementById('qInitialFee').value = q.initFee;
      if (q.notes !== undefined) document.getElementById('qNotes').value = q.notes;
    }
    if (Array.isArray(data.scenarios)) savedScenarios = data.scenarios;
    if (data.playbook_tasks && typeof data.playbook_tasks === 'object') completedTasks = data.playbook_tasks;
    updateCalculator();
    renderScenarios();
    updateQuotePreview();
    renderPlaybook();
  } catch (err) {}
}

async function checkSession() {
  if (!isHostedApiAvailable()) return;
  try {
    const res = await fetch('/api/auth', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.authenticated && data.user) {
      currentUser = data.user;
      updateAuthUI();
      await loadCloudState();
    }
  } catch (err) {}
}

async function handleStripeReturn() {
  const params = new URLSearchParams(window.location.search);
  const unlockToken = params.get('unlock');
  const upgraded = params.get('upgraded');

  if (unlockToken) {
    try { sessionStorage.setItem('rm_unlock_token', unlockToken); } catch (e) {}
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    if (currentUser && isHostedApiAvailable()) {
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action: 'claim-pro', token: unlockToken })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.user) {
          currentUser = data.user;
          try { sessionStorage.removeItem('rm_unlock_token'); } catch (e) {}
          updateAuthUI();
          showToast('Welcome to RouteMargin Pro — all features unlocked!');
          return;
        }
      } catch (err) {}
    } else if (!currentUser) {
      authMode = 'signup';
      document.getElementById('authModeSignup').click();
      openAuthModal();
      showToast('Payment received! Create your account to unlock Pro.');
      return;
    }
  }

  if (upgraded === '1') {
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    showToast('Payment received! Refreshing your Pro account...');
    await checkSession();
  }
}

// --- Event Wiring ---
document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.getElementById('mobileMenuBtn').addEventListener('click', () => {
  document.getElementById('mobileMenu').classList.toggle('hidden');
});

document.querySelectorAll('.preset-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const p = PRESETS[btn.dataset.preset];
    if (!p) return;
    document.getElementById('stopsInput').value = p.stops;
    document.getElementById('priceInput').value = p.price;
    document.getElementById('serviceMinInput').value = p.serviceMin;
    document.getElementById('driveMinInput').value = p.driveMin;
    document.getElementById('milesInput').value = p.miles;
    document.getElementById('costPerMileInput').value = p.costPerMile;
    document.getElementById('fixedCostInput').value = p.fixedCost;
    document.getElementById('growthInput').value = p.growth;

    document.querySelectorAll('.preset-btn').forEach(b => {
      b.className = b === btn
        ? 'preset-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white transition'
        : 'preset-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 transition';
    });
    updateCalculator();
    scheduleCloudSync();
  });
});

['stopsInput', 'priceInput', 'serviceMinInput', 'driveMinInput', 'milesInput', 'costPerMileInput', 'fixedCostInput', 'growthInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => { updateCalculator(); scheduleCloudSync(); });
});

document.getElementById('saveScenarioBtn').addEventListener('click', () => {
  if (!isProUser() && savedScenarios.length >= 1) {
    showToast('Upgrade to Pro ($29) to save unlimited scenarios!');
    openModal();
    return;
  }
  const inp = getInputs();
  const m = calculateMetrics(inp);
  savedScenarios.unshift({ stops: inp.stops, price: inp.price, ...m });
  savedScenarios = savedScenarios.slice(0, 10);
  try { localStorage.setItem('rm_scenarios', JSON.stringify(savedScenarios)); } catch (e) {}
  renderScenarios();
  scheduleCloudSync();
  showToast('Scenario saved!');
});

document.getElementById('clearScenariosBtn').addEventListener('click', () => {
  savedScenarios = [];
  try { localStorage.removeItem('rm_scenarios'); } catch (e) {}
  renderScenarios();
  scheduleCloudSync();
  showToast('Scenarios cleared');
});

['qBizName', 'qCustName', 'qServiceType', 'qFreq', 'qPrice', 'qInitialFee', 'qNotes'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => { updateQuotePreview(); scheduleCloudSync(); });
  document.getElementById(id).addEventListener('change', () => { updateQuotePreview(); scheduleCloudSync(); });
});

document.getElementById('copyQuoteBtn').addEventListener('click', () => {
  const text = document.getElementById('previewBiz').textContent + ' — Service Quote for ' +
    document.getElementById('qCustName').value + '\n' +
    document.getElementById('previewPlan').textContent + '\n' +
    'Rate: ' + document.getElementById('previewPerVisit').textContent + ' (' + document.getElementById('previewMonthly').textContent + ')\n' +
    'Initial Cleanup: ' + document.getElementById('previewInitial').textContent + '\n' +
    'Includes: ' + document.getElementById('previewNotes').textContent;
  copyText(text, 'Quote copied to clipboard!');
});

document.getElementById('copySmsBtn').addEventListener('click', () => {
  const text = 'Hi ' + document.getElementById('qCustName').value + '! Here is your quote from ' +
    document.getElementById('qBizName').value + ': ' + document.getElementById('previewPerVisit').textContent +
    ' (' + document.getElementById('qFreq').value.split(' (')[0] + '). Reply YES to lock in your route day!';
  copyText(text, 'Follow-up SMS copied!');
});

document.getElementById('playbookChecklist').addEventListener('change', (e) => {
  const id = e.target.dataset.taskId;
  if (!id) return;
  completedTasks[id] = e.target.checked;
  try { localStorage.setItem('rm_tasks', JSON.stringify(completedTasks)); } catch (err) {}
  renderPlaybook();
  scheduleCloudSync();
});

document.querySelectorAll('.copy-script-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const el = document.getElementById(btn.dataset.copyTarget);
    if (el) copyText(el.textContent, 'Script copied!');
  });
});

const proModal = document.getElementById('proModal');
const openModal = () => { updateStripeLinks(); proModal.classList.remove('hidden'); };
const closeModal = () => proModal.classList.add('hidden');
document.getElementById('openModalBtn').addEventListener('click', openModal);
document.getElementById('closeModalBtn').addEventListener('click', closeModal);
proModal.addEventListener('click', (e) => { if (e.target === proModal) closeModal(); });

document.getElementById('leadForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = document.getElementById('leadEmail').value.trim();
  const niche = document.getElementById('leadNiche').value;
  if (!email) return;
  capturedLeads.push({ email, niche, date: new Date().toISOString().slice(0, 10) });
  try { localStorage.setItem('rm_leads', JSON.stringify(capturedLeads)); } catch (err) {}
  const leadBox = document.getElementById('leadSavedList');
  leadBox.textContent = '';
  leadBox.appendChild(document.createTextNode('Saved: '));
  const strongEl = document.createElement('strong');
  strongEl.textContent = email;
  leadBox.appendChild(strongEl);
  leadBox.appendChild(document.createTextNode(' (' + niche + '). '));
  const linkEl = document.createElement('a');
  linkEl.href = STRIPE_PAYMENT_LINK + '?prefilled_email=' + encodeURIComponent(email);
  linkEl.className = 'text-brand-700 font-semibold underline';
  linkEl.textContent = 'Complete $29 checkout on Stripe \u2192';
  leadBox.appendChild(linkEl);
  document.getElementById('leadEmail').value = '';
  showToast('Email saved! Ready for checkout.');
  if (isHostedApiAvailable()) {
    fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, niche })
    }).catch(() => {});
  }
});

const authModal = document.getElementById('authModal');
const openAuthModal = () => { updateAuthUI(); authModal.classList.remove('hidden'); };
const closeAuthModal = () => authModal.classList.add('hidden');
document.getElementById('openAuthBtn').addEventListener('click', openAuthModal);
document.getElementById('closeAuthModalBtn').addEventListener('click', closeAuthModal);
authModal.addEventListener('click', (e) => { if (e.target === authModal) closeAuthModal(); });

document.querySelectorAll('.open-activate-btn').forEach(btn => {
  btn.addEventListener('click', openAuthModal);
});

document.getElementById('authModeLogin').addEventListener('click', () => {
  authMode = 'login';
  document.getElementById('authModeLogin').className = 'py-1.5 rounded-lg text-xs font-bold bg-white text-slate-900 shadow-sm';
  document.getElementById('authModeSignup').className = 'py-1.5 rounded-lg text-xs font-bold text-slate-600';
  document.getElementById('authSubmitBtn').textContent = 'Sign In';
  document.getElementById('authError').classList.add('hidden');
  updateAuthUI();
});

document.getElementById('authModeSignup').addEventListener('click', () => {
  authMode = 'signup';
  document.getElementById('authModeSignup').className = 'py-1.5 rounded-lg text-xs font-bold bg-white text-slate-900 shadow-sm';
  document.getElementById('authModeLogin').className = 'py-1.5 rounded-lg text-xs font-bold text-slate-600';
  document.getElementById('authSubmitBtn').textContent = 'Create Account';
  document.getElementById('authError').classList.add('hidden');
  updateAuthUI();
});

document.getElementById('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('authError');
  errEl.classList.add('hidden');
  if (!isHostedApiAvailable()) {
    errEl.textContent = 'Cloud Sync activates automatically once deployed on Netlify.';
    errEl.classList.remove('hidden');
    return;
  }
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  let unlockToken = '';
  try { unlockToken = sessionStorage.getItem('rm_unlock_token') || ''; } catch (err) {}
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: authMode, email, password, unlockToken })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      errEl.textContent = data.error || 'Could not sign in.';
      errEl.classList.remove('hidden');
      return;
    }
    currentUser = data.user;
    if (currentUser.is_pro) {
      try { sessionStorage.removeItem('rm_unlock_token'); } catch (err) {}
    }
    document.getElementById('authPassword').value = '';
    updateAuthUI();
    closeAuthModal();
    if (authMode === 'signup') {
      scheduleCloudSync();
      showToast(currentUser.is_pro ? 'Account created & Pro unlocked!' : 'Account created & synced!');
    } else {
      await loadCloudState();
      showToast(currentUser.is_pro ? 'Signed in — Pro unlocked!' : 'Signed in & loaded your routes!');
    }
  } catch (err) {
    errEl.textContent = 'Network error. Please try again.';
    errEl.classList.remove('hidden');
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  try {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'logout' })
    });
  } catch (err) {}
  currentUser = null;
  updateAuthUI();
  closeAuthModal();
  showToast('Signed out');
});

// Restore local inputs on load
try {
  const savedCalc = JSON.parse(localStorage.getItem('rm_calc_inputs') || 'null');
  if (savedCalc) {
    if (savedCalc.stops) document.getElementById('stopsInput').value = savedCalc.stops;
    if (savedCalc.price) document.getElementById('priceInput').value = savedCalc.price;
    if (savedCalc.serviceMin) document.getElementById('serviceMinInput').value = savedCalc.serviceMin;
    if (savedCalc.driveMin !== undefined) document.getElementById('driveMinInput').value = savedCalc.driveMin;
    if (savedCalc.miles !== undefined) document.getElementById('milesInput').value = savedCalc.miles;
    if (savedCalc.costPerMile !== undefined) document.getElementById('costPerMileInput').value = savedCalc.costPerMile;
    if (savedCalc.fixedCost !== undefined) document.getElementById('fixedCostInput').value = savedCalc.fixedCost;
    if (savedCalc.growth !== undefined) document.getElementById('growthInput').value = savedCalc.growth;
  }
  const savedQuote = JSON.parse(localStorage.getItem('rm_quote_inputs') || 'null');
  if (savedQuote) {
    if (savedQuote.biz) document.getElementById('qBizName').value = savedQuote.biz;
    if (savedQuote.cust) document.getElementById('qCustName').value = savedQuote.cust;
    if (savedQuote.svc) document.getElementById('qServiceType').value = savedQuote.svc;
    if (savedQuote.freq) document.getElementById('qFreq').value = savedQuote.freq;
    if (savedQuote.price !== undefined) document.getElementById('qPrice').value = savedQuote.price;
    if (savedQuote.initFee !== undefined) document.getElementById('qInitialFee').value = savedQuote.initFee;
    if (savedQuote.notes !== undefined) document.getElementById('qNotes').value = savedQuote.notes;
  }
} catch (e) {}

updateCalculator();
renderScenarios();
updateQuotePreview();
renderPlaybook();
updateStripeLinks();
updateProGateUI();
if (window.lucide) lucide.createIcons();
checkSession().then(handleStripeReturn);
