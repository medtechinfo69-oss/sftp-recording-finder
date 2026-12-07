const crypto = require('crypto');
const express = require('express');
const archiver = require('archiver');
const multer = require('multer');
const ExcelJS = require('exceljs');
const config = require('../config');
const { requireAuth } = require('../auth');
const { logDownload } = require('../logger');
const { normalizePhoneQuery, getExtension, parseRecordingFilename } = require('../recordingParser');
const {
  listRecordings,
  assertSafeFilename,
  openFileStream,
  openConnection,
  findRecordingPath,
  searchRecordingIndex,
  searchRecordingMatches,
} = require('../sftpService');

const router = express.Router();

function sanitizeLimit(value, fallback, max) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
}

function parseDateInput(value) {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return value;
}

function sortRecordings(items, sortBy, order) {
  const dir = order === 'asc' ? 1 : -1;
  const copy = [...items];
  copy.sort((a, b) => {
    let av;
    let bv;
    switch (sortBy) {
      case 'date':
      case 'timestamp':
        av = a.timestamp; bv = b.timestamp; break;
      case 'phone':
        av = a.phone || ''; bv = b.phone || ''; break;
      case 'callId':
        av = a.callId || ''; bv = b.callId || ''; break;
      case 'field1':
        av = a.field1 || ''; bv = b.field1 || ''; break;
      case 'size':
        av = a.size ?? -1; bv = b.size ?? -1; break;
      case 'filename':
        av = a.filename || ''; bv = b.filename || ''; break;
      default:
        av = a.timestamp; bv = b.timestamp;
    }
    if (av < bv) return -1 * dir;
    if (av > bv) return 1 * dir;
    return a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0;
  });
  return copy;
}

function contentTypeFor(filename) {
  const ext = getExtension(filename);
  switch (ext) {
    case '.mp3': return 'audio/mpeg';
    case '.wav': return 'audio/wav';
    case '.ogg': return 'audio/ogg';
    case '.m4a': return 'audio/mp4';
    case '.flac': return 'audio/flac';
    case '.aac': return 'audio/aac';
    default: return 'application/octet-stream';
  }
}

function publicErrorMessage(err, fallback) {
  const msg = err && err.message ? String(err.message) : '';
  // Surface connection/protocol hints - they are actionable and contain no credentials.
  if (/connection failed|Timed out|handshake|getConnection|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(msg)) {
    return msg;
  }
  return fallback;
}

// --- Import store (in-memory, TTL) ---------------------------------------------
// A lightweight store for imported XLSX rows + their match results. The browser
// only holds an opaque id in an httpOnly cookie; all data stays on the server.
const IMPORT_TTL_MS = 60 * 60 * 1000;
const imports = new Map();
const MAX_IMPORTS = 50;

function pruneImports() {
  const now = Date.now();
  for (const [id, rec] of imports) {
    if (now - rec.createdAt > IMPORT_TTL_MS) imports.delete(id);
  }
  while (imports.size > MAX_IMPORTS) {
    const oldest = imports.keys().next().value;
    imports.delete(oldest);
  }
}

function getImportId(req) {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === 'srf_import') return part.slice(eq + 1).trim();
  }
  return null;
}

