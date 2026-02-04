// UI helpers: accessible modals (alert/confirm/prompt) + wage intensity utilities

// Helper: calcola anno inizio stagione (ago-dic = anno corrente, gen-lug = anno precedente)
function getSeasonStartYear(date) {
  const d = date ? new Date(date) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth();
  return month >= 7 ? year : year - 1;
}

function getModalRoot() {
  let root = document.getElementById('modalRoot');
  if (!root) { root = document.createElement('div'); root.id = 'modalRoot'; document.body.appendChild(root); }
  return root;
}

function focusTrap(modalEl, returnFocusEl) {
  const selectors = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  const nodes = Array.from(modalEl.querySelectorAll(selectors)).filter(el => !el.disabled && el.offsetParent !== null);
  if (!nodes.length) return;
  const first = nodes[0]; const last = nodes[nodes.length - 1];
  modalEl.addEventListener('keydown', e => {
    if (e.key === 'Tab') {
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    } else if (e.key === 'Escape') {
      const escBtn = modalEl.querySelector('[data-modal-cancel]');
      if (escBtn) escBtn.click();
    }
  });
  modalEl.addEventListener('closeModal', ()=> { if(returnFocusEl && typeof returnFocusEl.focus==='function') setTimeout(()=>returnFocusEl.focus(),30); }, { once:true });
  first.focus();
}

let modalIdCounter = 0;
function buildModal({ title, bodyHTML, actions }) {
  const prevFocus = document.activeElement;
  const root = getModalRoot();
  const id = ++modalIdCounter;
  const bodyId = `modalBody_${id}`;
  const titleId = `modalTitle_${id}`;
  root.innerHTML = `<div class='modal-overlay' role='presentation' style="z-index:5000;">
    <div class='modal' role='dialog' aria-modal='true' aria-labelledby='${titleId}' aria-describedby='${bodyId}'>
      <h3 id='${titleId}'>${title}</h3>
      <div id='${bodyId}'>${bodyHTML}</div>
      <div class='modal-actions'>${actions.map(a=>`<button class='btn-sm ${a.variant||''}' data-action='${a.key}' ${a.cancel?"data-modal-cancel='1'":''}>${a.label}</button>`).join('')}</div>
    </div></div>`;
  const modalEl = root.querySelector('.modal');
  modalEl.__returnFocusEl = prevFocus;
  return { root, modalEl };
}

export function uiAlert(message, { title = 'Info' } = {}) {
  return new Promise(resolve => {
    const { modalEl } = buildModal({ title, bodyHTML: `<p style='margin:12px 0;'>${escapeHtml(message)}</p>`, actions: [ { key:'ok', label:'OK', variant:'btn-primary' } ] });
    modalEl.querySelector('[data-action]')?.addEventListener('click', () => { closeModal(modalEl); resolve(); });
    focusTrap(modalEl, modalEl.__returnFocusEl);
  });
}

export function uiConfirm(message, { title = 'Conferma', confirmLabel='OK', cancelLabel='Annulla' } = {}) {
  return new Promise(resolve => {
    const { modalEl } = buildModal({ title, bodyHTML: `<p style='margin:12px 0;'>${escapeHtml(message)}</p>`, actions: [ { key:'cancel', label:cancelLabel, variant:'btn-outline', cancel:true }, { key:'ok', label:confirmLabel } ] });
    modalEl.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', () => { const act=btn.dataset.action; closeModal(modalEl); resolve(act==='ok'); }));
    focusTrap(modalEl, modalEl.__returnFocusEl);
  });
}

export function uiPrompt(message, { title='Input', defaultValue='', confirmLabel='OK', cancelLabel='Annulla', placeholder='' } = {}) {
  return new Promise(resolve => {
    const { modalEl } = buildModal({ title, bodyHTML: `<label style='display:block;font-size:12px;margin:4px 0 10px;'>${escapeHtml(message)}<input id='modalPromptInput' style='width:100%;margin-top:6px;' value='${escapeHtml(defaultValue)}' placeholder='${escapeHtml(placeholder)}'></label>`, actions: [ { key:'cancel', label:cancelLabel, variant:'btn-outline', cancel:true }, { key:'ok', label:confirmLabel } ] });
    const input = modalEl.querySelector('#modalPromptInput');
    modalEl.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', () => { const act=btn.dataset.action; const val = input.value; closeModal(modalEl); resolve(act==='ok'? val : null); }));
    input.addEventListener('keydown', e => { if(e.key==='Enter'){ e.preventDefault(); modalEl.querySelector("[data-action='ok']").click(); }});
    focusTrap(modalEl, modalEl.__returnFocusEl);
  });
}

