// Core data model helpers
import { saveData } from './storage.js';
// NOTE: non importiamo direttamente processOperationBonuses per evitare dipendenza circolare (bonuses.js importa model.js).
// Lo carichiamo dinamicamente dentro runPostProcessing.

export function generateId(prefix) {
  return prefix + '_' + Math.random().toString(36).slice(2, 10);
}

export function addPlayer(data, playerInput) {
  const player = {
    id: generateId('pl'),
    name: playerInput.name.trim(),
    realClub: playerInput.realClub || '',
    roles: playerInput.roles || [],
    quote: Number(playerInput.quote) || 0,
    history: [] // future seasons / stats references
  };
  data.players.push(player);
  saveData(data);
  return player;
}

export function updatePlayerQuote(data, playerId, newQuote) {
  const p = data.players.find(x => x.id === playerId);
  if (p) {
    const q = Number(newQuote) || 0;
    // Init quoteHistory array if missing
    if(!Array.isArray(p.quoteHistory)) p.quoteHistory = [];
    const last = p.quoteHistory[p.quoteHistory.length-1];
    // Append only if changed (avoid duplicati consecutivi stesso valore)
    if(!last || Number(last.quote) !== q){
      p.quoteHistory.push({ date: new Date().toISOString(), quote: q });
    }
    p.quote = q; // current value snapshot
    saveData(data);
  }
}

// Aggiorna molte quotazioni (es. nuovo listone importato) registrando la storia con una singola data fornita.
// items: array di { playerId, quote }
export function bulkUpdatePlayerQuotes(data, items, { date = new Date().toISOString() } = {}) {
  if(!Array.isArray(items)) return;
  items.forEach(it => {
    if(!it || !it.playerId) return;
    const p = data.players.find(x=> x.id === it.playerId);
    if(!p) return;
    const q = Number(it.quote)||0;
    if(!Array.isArray(p.quoteHistory)) p.quoteHistory = [];
    const last = p.quoteHistory[p.quoteHistory.length-1];
    if(!last || Number(last.quote) !== q){
      p.quoteHistory.push({ date, quote: q });
    }
    p.quote = q;
  });
  saveData(data);
}

export function addClub(data, clubInput) {
  const club = {
    id: generateId('cl'),
    name: clubInput.name.trim(),
    logo: clubInput.logo || '',
    founded: clubInput.founded || '',
    president: clubInput.president || '',
    stadium: clubInput.stadium || '',
    city: clubInput.city || '',
    colors: clubInput.colors || ['#003366', '#ffffff'],
    divisionId: clubInput.divisionId || null,
    roster: [], // { playerId, contractYears, wage, startSeason, endSeason, signedAt, originalQuote, status: 'active'|'released'|'loanedOut' }
    budget: clubInput.budget || 0,
    wageTotal: 0,
    transactions: [], // financial + roster events
    trophies: clubInput.trophies || []
  };
  data.clubs.push(club);
  saveData(data);
  return club;
}

export function signPlayerToClub(data, clubId, playerId, years, currentQuote) {
  years = Number(years);
  const club = data.clubs.find(c => c.id === clubId);
  if (!club) throw new Error('Club not found');
  const player = data.players.find(p => p.id === playerId);
  if (!player) throw new Error('Player not found');
  if (years < 1 || years > 4) throw new Error('Durata contratto 1-4');

  // Determine original vs duplicate: first roster entry globally for this player is original
  // Consider come "esistenti" tutte le entry non rilasciate (active o loaned) per stabilire originalità iniziale.
  const alreadyEntries = data.clubs.flatMap(c => c.roster || []).filter(r => r.playerId === playerId && (r.status === 'active' || r.status === 'loaned'));
  const isOriginal = alreadyEntries.length === 0; // first assignment
  if (!isOriginal && years !== 1) throw new Error('Doppione: solo contratto annuale');

  // Wage calculation rule based on years
  const wage = calcWageFromQuote(currentQuote, years);

  // Constraints
  // Limite rosa: solo giocatori attivi contano (svincolati esclusi)
  if (club.roster.filter(r=>r.status==='active').length >= 30) throw new Error('Rosa piena (30)');
  const rosterPlayers = club.roster.filter(r => r.status === 'active');
  const porCount = rosterPlayers.filter(r => {
    const pl = data.players.find(p => p.id === r.playerId);
    return pl && pl.roles.includes('POR');
  }).length;
  if (player.roles.includes('POR') && porCount >= 4) throw new Error('Limite POR (4)');

  const entry = {
    playerId,
    contractYears: years,
    wage,
    originalQuote: currentQuote,
    signedAt: new Date().toISOString(),
    startSeason: currentSeasonYear(),
    endSeason: currentSeasonYear() + years - 1,
    status: 'active',
    original: isOriginal
  };
  club.roster.push(entry);
  // Se non è originale perché già esiste un'altra entry, lascia original:false (default). Se è la prima, segna original.
  if(isOriginal) entry.original = true; else entry.original = false;
  recalcClubWage(club, data);
  try { recomputeOriginality(data); } catch(e) { console.warn('recomputeOriginality after sign failed', e); }
  saveData(data);
  return entry;
}

