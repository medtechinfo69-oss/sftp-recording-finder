# SFTP Recording Finder

A lightweight web app to search and download call recordings stored on an **SFTP server**. No database: the app talks directly to the SFTP server, lists filenames, filters them in memory, and streams downloads.

The UI is in **French** by default with a built-in **FR/EN** toggle.

> Plain FTP/FTPS support has been removed — the app is SFTP-only (SSH file transfer, usually port 22).

## Features

- **SFTP-backed search**: lists the remote directory via SFTP (SSH) and filters filenames in the app. Files are never downloaded just to search.
- **Phone number search**: partial/substring match on the phone field, with robust input normalization (spaces, dots, dashes, leading `0`, `+`, `0033`/`33` prefixes).
- **XLSX import**: upload an `.xlsx` file with `Phone Number` and `Agent Code` columns; the app finds recordings matching **both** values (matched in parallel for speed).
- **Date filter**: single date or date range (from/to), based on the `YYYYMMDD` date in the filename; updates the table immediately.
- **Paginated results**: handles large directories efficiently with server-side pagination and loading states.
- **Sortable table**: date/time (newest first by default), phone, call ID, field 1, size, filename.
- **Selection**: checkboxes, select all / deselect all, selected counter.
- **Audio preview**: optional per-row player streamed from SFTP (supports HTTP Range).
- **Downloads**: single-file download, or multiple selected files as a single ZIP streamed from the server (no full server buffering). ZIPs are organized as `Month/AgentCode/YYYYMMDD/filename` (year prefix added when selection spans multiple years).
- **Export not-found numbers**: after an XLSX import search, export all numbers without a matching recording to an `.xlsx` file — instant, using the stored search results.
- **Security**: SFTP credentials stay on the backend (env only), stateless signed-cookie admin login, login rate limiting, path traversal protection, input sanitization, download audit log, security headers (Helmet + strict CSP).

## Tech stack

