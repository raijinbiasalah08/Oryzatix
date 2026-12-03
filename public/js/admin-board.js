/* Signed-in workspace: disease boards for admins and farmers, card boards, and Ory's scan picker.
   Loaded before rice-detector.js; the functions here use its helpers and state when called. */
const BOARD_LANES = [
  ['blast', 'Leaf Blast', /blast/i],
  ['blb', 'Bacterial Leaf Blight', /bacterial|^blb$/i],
  ['sheath_blight', 'Sheath Blight', /sheath/i],
  ['tungro', 'Rice Tungro Disease', /tungro/i],
  ['brown_spot', 'Brown Spot', /brown[ _]spot/i],
  ['healthy', 'Healthy', /healthy/i],
];
let boardScans = [];
let orySelectedScan = null;

const isAdminUser = () => Boolean(currentUser && currentUser.role === 'admin');
const boardScanIsHealthy = scan => scan.severity === 'healthy' || /healthy/i.test(scan.disease_name || '');
const boardShortDate = scan => String(scan.created_at || '').split(',')[0];

function boardPhoto(scan) {
  const url = resolveClientImageUrl(scan.image_url);
  return url
    ? `<img src="${escapeHtml(url)}" alt="" loading="lazy" onerror="markScanPhotoUnavailable(this);">`
    : '<span class="board-no-photo">No photo</span>';
}

/* ── Dashboards. `prefix` is "admin", "staff" or "home" (farmers and guests). ── */
const boardPrefix = () => ({ admin: 'admin', agri_worker: 'staff' })[currentUser?.role] || 'home';

function updateBoardDates() {
  document.querySelectorAll('.board-date').forEach(element => {
    element.textContent = new Date().toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  });
}

function setBoardHeader(prefix, summary) {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  document.getElementById(`${prefix}BoardTitle`).textContent = `Good ${part}${currentUser?.name ? ', ' + currentUser.name : ''}`;
  document.getElementById(`${prefix}BoardSummary`).textContent = summary;
  document.getElementById(`${prefix}BoardTitle`).closest('.board-head-title').dataset.part = part;
  updateBoardDates();
}

function renderBoard(prefix, totals, emptySummary) {
  const lanes = BOARD_LANES
    .map(([key, label, pattern]) => {
      const scans = boardScans.filter(scan => key === 'healthy' ? boardScanIsHealthy(scan) : !boardScanIsHealthy(scan) && pattern.test(scan.disease_name || ''));
      return { key, label, scans, total: totals ? Math.max(0, Number(totals[key]?.count) || 0) : scans.length };
    })
    .sort((a, b) => (a.key === 'healthy') - (b.key === 'healthy') || b.total - a.total);
  const max = Math.max(1, ...lanes.map(lane => lane.total));
  const leader = lanes[0];
  const tied = lanes.filter(lane => lane.key !== 'healthy' && lane.total === leader.total).length > 1;
  const scanCount = `${leader.total} ${leader.total === 1 ? 'scan' : 'scans'}`;

  setBoardHeader(prefix, !leader.total
    ? (boardScans.length ? 'No disease detected yet.' : emptySummary)
    : tied ? `Several diseases are tied at ${scanCount} each.`
      : `${leader.label} is the most detected disease, with ${scanCount}.`);

  const container = document.getElementById(`${prefix}BoardLanes`);
  clearDataSkeleton(container);
  container.innerHTML = '<h2 class="board-panel-title">Scans by disease</h2>' + lanes.map(lane => `
    <section class="board-lane">
      <strong class="board-count">${lane.total}</strong>
      <div>
        <h3>${lane.label}</h3>
        <div class="board-meter${lane.key === 'healthy' ? ' healthy' : ''}" aria-hidden="true"><i style="width:${lane.total / max * 100}%"></i></div>
      </div>
      <button type="button" class="board-btn" onclick="selectAndShowTreatment('${lane.key}')" aria-label="Open ${lane.label} guide">${lane.key === 'healthy' ? 'Care guide' : 'Treatment'}</button>
    </section>`).join('');

  document.getElementById(`${prefix}BoardRecent`).innerHTML = boardScans.length ? `
    <h2 class="board-panel-title">Recent scans</h2>
    <div class="board-thumbs">${boardScans.slice(0, 10).map(scan => `
      <button type="button" class="board-thumb" data-scan-id="${Number(scan.id)}" aria-pressed="false" onclick="selectBoardScan(${Number(scan.id)}, true)">
        ${boardPhoto(scan)}
        <span><strong>${escapeHtml(scan.disease_name)}</strong>${escapeHtml(boardShortDate(scan))}, ${formatConfidencePercent(scan.confidence)}</span>
      </button>`).join('')}</div>` : '';

  if (boardScans.length) {
    selectBoardScan(boardScans[0].id);
  } else {
    const spot = document.getElementById(`${prefix}BoardSpot`);
    clearDataSkeleton(spot);
    spot.innerHTML = `<h2>No scans yet</h2><p>Capture or upload a leaf photo to check it for rice diseases.</p>
      <button type="button" class="board-btn" onclick="showScreen('scan')">Scan a leaf</button>`;
  }
}

