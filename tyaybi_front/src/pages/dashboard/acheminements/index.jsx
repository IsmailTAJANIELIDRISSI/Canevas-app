import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Card,
  CardBody,
  CardHeader,
  Typography,
  Button,
  Input,
  Textarea,
  Spinner,
  Chip,
} from '@material-tailwind/react';
import { saveAs } from 'file-saver';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { sliceManifest } from '@/utils/sliceManifest';
import { validateManifest } from '@/utils/validateManifest';
import { fixManifestLayout } from '@/utils/fixManifestLayout';

// ─── constants ────────────────────────────────────────────────────────────────


const SHEET_OPTIONS = {
  views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }],
};

const THIN_BORDER = {
  top:    { style: 'thin', color: { argb: '000000' } },
  left:   { style: 'thin', color: { argb: '000000' } },
  bottom: { style: 'thin', color: { argb: '000000' } },
  right:  { style: 'thin', color: { argb: '000000' } },
};

// ─── Excel download helpers ───────────────────────────────────────────────────

function autoWidth(worksheet) {
  worksheet.columns.forEach(col => {
    let max = 0;
    col.eachCell({ includeEmpty: true }, cell => {
      const w = cell.value ? cell.value.toString().length : 6;
      if (w > max) max = w;
    });
    col.width = max < 20 ? 20 : max;
  });
}

function styleSheet(worksheet) {
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    row.eachCell(cell => {
      cell.font = { bold: rowNumber === 1, size: rowNumber === 1 ? 12 : 10 };
      cell.alignment = { horizontal: 'center', vertical: 'center' };
      cell.border = THIN_BORDER;
    });
  });
}

function addSheetToWorkbook(workbook, sheetData, sheetName) {
  const ws = workbook.addWorksheet(sheetName, SHEET_OPTIONS);
  // header row
  ws.addRow(sheetData[0].slice(0, 20));
  // data rows (exclude last totals row)
  for (let i = 1; i < sheetData.length - 1; i++) {
    ws.addRow([
      sheetData[i][0],  sheetData[i][1],  sheetData[i][2],  sheetData[i][3],
      sheetData[i][4],  sheetData[i][5],  sheetData[i][6],  sheetData[i][7],
      sheetData[i][8],  sheetData[i][9],  sheetData[i][10], sheetData[i][11],
      sheetData[i][12], sheetData[i][13], sheetData[i][14], sheetData[i][15],
      sheetData[i][16], sheetData[i][17], sheetData[i][18], sheetData[i][18], // col 19 mirrors 18
    ]);
  }
  styleSheet(ws);
  autoWidth(ws);
}

async function downloadSingleSheet(sheetData, sheetName) {
  const workbook = new ExcelJS.Workbook();
  addSheetToWorkbook(workbook, sheetData, sheetName);
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/octet-stream' }), `${sheetName}_sliced_file.xlsx`);
}

// ─── summary data builder (shared) ───────────────────────────────────────────

function buildSummaryData(sliceResult) {
  const { sheets, mawbValue, parvaleur, poidbrut, position } = sliceResult;
  const totalPoidNet = sheets[0].totals.weight;
  const totalValeur  = sheets[0].totals.value;

  // Same labels as Excelslice's summary_file.xlsx (handleDownloadSummaryOnly) and the backend
  const summaryData = [['Sheet Name', 'Total Pieces', 'Total Value', 'Total poid net', 'Total poid brute', 'Total freight', 'total position', 'Assurance', 'Carton']];

  sheets.forEach((sheet, index) => {
    const uniqueCartons = new Set();
    sheet.data.forEach((row, idx) => { if (idx > 0 && row[20]) uniqueCartons.add(row[20]); });
    const uniqueWaybills = new Set(
      sheet.data.slice(1)
        .map(row => (typeof row[4] === 'string' ? row[4].replace(mawbValue + ' ', '').trim() : ''))
        .filter(v => v !== ''),
    );
    let uniqueWaybillCount = index === 0 ? position : uniqueWaybills.size;
    const w  = sheet.totals.weight;
    const w1 = index === 0
      ? parseFloat(((poidbrut / totalPoidNet) * w).toFixed(2))
      : Math.round((poidbrut / totalPoidNet) * w);
    summaryData.push([
      sheet.name,
      sheet.totals.pieces,
      parseFloat(sheet.totals.value.toFixed(2)),
      Math.round(w),
      w1,
      Math.round((parvaleur / totalValeur) * sheet.totals.value),
      Math.round(uniqueWaybillCount),
      Math.round(sheet.totals.value * 0.003),
      uniqueCartons.size,
    ]);
  });

  adjustLastSheetValues(summaryData);
  return summaryData;
}

function adjustLastSheetValues(summaryData) {
  const adjust = (col) => {
    const total = parseFloat(summaryData[1][col]);
    const roundedSum = summaryData.slice(2, -1).reduce((a, r) => a + parseFloat(r[col]), 0);
    summaryData[summaryData.length - 1][col] = total - roundedSum;
  };
  const adjustBrute = (col) => {
    const total = parseFloat(summaryData[1][col]);
    const roundedSum = summaryData.slice(2, -1).reduce((a, r) => a + parseFloat(r[col]), 0);
    summaryData[summaryData.length - 1][col] = parseFloat((total - roundedSum).toFixed(2));
  };
  adjust(2); adjust(3); adjustBrute(4); adjust(5); adjust(6); adjust(7); adjust(8);
}

async function buildSummaryWorkbookBuffer(sliceResult) {
  const summaryData = buildSummaryData(sliceResult);
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Summary', SHEET_OPTIONS);
  ws.addRows(summaryData);
  ws.eachRow({ includeEmpty: false }, row => {
    row.eachCell(cell => {
      cell.font = { bold: true, size: 12 };
      cell.alignment = { horizontal: 'center', vertical: 'center' };
      cell.border = THIN_BORDER;
    });
  });
  autoWidth(ws);
  return workbook.xlsx.writeBuffer();
}

async function buildSheetWorkbookBuffer(sheetData, sheetName) {
  const workbook = new ExcelJS.Workbook();
  addSheetToWorkbook(workbook, sheetData, sheetName);
  return workbook.xlsx.writeBuffer();
}

