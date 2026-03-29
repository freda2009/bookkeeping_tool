/* ========= 你只要改這兩個 ========= */
const GOOGLE_CLIENT_ID = '208816868977-e6m5vmp5fv09kvsfuk0hqeeh1f4lk6tl.apps.googleusercontent.com';
const SPREADSHEET_ID = '1Az6GECBXagcq1hQjguXfGwF00JCXirJrwEcRU8ivtC0';
/* =================================== */

const SHEET_RECORDS = '記帳紀錄';
const SHEET_FIELDS = '欄位表';
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const state = {
  tokenClient: null,
  accessToken: '',
  spreadsheetMeta: null,
  records: [],
  fieldRows: [],
  categories: [],
  payments: [],
  month: '',
  editing: null,
  activeFieldRow: null
};

const palette = ['#2563eb', '#16a34a', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#db2777', '#84cc16', '#0f766e', '#64748b'];

const els = {};
document.addEventListener('DOMContentLoaded', boot);

function boot() {
  cacheEls();
  setDefaultDates();
  bindUI();

  if (!GOOGLE_CLIENT_ID || !SPREADSHEET_ID) {
    setNotice('請先在 js/all.js 填入 GOOGLE_CLIENT_ID 與 SPREADSHEET_ID。', 'warn');
  } else {
    setNotice('請按「登入 Google」開始讀取試算表。', 'info');
  }

  if (window.google?.accounts?.oauth2) {
    initGoogleAuth();
  } else {
    waitForGoogleLibrary();
  }
}

function cacheEls() {
  const ids = [
    'btnAuth','btnSignOut','btnManageFields','notice','syncState','recordForm','formTitle','btnSave','btnCancelEdit',
    'date','type','category','payment','amount','description','monthFilter','recordsTbody','incomeTotal','expenseTotal',
    'netTotal','recordCount','dailyChart','categoryChart','fieldModal','btnCloseFieldModal','categoryList','paymentList',
    'btnAddCategory','btnAddPayment','btnAddCategoryFromModal','btnAddPaymentFromModal','editingRow','editingId'
  ];
  ids.forEach(id => els[id] = document.getElementById(id));
}

function bindUI() {
  els.btnAuth.addEventListener('click', login);
  els.btnSignOut.addEventListener('click', logout);
  els.btnManageFields.addEventListener('click', openFieldModal);
  els.btnCloseFieldModal.addEventListener('click', closeFieldModal);
  els.fieldModal.addEventListener('click', (e) => { if (e.target === els.fieldModal) closeFieldModal(); });

  els.recordForm.addEventListener('submit', saveRecord);
  els.btnCancelEdit.addEventListener('click', cancelEdit);

  els.monthFilter.addEventListener('change', () => {
    state.month = els.monthFilter.value;
    renderAll();
  });

  els.btnAddCategory.addEventListener('click', () => addFieldOption('category'));
  els.btnAddPayment.addEventListener('click', () => addFieldOption('payment'));
  els.btnAddCategoryFromModal.addEventListener('click', () => addFieldOption('category'));
  els.btnAddPaymentFromModal.addEventListener('click', () => addFieldOption('payment'));

  window.addEventListener('resize', () => {
    if (!state.records.length) return;
    renderCharts();
  });
}

function waitForGoogleLibrary() {
  const timer = setInterval(() => {
    if (window.google?.accounts?.oauth2) {
      clearInterval(timer);
      initGoogleAuth();
    }
  }, 100);
}

function initGoogleAuth() {
  state.tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: SHEETS_SCOPE,
    callback: async (response) => {
      if (response?.error) {
        setNotice(`登入失敗：${response.error}`, 'error');
        return;
      }
      state.accessToken = response.access_token;
      els.btnSignOut.disabled = false;
      els.btnManageFields.disabled = false;
      els.btnAuth.textContent = '重新登入';
      setNotice('登入成功，正在讀取資料...', 'success');
      try {
        await loadSpreadsheet();
      } catch (err) {
        console.error(err);
        setNotice(`讀取資料失敗：${err.message}`, 'error');
      }
    }
  });
}

function login() {
  if (!state.tokenClient) return;
  state.tokenClient.requestAccessToken({ prompt: 'consent' });
}

