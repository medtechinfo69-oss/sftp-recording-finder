# SFTP Recording Finder

A lightweight web app to search and download call recordings stored on an SFTP or FTP server. No database: the app talks directly to the file server, lists filenames, filters them server-side, and streams downloads.

The UI is in **French** by default with a built-in **FR/EN** toggle.

## Features

- **SFTP/FTP-backed search**: lists the remote directory via SFTP (SSH) or FTP and filters filenames in the app. Files are never downloaded just to search.
- **Phone number search**: partial/substring match on the phone field, with robust input normalization (spaces, dots, dashes, leading `0`, `+`, `0033`/`33` prefixes).
- **XLSX import**: upload an `.xlsx` file with `Phone Number` and `Agent Code` columns; the app finds recordings matching **both** values.
- **Date filter**: single date or date range (from/to), based on the `YYYYMMDD` date in the filename; updates the table immediately.
- **Paginated results**: handles large directories efficiently with server-side pagination and loading states.
- **Sortable table**: date/time (newest first by default), phone, call ID, field 1, size, filename.
- **Selection**: checkboxes, select all / deselect all, selected counter.
- **Audio preview**: optional per-row player streamed from SFTP (supports HTTP Range).
- **Downloads**: single-file download, or multiple selected files as a single ZIP streamed from the server (no full server buffering). ZIPs are organized as `Month/AgentCode/YYYYMMDD/filename` (year prefix added when selection spans multiple years).
- **Security**: SFTP credentials stay on the backend (`.env` only), simple admin login, path traversal protection, input sanitization, download audit log.

## Tech stack