async function sheetToPdfB64(sheetData, totalPrice, totalDDP, test) {
  try {
    const res = await fetch('http://localhost:3000/lta/sheet-to-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: sheetData, totalPrice, totalDDP, test }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.pdfB64 || null;
  } catch { return null; }
}

// Build the DUM declarations Excel (generated_excel) — mirrors the old Excelise tab output
async function buildGeneratedExcel(sliceResult, ref) {
  const summaryData = buildSummaryData(sliceResult);
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Summary');

  const border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  const addSep = (row) => {
    worksheet.mergeCells(`A${row}:F${row}`);
    worksheet.getCell(`A${row}`).border = { bottom: { style: 'double' } };
  };

  const leftLabels = ['P', 'V', 'P,NET', 'P,BRUT'];
  const rightLabels = ['Fret', 'Ass', 'N, COLIS'];
  const leftMap  = { P: 6, V: 2, 'P,NET': 3, 'P,BRUT': 4 };
  const rightMap = { Fret: 5, Ass: 7, 'N, COLIS': 8 };

  // Global section — C1 shows the MAWB number, taken from the manifest's A1
  // ("MAWB 607-55998445" → "607-55998445") like Excelslice; typed ref as fallback
  worksheet.mergeCells('C1');
  worksheet.getCell('C1').value = String(sliceResult.mawbValue ?? '').split(' ', 2)[1] || ref || '';
  worksheet.getCell('C1').border = border;
  worksheet.getCell('C1').font = { bold: true };
  leftLabels.forEach((lbl, i) => {
    worksheet.getCell(`A${i+3}`).value = lbl;
    worksheet.getCell(`A${i+3}`).border = border;
    worksheet.getCell(`A${i+3}`).font = { bold: true };
    worksheet.getCell(`B${i+3}`).value = summaryData[1][leftMap[lbl]];
    worksheet.getCell(`B${i+3}`).border = border;
    worksheet.getCell(`B${i+3}`).alignment = { horizontal: 'right' };
  });
  rightLabels.forEach((lbl, i) => {
    worksheet.getCell(`E${i+3}`).value = lbl;
    worksheet.getCell(`E${i+3}`).border = border;
    worksheet.getCell(`E${i+3}`).font = { bold: true };
    worksheet.getCell(`F${i+3}`).value = summaryData[1][rightMap[lbl]];
    worksheet.getCell(`F${i+3}`).border = border;
    worksheet.getCell(`F${i+3}`).alignment = { horizontal: 'right' };
  });
  worksheet.getCell('A8').value = 'FOURNISSEUR'; worksheet.getCell('A8').border = border; worksheet.getCell('A8').font = { bold: true };
  worksheet.mergeCells('B8:C8'); worksheet.getCell('B8').border = border;
  worksheet.getCell('A9').value = 'MANIFEST'; worksheet.getCell('A9').border = border; worksheet.getCell('A9').font = { bold: true };
  worksheet.mergeCells('B9:C9'); worksheet.getCell('B9').border = border;
  addSep(10);

  // Per-DUM sections (skip GLOBAL)
  const dumSheets = sliceResult.sheets.filter(s => s.name !== 'GLOBAL');
  dumSheets.forEach((_, i) => {
    const rowStart = 11 + i * 7;
    const hasData = i + 2 < summaryData.length;
    const sd = hasData ? summaryData[i + 2] : null;

    worksheet.getCell(`C${rowStart}`).value = `DUM ${i + 1}`;
    worksheet.getCell(`C${rowStart}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF00' } };
    worksheet.getCell(`C${rowStart}`).border = border;
    worksheet.getCell(`C${rowStart}`).alignment = { horizontal: 'center' };
    worksheet.getCell(`C${rowStart}`).font = { bold: true };

    leftLabels.forEach((lbl, idx) => {
      worksheet.getCell(`A${rowStart+idx+1}`).value = lbl; worksheet.getCell(`A${rowStart+idx+1}`).border = border; worksheet.getCell(`A${rowStart+idx+1}`).font = { bold: true };
      worksheet.getCell(`B${rowStart+idx+1}`).value = sd ? sd[leftMap[lbl]] : ''; worksheet.getCell(`B${rowStart+idx+1}`).border = border; worksheet.getCell(`B${rowStart+idx+1}`).alignment = { horizontal: 'right' };
    });
    rightLabels.forEach((lbl, idx) => {
      worksheet.getCell(`E${rowStart+idx+1}`).value = lbl; worksheet.getCell(`E${rowStart+idx+1}`).border = border; worksheet.getCell(`E${rowStart+idx+1}`).font = { bold: true };
      worksheet.getCell(`F${rowStart+idx+1}`).value = sd ? sd[rightMap[lbl]] : ''; worksheet.getCell(`F${rowStart+idx+1}`).border = border; worksheet.getCell(`F${rowStart+idx+1}`).alignment = { horizontal: 'right' };
    });
    worksheet.mergeCells(`C${rowStart+1}:C${rowStart+4}`);
    worksheet.getCell(`C${rowStart+2}`).border = border;
    addSep(rowStart + 6);
  });

  worksheet.getColumn('A').width = 13; worksheet.getColumn('B').width = 9.5;
  worksheet.getColumn('C').width = 15; worksheet.getColumn('D').hidden = true;
  worksheet.getColumn('E').width = 8;  worksheet.getColumn('F').width = 8;

  return workbook.xlsx.writeBuffer();
}

// ─── SSE stream reader ───────────────────────────────────────────────────────
// Async generator that yields parsed SSE data objects from a fetch Response.
async function* readSSE(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try { yield JSON.parse(line.slice(6)); } catch {}
      }
    }
  }
  if (buf.startsWith('data: ')) {
    try { yield JSON.parse(buf.slice(6)); } catch {}
  }
}

// Build list of all output files (summary, generated_excel, per-DUM xlsx+pdf — no GLOBAL)
async function buildAllFiles(sliceResult, ref, onProgress) {
  const dumSheets = sliceResult.sheets.filter(s => s.name !== 'GLOBAL');
  const total = dumSheets.length + 2; // +summary +generated_excel
  const files = []; // { name, data: ArrayBuffer|Uint8Array }

  const summaryBuf = await buildSummaryWorkbookBuffer(sliceResult);
  files.push({ name: 'summary_file.xlsx', data: summaryBuf });

  const genBuf = await buildGeneratedExcel(sliceResult, ref);
  files.push({ name: 'generated_excel.xlsx', data: genBuf });

  onProgress?.(0, total);

  for (let i = 0; i < dumSheets.length; i++) {
    const sheet = dumSheets[i];
    const xlsBuf = await buildSheetWorkbookBuffer(sheet.data, sheet.name);
    files.push({ name: `${sheet.name}.xlsx`, data: xlsBuf });
    // Same totals as Excelslice's handleGeneratePdf: DDP from the 2-decimal total
    const sheetTotalPrice = parseFloat(sheet.totals.value).toFixed(2);
    const sheetTotalDDP = sliceResult.totalvaluee > 0
      ? Math.round((sliceResult.parvaleur / sliceResult.totalvaluee) * Number(sheetTotalPrice))
      : 0;
    const pdfB64 = await sheetToPdfB64(sheet.data, sheetTotalPrice, sheetTotalDDP, sliceResult.test);
    if (pdfB64) {
      const pdfBytes = Uint8Array.from(atob(pdfB64), c => c.charCodeAt(0));
      files.push({ name: `${sheet.name}.pdf`, data: pdfBytes });
    }
    onProgress?.(i + 1, total);
  }
  return files;
}

// Download as a real folder using File System Access API (Chrome/Edge)
// Falls back to ZIP if not supported or user cancels
async function downloadToFolder(sliceResult, ref, onProgress) {
  const files = await buildAllFiles(sliceResult, ref, onProgress);

  // Try File System Access API — creates actual folder, no extraction needed
  if ('showDirectoryPicker' in window) {
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const subDir = await dirHandle.getDirectoryHandle(ref, { create: true });
      for (const file of files) {
        const fh = await subDir.getFileHandle(file.name, { create: true });
        const writable = await fh.createWritable();
        await writable.write(file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data));
        await writable.close();
      }
      return { method: 'folder' };
    } catch (e) {
      if (e.name === 'AbortError') return { method: 'cancelled' };
      // fall through to ZIP on other errors
    }
  }

  // Fallback: ZIP
  const zip = new JSZip();
  const folder = zip.folder(ref);
  for (const file of files) folder.file(file.name, file.data);
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `${ref}.zip`);
  return { method: 'zip' };
}

// Safe base64 encoder that avoids call-stack overflow on large buffers
function toBase64(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = '';
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

// Save all files directly into the LTA PARTAGE folder via backend
async function saveToFolder(sliceResult, folderPath, ref, onProgress) {
  const files = await buildAllFiles(sliceResult, ref, onProgress);

  const payload = files.map(f => ({
    name: f.name,
    contentB64: toBase64(f.data),
  }));

  const res = await fetch('http://localhost:3000/lta/save-results', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath, files: payload }),
  });
  return res.json();
}

async function downloadSummaryOnly(sliceResult) {
  const buf = await buildSummaryWorkbookBuffer(sliceResult);
  saveAs(new Blob([buf], { type: 'application/octet-stream' }), 'summary_file.xlsx');
}

// Same file as Excelslice's "Download Missing NGP Codes": one description per row
async function downloadMissingNGP(descriptions, ref) {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Missing NGP Codes');
  descriptions.forEach(description => worksheet.addRow([description]));
  worksheet.getColumn(1).width = Math.max(20, ...descriptions.map(d => String(d ?? '').length));
  const buf = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `missing_ngp_codes_${ref}.xlsx`);
}

// ─── exchange rate ────────────────────────────────────────────────────────────

// `attempts` > 1 retries transient failures (rate providers / network glitches)
async function fetchExchangeRate(currency, attempts = 1) {
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(`http://localhost:3000/exchange-rate?from=${currency}`);
      if (!res.ok) throw new Error('non-ok');
      const data = await res.json();
      if (data.rates?.MAD) return data.rates.MAD;
    } catch { /* retry below */ }
    if (i < attempts) await new Promise(r => setTimeout(r, 1000 * i));
  }
  return null;
}

// ─── LTA loading (scan + MAWB extraction + rate) ──────────────────────────────

const RATE_ATTEMPTS = 3;
const SCAN_CONCURRENCY = 3; // LTAs loaded in parallel (each one may call Gemini)

async function runWithConcurrency(items, limit, worker) {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await worker(items[next++]);
  });
  await Promise.all(lanes);
}