async function logout() {
  if (!state.accessToken) return;
  const token = state.accessToken;
  state.accessToken = '';
  state.records = [];
  state.fieldRows = [];
  state.categories = [];
  state.payments = [];
  els.btnSignOut.disabled = true;
  els.btnManageFields.disabled = true;
  els.btnAuth.textContent = '登入 Google';
  google.accounts.oauth2.revoke(token, () => {});
  renderAll();
  clearTable();
  clearSelects();
  setNotice('已登出。', 'info');
}

function setDefaultDates() {
  const today = localDateString(new Date());
  els.date.value = today;
  els.monthFilter.value = today.slice(0, 7);
  state.month = els.monthFilter.value;
}

function setNotice(message, kind = 'info') {
  els.notice.textContent = message;
  els.notice.className = 'notice';
  if (kind === 'warn') els.notice.style.background = '#fff7ed';
  else if (kind === 'error') els.notice.style.background = '#fef2f2';
  else if (kind === 'success') els.notice.style.background = '#ecfdf5';
  else els.notice.style.background = '#eff6ff';
}

async function loadSpreadsheet() {
  state.spreadsheetMeta = await apiGet(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}?fields=sheets.properties`);
  await Promise.all([loadRecords(), loadFields()]);
  populateFieldSelects();
  renderAll();
  setNotice('資料已同步完成。', 'success');
}

async function loadRecords() {
  const res = await apiGet(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_RECORDS}!A1:G`)}`);
  const values = res.values || [];
  const hasHeader = isRecordHeader(values[0]);
  const startIndex = hasHeader ? 1 : 0;
  state.records = values.slice(startIndex).map((row, idx) => ({
    rowNumber: startIndex + idx + 1,
    id: row[0] ?? '',
    date: row[1] ?? '',
    type: row[2] ?? '',
    category: row[3] ?? '',
    amount: Number(row[4] || 0),
    description: row[5] ?? '',
    payment: row[6] ?? ''
  })).filter(r => r.id || r.date || r.type || r.category || r.amount || r.description || r.payment);
}

async function loadFields() {
  const res = await apiGet(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_FIELDS}!A1:C`)}`);
  const values = res.values || [];
  const hasHeader = isFieldHeader(values[0]);
  const rows = values.slice(hasHeader ? 1 : 0).map((row, idx) => ({
    rowNumber: (hasHeader ? 2 : 1) + idx,
    type: row[0] ?? '',
    category: row[1] ?? '',
    payment: row[2] ?? ''
  }));
  state.fieldRows = rows;

  state.categories = unique(
    rows.map(r => r.category).filter(Boolean).map(v => v.trim())
  );
  state.payments = unique(
    rows.map(r => r.payment).filter(Boolean).map(v => v.trim())
  );

  ensureSelectOptions();
}

function isRecordHeader(row = []) {
  return String(row[0] || '').trim() === 'ID' || String(row[1] || '').trim() === 'Date';
}

function isFieldHeader(row = []) {
  return String(row[0] || '').trim() === 'Type' || String(row[1] || '').trim() === 'Category';
}

function ensureSelectOptions() {
  populateSelect(els.category, state.categories);
  populateSelect(els.payment, state.payments);
  if (!els.category.value && state.categories.length) els.category.value = state.categories[0];
  if (!els.payment.value && state.payments.length) els.payment.value = state.payments[0];
}

function clearSelects() {
  els.category.innerHTML = '';
  els.payment.innerHTML = '';
}

function populateSelect(select, values) {
  const current = select.value;
  select.innerHTML = '';
  const options = values.length ? values : [''];
  for (const value of options) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = value || '（無選項）';
    select.appendChild(opt);
  }
  if (values.includes(current)) select.value = current;
}

function populateFieldSelects() {
  ensureSelectOptions();
}

function renderAll() {
  renderSummary();
  renderCharts();
  renderTable();
  if (els.fieldModal && !els.fieldModal.classList.contains('hidden')) renderFieldModal();
  els.syncState.textContent = state.accessToken ? '已登入，資料已同步' : '尚未登入';
}

function filteredRecords() {
  const month = state.month || els.monthFilter.value;
  return state.records
    .filter(r => !month || String(r.date || '').startsWith(month))
    .slice()
    .sort((a, b) => {
      const da = new Date(a.date || 0).getTime();
      const db = new Date(b.date || 0).getTime();
      if (db !== da) return db - da;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
}

function renderSummary() {
  const list = filteredRecords();
  const income = list.filter(r => r.type === '收入').reduce((s, r) => s + r.amount, 0);
  const expense = list.filter(r => r.type === '支出').reduce((s, r) => s + r.amount, 0);
  const net = income - expense;

  els.incomeTotal.textContent = formatMoney(income);
  els.expenseTotal.textContent = formatMoney(expense);
  els.netTotal.textContent = formatMoney(net);
  els.recordCount.textContent = String(list.length);
}

function renderTable() {
  const list = filteredRecords();
  els.recordsTbody.innerHTML = '';

  if (!list.length) {
    els.recordsTbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">目前沒有符合月份條件的資料</td>
      </tr>`;
    return;
  }

  for (const r of list) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(r.date)}</td>
      <td><span class="badge ${r.type === '收入' ? 'badge-income' : 'badge-expense'}">${escapeHtml(r.type)}</span></td>
      <td>${escapeHtml(r.category)}</td>
      <td>${formatMoney(r.amount)}</td>
      <td>${escapeHtml(r.description)}</td>
      <td>${escapeHtml(r.payment)}</td>
      <td>
        <div class="row-actions">
          <button class="action-btn action-edit" data-action="edit" data-row="${r.rowNumber}">修改</button>
          <button class="action-btn action-delete" data-action="delete" data-row="${r.rowNumber}">刪除</button>
        </div>
      </td>
    `;
    tr.querySelector('[data-action="edit"]').addEventListener('click', () => startEdit(r));
    tr.querySelector('[data-action="delete"]').addEventListener('click', () => deleteRecord(r));
    els.recordsTbody.appendChild(tr);
  }
}

function clearTable() {
  els.recordsTbody.innerHTML = '';
}

function renderCharts() {
  renderDailyChart();
  renderCategoryChart();
}

function renderDailyChart() {
  const canvas = els.dailyChart;
  const ctx = canvas.getContext('2d');
  resizeCanvas(canvas);

  const list = filteredRecords();
  const month = state.month || els.monthFilter.value;
  const [year, mon] = (month || localDateString(new Date()).slice(0, 7)).split('-').map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();

  const incomeByDay = Array.from({ length: daysInMonth }, () => 0);
  const expenseByDay = Array.from({ length: daysInMonth }, () => 0);

  for (const r of list) {
    const d = new Date(r.date);
    if (Number.isNaN(d.getTime()) || d.getMonth() + 1 !== mon || d.getFullYear() !== year) continue;
    const idx = d.getDate() - 1;
    if (r.type === '收入') incomeByDay[idx] += r.amount;
    if (r.type === '支出') expenseByDay[idx] += r.amount;
  }

  const series = [
    { name: '收入', data: incomeByDay, color: '#16a34a' },
    { name: '支出', data: expenseByDay, color: '#ef4444' }
  ];

  drawGroupedBarChart(ctx, canvas, {
    labels: Array.from({ length: daysInMonth }, (_, i) => String(i + 1)),
    series,
    yLabel: '金額'
  });
}

function renderCategoryChart() {
  const canvas = els.categoryChart;
  const ctx = canvas.getContext('2d');
  resizeCanvas(canvas);

  const expenseList = filteredRecords().filter(r => r.type === '支出');
  const map = new Map();
  for (const r of expenseList) map.set(r.category || '未分類', (map.get(r.category || '未分類') || 0) + r.amount);

  const items = [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);

  drawDoughnutChart(ctx, canvas, items);
}

function resizeCanvas(canvas) {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(320, canvas.clientWidth || 320);
  const height = canvas.getAttribute('height') ? Number(canvas.getAttribute('height')) : 260;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function drawGroupedBarChart(ctx, canvas, { labels, series }) {
  const width = canvas.clientWidth || 320;
  const height = Number(canvas.getAttribute('height')) || 260;
  ctx.clearRect(0, 0, width, height);

  const padding = { top: 18, right: 18, bottom: 40, left: 52 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const maxVal = Math.max(1, ...series.flatMap(s => s.data));
  const gridLines = 4;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = '#e5e7eb';
  ctx.fillStyle = '#6b7280';
  ctx.font = '12px system-ui';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (let i = 0; i <= gridLines; i++) {
    const y = padding.top + (chartH / gridLines) * i;
    const value = maxVal - (maxVal / gridLines) * i;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
    ctx.fillText(Math.round(value).toString(), padding.left - 8, y);
  }

  const groupWidth = chartW / labels.length;
  const barWidth = Math.min(16, groupWidth / (series.length + 1));

  series.forEach((s, sIdx) => {
    ctx.fillStyle = s.color;
    s.data.forEach((val, i) => {
      const x = padding.left + i * groupWidth + groupWidth / 2 - ((series.length * barWidth) + (series.length - 1) * 4) / 2 + sIdx * (barWidth + 4);
      const barH = (val / maxVal) * chartH;
      const y = padding.top + chartH - barH;
      roundRect(ctx, x, y, barWidth, barH, 6);
      ctx.fill();
    });
  });

  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const step = Math.max(1, Math.ceil(labels.length / 12));
  labels.forEach((label, i) => {
    if (i % step !== 0 && i !== labels.length - 1) return;
    const x = padding.left + i * groupWidth + groupWidth / 2;
    ctx.fillText(label, x, height - padding.bottom + 10);
  });

  const legendY = 8;
  let lx = width - 160;
  series.forEach(s => {
    ctx.fillStyle = s.color;
    ctx.fillRect(lx, legendY + 3, 10, 10);
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(s.name, lx + 14, legendY);
    lx += 54;
  });
}

function drawDoughnutChart(ctx, canvas, items) {
  const width = canvas.clientWidth || 320;
  const height = Number(canvas.getAttribute('height')) || 260;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  const total = items.reduce((s, i) => s + i.value, 0);
  if (!total) {
    ctx.fillStyle = '#6b7280';
    ctx.font = '14px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('目前沒有支出資料', width / 2, height / 2);
    return;
  }

  const cx = Math.round(width * 0.32);
  const cy = Math.round(height * 0.50);
  const radius = Math.min(width, height) * 0.28;
  const innerRadius = radius * 0.62;
  let start = -Math.PI / 2;

  items.forEach((item, idx) => {
    const slice = (item.value / total) * Math.PI * 2;
    const end = start + slice;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, end);
    ctx.arc(cx, cy, innerRadius, end, start, true);
    ctx.closePath();
    ctx.fillStyle = palette[idx % palette.length];
    ctx.fill();
    start = end;
  });

  ctx.fillStyle = '#111827';
  ctx.font = '700 14px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('支出分類', cx, cy - 8);
  ctx.font = '12px system-ui';
  ctx.fillStyle = '#6b7280';
  ctx.fillText(`共 ${formatMoney(total)}`, cx, cy + 14);

  const legendX = Math.round(width * 0.58);
  const legendY = 36;
  const legendMax = 7;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '13px system-ui';

  items.slice(0, legendMax).forEach((item, idx) => {
    const y = legendY + idx * 28;
    ctx.fillStyle = palette[idx % palette.length];
    ctx.beginPath();
    ctx.arc(legendX, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.fillText(`${item.label}`, legendX + 14, y - 1);
    ctx.fillStyle = '#6b7280';
    ctx.textAlign = 'right';
    ctx.fillText(formatMoney(item.value), width - 18, y - 1);
    ctx.textAlign = 'left';
  });

  if (items.length > legendMax) {
    ctx.fillStyle = '#6b7280';
    ctx.fillText(`還有 ${items.length - legendMax} 項`, legendX, legendY + legendMax * 28 + 2);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

async function saveRecord(e) {
  e.preventDefault();
  if (!state.accessToken) return setNotice('請先登入 Google。', 'error');

  const payload = collectFormValues();
  if (!payload) return;

  try {
    if (state.editing) {
      await updateRecord(payload);
      setNotice('資料已修改。', 'success');
    } else {
      await appendRecord(payload);
      setNotice('資料已新增。', 'success');
    }
    await loadSpreadsheet();
    resetForm();
  } catch (err) {
    console.error(err);
    setNotice(`儲存失敗：${err.message}`, 'error');
  }
}

function collectFormValues() {
  const date = els.date.value;
  const type = els.type.value;
  const category = els.category.value.trim();
  const payment = els.payment.value.trim();
  const amount = Number(els.amount.value);
  const description = els.description.value.trim();

  if (!date || !type || !category || !payment || !description || !Number.isFinite(amount)) {
    setNotice('請完整填寫所有欄位。', 'warn');
    return null;
  }

  return {
    id: state.editing?.id || String(Date.now()),
    date,
    type,
    category,
    amount,
    description,
    payment
  };
}

async function appendRecord(payload) {
  const body = { values: [[payload.id, payload.date, payload.type, payload.category, payload.amount, payload.description, payload.payment]] };
  await apiPost(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_RECORDS}!A:G`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, body);
}

