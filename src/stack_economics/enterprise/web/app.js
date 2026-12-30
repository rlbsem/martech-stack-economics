'use strict';
const $ = (id) => document.getElementById(id);
const number = (value) => new Intl.NumberFormat('en-US').format(value);
let packet;
let money;
const labels = {
  reference: 'Reference',
  optimized: 'Cost optimized',
  resilient: 'Capacity resilient',
};

const text = (tag, value, cls) => {
  const el = document.createElement(tag);
  if (value !== undefined) el.textContent = value;
  if (cls) el.className = cls;
  return el;
};

function setStatus(message, tone) {
  $('load-status').textContent = message;
  const wrap = $('status-wrap');
  if (wrap) wrap.dataset.state = tone;
}

function appendRow(target, cells, options = {}) {
  const tr = document.createElement('tr');
  if (options.rowClass) tr.className = options.rowClass;
  const numericCols = new Set(options.numericCols || []);
  cells.forEach((value, idx) => {
    const td = document.createElement('td');
    if (numericCols.has(idx)) td.className = 'num-col';
    td.append(value instanceof Node ? value : document.createTextNode(String(value)));
    tr.append(td);
  });
  $(target).append(tr);
}

function renderComparison() {
  const d = packet.decision;
  const selected = $('architecture').value;
  $('comparison').replaceChildren();
  for (const [name, item] of Object.entries(d.alternatives)) {
    const normal = item.assessment.conditions.find((c) => c.id === 'operating');
    const stress = item.assessment.conditions.find((c) => c.id === 'campaign-disruption');
    appendRow(
      'comparison',
      [
        labels[name],
        money(normal.annual_cents),
        money(stress.annual_cents),
        text('span', item.selection.tier, 'route-tag'),
        item.assessment.feasible
          ? text('span', 'Both feasible', 'state-inline')
          : text('span', 'See rejected constraints', 'tag-err'),
      ],
      {
        numericCols: [1, 2],
        rowClass: name === selected ? 'row-selected' : '',
      }
    );
  }
}

function sensitivity() {
  $('sensitivity-results').replaceChildren();
  for (const item of packet.decision.sensitivity.filter(
    (r) => r.dimension === $('sensitivity').value
  )) {
    const ok = item.plan.status === 'optimal';
    appendRow(
      'sensitivity-results',
      [
        number(item.value),
        item.plan.annual_cents === null ? '—' : money(item.plan.annual_cents),
        item.plan.selection?.tier || '—',
        ok
          ? text('span', item.plan.status, 'state-inline')
          : text('span', item.plan.status, 'tag-err'),
      ],
      {
        numericCols: [0, 1],
        rowClass: ok ? '' : 'row-alert',
      }
    );
  }
}