function renderAdminBoard(data) {
  boardScans = data.recent_scans || [];
  renderBoard('admin', data.disease_distribution || {}, 'No scans yet.');
}

/* Field scans from every farmer. Keeps the open scan selected after advice is saved or data is refreshed. */
function renderStaffBoard(data) {
  if (boardPrefix() !== 'staff') return;
  const openId = Number(document.querySelector('#staffBoardRecent .board-thumb[aria-pressed="true"]')?.dataset.scanId);
  boardScans = data.recent_scans || [];
  const totals = Object.fromEntries(Object.entries(data.disease_counts || {}).map(([key, count]) => [key, { count }]));
  renderBoard('staff', totals, 'No field scans yet.');
  if (openId) selectBoardScan(openId);
}

/* A person's own scan records use different field names from the admin overview. */
function renderHomeBoard(records) {
  if (boardPrefix() !== 'home') return;
  boardScans = records.map(record => ({
    id: Number(record.id) || 0,
    image_url: record.image_url,
    disease_name: record.disease || 'Rice leaf',
    scientific_name: record.scientific || '',
    confidence: record.confidence,
    severity: isHealthyScanResult(record) ? 'healthy' : 'unassessed',
    severity_text: scanSeverityLabel(record),
    created_at: [record.date || record.dateLabel, record.time].filter(Boolean).join(' '),
    local_only: Boolean(record.local_only),
  }));
  const healthy = boardScans.filter(boardScanIsHealthy).length;
  setLoadedText(document.getElementById('homeStatTotal'), boardScans.length);
  setLoadedText(document.getElementById('homeStatDiseased'), boardScans.length - healthy);
  setLoadedText(document.getElementById('homeStatHealthy'), healthy);
  renderBoard('home', null, 'Scan your first leaf to get started.');
}

function selectBoardScan(scanId, reveal = false) {
  const scan = boardScans.find(item => item.id === scanId);
  const prefix = boardPrefix();
  const spot = document.getElementById(`${prefix}BoardSpot`);
  if (!scan || !spot) return;
  document.querySelectorAll('.board-thumb').forEach(button => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.scanId) === scanId));
  });
  const healthy = boardScanIsHealthy(scan);
  const details = {
    admin: ['openAdminScanPreview', 'View details'],
    staff: ['openStaffAdvisoryModal', scan.notes ? 'Edit advice' : 'Add advice'],
    home: ['viewHistoryScanDetail', 'View details'],
  }[prefix];
  const lane = BOARD_LANES.find(([key, , pattern]) => healthy ? key === 'healthy' : pattern.test(scan.disease_name || ''));
  clearDataSkeleton(spot);
  spot.innerHTML = `
    <div class="board-spot-photo">${boardPhoto(scan)}</div>
    <div class="board-spot-info">
    <div>
      <span class="board-label">${scan === boardScans[0] ? 'Latest scan: ' : ''}${healthy ? 'healthy leaf' : 'not healthy leaf'}</span>
      <h2>${escapeHtml(scan.disease_name)}</h2>
      <em>${escapeHtml(scan.scientific_name)}</em>
    </div>
    <div class="board-spot-actions">
      ${lane ? `<button type="button" class="board-btn" onclick="selectAndShowTreatment('${lane[0]}')">${healthy ? 'Care guide' : 'See treatment'}</button>` : ''}
      <button type="button" class="board-btn light" onclick="askOryAboutScan(${Number(scan.id)})">Ask Ory about this</button>
      <button type="button" class="board-btn light" onclick="${details[0]}(${Number(scan.id)})">${details[1]}</button>
    </div>
    <dl>
      <div><dt>Confidence</dt><dd>${formatConfidencePercent(scan.confidence)}</dd></div>
      ${prefix !== 'home' ? `<div><dt>Scanned by</dt><dd>${escapeHtml(scan.farmer_name)}</dd></div>
      <div><dt>Location</dt><dd>${escapeHtml(scan.location)}</dd></div>` : `<div><dt>Severity</dt><dd>${escapeHtml(scan.severity_text)}</dd></div>
      ${scan.local_only ? '<div><dt>Saved</dt><dd>On this device</dd></div>' : ''}`}
      <div class="wide"><dt>Date</dt><dd>${escapeHtml(scan.created_at)}</dd></div>
      ${prefix === 'staff' && scan.notes ? `<div class="wide"><dt>Staff advice</dt><dd class="board-advice">${escapeHtml(scan.notes)}</dd></div>` : ''}
    </dl>
    </div>`;
  if (reveal) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    spot.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
  }
}