async function updateRecord(payload) {
  const row = state.editing.rowNumber;
  const body = { values: [[payload.id, payload.date, payload.type, payload.category, payload.amount, payload.description, payload.payment]] };
  await apiPut(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_RECORDS}!A${row}:G${row}`)}?valueInputOption=USER_ENTERED`, body);
}

async function deleteRecord(record) {
  if (!confirm(`確定要刪除這筆資料嗎？\n${record.date} / ${record.description}`)) return;
  try {
    const sheetId = getSheetIdByName(SHEET_RECORDS);
    await apiPost(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}:batchUpdate`, {
      requests: [{
        deleteDimension: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: record.rowNumber - 1,
            endIndex: record.rowNumber
          }
        }
      }]
    });
    setNotice('資料已刪除。', 'success');
    await loadSpreadsheet();
    if (state.editing?.rowNumber === record.rowNumber) resetForm();
  } catch (err) {
    console.error(err);
    setNotice(`刪除失敗：${err.message}`, 'error');
  }
}

function startEdit(record) {
  state.editing = record;
  els.editingRow.value = record.rowNumber;
  els.editingId.value = record.id;
  els.date.value = record.date;
  els.type.value = record.type;
  populateSelect(els.category, state.categories);
  populateSelect(els.payment, state.payments);
  els.category.value = record.category;
  els.payment.value = record.payment;
  els.amount.value = record.amount;
  els.description.value = record.description;

  els.formTitle.textContent = '修改記帳';
  els.btnSave.textContent = '更新';
  els.btnCancelEdit.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEdit() {
  resetForm();
  setNotice('已取消修改。', 'info');
}

function resetForm() {
  state.editing = null;
  els.editingRow.value = '';
  els.editingId.value = '';
  els.recordForm.reset();
  els.date.value = localDateString(new Date());
  els.category.value = state.categories[0] || '';
  els.payment.value = state.payments[0] || '';
  els.formTitle.textContent = '新增記帳';
  els.btnSave.textContent = '新增';
  els.btnCancelEdit.hidden = true;
}

function openFieldModal() {
  if (!state.accessToken) return setNotice('請先登入 Google。', 'error');
  renderFieldModal();
  els.fieldModal.classList.remove('hidden');
  els.fieldModal.setAttribute('aria-hidden', 'false');
}

function closeFieldModal() {
  els.fieldModal.classList.add('hidden');
  els.fieldModal.setAttribute('aria-hidden', 'true');
  state.activeFieldRow = null;
}

function renderFieldModal() {
  els.categoryList.innerHTML = '';
  els.paymentList.innerHTML = '';

  renderFieldRows('category', els.categoryList);
  renderFieldRows('payment', els.paymentList);
}

function renderFieldRows(kind, container) {
  const rows = state.fieldRows
    .filter(r => kind === 'category' ? r.category : r.payment)
    .map(r => ({
      rowNumber: r.rowNumber,
      value: kind === 'category' ? r.category : r.payment
    }));

  if (!rows.length) {
    container.innerHTML = `<div class="option-empty">目前沒有項目</div>`;
  }

  rows.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'option-row';
    row.innerHTML = `
      <input type="text" value="${escapeAttr(item.value)}" data-kind="${kind}" data-row="${item.rowNumber}" />
      <button type="button" class="btn btn-primary" data-action="save">儲存</button>
      <button type="button" class="btn btn-ghost" data-action="delete">刪除</button>
    `;
    row.querySelector('[data-action="save"]').addEventListener('click', () => updateFieldOption(kind, item.rowNumber, row.querySelector('input').value));
    row.querySelector('[data-action="delete"]').addEventListener('click', () => deleteFieldOption(kind, item.rowNumber));
    container.appendChild(row);
  });
}

async function addFieldOption(kind) {
  if (!state.accessToken) return setNotice('請先登入 Google。', 'error');
  const label = kind === 'category' ? '新增 Category 選項' : '新增 Payment 選項';
  const value = prompt(label);
  if (!value) return;
  const clean = value.trim();
  if (!clean) return;
  const exists = (kind === 'category' ? state.categories : state.payments).some(v => v === clean);
  if (exists) return setNotice('這個選項已存在。', 'warn');

  try {
    const col = kind === 'category' ? 'B:B' : 'C:C';
    const row = kind === 'category' ? ['', clean, ''] : ['', '', clean];
    await apiPost(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_FIELDS}!${col}`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
      values: [row]
    });
    setNotice('欄位已新增。', 'success');
    await loadSpreadsheet();
    if (!els.fieldModal.classList.contains('hidden')) renderFieldModal();
  } catch (err) {
    console.error(err);
    setNotice(`新增欄位失敗：${err.message}`, 'error');
  }
}