export function recalcClubWage(club, data) {
  // Somma stipendi attivi + prestiti (status 'loaned' contiene già solo la quota a carico del club) + penalità + 50% svincolati nella finestra contrattuale corrente
  const season = currentSeasonYear();
  const activeLike = club.roster.filter(r => r.status === 'active' || r.status === 'loaned' || r.status === 'penalty');
  const activeTotal = activeLike.reduce((sum, r) => {
    let wage = Number(r.wage)||0;
    if(r.status === 'penalty'){
      // usa solo perYearWages per la stagione corrente (assenza = 0)
      return sum + Number((r.perYearWages && r.perYearWages[season] != null) ? r.perYearWages[season] : 0);
    }
    // Se prestito scaduto (loanEndSeason < stagione corrente) il club torna a pagare l'intero ingaggio originale
    if(r.status === 'loaned' && r.loanEndSeason && season > r.loanEndSeason) {
      if(r.loanOriginalWage != null) wage = Number(r.loanOriginalWage) || wage;
    }
    // Se è un giocatore preso in prestito (ha loanFrom) e la scadenza è passata, non pesa più sul wage corrente
    if(r.loanFrom && r.loanEndSeason && season > r.loanEndSeason) {
      wage = 0;
    }
    return sum + wage;
  }, 0);
  const releasedTotal = club.roster.filter(r => r.status === 'released' && r.releaseStartSeason && season >= r.releaseStartSeason && season <= r.endSeason)
    .reduce((sum,r)=> sum + ((Number(r.wage)||0) * 0.5), 0);
  club.wageTotal = Math.round((activeTotal + releasedTotal)*1000)/1000; // max 3 decimali
}

export function currentSeasonYear() {
  // Stagione calcistica in stile europeo: la stagione N/N+1 cambia solo dopo il 30 maggio N+1.
  // Esempio: il 07/01/2026 appartiene ancora alla stagione 2025/2026 (seasonYear = 2025).
  const d = new Date();
  const year = d.getFullYear();
  const month = d.getMonth(); // 0 = gennaio
  const day = d.getDate();
  // Data di fine stagione: 30 maggio (month=4, day=30)
  const seasonBoundaryYear = year;
  const boundary = new Date(seasonBoundaryYear, 4, 30, 23, 59, 59, 999);
  if (d <= boundary) {
    // Siamo ancora nella stagione iniziata l'anno precedente
    return year - 1;
  }
  // Dopo il 30 maggio inizia la nuova stagione
  return year;
}

export function addDivision(data, divisionInput) {
  const division = {
    id: generateId('div'),
    name: divisionInput.name.trim(),
    code: divisionInput.code || '',
    seasonBase: Number(divisionInput.seasonBase)||0,
    winterBase: Number(divisionInput.winterBase)||0,
    wageCap: Number(divisionInput.wageCap)||110,
    rosterMax: Number(divisionInput.rosterMax)||30,
    porMax: Number(divisionInput.porMax)||4,
    prizes: (divisionInput.prizes||'').split(',').map(x=>Number(x.trim())).filter(n=>!isNaN(n))
  };
  data.divisions = data.divisions || [];
  data.divisions.push(division);
  saveData(data);
  return division;
}

export function addCompetition(data, compInput) {
  const comp = {
    id: generateId('cmp'),
    name: compInput.name.trim(),
    type: compInput.type || 'cup',
    prize: Number(compInput.prize)||0
  };
  data.competitions = data.competitions || [];
  data.competitions.push(comp);
  saveData(data);
  return comp;
}