function renderBoardMessage(prefix, message) {
  boardScans = [];
  setBoardHeader(prefix, '');
  document.getElementById(`${prefix}BoardRecent`).innerHTML = '';
  [`${prefix}BoardLanes`, `${prefix}BoardSpot`].forEach((id, index) => {
    const element = document.getElementById(id);
    clearDataSkeleton(element);
    element.innerHTML = index ? '<h2>No scan to show</h2>' : `<p class="board-empty">${escapeHtml(message)}</p>`;
  });
}

/* ── Table rows shown as grouped cards on desktop. CSS uses the variables set here. ── */
function arrangeBoardCards(tbody, groups) {
  const rows = Math.max(1, ...groups.map(group => Math.ceil(group.rows.length / group.width)));
  const columns = groups.reduce((total, group) => total + group.width, 0);
  tbody.style.setProperty('--board-columns', columns);
  let start = 1;
  groups.forEach(group => {
    const heading = document.createElement('tr');
    heading.className = 'board-group';
    heading.innerHTML = `<td colspan="7"><span>${escapeHtml(group.title)}</span><strong>${group.total}</strong></td>`;
    heading.style.setProperty('--column', `${start} / span ${group.width}`);
    heading.style.setProperty('--rows', rows + 1);
    tbody.append(heading);
    group.rows.forEach((row, index) => {
      row.style.setProperty('--column', start + index % group.width);
      row.style.setProperty('--row', Math.floor(index / group.width) + 2);
      tbody.append(row);
    });
    start += group.width;
  });
}

function arrangeHistoryByDay(tbody, scans) {
  const days = new Map();
  [...tbody.rows].forEach((row, index) => {
    const day = scans[index].date || scans[index].dateLabel || 'Today';
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(row);
  });
  arrangeBoardCards(tbody, [...days].map(([title, rows]) => ({ title, rows, total: rows.length, width: 1 })));
}

function arrangeUsersByRole(tbody, users) {
  const roles = [['farmer', 'Farmers'], ['agri_worker', 'Extension staff'], ['admin', 'Admins']]
    .filter(([role]) => activeAdminRoleFilter === 'all' || activeAdminRoleFilter === role);
  const rows = [...tbody.rows];
  arrangeBoardCards(tbody, roles.map(([role, title]) => ({
    title,
    total: adminFilteredUsersList.filter(user => user.role === role).length,
    rows: rows.filter((_, index) => users[index].role === role),
    width: roles.length === 1 ? 4 : (role === 'farmer' ? 2 : 1),
  })));
}

/* ── Ory: choose a scan, then ask about it ── */
const ORY_QUESTIONS = {
  english: [['What are the symptoms?', d => `What are the symptoms of ${d}?`], ['What causes it?', d => `What causes ${d}?`], ['How do I treat it?', d => `How do I treat ${d}?`], ['How do I prevent it?', d => `How do I prevent ${d}?`]],
  tagalog: [['Ano ang mga sintomas?', d => `Ano ang mga sintomas ng ${d}?`], ['Ano ang sanhi nito?', d => `Ano ang sanhi ng ${d}?`], ['Paano ito gagamutin?', d => `Paano gagamutin ang ${d}?`], ['Paano ito maiiwasan?', d => `Paano maiiwasan ang ${d}?`]],
};
const oryLanguage = () => document.getElementById('uiLanguage')?.value === 'tagalog' ? 'tagalog' : 'english';

