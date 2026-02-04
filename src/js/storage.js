// Basic storage handling (load initial data, merge with localStorage, import/export)

// ============================================================================
// LZ-String compression library (inline per compatibilità mobile)
// Source: https://github.com/pieroxy/lz-string - MIT License
// ============================================================================
const LZString = (function() {
  var f = String.fromCharCode;
  var keyStrBase64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
  var keyStrUriSafe = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$";
  var baseReverseDic = {};

  function getBaseValue(alphabet, character) {
    if (!baseReverseDic[alphabet]) {
      baseReverseDic[alphabet] = {};
      for (var i = 0; i < alphabet.length; i++) {
        baseReverseDic[alphabet][alphabet.charAt(i)] = i;
      }
    }
    return baseReverseDic[alphabet][character];
  }

  var LZString = {
    compressToBase64: function(input) {
      if (input == null) return "";
      var res = LZString._compress(input, 6, function(a) { return keyStrBase64.charAt(a); });
      switch (res.length % 4) {
        default: case 0: return res;
        case 1: return res + "===";
        case 2: return res + "==";
        case 3: return res + "=";
      }
    },

    decompressFromBase64: function(input) {
      if (input == null) return "";
      if (input == "") return null;
      return LZString._decompress(input.length, 32, function(index) { return getBaseValue(keyStrBase64, input.charAt(index)); });
    },

    compressToUTF16: function(input) {
      if (input == null) return "";
      return LZString._compress(input, 15, function(a) { return f(a + 32); }) + " ";
    },

    decompressFromUTF16: function(compressed) {
      if (compressed == null) return "";
      if (compressed == "") return null;
      return LZString._decompress(compressed.length, 16384, function(index) { return compressed.charCodeAt(index) - 32; });
    },

    compress: function(uncompressed) {
      return LZString._compress(uncompressed, 16, function(a) { return f(a); });
    },

    _compress: function(uncompressed, bitsPerChar, getCharFromInt) {
      if (uncompressed == null) return "";
      var i, value,
        context_dictionary = {},
        context_dictionaryToCreate = {},
        context_c = "",
        context_wc = "",
        context_w = "",
        context_enlargeIn = 2,
        context_dictSize = 3,
        context_numBits = 2,
        context_data = [],
        context_data_val = 0,
        context_data_position = 0,
        ii;

      for (ii = 0; ii < uncompressed.length; ii += 1) {
        context_c = uncompressed.charAt(ii);
        if (!Object.prototype.hasOwnProperty.call(context_dictionary, context_c)) {
          context_dictionary[context_c] = context_dictSize++;
          context_dictionaryToCreate[context_c] = true;
        }
        context_wc = context_w + context_c;
        if (Object.prototype.hasOwnProperty.call(context_dictionary, context_wc)) {
          context_w = context_wc;
        } else {
          if (Object.prototype.hasOwnProperty.call(context_dictionaryToCreate, context_w)) {
            if (context_w.charCodeAt(0) < 256) {
              for (i = 0; i < context_numBits; i++) {
                context_data_val = (context_data_val << 1);
                if (context_data_position == bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else { context_data_position++; }
              }
              value = context_w.charCodeAt(0);
              for (i = 0; i < 8; i++) {
                context_data_val = (context_data_val << 1) | (value & 1);
                if (context_data_position == bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else { context_data_position++; }
                value = value >> 1;
              }
            } else {
              value = 1;
              for (i = 0; i < context_numBits; i++) {
                context_data_val = (context_data_val << 1) | value;
                if (context_data_position == bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else { context_data_position++; }
                value = 0;
              }
              value = context_w.charCodeAt(0);
              for (i = 0; i < 16; i++) {
                context_data_val = (context_data_val << 1) | (value & 1);
                if (context_data_position == bitsPerChar - 1) {
                  context_data_position = 0;
                  context_data.push(getCharFromInt(context_data_val));
                  context_data_val = 0;
                } else { context_data_position++; }
                value = value >> 1;
              }
            }
            context_enlargeIn--;
            if (context_enlargeIn == 0) {
              context_enlargeIn = Math.pow(2, context_numBits);
              context_numBits++;
            }
            delete context_dictionaryToCreate[context_w];
          } else {
            value = context_dictionary[context_w];
            for (i = 0; i < context_numBits; i++) {
              context_data_val = (context_data_val << 1) | (value & 1);
              if (context_data_position == bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else { context_data_position++; }
              value = value >> 1;
            }
          }
          context_enlargeIn--;
          if (context_enlargeIn == 0) {
            context_enlargeIn = Math.pow(2, context_numBits);
            context_numBits++;
          }
          context_dictionary[context_wc] = context_dictSize++;
          context_w = String(context_c);
        }
      }
      if (context_w !== "") {
        if (Object.prototype.hasOwnProperty.call(context_dictionaryToCreate, context_w)) {
          if (context_w.charCodeAt(0) < 256) {
            for (i = 0; i < context_numBits; i++) {
              context_data_val = (context_data_val << 1);
              if (context_data_position == bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else { context_data_position++; }
            }
            value = context_w.charCodeAt(0);
            for (i = 0; i < 8; i++) {
              context_data_val = (context_data_val << 1) | (value & 1);
              if (context_data_position == bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else { context_data_position++; }
              value = value >> 1;
            }
          } else {
            value = 1;
            for (i = 0; i < context_numBits; i++) {
              context_data_val = (context_data_val << 1) | value;
              if (context_data_position == bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else { context_data_position++; }
              value = 0;
            }
            value = context_w.charCodeAt(0);
            for (i = 0; i < 16; i++) {
              context_data_val = (context_data_val << 1) | (value & 1);
              if (context_data_position == bitsPerChar - 1) {
                context_data_position = 0;
                context_data.push(getCharFromInt(context_data_val));
                context_data_val = 0;
              } else { context_data_position++; }
              value = value >> 1;
            }
          }
          context_enlargeIn--;
          if (context_enlargeIn == 0) {
            context_enlargeIn = Math.pow(2, context_numBits);
            context_numBits++;
          }
          delete context_dictionaryToCreate[context_w];
        } else {
          value = context_dictionary[context_w];
          for (i = 0; i < context_numBits; i++) {
            context_data_val = (context_data_val << 1) | (value & 1);
            if (context_data_position == bitsPerChar - 1) {
              context_data_position = 0;
              context_data.push(getCharFromInt(context_data_val));
              context_data_val = 0;
            } else { context_data_position++; }
            value = value >> 1;
          }
        }
        context_enlargeIn--;
        if (context_enlargeIn == 0) {
          context_enlargeIn = Math.pow(2, context_numBits);
          context_numBits++;
        }
      }
      value = 2;
      for (i = 0; i < context_numBits; i++) {
        context_data_val = (context_data_val << 1) | (value & 1);
        if (context_data_position == bitsPerChar - 1) {
          context_data_position = 0;
          context_data.push(getCharFromInt(context_data_val));
          context_data_val = 0;
        } else { context_data_position++; }
        value = value >> 1;
      }
      while (true) {
        context_data_val = (context_data_val << 1);
        if (context_data_position == bitsPerChar - 1) {
          context_data.push(getCharFromInt(context_data_val));
          break;
        } else context_data_position++;
      }
      return context_data.join('');
    },

    decompress: function(compressed) {
      if (compressed == null) return "";
      if (compressed == "") return null;
      return LZString._decompress(compressed.length, 32768, function(index) { return compressed.charCodeAt(index); });
    },

    _decompress: function(length, resetValue, getNextValue) {
      var dictionary = [],
        next,
        enlargeIn = 4,
        dictSize = 4,
        numBits = 3,
        entry = "",
        result = [],
        i,
        w,
        bits, resb, maxpower, power,
        c,
        data = { val: getNextValue(0), position: resetValue, index: 1 };

      for (i = 0; i < 3; i += 1) { dictionary[i] = i; }
      bits = 0; maxpower = Math.pow(2, 2); power = 1;
      while (power != maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }
      switch (next = bits) {
        case 0:
          bits = 0; maxpower = Math.pow(2, 8); power = 1;
          while (power != maxpower) {
            resb = data.val & data.position;
            data.position >>= 1;
            if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); }
            bits |= (resb > 0 ? 1 : 0) * power;
            power <<= 1;
          }
          c = f(bits);
          break;
        case 1:
          bits = 0; maxpower = Math.pow(2, 16); power = 1;
          while (power != maxpower) {
            resb = data.val & data.position;
            data.position >>= 1;
            if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); }
            bits |= (resb > 0 ? 1 : 0) * power;
            power <<= 1;
          }
          c = f(bits);
          break;
        case 2:
          return "";
      }
      dictionary[3] = c;
      w = c;
      result.push(c);
      while (true) {
        if (data.index > length) return "";
        bits = 0; maxpower = Math.pow(2, numBits); power = 1;
        while (power != maxpower) {
          resb = data.val & data.position;
          data.position >>= 1;
          if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); }
          bits |= (resb > 0 ? 1 : 0) * power;
          power <<= 1;
        }
        switch (c = bits) {
          case 0:
            bits = 0; maxpower = Math.pow(2, 8); power = 1;
            while (power != maxpower) {
              resb = data.val & data.position;
              data.position >>= 1;
              if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); }
              bits |= (resb > 0 ? 1 : 0) * power;
              power <<= 1;
            }
            dictionary[dictSize++] = f(bits);
            c = dictSize - 1;
            enlargeIn--;
            break;
          case 1:
            bits = 0; maxpower = Math.pow(2, 16); power = 1;
            while (power != maxpower) {
              resb = data.val & data.position;
              data.position >>= 1;
              if (data.position == 0) { data.position = resetValue; data.val = getNextValue(data.index++); }
              bits |= (resb > 0 ? 1 : 0) * power;
              power <<= 1;
            }
            dictionary[dictSize++] = f(bits);
            c = dictSize - 1;
            enlargeIn--;
            break;
          case 2:
            return result.join('');
        }
        if (enlargeIn == 0) {
          enlargeIn = Math.pow(2, numBits);
          numBits++;
        }
        if (dictionary[c]) {
          entry = dictionary[c];
        } else {
          if (c === dictSize) { entry = w + w.charAt(0); }
          else { return null; }
        }
        result.push(entry);
        dictionary[dictSize++] = w + entry.charAt(0);
        enlargeIn--;
        if (enlargeIn == 0) {
          enlargeIn = Math.pow(2, numBits);
          numBits++;
        }
        w = entry;
      }
    }
  };
  return LZString;
})();

