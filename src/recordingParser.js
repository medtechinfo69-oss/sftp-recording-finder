/**
 * Recording filename parsing and phone normalization.
 *
 * Expected filename format (extension optional, e.g. .wav/.mp3/.ogg):
 *   1033#20261015#115043#3099576#+33618347195
 * Fields separated by "#":
 *   1. field1  - campaign / agent / queue ID
 *   2. date    - YYYYMMDD
 *   3. time    - HHMMSS
 *   4. callId  - call identifier
 *   5. phone   - international format (e.g. +33618347195)
 */

const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.ogg', '.m4a', '.flac', '.aac', '.wma']);

function getExtension(filename) {
  const idx = filename.lastIndexOf('.');
  return idx === -1 ? '' : filename.slice(idx).toLowerCase();
}

function stripExtension(filename) {
  const ext = getExtension(filename);
  return ext ? filename.slice(0, -ext.length) : filename;
}

/**
 * Normalize a phone number for comparison.
 * Rules (per spec):
 * - ignore spaces, dots, dashes, leading 0, "+", and "0033"/"33" prefixes
 * - "06 18 34 71 95", "0618347195" and "618347195" all match "+33618347195"
 *
 * Strategy: keep digits only, then strip international prefix variants
 * (0033, 33) and a single leading trunk 0. This produces a canonical
 * comparable digit string.
 */
function normalizePhone(input) {
  if (input == null) return '';
  let digits = String(input).replace(/\D/g, '');
  if (!digits) return '';

  // Strip international prefixes. Handle 0033 explicitly, then 00+country? 
  // Spec calls out 0033/33; we also handle generic 00-prefixed 33.
  if (digits.startsWith('0033')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('33') && digits.length > 2) {
    // Only strip 33 when it looks like a country prefix (leaves a meaningful number).
    digits = digits.slice(2);
  }

  // Strip a single leading trunk zero.
  if (digits.startsWith('0')) {
    digits = digits.replace(/^0+/, '');
  }

  return digits;
}

/**
 * Normalize user search input to a comparable digit key.
 * Same normalization as stored phones so substring matching works both ways.
 */
function normalizePhoneQuery(input) {
  return normalizePhone(input);
}

function parseRecordingFilename(filename) {
  if (typeof filename !== 'string' || !filename) return null;
  const base = stripExtension(filename);
  const parts = base.split('#');
  if (parts.length === 5) {
    const [field1, dateRaw, timeRaw, callId, phoneRaw] = parts.map((p) => p.trim());
    if (field1 && dateRaw && timeRaw && callId && phoneRaw) {
      // Basic format validation; keep permissive enough to not hide real files.
      if (/^\d{8}$/.test(dateRaw) && /^\d{6}$/.test(timeRaw)) {
        const year = dateRaw.slice(0, 4);
        const month = dateRaw.slice(4, 6);
        const day = dateRaw.slice(6, 8);
        const hour = timeRaw.slice(0, 2);
        const minute = timeRaw.slice(2, 4);
        const second = timeRaw.slice(4, 6);

        const dateFormatted = `${day}/${month}/${year}`;
        const timeFormatted = `${hour}:${minute}:${second}`;
        // ISO-like sortable key for date+time comparisons.
        const timestamp = `${year}-${month}-${day}T${hour}:${minute}:${second}`;

        return {
          filename,
          extension: getExtension(filename),
          field1,
          dateRaw,
          timeRaw,
          dateFormatted,
          timeFormatted,
          timestamp,
          callId,
          phone: phoneRaw,
          phoneNormalized: normalizePhone(phoneRaw),
        };
      }
    }
  }

  // --- Flexible fallback: handle any filename that contains a phone number. ---
  // Some folders (e.g. LEADS_FROIDS_EXPERTS_CGN__ALLEMAGNE) use different
  // naming conventions. Rather than silently skipping those files, extract a
  // phone number from the filename so the recording is still indexed and
  // searchable. This guarantees no number is missed due to a format mismatch.
  return looseParseRecordingFilename(filename, base);
}

