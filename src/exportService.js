// Export job service: builds a ZIP of selected recordings to a temp file on
// disk, with parallel SFTP downloads and progress tracking. Designed for
// serverless (Vercel) where the function has a hard timeout — building to a
// temp file + polling progress avoids blocking the request for the whole
// build and lets the client show real-time progress.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const archiver = require('archiver');
const { ensureIndex, buildRecordingIndex, openConnection, assertSafeFilename, liveScanForFilenames } = require('./sftpService');
const { parseRecordingFilename } = require('./recordingParser');

const EXPORT_DIR = process.env.VERCEL === '1'
  ? path.join(os.tmpdir(), 'srf-export')
  : path.resolve(process.cwd(), '.cache', 'export');
const EXPORT_TTL_MS = 15 * 60 * 1000; // keep finished jobs 15 min for re-download
const CONNECTION_POOL = 6; // parallel SFTP downloads
const BATCH = 12; // files appended concurrently per round

const jobs = new Map(); // jobId -> job state

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

/**
 * Build the ZIP entry path (folders inside the archive).
 * spansMultipleYears is passed per-call (NOT module-level) so concurrent
 * export jobs never interfere with each other's folder naming.
 */
function zipEntryPath(rec, filename, spansMultipleYears) {
  const p = rec || parseRecordingFilename(filename);
  if (!p || !p.dateRaw) return `Unknown/Unknown/Unknown/${filename}`;
  const year = p.dateRaw.slice(0, 4);
  const monthIdx = Math.max(0, Math.min(11, parseInt(p.dateRaw.slice(4, 6), 10) - 1));
  const monthName = MONTH_NAMES[monthIdx] || 'Unknown';
  const monthFolder = spansMultipleYears ? `${year}-${String(monthIdx + 1).padStart(2, '0')} ${monthName}` : monthName;
  const agentFolder = String(p.field1 || 'Unknown').trim() || 'Unknown';
  const dateFolder = p.dateRaw;
  return `${monthFolder}/${agentFolder}/${dateFolder}/${filename}`;
}

function pruneJobs() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.finishedAt && now - job.finishedAt > EXPORT_TTL_MS) {
      try { if (job.zipPath) fs.unlinkSync(job.zipPath); } catch (_) {}
      jobs.delete(id);
    }
  }
}

function createJob(filenames) {
  pruneJobs();
  const id = crypto.randomUUID();
  const job = {
    id,
    status: 'pending', // pending | running | done | error
    total: filenames.length,
    processed: 0,
    failed: 0,
    percent: 0,
    eta: null, // seconds remaining
    error: null,
    zipPath: null,
    zipName: null,
    zipSize: 0,
    failedFiles: [],
    startedAt: 0,
    finishedAt: 0,
  };
  jobs.set(id, job);
  // Kick off the build in the background (do not await here).
  runExport(job, filenames).catch((err) => {
    job.status = 'error';
    job.error = err && err.message ? err.message : String(err);
    job.finishedAt = Date.now();
    console.error('[export] job', id, 'failed:', job.error);
  });
  return job;
}

function getJob(id) {
  return jobs.get(id) || null;
}

/** Open a pool of SFTP connections for parallel downloads. */
async function openPool(n) {
  const pool = [];
  for (let i = 0; i < n; i++) {
    pool.push(await openConnection());
  }
  return pool;
}

async function closePool(pool) {
  for (const c of pool) { try { await c.close(); } catch (_) {} }
}

/**
 * Append a remote SFTP stream to the archive and WAIT for archiver to finish
 * consuming it. archiver.append(stream, options, callback) returns a callback
 * that fires only after the stream data is fully written to the archive.
 * Awaiting this is critical: if finalize() is called while archiver is still
 * buffering a stream, the ZIP central directory references truncated/missing
 * data and the archive is corrupt ("error when opening the file").
 */