function closeModal(modalEl){ const root=getModalRoot(); root.innerHTML=''; if(modalEl && modalEl.__returnFocusEl) modalEl.dispatchEvent(new CustomEvent('closeModal')); }

function escapeHtml(str){ return (str||'').replace(/[&<>"']/g, c=> ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c])); }

// Nuova API generica per modali custom
export function openCustomModal({ title='Dialogo', bodyHTML='', actions=[{ key:'close', label:'Chiudi' }] } = {}) {
  const { modalEl } = buildModal({ title, bodyHTML, actions });
  const p = new Promise(resolve => {
    modalEl.querySelectorAll('[data-action]').forEach(btn => btn.addEventListener('click', (e) => {
      e.preventDefault(); // Previeni submit del form
      const act = btn.dataset.action;
      const payload = { action: act, modalEl };
      const form = modalEl.querySelector('form');
      // Prima era solo per 'save'; ora sempre se esiste un form
      if(form) { payload.formData = new FormData(form); }
      closeModal(modalEl);
      resolve(payload);
    }));
  });
  focusTrap(modalEl, modalEl.__returnFocusEl);
  return { modalEl, whenClosed: p };
}

export { closeModal, escapeHtml };

// Wage intensity helpers
export function wagePct(value, cap=110){ if(!value) return 0; return Math.min(100, Math.round((Number(value)/cap)*100)); }
export function wageColor(pct){ if(pct<40) return '#dcfce7'; if(pct<70) return '#fef9c3'; return '#fee2e2'; }
export function applyWageIntensity(container=document){ container.querySelectorAll('.wage-intensity[data-val]').forEach(el => { const val = Number(el.dataset.val)||0; const cap = Number(el.dataset.cap)||110; const pct = wagePct(val, cap); const color = wageColor(pct); el.style.background = `linear-gradient(90deg, ${color} ${pct}%, transparent ${pct}%)`; el.title = `Stip: ${val} (${pct}% cap)`; }); }
export function wageCellHTML(value, cap=110){ const v = (value===undefined||value===null||value==='')?'':Number(value); if(v==='') return ''; return `<span class='wage-intensity' data-val='${v}' data-cap='${cap}'>${v}</span>`; }

// Live region helper for announcements (ARIA)
export function announce(message, { politeness='polite' } = {}) {
  if(typeof document==='undefined') return; if(!message) return; let lr=document.getElementById('liveRegion'); if(!lr){ lr=document.createElement('div'); lr.id='liveRegion'; lr.className='visually-hidden'; lr.setAttribute('aria-live', politeness); lr.setAttribute('aria-atomic','true'); document.body.appendChild(lr); }
  // Clear then set (forces re-announcement)
  lr.textContent=''; setTimeout(()=>{ lr.textContent=message; }, 20);
}

// Render a player link if the player exists in data.meta.allTime.
// Usage: playerLinkHTML(playerId, displayName, { data })
export function playerLinkHTML(playerId, displayName, { data, rawHtml=false } = {}) {
  const safeName = displayName == null ? '' : String(displayName);
  try {
    if (!data || !data.meta || !Array.isArray(data.meta.allTime)) return rawHtml ? safeName : escapeHtml(safeName);
    const canonicalMap = data.meta.canonicalMap || {};
    const targetId = canonicalMap[playerId] || playerId;
    const found = data.meta.allTime.find(p => p.id === targetId);
    if (!found) return rawHtml ? safeName : escapeHtml(safeName);
    const href = 'player.html?id=' + encodeURIComponent(targetId);
    const titleExtra = targetId !== playerId ? ` — visualizza carriera ORIG.` : '';
    const title = escapeHtml('Scheda giocatore ' + (safeName.replace(/<br\s*\/?/i, ' ')) + titleExtra);
    const inner = rawHtml ? safeName : escapeHtml(safeName);
    const dataAttr = targetId !== playerId ? ` data-canonical-id="${escapeHtml(String(targetId))}"` : '';
    return `<a href="${href}" class="player-link" data-player-id="${escapeHtml(String(playerId))}"${dataAttr} title="${title}">${inner}</a>`;
  } catch (e) {
    return rawHtml ? safeName : escapeHtml(safeName);
  }
}

// --- REFRESH HELPERS -------------------------------------------------------
// Queste funzioni sono idempotenti e saltano se il container non esiste.
// Assumono che i dati globali siano accessibili via window.bbslData (imposta dopo init).

function getAppData(){
  return (window.bbslData)||(window.appData)||(window.data)||(window.__data)||null;
}

function computeStandings(data){
  if(!data||!data.meta||!data.meta.matches) return { byKey:{} };
  const matches = Object.values(data.meta.matches).filter(Boolean);
  const byKey = {}; // compId::season
  function key(compId, season){ return compId+'::'+season; }
  const divisionSizeMap = { 8:'BBSL', 6:'MBL', 16:'CUP' };
  matches.forEach(m => {
    if(m.homeScore==null && m.awayScore==null) return; // conteggia solo se almeno un punteggio presente (o entrambi?)
    const k = key(m.compId, m.season);
    if(!byKey[k]) byKey[k] = { compId:m.compId, season:m.season, rows:new Map(), complete:true };
    const bucket = byKey[k];
    const hs = (m.homeScore!=null)? Number(m.homeScore): null;
    const as = (m.awayScore!=null)? Number(m.awayScore): null;
    if(hs==null || as==null) bucket.complete=false;
    if(!bucket.rows.has(m.homeClubId)) bucket.rows.set(m.homeClubId,{ clubId:m.homeClubId, pts:0, played:0, gf:0, ga:0 });
    if(!bucket.rows.has(m.awayClubId)) bucket.rows.set(m.awayClubId,{ clubId:m.awayClubId, pts:0, played:0, gf:0, ga:0 });
    if(hs!=null && as!=null){
      const home = bucket.rows.get(m.homeClubId); const away = bucket.rows.get(m.awayClubId);
      home.played++; away.played++;
      home.gf+=hs; home.ga+=as; away.gf+=as; away.ga+=hs;
      if(hs>as) home.pts+=3; else if(as>hs) away.pts+=3; else { home.pts++; away.pts++; }
    }
  });
  Object.values(byKey).forEach(bucket => {
    const size = bucket.rows.size; const division = divisionSizeMap[size]||null;
    const table = Array.from(bucket.rows.values()).sort((a,b)=> b.pts===a.pts ? ((b.gf-b.ga)-(a.gf-a.ga)) : b.pts-a.pts);
    bucket.table = table; bucket.division = division;
  });
  return { byKey };
}

function renderStandings(){
  const data = getAppData(); if(!data) return;
  const el = document.getElementById('standingsContainer'); if(!el) return;
  const { byKey } = computeStandings(data);
  const groups = Object.values(byKey).filter(g=> g.division==='BBSL' || g.division==='MBL');
  if(!groups.length){ el.innerHTML = '<em>Nessuna classifica</em>'; return; }
  el.innerHTML = groups.map(g => {
    const header = `<h4>${g.division} ${g.season}</h4>`;
    const rows = g.table.map((r,i)=>{
      const club = data.clubs.find(c=> c.id===r.clubId);
      return `<tr><td>${i+1}</td><td>${club?club.name:r.clubId}</td><td>${r.played}</td><td>${r.pts}</td><td>${r.gf}</td><td>${r.ga}</td><td>${r.gf-r.ga}</td></tr>`;
    }).join('');
    return `${header}<table class='mini'><thead><tr><th>#</th><th>Club</th><th>G</th><th>P</th><th>GF</th><th>GA</th><th>DR</th></tr></thead><tbody>${rows}</tbody></table>`;
  }).join('');
}

function computePlayerPresenceCount(playerId, data){
  if(!data) return 0;
  // Usa matches direttamente (filtra aVoto)
  const matches = Object.values(data.meta?.matches||{}).filter(Boolean);
  let cnt=0;
  matches.forEach(m => {
    ['home','away'].forEach(side => {
      const lu = (m.lineups && m.lineups[side]) || { starters:[], bench:[] };
      const slots = [].concat(lu.starters||[], lu.bench||[]);
      slots.forEach(s => { if(s && s.playerId===playerId && s.aVoto) cnt++; });
    });
  });
  return cnt;
}

function refreshPlayerPage(){
  if(!/player\.html/i.test(location.pathname)) return;
  const data = getAppData(); if(!data) return;
  const params = new URLSearchParams(location.search); const pid = params.get('id'); if(!pid) return;
  // Presenze
  const presSpan = document.getElementById('playerPresenceCount');
  if(presSpan) presSpan.textContent = computePlayerPresenceCount(pid, data);
  // Carriera / eventi (se esiste container)
  const table = document.getElementById('playerCareerTable');
  if(table && data.meta && data.meta.playerEvents && data.meta.playerEvents[pid]){
    // Ricostruzione semplice (placeholder). Evita alterare implementazione esistente se già c'è altrove.
    const events = data.meta.playerEvents[pid].filter(e=> e.type!=='renew_contract');
    table.innerHTML = events.map(ev => `<tr><td>${ev.date||''}</td><td>${ev.type}</td><td>${ev.meta && ev.meta.compId ? ev.meta.compId:''}</td></tr>`).join('');
  }
  // Quote: lasciare a script pagina se già presente.
}

function refreshClubPage(){
  if(!/club\.html/i.test(location.pathname)) return;
  const data = getAppData(); if(!data) return;
  const params = new URLSearchParams(location.search); const cid = params.get('id'); if(!cid) return;
  const club = data.clubs.find(c=> c.id===cid); if(!club) return;
  const bud = document.getElementById('clubBudget'); if(bud) bud.textContent = club.budget!=null? club.budget : '';
  const txEl = document.getElementById('clubTransactions');
  if(txEl && Array.isArray(club.transactions)){
    txEl.innerHTML = club.transactions.slice(-30).reverse().map(t=> `<tr><td>${t.date}</td><td>${t.description}</td><td class='${t.sign==='-'?'neg':'pos'}'>${t.sign}${t.amount}</td><td>${t.after}</td></tr>`).join('');
  }
  const rosterEl = document.getElementById('clubRoster');
  if(rosterEl && Array.isArray(club.roster)){
    rosterEl.innerHTML = club.roster.map(r => {
      const p = data.players.find(pl=> pl.id===r.playerId);
      const pres = computePlayerPresenceCount(r.playerId, data);
      return `<tr><td>${p?p.name:r.playerId}</td><td>${r.wage||''}</td><td>${pres}</td></tr>`;
    }).join('');
    try { applyWageIntensity(rosterEl); } catch(_){ }
  }
}

function refreshMatchesList(){
  const data = getAppData(); if(!data) return;
  const el = document.getElementById('matchesList'); if(!el) return;
  const matches = Object.values(data.meta?.matches||{}).filter(Boolean).sort((a,b)=> (a.date||'').localeCompare(b.date||''));
  el.innerHTML = matches.map(m => {
    const hc = data.clubs.find(c=> c.id===m.homeClubId); const ac = data.clubs.find(c=> c.id===m.awayClubId);
    const score = (m.homeScore!=null && m.awayScore!=null) ? `${m.homeScore} - ${m.awayScore}` : '-';
    return `<tr><td>${m.date||''}</td><td>${hc?hc.name:m.homeClubId}</td><td>${ac?ac.name:m.awayClubId}</td><td>${score}</td></tr>`;
  }).join('');
}

function refreshBonusesPanel(){
  const data = getAppData(); if(!data) return;
  const el = document.getElementById('bonusesPanel'); if(!el) return;
  const rows=[];
  (data.marketOperations||[]).forEach(op => {
    if(!op.bonuses) return;
    op.bonuses.forEach(b => {
      // Normalizzazione struttura (legacy vs nuova modal)
      const triggerRaw = b.trigger || b.kind || 'bonus';
      const mode = b.mode || (b.triggerMode); // nuova UI solo
      const count = b.count != null ? Number(b.count) : (b.threshold!=null? Number(b.threshold): null);
      const sub = b.subkind || b.sub || null;
      let triggerLabel = triggerRaw;
      if(triggerRaw==='bonus' && sub && sub!=='tutti') triggerLabel += ':'+sub;
      if(mode==='alla' && count){
        // formato es: "presenze alla 25ª"
        const ord = count + 'ª';
        triggerLabel += ' alla ' + ord;
      } else if(mode==='per' && triggerRaw==='presenze'){ /* niente extra */ }

      // Importo
      const amount = (b.amountPerOccurrence!=null ? b.amountPerOccurrence : b.amount)!=null ? (b.amountPerOccurrence || b.amount || '') : '';

      // Stagioni / scadenza (sempre obbligo di mostrare qualcosa)
      let seasons; // string already formatted for cell
      function fmtSeason(y){ return y + '/' + String(Number(y)+1).slice(2); }
      if(b.season === 'fino_scadenza') seasons = 'Fino a scadenza';
      else if(b.season != null && b.season !== '') seasons = fmtSeason(b.season);
      else if(Array.isArray(b.seasons) && b.seasons.length){
        seasons = b.seasons.map(s=> s==='fino_scadenza'? 'Fino a scadenza': fmtSeason(s)).join(',');
      } else {
        // fallback: deduci dall'operazione (anno della data)
        const opYear = op.date ? getSeasonStartYear(op.date) : null;
        seasons = opYear ? fmtSeason(opYear) : '—';
      }
      const paid = (b.paidOccurrences||[]).join(',');
      rows.push(`<tr><td>${op.id}</td><td>${triggerLabel}</td><td>${amount}</td><td>${seasons}</td><td>${paid||'<span class="pending">—</span>'}</td></tr>`);
    });
  });
  el.innerHTML = rows.length? rows.join('') : '<tr><td colspan="5"><em>Nessun bonus</em></td></tr>';
}

function refreshDashboard(){
  const data = getAppData(); if(!data) return;
  const el = document.getElementById('dashboardSummary'); if(!el) return;
  // Esempio: conteggio bonus pagati / pendenti
  let paid=0, pending=0;
  (data.marketOperations||[]).forEach(op => {
    (op.bonuses||[]).forEach(b => {
      const seasons = b.seasons||[]; const paidOcc = b.paidOccurrences||[];
      seasons.forEach(s => { if(paidOcc.includes(s)) paid++; else pending++; });
    });
  });
  el.innerHTML = `<div class='stat'>Bonus pagati: <strong>${paid}</strong></div><div class='stat'>Bonus pendenti: <strong>${pending}</strong></div>`;
}

function refreshTransactions(){
  const data = getAppData(); if(!data) return;
  const el = document.getElementById('globalTransactions'); if(!el) return;
  const allTx=[];
  (data.clubs||[]).forEach(c => (c.transactions||[]).forEach(t => allTx.push({ club:c, t })));
  allTx.sort((a,b)=> (b.t.date||'').localeCompare(a.t.date||''));
  el.innerHTML = allTx.slice(0,100).map(row => `<tr><td>${row.t.date}</td><td>${row.club.name}</td><td>${row.t.description}</td><td class='${row.t.sign==='-'?'neg':'pos'}'>${row.t.sign}${row.t.amount}</td><td>${row.t.after}</td></tr>`).join('');
}

function masterRefresh(){
  try { renderStandings(); } catch(e){}
  try { refreshClubPage(); } catch(e){}
  try { refreshPlayerPage(); } catch(e){}
  try { refreshMatchesList(); } catch(e){}
  try { refreshBonusesPanel(); } catch(e){}
  try { refreshDashboard(); } catch(e){}
  try { refreshTransactions(); } catch(e){}
}

// Integra nel listener già aggiunto in coda al file (se definito dopo load)
if(typeof document !== 'undefined'){
  document.addEventListener('bbsl:dataUpdated', ()=> { masterRefresh(); });
}

// Espone API su window per debug manuale.
if(typeof window!=='undefined'){
  window.bbslUIRefresh = { masterRefresh, renderStandings, refreshClubPage, refreshPlayerPage, refreshMatchesList, refreshBonusesPanel, refreshDashboard, refreshTransactions };
}

// Auto-apply after DOM load (optional)
if(typeof window !== 'undefined') { window.addEventListener('load', () => applyWageIntensity()); }

// (Rimosso listener duplicato bbsl:dataUpdated; masterRefresh già agganciato più sopra)
