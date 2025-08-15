// src/services/version.js
// Canonical versions, index starting at 0
export const CANONICAL = [
  'maimai',            // 0
  'maimai PLUS',       // 1
  'GreeN',             // 2
  'GreeN PLUS',        // 3
  'ORANGE',            // 4
  'ORANGE PLUS',       // 5
  'PiNK',              // 6
  'PiNK PLUS',         // 7
  'MURASAKi',          // 8
  'MURASAKi PLUS',     // 9
  'MiLK',              // 10
  'MiLK PLUS',         // 11
  'FiNALE',            // 12
  'DX',                // 13
  'DX PLUS',           // 14
  'Splash',            // 15
  'Splash PLUS',       // 16
  'UNiVERSE',          // 17
  'UNiVERSE PLUS',     // 18
  'FESTiVAL',          // 19
  'FESTiVAL PLUS',     // 20
  'BUDDiES',           // 21
  'BUDDiES PLUS',      // 22
  'PRiSM',             // 23
  'PRiSM PLUS'         // 24
];

// Folders we should ignore entirely
const REJECT_PATTERNS = [
  /^\s*legacy_maidata\s*$/i,
  /^\s*\d+(\.\d+)?A?\.\s*KALEIDXSCOPE/i,   // "25A. KALEIDXSCOPE Playlists"
  /^\s*02\.5\.\s*舞萌中国/i                // "02.5. 舞萌中国"
];

/**
 * Parse a version folder like "14. DX" -> { name: "DX", index: 13 }
 * Returns null when the folder is special/unsupported and should be skipped.
 */
export function parseVersionFolder(folderName) {
  if (!folderName) return null;

  if (REJECT_PATTERNS.some(rx => rx.test(folderName))) {
    return null;
  }

  // Get leading number (optional)
  const m = folderName.match(/^\s*(\d+(?:\.\d+)?)(?:A?)\.\s*(.+)\s*$/);
  let rawName = folderName.trim();
  if (m) {
    rawName = m[2].trim();
  } else {
    // Also allow names without the number (fallback)
    const m2 = folderName.match(/^\s*\d+\.?\s*(.+)\s*$/);
    if (m2) rawName = m2[1].trim();
  }

  // Map to canonical index
  const idx = CANONICAL.findIndex(x => x.toLowerCase() === rawName.toLowerCase());
  if (idx === -1) {
    // Not a known base version -> skip
    return null;
  }

  return { name: CANONICAL[idx], index: idx };
}