export function getListoneForDivision(data, divisionId) {
  // Restituisce array di oggetti { player, originalOther }
  // player: giocatore libero in quella divisione
  // originalOther: true se è già originale (prima firma) nell'altra divisione
  const activeByDivision = new Map(); // divisionId -> Set(playerId)
  data.clubs.forEach(c => {
    const set = activeByDivision.get(c.divisionId) || new Set();
    c.roster.filter(r => r.status === 'active').forEach(r => set.add(r.playerId));
    activeByDivision.set(c.divisionId, set);
  });
  const assignedHere = activeByDivision.get(divisionId) || new Set();
  return data.players
    .filter(p => !assignedHere.has(p.id))
    .map(p => {
      let originalOther = false;
      for (const c of data.clubs) {
        if (c.divisionId === divisionId) continue;
        if (c.roster.some(r => r.playerId === p.id && r.status === 'active' && r.original)) { originalOther = true; break; }
      }
      return { player: p, originalOther };
    });
}

export function canDeletePlayer(data, playerId) {
  return !data.clubs.some(c => c.roster.some(r => r.playerId === playerId && r.status === 'active'));
}

export function deletePlayer(data, playerId) {
  if (!canDeletePlayer(data, playerId)) throw new Error('Giocatore assegnato: non eliminabile');
  const idx = data.players.findIndex(p => p.id === playerId);
  if (idx !== -1) {
    data.players.splice(idx, 1);
    saveData(data);
    return true;
  }
  return false;
}

export function releasePlayer(data, clubId, playerId, startSeason) {
  const club = data.clubs.find(c=>c.id===clubId);
  if(!club) throw new Error('Club non trovato');
  const entry = club.roster.find(r=>r.playerId===playerId);
  if(!entry) throw new Error('Contratto non trovato');
  if(entry.status==='released') return entry;
  if(startSeason < currentSeasonYear() || startSeason > entry.endSeason) throw new Error('Stagione non valida');
  // Prima di cambiare originalità, assicuriamoci che esista un evento join_club storico per preservare il contratto pre-svincolo
  try {
    const player = data.players.find(p=> p.id===playerId);
    if(player){
      player.history = player.history || [];
      const hasJoin = player.history.some(h=> h && h.type==='join_club' && h.clubId===clubId);
      if(!hasJoin){
        let joinDate = null;
        if(entry.startSeason!=null){ joinDate = `${entry.startSeason}-08-30`; }
        else joinDate = entry.signedAt || entry.addedAt || entry.ts || new Date().toISOString();
        player.history.push({
          type:'join_club',
          date: joinDate,
          clubId,
          wage: entry.wage,
          price: entry.purchasePrice || null,
          originalQuote: entry.originalQuote,
          contractYears: entry.contractYears,
          startSeason: entry.startSeason,
          endSeason: entry.endSeason,
          synthetic:'initial_from_release'
        });
      }
    }
  } catch(e){ console.warn('join_club sintetico (release) fallito', e); }
  entry.status='released';
  entry.releaseStartSeason = startSeason; // da questa stagione in poi costo 50%
  // Regola: uno svincolato perde il titolo di originalità
  if(entry.original) delete entry.original;
  // Evento storico di svincolo (carriera + nuova "riga contratto" ridotta al 50%)
  try {
    const player = data.players.find(p=> p.id===playerId);
    if(player){
      player.history = player.history || [];
      const exists = player.history.some(h=> h && h.type==='release' && h.clubId===clubId && h.releaseStartSeason===startSeason);
      if(!exists){
        const halfWage = Math.round(Number(entry.wage||0)*0.5*1000)/1000;
        player.history.push({
          type:'release',
          date: new Date().toISOString(),
          clubId,
          releaseStartSeason: startSeason,
          wage: halfWage,
          originalQuote: entry.originalQuote,
          contractYears: entry.contractYears,
          startSeason: entry.startSeason,
          endSeason: entry.endSeason
        });
      }
    }
  } catch(e){ console.warn('Impossibile registrare evento release', e); }
  recalcClubWage(club, data);
  try { recomputeOriginality(data); } catch(e){ console.warn('recomputeOriginality after release failed', e); }
  saveData(data);
  return entry;
}