- **Backend**: Node.js, Express, [`ssh2-sftp-client`](https://www.npmjs.com/package/ssh2-sftp-client), [`basic-ftp`](https://www.npmjs.com/package/basic-ftp), [`archiver`](https://www.npmjs.com/package/archiver)
- **Frontend**: Vanilla JS + custom CSS (no build step), responsive
- **Auth**: `express-session` (memory store) with a single admin user from `.env`

## Project structure

```text
sftp-recording-finder/
├── .env.example
├── .gitignore
├── package.json
├── README.md
├── logs/
│   └── .gitkeep                  # download audit log written here by default
├── public/
│   ├── index.html                # frontend UI (FR/EN)
│   ├── styles.css                # responsive styles
│   └── app.js                    # frontend logic (search, selection, downloads)
└── src/
    ├── server.js                 # Express app, security headers, sessions, static files
    ├── config.js                 # env config loading/validation
    ├── auth.js                   # auth helpers
    ├── logger.js                 # download audit logger (JSON lines)
    ├── recordingParser.js        # filename parsing + phone normalization
    ├── sftpService.js            # SFTP connection/list/stat/stream helpers
    └── routes/
        ├── auth.js               # POST /api/login, /api/logout, GET /api/me
        └── recordings.js         # search, stream, single download, ZIP download
```

## Setup

### 1. Prerequisites

- Node.js **18+** (recommended: 20+)
- Access to an SFTP or FTP server containing recording files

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

# File server connection
# SFTP_PROTOCOL: "sftp" (SSH, usually port 22) or "ftp" (plain FTP, usually port 21).
# If omitted: port 21 -> ftp, otherwise sftp.
SFTP_PROTOCOL=sftp
SFTP_HOST=sftp.example.com
SFTP_PORT=22
SFTP_USER=username
# Use either password or private key path (key takes precedence if both set, SFTP only)
SFTP_PASSWORD=
SFTP_KEY_PATH=
# Optional passphrase for encrypted private key (SFTP only)
SFTP_KEY_PASSPHRASE=
# Set to true for FTPS (FTP over TLS). Only used when SFTP_PROTOCOL=ftp.
SFTP_SECURE=false
# Remote directory containing recordings (absolute path on server)
SFTP_REMOTE_DIR=/recordings

# Optional: download log file path (default: ./logs/downloads.log)
DOWNLOAD_LOG_PATH=./logs/downloads.log
```

> **Important:** For SFTP, set `SFTP_PASSWORD` or `SFTP_KEY_PATH` (key takes precedence). For FTP, set `SFTP_PASSWORD`. Use `SFTP_PROTOCOL=ftp` for plain FTP servers (port 21) and `SFTP_PROTOCOL=sftp` for SSH/SFTP servers (port 22).

### 4. Run

```bash
npm start
```

The app starts at [http://localhost:3000](http://localhost:3000).

For development with auto-restart on Node 18+:

```bash
npm run dev
```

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

Rules (as specified):

- Ignore spaces, dots, dashes.
- Ignore `+`.
- Ignore `0033` / `33` prefixes.
- Ignore leading `0`.

Implementation (`normalizePhone` in `src/recordingParser.js`):

1. **Keep digits only**: `String(input).replace(/\D/g, '')`. This removes spaces, dots, dashes, `+`, and any other non-digit characters.
2. **Strip international prefix**: if the number starts with `0033`, remove it; otherwise if it starts with `33` and has more digits after it, remove `33`.
3. **Strip leading trunk zero(s)**: remove leading `0` characters.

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

- **Credentials on backend only**: SFTP credentials are read from `.env` and never exposed to the browser. The frontend only talks to the app's own `/api/*` endpoints.
- **Simple admin login**: one admin user/password from `.env`, protected by an HTTP-only session cookie. Change `SESSION_SECRET`, `ADMIN_USER`, and `ADMIN_PASSWORD` before deploying.
- **Path traversal protection**: filenames are validated as plain basenames (no `/`, `\`, `..`, null bytes) and must match a conservative character pattern before being used. Remote paths are built as `path.posix.join(SFTP_REMOTE_DIR, safeFilename)`.
- **Input sanitization**: query params are parsed/validated (dates, limits, sort/order allowlists, filename validation).
- **Download audit log**: downloads are logged as JSON lines to `DOWNLOAD_LOG_PATH` (default `./logs/downloads.log`) with timestamp, user, IP, status, and file list.
- **Security headers**: Helmet is enabled with a restrictive CSP suitable for the local static frontend.
- **Production recommendations**: run behind HTTPS, set `SECURE_COOKIES=true` and `TRUST_PROXY=1` when behind a reverse proxy, use a strong session secret, and consider replacing MemoryStore with a persistent session store if you need multi-instance deployments.

## API endpoints

All `/api/recordings*` and `/api/download*` endpoints require authentication.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/login` | Login with `{ username, password }` |
| `POST` | `/api/logout` | Destroy session |
| `GET` | `/api/me` | Current auth status |
| `GET` | `/api/recordings` | Search/list recordings. Query: `phone`, `dateFrom`, `dateTo`, `limit`, `offset`, `sort`, `order` |
| `GET` | `/api/recordings/:filename/stream` | Stream audio preview (supports `Range`) |
| `GET` | `/api/download/:filename` | Download a single file |
| `POST` | `/api/download-zip` | Download selected files as ZIP. Body: `{ "filenames": ["..."] }` |
| `POST` | `/api/recordings/import-xlsx` | Upload `.xlsx` (`file` field) with `Phone Number` and `Agent Code` columns; returns matching recordings |

## Troubleshooting

### `Timed out while waiting for handshake` / `getConnection`

This usually means the app is trying to use **SFTP (SSH, port 22)** against a server that speaks **FTP (port 21)**.

- For plain FTP servers (e.g. `ftpupload.net`, port 21): set `SFTP_PROTOCOL=ftp` and `SFTP_PORT=21`.
- For SFTP/SSH servers: set `SFTP_PROTOCOL=sftp` and `SFTP_PORT=22`.
- If `SFTP_PROTOCOL` is omitted, the app defaults to `ftp` when port is 21, otherwise `sftp`.

Also verify host, username, password, firewall/passive FTP access, and `SFTP_REMOTE_DIR`.

## Notes / limitations

- **Directory listing**: the app lists the configured SFTP directory and filters in memory. This is efficient for thousands of files (one SFTP list call per search). For very large directories, consider adding server-side caching or an index if needed.
- **ZIP streaming**: the server streams ZIP entries directly from SFTP to the HTTP response without loading whole files into server memory. The browser may buffer the downloaded ZIP depending on its download mechanism.
- **Session store**: `express-session` MemoryStore is fine for a single lightweight instance; use a persistent store for production/multi-instance setups.
- **Audio preview**: previews stream from SFTP on demand; `preload="none"` is used to avoid unnecessary transfers.

## Development checks

After installing dependencies, you can verify the parser logic quickly with Node:

```bash
node -e "const {normalizePhone, parseRecordingFilename} = require('./src/recordingParser'); console.log(normalizePhone('+33618347195')); console.log(normalizePhone('06 18 34 71 95')); console.log(parseRecordingFilename('1033#20261015#115043#3099576#+33618347195.wav'));"
```