function render() {
  const d = packet.decision;
  const s = d.scenario;
  const name = $('architecture').value;
  const item = d.alternatives[name];
  const c = item.assessment.conditions.find((cond) => cond.id === $('condition').value);
  const m = c.months.find((mo) => mo.id === $('month').value);

  renderComparison();

  $('monthly').textContent = money(m.cost_cents);
  const reference = d.alternatives.reference.assessment.conditions
    .find((cond) => cond.id === cId())
    .months.find((x) => x.id === m.id);
  const diff = m.cost_cents - reference.cost_cents;
  $('delta').textContent = `${money(diff)} vs same-month reference`;

  const violations = item.assessment.violations.filter((v) => !v.condition || v.condition === c.id);
  const verdict = $('verdict');
  verdict.textContent = violations.length ? 'Requirements not met' : 'Meets declared envelope';
  verdict.className = violations.length ? 'verdict-pill verdict-fail' : 'verdict-pill';

  $('attempts').textContent = number(m.lines.reduce((n, r) => n + r.attempts, 0));
  $('retries').textContent = `Includes ${number(
    m.lines.reduce((n, r) => n + r.retry_requests, 0)
  )} modeled retry requests`;
  $('work-headroom').textContent = number(m.shared_work.headroom);
  $('crm-headroom').textContent = number(m.crm_quota.headroom);

  $('costs').replaceChildren();
  const entries = Object.entries(m.components_cents);
  const max = Math.max(...entries.map(([, v]) => v), 1);
  const total = Math.max(
    entries.reduce((sum, [, v]) => sum + v, 0),
    1
  );
  for (const [key, value] of entries) {
    const row = document.createElement('div');
    row.className = 'cost-line';
    const pct = ((value / total) * 100).toFixed(1) + '%';
    row.append(
      text('span', key.replaceAll('_', ' '), 'cost-name'),
      text('span', pct, 'cost-share'),
      text('strong', money(value), 'cost-val')
    );
    const meter = document.createElement('meter');
    meter.min = 0;
    meter.max = max;
    meter.value = value;
    meter.setAttribute('aria-label', key.replaceAll('_', ' ') + ' USD cents');
    row.append(meter);
    $('costs').append(row);
  }

  $('months').replaceChildren();
  for (const month of c.months) {
    appendRow(
      'months',
      [
        month.id,
        number(month.lines.reduce((n, r) => n + r.source_events, 0)),
        money(month.cost_cents),
      ],
      {
        numericCols: [1, 2],
        rowClass: month.id === m.id ? 'row-selected' : '',
      }
    );
  }

  $('routes').replaceChildren();
  for (const line of m.lines) {
    const w = s.workloads.find((wl) => wl.id === line.workload);
    const route = w.options.find((o) => o.id === line.route);
    appendRow(
      'routes',
      [
        w.purpose,
        text('span', line.route, 'route-tag'),
        `${number(line.source_events)} → ${number(line.downstream_records)}`,
        `${number(line.batches)} + ${number(line.retry_requests)}`,
        `${route.lag_minutes} / ${w.max_lag_minutes} min`,
        money(line.fully_allocated_cents),
      ],
      { numericCols: [2, 3, 4, 5] }
    );
  }

  $('month-record').textContent = JSON.stringify(
    { architecture: name, selection: item.selection, month: m, violations },
    null,
    2
  );
}

const cId = () => $('condition').value;

async function start() {
  const response = await fetch('/api/enterprise');
  if (!response.ok) throw new Error('Evidence unavailable');
  packet = await response.json();
  const d = packet.decision;
  const s = d.scenario;
  money = (cents) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: s.currency,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  const baseline = d.alternatives.reference.assessment.conditions.find(
    (cond) => cond.id === 'operating'
  );
  $('source').textContent = number(
    baseline.months.reduce((n, m) => n + m.lines.reduce((a, r) => a + r.source_events, 0), 0)
  );
  $('records').textContent = number(
    baseline.months.reduce((n, m) => n + m.lines.reduce((a, r) => a + r.downstream_records, 0), 0)
  );
  $('customers').textContent = number(s.customer_population);
  const oracle = d.independent_oracles.optimized;
  $('oracle').textContent = `${number(oracle.configurations_assessed)} eligible choices / ${number(
    oracle.raw_space
  )} raw`;

  for (const m of s.months) {
    const o = text('option', m.id);
    o.value = m.id;
    $('month').append(o);
  }
  $('month').value = '2026-11';
  for (const id of ['architecture', 'condition', 'month']) {
    $(id).addEventListener('change', render);
  }
  $('sensitivity').addEventListener('change', sensitivity);
  $('provenance').textContent = JSON.stringify(
    { verification: packet.verification, download_sha256: packet.download_sha256, scenario: s },
    null,
    2
  );
  $('checks').textContent = JSON.stringify(
    {
      plans: d.plans,
      oracles: d.independent_oracles,
      budget_rejection: d.budget_rejection,
    },
    null,
    2
  );
  render();
  sensitivity();
  $('content').hidden = false;
  setStatus('Verified recorded model loaded · no execution or external writes available', 'ok');
}

start().catch((error) => {
  setStatus('Unable to load verified evidence: ' + error.message, 'err');
});