export function editContract(data, clubId, playerId, newOriginalQuote, newStartSeason, newYears) {
  const club = data.clubs.find(c=>c.id===clubId);
  if(!club) throw new Error('Club non trovato');
  const entry = club.roster.find(r=>r.playerId===playerId);
  if(!entry) throw new Error('Contratto non trovato');
  newYears = Number(newYears);
  if(newYears<1||newYears>4) throw new Error('Durata 1-4');
  const start = Number(newStartSeason)||currentSeasonYear();
  entry.originalQuote = Number(newOriginalQuote)||entry.originalQuote;
  // Mantieni startSeason se invariato per non alterare la data logica del contratto originario
  const prevStartSeason = entry.startSeason;
  if(start !== prevStartSeason){ entry.startSeason = start; }
  entry.endSeason = entry.startSeason + newYears -1;
  entry.contractYears = newYears;
  entry.wage = calcWageFromQuote(entry.originalQuote, newYears);
  // Aggiorna evento storico esistente (senza crearne uno nuovo):
  try {
    const player = data.players.find(p=> p.id===playerId);
    if(player){
      player.history = player.history || [];
      // Cerca per prima l'ultimo renew_contract per questo club, altrimenti l'ultimo join_club dello stesso club.
      let targetEv = null;
      for(let i=player.history.length-1;i>=0;i--){
        const ev = player.history[i];
        if(!ev || ev.clubId!==clubId) continue;
        if(ev.type==='renew_contract'){ targetEv = ev; break; }
        if(!targetEv && ev.type==='join_club'){ targetEv = ev; /* continua a cercare un renew più recente */ }
      }
      if(targetEv){
    const effectiveStart = (start !== prevStartSeason) ? start : prevStartSeason;
    const newEnd = effectiveStart + newYears - 1;
        if(targetEv.type==='renew_contract'){
          // Aggiorna blocco "new" mantenendo invariata la data dell'evento
      targetEv.contractYears = newYears; // alcuni consumer usano ancora questi campi root
      if(start !== prevStartSeason) targetEv.startSeason = effectiveStart; // cambia solo se modificato
            targetEv.endSeason = newEnd;
            targetEv.wage = entry.wage;
            targetEv.originalQuote = entry.originalQuote;
            if(!targetEv.new) targetEv.new = {};
            targetEv.new.contractYears = newYears;
      if(start !== prevStartSeason) targetEv.new.startSeason = effectiveStart; else targetEv.new.startSeason = targetEv.new.startSeason || effectiveStart;
            targetEv.new.endSeason = newEnd;
            targetEv.new.wage = entry.wage;
            targetEv.new.originalQuote = entry.originalQuote;
        } else if(targetEv.type==='join_club') {
      targetEv.contractYears = newYears; // aggiorna durata
      if(start !== prevStartSeason) targetEv.startSeason = effectiveStart;
            targetEv.endSeason = newEnd;
            targetEv.wage = entry.wage;
            targetEv.originalQuote = entry.originalQuote;
        }
      }
    }
  } catch(e){ console.warn('editContract history sync failed', e); }

  // Sync also the last available contract/renew event in the playerEventLog (do NOT create new events)
  try {
    const log = (data.meta && data.meta.playerEventLog && data.meta.playerEventLog[playerId]) ? data.meta.playerEventLog[playerId] : null;
    if(Array.isArray(log) && log.length){
      // pick the most recent contract-like event for this club
      const candidates = log.filter(ev => ev && (ev.type==='contract' || ev.type==='renew') && ev.clubId===clubId && ev.deleted!==true);
      if(candidates.length){
        const effectiveStart = (start !== prevStartSeason) ? start : prevStartSeason;
        const newEnd = effectiveStart + newYears - 1;
        candidates.forEach(ev=>{ let t=0; if(ev.date){ const d=Date.parse(ev.date); if(!isNaN(d)) t=d; } if(!t && ev.updatedAt){ const u=Date.parse(ev.updatedAt); if(!isNaN(u)) t=u; } ev.__t=t; });
        candidates.sort((a,b)=> (b.__t||0) - (a.__t||0));
        const target = candidates[0];
        if(target){
          target.wage = entry.wage;
          target.contractYears = newYears;
          // attach start/end season metadata when meaningful
          if(start !== prevStartSeason) target.startSeason = effectiveStart;
          target.endSeason = newEnd;
          target.updatedAt = new Date().toISOString();
          // cleanup temp
          candidates.forEach(e=> delete e.__t);
          try { saveData(data); } catch(_){ }
          try { window.dispatchEvent(new Event('bbslEventLogChanged')); } catch(_){ }
        }
      }
    }
  } catch(e){ console.warn('editContract: playerEventLog sync failed', e); }
  if(entry.status==='released' && entry.releaseStartSeason < entry.startSeason) {
    // se rinnovo prima della stagione di svincolo annulla svincolo
    delete entry.releaseStartSeason;
    entry.status='active';
  }
  recalcClubWage(club, data);
  saveData(data);
  return entry;
}

