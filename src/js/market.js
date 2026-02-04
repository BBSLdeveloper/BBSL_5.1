import { addFinancialTransaction, recalcClubWage, runPostProcessing, recomputeOriginality } from './model.js';
import { saveData, logMarketOperation, rebuildCanonicalMap } from './storage.js';

/**
 * Calcola l'anno di inizio della stagione calcistica per una data.
 * La stagione calcistica italiana va da agosto a luglio:
 * - Da agosto (mese 8) a dicembre → stagione = anno corrente
 * - Da gennaio a luglio (mese 7) → stagione = anno precedente
 * Esempio: 15 gennaio 2026 → stagione 2025-2026 → ritorna 2025
 *          15 agosto 2026 → stagione 2026-2027 → ritorna 2026
 */
function getSeasonStartYear(date) {
  const d = date ? new Date(date) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth(); // 0-indexed: 0=gennaio, 7=agosto
  // Da agosto (7) a dicembre (11) → stagione corrente
  // Da gennaio (0) a luglio (6) → stagione anno precedente
  return month >= 7 ? year : year - 1;
}

export function applyMarketOperation(data, op){
  // Basic re-exported implementation: mutate data in place and save
  if(!op) throw new Error('Operazione mancante');
  // crude local implementation similar to the one used in mercato.html
  const clubA = data.clubs.find(c=> c.id === op.clubA);
  const clubB = op.clubB ? data.clubs.find(c=> c.id === op.clubB) : null;
  if(!clubA) throw new Error('Club A non trovato');
  const opDate = op.date ? Date.parse(op.date) : Date.now();
  const confirmed = data.meta && data.meta.auctionsConfirmed ? data.meta.auctionsConfirmed : {};
  function playerLockedByConfirmedAuction(pid){
    return Object.values(confirmed).some(snap => {
      if(!snap || !snap.clubs) return false;
      if(!snap.confirmedAt) return false;
      const snapTs = Date.parse(snap.confirmedAt);
      if(isNaN(snapTs)) return false;
      if(snapTs <= opDate){
        return Object.values(snap.clubs).some(arr => Array.isArray(arr) && arr.some(it => it && it.playerId === pid));
      }
      return false;
    });
  }
  const findRosterEntry = (club, pid) => (club.roster||[]).find(r=> r.playerId === pid && r.status === 'active');
  
  // Funzione per calcolare lo stipendio dalla quotazione (accessibile a tutto applyMarketOperation)
  function calcWageFromQuote(quote, years){ const perc = {1:0.25,2:0.50,3:0.75,4:1.0}[years||1] || 0.25; const raw = Number(quote) * perc; return Math.round(raw * 1000) / 1000; }
  
  // Rimuove completamente il giocatore (trasferimento o uscita dalla lega) dalla rosa del club
  const removeFromClub = (club, pid) => {
    if(!club || !Array.isArray(club.roster)) return;
    const idx = club.roster.findIndex(r=> r.playerId === pid && (r.status==='active' || r.status==='loaned'));
    if(idx!==-1){
      club.roster.splice(idx,1);
      try{ recalcClubWage(club, data); }catch(e){}
    }
  };
  const addToClub = (club, pid, price=null, wageOverride=null) => {
    const existing = (club.roster||[]).find(r=> r.playerId===pid && r.status==='active');
    if(existing) return existing;
    const player = data.players.find(p=> p.id===pid);
    if(!player) throw new Error('Giocatore non trovato: '+pid);
    // compute wage from quote using same rule as model.calcWageFromQuote (1->25%,2->50%,3->75%,4->100%)
    function calcWageFromQuote(quote, years){ const perc = {1:0.25,2:0.50,3:0.75,4:1.0}[years||1] || 0.25; const raw = Number(quote) * perc; return Math.round(raw * 1000) / 1000; }
    const quoteBase = (player.quote != null) ? Number(player.quote) : 0;
    const baseWage = calcWageFromQuote(quoteBase, 1);    // Non assegnare mai original:true qui; verrà determinato da recomputeOriginality
    const seasonStart = getSeasonStartYear(op.date);
    const entry = { playerId: pid, contractYears: 1, wage: (wageOverride != null ? Number(wageOverride) : baseWage), originalQuote: player.quote || 0, signedAt: op.date, startSeason: seasonStart, endSeason: seasonStart, status: 'active', original: false };
    club.roster = club.roster || [];
    club.roster.push(entry);
    try{ recalcClubWage(club, data); }catch(e){}
    // create buyer transaction (debit)
    if(price && price>0){
      const sellerClub = data.clubs.find(c=> c.id===op.clubA);
      const sellerName = sellerClub? (sellerClub.name||sellerClub.id) : (op.clubA||'');
      addFinancialTransaction(data, club.id, { description: `Acquisto ${player.name} da ${sellerName}` , sign: '-', amount: price, meta:{ type:'market', opId: op.id, playerId: pid, fromClub: op.clubA||null } });
    }
    return entry;
  };
  switch(op.type){
  case 'trasferimento':
      // simple transfer: player moves from clubA (seller) to clubB (buyer)
      if(!clubB) throw new Error('Club B non trovato per trasferimento');
      // Prepara backup stato pre-operazione (per reverse fedele)
      try {
        op.backup = op.backup || { players: [] };
        (op.players||[]).forEach(px => {
          const pid = px.playerId;
          const preEntryA = (clubA.roster||[]).find(r=> r.playerId===pid) || null;
          const preEntryB = (clubB.roster||[]).find(r=> r.playerId===pid) || null;
          const playerObj = data.players.find(p=> p.id===pid);
          op.backup.players.push({ playerId: pid, preA: preEntryA ? JSON.parse(JSON.stringify(preEntryA)) : null, preB: preEntryB ? JSON.parse(JSON.stringify(preEntryB)) : null, historyBefore: playerObj && Array.isArray(playerObj.history)? JSON.parse(JSON.stringify(playerObj.history)) : null });
        });
      } catch(e){ console.warn('Backup trasferimento fallito', e); }
      op.players.forEach(px=>{
        const pid = px.playerId;
        // cattura prevEntry PRIMA della rimozione (servirà per keep)
        let prevEntry = (clubA.roster||[]).find(r=> r.playerId === pid);
        const wasOriginal = !!(prevEntry && prevEntry.original === true); // originalità sticky
        // Se la history del giocatore NON ha ancora un evento join_club per il club cedente, crealo ora (serve a mostrare riga contratto/ingaggio originario)
        try {
          const player = data.players.find(p=> p.id===pid);
          if(player){
            player.history = player.history || [];
            const hasJoinOld = player.history.some(h=> h && h.type==='join_club' && h.clubId===clubA.id);
            if(!hasJoinOld && prevEntry){
              // Data: se abbiamo startSeason usiamo 30/08/startSeason altrimenti signedAt/addedAt/ts dell'entry
              let joinDate = null;
              if(prevEntry.startSeason!=null){ joinDate = `${prevEntry.startSeason}-08-30`; }
              else joinDate = prevEntry.signedAt || prevEntry.addedAt || prevEntry.ts || op.date || new Date().toISOString();
              player.history.push({
                type:'join_club',
                date: joinDate,
                clubId: clubA.id,
                wage: prevEntry.wage,
                price: prevEntry.purchasePrice || null,
                originalQuote: prevEntry.originalQuote,
                contractYears: prevEntry.contractYears,
                startSeason: prevEntry.startSeason,
                endSeason: prevEntry.endSeason,
                synthetic:'initial_from_transfer'
              });
            }
          }
        } catch(e){ console.warn('Creazione join_club iniziale sintetico fallita (trasferimento)', e); }
  // (Rimosso) evento leave_club: non lo registriamo più per evitare riga superflua in carriera
        // rimuovi dal club venditore
        removeFromClub(clubA, pid);
        const decision = px.contractDecision || { mode:'new', years:1 };
        let entry;
        if(decision.mode==='keep' && prevEntry){
          entry = addToClub(clubB, pid, op.price);
          entry.contractYears = prevEntry.contractYears;
            entry.wage = prevEntry.wage;
            entry.originalQuote = prevEntry.originalQuote;
            entry.startSeason = prevEntry.startSeason;
            entry.endSeason = prevEntry.endSeason;
            if(prevEntry.original != null) entry.original = prevEntry.original;
            entry.status = 'active';
            // Forza mantenimento originalità se era originale anche in caso di 'keep'
            if(wasOriginal) entry.original = true;
        } else {
          const years = Math.min(4, Math.max(1, Number(decision.years)||1));
          entry = addToClub(clubB, pid, op.price);
          try {
            const playerObj = data.players.find(p=> p.id===pid);
            // Se mode='custom', usa customQuote; altrimenti usa la quota attuale del giocatore
            const quote = decision.mode==='custom' && decision.customQuote!=null
              ? Number(decision.customQuote)||0
              : Number(playerObj?.quote)||0;
            const perc={1:0.25,2:0.50,3:0.75,4:1.0}[years]||0.25;
            const wage = Math.round(quote*perc*1000)/1000;
            entry.contractYears = years;
            const start = getSeasonStartYear(op.date);
            entry.startSeason = start;
            entry.endSeason = start + years - 1;
            entry.wage = wage;
            entry.originalQuote = quote;
            entry.status = 'active';
          } catch(e){ console.warn('Calc nuovo contratto fallito', e); }
          // Mantieni il flag originale anche con nuovo contratto (originalità sticky)
          if(wasOriginal) entry.original = true;
        }
        try{ recalcClubWage(clubB, data); }catch(e){}
        // storico arrivo al nuovo club
        try {
          const player = data.players.find(p=> p.id===pid); if(player){ player.history = player.history || []; player.history.push({ type:'join_club', date: op.date || new Date().toISOString(), clubId: clubB.id, wage: entry.wage, price: op.price||null, originalQuote: entry.originalQuote, original: entry.original||false, contractYears: entry.contractYears, startSeason: entry.startSeason, endSeason: entry.endSeason, contractMode: decision.mode }); }
        } catch(e){}
        // credit seller with amount
        if(op.price && op.price>0){
          const playerObj = data.players.find(p=> p.id===pid);
          const buyerName = clubB.name || clubB.id;
          addFinancialTransaction(data, clubA.id, { description: `Cessione ${playerObj? (playerObj.name||pid):pid} a ${buyerName}`, sign: '+', amount: op.price, meta:{ type:'market', opId: op.id, toClub: clubB.id, playerId: pid } });
        }
        // Se presente prezzo dilazionato lo annotiamo per pagamento futuro (nessuna transazione ora)
        if(op.deferredPrice && op.deferredPrice.amount>0 && op.deferredPrice.date){
          px.deferredPrice = { amount: op.deferredPrice.amount, date: op.deferredPrice.date };
        }
      });
      break;
    case 'prestito':
    case 'prestito_diritto':
    case 'prestito_obbligo':
      // loan: seller (clubA) loans player to clubB; buyer pays wageSplit% of wage
      if(!clubB) throw new Error('Club B non trovato per prestito');
      op.players.forEach(px=>{
        const pid = px.playerId;
        // find seller entry
        const sellerEntry = findRosterEntry(clubA, pid);
        if(!sellerEntry) throw new Error('Il giocatore non è in rosa nel club cedente: '+pid);
        // Base stipendio reale è lo stipendio attuale a roster (non ricalcoliamo da quote)
        const baseWage = Number(sellerEntry.wage)||0;
        const quantize005 = (v)=> Math.round(v*200)/200;
        let buyerWage, sellerWage, pct;
        if(op.wageClubA != null && op.wageClubB != null){
          // Manuale: usa direttamente le quote fornite
            sellerWage = quantize005(Number(op.wageClubA)||0);
            buyerWage = quantize005(Number(op.wageClubB)||0);
            const sum = sellerWage + buyerWage;
            // Deriva percentuale a carico B se non presente
            if(!op.wageSplit && sum>0){ op.wageSplit = Math.round((buyerWage / sum)*10000)/100; }
            pct = op.wageSplit != null ? Number(op.wageSplit) : (sum? Math.round((buyerWage/sum)*10000)/100 : 50);
        } else {
          pct = (op.wageSplit != null) ? Number(op.wageSplit) : 50; // quota a carico del club B
          const buyerWageRaw = baseWage * pct / 100;
          buyerWage = quantize005(buyerWageRaw);
          sellerWage = quantize005(baseWage - buyerWage);
          op.wageClubA = sellerWage; op.wageClubB = buyerWage;
        }
        // Annotazioni prestito su entry del club A
        try {
          if(sellerEntry.status !== 'loaned') {
            sellerEntry.loanOriginalWage = baseWage; // per ripristino al reverse
          }
          sellerEntry.status = 'loaned';
          sellerEntry.loanedTo = clubB.id;
          sellerEntry.loanedAt = op.date;
          sellerEntry.loanSplitPct = pct; // percentuale a carico del club B
          sellerEntry.wage = sellerWage; // aggiorna a quota residua
          if(op.loanEndSeason){ sellerEntry.loanEndSeason = op.loanEndSeason; }
          sellerEntry.wageClubA = sellerWage; sellerEntry.wageClubB = buyerWage;
          sellerEntry.loanType = op.type; // prestito, prestito_diritto, prestito_obbligo
          sellerEntry.loanOpId = op.id;
          if(op.redeemPrice != null) sellerEntry.redeemPrice = op.redeemPrice;
          // mai forzare original qui
          if(sellerEntry.original !== true && sellerEntry.original !== false) delete sellerEntry.original;
        } catch(e) { console.warn('Annotazione prestito fallita', e); }
        try{ recalcClubWage(clubA, data); }catch(e){}
        // Aggiungi entry nel club B con la sua quota wage; contrassegna esplicitamente come non-original
        const buyerEntry = addToClub(clubB, pid, op.price, buyerWage);
        try {
          buyerEntry.original = false;
          buyerEntry.loanFrom = clubA.id; 
          buyerEntry.loanSplitPct = pct; 
          buyerEntry.loanOriginalWage = baseWage; 
          buyerEntry.wageClubA = sellerWage; 
          buyerEntry.wageClubB = buyerWage;
          if(op.loanEndSeason){ buyerEntry.loanEndSeason = op.loanEndSeason; }
          buyerEntry.loanType = op.type;
          buyerEntry.loanOpId = op.id;
          if(op.redeemPrice != null) buyerEntry.redeemPrice = op.redeemPrice;
        } catch(e){}
        // if there's a price (loan fee), credit seller and debit buyer
        if(op.price && op.price>0){
          const playerObj = data.players.find(p=> p.id===pid);
          const name = playerObj? (playerObj.name||pid):pid;
          addFinancialTransaction(data, clubB.id, { description: `Prestito ${name} da ${clubA.name||clubA.id}`, sign: '-', amount: op.price, meta:{ type:'prestito', opId: op.id, playerId: pid, fromClub: clubA.id } });
          addFinancialTransaction(data, clubA.id, { description: `Prestito ${name} a ${clubB.name||clubB.id}`, sign: '+', amount: op.price, meta:{ type:'prestito', opId: op.id, playerId: pid, toClub: clubB.id } });
        }
      });
      break;
  case 'scambio':
  case 'scambio_conguaglio':
      if(!clubB) throw new Error('Scambio richiede clubB');
      // Backup pre-operazione per ogni giocatore coinvolto
      try {
        op.backup = op.backup || { players: [] };
        (op.players||[]).forEach(px => {
          const pid = px.playerId;
          const preEntryA = (clubA.roster||[]).find(r=> r.playerId===pid) || null;
          const preEntryB = (clubB.roster||[]).find(r=> r.playerId===pid) || null;
          const playerObj = data.players.find(p=> p.id===pid);
          op.backup.players.push({ playerId: pid, preA: preEntryA ? JSON.parse(JSON.stringify(preEntryA)) : null, preB: preEntryB ? JSON.parse(JSON.stringify(preEntryB)) : null, historyBefore: playerObj && Array.isArray(playerObj.history)? JSON.parse(JSON.stringify(playerObj.history)) : null });
        });
      } catch(e){ console.warn('Backup scambio fallito', e); }
      op.players.forEach(px=>{
        const pid = px.playerId;
        const inA = findRosterEntry(clubA, pid);
        const inB = findRosterEntry(clubB, pid);
  const nowIso = op.date || new Date().toISOString();
  const snapshotLeave = (club, entry) => { /* disabilitato: evita riga leave in carriera */ };
  // Garantisce che esista un evento "join_club" per il club di provenienza prima di rimuovere l'entry (preserva carriera/contratti pre-scambio)
  const ensureOldJoin = (fromClub, prevEntry) => {
    try {
      if(!fromClub || !prevEntry) return;
      const player = data.players.find(p=> p.id===pid);
      if(!player) return;
      player.history = player.history || [];
      const hasJoinOld = player.history.some(h=> h && h.type==='join_club' && h.clubId===fromClub.id);
      if(!hasJoinOld){
        let joinDate = null;
        if(prevEntry.startSeason!=null) joinDate = `${prevEntry.startSeason}-08-30`;
        else joinDate = prevEntry.signedAt || prevEntry.addedAt || prevEntry.ts || op.date || new Date().toISOString();
        player.history.push({
          type:'join_club',
          date: joinDate,
          clubId: fromClub.id,
          wage: prevEntry.wage,
          price: prevEntry.purchasePrice || null,
          originalQuote: prevEntry.originalQuote,
          contractYears: prevEntry.contractYears,
          startSeason: prevEntry.startSeason,
          endSeason: prevEntry.endSeason,
          synthetic:'initial_from_swap'
        });
      }
    } catch(e){ console.warn('Creazione join_club sintetico fallita (scambio)', e); }
  };
  const snapshotJoin = (club, entry, decisionMode) => { try { if(!entry) return; const player = data.players.find(p=> p.id===pid); if(!player) return; player.history = player.history || []; player.history.push({ type:'join_club', date: nowIso, clubId: club.id, wage: entry.wage, price: op.price||null, originalQuote: entry.originalQuote, original: entry.original||false, contractYears: entry.contractYears, startSeason: entry.startSeason, endSeason: entry.endSeason, contractMode: decisionMode }); } catch(e){} };
  const decision = px.contractDecision || { mode:'new', years:1 };
  const processMove = (fromClub, toClub, prevEntry) => {
    // Prima di rimuovere: assicurati di avere una riga di join per il club di provenienza
    ensureOldJoin(fromClub, prevEntry);
    snapshotLeave(fromClub, prevEntry);
    removeFromClub(fromClub, pid);
    let e = addToClub(toClub, pid);
    if(decision.mode==='keep' && prevEntry){
      e.contractYears = prevEntry.contractYears;
      e.wage = prevEntry.wage;
      e.originalQuote = prevEntry.originalQuote;
      e.startSeason = prevEntry.startSeason;
      e.endSeason = prevEntry.endSeason;
      if(prevEntry.original != null) e.original = prevEntry.original;
      e.status = 'active';
      if(prevEntry && prevEntry.original) e.original = true; // originalità sticky su keep    } else {
      const years = Math.min(4, Math.max(1, Number(decision.years)||1));
      const playerObj = data.players.find(p=> p.id===pid);
      // Se mode='custom', usa customQuote; altrimenti usa la quota attuale del giocatore
      const quote = decision.mode==='custom' && decision.customQuote!=null
        ? Number(decision.customQuote)||0
        : Number(playerObj?.quote)||0;
      const perc={1:0.25,2:0.50,3:0.75,4:1.0}[years]||0.25;
      const wage = Math.round(quote*perc*1000)/1000;
      e.contractYears = years;
      const start = getSeasonStartYear(op.date);
      e.startSeason = start;
      e.endSeason = start + years - 1;
      e.wage = wage;
      e.originalQuote = quote;
      e.status = 'active';
      if(prevEntry && prevEntry.original) e.original = true; // mantieni original anche con nuovo contratto
    }
    snapshotJoin(toClub, e, decision.mode);
  };
  if(inA){ processMove(clubA, clubB, inA); }
  else if(inB){ processMove(clubB, clubA, inB); }
  else {
    // giocatore non era in nessuna delle due: semplicemente aggiungi a clubA con nuova logica
    let e = addToClub(clubA, pid);
    if(decision.mode==='new' || decision.mode==='custom'){
      const years = Math.min(4, Math.max(1, Number(decision.years)||1));
      const playerObj = data.players.find(p=> p.id===pid);
      // Se mode='custom', usa customQuote; altrimenti usa la quota attuale del giocatore
      const quote = decision.mode==='custom' && decision.customQuote!=null
        ? Number(decision.customQuote)||0
        : Number(playerObj?.quote)||0;
      const perc={1:0.25,2:0.50,3:0.75,4:1.0}[years]||0.25;
      const wage = Math.round(quote*perc*1000)/1000;
      e.contractYears = years;
      const start = getSeasonStartYear(op.date);
      e.startSeason = start;
      e.endSeason = start + years - 1;
      e.wage = wage;
      e.originalQuote = quote;
    }
    snapshotJoin(clubA, e, decision.mode);
  }
      });
      if(op.price && op.price>0 && op.type === 'scambio_conguaglio'){
  addFinancialTransaction(data, clubA.id, { description: `Scambio conguaglio verso ${clubB.name||clubB.id}`, sign: '-', amount: op.price, meta:{ type:'scambio', opId: op.id, toClub: clubB.id } });
  addFinancialTransaction(data, clubB.id, { description: `Scambio conguaglio da ${clubA.name||clubA.id}`, sign: '+', amount: op.price, meta:{ type:'scambio', opId: op.id, fromClub: clubA.id } });
      }
      // annota eventuale prezzo dilazionato a livello operazione
      if(op.deferredPrice && op.deferredPrice.amount>0 && op.deferredPrice.date){
        op.players.forEach(px => { px.deferredPrice = { amount: op.deferredPrice.amount, date: op.deferredPrice.date }; });
      }
      break;
    case 'rinnovo':
      // Rinnovo contratto di un giocatore già in rosa del clubA
      if(!Array.isArray(op.players) || op.players.length!==1) throw new Error('Rinnovo richiede un solo giocatore');
      const pidR = op.players[0].playerId;
      const entryR = (clubA.roster||[]).find(r=> r.playerId===pidR && r.status==='active');
      if(!entryR) throw new Error('Giocatore non in rosa per rinnovo');
      const playerR = data.players.find(p=> p.id===pidR);
      if(!playerR) throw new Error('Giocatore non trovato per rinnovo');
      // Backup stato precedente (per reverse)
      try {
        op.backup = op.backup || { players: [] };
        op.backup.players.push({ playerId: pidR, preA: JSON.parse(JSON.stringify(entryR)), preB: null, historyBefore: playerR && Array.isArray(playerR.history) ? JSON.parse(JSON.stringify(playerR.history)) : null });      } catch(e) { console.warn('Backup rinnovo fallito', e); }      const yearsR = op.rinnovo && op.rinnovo.years ? Math.min(4, Math.max(1, Number(op.rinnovo.years)||1)) : 1;
      // Se quoteMode='custom' e customQuote specificata, usa quella; altrimenti usa la quota attuale
      const quoteNow = (op.rinnovo && op.rinnovo.quoteMode==='custom' && op.rinnovo.customQuote!=null)
        ? Number(op.rinnovo.customQuote)||0
        : Number(playerR.quote)||0;
      const percR = {1:0.25,2:0.50,3:0.75,4:1.0}[yearsR]||0.25;
      const wageR = Math.round(quoteNow * percR * 1000)/1000;
      const startR = getSeasonStartYear(op.date);
  // Salviamo metadata rinnovo sull'operazione per tabella "Rinnovi"
  op.rinnovo = op.rinnovo || {};
  op.rinnovo.years = yearsR;
  op.rinnovo.wage = wageR;
  op.rinnovo.startSeason = startR;
  op.rinnovo.endSeason = startR + yearsR -1;
      // Storico: chiudiamo formalmente il vecchio contratto con un leave_club fittizio? Preferiamo aggiungere evento 'renew_contract'
      try {
        playerR.history = playerR.history || [];
        playerR.history.push({ type:'renew_contract', date: op.date || new Date().toISOString(), clubId: clubA.id, contractYears: yearsR, startSeason: startR, endSeason: startR + yearsR -1, wage: wageR, originalQuote: quoteNow, previous: { contractYears: entryR.contractYears, startSeason: entryR.startSeason, endSeason: entryR.endSeason, wage: entryR.wage, originalQuote: entryR.originalQuote }, new: { contractYears: yearsR, startSeason: startR, endSeason: startR + yearsR -1, wage: wageR, originalQuote: quoteNow } });
      } catch(e){}
      // Aggiorna entry in place
      entryR.contractYears = yearsR;
      entryR.startSeason = startR;
      entryR.endSeason = startR + yearsR -1;
      entryR.wage = wageR;
      entryR.originalQuote = quoteNow;
      try{ recalcClubWage(clubA, data); }catch(e){}
      break;
    case 'lascia_serie_a':
  // Market operations should be allowed to operate on players even if they appear in a confirmed auction snapshot.
  // The auctionsConfirmed snapshot remains untouched (frozen) so the auction UI still shows the original acquisition.
      // Player(s) leave the league: remove player roster entry and credit club with 2x last known quote
      if(!Array.isArray(op.players) || op.players.length === 0) throw new Error('Nessun giocatore specificato');
        // Backup stato prima della rimozione
        try {
          op.backup = op.backup || { players: [] };
          op.players.forEach(px => {
            const pid = px.playerId || px.id;
            const preEntryA = (clubA.roster||[]).find(r=> r.playerId===pid) || null;
            const playerObj = data.players.find(p=> p.id===pid);
            op.backup.players.push({ playerId: pid, preA: preEntryA ? JSON.parse(JSON.stringify(preEntryA)) : null, preB: null, historyBefore: playerObj && Array.isArray(playerObj.history)? JSON.parse(JSON.stringify(playerObj.history)) : null });
          });
        } catch(e){ console.warn('Backup lascia_serie_a fallito', e); }
      op.players.forEach(px=>{
        const pid = px.playerId || px.id || null;
        if(!pid) return;
        if(playerLockedByConfirmedAuction(pid)){
          // player appears in a confirmed auction snapshot; snapshots remain frozen and must not be modified.
          // We allow market operations to proceed on live data (club rosters/transactions), but we do not alter the confirmed snapshot.
          console.warn('Player presente in snapshot asta confermata (non verrà modificato lo snapshot):', pid);
        }
        const player = data.players.find(p=> p.id === pid) || (data.meta && Array.isArray(data.meta.allTime) ? data.meta.allTime.find(s=> s.id === pid) : null);
        if(!player) throw new Error('Giocatore non trovato: '+pid);
        // determine last known quote: prefer player.quote, else meta.allTime snapshot quote or latest history entry
        let lastQuote = (player && Number(player.quote)) ? Number(player.quote) : null;
        if((lastQuote === null || lastQuote === 0) && data.meta && Array.isArray(data.meta.allTime)){
          const snap = data.meta.allTime.find(s=> s.id === pid);
          if(snap){
            if(snap.quote) lastQuote = Number(snap.quote);
            else if(Array.isArray(snap.history) && snap.history.length>0){
              // pick latest by date
              const hist = snap.history.slice().filter(h=> h && (h.quote!=null));
              hist.sort((a,b)=> new Date(b.date||b.ts) - new Date(a.date||a.ts));
              if(hist[0] && hist[0].quote) lastQuote = Number(hist[0].quote);
            }
          }
        }
        if(!lastQuote) lastQuote = 0;
        const amount = Math.round((lastQuote * 2) || 0);
        // ensure player is in clubA
        const entry = findRosterEntry(clubA, pid);
        if(!entry) throw new Error('Il giocatore non è in rosa nel club specificato: '+pid);
        // (1) Se manca un evento join_club per questo club lo creiamo (serve a preservare il contratto originale nella carriera)
        try {
          player.history = player.history || [];
          const hasJoin = player.history.some(h=> h && h.type==='join_club' && h.clubId===clubA.id);
          if(!hasJoin){
            let joinDate = null;
            if(entry.startSeason!=null){ joinDate = `${entry.startSeason}-08-30`; }
            else joinDate = entry.signedAt || entry.addedAt || entry.ts || op.date || new Date().toISOString();
            player.history.push({
              type:'join_club',
              date: joinDate,
              clubId: clubA.id,
              wage: entry.wage,
              price: entry.purchasePrice || null,
              originalQuote: entry.originalQuote,
              contractYears: entry.contractYears,
              startSeason: entry.startSeason,
              endSeason: entry.endSeason,
              synthetic:'initial_from_leave'
            });
          }
        } catch(e){ console.warn('join_club sintetico (leave) fallito', e); }
        // (2) Rimuovi dalla rosa
        removeFromClub(clubA, pid);
        // (3) Aggiungi evento leave_league per traccia finale
        try {
          player.history = player.history || [];
          player.history.push({
            type:'leave_league',
            date: op.date || new Date().toISOString(),
            clubId: clubA.id,
            wage: entry.wage,
            originalQuote: entry.originalQuote,
            contractYears: entry.contractYears,
            startSeason: entry.startSeason,
            endSeason: entry.endSeason,
            meta:{ opId: op.id, reason:'lascia_serie_a' }
          });
        } catch(e){ console.warn('leave_league event add failed', e); }
        // (4) Accredita incasso
        addFinancialTransaction(data, clubA.id, { description: `${player.name || player.id} lascia Serie A`, sign: '+', amount: amount, meta: { type: 'lascia_serie_a', opId: op.id, playerId: pid } });
      });
      break;
    case 'trasferimento_originalita': {
      // Trasferimento originalità: Club A (ORIG) cede originalità a Club B (DUP che diventa ORIG)
      // Validazioni
      if(!clubB) throw new Error('Club B mancante per trasferimento originalità');
      if((op.players||[]).length !== 1) throw new Error('Trasferimento originalità richiede esattamente un giocatore');
      const px = op.players[0];
      const pid = px.playerId;
      const player = (data.players||[]).find(p=> p.id === pid);
      if(!player) throw new Error('Giocatore non trovato: '+pid);
      
      const entryA = findRosterEntry(clubA, pid);
      const entryB = findRosterEntry(clubB, pid);
      if(!entryA) throw new Error(`Il giocatore ${player.name || pid} non è nella rosa di ${clubA.name || clubA.id}`);
      if(!entryB) throw new Error(`Il giocatore ${player.name || pid} non è nella rosa di ${clubB.name || clubB.id}`);
      if(!entryA.original) throw new Error(`${clubA.name || clubA.id} non detiene l'originalità per ${player.name || pid}`);
      if(entryB.original) throw new Error(`${clubB.name || clubB.id} ha già l'originalità per ${player.name || pid}`);
      
      // Backup stato pre-operazione
      op.backup = op.backup || {};
      op.backup.players = [{
        playerId: pid,
        preA: JSON.parse(JSON.stringify(entryA)),
        preB: JSON.parse(JSON.stringify(entryB)),
        historyBefore: player.history ? JSON.parse(JSON.stringify(player.history)) : []
      }];
      
      // Decisioni contrattuali
      const decisionA = px.contractDecisionA || { mode: 'initial' };
      const decisionB = px.contractDecisionB || { mode: 'keep', years: 1 };
      
      // === Club A: diventa DUP, contratto annuale ===
      entryA.original = false;      // Quota per calcolo wage: iniziale o attuale
      const quoteForA = (decisionA.mode === 'initial') ? (entryA.originalQuote || player.quote || 0) : (player.quote || 0);
      entryA.contractYears = 1;
      entryA.originalQuote = quoteForA;
      entryA.wage = calcWageFromQuote(quoteForA, 1);
      const currentYear = getSeasonStartYear(op.date);
      entryA.startSeason = currentYear;
      entryA.endSeason = currentYear;
      entryA.signedAt = op.date || new Date().toISOString();
      
      // === Club B: diventa ORIG ===
      entryB.original = true;
      if(decisionB.mode === 'keep'){
        // Eredita contratto di Club A (anni rimanenti, stessa quota, stesso wage)
        const yearsRemaining = Math.max(1, (op.backup.players[0].preA.endSeason || currentYear) - currentYear + 1);
        entryB.contractYears = yearsRemaining;
        entryB.originalQuote = op.backup.players[0].preA.originalQuote;
        entryB.wage = op.backup.players[0].preA.wage;
        entryB.startSeason = currentYear;
        entryB.endSeason = currentYear + yearsRemaining - 1;
      } else {
        // Nuovo contratto
        const newYears = decisionB.years || 1;
        const quoteForB = player.quote || 0;
        entryB.contractYears = newYears;
        entryB.originalQuote = quoteForB;
        entryB.wage = calcWageFromQuote(quoteForB, newYears);
        entryB.startSeason = currentYear;
        entryB.endSeason = currentYear + newYears - 1;
      }
      entryB.signedAt = op.date || new Date().toISOString();
      
      // Eventi history giocatore
      player.history = player.history || [];
      player.history.push({
        type: 'lose_originality',
        date: op.date || new Date().toISOString(),
        clubId: clubA.id,
        meta: { opId: op.id, transferredTo: clubB.id }
      });
      player.history.push({
        type: 'gain_originality',
        date: op.date || new Date().toISOString(),
        clubId: clubB.id,
        meta: { opId: op.id, receivedFrom: clubA.id }
      });
      
      // Transazioni finanziarie
      const price = op.price || 0;
      if(price > 0){
        addFinancialTransaction(data, clubA.id, { description: `Cessione originalità ${player.name||pid}`, sign: '+', amount: price, meta: { type:'trasferimento_originalita', opId:op.id, playerId:pid } });
        addFinancialTransaction(data, clubB.id, { description: `Acquisto originalità ${player.name||pid}`, sign: '-', amount: price, meta: { type:'trasferimento_originalita', opId:op.id, playerId:pid } });
      }
      
      // Ricalcola wage club
      try { recalcClubWage(clubA, data); } catch(e){}
      try { recalcClubWage(clubB, data); } catch(e){}
      break;
    }
    default:
      throw new Error('Tipo non gestito');
  }  saveData(data);
  // Append immutable log entries for this market operation (no deletion on reverse)
  try { 
    if(logMarketOperation) { 
      console.log('[market] Calling logMarketOperation for op:', op.id, op.type);
      const count = logMarketOperation(data, op); 
      console.log('[market] logMarketOperation added', count, 'events');
    } 
  } catch(e) { 
    console.error('[market] logMarketOperation failed:', e);
  }
  // Recompute originality and canonical map after any roster-changing operation
  try { if(typeof recomputeOriginality === 'function') recomputeOriginality(data); } catch(_){}
  try { if(typeof rebuildCanonicalMap === 'function') rebuildCanonicalMap(data); } catch(_){}
  if(typeof window!=='undefined'){
    window._afterMarketOp = function(data){ try { runPostProcessing(data); } catch(e){} };
  }
}