function importKey(agentCode, phoneNorm) {
  return `${agentCode}|${phoneNorm}`;
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function toPublicRecording(r) {
  return {
    filename: r.filename,
    field1: r.field1,
    dateRaw: r.dateRaw,
    dateFormatted: r.dateFormatted,
    timeFormatted: r.timeFormatted,
    timestamp: r.timestamp,
    callId: r.callId,
    phone: r.phone,
    size: r.size,
  };
}

// GET /api/recordings/filenames - every filename matching the filters (for "select all" + export).
router.get('/recordings/filenames', requireAuth, async (req, res) => {
  try {
    const phoneQuery = normalizePhoneQuery(req.query.phone || '');
    const dateFrom = parseDateInput(req.query.dateFrom || '');
    const dateTo = parseDateInput(req.query.dateTo || '');
    const filtered = await searchRecordingIndex(phoneQuery, dateFrom, dateTo);
    res.json({ filenames: filtered.map((r) => r.filename), total: filtered.length });
  } catch (err) {
    console.error('[recordings] filenames error:', err.message);
    res.status(502).json({ error: publicErrorMessage(err, 'Failed to list recordings') });
  }
});

// GET /api/recordings - search/list recordings. Only lists directory via SFTP, never downloads files.
router.get('/recordings', requireAuth, async (req, res) => {
  try {
    const phoneQuery = normalizePhoneQuery(req.query.phone || '');
    const dateFrom = parseDateInput(req.query.dateFrom || '');
    const dateTo = parseDateInput(req.query.dateTo || '');
    const limit = sanitizeLimit(req.query.limit, 200, 1000);
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
    const sortBy = String(req.query.sort || 'timestamp');
    const order = String(req.query.order || 'desc') === 'asc' ? 'asc' : 'desc';

    const filtered = await searchRecordingIndex(phoneQuery, dateFrom, dateTo);
    const isDefaultOrder = (sortBy === 'timestamp' || sortBy === 'date') && order === 'desc';
    const sorted = isDefaultOrder ? filtered : sortRecordings(filtered, sortBy, order);
    const total = sorted.length;
    const pageItems = sorted.slice(offset, offset + limit).map(toPublicRecording);

    res.json({
      items: pageItems,
      total,
      offset,
      limit,
      hasMore: offset + pageItems.length < total,
    });
  } catch (err) {
    console.error('[recordings] list error:', err.message);
    res.status(502).json({ error: publicErrorMessage(err, 'Failed to list recordings') });
  }
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function normalizeHeader(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findColumnIndex(headers, candidates) {
  const normalized = headers.map(normalizeHeader);
  for (const cand of candidates) {
    const idx = normalized.indexOf(cand);
    if (idx !== -1) return idx;
  }
  // Fallback: partial contains match
  for (let i = 0; i < normalized.length; i++) {
    for (const cand of candidates) {
      if (normalized[i].includes(cand) || cand.includes(normalized[i])) return i;
    }
  }
  return -1;
}

function cellToString(value) {
  if (value == null) return '';
  if (typeof value === 'number') return String(value);
  return String(value).trim();
}

// POST /api/recordings/import-xlsx - upload XLSX with "Phone Number" and "Agent Code" columns,
// find recordings matching BOTH phone and agent code.
router.post('/recordings/import-xlsx', requireAuth, (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg = /File too large/i.test(uploadErr.message) ? 'File too large (max 5 MB)' : (uploadErr.message || 'Upload failed');
      return res.status(400).json({ error: msg });
    }
    try {
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'Missing XLSX file' });
      }
      const name = (req.file.originalname || '').toLowerCase();
      if (!name.endsWith('.xlsx')) {
        return res.status(400).json({ error: 'Only .xlsx files are supported' });
      }

      let workbook;
      try {
        workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(req.file.buffer);
      } catch (_) {
        return res.status(400).json({ error: 'Invalid XLSX file' });
      }
      const sheet = workbook.worksheets[0];
      if (!sheet) return res.status(400).json({ error: 'XLSX file has no sheets' });
      const rows = [];
      sheet.eachRow({ includeEmpty: true }, (row) => {
        const values = row.values.slice(1).map((value) => {
          if (value == null) return '';
          if (typeof value === 'object' && value.text != null) return String(value.text);
          return String(value);
        });
        rows.push(values);
      });
      if (!rows || rows.length < 2) {
        return res.status(400).json({ error: 'XLSX file must contain a header row and at least one data row' });
      }

      const headers = Array.isArray(rows[0]) ? rows[0] : [];
      const phoneIdx = findColumnIndex(headers, ['phone number', 'phone', 'numero', 'numero de telephone', 'telephone', 'tel']);
      const agentIdx = findColumnIndex(headers, ['agent code', 'agent', 'code agent', 'agentcode']);
      if (phoneIdx === -1 || agentIdx === -1) {
        return res.status(400).json({ error: 'XLSX must contain columns "Phone Number" and "Agent Code"' });
      }

      const importRows = [];
      for (let i = 1; i < rows.length; i++) {
        const row = Array.isArray(rows[i]) ? rows[i] : [];
        const phoneRaw = cellToString(row[phoneIdx]);
        const agentRaw = cellToString(row[agentIdx]);
        if (!phoneRaw && !agentRaw) continue;
        const phoneNorm = normalizePhoneQuery(phoneRaw);
        const agentCode = agentRaw.trim();
        if (!phoneNorm || !agentCode) continue;
        importRows.push({ phoneRaw, agentCode, phoneNorm, rowNumber: i + 1 });
      }

      if (importRows.length === 0) {
        return res.status(400).json({ error: 'No valid rows found in XLSX file' });
      }

      const seenKeys = new Set();
      let duplicateRows = 0;
      for (const imp of importRows) {
        const key = importKey(imp.agentCode, imp.phoneNorm);
        if (seenKeys.has(key)) duplicateRows++;
        else seenKeys.add(key);
      }

      pruneImports();
      const importId = crypto.randomUUID();
      imports.set(importId, {
        rows: importRows,
        meta: {
          totalRows: rows.length - 1,
          importedRows: importRows.length,
          duplicateRows,
          uniqueRows: seenKeys.size,
          invalidRows: Math.max(0, rows.length - 1 - importRows.length),
        },
        results: null,
        createdAt: Date.now(),
      });

      res.cookie('srf_import', importId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProduction,
        maxAge: IMPORT_TTL_MS,
        path: '/',
      });

      return res.json({
        items: [],
        total: 0,
        imported: true,
        importId,
        ...imports.get(importId).meta,
      });
    } catch (err) {
      console.error('[import-xlsx] error:', err.message);
      return res.status(502).json({ error: publicErrorMessage(err, 'Failed to import XLSX') });
    }
  });
});