export function deleteRosterEntry(data, clubId, playerId) {
  const club = data.clubs.find(c=>c.id===clubId);
  if(!club) throw new Error('Club non trovato');
  const idx = club.roster.findIndex(r=>r.playerId===playerId);
  if(idx!==-1) { club.roster.splice(idx,1); recalcClubWage(club, data); saveData(data); return true; }
  return false;
}

// Ricalcola i flag di originalità (ORIG/DUP) assicurando che:
//  - Al più una entry non rilasciata porta original:true
//  - Le entry released non hanno original
//  - Se l'original diventa released, il DUP più antico nelle altre divisioni viene promosso
//  - Prestiti: la entry con status 'loaned' (club cedente) mantiene original se lo era; la copia nel club prenditore non lo diventa
//  - Anomalie: entry non-original con contractYears>1 viene solo segnalata (warn) ma non modificata automaticamente
export function recomputeOriginality(data){
  if(!data || !Array.isArray(data.clubs)) return [];
  const anomalies = [];
  // NOTA IMPORTANTE:
  //  - Non usiamo più currentSeasonYear() per marcare automaticamente "expired" i contratti con endSeason < anno corrente.
  //  - Questo evitere che, entrando nell'anno solare successivo, tutti i contratti a fine stagione perdano il flag original
  //    e che i giocatori vengano trattati come doppioni. Consideriamo quindi solo lo status (released/loaned/active),
  //    mentre l'interpretazione temporale della scadenza è demandata alle operazioni di mercato (svincoli, rinnovi, ecc.).
  const seasonNow = currentSeasonYear();
  data.meta = data.meta || {};
  data.meta.originalSticky = data.meta.originalSticky || {};
  const sticky = data.meta.originalSticky;
  const normalizeName = (n)=> (n||'').trim().toLowerCase();
  const byPid = new Map();
  data.clubs.forEach(c => (c.roster||[]).forEach(r => { if(!r || !r.playerId) return; (byPid.get(r.playerId) || byPid.set(r.playerId, []).get(r.playerId)).push({ club:c, entry:r }); }));
  const tsOf = (r)=>{ const candidates = [r.signedAt, r.addedAt, r.ts, r.timestamp]; for(const c of candidates){ if(c){ const t=Date.parse(c); if(!isNaN(t)) return t; const n=Number(c); if(!isNaN(n)) return n; } } return Infinity; };
  const nowTs = Date.now();
  byPid.forEach(list => {
    // 1) Le entry rilasciate perdono sempre l'originalità
    list.forEach(o => {
      const e = o.entry;
      if(e.status === 'released' && e.original){
        delete e.original;
      }
    });
    // 2) Consideriamo "attive" tutte le entry non rilasciate, indipendentemente da endSeason
    const activeLike = list.filter(o => {
      const e = o.entry;
      return e && e.status !== 'released';
    });
    if(!activeLike.length){
      // Se non ci sono più entry attive, nessuna deve rimanere originale
      list.forEach(o => { if(o.entry.original) delete o.entry.original; });
      return;
    }
    let candidates = activeLike.slice();
    const loaned = activeLike.find(o => o.entry.status==='loaned');
    if(loaned){
      // Escludi dal sort i cloni "attivi" nel club prenditore che derivano dal prestito
      candidates = candidates.filter(o => !(o.entry.status==='active' && o.entry.loanFrom === loaned.club.id));
    }
    // 1) Se esiste UNA o PIÙ entry già marcate original tra i candidati attivi, scegli la prima (preserva l'originale esistente)
    const alreadyOriginal = candidates.filter(o=> o.entry.original===true);
    let chosen = null;
    if(alreadyOriginal.length >= 1){ chosen = alreadyOriginal[0]; }
    // 2) Override manuale ha priorità
    if(!chosen){ chosen = candidates.find(o => o.entry.originalManual === true) || null; }
    // 3) Fallback: più antico per timestamp
    if(!chosen){
      candidates.sort((a,b)=>{
        const ta=tsOf(a.entry);
        const tb=tsOf(b.entry);
        if(ta!==tb) return ta-tb;
        return (a.entry.playerId < b.entry.playerId)? -1 : (a.entry.playerId > b.entry.playerId? 1:0);
      });
      chosen = candidates[0];
    }
    const hadOriginal = list.some(o => o.entry.original);
    let previousOriginalEntry = null;
    if(hadOriginal) previousOriginalEntry = list.find(o=> o.entry.original);
    // NOTA: Rimossa la logica sticky basata sul nome perché causava bug con giocatori omonimi.
    // L'originalità è ora preservata correttamente dalla logica alreadyOriginal >= 1.
    // Applica flag original al solo chosen
    list.forEach(o => { if(o === chosen) o.entry.original = true; else o.entry.original = false; });
    // Se l'original è cambiato (es: l'original precedente è stato rilasciato), registra un evento di promozione
    if(hadOriginal && previousOriginalEntry && previousOriginalEntry !== chosen) {
      chosen.entry.originalPromotedAt = nowTs;
      try {
        const playerObj = data.players.find(p=> p.id === chosen.entry.playerId);
        if(playerObj){
          playerObj.history = playerObj.history || [];
          let promoDate = null;
          try {
            const relEvts = (playerObj.history||[]).filter(h=> h && h.type==='release' && h.clubId===previousOriginalEntry.club.id);
            if(relEvts.length){
              relEvts.sort((a,b)=> new Date(b.date||0) - new Date(a.date||0));
              promoDate = relEvts[0].date || null;
            }
          } catch(_){ }
          if(!promoDate){ promoDate = new Date(nowTs).toISOString(); }
          const existsPromo = playerObj.history.some(h=> h && h.type==='original_promotion' && h.clubId===chosen.club.id && h.date===promoDate);
          if(!existsPromo){
            playerObj.history.push({
              type:'original_promotion',
              date: promoDate,
              clubId: chosen.club.id,
              wage: chosen.entry.wage,
              contractYears: chosen.entry.contractYears,
              startSeason: chosen.entry.startSeason,
              endSeason: chosen.entry.endSeason,
              promotedFromClubId: previousOriginalEntry.club.id
            });
          }
        }
      } catch(e){ console.warn('Impossibile registrare evento original_promotion', e); }
    }
    // Anomalie: DUP con contratto pluriennale (non tocchiamo ma segnaliamo in console)
    list.forEach(o => { if(!o.entry.original && o.entry.contractYears && o.entry.contractYears>1){ anomalies.push({ playerId:o.entry.playerId, clubId:o.club.id, contractYears:o.entry.contractYears }); } });
  });
  if(anomalies.length) console.warn('Anomalie originalità (DUP con contratto pluriennale):', anomalies);
  try { saveData(data); } catch(e){}
  return anomalies;
}