// Turn one /lta/scan result into a card
function scanResultToCard(ref, r) {
  const card = makeCard(ref);
  if (!r?.found) {
    return { ...card, status: 'error', error: r?.error || 'Dossier MAWB introuvable.' };
  }
  // Build blob URL from PDF base64
  let pdfBlobUrl = null;
  if (r.pdfB64) {
    const bytes = Uint8Array.from(atob(r.pdfB64), c => c.charCodeAt(0));
    const blob  = new Blob([bytes], { type: 'application/pdf' });
    pdfBlobUrl  = URL.createObjectURL(blob);
  }

  return {
    ...card,
    status: 'ready',
    manifestB64: r.manifestB64,
    manifestName: r.manifestName,
    manifestSrcPath: r.manifestSrcPath || null,
    pdfB64: r.pdfB64,
    pdfName: r.pdfName,
    pdfSrcPath: r.pdfSrcPath || null,
    pdfBlobUrl,
    // Auto-fill currency and fret from extracted metadata (if available)
    currency: r.mawbCurrency || 'HKD',  // default to HKD
    fret: r.fretValue || '',
    warning: r.warning || null,
    manifestMissing: r.manifestMissing || false,
    refMismatch: r.refMismatch || false,
  };
}

// ─── card initial state ───────────────────────────────────────────────────────

function makeCard(ref) {
  return {
    ref,
    status: 'idle',         // idle | loading | ready | processing | done | error
    loadingStep: null,      // text under the skeleton while status === 'loading'
    manifestB64: null,
    manifestName: null,
    manifestSrcPath: null,
    pdfB64: null,
    pdfName: null,
    pdfSrcPath: null,
    pdfBlobUrl: null,
    fret: '',
    currency: 'CNY',
    rate: null,
    rateFetching: false,
    madValue: null,
    sliceResult: null,
    missingNGP: [],         // descriptions still without NGP after the bddngp fallback
    error: null,
    warning: null,
    manifestMissing: false,
    refMismatch: false,
    validation: null,
    blocage: false,
    blocageUsdRate: '',
    blocageHawbs: '',
  };
}

// ─── component ────────────────────────────────────────────────────────────────