export function reverseMarketOperation(data, opId){
  if(!opId) throw new Error('opId mancante');
  const ops = data.marketOperations || [];
  const idx = ops.findIndex(o=> o.id === opId);
  if(idx === -1) throw new Error('Operazione non trovata');
  const op = ops[idx];
  // ensure no later operation touches the same players
  const later = ops.slice(idx+1);
  const affected = new Set((op.players||[]).map(p=> p.playerId));
  for(const lo of later){ if((lo.players||[]).some(p=> affected.has(p.playerId))){ throw new Error('Impossibile rimuovere: esistono operazioni successive che coinvolgono gli stessi giocatori.'); } }
  // remove transactions referencing this op
  (data.clubs||[]).forEach(club=>{
    if(!Array.isArray(club.transactions)) return;
    club.transactions = club.transactions.filter(t=> !(t.meta && t.meta.opId === opId));
    try{ recomputeClubTransactions(club); }catch(e){}
  });
  // helper to find roster entry
  const findRosterEntry = (club, pid) => (club.roster||[]).find(r=> r.playerId === pid && r.status === 'active');
  // reverse roster changes based on op.type, preferendo backup snapshot se presente
  const clubA = data.clubs.find(c=> c.id === op.clubA);
  const clubB = op.clubB ? data.clubs.find(c=> c.id === op.clubB) : null;
  if(!clubA) throw new Error('Club A non trovato');
  // local helper to add player to a club (minimal, mirrors addToClub behavior)
  function localAddToClub(club, pid){
    const existing = (club.roster||[]).find(r=> r.playerId===pid && r.status==='active');
    if(existing) return existing;
    const player = data.players.find(p=> p.id===pid);
    if(!player) return null;
    function calcWageFromQuote(quote, years){ const perc = {1:0.25,2:0.50,3:0.75,4:1.0}[years||1] || 0.25; const raw = Number(quote) * perc; return Math.round(raw * 1000) / 1000; }    const quoteBase = (player.quote != null) ? Number(player.quote) : 0;
    const baseWage = calcWageFromQuote(quoteBase, 1);
    const seasonYear = getSeasonStartYear(new Date());
    const entry = { playerId: pid, contractYears: 1, wage: baseWage, originalQuote: player.quote || 0, signedAt: new Date().toISOString(), startSeason: seasonYear, endSeason: seasonYear, status: 'active', original: false };
    club.roster = club.roster || [];
    club.roster.push(entry);
    try{ recalcClubWage(club, data); }catch(e){}
    return entry;
  }

  switch(op.type){
    case 'trasferimento':
      if(!clubB) throw new Error('Club B mancante');
      (op.players||[]).forEach(px=>{
        const pid = px.playerId;
        // backup record se esiste
        const bkp = op.backup && op.backup.players && op.backup.players.find(p=> p.playerId===pid);
        // rimuovi eventuale entry nel buyer
        if(clubB.roster){ const idxB = clubB.roster.findIndex(r=> r.playerId===pid); if(idxB!==-1) clubB.roster.splice(idxB,1); }
        if(bkp && bkp.preA){
          // ripristina entry originale nel seller
          const idxA = (clubA.roster||[]).findIndex(r=> r.playerId===pid);
          if(idxA!==-1) clubA.roster.splice(idxA,1);
          clubA.roster.push(JSON.parse(JSON.stringify(bkp.preA)));
        } else {
          if(!findRosterEntry(clubA, pid)) localAddToClub(clubA, pid);
        }
        // ripristina history se salvata
        if(bkp && bkp.historyBefore){ const playerObj = data.players.find(p=> p.id===pid); if(playerObj) playerObj.history = JSON.parse(JSON.stringify(bkp.historyBefore)); }
        try{ recalcClubWage(clubA, data); recalcClubWage(clubB, data); }catch(e){}
      });
      break;
    case 'prestito':
    case 'prestito_diritto':
    case 'prestito_obbligo':
      if(!clubB) throw new Error('Club B mancante');
      (op.players||[]).forEach(px=>{
        const pid = px.playerId;
        // Rimuovi del tutto l'entry prestito dal club acquirente (non deve risultare svincolato)
        if(clubB.roster){
          const idx = clubB.roster.findIndex(r=> r.playerId===pid && r.status==='active' && r.loanFrom === clubA.id);
          if(idx!==-1) { clubB.roster.splice(idx,1); }
        }
        // revert seller loaned status to active
        const sellerEntry = (clubA.roster||[]).find(r=> r.playerId === pid && r.status === 'loaned');
        if(sellerEntry){
          sellerEntry.status = 'active';
          // ripristina wage originale se salvato
          if(sellerEntry.loanOriginalWage != null){ sellerEntry.wage = sellerEntry.loanOriginalWage; }
          delete sellerEntry.loanOriginalWage;
          delete sellerEntry.loanSplitPct;
          delete sellerEntry.loanedTo; delete sellerEntry.loanedAt;
          delete sellerEntry.loanEndSeason;
          delete sellerEntry.wageClubA; delete sellerEntry.wageClubB;
        }
        try{ recalcClubWage(clubA, data); recalcClubWage(clubB, data); }catch(e){}
      });
      break;
    case 'scambio':
    case 'scambio_conguaglio':
      if(!clubB) throw new Error('Club B mancante');
      (op.players||[]).forEach(px=>{
        const pid = px.playerId;
        const bkp = op.backup && op.backup.players && op.backup.players.find(p=> p.playerId===pid);
        // rimuovi eventuali entries attuali
        if(clubA.roster){ clubA.roster = clubA.roster.filter(r=> r.playerId!==pid); }
        if(clubB.roster){ clubB.roster = clubB.roster.filter(r=> r.playerId!==pid); }
        // ripristina se esistevano prima
        if(bkp){
          if(bkp.preA){ clubA.roster.push(JSON.parse(JSON.stringify(bkp.preA))); }
          if(bkp.preB){ clubB.roster.push(JSON.parse(JSON.stringify(bkp.preB))); }
          if(bkp.historyBefore){ const playerObj = data.players.find(p=> p.id===pid); if(playerObj) playerObj.history = JSON.parse(JSON.stringify(bkp.historyBefore)); }
        } else {
          // fallback: non conosciamo stato precedente, niente da fare
        }
        try{ recalcClubWage(clubA, data); recalcClubWage(clubB, data); }catch(e){}
      });
      break;
    case 'lascia_serie_a':
      (op.players||[]).forEach(px=>{
        const pid = px.playerId;
        const bkp = op.backup && op.backup.players && op.backup.players.find(p=> p.playerId===pid);
        if(bkp && bkp.preA){
          const idxA = (clubA.roster||[]).findIndex(r=> r.playerId===pid);
          if(idxA!==-1) clubA.roster.splice(idxA,1);
          clubA.roster.push(JSON.parse(JSON.stringify(bkp.preA)));
          if(bkp.historyBefore){ const playerObj = data.players.find(p=> p.id===pid); if(playerObj) playerObj.history = JSON.parse(JSON.stringify(bkp.historyBefore)); }
        } else if(!findRosterEntry(clubA, pid)) {
          localAddToClub(clubA, pid);
        }
        try{ recalcClubWage(clubA, data); }catch(e){}
      });
      break;
    case 'rinnovo':
      // ripristina entry precedente e history
      (op.players||[]).forEach(px=>{
        const pid = px.playerId;
        const bkp = op.backup && op.backup.players && op.backup.players.find(p=> p.playerId===pid);
        if(bkp && bkp.preA){
          const idxA = (clubA.roster||[]).findIndex(r=> r.playerId===pid);
          if(idxA!==-1) clubA.roster.splice(idxA,1);
          clubA.roster.push(JSON.parse(JSON.stringify(bkp.preA)));
        }
        if(bkp && bkp.historyBefore){ const playerObj = data.players.find(p=> p.id===pid); if(playerObj) playerObj.history = JSON.parse(JSON.stringify(bkp.historyBefore)); }
      });
      try{ recalcClubWage(clubA, data); }catch(e){}
      break;
    case 'trasferimento_originalita':
      // ripristina stato originale di entrambi i club
      if(!clubB) throw new Error('Club B mancante per reverse trasferimento originalità');
      (op.players||[]).forEach(px=>{
        const pid = px.playerId;
        const bkp = op.backup && op.backup.players && op.backup.players.find(p=> p.playerId===pid);
        if(bkp){
          // Ripristina entry Club A
          if(bkp.preA){
            const idxA = (clubA.roster||[]).findIndex(r=> r.playerId===pid);
            if(idxA!==-1) clubA.roster.splice(idxA,1);
            clubA.roster.push(JSON.parse(JSON.stringify(bkp.preA)));
          }
          // Ripristina entry Club B
          if(bkp.preB){
            const idxB = (clubB.roster||[]).findIndex(r=> r.playerId===pid);
            if(idxB!==-1) clubB.roster.splice(idxB,1);
            clubB.roster.push(JSON.parse(JSON.stringify(bkp.preB)));
          }
          // Ripristina history giocatore
          if(bkp.historyBefore){
            const playerObj = data.players.find(p=> p.id===pid);
            if(playerObj) playerObj.history = JSON.parse(JSON.stringify(bkp.historyBefore));
          }
        }
      });
      try{ recalcClubWage(clubA, data); }catch(e){}
      try{ recalcClubWage(clubB, data); }catch(e){}
      break;
    default:
      throw new Error('Tipo non gestito per reverse');
  }
  // finally remove operation from list
  data.marketOperations = data.marketOperations.filter(o=> o.id !== opId);
  saveData(data);
  // Ricalcoli post-reverse per ripristinare coerenza ORIG e canonical
  try { if(typeof recomputeOriginality === 'function') recomputeOriginality(data); } catch(_){}
  try { if(typeof rebuildCanonicalMap === 'function') rebuildCanonicalMap(data); } catch(_){}
}

export default { applyMarketOperation };
