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
  if (parts.length !== 5) return null;

  const [field1, dateRaw, timeRaw, callId, phoneRaw] = parts.map((p) => p.trim());
  if (!field1 || !dateRaw || !timeRaw || !callId || !phoneRaw) return null;

  // Basic format validation; keep permissive enough to not hide real files.
  if (!/^\d{8}$/.test(dateRaw)) return null;
  if (!/^\d{6}$/.test(timeRaw)) return null;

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