// POST /api/recordings/import-xlsx/search - search an already imported XLSX file.
router.post('/recordings/import-xlsx/search', requireAuth, async (req, res) => {
  try {
    pruneImports();
    const importId = getImportId(req);
    const importRec = importId && imports.get(importId);
    if (!importRec || !Array.isArray(importRec.rows) || importRec.rows.length === 0) {
      return res.status(400).json({ error: 'No XLSX import is loaded. Import an XLSX file first.' });
    }

    if (importRec.results) {
      return res.json({
        items: importRec.results.items,
        total: importRec.results.items.length,
        importedRows: importRec.rows.length,
        totalRows: importRec.meta.totalRows,
        duplicateRows: importRec.meta.duplicateRows,
        uniqueRows: importRec.meta.uniqueRows,
        foundRows: importRec.results.foundRows,
        notFoundRows: importRec.results.notFoundRows,
        invalidRows: importRec.meta.invalidRows,
        missing: importRec.results.missing,
      });
    }

    // Deduplicate first (sequential, exact counts), then resolve matches in parallel
    // instead of one SFTP-backed lookup at a time.
    const uniqueRows = new Map();
    let duplicateRows = 0;
    for (const imp of importRec.rows) {
      const key = importKey(imp.agentCode, imp.phoneNorm);
      if (uniqueRows.has(key)) { duplicateRows += 1; continue; }
      uniqueRows.set(key, imp);
    }

    const missing = [];
    const matchedByFilename = new Map();

    await mapWithConcurrency(Array.from(uniqueRows.values()), 8, async (imp) => {
      const candidates = await searchRecordingMatches(imp.phoneNorm, imp.agentCode);
      if (candidates.length === 0) {
        if (missing.length < 500) missing.push({ phone: imp.phoneRaw, agentCode: imp.agentCode, rowNumber: imp.rowNumber });
        return;
      }
      for (const rec of candidates) {
        if (!matchedByFilename.has(rec.filename)) {
          matchedByFilename.set(rec.filename, { ...rec, matchedAgentCode: imp.agentCode });
        }
      }
    });

    const items = Array.from(matchedByFilename.values());
    items.sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0));
    const foundKeys = uniqueRows.size - missing.length;

    importRec.results = {
      items,
      foundRows: foundKeys,
      notFoundRows: missing.length,
      missing,
      foundAt: Date.now(),
    };

    return res.json({
      items,
      total: items.length,
      importedRows: importRec.rows.length,
      totalRows: importRec.meta.totalRows,
      duplicateRows,
      uniqueRows: uniqueRows.size,
      foundRows: foundKeys,
      notFoundRows: missing.length,
      invalidRows: importRec.meta.invalidRows,
      missing: missing.slice(0, 500),
    });
  } catch (err) {
    console.error('[import-xlsx search] error:', err.message);
    return res.status(502).json({ error: 'Unable to search the imported numbers. Please retry.' });
  }
});