export default function Acheminements() {
  const [partagePath, setPartagePath] = useState(
    () => localStorage.getItem('partagePath') || '',
  );
  const [ltaInput, setLtaInput] = useState('');
  const [cards, setCards] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [bulkDownloading, setBulkDownloading] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(null); // { card, done, total }
  const [bulkEmailing, setBulkEmailing] = useState(false);
  const [bulkEmailProgress, setBulkEmailProgress] = useState(null); // { done, total }
  const rateTimers = useRef({});

  // Persist path
  useEffect(() => {
    localStorage.setItem('partagePath', partagePath);
  }, [partagePath]);

  // Cleanup blob URLs on unmount
  useEffect(() => {
    return () => {
      cards.forEach(c => { if (c.pdfBlobUrl) URL.revokeObjectURL(c.pdfBlobUrl); });
    };
  }, []); // eslint-disable-line

  // ── bulk email ───────────────────────────────────────────────────────────

  const handleBulkEmailAll = async () => {
    const readyCards = cards.filter(c => c.sliceResult != null);
    if (!readyCards.length) return;
    setBulkEmailing(true);
    setBulkEmailProgress({ done: 0, total: readyCards.length });

    // Resolve Desktop/Canevas path (same location as bulk save)
    let desktopPath = '';
    try {
      const pathRes = await fetch('http://localhost:3000/lta/desktop-path');
      ({ desktopPath } = await pathRes.json());
    } catch { /* use empty string — will fail gracefully per card */ }

    for (let i = 0; i < readyCards.length; i++) {
      const card = readyCards[i];
      setBulkEmailProgress({ done: i, total: readyCards.length });
      const savedFolderPath = desktopPath ? `${desktopPath}\\MAWB ${card.ref}` : null;
      if (!savedFolderPath) { continue; }
      try {
        await fetch('http://localhost:3000/lta/open-email-draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ref: card.ref, savedFolderPath }),
        });
      } catch { /* continue to next card */ }
      // small delay so Outlook has time to open each draft
      if (i < readyCards.length - 1) await new Promise(r => setTimeout(r, 3000));
    }
    setBulkEmailProgress({ done: readyCards.length, total: readyCards.length });
    setBulkEmailing(false);
  };

  // ── bulk download ────────────────────────────────────────────────────────

  const handleBulkDownloadAll = async () => {
    const readyCards = cards.filter(c => c.sliceResult != null);
    if (!readyCards.length) return;
    try {
      setBulkDownloading(true);
      const pathRes = await fetch('http://localhost:3000/lta/desktop-path');
      const { desktopPath } = await pathRes.json();
      for (let i = 0; i < readyCards.length; i++) {
        const card = readyCards[i];
        setBulkProgress({ card: card.ref, done: i, total: readyCards.length, dumDone: 0, dumTotal: null });
        const folderPath = `${desktopPath}\\MAWB ${card.ref}`;
        const res = await fetch('http://localhost:3000/lta/generate-and-save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sliceResult: card.sliceResult, ref: card.ref, folderPath, manifestSrcPath: card.manifestSrcPath, manifestName: card.manifestName, pdfSrcPath: card.pdfSrcPath, pdfName: card.pdfName }),
        });
        for await (const event of readSSE(res)) {
          if (event.type === 'progress') {
            setBulkProgress(prev => ({ ...prev, dumDone: event.done, dumTotal: event.total }));
          } else if (event.type === 'error') {
            throw new Error(event.message);
          }
        }
      }
    } catch (e) {
      alert(`Erreur: ${e.message}`);
    } finally {
      setBulkDownloading(false);
      setBulkProgress(null);
    }
  };

  // ── helpers ──────────────────────────────────────────────────────────────

  const updateCard = useCallback((ref, patch) => {
    setCards(prev => prev.map(c => c.ref === ref ? { ...c, ...patch } : c));
  }, []);

  // ── scan ─────────────────────────────────────────────────────────────────

  // Load ONE LTA: folder scan + MAWB fret/devise extraction, then the exchange
  // rate. The card stays a skeleton (status 'loading') until both are done.
  // `keep` = fields carried over from the previous card (reimport).
  const loadLta = useCallback(async (ref, keep = {}) => {
    updateCard(ref, { status: 'loading', loadingStep: 'Recherche du dossier et extraction du fret (MAWB)…' });

    let card;
    try {
      const res = await fetch('http://localhost:3000/lta/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partagePath, refs: [ref] }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { results } = await res.json();
      card = scanResultToCard(ref, results?.[0]);
    } catch (err) {
      card = { ...makeCard(ref), status: 'error', error: `Erreur scan : ${err.message}` };
    }
    card = { ...card, ...keep };

    if (card.status === 'ready' && card.fret && !isNaN(parseFloat(card.fret)) && /^[A-Z]{3}$/.test(card.currency)) {
      updateCard(ref, { loadingStep: `Récupération du taux ${card.currency} → MAD…` });
      const rate = await fetchExchangeRate(card.currency, RATE_ATTEMPTS);
      card = { ...card, rate, madValue: rate ? parseFloat(card.fret) * rate : null };
    }

    setCards(prev => prev.map(c => c.ref === ref ? card : c));
  }, [partagePath, updateCard]);

  const handleScan = async () => {
    const refs = [...new Set(ltaInput
      .split(/[\n,]+/)
      .map(r => r.trim())
      .filter(Boolean))];
    if (!refs.length) return;
    if (!partagePath) return alert('Veuillez renseigner le chemin PARTAGE.');

    cards.forEach(c => { if (c.pdfBlobUrl) URL.revokeObjectURL(c.pdfBlobUrl); });
    setCards(refs.map(ref => ({ ...makeCard(ref), status: 'loading' })));
    setScanning(true);
    try {
      await runWithConcurrency(refs, SCAN_CONCURRENCY, ref => loadLta(ref));
    } finally {
      setScanning(false);
    }
  };

  // Re-scan a single LTA (e.g. fret not extracted, rate unavailable, folder fixed)
  const handleReimport = (card) => {
    clearTimeout(rateTimers.current[card.ref]);
    if (card.pdfBlobUrl) URL.revokeObjectURL(card.pdfBlobUrl);
    loadLta(card.ref, {
      blocage: card.blocage,
      blocageUsdRate: card.blocageUsdRate,
      blocageHawbs: card.blocageHawbs,
    });
  };

  // ── exchange rate (debounced per card) ───────────────────────────────────

  const handleFretChange = (ref, value, currency) => {
    updateCard(ref, { fret: value, rate: null, madValue: null });
    clearTimeout(rateTimers.current[ref]);
    if (!value || isNaN(parseFloat(value))) return;

    updateCard(ref, { rateFetching: true });
    rateTimers.current[ref] = setTimeout(async () => {
      const rate = await fetchExchangeRate(currency);
      const mad  = rate ? parseFloat(value) * rate : null;
      updateCard(ref, { rate, madValue: mad, rateFetching: false });
    }, 600);
  };

  const handleCurrencyChange = (ref, currency, currentFret) => {
    const upper = currency.toUpperCase().trim();
    updateCard(ref, { currency: upper, rate: null, madValue: null });
    clearTimeout(rateTimers.current[ref]);
    // only fetch when user has typed/selected a valid 3-letter ISO code
    if (!/^[A-Z]{3}$/.test(upper)) return;
    if (!currentFret || isNaN(parseFloat(currentFret))) return;

    updateCard(ref, { rateFetching: true });
    rateTimers.current[ref] = setTimeout(async () => {
      const rate = await fetchExchangeRate(upper);
      const mad  = rate ? parseFloat(currentFret) * rate : null;
      updateCard(ref, { rate, madValue: mad, rateFetching: false });
    }, 200);
  };

  // ── execute (slice) ──────────────────────────────────────────────────────

  const handleSliceAll = async () => {
    // Skip ref-mismatched cards in bulk (they already show a red banner) so an
    // alert() doesn't block the whole run.
    const pending = cards.filter(c => c.manifestB64 && !c.refMismatch && c.status !== 'processing');
    for (const card of pending) {
      await handleExecute(card);
    }
  };

  const handleExecute = async (card, skipValidation = false) => {
    if (!card.manifestB64) return;
    if (card.refMismatch) {
      return alert(`Référence incohérente pour ${card.ref} : les fichiers dans le dossier ne portent pas la même référence que le dossier. Corrigez le contenu du dossier avant de traiter.`);
    }
    if (!card.madValue && card.madValue !== 0) {
      return alert('Veuillez entrer la valeur Fret et attendre le taux de change.');
    }
    if (card.blocage) {
      // blocageUsdRate is optional — only validate if the user actually entered something
      if (card.blocageUsdRate && isNaN(parseFloat(card.blocageUsdRate))) {
        return alert('Mode BLOCAGE : taux USD→MAD invalide.');
      }
    }

    const bytes = Uint8Array.from(atob(card.manifestB64), c => c.charCodeAt(0));
    // Known layout fixes (e.g. Skynet Connote without "Sender") on an in-memory copy:
    // the manifest in PARTAGE is read-only and is never written.
    const { buffer: manifestBuffer, fixes: layoutFixes } = fixManifestLayout(bytes.buffer);
    updateCard(card.ref, { layoutFixes });

    // ── Validate the manifest structure/data BEFORE slicing ──────────────────
    if (!skipValidation) {
      let validation;
      try {
        validation = validateManifest(manifestBuffer, card.manifestName || `MAWB ${card.ref}`);
      } catch (e) {
        validation = { status: 'BLOCKED', file: card.ref, summary: {}, issues: [{ severity: 'BLOCKER', check: 'validator_error', message: `Erreur de validation : ${e.message}` }] };
      }
      // BLOCKED → don't slice; WARNING → wait for explicit confirmation
      if (validation.status === 'BLOCKED' || validation.status === 'WARNING') {
        updateCard(card.ref, { status: 'ready', validation });
        return;
      }
      updateCard(card.ref, { validation }); // PASS
    }

    updateCard(card.ref, { status: 'processing', error: null });

    try {
      const exclusionWaybills = card.blocage
        ? card.blocageHawbs.split(/[\n,]+/).map(s => s.trim()).filter(Boolean)
        : [];
      const tauxusdOverride = card.blocage && card.blocageUsdRate ? parseFloat(card.blocageUsdRate) : null;
      const sliceResult = sliceManifest(manifestBuffer, card.madValue, exclusionWaybills, tauxusdOverride);

      // Same rule as Excelslice: a line still without NGP blocks generation.
      // No sliceResult is kept, so none of the download/save/email buttons can run.
      const missingNGP = [...new Set(sliceResult.missingNGP)];
      if (missingNGP.length > 0) {
        updateCard(card.ref, {
          status: 'error',
          sliceResult: null,
          missingNGP,
          error: `${missingNGP.length} NGP manquant(s) — génération bloquée. Ajoutez-les dans "Gestion de BDD" puis relancez.`,
        });
        return;
      }
      updateCard(card.ref, { status: 'done', sliceResult, missingNGP: [] });
    } catch (err) {
      updateCard(card.ref, { status: 'error', error: err.message });
    }
  };

  // ── render ───────────────────────────────────────────────────────────────

  return (
    <div className="mt-12 mb-8 flex flex-col gap-6">
      {/* ── Config section ── */}
      <Card>
        <CardHeader variant="gradient" color="gray" className="mb-4 p-6">
          <Typography variant="h6" color="white">
            Acheminements — Traitement LTA
          </Typography>
        </CardHeader>
        <CardBody className="flex flex-col gap-4">
          <div>
            <Typography variant="small" className="mb-1 font-semibold text-blue-gray-700">
              Chemin dossier PARTAGE
            </Typography>
            <Input
              label="Ex: \\\\SERVER\\PARTAGE\\LTA"
              value={partagePath}
              onChange={e => setPartagePath(e.target.value)}
              className="font-mono text-sm"
            />
          </div>

          <div>
            <Typography variant="small" className="mb-1 font-semibold text-blue-gray-700">
              Références LTA (une par ligne ou séparées par virgule)
            </Typography>
            <Textarea
              label="Ex: 89001234, 89001235"
              value={ltaInput}
              onChange={e => setLtaInput(e.target.value)}
              rows={3}
            />
          </div>

          <div>
            <Button
              color="blue"
              onClick={handleScan}
              disabled={scanning}
              className="flex items-center gap-2"
            >
              {scanning && <Spinner className="h-4 w-4" />}
              {scanning ? 'Recherche...' : 'Charger les dossiers'}
            </Button>
          </div>
        </CardBody>
      </Card>

      {/* ── LTA Cards (skeleton until fret + rate are loaded) ── */}
      {cards.map(card => card.status === 'loading' ? (
        <LtaCardSkeleton key={card.ref} card={card} />
      ) : (
        <LtaCard
          key={card.ref}
          card={card}
          partagePath={partagePath}
          onFretChange={(val) => handleFretChange(card.ref, val, card.currency)}
          onCurrencyChange={(cur) => handleCurrencyChange(card.ref, cur, card.fret)}
          onBlocageChange={(patch) => updateCard(card.ref, patch)}
          onExecute={() => handleExecute(card)}
          onConfirmWarnings={() => handleExecute(card, true)}
          onReimport={() => handleReimport(card)}
        />
      ))}

      {/* ── Action Bar — bottom (visible once any manifest is loaded) ── */}
      {cards.some(c => c.manifestB64) && (
        <Card className="border border-blue-gray-100 shadow-sm sticky bottom-4">
          <CardBody className="flex flex-wrap items-center gap-3 py-4 px-6">
            <Button
              color="green"
              disabled={cards.some(c => c.status === 'processing')}
              onClick={handleSliceAll}
              className="flex items-center gap-2"
            >
              {cards.some(c => c.status === 'processing') && <Spinner className="h-4 w-4" />}
              {`▶ Découper tous (${cards.filter(c => c.manifestB64).length} LTA)`}
            </Button>
            {cards.some(c => c.sliceResult) && (
              <Button
                color="indigo"
                disabled={bulkDownloading}
                onClick={handleBulkDownloadAll}
                className="flex items-center gap-2"
              >
                {bulkDownloading && <Spinner className="h-4 w-4" />}
                {bulkDownloading
                  ? `${bulkProgress?.card ?? ''} — LTA ${(bulkProgress?.done ?? 0) + 1}/${bulkProgress?.total ?? '?'} · fichier ${bulkProgress?.dumDone ?? 0}/${bulkProgress?.dumTotal ?? '?'}…`
                  : `⬇ Enregistrer tout — Bureau/Canevas (${cards.filter(c => c.sliceResult).length} LTA)`}
              </Button>
            )}
            {cards.some(c => c.sliceResult) && (
              <Button
                color="blue"
                disabled={bulkEmailing}
                onClick={handleBulkEmailAll}
                className="flex items-center gap-2"
              >
                {bulkEmailing ? (
                  <Spinner className="h-4 w-4" />
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                  </svg>
                )}
                {bulkEmailing
                  ? `Email ${(bulkEmailProgress?.done ?? 0) + 1}/${bulkEmailProgress?.total ?? '?'} — préparation…`
                  : `Envoyer tous les canevas (${cards.filter(c => c.sliceResult).length} LTA)`}
              </Button>
            )}
            {cards.some(c => c.sliceResult) && !bulkDownloading && (
              <Typography variant="small" className="text-blue-gray-400 text-xs">
                Enregistre dans Bureau\Canevas\MAWB &lt;réf&gt;\
              </Typography>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

// ─── LTA Card sub-component ───────────────────────────────────────────────────

function ManifestValidationPanel({ validation, onConfirm }) {
  const { status, summary, issues } = validation;
  const blocked = status === 'BLOCKED';

  return (
    <div className={`rounded-lg border p-3 text-sm ${blocked ? 'bg-red-50 border-red-300 text-red-800' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
      <div className="flex items-center gap-2 font-semibold mb-1">
        <span>{blocked ? '❌' : '⚠️'}</span>
        <span>
          {blocked
            ? `Ce manifeste ne peut pas être traité — ${issues.length} problème(s) détecté(s)`
            : `${issues.length} avertissement(s) à vérifier avant de continuer`}
        </span>
      </div>

      {summary && (
        <div className="text-xs opacity-80 mb-2">
          {summary.data_rows != null && <>Lignes de données : <b>{summary.data_rows}</b>. </>}
          {summary.declared_positions != null && summary.actual_distinct_waybills != null && (
            <>Positions déclarées : <b>{summary.declared_positions}</b> / LTA distinctes : <b>{summary.actual_distinct_waybills}</b>. </>
          )}
        </div>
      )}

      <ul className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
        {issues.map((it, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className={`mt-0.5 shrink-0 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${it.severity === 'BLOCKER' ? 'bg-red-200 text-red-800' : 'bg-amber-200 text-amber-900'}`}>
              {it.severity === 'BLOCKER' ? 'BLOQUANT' : 'AVERT.'}
            </span>
            <span className="leading-snug">{it.message}</span>
          </li>
        ))}
      </ul>

      {blocked ? (
        <p className="mt-2 text-xs font-medium">Corrigez le manifeste à la source, puis relancez le scan.</p>
      ) : (
        <button
          onClick={onConfirm}
          className="mt-3 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition"
        >
          J'ai vérifié les avertissements — continuer quand même
        </button>
      )}
    </div>
  );
}

// Placeholder shown while an LTA is loading (scan + fret extraction + rate) —
// same layout as LtaCard so nothing jumps when the real card replaces it.
function LtaCardSkeleton({ card }) {
  const bar = 'rounded bg-blue-gray-100';
  return (
    <Card className="border border-blue-gray-100">
      <CardBody className="flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between">
          <Typography variant="h6" color="blue-gray">
            LTA — {card.ref}
          </Typography>
          <Chip value="Chargement..." color="amber" size="sm" variant="ghost" />
        </div>
        <div className="flex items-center gap-2 text-sm text-blue-gray-500">
          <Spinner className="h-3 w-3" /> {card.loadingStep || 'Chargement…'}
        </div>
        <div className="grid gap-6 animate-pulse" style={{ gridTemplateColumns: '1fr 3fr' }}>
          <div className="flex flex-col gap-4">
            <div className={`h-3 w-2/3 ${bar}`} />
            <div className="flex flex-col gap-2">
              <div className={`h-3 w-1/3 ${bar}`} />
              <div className={`h-10 w-full ${bar} rounded-lg`} />
            </div>
            <div className="flex flex-col gap-2">
              <div className={`h-3 w-1/4 ${bar}`} />
              <div className={`h-10 w-full ${bar} rounded-lg`} />
            </div>
            <div className={`h-3 w-1/2 ${bar}`} />
            <div className={`h-9 w-44 ${bar} rounded-lg`} />
          </div>
          <div className="flex flex-col gap-2">
            <div className={`h-3 w-1/3 ${bar}`} />
            <div className="w-full rounded border border-blue-gray-100 bg-blue-gray-50" style={{ height: '320px' }} />
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

function LtaCard({ card, onFretChange, onCurrencyChange, onExecute, onBlocageChange, onConfirmWarnings, onReimport, partagePath }) {
  const [downloading, setDownloading] = useState(false);
  const [downloadingIdx, setDownloadingIdx] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState(null); // { saved, errors }
  const [progress, setProgress] = useState(null); // { done, total }
  const [emailing, setEmailing] = useState(false);
  const [savedFolderPath, setSavedFolderPath] = useState(null);

  const handleOpenEmailDraft = async () => {
    if (!card.sliceResult) return;
    setEmailing(true);
    try {
      // Use individual-save path if available, otherwise fall back to Desktop/Canevas (bulk save location)
      let folderPath = savedFolderPath;
      if (!folderPath) {
        const pathRes = await fetch('http://localhost:3000/lta/desktop-path');
        const { desktopPath } = await pathRes.json();
        folderPath = `${desktopPath}\\MAWB ${card.ref}`;
      }
      const res = await fetch('http://localhost:3000/lta/open-email-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: card.ref, savedFolderPath: folderPath }),
      });
      if (!res.ok) {
        const err = await res.json();
        alert('Erreur: ' + (err.error || 'Impossible d\'ouvrir Outlook'));
      }
    } catch (e) {
      alert('Erreur: ' + e.message);
    } finally {
      setEmailing(false);
    }
  };

  const handleDownloadAll = async () => {
    if (!card.sliceResult) return;
    setDownloading(true);
    setProgress(null);
    try {
      await downloadToFolder(card.sliceResult, card.ref, (done, total) => setProgress({ done, total }));
    } finally {
      setDownloading(false);
      setProgress(null);
    }
  };

  const handleDownloadSummary = async () => {
    if (!card.sliceResult) return;
    setDownloading(true);
    try {
      await downloadSummaryOnly(card.sliceResult);
    } finally {
      setDownloading(false);
    }
  };

  const handleSaveToFolder = async () => {
    if (!card.sliceResult || !partagePath) return;
    const folderPath = partagePath.replace(/[\\/]+$/, '') + '\\MAWB ' + card.ref;
    setSaving(true);
    setSaveResult(null);
    setProgress(null);
    try {
      const res = await fetch('http://localhost:3000/lta/generate-and-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sliceResult: card.sliceResult, ref: card.ref, folderPath, manifestSrcPath: card.manifestSrcPath, manifestName: card.manifestName, pdfSrcPath: card.pdfSrcPath, pdfName: card.pdfName }),
      });
      let result = null;
      for await (const event of readSSE(res)) {
        if (event.type === 'progress') {
          setProgress({ done: event.done, total: event.total });
        } else if (event.type === 'done') {
          result = event;
        } else if (event.type === 'error') {
          throw new Error(event.message);
        }
      }
      setSaveResult(result);
      if (result && !result.errors?.length) setSavedFolderPath(folderPath);
    } catch (e) {
      setSaveResult({ saved: [], errors: [{ name: '—', error: e.message }] });
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  const handleDownloadSheet = async (sheetData, sheetName, idx) => {
    setDownloadingIdx(idx);
    try {
      await downloadSingleSheet(sheetData, sheetName);
    } finally {
      setDownloadingIdx(null);
    }
  };

  const statusColor = {
    idle: 'blue-gray',
    loading: 'amber',
    ready: 'blue',
    processing: 'amber',
    done: 'green',
    error: 'red',
  }[card.status] || 'blue-gray';

  const statusLabel = {
    idle: 'En attente',
    loading: 'Chargement...',
    ready: 'Prêt',
    processing: 'Traitement...',
    done: 'Terminé',
    error: 'Erreur',
  }[card.status] || card.status;

  // Why this LTA should be reimported (null → no "Réimporter" button)
  let reimportReason = null;
  if (card.status === 'error' && !card.missingNGP?.length) { // missing NGP → "Relancer le découpage" instead
    reimportReason = 'Corrigez le dossier si besoin, puis réimportez cette LTA.';
  } else if (card.status === 'ready' && !card.rateFetching) {
    if (!card.fret) reimportReason = "Fret non récupéré depuis le MAWB — saisissez-le ou réimportez cette LTA.";
    else if (card.rate == null) reimportReason = `Taux de change ${card.currency} → MAD indisponible.`;
    else if (card.warning) reimportReason = 'Après correction du dossier, réimportez cette LTA.';
  }

  return (
    <Card className="border border-blue-gray-100">
      <CardBody className="flex flex-col gap-3 p-5">
        {/* Header row */}
        <div className="flex items-center justify-between">
          <Typography variant="h6" color="blue-gray">
            LTA — {card.ref}
          </Typography>
          <Chip value={statusLabel} color={statusColor} size="sm" variant="ghost" />
        </div>

        {card.status === 'error' && (
          <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700 border border-red-200">
            {card.error}
            {card.missingNGP?.length > 0 && (
              <div className="mt-2 flex flex-col gap-2">
                <ul className="list-disc pl-5 max-h-32 overflow-y-auto">
                  {card.missingNGP.map((d, i) => <li key={i}>{d || '(description vide)'}</li>)}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    color="red"
                    variant="outlined"
                    onClick={() => downloadMissingNGP(card.missingNGP, card.ref)}
                  >
                    Télécharger les NGP manquants
                  </Button>
                  {/* After adding the codes in "Gestion de BDD": slice again without a full reimport */}
                  <Button size="sm" color="green" variant="outlined" onClick={onExecute}>
                    Relancer le découpage
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {card.warning && (() => {
          const critical = card.manifestMissing || card.refMismatch;
          const label = card.refMismatch
            ? 'Référence incohérente.'
            : card.manifestMissing
            ? 'Manifeste manquant.'
            : 'PDF MAWB manquant.';
          return (
            <div className={`flex items-start gap-2 rounded-lg p-3 text-sm border ${
              critical ? 'bg-red-50 text-red-800 border-red-300' : 'bg-amber-50 text-amber-800 border-amber-300'
            }`}>
              <svg xmlns="http://www.w3.org/2000/svg" className={`h-5 w-5 flex-shrink-0 ${critical ? 'text-red-500' : 'text-amber-500'}`} viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
              </svg>
              <span><strong>{label}</strong> {card.warning}</span>
            </div>
          );
        })()}

        {reimportReason && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
            <span>{reimportReason}</span>
            <Button
              size="sm"
              color="amber"
              variant="outlined"
              onClick={onReimport}
              className="flex items-center gap-2"
            >
              ↻ Réimporter cette LTA
            </Button>
          </div>
        )}

        {(card.status === 'ready' || card.status === 'done') && (
          <div className="grid gap-6" style={{ gridTemplateColumns: '1fr 3fr' }}>
            {/* ── LEFT column: converter + results ── */}
            <div className="flex flex-col gap-4">
              {/* Manifest info */}
              <Typography variant="small" className="text-blue-gray-500">
                Manifest : {card.manifestName ?? '—'}
              </Typography>

              {/* Fret + Currency — stacked vertically */}
              <div className="flex flex-col gap-3">
                <div>
                  <Typography variant="small" className="mb-1 font-medium text-blue-gray-600">
                    Valeur Fret
                  </Typography>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={card.fret}
                    onChange={e => onFretChange(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-lg border border-blue-gray-300 px-3 py-2 text-sm text-blue-gray-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <Typography variant="small" className="mb-1 font-medium text-blue-gray-600">
                    Devise
                  </Typography>
                  <input
                    type="text"
                    value={card.currency}
                    onChange={e => onCurrencyChange(e.target.value)}
                    placeholder="CNY"
                    maxLength={3}
                    className="w-full rounded-lg border border-blue-gray-300 px-3 py-2 text-sm text-blue-gray-800 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 bg-white uppercase"
                  />
                </div>

                {/* BLOCAGE toggle */}
                {card.status !== 'done' && (
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={card.blocage}
                      onChange={e => onBlocageChange({ blocage: e.target.checked })}
                      className="h-4 w-4 rounded border-blue-gray-400 accent-red-600"
                    />
                    <span className="text-sm font-semibold text-red-700">Mode BLOCAGE</span>
                  </label>
                )}

                {/* BLOCAGE inputs — only shown when checked */}
                {card.blocage && card.status !== 'done' && (
                  <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-3">
                    <div>
                      <Typography variant="small" className="mb-1 font-medium text-red-700">
                        Taux USD → MAD (Badr) <span className="font-normal text-red-400">(optionnel)</span>
                      </Typography>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={card.blocageUsdRate}
                        onChange={e => onBlocageChange({ blocageUsdRate: e.target.value })}
                        placeholder="Ex : 10.12"
                        className="w-full rounded-lg border border-red-300 px-3 py-2 text-sm text-blue-gray-800 outline-none focus:border-red-500 focus:ring-1 focus:ring-red-400 bg-white"
                      />
                    </div>
                    <div>
                      <Typography variant="small" className="mb-1 font-medium text-red-700">
                        HAWB bloqués (un par ligne)
                      </Typography>
                      <textarea
                        rows={5}
                        value={card.blocageHawbs}
                        onChange={e => onBlocageChange({ blocageHawbs: e.target.value })}
                        placeholder={"MA052205392R\nMA052190902R\nMA052198716R"}
                        className="w-full rounded-lg border border-red-300 px-3 py-2 text-xs font-mono text-blue-gray-800 outline-none focus:border-red-500 focus:ring-1 focus:ring-red-400 bg-white resize-y"
                      />
                      {card.blocageHawbs && (
                        <p className="mt-1 text-xs text-red-600">
                          {card.blocageHawbs.split(/[\n,]+/).filter(s => s.trim()).length} HAWB(s) saisis
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Live rate */}
              <div className="text-sm">
                {card.rateFetching && (
                  <span className="flex items-center gap-1 text-blue-gray-500">
                    <Spinner className="h-3 w-3" /> Chargement du taux...
                  </span>
                )}
                {!card.rateFetching && card.rate != null && (
                  <span className="text-blue-gray-700">
                    1 {card.currency} = {card.rate.toFixed(4)} MAD
                    {card.madValue != null && (
                      <span className="ml-3 font-bold text-blue-800">
                        → {card.madValue.toFixed(2)} MAD
                      </span>
                    )}
                  </span>
                )}
                {!card.rateFetching && card.rate == null && card.fret && (
                  <span className="text-red-500">Taux indisponible</span>
                )}
              </div>

              {/* Automatic layout fix applied to the in-memory copy of the manifest */}
              {card.layoutFixes?.length > 0 && (
                <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
                  {card.layoutFixes.map((f, i) => <div key={i}>ℹ️ {f}</div>)}
                </div>
              )}

              {/* Manifest validation result */}
              {card.validation && card.validation.status !== 'PASS' && card.status !== 'done' && (
                <ManifestValidationPanel
                  validation={card.validation}
                  onConfirm={onConfirmWarnings}
                />
              )}

              {/* Execute button */}
              {card.status !== 'done' && (
                <Button
                  color="green"
                  size="sm"
                  onClick={onExecute}
                  disabled={card.status === 'processing' || !card.madValue}
                  className="flex items-center gap-2 w-fit"
                >
                  {card.status === 'processing' && <Spinner className="h-4 w-4" />}
                  {card.status === 'processing'
                    ? 'Traitement...'
                    : card.validation?.status === 'BLOCKED'
                    ? 'Revalider le découpage'
                    : 'Exécuter le découpage'}
                </Button>
              )}

              {/* Download section — shown after slice */}
              {card.status === 'done' && card.sliceResult && (
                <div className="flex flex-col gap-3 border-t border-blue-gray-100 pt-3">
                  <Typography variant="small" className="font-semibold text-blue-gray-700">
                    Téléchargements — {card.sliceResult.sheets.length} feuille(s)
                    {card.sliceResult.missingNGP?.length > 0 && (
                      <span className="ml-2 text-orange-600">
                        ⚠ {card.sliceResult.missingNGP.length} NGP manquant(s)
                      </span>
                    )}
                  </Typography>

                  {/* Per-sheet buttons */}
                  <div className="flex flex-wrap gap-2">
                    {card.sliceResult.sheets
                      .filter(sheet => sheet.name !== 'GLOBAL')
                      .map((sheet, idx) => (
                      <Button
                        key={sheet.name}
                        size="sm"
                        variant="outlined"
                        color="blue"
                        disabled={downloadingIdx === idx}
                        onClick={() => handleDownloadSheet(sheet.data, sheet.name, idx)}
                        className="flex items-center gap-1"
                      >
                        {downloadingIdx === idx && <Spinner className="h-3 w-3" />}
                        {sheet.name} ↓
                      </Button>
                    ))}
                  </div>

                  {/* Bulk action buttons */}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      color="blue-gray"
                      disabled={downloading}
                      onClick={handleDownloadAll}
                      className="flex items-center gap-2"
                    >
                      {downloading && <Spinner className="h-4 w-4" />}
                      {downloading && progress
                        ? `ZIP en cours… (${progress.done}/${progress.total})`
                        : 'Tout télécharger (.zip)'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outlined"
                      color="blue-gray"
                      disabled={downloading || saving}
                      onClick={handleDownloadSummary}
                    >
                      Résumé uniquement
                    </Button>
                    {/* GLOBAL sheet — same file as Excelslice's "Download Excel file GLOBAL" */}
                    {(() => {
                      const globalSheet = card.sliceResult.sheets.find(s => s.name === 'GLOBAL');
                      if (!globalSheet) return null;
                      return (
                        <Button
                          size="sm"
                          variant="outlined"
                          color="blue-gray"
                          disabled={downloading || saving || downloadingIdx === 'GLOBAL'}
                          onClick={() => handleDownloadSheet(globalSheet.data, 'GLOBAL', 'GLOBAL')}
                          className="flex items-center gap-2"
                        >
                          {downloadingIdx === 'GLOBAL' && <Spinner className="h-3 w-3" />}
                          Excel GLOBAL ↓
                        </Button>
                      );
                    })()}
                    <Button
                      size="sm"
                      color="teal"
                      disabled={saving || downloading}
                      onClick={handleSaveToFolder}
                      className="flex items-center gap-2"
                    >
                      {saving && <Spinner className="h-4 w-4" />}
                      {saving && progress
                        ? `Sauvegarde… (${progress.done}/${progress.total})`
                        : 'Sauvegarder dans dossier'}
                    </Button>
                    <Button
                      size="sm"
                      color="blue"
                      disabled={!card.sliceResult || emailing}
                      onClick={handleOpenEmailDraft}
                      className="flex items-center gap-2"
                    >
                      {emailing ? (
                        <Spinner className="h-4 w-4" />
                      ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                        </svg>
                      )}
                      {emailing ? 'Ouverture…' : 'Envoyer par email'}
                    </Button>
                  </div>

                  {/* Save result feedback */}
                  {saveResult && (
                    <div className={`rounded-lg p-3 text-sm border ${
                      saveResult.errors?.length
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-green-50 border-green-200 text-green-700'
                    }`}>
                      {saveResult.saved?.length > 0 && (
                        <div>✓ {saveResult.saved.length} fichier(s) sauvegardé(s) dans le dossier LTA</div>
                      )}
                      {saveResult.errors?.map((e, i) => (
                        <div key={i}>✗ {e.name}: {e.error}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── RIGHT column: PDF preview ── */}
            <div className="flex flex-col gap-1">
              {card.pdfBlobUrl ? (
                <>
                  <Typography variant="small" className="font-semibold text-blue-gray-700">
                    Aperçu MAWB — {card.pdfName}
                  </Typography>
                  <iframe
                    src={card.pdfBlobUrl}
                    title={`MAWB PDF ${card.ref}`}
                    className="w-full rounded border border-blue-gray-200"
                    style={{ height: '620px' }}
                  />
                </>
              ) : (
                <div className="flex items-center justify-center h-40 rounded border border-dashed border-blue-gray-200 text-blue-gray-400 text-sm">
                  Pas d'aperçu disponible
                </div>
              )}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
