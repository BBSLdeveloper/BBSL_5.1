// Script per leggere e decomprimere file .bbsl
// I file .bbsl sono compressi con LZ-String in formato Base64

const fs = require('fs');
const path = require('path');

// ============================================================================
// LZ-String decompression (estratto da storage.js)
// ============================================================================
const LZString = (function() {
  var f = String.fromCharCode;
  var keyStrBase64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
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

  return {
    decompressFromBase64: function(input) {
      if (input == null) return "";
      if (input == "") return null;
      return this._decompress(input.length, 32, function(index) { 
        return getBaseValue(keyStrBase64, input.charAt(index)); 
      });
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

      for (i = 0; i < 3; i += 1) {
        dictionary[i] = i;
      }

      bits = 0;
      maxpower = Math.pow(2, 2);
      power = 1;
      while (power != maxpower) {
        resb = data.val & data.position;
        data.position >>= 1;
        if (data.position == 0) {
          data.position = resetValue;
          data.val = getNextValue(data.index++);
        }
        bits |= (resb > 0 ? 1 : 0) * power;
        power <<= 1;
      }

      switch (next = bits) {
        case 0:
          bits = 0;
          maxpower = Math.pow(2, 8);
          power = 1;
          while (power != maxpower) {
            resb = data.val & data.position;
            data.position >>= 1;
            if (data.position == 0) {
              data.position = resetValue;
              data.val = getNextValue(data.index++);
            }
            bits |= (resb > 0 ? 1 : 0) * power;
            power <<= 1;
          }
          c = f(bits);
          break;
        case 1:
          bits = 0;
          maxpower = Math.pow(2, 16);
          power = 1;
          while (power != maxpower) {
            resb = data.val & data.position;
            data.position >>= 1;
            if (data.position == 0) {
              data.position = resetValue;
              data.val = getNextValue(data.index++);
            }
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
        if (data.index > length) {
          return "";
        }

        bits = 0;
        maxpower = Math.pow(2, numBits);
        power = 1;
        while (power != maxpower) {
          resb = data.val & data.position;
          data.position >>= 1;
          if (data.position == 0) {
            data.position = resetValue;
            data.val = getNextValue(data.index++);
          }
          bits |= (resb > 0 ? 1 : 0) * power;
          power <<= 1;
        }

        switch (c = bits) {
          case 0:
            bits = 0;
            maxpower = Math.pow(2, 8);
            power = 1;
            while (power != maxpower) {
              resb = data.val & data.position;
              data.position >>= 1;
              if (data.position == 0) {
                data.position = resetValue;
                data.val = getNextValue(data.index++);
              }
              bits |= (resb > 0 ? 1 : 0) * power;
              power <<= 1;
            }

            dictionary[dictSize++] = f(bits);
            c = dictSize - 1;
            enlargeIn--;
            break;
          case 1:
            bits = 0;
            maxpower = Math.pow(2, 16);
            power = 1;
            while (power != maxpower) {
              resb = data.val & data.position;
              data.position >>= 1;
              if (data.position == 0) {
                data.position = resetValue;
                data.val = getNextValue(data.index++);
              }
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
          if (c === dictSize) {
            entry = w + w.charAt(0);
          } else {
            return null;
          }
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
})();

// ============================================================================
// Main
// ============================================================================
const filePath = process.argv[2] || '/Users/carlocanavesi/Documents/Le mie app/Webapp Fanta/BBSL_4_DEF/bbsl-data-2026-01-18 (1).bbsl';

console.log(`Leggendo file: ${filePath}\n`);

try {
  const compressedData = fs.readFileSync(filePath, 'utf8').trim();
  
  console.log(`Dimensione file compresso: ${compressedData.length} caratteri`);
  console.log(`Prime 100 caratteri: ${compressedData.substring(0, 100)}...\n`);
  
  // Decomprimi
  const decompressed = LZString.decompressFromBase64(compressedData);
  
  if (!decompressed) {
    console.error('ERRORE: Decompressione fallita - file corrotto o formato non valido');
    process.exit(1);
  }
  
  console.log(`Dimensione decompresso: ${decompressed.length} caratteri\n`);
  
  // Parse JSON
  const data = JSON.parse(decompressed);
  
  // Mostra struttura
  console.log('=== STRUTTURA DEL FILE ===\n');
  console.log('Chiavi principali:', Object.keys(data));
  
  // Mostra dettagli per ogni chiave
  for (const key of Object.keys(data)) {
    const value = data[key];
    if (Array.isArray(value)) {
      console.log(`\n${key}: Array con ${value.length} elementi`);
      if (value.length > 0) {
        console.log(`  Esempio primo elemento:`, JSON.stringify(value[0], null, 2).substring(0, 500));
      }
    } else if (typeof value === 'object' && value !== null) {
      console.log(`\n${key}: Object con chiavi:`, Object.keys(value).slice(0, 10));
    } else {
      console.log(`\n${key}:`, value);
    }
  }
  
  // Salva anche versione JSON decompresso per analisi
  const outputPath = filePath.replace('.bbsl', '-decompressed.json');
  fs.writeFileSync(outputPath, JSON.stringify(data, null, 2));
  console.log(`\n\n=== FILE DECOMPRESSO SALVATO ===`);
  console.log(`Salvato in: ${outputPath}`);
  
} catch (error) {
  console.error('Errore:', error.message);
  process.exit(1);
}