- **Backend**: Node.js, Express, [`ssh2-sftp-client`](https://www.npmjs.com/package/ssh2-sftp-client), [`archiver`](https://www.npmjs.com/package/archiver), [`exceljs`](https://www.npmjs.com/package/exceljs)
- **Frontend**: Vanilla JS + custom CSS (no build step), responsive
- **Auth**: stateless HMAC-signed cookie session (works on serverless platforms), single admin user from env

## Project structure

```text
sftp-recording-finder/
├── .env.example
├── .gitignore
├── package.json
├── vercel.json              # Vercel rewrites -> Express app in api/index.js
├── README.md
├── api/
│   └── index.js             # Vercel serverless entry point (exports the Express app)
├── logs/
│   └── .gitkeep             # download audit log written here by default
├── public/
│   ├── index.html           # frontend UI (FR/EN)
│   ├── styles.css           # responsive styles
│   └── app.js               # frontend logic (search, selection, downloads)
└── src/
    ├── server.js            # Express app, security headers, rate limiting, static files
    ├── config.js            # env config loading/validation (SFTP only)
    ├── auth.js              # auth helpers
    ├── session.js           # stateless signed-cookie session
    ├── logger.js            # download audit logger (JSON lines)
    ├── recordingParser.js   # filename parsing + phone normalization
    ├── sftpService.js       # SFTP connection/list/stat/stream helpers + search index
    └── routes/
        ├── auth.js          # POST /api/login, /api/logout, GET /api/me
        └── recordings.js    # search, import, stream, single download, ZIP download
```

## Setup

### 1. Prerequisites

- Node.js **18+** (recommended: 20+)
- Access to an SFTP server containing recording files

### 2. Install

```bash
npm install
```

### 3. Configure environment

Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

Edit `.env`:

```env
# Server
PORT=3000
SESSION_SECRET=replace-with-a-long-random-string

# Admin login (simple single-user protection)
ADMIN_USER=admin
ADMIN_PASSWORD=replace-with-a-strong-password

# SFTP file server (SSH, usually port 22). FTP is not supported.
SFTP_HOST=sftp.example.com
SFTP_PORT=22
SFTP_USER=username
# Use one of: SFTP_PASSWORD, SFTP_KEY_PATH (file path), or SFTP_KEY_CONTENT (raw PEM)
SFTP_PASSWORD=
SFTP_KEY_PATH=
SFTP_KEY_CONTENT=
# Optional passphrase for an encrypted private key
SFTP_KEY_PASSPHRASE=
# Remote directory containing recordings (absolute path on server)
SFTP_REMOTE_DIR=/recordings

# Optional: download log file path (default: ./logs/downloads.log)
DOWNLOAD_LOG_PATH=./logs/downloads.log

# Optional: set TRUST_PROXY=1 when running behind a reverse proxy / load balancer
TRUST_PROXY=
```

> **Important:** Set `SFTP_PASSWORD`, `SFTP_KEY_PATH` or `SFTP_KEY_CONTENT` (key takes precedence over password). `SFTP_KEY_CONTENT` is convenient on platforms like Vercel where you paste the private key PEM into a secret environment variable.

### 4. Run

```bash
npm start
```

The app starts at [http://localhost:3000](http://localhost:3000).

For development with auto-restart on Node 18+:

```bash
npm run dev
```

## Deploy to Vercel

The app is configured for Vercel serverless deployment:

1. Push this repository to GitHub.
2. Import it in Vercel (no framework preset needed — it auto-detects the Node.js functions in `api/`).
3. Set the environment variables in **Project → Settings → Environment Variables**:
   - `SESSION_SECRET` — a long random string
   - `ADMIN_USER` / `ADMIN_PASSWORD` — your admin login
   - `SFTP_HOST`, `SFTP_PORT` (default 22), `SFTP_USER`
   - `SFTP_KEY_CONTENT` (PEM) or `SFTP_PASSWORD`, plus `SFTP_KEY_PASSPHRASE` if your key is encrypted
   - `SFTP_REMOTE_DIR`
4. Deploy. The app is served at the generated `*.vercel.app` URL (or your custom domain).

All requests are routed to the Express app via `vercel.json` rewrites, so streaming downloads and audio previews work through the serverless function.

## How it works

### Filename parsing

Recordings follow this naming convention (extension optional: `.wav`, `.mp3`, `.ogg`, etc.):

```text
1033#20261015#115043#3099576#+33618347195
```

Fields are separated by `#`:

| # | Field | Example | Meaning |
|---|-------|---------|---------|
| 1 | `field1` | `1033` | Campaign / agent / queue ID |
| 2 | `date` | `20261015` | Date in `YYYYMMDD` format |
| 3 | `time` | `115043` | Time in `HHMMSS` format |
| 4 | `callId` | `3099576` | Call identifier |
| 5 | `phone` | `+33618347195` | Phone number in international format |

The parser (`src/recordingParser.js`):

1. Removes the file extension from the basename.
2. Splits the basename by `#` and expects exactly 5 fields.
3. Validates the date (`YYYYMMDD`) and time (`HHMMSS`) formats.
4. Produces display fields (`DD/MM/YYYY`, `HH:MM:SS`), a sortable timestamp (`YYYY-MM-DDTHH:MM:SS`), and a normalized phone key for search.
5. Files that do not match the expected pattern are ignored by the listing.

### Phone normalization

Normalization makes search forgiving while keeping matching predictable. Both the stored phone field and the user's search query are normalized the same way before comparison.

Rules:

- Ignore spaces, dots, dashes.
- Ignore `+`.
- Ignore `0033` / `33` prefixes.
- Ignore leading `0`.

Examples:

| Input | Digits | After prefix/0 stripping | Normalized |
|-------|--------|--------------------------|------------|
| `+33618347195` | `33618347195` | remove `33` | `618347195` |
| `06 18 34 71 95` | `0618347195` | remove leading `0` | `618347195` |
| `0618347195` | `0618347195` | remove leading `0` | `618347195` |
| `618347195` | `618347195` | no change | `618347195` |
| `0033618347195` | `0033618347195` | remove `0033` | `618347195` |

Search uses **substring match on the normalized phone field**: typing `618347195` matches `+33618347195` because `618347195` is contained in the normalized stored value.

## Security notes

- **Credentials on backend only**: SFTP credentials are read from env and never exposed to the browser. The frontend only talks to the app's own `/api/*` endpoints.
- **Stateless signed-cookie session**: the session is an HMAC-signed, httpOnly, SameSite cookie — no server-side session store to lose or leak, and it works across serverless instances. Cookies are `Secure` in production.
- **Login rate limiting**: the login endpoint allows a limited number of attempts per IP per 15-minute window.
- **Path traversal protection**: filenames are validated as plain basenames (no `/`, `\`, `..`, null bytes) and must match a conservative character pattern before being used. Remote paths are built as `path.posix.join(SFTP_REMOTE_DIR, safeFilename)`.
- **Input sanitization**: query params are parsed/validated (dates, limits, sort/order allowlists, filename validation).
- **Download audit log**: downloads are logged as JSON lines to `DOWNLOAD_LOG_PATH` (default `./logs/downloads.log`) with timestamp, user, IP, status, and file list.
- **Security headers**: Helmet is enabled with a restrictive CSP suitable for the local static frontend.
- **Keep secrets out of Git**: private keys (`*.pem`, `*.ppk`, `*.key`) are git-ignored. If a key was ever committed, rotate it.
- **Production recommendations**: run behind HTTPS (Vercel provides this), use a strong `SESSION_SECRET`, and set `TRUST_PROXY=1` when behind a reverse proxy.

## API endpoints

All `/api/recordings*` and `/api/download*` endpoints require authentication.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/login` | Login with `{ username, password }` |
| `POST` | `/api/logout` | Clear session cookie |
| `GET` | `/api/me` | Current auth status |
| `GET` | `/api/recordings` | Search/list recordings. Query: `phone`, `dateFrom`, `dateTo`, `limit`, `offset`, `sort`, `order` |
| `GET` | `/api/recordings/:filename/stream` | Stream audio preview (supports `Range`) |
| `GET` | `/api/download/:filename` | Download a single file |
| `POST` | `/api/download-zip` | Download selected files as ZIP. Body: `{ "filenames": ["..."] }` |
| `POST` | `/api/recordings/import-xlsx` | Upload `.xlsx` (`file` field) with `Phone Number` and `Agent Code` columns |
| `POST` | `/api/recordings/import-xlsx/search` | Search the imported numbers (results are cached server-side) |
| `GET` | `/api/recordings/import-xlsx/not-found.xlsx` | Export numbers without a matching recording |

## Troubleshooting

### `Timed out while waiting for handshake` / `getConnection` / `SFTP connection failed`

The app is connecting to the SFTP server over SSH (port 22 by default). Check:

- `SFTP_HOST`, `SFTP_PORT` (SFTP/SSH uses port 22, not FTP's 21).
- The credentials (`SFTP_USER` + password or private key).
- Network/firewall access from the server where the app runs (Vercel functions must be allowed to reach the SFTP port).
- `SFTP_REMOTE_DIR` points to the directory containing recordings.

### Session expires right after login (Vercel)

Sessions are stateless signed cookies, so they survive across serverless instances. If login immediately logs you out, verify `SESSION_SECRET` is set and stable (do not change it per deployment), and that cookies are allowed (the app is served over HTTPS on Vercel, so `Secure` cookies work).

### Large ZIP exports

ZIPs are streamed from SFTP to the browser. On serverless platforms, very large multi-file exports may approach the platform's function duration limits; export in batches of up to 100 files.

## Development checks

After installing dependencies, you can verify the parser logic quickly with Node:

```bash
node -e "const {normalizePhone, parseRecordingFilename} = require('./src/recordingParser'); console.log(normalizePhone('+33618347195')); console.log(normalizePhone('06 18 34 71 95')); console.log(parseRecordingFilename('1033#20261015#115043#3099576#+33618347195.wav'));"
```