export function computeClubBudgetFromTransactions(club) {
  // Usa sempre l'ultimo saldo (campo after) delle transazioni ordinate.
  if(!club || !Array.isArray(club.transactions) || !club.transactions.length) {
    return typeof club?.budget === 'number' ? club.budget : 0;
  }
  // Se le transazioni sono già state ricomputate (recomputeClubTransactions) l'ultimo elemento è il saldo corrente.
  const last = club.transactions[club.transactions.length - 1];
  if(last && typeof last.after === 'number') return last.after;
  // Fallback robusto in caso di dati non normalizzati.
  let prev = club.transactions[0].prev ?? 0;
  for(let i=0;i<club.transactions.length;i++) {
    const t = club.transactions[i];
    const delta = t.sign === '-' ? -(Number(t.amount)||0) : (Number(t.amount)||0);
    const after = prev + delta;
    prev = after;
    if(i === club.transactions.length - 1) return after;
  }
  return typeof club.budget === 'number' ? club.budget : 0;
}

export function syncAllClubBudgets(data) {
  let changed = false;
  (data.clubs||[]).forEach(club => {
    const calc = computeClubBudgetFromTransactions(club);
    if (club.budget !== calc) { club.budget = calc; changed = true; }
  });
  if (changed) saveData(data);
  return changed;
}