// ============================================================================
// IndexedDB Storage Layer - Nessun limite di 5MB come localStorage!
// ============================================================================
const IDB_NAME = 'BBSLDatabase';
const IDB_VERSION = 1;
const IDB_STORE = 'appData';
const IDB_KEY = 'mainData';

let _idbInstance = null;
let _idbReady = false;
let _idbFailed = false;

// Apre/crea il database IndexedDB
function openIDB() {
  return new Promise((resolve, reject) => {
    if (_idbFailed) { reject(new Error('IndexedDB non disponibile')); return; }
    if (_idbInstance && _idbReady) { resolve(_idbInstance); return; }
    
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      
      request.onerror = (e) => {
        console.warn('IndexedDB open error:', e);
        _idbFailed = true;
        reject(e);
      };
      
      request.onsuccess = (e) => {
        _idbInstance = e.target.result;
        _idbReady = true;
        resolve(_idbInstance);
      };
      
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
    } catch (e) {
      console.warn('IndexedDB not available:', e);
      _idbFailed = true;
      reject(e);
    }
  });
}

// Salva dati in IndexedDB (compresso con LZString per risparmiare spazio)
async function idbSave(data) {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      // Comprimi i dati per risparmiare spazio
      const compressed = LZString.compressToUTF16(JSON.stringify(data));
      const request = store.put(compressed, IDB_KEY);
      request.onsuccess = () => resolve(true);
      request.onerror = (e) => reject(e);
    });
  } catch (e) {
    console.warn('idbSave failed:', e);
    throw e;
  }
}

// Carica dati da IndexedDB
async function idbLoad() {
  try {
    const db = await openIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const request = store.get(IDB_KEY);
      request.onsuccess = (e) => {
        const result = e.target.result;
        if (!result) { resolve(null); return; }
        try {
          // Decomprime i dati
          const decompressed = LZString.decompressFromUTF16(result);
          if (decompressed) {
            resolve(JSON.parse(decompressed));
          } else {
            // Potrebbe essere JSON non compresso (dati migrati da localStorage)
            resolve(typeof result === 'string' ? JSON.parse(result) : result);
          }
        } catch (parseErr) {
          console.warn('idbLoad parse error:', parseErr);
          resolve(null);
        }
      };
      request.onerror = (e) => reject(e);
    });
  } catch (e) {
    console.warn('idbLoad failed:', e);
    return null;
  }
}

// Controlla se IndexedDB è disponibile e funzionante
async function isIDBAvailable() {
  if (_idbFailed) return false;
  if (_idbReady) return true;
  try {
    await openIDB();
    return true;
  } catch (e) {
    return false;
  }
}

// Migra dati da localStorage a IndexedDB (una tantum)
async function migrateToIDB() {
  try {
    // Controlla se ci sono dati in localStorage
    const lsData = localStorage.getItem(STORAGE_KEY);
    if (!lsData) return false;
    
    // Controlla se IndexedDB è già popolato
    const idbData = await idbLoad();
    if (idbData && idbData.meta) {
      // IndexedDB già ha dati, non sovrascrivere
      // Ma pulisci localStorage per liberare spazio
      try { localStorage.removeItem(STORAGE_KEY); } catch(_){}
      console.log('[storage] IndexedDB già popolato, localStorage pulito');
      return false;
    }
    
    // Migra da localStorage a IndexedDB
    const parsed = JSON.parse(lsData);
    await idbSave(parsed);
    
    // Rimuovi da localStorage per liberare spazio
    try { localStorage.removeItem(STORAGE_KEY); } catch(_){}
    
    console.log('[storage] Migrazione localStorage -> IndexedDB completata!');
    return true;
  } catch (e) {
    console.warn('[storage] Migrazione a IndexedDB fallita:', e);
    return false;
  }
}

// ============================================================================
// Unified Storage API - usa IndexedDB se disponibile, altrimenti localStorage
// ============================================================================
async function storageGet() {
  // Prima prova IndexedDB
  if (await isIDBAvailable()) {
    const data = await idbLoad();
    if (data) return data;
  }
  // Fallback a localStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('storageGet localStorage failed:', e);
    return null;
  }
}

async function storageSet(data) {
  // Prima prova IndexedDB
  if (await isIDBAvailable()) {
    try {
      await idbSave(data);
      // Pulisci localStorage se esiste (libera spazio)
      try { 
        if (localStorage.getItem(STORAGE_KEY)) {
          localStorage.removeItem(STORAGE_KEY); 
        }
      } catch(_){}
      return true;
    } catch (e) {
      console.warn('storageSet IDB failed, trying localStorage:', e);
    }
  }
  // Fallback a localStorage
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    console.warn('storageSet localStorage failed:', e);
    throw new Error('Impossibile salvare: spazio esaurito. Prova a esportare un backup .bbsl e reimportarlo.');
  }
}

// Versione sincrona per compatibilità con codice esistente (usa cache)
let _cachedData = null;

function storageGetSync() {
  if (_cachedData) return _cachedData;
  // Fallback sincrono a localStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function storageSetSync(data) {
  _cachedData = data;
  // Avvia salvataggio asincrono in background
  storageSet(data).catch(e => console.warn('Background save failed:', e));
}

// Basic storage handling (load initial data, merge with localStorage, import/export)

const STORAGE_KEY = 'bbslData';

const defaultData = {
  meta: { version: 1, createdAt: new Date().toISOString() },
  rolesOrder: ["POR","DC","B","DD","DS","E","M","C","T","W","A","PC"],
  players: [],
  clubs: [],
  divisions: [
    { id: 'div_a', name: 'Bar Birsa Super League', code: 'A', seasonBase: 400, winterBase: 150, wageCap: 110, rosterMax: 30, porMax: 4, prizes: [150,80,70,60,50,40,30,30] },
    { id: 'div_b', name: 'Mamo’s B League', code: 'B', seasonBase: 300, winterBase: 100, wageCap: 110, rosterMax: 30, porMax: 4, prizes: [50,40,30,20,10,0] }
  ],
  competitions: [
    { id: 'cup_tbakery', name: 'T-Bakery Cup', type: 'cup', prize: 50 },
    { id: 'sup_olympus', name: 'Olympus Supercup', type: 'supercup', prize: 30 }
  ],
  // historical market operations (transfers, loans, swaps)
  marketOperations: [],
  seasons: [],
  transactions: [],
  trophies: [],
  config: { wageCap: 110 }
};

// --- Persistence helpers (missing before) -----------------------------------
// Batch control to coalesce many writes into a single storage setItem
let __batchDepth = 0;

export function runBatched(data, fn){
  __batchDepth++;
  try {
    const res = fn && fn();
    return res;
  } finally {
    __batchDepth--;
    if(__batchDepth<=0){
      __batchDepth = 0;
      // Usa il nuovo layer di storage (IndexedDB + fallback localStorage)
      _cachedData = data;
      storageSet(data).catch(e => console.warn('runBatched: save failed', e));
    }
  }
}

// Save the entire app data into storage and notify listeners.
export async function saveData(data) {
  try {
    if(__batchDepth>0) return true; // defer until batch ends
    _cachedData = data;
    await storageSet(data);
  } catch (e) {
    console.warn('saveData: unable to persist', e);
  }
  return true;
}