function renderOryQuestions() {
  document.getElementById('langEnOry')?.classList.toggle('active', oryLanguage() === 'english');
  document.getElementById('langTlOry')?.classList.toggle('active', oryLanguage() === 'tagalog');
  const bar = document.getElementById('oryQuestions');
  if (!bar) return;
  const questions = ORY_QUESTIONS[oryLanguage()].filter((_, index) => !orySelectedScan || !boardScanIsHealthy(orySelectedScan) || index === 3);
  bar.hidden = !orySelectedScan;
  bar.replaceChildren(...questions.map(([label, build]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = orySelectedScan && boardScanIsHealthy(orySelectedScan)
      ? (oryLanguage() === 'tagalog' ? 'Paano ito mapapanatiling malusog?' : 'How do I keep it healthy?')
      : label;
    button.addEventListener('click', () => {
      const input = document.getElementById('chatInput');
      if (isConsultationSending || input.disabled) return;
      input.value = boardScanIsHealthy(orySelectedScan)
        ? (oryLanguage() === 'tagalog' ? 'Paano mapapanatiling malusog ang palay ko?' : 'How do I keep my healthy rice crop healthy?')
        : build(orySelectedScan.disease_name);
      sendMessage();
    });
    return button;
  }));
}

function attachOryScan(scanId) {
  orySelectedScan = boardScans.find(scan => scan.id === scanId) || null;
  document.querySelectorAll('.ory-scan').forEach(button => {
    button.setAttribute('aria-pressed', String(Boolean(orySelectedScan) && Number(button.dataset.scanId) === orySelectedScan.id));
  });
  const chip = document.getElementById('oryAttachment');
  if (chip) {
    chip.hidden = !orySelectedScan;
    chip.innerHTML = orySelectedScan
      ? `${boardPhoto(orySelectedScan)}<span>Asking about <strong>${escapeHtml(orySelectedScan.disease_name)}</strong>, ${escapeHtml(boardShortDate(orySelectedScan))}</span>
         <button type="button" onclick="attachOryScan(null)">Remove</button>`
      : '';
  }
  renderOryQuestions();
}

/* Typed questions get the scan named in the text, so the saved chat stays understandable. */
function withOryScanContext(message, language) {
  const scan = orySelectedScan;
  if (!scan || message.toLowerCase().includes(String(scan.disease_name).toLowerCase())) return message;
  const details = `${scan.disease_name}, ${boardShortDate(scan)}, ${formatConfidencePercent(scan.confidence)}`;
  return language === 'tagalog' ? `Tungkol sa scan (${details}): ${message}` : `About this scan (${details}): ${message}`;
}

function renderOryScans() {
  const list = document.getElementById('oryScanList');
  if (!list) return;
  list.innerHTML = boardScans.slice(0, 10).map(scan => `
    <button type="button" class="ory-scan" data-scan-id="${Number(scan.id)}" aria-pressed="false">
      ${boardPhoto(scan)}
      <span><strong>${escapeHtml(scan.disease_name)}</strong><br>${escapeHtml(boardShortDate(scan))}, ${formatConfidencePercent(scan.confidence)}</span>
    </button>`).join('') || '<p>No scans yet.</p>';
  list.querySelectorAll('.ory-scan').forEach(button => button.addEventListener('click', () => {
    const id = Number(button.dataset.scanId);
    attachOryScan(orySelectedScan?.id === id ? null : id);
    document.getElementById('chatInput')?.focus();
  }));
  attachOryScan(orySelectedScan?.id ?? null);
}

async function loadOryScans() {
  // Never carry a selected scan over to a different account.
  if (!boardScans.includes(orySelectedScan)) orySelectedScan = null;
  const overview = { admin: '/admin/overview', agri_worker: '/staff/overview' }[currentUser?.role];
  if (!overview) {
    await loadHomeRecentScans();
    orySelectedScan = boardScans.find(scan => scan.id === orySelectedScan?.id) || null;
    renderOryScans();
    return;
  }
  renderOryScans();
  try {
    const response = await fetch(apiUrl(overview), { credentials: 'include', headers: authHeaders() });
    const data = await response.json();
    if (!response.ok || !data?.success) throw new Error('Unable to load scans.');
    boardScans = (data.data.recent_scans || []).slice(0, 10);
    renderOryScans();
  } catch (_) {
    if (!boardScans.length) document.getElementById('oryScanList').innerHTML = '<p>Scans could not be loaded. You can still ask a question.</p>';
  }
}

function askOryAboutScan(scanId) {
  orySelectedScan = boardScans.find(scan => scan.id === scanId) || null;
  showScreen('consultation');
}