export function addFinancialTransaction(data, clubId, { description='', sign='+', amount=0, meta={} }) {
  const club = data.clubs.find(c=>c.id===clubId);
  if(!club) throw new Error('Club non trovato');
  amount = Number(amount)||0;
  if (!['+','-'].includes(sign)) throw new Error('Segno non valido');
  club.transactions = club.transactions || [];
  const prev = typeof club.budget === 'number' ? club.budget : computeClubBudgetFromTransactions(club);
  const delta = sign === '+' ? amount : -amount;
  const after = prev + delta;
  const date = new Date().toISOString().slice(0,10); // YYYY-MM-DD
  const metaObj = (meta && typeof meta === 'object') ? { ...meta } : {};
  const tx = { id: generateId('tx'), date, description, prev, sign, amount, delta, after, meta: metaObj };
  club.transactions.push(tx);
  club.budget = after;
  saveData(data);
  return tx;
}

// Normalizza tutte le transazioni (sposta campi root legacy dentro meta)
export function normalizeTransactionsSchema(data) {
  if(!data || !data.clubs) return;
  let changed=false;
  (data.clubs||[]).forEach(club => {
    if(!club.transactions) return;
    club.transactions.forEach(t => {
      if(!t.id) { t.id = generateId('tx'); changed=true; }
      if(!t.meta || typeof t.meta!=='object') { t.meta={}; changed=true; }
      const legacyFields = ['type','playerId','divisionId'];
      legacyFields.forEach(f => {
        if(t[f] !== undefined) {
          // Preferisci sempre migrare (root authoritative)
            t.meta[f] = t[f];
            delete t[f];
            changed=true;
        }
      });
      if(t.auction) { // legacy root auction object
        t.meta.auction = t.auction; delete t.auction; changed=true; }
      // Se non è acquisto rimuovi eventuale meta.auction incoerente
      if(t.meta.auction && t.meta.type !== 'acquisto') { delete t.meta.auction; changed=true; }
    });
    // Rechain dopo normalizzazione per ogni club
    recomputeClubTransactions(club);
  });
  if(changed) saveData(data);
}

export function recomputeClubTransactions(club) {
  if(!club.transactions || !club.transactions.length) return;
  // Sort ascending by date, preserve stable order via original index for same date
  club.transactions = club.transactions
    .map((t,i)=>({ ...t, _origIndex:i }))
    .sort((a,b)=> a.date===b.date ? a._origIndex - b._origIndex : (a.date < b.date ? -1 : 1));
  let prev = club.transactions[0].prev ?? 0;
  for (let i=0;i<club.transactions.length;i++) {
    const t = club.transactions[i];
    if(i===0) {
      // keep its prev as-is if defined, else use existing prev
      t.prev = typeof t.prev==='number' ? t.prev : prev;
    } else {
      t.prev = prev;
    }
    t.delta = t.sign === '+' ? Number(t.amount)||0 : -(Number(t.amount)||0);
    t.after = t.prev + t.delta;
    prev = t.after;
    delete t._origIndex;
  }
  // club budget = last after
  club.budget = club.transactions[club.transactions.length-1].after;
}

// Hook: after recompute or on load. Assuming a global init or save path; adding safe wrapper.
export async function runPostProcessing(data){
  try {
    const mod = await import('./bonuses.js');
    if(mod && typeof mod.processOperationBonuses === 'function') mod.processOperationBonuses(data);
  } catch(e){ console.warn('Bonus processing error', e); }
  try { migrateLegacyLiquidationDescriptions(data); } catch(e){ console.warn('Migrazione descrizioni liquidazione fallita', e); }
}

// Migrazione: rimuove prefisso "Liquidazione: " dalle transazioni storiche già salvate
function migrateLegacyLiquidationDescriptions(data){
  if(!data || !Array.isArray(data.clubs)) return;
  let changed=false;
  data.clubs.forEach(club => {
    (club.transactions||[]).forEach(t => {
      if(t && typeof t.description==='string' && /^Liquidazione:\s*/i.test(t.description)){
        t.description = t.description.replace(/^Liquidazione:\s*/i,'');
        changed=true;
      }
    });
  });
  if(changed){ try { saveData(data); } catch(e){} }
}