// Download the given data as a JSON file (pretty printed).
export async function exportData(data) {
  try {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = new Date().toISOString().slice(0,10);
    a.download = `bbsl-data-${ts}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch(_){} }, 0);
  } catch (e) {
    console.error('exportData failed', e);
    throw e;
  }
}

// Import a JSON file/blob/string, compact it, and persist it. Returns parsed data object.
export async function importData(fileOrText) {
  let text;
  if (typeof fileOrText === 'string') {
    text = fileOrText;
  } else if (fileOrText && typeof fileOrText.text === 'function') {
    text = await fileOrText.text();
  } else if (fileOrText instanceof Blob) {
    text = await fileOrText.text();
  } else {
    throw new Error('Input non valido per importData');
  }

  const parsed = JSON.parse(text);

  // Ensure meta and mark as post-import so initData can take the light path on first load.
  try {
    parsed.meta = parsed.meta || {};
    parsed.meta.postImport = true;
  } catch (_) {}

  // Try to compact/migrate in memory BEFORE saving to reduce size.
  try {
    migrateAndCompact(parsed);
  } catch (e) {
    console.warn('importData: migrateAndCompact failed, proceeding with raw data', e);
  }

  // Salva usando il nuovo layer (IndexedDB + fallback localStorage)
  try {
    _cachedData = parsed;
    await storageSet(parsed);
  } catch (e) {
    console.warn('importData: storageSet failed', e);
    throw new Error('Impossibile salvare il file: ' + (e.message || 'errore sconosciuto'));
  }

  // Do not dispatch bbslDataUpdated here to avoid reload storms across open tabs
  return parsed;
}

// Reset local data to a fresh default dataset.
export async function resetToDefault() {
  const fresh = (typeof structuredClone === 'function')
    ? structuredClone({ ...defaultData, meta: { ...(defaultData.meta||{}), createdAt: new Date().toISOString() } })
    : JSON.parse(JSON.stringify({ ...defaultData, meta: { ...(defaultData.meta||{}), createdAt: new Date().toISOString() } }));
  try { 
    _cachedData = fresh;
    await storageSet(fresh); 
  } catch (e) { console.warn('resetToDefault: storageSet failed', e); }
  try { window.dispatchEvent(new Event('bbslDataUpdated')); } catch (_) {}
  return fresh;
}

export async function initData() {
  // Tenta migrazione da localStorage a IndexedDB (una tantum)
  try { await migrateToIDB(); } catch(e) { console.warn('migrateToIDB failed:', e); }
  
  // Carica dati dal nuovo layer (IndexedDB con fallback localStorage)
  let data = await storageGet();
  
  if (!data) {
    // Nessun dato salvato, usa default
    data = structuredClone ? structuredClone(defaultData) : JSON.parse(JSON.stringify(defaultData));
    await saveData(data);
  }
  
  // Aggiorna cache
  _cachedData = data;
  
  // If a fresh import just occurred, skip heavy migrations here to keep first page load responsive.
  const postImport = !!(data && data.meta && data.meta.postImport);
  if(!postImport){
    // Piccola migrazione: porta eventuali dataset legacy alla versione compatta v2
    try { migrateAndCompact(data); } catch(e){ console.warn('migrateAndCompact failed in initData', e); }
    // Batch all heavy init/migration work into a single write for speed
    runBatched(data, () => {
      // Ensure event log container exists
      try { ensurePlayerEventLog(data); } catch(e){}
      // One-off backfill: importa eventi esistenti (aste confermate, mercato, history) nel log permanente
      try { backfillPlayerEventLog(data); } catch(e){}
      // V2: backfill eventi 'contract' (contratti iniziali e promozioni) per il popup contratti
      try { backfillContractEventsV2(data); } catch(e){ console.error('backfillContractEventsV2 failed:', e); }
      // Backfill per operazioni trasferimento_originalita: aggiunge snapshot/contract per Club A cedente
      try { 
        console.log('[initData] Calling backfillOriginalityTransferEvents...');
        const count = backfillOriginalityTransferEvents(data); 
        console.log('[initData] backfillOriginalityTransferEvents returned:', count);
      } catch(e){ console.error('backfillOriginalityTransferEvents failed:', e); }
      migrateInlineLogosToStaticRefs(data);
      // Ensure we have a canonicalMap (dupId -> origId) computed from roster data (generate only if missing)
      try {
        if(!data.meta || !data.meta.canonicalMap || !Object.keys(data.meta.canonicalMap).length){
          buildAndPersistCanonicalMap(data);
        }
      } catch (err) {
        console.warn('Errore durante la costruzione della canonicalMap', err);
      }
      // Generate player events only if not already generated (avoid heavy work every load)
      try {
        if(!data.meta || !data.meta.playerEventsGeneratedAt){
          migratePlayerEvents(data);
        }
      } catch (err) {
        console.warn('Errore durante la migrazione degli eventi giocatore', err);
      }
      // Migrazione struttura bonus legacy -> nuova (trigger, amountPerOccurrence, seasons[]...)
      try { migrateBonuses(data); } catch(e){ console.warn('Migrazione bonus fallita', e); }
    });
  } else {
    // Lightweight quick path: only normalize logo refs; avoid writes
    try { migrateInlineLogosToStaticRefs(data); } catch(e){}
  }
  try { const mod = await import('./model.js'); if (mod.syncAllClubBudgets) mod.syncAllClubBudgets(data); } catch(e) {}
  return data;
}

// --- Migrazione/compattazione dataset pesante --------------------------------
// Porta i dataset legacy alla versione 2 alleggerendo meta.playerEventLog / meta.playerEvents
// e rimuovendo indici derivabili. Limita lo storico per stare dentro i limiti di Safari.
const MAX_EVENTS_PER_PLAYER = 40; // limite piu' aggressivo per log per-giocatore

export function migrateAndCompact(data){
  if(!data) return data;
  data.meta = data.meta || {};
  const curVer = Number(data.meta.version||1);
  // Applica solo a versioni "vecchie" (1 o mancanti)
  if(curVer >= 2) return data;

  const meta = data.meta;

  // 1) Compatta eventuale meta.playerEventLog (schema per-player permanente)
  if(meta.playerEventLog && typeof meta.playerEventLog === 'object'){
    Object.keys(meta.playerEventLog).forEach(pid => {
      const list = Array.isArray(meta.playerEventLog[pid]) ? meta.playerEventLog[pid] : [];
      if(!list.length) return;
      const norm = list.slice().sort((a,b)=>{
        const da = Date.parse(a.date || a.createdAt || 0) || 0;
        const db = Date.parse(b.date || b.createdAt || 0) || 0;
        return db - da;
      });
      meta.playerEventLog[pid] = norm.slice(0, MAX_EVENTS_PER_PLAYER);
    });
  }

  // 2) Compatta eventuale meta.playerEvents legacy (se ancora presente)
  if(meta.playerEvents && typeof meta.playerEvents === 'object'){
    Object.keys(meta.playerEvents).forEach(pid => {
      const list = Array.isArray(meta.playerEvents[pid]) ? meta.playerEvents[pid] : [];
      if(!list.length) return;
      const norm = list.slice().sort((a,b)=>{
        const da = Date.parse(a.date || a.createdAt || 0) || 0;
        const db = Date.parse(b.date || b.createdAt || 0) || 0;
        return db - da;
      });
      meta.playerEvents[pid] = norm.slice(0, MAX_EVENTS_PER_PLAYER);
    });
  }

  // 3) Rimuovi/azzera indici derivabili troppo pesanti o ridondanti
  try {
    if(meta.canonicalMap) delete meta.canonicalMap;
    if(meta.canonicalMapGeneratedAt) delete meta.canonicalMapGeneratedAt;
    // playerEvents e playerEventsGeneratedAt sono completamente rigenerabili da "Ottimizza"
    if(meta.playerEvents) delete meta.playerEvents;
    if(meta.playerEventsGeneratedAt) delete meta.playerEventsGeneratedAt;
  } catch(_){ }

  // 4) Marca come versione 2 compatta
  meta.version = 2;

  // Persisti il dataset compatto
  try { saveData(data); } catch(e){ console.warn('migrateAndCompact: saveData failed', e); }
  return data;
}

// Azione esplicita dal pulsante "Ottimizza dopo import":
// - rilegge i dati correnti
// - applica migrateAndCompact
// - ricostruisce indici/log derivabili
export async function optimizeAfterImport(currentData){
  let data = currentData;
  // Se non passato, prova a caricare dal nuovo layer di storage
  if(!data){
    try {
      data = await storageGet();
    } catch(_){ }
  }
  if(!data) return null;

  // Applica migrazione/compattazione
  migrateAndCompact(data);

  // Ricostruisci indici pesanti (canonicalMap, eventi giocatore, bonus...) in batch
  runBatched(data, () => {
    try { ensurePlayerEventLog(data); } catch(e){}
    try { backfillPlayerEventLog(data); } catch(e){}
    try { backfillContractEventsV2(data); } catch(e){}
    try { 
      console.log('[optimizeImportedData] Calling backfillOriginalityTransferEvents...');
      backfillOriginalityTransferEvents(data); 
    } catch(e){ console.error('backfillOriginalityTransferEvents in optimizeImportedData failed:', e); }
    try { migrateInlineLogosToStaticRefs(data); } catch(e){}
    try { migratePlayerEvents(data); } catch(e){}
    try { migrateBonuses(data); } catch(e){}
    // Dopo ottimizzazione, esci dalla modalita' post-import
    try { if(data.meta) data.meta.postImport = false; } catch(e){}
  });

  // Aggiorna eventualmente i budget club
  try {
    const mod = await import('./model.js');
    if(mod && typeof mod.syncAllClubBudgets === 'function') mod.syncAllClubBudgets(data);
  } catch(_){ }

  return data;
}

// --- Canonical map helpers -------------------------------------------------
function normalizePlayerName(name) {
  if (!name) return '';
  try {
    // remove diacritics, normalize whitespace and lowercase
    return name.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
  } catch (e) {
    return name.replace(/\s+/g, ' ').trim().toLowerCase();
  }
}

function rosterEntryTimestamp(r) {
  if (!r) return Infinity;
  // common fields observed: signedAt, addedAt, ts, timestamp
  const candidates = [r.signedAt, r.addedAt, r.ts, r.timestamp, r.addedOn];
  for (const c of candidates) {
    if (!c) continue;
    const t = Date.parse(c);
    if (!isNaN(t)) return t;
    const n = Number(c);
    if (!isNaN(n)) return n;
  }
  return Infinity;
}

function buildAndPersistCanonicalMap(data) {
  if (!data) return;
  data.meta = data.meta || {};

  const players = Array.isArray(data.players) ? data.players : [];
  const clubs = Array.isArray(data.clubs) ? data.clubs : [];
  const prevMap = (data.meta && data.meta.canonicalMap) ? { ...data.meta.canonicalMap } : {};

  // collect per-player metadata
  const metaByPid = Object.create(null);
  players.forEach(p => { metaByPid[p.id] = { id: p.id, name: p.name, normName: normalizePlayerName(p.name), earliestRosterTs: Infinity, hasOriginalFlag: false }; });

  // scan rosters to populate earliest timestamp and original flag
  clubs.forEach(c => {
    (c.roster || []).forEach(r => {
      if (!r || !r.playerId) return;
      const pid = r.playerId;
      if (!metaByPid[pid]) metaByPid[pid] = { id: pid, name: '', normName: '', earliestRosterTs: Infinity, hasOriginalFlag: false };
      const ts = rosterEntryTimestamp(r);
      if (ts < (metaByPid[pid].earliestRosterTs || Infinity)) metaByPid[pid].earliestRosterTs = ts;
      if (r.original) metaByPid[pid].hasOriginalFlag = true;
    });
  });

  // group by normalized name
  const groups = Object.create(null);
  Object.values(metaByPid).forEach(m => {
    const key = m.normName || '';
    (groups[key] = groups[key] || []).push(m);
  });

  const canonicalMap = Object.create(null);

  Object.keys(groups).forEach(k => {
    const group = groups[k];
    if (!group || group.length === 0) return;
    // STICKY canonical: if a previous canonical existed for this name-group, keep it if still present
    let canonical = null;
    try {
      const groupIds = new Set(group.map(g=> g.id));
      // count previous canonical targets among this group
      const counts = new Map();
      group.forEach(m => {
        const c = prevMap[m.id] || null;
        if(c && groupIds.has(c)) counts.set(c, (counts.get(c)||0)+1);
        // also consider self-canonicalization (prevMap[id]===id)
        else if(prevMap[m.id] === m.id && groupIds.has(m.id)) counts.set(m.id, (counts.get(m.id)||0)+1);
      });
      if(counts.size){
        let best = null; let bestCnt = -1;
        counts.forEach((v,key)=>{ if(v>bestCnt){ bestCnt=v; best=key; } });
        canonical = group.find(g=> g.id===best) || null;
      }
    } catch(_){ /* ignore sticky failure */ }
    // If no sticky match, choose canonical: prefer players with original flag (earliest among them), else earliest roster ts, else first
    if(!canonical){
      const originals = group.filter(g => g.hasOriginalFlag);
      if (originals.length > 0) {
        originals.sort((a,b) => (a.earliestRosterTs || Infinity) - (b.earliestRosterTs || Infinity));
        canonical = originals[0];
      } else {
        const withTs = group.filter(g => isFinite(g.earliestRosterTs));
        if (withTs.length > 0) {
          withTs.sort((a,b) => (a.earliestRosterTs || Infinity) - (b.earliestRosterTs || Infinity));
          canonical = withTs[0];
        } else {
          canonical = group[0];
        }
      }
    }
    if (!canonical || !canonical.id) return;
    group.forEach(g => {
      if (!g || !g.id) return;
      canonicalMap[g.id] = canonical.id;
    });
  });

  data.meta.canonicalMap = canonicalMap;
  data.meta.canonicalMapGeneratedAt = new Date().toISOString();
  // persist so other pages/readers will pick it up
  try { saveData(data); } catch (e) { console.warn('Could not save data after canonicalMap generation', e); }
}

// Expose utilities for manual repair/migration
export function rebuildCanonicalMap(data) {
  try { buildAndPersistCanonicalMap(data); return data.meta && data.meta.canonicalMap ? data.meta.canonicalMap : {}; }
  catch(e){ console.warn('rebuildCanonicalMap error', e); return {}; }
}

// Utility: ricalcola originalità e poi rigenera mappa canonica (per manutenzione dati)
export function repairOriginalityAndCanonical(data){
  try {
    // lazy import per evitare dipendenze circolari forti
    return import('./model.js').then(mod => {
      try { if(mod && typeof mod.recomputeOriginality==='function') mod.recomputeOriginality(data); } catch(_){ }
      try { rebuildCanonicalMap(data); } catch(_){ }
      return true;
    }).catch(()=>false);
  } catch(_){ return false; }
}

// ----------------------------------------------------------------------------
// Permanent per-player event log (ORIG and DUP) with soft-delete and selection
// Schema: data.meta.playerEventLog = { [playerId]: [{ id, type, date, clubId, divisionId, phase, year, source, price, wage, contractYears?, endSeason?, selected, deleted, createdAt, updatedAt }] }
// ----------------------------------------------------------------------------
export function ensurePlayerEventLog(data){
  if(!data) return;
  data.meta = data.meta || {};
  if(!data.meta.playerEventLog) data.meta.playerEventLog = {};
  return data.meta.playerEventLog;
}

function generateEventId(prefix='ev'){
  return `${prefix}_` + Math.random().toString(36).slice(2,10);
}

export function appendPlayerLogEvent(data, playerId, ev){
  ensurePlayerEventLog(data);
  if(!playerId || !ev) return null;
  const list = data.meta.playerEventLog[playerId] = data.meta.playerEventLog[playerId] || [];
  // Normalize fields
  const now = new Date().toISOString();
  // Normalize optional contract fields
  const normContractYears = (ev.contractYears!=null && !isNaN(Number(ev.contractYears))) ? Number(ev.contractYears) : null;
  const normEndSeason = (()=>{
    if(ev.endSeason==null) return null;
    const n = Number(ev.endSeason);
    return isNaN(n) ? ev.endSeason : n; // accept either number or string, prefer number when parseable
  })();
  const record = {
    id: ev.id || generateEventId('pev'),
    type: ev.type || 'event',
    date: ev.date || null,
    clubId: ev.clubId || null,
    divisionId: ev.divisionId || null,
    phase: ev.phase || null,
    year: ev.year || null,
    source: ev.source || null,
    price: (ev.price!=null ? Number(ev.price) : (ev.amount!=null? Number(ev.amount): null)),
    wage: (ev.wage!=null ? Number(ev.wage) : null),
    contractYears: normContractYears,
    endSeason: normEndSeason,
    selected: (ev.selected==null ? true : !!ev.selected),
    // Persist manual override flag when provided so UI can honor deselection over defaults
    pinned: (ev.pinned===true ? true : (ev.pinned===false ? false : undefined)),
    deleted: !!ev.deleted,
    createdAt: now,
    updatedAt: now
  };
  // De-dup by explicit id if found
  const idx = list.findIndex(x=> x && x.id === record.id);
  if(idx !== -1){
    // Update minimal fields, preserve createdAt
    const prev = list[idx];
    list[idx] = { ...prev, ...record, createdAt: prev.createdAt || record.createdAt, updatedAt: now };
  } else {
    // Try to detect duplicates by fingerprint (type+clubId+date+price+wage)
    const fp = `${record.type}::${record.clubId||''}::${record.date||''}::${record.price!=null?record.price:''}::${record.wage!=null?record.wage:''}`;
    const dup = list.find(x=> `${x.type}::${x.clubId||''}::${x.date||''}::${x.price!=null?x.price:''}::${x.wage!=null?x.wage:''}` === fp);
    if(dup){
      // Merge into dup (keep its id)
      dup.updatedAt = now;
      if(record.source) dup.source = record.source;
      if(record.divisionId) dup.divisionId = record.divisionId;
      if(record.phase) dup.phase = record.phase;
      if(record.year!=null) dup.year = record.year;
      if(record.price!=null) dup.price = record.price;
      if(record.wage!=null) dup.wage = record.wage;
      if(record.contractYears!=null) dup.contractYears = record.contractYears;
      if(record.endSeason!=null || record.endSeason===0) dup.endSeason = record.endSeason;
      if(record.date && (!dup.date || record.date !== dup.date)) dup.date = record.date;
      if(record.clubId && (!dup.clubId || record.clubId !== dup.clubId)) dup.clubId = record.clubId;
      if(record.selected!=null) dup.selected = !!record.selected;
      if(ev.pinned===true || ev.pinned===false) dup.pinned = ev.pinned;
      if(record.deleted===true) dup.deleted = true;
    } else {
      list.push(record);
    }
  }
  // Avoid saving on every single event; callers can batch writes via runBatched
  try { if(__batchDepth===0) saveData(data); } catch(e){}
  return record;
}

export function updatePlayerLogEvent(data, playerId, eventId, patch){
  ensurePlayerEventLog(data);
  const list = data.meta.playerEventLog[playerId] || [];
  const idx = list.findIndex(x=> x && x.id === eventId);
  if(idx === -1) return false;
  const now = new Date().toISOString();
  list[idx] = { ...list[idx], ...(patch||{}), updatedAt: now };
  try { if(__batchDepth===0) saveData(data); } catch(e){}
  return true;
}

export function getPlayerLogForGroup(data, playerId){
  ensurePlayerEventLog(data);
  if(!playerId) return [];
  // group by normalized name: collect all players with same normalized name
  const cur = (data.players||[]).find(p=> p.id===playerId);
  const norm = cur && cur.name ? normalizePlayerName(cur.name) : null;
  const ids = norm ? (data.players||[]).filter(p=> p && p.name && normalizePlayerName(p.name)===norm).map(p=> p.id) : [playerId];
  const arr = [];
  ids.forEach(id => {
    const list = data.meta.playerEventLog[id] || [];
    list.forEach(ev => arr.push({ ...ev, _playerId: id }));
  });
  // sort by date desc
  arr.sort((a,b)=>{
    const ta = a.date? Date.parse(a.date):0;
    const tb = b.date? Date.parse(b.date):0;
    return tb - ta;
  });
  return arr;
}

// Batch log from auction confirmation snapshot (include ORIG and DUP as requested)
export function logAuctionSnapshot(data, { divisionId, phase, year, confirmedAt, snapshot }){
  if(!data || !snapshot || !snapshot.clubs) return 0;
  let count=0;
  runBatched(data, () => {
    Object.entries(snapshot.clubs).forEach(([clubId, arr])=>{
    if(!Array.isArray(arr)) return;
    arr.forEach(it=>{
      if(!it || !it.playerId) return;
      appendPlayerLogEvent(data, it.playerId, {
        id: `snap_${divisionId}::${phase}::${year}_${clubId}_${it.playerId}`,
        type: 'snapshot',
        date: confirmedAt || (data.meta?.auctionDates?.[`${divisionId}::${phase}::${year}`] || null),
        clubId,
        divisionId,
        phase,
        year,
        source: 'auction',
        price: (it.purchasePrice!=null? it.purchasePrice : null),
        wage: (it.wage!=null? it.wage : null),
        selected: true
      });
          // Log anche un evento di tipo 'contract' per controllo della tabella Contratti (se noto lo stipendio)
          appendPlayerLogEvent(data, it.playerId, {
            id: `snapc_${divisionId}::${phase}::${year}_${clubId}_${it.playerId}`,
            type: 'contract',
            date: confirmedAt || (data.meta?.auctionDates?.[`${divisionId}::${phase}::${year}`] || null),
            clubId,
            divisionId,
            phase,
            year,
            source: 'auction',
            wage: (it.wage!=null? it.wage : null),
            contractYears: (it.contractYears!=null? it.contractYears : null),
            endSeason: (it.endSeason!=null? it.endSeason : null),
            startSeason: (it.startSeason!=null? it.startSeason : null),
            selected: true
          });
        count++;
      });
    });
  });
  return count;
}

// Log events from a market operation (join/loan/renew/leave)
export function logMarketOperation(data, op){
  if(!data || !op) return 0;
  let count=0;
  const date = op.date || new Date().toISOString().slice(0,10);
  runBatched(data, () => {
    switch(op.type){
    case 'trasferimento': {
      if(!Array.isArray(op.players) || !op.clubB) break;
      const clubId = op.clubB;
      (op.players||[]).forEach(px=>{
        const pid = px.playerId; if(!pid) return;
        appendPlayerLogEvent(data, pid, {
          id: `op_${op.id||'x'}_join_${pid}_${clubId}`,
          type: 'transfer_join',
          date,
          clubId,
          source: 'market',
          price: op.price!=null ? op.price : null,
          selected: true
        }); count++;
        // Aggiungi anche evento 'contract' per il nuovo club (anche se eredita contratto, è comunque un nuovo contratto per il club)
        // Recupera wage/contractYears dalla decisione contrattuale se disponibile, altrimenti dal roster entry
        const decision = px.contract || px.contractDecision || {};
        // Cerca l'entry nel roster del club acquirente per recuperare i dati del contratto
        let rosterEntry = null;
        try {
          const buyerClub = (data.clubs||[]).find(c=> c.id===clubId);
          if(buyerClub && buyerClub.roster) rosterEntry = buyerClub.roster.find(r=> r.playerId===pid);
        } catch(_){}
        const wage = decision.wage != null ? decision.wage : (rosterEntry && rosterEntry.wage != null ? rosterEntry.wage : null);
        const contractYears = decision.years != null ? decision.years : (decision.contractYears != null ? decision.contractYears : (rosterEntry && rosterEntry.contractYears != null ? rosterEntry.contractYears : null));
        const endSeason = decision.endSeason != null ? decision.endSeason : (rosterEntry && rosterEntry.endSeason != null ? rosterEntry.endSeason : null);
        appendPlayerLogEvent(data, pid, {
          id: `opc_${op.id||'x'}_joinc_${pid}_${clubId}`,
          type: 'contract',
          date,
          clubId,
          source: 'market',
          wage,
          contractYears,
          endSeason,
          selected: true
        }); count++;
      });
      break;
    }
    case 'prestito':
    case 'prestito_diritto':
    case 'prestito_obbligo': {
      if(!Array.isArray(op.players) || !op.clubB) break;
      const clubId = op.clubB;
      (op.players||[]).forEach(px=>{
        const pid = px.playerId; if(!pid) return;
        appendPlayerLogEvent(data, pid, {
          id: `op_${op.id||'x'}_loan_${pid}_${clubId}`,
          type: 'loan',
          date,
          clubId,
          source: 'market',
          price: op.price!=null ? op.price : null,
          selected: true
        }); count++;
        // Log planned return if loanEndSeason and clubA exists
        if(op.loanEndSeason && op.clubA){
          const retDate = (op.loanEndSeason+1) + '-06-30';
          appendPlayerLogEvent(data, pid, {
            id: `op_${op.id||'x'}_loanret_${pid}_${op.clubA}`,
            type: 'loan_return',
            date: retDate,
            clubId: op.clubA,
            source: 'market',
            selected: true
          }); count++;
        }
        // Log redeem (riscatto) if present for this player
        if(Array.isArray(op.redeemedPlayers)){
          const rec = op.redeemedPlayers.find(r=> r && (r.playerId===pid));
          if(rec){
            const d = rec.at || rec.date || date;
            appendPlayerLogEvent(data, pid, {
              id: `op_${op.id||'x'}_redeem_${pid}_${clubId}`,
              type: 'redeem',
              date: d,
              clubId,
              source: 'market',
              price: (rec.price!=null? rec.price: (op.redeemPrice!=null? op.redeemPrice: null)),
              selected: true
            }); count++;
          }
        }
      });
      break;
    }
    case 'scambio':
    case 'scambio_conguaglio': {
      if(!Array.isArray(op.players)) break;
      // Each player will join the other club depending on where they were
      (op.players||[]).forEach(px=>{
        const pid = px.playerId; if(!pid) return;
        // We don't know direction reliably here; log a generic transfer join to clubB if exists else clubA
        const clubId = op.clubB || op.clubA;
        appendPlayerLogEvent(data, pid, { id: `op_${op.id||'x'}_swapjoin_${pid}_${clubId}`, type:'transfer_join', date, clubId, source:'market', price: op.price!=null? op.price: null, selected:true }); count++;
      });
      break;
    }
    case 'rinnovo': {
      if(!Array.isArray(op.players) || op.players.length!==1 || !op.clubA) break;
      const pid = op.players[0].playerId; if(!pid) break;
      appendPlayerLogEvent(data, pid, { id:`op_${op.id||'x'}_renew_${pid}_${op.clubA}`, type:'renew', date, clubId: op.clubA, source:'market', wage: (op.rinnovo && op.rinnovo.wage!=null? op.rinnovo.wage: null), selected:true }); count++;
      break;
    }
    case 'lascia_serie_a': {
      if(!Array.isArray(op.players) || !op.clubA) break;
      (op.players||[]).forEach(px=> {
        const pid = px.playerId || px.id; if(!pid) return;
        appendPlayerLogEvent(data, pid, { id:`op_${op.id||'x'}_leave_${pid}_${op.clubA}`, type:'leave_league', date, clubId: op.clubA, source:'market', price: (op.price!=null? op.price: null), selected:true }); count++;
      });
      break;
    }
    case 'trasferimento_originalita': {
      // Trasferimento originalità: Club A (ORIG) cede originalità a Club B (DUP che diventa ORIG)
      if(!Array.isArray(op.players) || !op.clubA || !op.clubB) break;
      (op.players||[]).forEach(px=> {
        const pid = px.playerId || px.id; if(!pid) return;
        
        // IMPORTANTE: Se il Club A aveva l'originalità, devo assicurarmi che ci sia un evento
        // snapshot/contract nel log per quel club, altrimenti la carriera non mostra l'acquisizione originale
        if(op.backup && op.backup.players){
          const backupEntry = op.backup.players.find(p=> p.playerId === pid);
          if(backupEntry && backupEntry.preA){
            const preA = backupEntry.preA;
            // Genera una data di acquisizione originale dal signedAt del backup
            const origDate = preA.signedAt || null;
            const origPrice = preA.originalQuote || null;
            const origWage = preA.wage || null;
            
            // Aggiungi evento snapshot per Club A (l'acquisizione originale) se non esiste già
            const snapId = `origtx_${op.id||'x'}_snap_${pid}_${op.clubA}`;
            appendPlayerLogEvent(data, pid, {
              id: snapId,
              type: 'snapshot',
              date: origDate,
              clubId: op.clubA,
              source: 'originality_transfer_backfill',
              price: origPrice,
              wage: origWage,
              selected: true
            }); count++;
            
            // Aggiungi evento contract per Club A (il contratto originale)
            const contractId = `origtx_${op.id||'x'}_contract_${pid}_${op.clubA}`;
            appendPlayerLogEvent(data, pid, {
              id: contractId,
              type: 'contract',
              date: origDate,
              clubId: op.clubA,
              source: 'originality_transfer_backfill',
              wage: origWage,
              contractYears: preA.contractYears || null,
              startSeason: preA.startSeason || null,
              endSeason: preA.endSeason || null,
              selected: true
            }); count++;
          }
        }
        
        // Log evento lose_originality per Club A
        appendPlayerLogEvent(data, pid, {
          id: `op_${op.id||'x'}_loseor_${pid}_${op.clubA}`,
          type: 'lose_originality',
          date,
          clubId: op.clubA,
          source: 'market',
          price: op.price != null ? op.price : null,
          selected: true
        }); count++;
        // Log evento gain_originality per Club B
        appendPlayerLogEvent(data, pid, {
          id: `op_${op.id||'x'}_gainor_${pid}_${op.clubB}`,
          type: 'gain_originality',
          date,
          clubId: op.clubB,
          source: 'market',
          price: op.price != null ? op.price : null,
          selected: true
        }); count++;
        
        // IMPORTANTE: Log evento contract per Club B (il nuovo ORIG)
        // Prendi i dati del contratto dal roster attuale di Club B
        const clubBObj = (data.clubs||[]).find(c => c.id === op.clubB);
        const rosterEntryB = clubBObj?.roster?.find(r => r.playerId === pid);
        if(rosterEntryB){
          appendPlayerLogEvent(data, pid, {
            id: `op_${op.id||'x'}_contract_${pid}_${op.clubB}`,
            type: 'contract',
            date,
            clubId: op.clubB,
            source: 'originality_transfer',
            wage: rosterEntryB.wage || null,
            contractYears: rosterEntryB.contractYears || null,
            startSeason: rosterEntryB.startSeason || null,
            endSeason: rosterEntryB.endSeason || null,
            selected: true
          }); count++;
        }
      });
      break;
    }
    }
  });
  return count;
}

// Backfill: importa eventi già esistenti in app nel log permanente (eseguito una sola volta)
export function backfillPlayerEventLog(data){
  if(!data) return 0;
  ensurePlayerEventLog(data);
  data.meta = data.meta || {}; data.meta.migrations = data.meta.migrations || {};
  if(data.meta.migrations.playerEventLogBackfillApplied) return 0;
  let count=0;
  runBatched(data, () => {
    // 1) Aste confermate: per ogni snapshot logga snapshot acquisitions
    try {
      const snaps = data.meta.auctionsConfirmed || {};
      Object.entries(snaps).forEach(([key, snap])=>{
        if(!snap || !snap.clubs) return;
        const parts = String(key).split('::');
        const divisionId = parts[0] || null; const phase = parts[1] || null; const year = parts[2]!=null? (isNaN(Number(parts[2]))? parts[2]: Number(parts[2])) : null;
        try { count += logAuctionSnapshot(data, { divisionId, phase, year, confirmedAt: snap.confirmedAt || null, snapshot: snap }); } catch(_){ }
      });
    } catch(_){ }
    // 2) Operazioni di mercato passate
    try { (data.marketOperations||[]).forEach(op => { try { count += logMarketOperation(data, op) || 0; } catch(_){ } }); } catch(_){ }
    // 3) History per-giocatore (join_club, renew_contract, release/leave_league)
    try {
      (data.players||[]).forEach(p => {
        const hist = Array.isArray(p.history)? p.history : [];
        hist.forEach(ev => {
          if(!ev || !ev.clubId) return;
          const date = ev.date || (ev.startSeason!=null ? `${ev.startSeason}-08-30` : null);
          switch(ev.type){
            case 'join_club':
              appendPlayerLogEvent(data, p.id, { id:`hist_join_${p.id}_${ev.clubId}_${date||'x'}`, type:'transfer_join', date, clubId: ev.clubId, source:'history', price: (ev.price!=null? ev.price: null), wage: (ev.wage!=null? ev.wage: null), selected:true }); count++;
              // aggiungi anche evento 'contract' per abbinare la tabella Contratti (includi contractYears/endSeason per contratti ereditati)
              appendPlayerLogEvent(data, p.id, { 
                id:`hist_contract_${p.id}_${ev.clubId}_${date||'x'}`, 
                type:'contract', 
                date, 
                clubId: ev.clubId, 
                source:'history', 
                wage: (ev.wage!=null? ev.wage: null),
                contractYears: (ev.contractYears!=null? ev.contractYears: null),
                endSeason: (ev.endSeason!=null? ev.endSeason: null),
                selected:true 
              }); count++;
              break;
            case 'original_promotion':
              // promozione a ORIG considerata come inizio contratto
              appendPlayerLogEvent(data, p.id, { id:`hist_prom_contract_${p.id}_${ev.clubId}_${date||'x'}`, type:'contract', date, clubId: ev.clubId, source:'history', wage: (ev.wage!=null? ev.wage: null), selected:true }); count++;
              break;
            case 'renew_contract':
              appendPlayerLogEvent(data, p.id, { id:`hist_renew_${p.id}_${ev.clubId}_${date||'x'}`, type:'renew', date, clubId: ev.clubId, source:'history', wage: (ev.wage!=null? ev.wage: (ev.new && ev.new.wage!=null? ev.new.wage: null)), selected:true }); count++;
              break;
            case 'leave_league':
              appendPlayerLogEvent(data, p.id, { id:`hist_leave_${p.id}_${ev.clubId}_${date||'x'}`, type:'leave_league', date, clubId: ev.clubId, source:'history', selected:true }); count++;
              break;
            case 'release':
              // Non aggiungiamo evento carriera: solo riga contratto con stipendio al 50% (già scritto in history.release)
              try {
                const halfWage = (ev.wage!=null) ? ev.wage : null; 
                appendPlayerLogEvent(data, p.id, { id:`histrelc_${p.id}_${ev.clubId}_${date||'x'}`, type:'contract', date, clubId: ev.clubId, source:'history', wage: halfWage, contractYears: (ev.contractYears!=null? ev.contractYears: undefined), endSeason: (ev.endSeason!=null? ev.endSeason: undefined), selected:true }); count++;
              } catch(_){ }
              break;
            default:
              break;
          }
        });
      });
    } catch(_){ }
    // Flag migrazione eseguita
    try { data.meta.migrations.playerEventLogBackfillApplied = true; } catch(_){ }
  });
  return count;
}

// Migrazione per operazioni trasferimento_originalita esistenti: aggiunge eventi snapshot/contract per Club A
// V2: aggiunge anche lose_originality e gain_originality
// V3: aggiunge anche contract per Club B (il nuovo ORIG)
export function backfillOriginalityTransferEvents(data){
  if(!data) return 0;
  ensurePlayerEventLog(data);
  data.meta = data.meta || {}; data.meta.migrations = data.meta.migrations || {};
  // V3: usa un nuovo flag per rieseguire la migrazione con la logica aggiornata
  if(data.meta.migrations.originalityTransferBackfillV3Applied) {
    console.log('[backfillOriginalityTransferEvents] V3 già applicata, skip');
    return 0;
  }
  console.log('[backfillOriginalityTransferEvents] Eseguo migrazione V3...');
  let count=0;
  runBatched(data, () => {
    try {
      // DEBUG: mostra tutti i tipi di operazioni
      const allOpTypes = [...new Set((data.marketOperations||[]).map(op => op.type))];
      console.log('[backfillOriginalityTransferEvents] All operation types in data:', allOpTypes);
      
      const origTransferOps = (data.marketOperations||[]).filter(op => op.type === 'trasferimento_originalita');
      console.log('[backfillOriginalityTransferEvents] Trovate', origTransferOps.length, 'operazioni trasferimento_originalita');
      if(origTransferOps.length > 0) {
        console.log('[backfillOriginalityTransferEvents] Prima operazione:', JSON.stringify(origTransferOps[0], null, 2));
      }
      
      origTransferOps.forEach(op => {
        if(!Array.isArray(op.players) || !op.clubA || !op.clubB) {
          console.log('[backfillOriginalityTransferEvents] Op senza dati necessari:', op.id);
          return;
        }
        
        op.players.forEach(px => {
          const pid = px.playerId || px.id; if(!pid) return;
          console.log('[backfillOriginalityTransferEvents] Processing player', pid, 'op', op.id);
          
          // Usa backup se disponibile, altrimenti usa dati attuali
          const backupEntry = op.backup?.players?.find(p=> p.playerId === pid);
          const preA = backupEntry?.preA || {};
          
          const origDate = preA.signedAt || op.date || null;
          const origPrice = preA.originalQuote || null;
          const origWage = preA.wage || null;
          
          // Verifica se già esistono eventi per questo club/player
          const log = getPlayerLogForGroup(data, pid) || [];
          const hasSnap = log.some(ev => ev && ev.type === 'snapshot' && ev.clubId === op.clubA);
          
          if(!hasSnap){
            // Aggiungi evento snapshot per Club A
            appendPlayerLogEvent(data, pid, {
              id: `origtx_${op.id||'x'}_snap_${pid}_${op.clubA}`,
              type: 'snapshot',
              date: origDate,
              clubId: op.clubA,
              source: 'originality_transfer_backfill',
              price: origPrice,
              wage: origWage,
              selected: true
            }); count++;
          }
          
          const hasContract = log.some(ev => ev && ev.type === 'contract' && ev.clubId === op.clubA);
          if(!hasContract){
            // Aggiungi evento contract per Club A
            appendPlayerLogEvent(data, pid, {
              id: `origtx_${op.id||'x'}_contract_${pid}_${op.clubA}`,
              type: 'contract',
              date: origDate,
              clubId: op.clubA,
              source: 'originality_transfer_backfill',
              wage: origWage,
              contractYears: preA.contractYears || null,
              startSeason: preA.startSeason || null,
              endSeason: preA.endSeason || null,
              selected: true
            }); count++;
          }
          
          // Aggiungi eventi lose_originality e gain_originality se mancanti
          const opDate = op.date || new Date().toISOString();
          
          const hasLoseOrig = log.some(ev => ev && ev.type === 'lose_originality' && ev.clubId === op.clubA);
          if(!hasLoseOrig){
            appendPlayerLogEvent(data, pid, {
              id: `origtx_${op.id||'x'}_loseor_${pid}_${op.clubA}`,
              type: 'lose_originality',
              date: opDate,
              clubId: op.clubA,
              source: 'originality_transfer_backfill',
              price: op.price != null ? op.price : null,
              selected: true
            }); count++;
          }
          
          const hasGainOrig = log.some(ev => ev && ev.type === 'gain_originality' && ev.clubId === op.clubB);
          if(!hasGainOrig){
            appendPlayerLogEvent(data, pid, {
              id: `origtx_${op.id||'x'}_gainor_${pid}_${op.clubB}`,
              type: 'gain_originality',
              date: opDate,
              clubId: op.clubB,
              source: 'originality_transfer_backfill',
              price: op.price != null ? op.price : null,
              selected: true
            }); count++;
          }
          
          // IMPORTANTE: Aggiungi evento contract per Club B (il nuovo ORIG) alla data del trasferimento
          // Questo contratto deve essere mostrato nella tabella contratti
          const preB = op.backup?.players?.find(p => p.playerId === pid)?.preB;
          const clubB = (data.clubs||[]).find(c => c.id === op.clubB);
          const rosterEntryB = clubB?.roster?.find(r => r.playerId === pid);
          
          // Usa i dati del roster attuale di Club B (che ora ha il contratto aggiornato)
          const contractWageB = rosterEntryB?.wage || preB?.wage || null;
          const contractYearsB = rosterEntryB?.contractYears || preB?.contractYears || null;
          const startSeasonB = rosterEntryB?.startSeason || preB?.startSeason || null;
          const endSeasonB = rosterEntryB?.endSeason || preB?.endSeason || null;
          
          const hasContractB = log.some(ev => ev && ev.type === 'contract' && ev.clubId === op.clubB && 
            ev.source === 'originality_transfer_backfill');
          if(!hasContractB){
            appendPlayerLogEvent(data, pid, {
              id: `origtx_${op.id||'x'}_contract_${pid}_${op.clubB}`,
              type: 'contract',
              date: opDate,
              clubId: op.clubB,
              source: 'originality_transfer_backfill',
              wage: contractWageB,
              contractYears: contractYearsB,
              startSeason: startSeasonB,
              endSeason: endSeasonB,
              selected: true
            }); count++;
            console.log('[backfillOriginalityTransferEvents] Added contract for Club B:', op.clubB, 'wage:', contractWageB);
          }
        });
      });
    } catch(e){ console.warn('backfillOriginalityTransferEvents failed', e); }
    console.log('[backfillOriginalityTransferEvents] Migrazione V3 completata, eventi aggiunti:', count);
    data.meta.migrations.originalityTransferBackfillV3Applied = true;
  });
  return count;
}

// V2: Backfill contratti per snapshot e join/promotions se mancanti nel log (eseguito una volta)
export function backfillContractEventsV2(data){
  if(!data) return 0;
  ensurePlayerEventLog(data);
  data.meta = data.meta || {}; data.meta.migrations = data.meta.migrations || {};
  if(data.meta.migrations.playerEventLogContractBackfillV2) return 0;
  let count=0;
  runBatched(data, () => {
    try {
      // Snapshot aste -> aggiungi 'contract' se non presente già per quel (playerId, clubId, date)
      const snaps = data.meta.auctionsConfirmed || {};
      Object.entries(snaps).forEach(([key, snap])=>{
        if(!snap || !snap.clubs) return;
        const when = snap.confirmedAt || null;
        Object.entries(snap.clubs).forEach(([clubId, arr])=>{
          (arr||[]).forEach(it=>{
            if(!it || !it.playerId) return;
            const list = data.meta.playerEventLog[it.playerId] || [];
            const has = list.some(e=> e.type==='contract' && e.clubId===clubId && ((e.date||'').slice(0,10) === (when||'').slice(0,10)));
            if(!has){ appendPlayerLogEvent(data, it.playerId, { id:`snapc_${key}_${clubId}_${it.playerId}`, type:'contract', date: when, clubId, source: 'auction', wage: (it.wage!=null? it.wage: null), selected:true }); count++; }
          });
        });
      });
    } catch(_){ }
    try {
      // History join/promotions -> aggiungi 'contract' se non presente
      (data.players||[]).forEach(p=>{
        const hist = Array.isArray(p.history)? p.history: [];
        hist.forEach(ev=>{
          if(!ev || !ev.clubId) return;
          const date = ev.date || (ev.startSeason!=null ? `${ev.startSeason}-08-30` : null);
          if(ev.type==='join_club' || ev.type==='original_promotion'){
            const list = data.meta.playerEventLog[p.id] || [];
            const has = list.some(e=> e.type==='contract' && e.clubId===ev.clubId && ((e.date||'').slice(0,10) === (date||'').slice(0,10)));
            if(!has){ appendPlayerLogEvent(data, p.id, { id:`histc_${p.id}_${ev.clubId}_${date||'x'}`, type:'contract', date, clubId: ev.clubId, source:'history', wage: (ev.wage!=null? ev.wage: null), selected:true }); count++; }
          }
        });
      });
    } catch(_){ }
    try { data.meta.migrations.playerEventLogContractBackfillV2 = true; } catch(_){ }
  });
  return count;
}

// Migrate/regen data.meta.playerEvents: authoritative rebuild from transactions, auctionsConfirmed and match lineups
export function migratePlayerEvents(data) {
  if(!data) return {};
  data.meta = data.meta || {};
  const canonicalMap = data.meta.canonicalMap || {};
  const eventsByPid = Object.create(null);

  // helper to push event to canonical id
  const pushEvent = (pid, ev) => {
    const target = canonicalMap[pid] || pid;
    eventsByPid[target] = eventsByPid[target] || [];
    eventsByPid[target].push(ev);
  };

  // from club transactions (include auction purchases AND explicit market transactions referencing playerId)
  (data.clubs||[]).forEach(club => {
    (club.transactions||[]).forEach(tx => {
      if(!tx || !tx.meta) return;
      const pid = tx.meta.playerId || null;
      if (!pid) return;
      // If it's an auction-related transaction, include only when the corresponding auction was CONFIRMED
      if (tx.meta.auction) {
        const phase = tx.meta.auction.phase;
        const year = tx.meta.auction.year;
        const key = `${club.divisionId}::${phase}::${year}`;
        if (!data.meta || !data.meta.auctionsConfirmed || !data.meta.auctionsConfirmed[key]) return; // skip unconfirmed auction purchase
        // Only include if roster marks player as original to avoid duplicates
        const clubObj = data.clubs.find(c=> c.id === club.id);
        const rosterHasOrig = clubObj && Array.isArray(clubObj.roster) && clubObj.roster.some(r=> r.playerId === pid && !!r.original);
        if (!rosterHasOrig) return;
        // If snapshot for this auction already contains the player for this club, prefer snapshot and skip transaction
        const snap = data.meta.auctionsConfirmed && data.meta.auctionsConfirmed[key];
        if (snap && snap.clubs && Array.isArray(snap.clubs[club.id]) && snap.clubs[club.id].some(it=> it.playerId === pid)) {
          return; // snapshot will represent this acquisition
        }
      } else if (tx.meta.type === 'market') {
        // Market transactions referencing a playerId should be included in player events.
        // No additional gating - market ops explicitly change rosters and are authoritative.
      } else {
        return; // ignore other transaction types without player reference
      }
      pushEvent(pid, {
        id: tx.id || ('tx_' + Math.random().toString(36).slice(2,9)),
        type: (tx.meta && tx.meta.type) ? tx.meta.type : 'tx',
        date: tx.date || tx.ts || null,
        meta: Object.assign({}, tx.meta, { clubId: club.id }),
        amount: tx.amount
      });
    });
  });

  // from auctionsConfirmed snapshots
  const confirmed = data.meta.auctionsConfirmed || {};
  Object.keys(confirmed).forEach(key => {
    const snap = confirmed[key];
    const when = snap && snap.confirmedAt ? snap.confirmedAt : null;
    if (snap && snap.clubs) {
      Object.entries(snap.clubs).forEach(([clubId, arr]) => {
        if (!Array.isArray(arr)) return;
        arr.forEach(it => {
          if (it && it.playerId) {
              // Only include snapshot if the club's roster marks this player as ORIGINAL
              const clubObj = data.clubs.find(c=> c.id === clubId);
              const rosterHasOrig = clubObj && Array.isArray(clubObj.roster) && clubObj.roster.some(r=> r.playerId === it.playerId && !!r.original);
              if (!rosterHasOrig) return;
              pushEvent(it.playerId, {
                id: `snap_${key}_${clubId}_${it.playerId}`,
                type: 'snapshot',
                date: when,
                meta: { clubId, purchasePrice: it.purchasePrice, wage: it.wage }
              });
            }
        });
      });
    }
  });

  // NOTE: Do NOT generate generic roster-derived events here. Auction insertions are captured
  // via data.meta.auctionsConfirmed snapshots and purchases via club.transactions (filtered
  // above to only include confirmed auctions). This avoids showing unconfirmed/temporary
  // roster entries in player career histories.

  // attach match-level events (goals/appearances) grouped by playerId -> canonical
  const matches = Object.values(data.meta.matches || {}).filter(Boolean);
  matches.forEach(m=>{
    ['home','away'].forEach(side=>{
      const lu = (m.lineups && m.lineups[side]) || { starters:[], bench:[] };
      (lu.starters||[]).forEach(s=>{ if(s && s.playerId){
          const clubId = (side === 'home') ? m.homeClubId : m.awayClubId;
          const clubObj = data.clubs.find(c=> c.id === clubId);
          const rosterHasOrig = clubObj && Array.isArray(clubObj.roster) && clubObj.roster.some(r=> {
            if(r.playerId !== s.playerId || !r.original) return false;
            // only attribute match events if the player was signed at or before the match date
            if(!r.signedAt) return true; // conservative: if no timestamp assume present
            try{ const sigTs = Date.parse(r.signedAt); const matchTs = m.date ? Date.parse(m.date) : null; if(matchTs && !isNaN(sigTs)) return sigTs <= matchTs; } catch(e){}
            return true;
          });
          if (rosterHasOrig) pushEvent(s.playerId, { id: `match_${m.id}_${s.playerId}`, type:'match', date: m.date || null, meta:{ matchId: m.id, compId: m.compId, side, aVoto: s.aVoto, voteTotal: s.voteTotal, bonuses: s.bonuses } });
        } });
      (lu.bench||[]).forEach(b=>{ if(b && b.playerId){
          const clubId = (side === 'home') ? m.homeClubId : m.awayClubId;
          const clubObj = data.clubs.find(c=> c.id === clubId);
          const rosterHasOrig = clubObj && Array.isArray(clubObj.roster) && clubObj.roster.some(r=> {
            if(r.playerId !== b.playerId || !r.original) return false;
            if(!r.signedAt) return true;
            try{ const sigTs = Date.parse(r.signedAt); const matchTs = m.date ? Date.parse(m.date) : null; if(matchTs && !isNaN(sigTs)) return sigTs <= matchTs; } catch(e){}
            return true;
          });
          if (rosterHasOrig) pushEvent(b.playerId, { id: `match_${m.id}_${b.playerId}`, type:'match', date: m.date || null, meta:{ matchId: m.id, compId: m.compId, side, aVoto: b.aVoto, voteTotal: b.voteTotal, bonuses: b.bonuses } });
        } });
    });
  });

  // normalize & sort events by date and assign into data.meta.playerEvents
  data.meta.playerEvents = data.meta.playerEvents || {};
  Object.keys(eventsByPid).forEach(pid => {
    const arr = eventsByPid[pid].map(e=>({ ...e, _ts: e.date ? (new Date(e.date)).getTime() : 0 }));
    arr.sort((a,b)=> (b._ts||0) - (a._ts||0));
    // remove internal _ts before saving
    arr.forEach(x=> delete x._ts);
    data.meta.playerEvents[pid] = arr;
  });
  data.meta.playerEventsGeneratedAt = new Date().toISOString();
  try { saveData(data); } catch(e){ console.warn('Could not save data after migratePlayerEvents', e); }
  return data.meta.playerEvents;
}


function migrateInlineLogosToStaticRefs(data){
  if(!data) return;
  let changed=false;
  (data.clubs||[]).forEach(c => {
    if(c.logo && /^data:/i.test(c.logo)) {
      console.warn('Logo inline (dataURL) rilevato per club', c.name, '– sostituire con file in media/ e aggiornare path');
      // Manteniamo per compat ma l'utente verrà avvisato nell'UI (modal). Non lo cancelliamo per non perdere immagine.
    }
  });
  const metaComps = data.meta?.competitions || {};
  Object.keys(metaComps).forEach(id => {
    const cc = metaComps[id];
    if(cc.logo && /^data:/i.test(cc.logo)) { console.warn('Logo inline (dataURL) competizione', id); }
    if(cc.trophy && /^data:/i.test(cc.trophy)) { console.warn('Trophy inline (dataURL) competizione', id); }
  });
  if(changed) saveData(data);
}

// Normalizza bonus legacy in nuova struttura:
//   { kind:'salvezza', amount: X, season: 2027 } -> { trigger:'salvezza', amountPerOccurrence:X, seasons:[2027], maxOccurrences:1, paidOccurrences:[] }
//   Gestione array o object generico, non modifica già conformi.
function migrateBonuses(data){
  if(!data) return;
  let touched=false;
  (data.marketOperations||[]).forEach(op => {
    if(!op || !op.bonuses) return;
    const raw = op.bonuses;
    let arr;
    if(Array.isArray(raw)) arr = raw; else if(typeof raw==='object') arr = Object.entries(raw).map(([k,v])=>({ key:k, ...(v||{}) })); else return;
    const migrated = arr.map(b => {
      if(!b || typeof b!=='object') return b;
      if(b.trigger || b.amountPerOccurrence || b.seasons) return b; // already new style
      const trigger = b.kind || b.key || 'bonus';
      const perfTriggers = ['presenze','gol','assist','clean_sheet','reti_subite','ammonizioni','espulsioni'];
      if(['salvezza','promozione','vittoria'].includes(trigger) || perfTriggers.includes(trigger)){
        const season = b.season || b.year || null;
        return {
          trigger,
          amountPerOccurrence: b.amount!=null? b.amount : b.value,
          seasons: season? [season] : (b.seasons? b.seasons.slice():[]),
          maxOccurrences: (season?1: (b.seasons? b.seasons.length : undefined)),
          paidOccurrences: Array.isArray(b.paidOccurrences)? b.paidOccurrences.slice():[],
          mode: b.mode, // per "presenze" / altri
          count: b.count,
          threshold: b.threshold // support future config (e.g. gol >= X)
        };
      }
      return b;
    });
    // se almeno uno migrato -> salva
    if(migrated.some((m,i)=> m!==arr[i])){
      op.bonuses = migrated;
      touched=true;
    }
  });
  if(touched) try { if(__batchDepth===0) saveData(data); } catch(e){}
}

// ============================================================================
// Pulizia dati prima dell'export (rimuove dati rigenerabili per ridurre dimensione)
// ============================================================================
export function prepareDataForExport(data) {
  if (!data) return data;
  // Crea una copia profonda per non modificare i dati in memoria
  const clone = typeof structuredClone === 'function' 
    ? structuredClone(data) 
    : JSON.parse(JSON.stringify(data));
  
  clone.meta = clone.meta || {};
  
  // Rimuovi dati rigenerabili (verranno ricreati al prossimo initData/optimizeAfterImport)
  const regenerableKeys = [
    'playerEvents',           // ~1.3MB - rigenerato da migratePlayerEvents
    'playerEventsGeneratedAt',
    'canonicalMap',           // ~17KB - rigenerato da buildAndPersistCanonicalMap
    'canonicalMapGeneratedAt',
    'postImport'
  ];
  
  regenerableKeys.forEach(key => {
    if (clone.meta[key] !== undefined) {
      delete clone.meta[key];
    }
  });
  
  // Compatta playerEventLog (mantieni solo ultimi N eventi per giocatore)
  const MAX_EVENTS = 25;
  if (clone.meta.playerEventLog && typeof clone.meta.playerEventLog === 'object') {
    Object.keys(clone.meta.playerEventLog).forEach(pid => {
      const list = clone.meta.playerEventLog[pid];
      if (Array.isArray(list) && list.length > MAX_EVENTS) {
        // Ordina per data decrescente e tieni solo i più recenti
        list.sort((a, b) => {
          const da = Date.parse(a.date || a.createdAt || 0) || 0;
          const db = Date.parse(b.date || b.createdAt || 0) || 0;
          return db - da;
        });
        clone.meta.playerEventLog[pid] = list.slice(0, MAX_EVENTS);
      }
    });
  }
  
  // Rimuovi campi interni/temporanei dai match se presenti
  if (clone.meta.matches && typeof clone.meta.matches === 'object') {
    Object.values(clone.meta.matches).forEach(m => {
      if (m && m._temp) delete m._temp;
      if (m && m._computed) delete m._computed;
    });
  }
  
  // Rimuovi history vuoti o null dai giocatori
  if (Array.isArray(clone.players)) {
    clone.players.forEach(p => {
      if (p.history && Array.isArray(p.history) && p.history.length === 0) {
        delete p.history;
      }
    });
  }
  
  // Marca come versione compatta
  clone.meta.version = 2;
  clone.meta.exportedAt = new Date().toISOString();
  
  return clone;
}

// ============================================================================
// Export/Import compressi per mobile
// ============================================================================

// Esporta dati compressi in formato .bbsl (Base64 LZ-compressed)
export async function exportDataCompressed(data) {
  try {
    // Prima pulisci i dati
    const cleanData = prepareDataForExport(data);
    const jsonStr = JSON.stringify(cleanData);
    
    // Comprimi con LZ-String
    const compressed = LZString.compressToBase64(jsonStr);
    
    // Crea blob e scarica
    const blob = new Blob([compressed], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = new Date().toISOString().slice(0, 10);
    a.download = `bbsl-data-${ts}.bbsl`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { URL.revokeObjectURL(url); a.remove(); } catch (_) {}
    }, 100);
    
    // Ritorna info sulla compressione
    const originalSize = new Blob([jsonStr]).size;
    const compressedSize = blob.size;
    const ratio = ((1 - compressedSize / originalSize) * 100).toFixed(1);
    
    return {
      originalSize,
      compressedSize,
      ratio,
      filename: `bbsl-data-${ts}.bbsl`
    };
  } catch (e) {
    console.error('exportDataCompressed failed', e);
    throw e;
  }
}

// Importa dati compressi (formato .bbsl) o JSON normale (auto-detect)
export async function importDataCompressed(fileOrText) {
  let text;
  if (typeof fileOrText === 'string') {
    text = fileOrText;
  } else if (fileOrText && typeof fileOrText.text === 'function') {
    text = await fileOrText.text();
  } else if (fileOrText instanceof Blob) {
    text = await fileOrText.text();
  } else {
    throw new Error('Input non valido per importDataCompressed');
  }
  
  let parsed;
  const trimmed = text.trim();
  
  // Auto-detect formato: se inizia con { è JSON, altrimenti è compresso
  if (trimmed.startsWith('{')) {
    // JSON normale
    parsed = JSON.parse(trimmed);
  } else {
    // Prova decompressione LZ-String
    try {
      const decompressed = LZString.decompressFromBase64(trimmed);
      if (!decompressed) {
        throw new Error('Decompressione fallita - file corrotto o formato non valido');
      }
      parsed = JSON.parse(decompressed);
    } catch (e) {
      throw new Error('Impossibile leggere il file. Assicurati che sia un file .bbsl o .json valido. Errore: ' + e.message);
    }
  }
  
  // Marca come post-import
  parsed.meta = parsed.meta || {};
  parsed.meta.postImport = true;
  
  // Applica migrazione/compattazione se necessario
  try {
    migrateAndCompact(parsed);
  } catch (e) {
    console.warn('importDataCompressed: migrateAndCompact failed', e);
  }
  
  // Salva usando il nuovo layer (IndexedDB + fallback localStorage)
  try {
    _cachedData = parsed;
    await storageSet(parsed);
  } catch (e) {
    console.warn('importDataCompressed: storageSet failed', e);
    throw new Error('Impossibile salvare: ' + (e.message || 'errore sconosciuto'));
  }
  
  return parsed;
}

// Esporta JSON pulito (non compresso, ma ottimizzato)
export async function exportDataOptimized(data) {
  try {
    const cleanData = prepareDataForExport(data);
    const blob = new Blob([JSON.stringify(cleanData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const ts = new Date().toISOString().slice(0, 10);
    a.download = `bbsl-data-${ts}-lite.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (_) {} }, 100);
    
    return { size: blob.size, filename: `bbsl-data-${ts}-lite.json` };
  } catch (e) {
    console.error('exportDataOptimized failed', e);
    throw e;
  }
}