async function updateFieldOption(kind, rowNumber, value) {
  if (!value || !value.trim()) return setNotice('欄位名稱不能是空白。', 'warn');
  const clean = value.trim();

  try {
    const cell = kind === 'category' ? `B${rowNumber}` : `C${rowNumber}`;
    await apiPut(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_FIELDS}!${cell}`)}?valueInputOption=USER_ENTERED`, {
      values: [[clean]]
    });
    setNotice('欄位已修改。', 'success');
    await loadSpreadsheet();
    if (!els.fieldModal.classList.contains('hidden')) renderFieldModal();
  } catch (err) {
    console.error(err);
    setNotice(`修改欄位失敗：${err.message}`, 'error');
  }
}

async function deleteFieldOption(kind, rowNumber) {
  if (!confirm('確定要刪除這個欄位選項嗎？')) return;
  try {
    const cell = kind === 'category' ? `B${rowNumber}` : `C${rowNumber}`;
    await apiClear(`https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeRange(`${SHEET_FIELDS}!${cell}`)}:clear`, {});
    setNotice('欄位已刪除。', 'success');
    await loadSpreadsheet();
    if (!els.fieldModal.classList.contains('hidden')) renderFieldModal();
  } catch (err) {
    console.error(err);
    setNotice(`刪除欄位失敗：${err.message}`, 'error');
  }
}

function getSheetIdByName(sheetName) {
  const sheet = state.spreadsheetMeta?.sheets?.find(s => s.properties?.title === sheetName);
  if (!sheet?.properties?.sheetId && sheet?.properties?.sheetId !== 0) throw new Error(`找不到工作表：${sheetName}`);
  return sheet.properties.sheetId;
}

function encodeRange(range) {
  return encodeURIComponent(range).replace(/%2F/g, '/');
}

async function apiGet(url) {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${state.accessToken}` }
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${state.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function apiPut(url, body) {
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${state.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function apiClear(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${state.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(await readError(res));
  return res.json();
}

async function readError(res) {
  const text = await res.text();
  try {
    const json = JSON.parse(text);
    return json.error?.message || text || `${res.status} ${res.statusText}`;
  } catch {
    return text || `${res.status} ${res.statusText}`;
  }
}

function localDateString(date) {
  const tz = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - tz).toISOString().slice(0, 10);
}

function formatMoney(n) {
  return new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 }).format(Number(n || 0));
}

function unique(arr) {
  return [...new Set(arr.filter(Boolean))];
}

function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(str = '') {
  return escapeHtml(str).replaceAll('`', '&#96;');
}