function appendStreamToArchive(archive, stream, entryPath) {
  return new Promise((resolve, reject) => {
    archive.append(stream, { name: entryPath }, (err) => {
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

async function runExport(job, filenames) {
  job.status = 'running';
  job.startedAt = Date.now();

  await fs.promises.mkdir(EXPORT_DIR, { recursive: true });
  const zipPath = path.join(EXPORT_DIR, `export-${job.id}.zip`);
  job.zipPath = zipPath;

  // Resolve all remote paths from the index (O(1) each, no per-file SFTP).
  // If the index is empty (e.g. first run or a failed build), force a fresh
  // rebuild so the export has the most complete data possible.
  let idx = await ensureIndex();
  if (!idx || !idx.byFilename || idx.recordings.length === 0) {
    try {
      idx = await buildRecordingIndex({ force: true });
    } catch (err) {
      console.error('[export] forced index rebuild failed:', err.message);
    }
  }
  const resolved = []; // { name, remotePath, parsed }
  const missing = [];
  for (const name of filenames) {
    try {
      assertSafeFilename(name);
    } catch (_) {
      job.failed++;
      job.failedFiles.push({ name, error: 'Invalid filename' });
      job.processed++;
      continue;
    }
    const rec = idx && idx.byFilename ? idx.byFilename.get(name) : null;
    if (!rec || !rec.remotePath) {
      missing.push(name);
      continue;
    }
    resolved.push({ name, remotePath: rec.remotePath, parsed: rec });
  }

  // "Try all options": for files missing from the index, do a live SFTP scan
  // to find them. This ensures the export includes every file even when the
  // index is partial or stale.
  if (missing.length > 0) {
    console.log(`[export] ${missing.length} file(s) missing from index, running live scan`);
    try {
      const foundPaths = await liveScanForFilenames(missing);
      for (const name of missing) {
        const remotePath = foundPaths.get(name);
        if (remotePath) {
          const rec = idx && idx.byFilename ? idx.byFilename.get(name) : parseRecordingFilename(name);
          resolved.push({ name, remotePath, parsed: rec || parseRecordingFilename(name) });
        } else {
          job.failed++;
          job.failedFiles.push({ name, error: 'Not found on SFTP server' });
          job.processed++;
        }
      }
    } catch (err) {
      console.error('[export] live scan for missing files failed:', err.message);
      for (const name of missing) {
        job.failed++;
        job.failedFiles.push({ name, error: 'Not found in index' });
        job.processed++;
      }
    }
  }

  const archive = archiver('zip', { zlib: { level: 6 } });
  const output = fs.createWriteStream(zipPath);

  // Track output-stream errors so finalize() rejects if the file write fails.
  const outputError = new Promise((_, reject) => {
    output.on('error', reject);
    archive.on('error', reject);
    archive.on('warning', (err) => {
      console.warn('[export] archive warning:', err.message);
    });
  });
  archive.pipe(output);

  if (resolved.length === 0) {
    archive.append(JSON.stringify({ error: 'No files could be resolved' }, null, 2), { name: 'export-error.json' });
    try {
      await Promise.race([archive.finalize(), outputError]);
      finishJob(job, zipPath);
    } catch (err) {
      throw err;
    }
    return;
  }

  // Determine if the export spans multiple years (affects ZIP folder naming).
  // Computed locally and passed to zipEntryPath() — NOT stored on a
  // module-level variable (which would be corrupted by concurrent jobs).
  const years = new Set(resolved.map((r) => r.parsed && r.parsed.dateRaw ? r.parsed.dateRaw.slice(0, 4) : null).filter(Boolean));
  const spansMultipleYears = years.size > 1;

  const pool = await openPool(CONNECTION_POOL);
  const startTime = Date.now();
  const elapsedPerFile = () => {
    const elapsed = (Date.now() - startTime) / 1000;
    return elapsed / Math.max(1, job.processed);
  };

  let cursor = 0;
  async function worker(conn) {
    while (cursor < resolved.length) {
      const i = cursor++;
      const { name, remotePath, parsed } = resolved[i];
      const entryPath = zipEntryPath(parsed, name, spansMultipleYears);
      try {
        await conn.stat(remotePath);
        const s = await conn.createReadStream(remotePath);
        // CRITICAL: await the append callback so archiver finishes consuming
        // the stream BEFORE we move on. Otherwise finalize() may race with
        // unfinished streams and produce a corrupt ZIP.
        await appendStreamToArchive(archive, s, entryPath);
        job.processed++;
      } catch (err) {
        console.error(`[export] failed ${name}:`, err.message);
        job.failed++;
        job.failedFiles.push({ name, error: err.message });
        job.processed++;
        const errPath = entryPath.replace(/[^/]+$/, `${name}.ERROR.txt`);
        archive.append(`Failed to include ${name}: ${err.message}\n`, { name: errPath });
      }
      // Update progress + ETA.
      job.percent = Math.round((job.processed / job.total) * 100);
      if (job.processed > 0 && job.processed < job.total) {
        const secsPer = elapsedPerFile();
        job.eta = Math.max(0, Math.round(secsPer * (job.total - job.processed)));
      }
    }
  }

  try {
    const workers = [];
    const workerCount = Math.min(BATCH, resolved.length);
    for (let i = 0; i < workerCount; i++) {
      workers.push(worker(pool[i % CONNECTION_POOL]));
    }
    await Promise.all(workers);

    if (job.failedFiles.length > 0) {
      archive.append(JSON.stringify({ failed: job.failedFiles }, null, 2), { name: 'download-errors.json' });
    }

    // finalize() runs AFTER all streams are appended. Since each
    // appendStreamToArchive is awaited, all entries are fully consumed here.
    await Promise.race([archive.finalize(), outputError]);
    finishJob(job, zipPath);
  } finally {
    await closePool(pool);
  }
}

function finishJob(job, zipPath) {
  try {
    const stat = fs.statSync(zipPath);
    job.zipSize = stat.size;
  } catch (_) {}
  job.status = 'done';
  job.percent = 100;
  job.eta = 0;
  job.finishedAt = Date.now();
  job.zipName = `recordings-${new Date(job.startedAt).toISOString().replace(/[:.]/g, '-')}.zip`;
  console.log(`[export] job ${job.id} done: ${job.processed}/${job.total} files, ${job.failed} failed, ${job.zipSize} bytes`);
}

module.exports = {
  createJob,
  getJob,
  pruneJobs,
};