export function updateMatch(data, match){
  if(!data || !match || !match.id) return;
  data.meta = data.meta || {};
  data.meta.matches = data.meta.matches || {};
  data.meta.matches[match.id] = match;
  try { saveData(data); } catch(e){}
  // Rigenera eventi giocatore in modo asincrono per non bloccare e per evitare require()
  import('./storage.js').then(mod => { try { mod.migratePlayerEvents && mod.migratePlayerEvents(data); } catch(e){} }).catch(()=>{});
  // Post-processing (bonus) asincrono + resync budget
  runPostProcessing(data).then(()=>{ try { syncAllClubBudgets(data); } catch(e){} }).catch(()=>{});
  if(typeof document !== 'undefined' && typeof CustomEvent !== 'undefined'){
    try { document.dispatchEvent(new CustomEvent('bbsl:dataUpdated', { detail:{ reason:'matchSaved', matchId: match.id } })); } catch(e){}
  }
}

function calcWageFromQuote(quote, years) {
  const perc = {1:0.25,2:0.50,3:0.75,4:1.0}[years];
  const raw = Number(quote) * perc;
  return Math.round(raw * 1000) / 1000; // 3 decimali
}

// Restituisce automaticamente i giocatori dai prestiti scaduti.
// Regola: al 30/06 dell'anno successivo a loanEndSeason (fine stagione prestito) il giocatore torna al club cedente
// e l'entry nel club che lo aveva in prestito viene rimossa.
export function processExpiredLoans(data){
  if(!data || !Array.isArray(data.clubs)) return;
  const now = new Date();
  let changed = false;
  // Salvaguardia roster array
  data.clubs.forEach(c => { if(!Array.isArray(c.roster)) c.roster = []; });
  // Prima pass: gestisci entries con status 'loaned' (club cedente)
  data.clubs.forEach(club => {
    club.roster.forEach(entry => {
      if(entry && entry.status==='loaned' && entry.loanEndSeason){
        // Solo prestito secco (prestito) viene processato automaticamente.
        if(entry.loanType && entry.loanType !== 'prestito'){
          // Se scaduto segna pending decision per mercato se diritto/obbligo (no salvataggio se già marcato)
          const endDateChk = new Date(entry.loanEndSeason+1,5,30,23,59,59);
          if(now >= endDateChk && !entry.loanDecision){
            entry.loanPendingDecision = true; changed = true;
          }
          return; // skip auto rientro
        }
        const endDate = new Date(entry.loanEndSeason+1,5,30,23,59,59); // 30 Giugno (mese 5)
        if(now >= endDate){
          const borrower = data.clubs.find(c=> c.id === entry.loanedTo);
            // Ripristina ingaggio originale se salvato
            if(entry.loanOriginalWage != null) entry.wage = entry.loanOriginalWage;
            entry.status = 'active';
            // Pulisci metadati prestito
            delete entry.loanOriginalWage;
            delete entry.loanSplitPct; // legacy percentuale
            delete entry.loanedTo;
            delete entry.loanedAt;
            delete entry.loanEndSeason;
            delete entry.wageClubA;
            delete entry.wageClubB;
            // Rimuovi entry nel club acquirente
            if(borrower && Array.isArray(borrower.roster)){
              const idx = borrower.roster.findIndex(r=> r.playerId===entry.playerId && r.loanFrom===club.id && r.status==='active');
              if(idx!==-1){ borrower.roster.splice(idx,1); recalcClubWage(borrower, data); }
            }
            recalcClubWage(club, data);
            changed = true;
        }
      }
    });
  });
  // Seconda pass: eventuali residui nel club acquirente (coerenza difensiva)
  data.clubs.forEach(club => {
    const toRemove = [];
    club.roster.forEach((r,i)=>{
      if(r && r.status==='active' && r.loanFrom && r.loanEndSeason){
  if(r.loanType && r.loanType !== 'prestito') return; // non eliminare entry di prestiti con diritto/obbligo (gestite da decisione)
        const endDate = new Date(r.loanEndSeason+1,5,30,23,59,59);
        if(now >= endDate) toRemove.push(i);
      }
    });
    if(toRemove.length){
      toRemove.sort((a,b)=>b-a).forEach(i=> club.roster.splice(i,1));
      recalcClubWage(club, data); changed = true;
    }
  });
  if(changed) saveData(data);
  try { recomputeOriginality(data); } catch(_){}
}
