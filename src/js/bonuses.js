// Automatic processing of operation bonuses (salvezza, promozione, vittoria, presenze)
// Assumptions:
// - Market operation structure: { id, clubA, clubB, date, players:[{playerId}], bonuses:[ { trigger, amountPerOccurrence, seasons:[], maxOccurrences, paidOccurrences:[], count } ] }
// - clubA = cedente (seller), clubB = acquirente (buyer).
// - Matches live in data.meta.matches keyed by id. Each match: { id, compId, season, homeClubId, awayClubId, homeScore, awayScore, date, lineups }.
// - Competitions are implicit: we infer division by number of unique clubs per compId in that season: 8 -> BBSL (top), 6 -> MBL (second), 16 -> Cup (ignored).
// - Presence bonus counts appearances "a voto" (slot.aVoto truthy) in BBSL+MBL+T-Bakery matches only.
// - All payouts go: seller receives (+), buyer pays (-).
// - Idempotent: we skip if season already in bonus.paidOccurrences OR transaction exists with (meta.opId, meta.trigger, meta.season).
// - If multiple players in op, we include all their IDs in meta.playerIds; logic currently does NOT differentiate per-player thresholds (extend if needed).
// - For 'presenze' trigger we use bonus.count as threshold; when total appearances >= count, we pay once.
// - For 'vittoria': condition true if buyer club (clubB) finishes 1st in its division (BBSL or MBL) that season.
// - For 'salvezza': buyer club in BBSL finishes NOT in bottom two (positions 7-8).
// - For 'promozione': buyer club in MBL finishes in top two (positions 1-2).
// Future extension: add retroactive detection if buyer changed division mid-season (not handled here — assumed stable within season).

import { addFinancialTransaction, saveData } from './model.js';

// Helper: calcola anno inizio stagione (ago-dic = anno corrente, gen-lug = anno precedente)
function getSeasonStartYear(date) {
  const d = date ? new Date(date) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth();
  return month >= 7 ? year : year - 1;
}