// GET /api/recordings/import-xlsx/not-found.xlsx - export all numbers not found after an import.
router.get('/recordings/import-xlsx/not-found.xlsx', requireAuth, async (req, res) => {
  pruneImports();
  const importId = getImportId(req);
  const importRec = importId && imports.get(importId);
  if (!importRec || !Array.isArray(importRec.rows) || importRec.rows.length === 0) {
    return res.status(400).json({ error: 'No XLSX import is loaded. Import an XLSX file first.' });
  }

  try {
    // Use the stored search results when available - no SFTP round-trips, instant export.
    let missing = importRec.results
      ? importRec.results.missing.map((m) => ({
          'Phone Number': m.phone,
          'Agent Code': m.agentCode,
          'Excel Row': m.rowNumber,
        }))
      : null;
    if (missing === null) {
      missing = [];
      const seen = new Map();
      for (const imp of importRec.rows) {
        const key = importKey(imp.agentCode, imp.phoneNorm);
        if (!seen.has(key)) seen.set(key, imp);
      }
      await mapWithConcurrency(Array.from(seen.values()), 8, async (imp) => {
        const candidates = await searchRecordingMatches(imp.phoneNorm, imp.agentCode);
        if (candidates.length === 0) {
          missing.push({ 'Phone Number': imp.phoneRaw, 'Agent Code': imp.agentCode, 'Excel Row': imp.rowNumber });
        }
      });
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'SFTP Recording Finder';
    const sheet = workbook.addWorksheet('Not found');
    sheet.columns = [
      { header: 'Phone Number', key: 'Phone Number', width: 24 },
      { header: 'Agent Code', key: 'Agent Code', width: 16 },
      { header: 'Excel Row', key: 'Excel Row', width: 12 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.addRows(missing);

    const buffer = await workbook.xlsx.writeBuffer();
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="numbers-not-found.xlsx"',
      'Cache-Control': 'private, no-store',
    });
    res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('[export not-found] error:', err.message);
    res.status(502).json({ error: 'Unable to export the not-found numbers. Please retry.' });
  }
});

// GET /api/recordings/:filename/stream - audio preview streamed from remote storage (supports Range).
router.get('/recordings/:filename/stream', requireAuth, async (req, res) => {
  let conn;
  let stream;
  try {
    const filename = assertSafeFilename(req.params.filename);
    conn = await openConnection();
    const remotePath = await findRecordingPath(conn, filename);
    if (!remotePath) return res.status(404).json({ error: 'Recording not found' });
    const stat = await conn.stat(remotePath);
    const size = typeof stat.size === 'number' ? stat.size : null;
    const mime = contentTypeFor(filename);
    const range = req.headers.range;

    const cleanup = async () => {
      if (conn) { const c = conn; conn = null; try { await c.close(); } catch (_) {} }
    };

    if (range && typeof size === 'number') {
      const m = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!m) {
        await cleanup();
        return res.status(416).set('Content-Range', `bytes */${size}`).end();
      }
      const start = parseInt(m[1], 10);
      const end = m[2] ? parseInt(m[2], 10) : size - 1;
      if (start >= size || end >= size || start > end) {
        await cleanup();
        return res.status(416).set('Content-Range', `bytes */${size}`).end();
      }
      stream = await conn.createReadStream(remotePath, { start, end });
      res.status(206).set({
        'Content-Type': mime,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
      });
    } else {
      stream = await conn.createReadStream(remotePath);
      res.status(200).set({
        'Content-Type': mime,
        ...(typeof size === 'number' ? { 'Content-Length': size } : {}),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
      });
    }

    stream.on('error', (err) => {
      console.error('[stream] error:', err.message);
      cleanup();
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    stream.on('end', cleanup);
    stream.on('close', () => { if (!res.writableEnded) cleanup(); });
    res.on('close', () => {
      if (!res.writableEnded) {
        try { stream.destroy(); } catch (_) {}
        cleanup();
      }
    });
    stream.pipe(res);
  } catch (err) {
    if (conn) { try { await conn.close(); } catch (_) {} }
    console.error('[stream] failed:', err.message);
    if (!res.headersSent) {
      const status = /Invalid filename/i.test(err.message) ? 400 :
        /No such file|ENOENT|not found|550/i.test(err.message || '') ? 404 : 502;
      res.status(status).json({
        error: status === 400 ? 'Invalid filename' : status === 404 ? 'File not found' : publicErrorMessage(err, 'Failed to stream recording'),
      });
    }
  }
});

// GET /api/download/:filename - single file download
router.get('/download/:filename', requireAuth, async (req, res) => {
  let handle;
  const user = req.sessionUser;
  const ip = req.ip;
  let filename;
  try {
    filename = assertSafeFilename(req.params.filename);
    handle = await openFileStream(filename);
    const { stream, metadata, close } = handle;

    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      ...(typeof metadata.size === 'number' ? { 'Content-Length': metadata.size } : {}),
      'Cache-Control': 'private, no-store',
    });

    let logged = false;
    const done = (status, details) => {
      if (logged) return;
      logged = true;
      logDownload({ user, ip, files: [filename], status, details });
    };

    stream.on('error', (err) => {
      console.error('[download] stream error:', err.message);
      close();
      done('error', err.message);
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    stream.on('end', () => { close(); done('ok', 'single file download'); });
    res.on('close', () => {
      if (!res.writableEnded) {
        try { stream.destroy(); } catch (_) {}
        close();
        done('aborted', 'client disconnected');
      }
    });

    stream.pipe(res);
  } catch (err) {
    if (handle && handle.close) handle.close();
    console.error('[download] failed:', err.message);
    logDownload({ user, ip, files: [filename || req.params.filename], status: 'error', details: err.message });
    if (!res.headersSent) {
      const status = /Invalid filename/i.test(err.message) ? 400 : /No such file|ENOENT|not found|not a recognized|550/i.test(err.message) ? 404 : 502;
      res.status(status).json({ error: status === 400 ? 'Invalid filename' : status === 404 ? 'File not found' : publicErrorMessage(err, 'Download failed') });
    }
  }
});

// POST /api/download-zip-file - stream a ZIP directly to the browser as a normal file download.
router.post(['/download-zip-file', '/download-zip'], requireAuth, async (req, res) => {
  const user = req.sessionUser;
  const ip = req.ip;
  let conn;
  let archive;

  try {
    let raw = req.body && req.body.filenames;
    let filenames = [];
    if (Array.isArray(raw)) filenames = raw;
    else if (typeof raw === 'string' && raw.trim()) {
      const trimmed = raw.trim();
      if (trimmed.startsWith('[')) {
        try { const parsed = JSON.parse(trimmed); if (Array.isArray(parsed)) filenames = parsed; }
        catch (_) { filenames = trimmed.split(',').map(s => s.trim()).filter(Boolean); }
      } else {
        filenames = trimmed.split(',').map(s => s.trim()).filter(Boolean);
      }
    }
    filenames = filenames.filter((f) => typeof f === 'string' && f.trim());
    if (filenames.length === 0) {
      return res.status(400).json({ error: 'No files selected' });
    }
    if (filenames.length > 100) {
      return res.status(400).json({ error: 'Export lot too large. Maximum 100 files per ZIP.' });
    }

    const safeNames = [];
    const seen = new Set();
    for (const name of filenames) {
      const safe = assertSafeFilename(name);
      if (!seen.has(safe)) { seen.add(safe); safeNames.push(safe); }
    }

    const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const parsedInfos = safeNames.map((n) => ({ name: n, parsed: parseRecordingFilename(n) }));
    const years = new Set(parsedInfos.map((p) => p.parsed && p.parsed.dateRaw ? p.parsed.dateRaw.slice(0, 4) : null).filter(Boolean));
    const spansMultipleYears = years.size > 1;

    function zipEntryPath(info) {
      const p = info.parsed;
      if (!p || !p.dateRaw) {
        return `Unknown/Unknown/Unknown/${info.name}`;
      }
      const year = p.dateRaw.slice(0, 4);
      const monthIdx = Math.max(0, Math.min(11, parseInt(p.dateRaw.slice(4, 6), 10) - 1));
      const monthName = MONTH_NAMES[monthIdx] || 'Unknown';
      const monthFolder = spansMultipleYears ? `${year}-${String(monthIdx + 1).padStart(2, '0')} ${monthName}` : monthName;
      const agentFolder = String(p.field1 || 'Unknown').trim() || 'Unknown';
      const dateFolder = p.dateRaw; // YYYYMMDD, as in filename
      return `${monthFolder}/${agentFolder}/${dateFolder}/${info.name}`;
    }

    conn = await openConnection();

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const zipName = `recordings-${timestamp}.zip`;

    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zipName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Connection': 'close',
    });

    // Audio is already compressed; storing avoids burning CPU for ~0% size gain.
    archive = archiver('zip', { store: true });
    const failed = [];
    let logged = false;
    const done = (status, details) => {
      if (logged) return;
      logged = true;
      logDownload({ user, ip, files: safeNames, status, details });
    };

    archive.on('warning', (err) => { console.warn('[zip] warning:', err.message); });
    archive.on('error', (err) => {
      console.error('[zip] archive error:', err.message);
      if (conn) { conn.close().catch(() => {}); conn = null; }
      done('error', err.message);
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });

    res.on('close', () => {
      if (!res.writableEnded) {
        try { archive.abort(); } catch (_) {}
        if (conn) { conn.close().catch(() => {}); conn = null; }
        done('aborted', 'client disconnected');
      }
    });

    res.flushHeaders?.();
    archive.pipe(res);

    archive.on('end', () => {
      if (conn) { conn.close().catch(() => {}); conn = null; }
    });

    const infoByName = new Map(parsedInfos.map((i) => [i.name, i]));
    for (const name of safeNames) {
      const info = infoByName.get(name) || { name, parsed: parseRecordingFilename(name) };
      const entryPath = zipEntryPath(info);
      let s;
      try {
        const remotePath = await findRecordingPath(conn, name);
        if (!remotePath) throw new Error('Recording not found');
        await conn.stat(remotePath);
        s = await conn.createReadStream(remotePath);
        await new Promise((resolve, reject) => {
          s.once('error', reject);
          s.once('end', resolve);
          archive.append(s, { name: entryPath });
        });
      } catch (err) {
        console.error(`[zip] failed to add ${name}:`, err.message);
        failed.push({ name, error: err.message });
        if (s && typeof s.destroy === 'function') {
          try { s.destroy(); } catch (_) {}
        }
        const errPath = entryPath.replace(/[^/]+$/, `${name}.ERROR.txt`);
        archive.append(`Failed to include ${name}: ${err.message}\n`, { name: errPath });
      }
    }

    if (failed.length > 0) {
      archive.append(JSON.stringify({ failed }, null, 2), { name: 'download-errors.json' });
    }

    await archive.finalize();
    if (conn) { conn.close().catch(() => {}); conn = null; }
    done(failed.length > 0 ? 'partial' : 'ok', failed.length > 0 ? `partial; failed=${failed.length}` : 'zip download');
  } catch (err) {
    if (conn) conn.close().catch(() => {});
    console.error('[zip] failed:', err.message);
    logDownload({ user, ip, files: [], status: 'error', details: err.message });
    if (!res.headersSent) {
      const status = /Invalid filename/i.test(err.message) ? 400 : 502;
      res.status(status).json({ error: status === 400 ? err.message : publicErrorMessage(err, 'ZIP download failed') });
    }
  }
});

module.exports = router;
