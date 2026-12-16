/**
 * fixManifestLayout.js
 * Known, safe layout fixes applied to an IN-MEMORY copy of the manifest before it is
 * validated and sliced. The source file (PARTAGE, read-only) is never written.
 *
 * Fix 1 — Skynet "Connote" without the "Sender" column:
 *   … | Receiver | Phone | Weight | Bag Number | HS Code
 * becomes
 *   … | Receiver | Sender | Phone | Weight | Bag Number | HS Code
 * with "YuCan" in every data row of the new column. Cells are shifted in the
 * worksheet itself (not rebuilt from values), so every other cell is unchanged.
 *
 * Returns { buffer, fixes } — buffer is the original one when nothing was fixed.
 */
import * as XLSX from 'xlsx';

const HEADER_ROW = 4; // row 5
const SKYNET_SENDER = 'YuCan';

// Same header normalization as validateManifest (punctuation, spaces, case).
const normH = (v) => String(v ?? '').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

export function fixManifestLayout(arrayBuffer) {
  let wb;
  try {
    wb = XLSX.read(arrayBuffer, { type: 'array' });
  } catch {
    return { buffer: arrayBuffer, fixes: [] }; // the validator reports unreadable files
  }
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws || !ws['!ref']) return { buffer: arrayBuffer, fixes: [] };
  const range = XLSX.utils.decode_range(ws['!ref']);
  const val = (r, c) => ws[XLSX.utils.encode_cell({ r, c })]?.v;

  const header = [];
  for (let c = 0; c <= range.e.c; c++) header.push(normH(val(HEADER_ROW, c)));

  const fixes = [];

  // ── Fix 1: Connote without "Sender" ─────────────────────────────────────
  // Located by its neighbours (not a fixed column), so an optional
  // "Receiver Address" column elsewhere doesn't break the detection.
  const recv = header.indexOf('receiver');
  if (
    header[1] === 'connote #' &&
    !header.includes('sender') &&
    recv >= 0 &&
    header[recv + 1] === 'phone'
  ) {
    const at = recv + 1; // new column position
    // Shift every cell from row 5 down, column >= at, one column to the right
    // (right to left so nothing is overwritten). Rows 1–4 are left as they are.
    for (let r = HEADER_ROW; r <= range.e.r; r++) {
      for (let c = range.e.c; c >= at; c--) {
        const from = XLSX.utils.encode_cell({ r, c });
        const to = XLSX.utils.encode_cell({ r, c: c + 1 });
        if (ws[from]) ws[to] = ws[from];
        else delete ws[to];
        delete ws[from];
      }
    }
    ws[XLSX.utils.encode_cell({ r: HEADER_ROW, c: at })] = { t: 's', v: 'Sender' };
    let filled = 0;
    for (let r = HEADER_ROW + 1; r <= range.e.r; r++) {
      if (String(val(r, 0) ?? '').trim() === '') continue; // blank row: leave blank
      ws[XLSX.utils.encode_cell({ r, c: at })] = { t: 's', v: SKYNET_SENDER };
      filled++;
    }
    range.e.c += 1;
    ws['!ref'] = XLSX.utils.encode_range(range);
    fixes.push(
      `Format Connote sans colonne « Sender » : colonne ajoutée entre « Receiver » et « Phone », remplie avec « ${SKYNET_SENDER} » (${filled} ligne(s)). Le fichier d'origine n'est pas modifié.`,
    );
  }

  if (!fixes.length) return { buffer: arrayBuffer, fixes };
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return { buffer: out, fixes };
}