export function processOperationBonuses(data){
  if(!data) return;
  try {
    const matches = Object.values((data.meta && data.meta.matches)||{}).filter(Boolean);
    // Precompute standings per (compId, season)
    const standingsCache = new Map(); // key: compId::season -> { complete:boolean, table:[{clubId, pts, played, gf, ga}] }

    function buildKey(compId, season){ return compId+'::'+season; }

    function computeStandings(compId, season){
      const key = buildKey(compId, season);
      if(standingsCache.has(key)) return standingsCache.get(key);
      const rows = new Map();
      let complete = true;
      matches.forEach(m => {
        if(m.compId!==compId || m.season!==season) return;
        const hs = (m.homeScore!=null)? Number(m.homeScore): null;
        const as = (m.awayScore!=null)? Number(m.awayScore): null;
        if(hs==null || as==null) complete = false;
        if(!rows.has(m.homeClubId)) rows.set(m.homeClubId, { clubId:m.homeClubId, pts:0, played:0, gf:0, ga:0 });
        if(!rows.has(m.awayClubId)) rows.set(m.awayClubId, { clubId:m.awayClubId, pts:0, played:0, gf:0, ga:0 });
        if(hs!=null && as!=null){
          const home = rows.get(m.homeClubId); const away = rows.get(m.awayClubId);
          home.played++; away.played++;
          home.gf += hs; home.ga += as; away.gf += as; away.ga += hs;
          if(hs>as) home.pts += 3; else if(as>hs) away.pts += 3; else { home.pts +=1; away.pts +=1; }
        }
      });
      const table = Array.from(rows.values()).sort((a,b)=> b.pts===a.pts ? ( (b.gf-b.ga) - (a.gf-a.ga) ) : b.pts - a.pts );
      const value = { complete, table };
      standingsCache.set(key, value);
      return value;
    }

    function inferDivision(compId, season){
      if(compId==='cup_tbakery') return 'CUP_TBAKERY';
      const clubsSet = new Set();
      matches.forEach(m=>{ if(m.compId===compId && m.season===season){ clubsSet.add(m.homeClubId); clubsSet.add(m.awayClubId); } });
      const size = clubsSet.size;
      if(size===8) return 'BBSL';
      if(size===6) return 'MBL';
      if(size===16) return 'CUP';
      return null; // unknown
    }

    // New: count appearances across league + T-Bakery Cup competitions.
    function countAvotoAll(playerId, season){
      let count = 0;
      matches.forEach(m=>{
        if(m.season!==season) return;
        const div = inferDivision(m.compId, season);
        if(div!=='BBSL' && div!=='MBL' && div!=='CUP_TBAKERY') return; // skip other cups/supercups
        ['home','away'].forEach(side => {
          const lu = (m.lineups && m.lineups[side]) || { starters:[], bench:[] };
          const allSlots = [].concat(lu.starters||[], lu.bench||[]);
          allSlots.forEach(slot => { if(slot && slot.playerId===playerId && slot.aVoto) count++; });
        });
      });
      return count;
    }

    // Count performance metrics across allowed competitions (BBSL, MBL, T-Bakery Cup)
    function countPerformance(playerId, season){
      const events = (data.meta && data.meta.playerEvents && data.meta.playerEvents[playerId]) || [];
      const stats = { gol:0, assist:0, clean_sheet:0, reti_subite:0, ammonizioni:0, espulsioni:0, presenze_a_voto:0 };
      events.forEach(ev => {
        if(ev.season!==season) return;
        const div = inferDivision(ev.compId, season);
        if(div!=='BBSL' && div!=='MBL' && div!=='CUP_TBAKERY') return;
        // presence a voto
        if(ev.type==='presenza' && ev.aVoto) stats.presenze_a_voto++;
        if(ev.type==='gol') stats.gol++;
        if(ev.type==='assist') stats.assist++;
        if(ev.type==='clean_sheet') stats.clean_sheet++;
        if(ev.type==='reti_subite') stats.reti_subite += (ev.goalsConceded||1); // accumulate goals conceded events
        if(ev.type==='ammonizione') stats.ammonizioni++;
        if(ev.type==='espulsione') stats.espulsioni++;
      });
      return stats;
    }

    const existingTxIndex = new Map(); // key: clubId::opId::trigger::season
    (data.clubs||[]).forEach(club => {
      (club.transactions||[]).forEach(tx => {
        const meta = tx.meta||{};
        if(meta.type==='bonus_operazione'){
          const key = `${club.id}::${meta.opId}::${meta.trigger}::${meta.season}`;
          existingTxIndex.set(key, true);
        }
      });
    });

    let changed = false;    (data.marketOperations||[]).forEach(op => {
      if(!op || !Array.isArray(op.bonuses) || !op.bonuses.length) return;      const clubA = data.clubs.find(c=> c.id===op.clubA);
      const clubB = data.clubs.find(c=> c.id===op.clubB);
      if(!clubA || !clubB) return;
      const opSeason = op.date ? getSeasonStartYear(op.date) : null;
      const allPlayerIds = (op.players||[]).map(p=> p.playerId).filter(Boolean);

      op.bonuses.forEach(b => {
        if(!b || !b.trigger || !b.amountPerOccurrence) return;
        // Usa i playerIds specifici del bonus se definiti, altrimenti tutti i giocatori dell'operazione
        const playerIds = (Array.isArray(b.playerIds) && b.playerIds.length > 0) ? b.playerIds : allPlayerIds;
        b.paidOccurrences = Array.isArray(b.paidOccurrences)? b.paidOccurrences : [];
        const seasons = (b.seasons && b.seasons.length) ? b.seasons.slice() : (opSeason? [opSeason]: []);
        seasons.forEach(season => {
          if(season==null) return;
          if(b.paidOccurrences.includes(season)) return; // already paid
          const keySeller = `${clubA.id}::${op.id}::${b.trigger}::${season}`;
          if(existingTxIndex.has(keySeller)) { b.paidOccurrences.push(season); return; }

          let conditionMet = false;
          if(b.trigger==='presenze'){
            const threshold = Number(b.count)||Number(b.threshold)||0;
            if(threshold>0){
              let total=0; playerIds.forEach(pid => { total += countAvotoAll(pid, season); });
              if(total >= threshold) conditionMet = true;
            }
          } else if(['gol','assist','clean_sheet','reti_subite','ammonizioni','espulsioni'].includes(b.trigger)){
            const threshold = Number(b.count)||Number(b.threshold)||0;
            if(threshold>0){
              // Aggregate selected stat across involved players
              let total=0; playerIds.forEach(pid => {
                const st = countPerformance(pid, season);
                if(b.trigger==='gol') total+=st.gol;
                else if(b.trigger==='assist') total+=st.assist;
                else if(b.trigger==='clean_sheet') total+=st.clean_sheet;
                else if(b.trigger==='reti_subite') total+=st.reti_subite; // threshold may be interpreted as >= conceded
                else if(b.trigger==='ammonizioni') total+=st.ammonizioni;
                else if(b.trigger==='espulsioni') total+=st.espulsioni;
              });
              // For reti_subite bonuses it might be "<= threshold" instead; assume reaching or exceeding
              if(total >= threshold) conditionMet = true;
            }
          } else if(['salvezza','promozione','vittoria'].includes(b.trigger)){
            // Need league standings for buyer club (clubB)
            // We must find appropriate competition(s) for division where clubB participates
            // Iterate competitions by compId derived from matches that include clubB in that season
            const compIds = new Set();
            matches.forEach(m=>{ if(m.season===season && (m.homeClubId===clubB.id || m.awayClubId===clubB.id)) compIds.add(m.compId); });
            compIds.forEach(cid => {
              if(conditionMet) return;
              const division = inferDivision(cid, season);
              if(division==='CUP' || !division) return;
              const st = computeStandings(cid, season);
              if(!st.complete) return; // wait until complete
              const pos = st.table.findIndex(r=> r.clubId===clubB.id) + 1;
              if(pos<=0) return;
              if(b.trigger==='vittoria' && pos===1) conditionMet=true;
              else if(b.trigger==='salvezza' && division==='BBSL' && pos<=6) conditionMet=true;
              else if(b.trigger==='promozione' && division==='MBL' && pos<=2) conditionMet=true;
            });
          }

          if(conditionMet){
            const amount = Number(b.amountPerOccurrence)||0;
            if(amount>0){
              const playerLabel = playerIds.length===1 ? (data.players.find(p=> p.id===playerIds[0])?.name || playerIds[0]) : `${playerIds.length} giocatori`;
              addFinancialTransaction(data, clubA.id, { description:`Bonus ${playerLabel} da ${clubB.name}`, sign:'+', amount, meta:{ type:'bonus_operazione', trigger:b.trigger, season, opId: op.id, playerIds } });
              addFinancialTransaction(data, clubB.id, { description:`Bonus ${playerLabel} a ${clubA.name}`, sign:'-', amount, meta:{ type:'bonus_operazione', trigger:b.trigger, season, opId: op.id, playerIds } });
              changed = true;
              b.paidOccurrences.push(season);
            } else {
              b.paidOccurrences.push(season); // mark anyway to avoid loops
            }
          }
        });
      });
    });

    if(changed){ try { saveData(data); } catch(e){} }
  } catch(e){ console.warn('processOperationBonuses failed', e); }
}

export default { processOperationBonuses };