// Calcola statistiche sulla dimensione dei dati
export function getDataSizeStats(data) {
  if (!data) return null;
  
  const jsonStr = JSON.stringify(data);
  const totalBytes = new Blob([jsonStr]).size;
  
  const sections = {};
  for (const key of Object.keys(data)) {
    sections[key] = new Blob([JSON.stringify(data[key])]).size;
  }
  
  const metaDetails = {};
  if (data.meta && typeof data.meta === 'object') {
    for (const key of Object.keys(data.meta)) {
      metaDetails[key] = new Blob([JSON.stringify(data.meta[key])]).size;
    }
  }
  
  // Calcola dimensione dopo pulizia
  const cleanData = prepareDataForExport(data);
  const cleanBytes = new Blob([JSON.stringify(cleanData)]).size;
  
  // Stima compressione
  const compressed = LZString.compressToBase64(JSON.stringify(cleanData));
  const compressedBytes = new Blob([compressed]).size;
  
  return {
    totalBytes,
    totalKB: Math.round(totalBytes / 1024),
    totalMB: (totalBytes / 1024 / 1024).toFixed(2),
    cleanBytes,
    cleanKB: Math.round(cleanBytes / 1024),
    compressedBytes,
    compressedKB: Math.round(compressedBytes / 1024),
    compressionRatio: ((1 - compressedBytes / totalBytes) * 100).toFixed(1),
    sections,
    metaDetails
  };
}

// Utility per verificare lo stato dello storage (debugging)
export async function getStorageStatus() {
  const status = {
    indexedDBAvailable: false,
    indexedDBReady: _idbReady,
    indexedDBFailed: _idbFailed,
    localStorageUsed: false,
    localStorageBytes: 0,
    idbDataExists: false,
    cacheLoaded: !!_cachedData
  };
  
  // Controlla IndexedDB
  try {
    status.indexedDBAvailable = await isIDBAvailable();
    if (status.indexedDBAvailable) {
      const idbData = await idbLoad();
      status.idbDataExists = !!(idbData && idbData.meta);
    }
  } catch(e) {
    status.indexedDBError = e.message;
  }
  
  // Controlla localStorage
  try {
    const lsData = localStorage.getItem(STORAGE_KEY);
    if (lsData) {
      status.localStorageUsed = true;
      status.localStorageBytes = new Blob([lsData]).size;
      status.localStorageKB = Math.round(status.localStorageBytes / 1024);
    }
  } catch(e) {
    status.localStorageError = e.message;
  }
  
  return status;
}

// Forza migrazione manuale da localStorage a IndexedDB (per debugging)
export async function forceMigrateToIDB() {
  return await migrateToIDB();
}