/**
 * Loose parser: extract a phone number from an arbitrary filename.
 * Looks for a digit sequence (6-15 digits) that resembles a phone number.
 * Other metadata (date, agent code) is extracted heuristically when present,
 * but the phone number is the critical field for search.
 */
function looseParseRecordingFilename(filename, base) {
  // Strip extension already done via `base`.
  // Strategy: find all digit-runs in the filename. First identify date/time
  // runs, then pick the phone from the remaining runs so a date is never
  // mistaken for the phone number.
  const digitRuns = (base.match(/\d{5,}/g) || []);

  // Identify a date run (8 digits forming a valid YYYYMMDD date).
  let dateRaw = '';
  for (const run of digitRuns) {
    if (run.length === 8 && /^\d{8}$/.test(run)) {
      const m = run.slice(4, 6);
      const d = run.slice(6, 8);
      if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
        dateRaw = run;
        break;
      }
    }
  }

  // Identify a time run (6 digits, valid HHMMSS), not the date.
  let timeRaw = '';
  for (const run of digitRuns) {
    if (run.length === 6 && run !== dateRaw) {
      const h = Number(run.slice(0, 2));
      if (h >= 0 && h <= 23) {
        timeRaw = run;
        break;
      }
    }
  }

  // Pick the phone from digit-runs that are NOT the date/time.
  let phoneRaw = '';
  for (const run of digitRuns) {
    if (run === dateRaw || run === timeRaw) continue;
    const norm = normalizePhone(run);
    if (norm && norm.length >= 5 && norm.length <= 15) {
      phoneRaw = run;
      break;
    }
  }
  // Fallback: if all runs were consumed as date/time, accept any run.
  if (!phoneRaw) {
    for (const run of digitRuns) {
      const norm = normalizePhone(run);
      if (norm && norm.length >= 5 && norm.length <= 15) {
        phoneRaw = run;
        break;
      }
    }
  }
  if (!phoneRaw) return null;

  const phoneNormalized = normalizePhone(phoneRaw);

  const year = dateRaw ? dateRaw.slice(0, 4) : '0000';
  const month = dateRaw ? dateRaw.slice(4, 6) : '01';
  const day = dateRaw ? dateRaw.slice(6, 8) : '01';
  const hour = timeRaw ? timeRaw.slice(0, 2) : '00';
  const minute = timeRaw ? timeRaw.slice(2, 4) : '00';
  const second = timeRaw ? timeRaw.slice(4, 6) : '00';

  const dateFormatted = `${day}/${month}/${year}`;
  const timeFormatted = `${hour}:${minute}:${second}`;
  const timestamp = `${year}-${month}-${day}T${hour}:${minute}:${second}`;

  // Agent code: try to find an alphanumeric token that isn't the phone/date/time.
  let field1 = '';
  const tokens = base.split(/[#_\-.\s/]+/).filter(Boolean);
  for (const tok of tokens) {
    if (tok === phoneRaw || tok === dateRaw || tok === timeRaw) continue;
    if (/^[a-zA-Z0-9]+$/.test(tok) && !/^\d{8}$/.test(tok) && !/^\d{6}$/.test(tok)) {
      field1 = tok;
      break;
    }
  }

  return {
    filename,
    extension: getExtension(filename),
    field1,
    dateRaw,
    timeRaw,
    dateFormatted,
    timeFormatted,
    timestamp,
    callId: '',
    phone: phoneRaw,
    phoneNormalized,
  };
}

function isAudioFile(filename) {
  const ext = getExtension(filename);
  return AUDIO_EXTENSIONS.has(ext);
}

module.exports = {
  parseRecordingFilename,
  normalizePhone,
  normalizePhoneQuery,
  isAudioFile,
  getExtension,
};
