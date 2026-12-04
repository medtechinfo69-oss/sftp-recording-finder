// Temporary diagnostic: resumable recursive SFTP tree walk.
// Progress is kept in module-level state so successive requests continue the walk.
// phase=probe  -> top-level listing per root (fast)
// phase=count  -> resume/continue the walk for ?timeout= (default 14) seconds, then report stats
const { openConnection } = require('../src/sftpService');
const config = require('../src/config');
const path = require('path');

// Module-level walk state (persists across warm invocations of this function)
let walkState = null;

function newWalkState(roots) {
  return {
    roots,
    visited: new Set(),
    dirs: 0,
    files: 0,
    listErrors: 0,
    errorDirs: [],
    done: false,
    deadline: 0,
    conn: null,
  };
}

async function continueWalk(state, timeoutMs) {
  state.deadline = Date.now() + timeoutMs;
  const walk = async (dir, depth) => {
    if (state.done) return;
    if (depth > 8) return;
    const normalizedDir = path.posix.normalize(dir || '.');
    if (state.visited.has(normalizedDir)) return;
    state.visited.add(normalizedDir);
    state.dirs++;
    if (Date.now() > state.deadline) { state.done = true; return; }
    let entries = [];
    try {
      entries = await state.conn.list(normalizedDir);
    } catch (e) {
      state.listErrors++;
      if (state.errorDirs.length < 10) state.errorDirs.push({ dir: normalizedDir, error: e.message });
      return;
    }
    const subdirs = [];
    for (const entry of entries) {
      if (!entry || !entry.name) continue;
      const remotePath = path.posix.join(normalizedDir, entry.name);
      if (entry.type === 'd') subdirs.push(remotePath);
      else if (entry.type === '-') state.files++;
    }
    for (let i = 0; i < subdirs.length && !state.done; i += 4) {
      await Promise.all(subdirs.slice(i, i + 4).map((d) => walk(d, depth + 1)));
    }
  };

  try {
    await Promise.race([
      (async () => {
        for (const root of state.roots) {
          if (state.done) break;
          await walk(root, 0);
        }
        if (!state.done) state.done = true;
      })(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('walk timed out')), timeoutMs)),
    ]);
  } catch (e) {
    // timed out; keep state for next request
  }
}

module.exports = async (req, res) => {
  const started = Date.now();
  const phase = req.query.phase || 'probe';
  const timeoutMs = parseInt(req.query.timeout || '14', 10) * 1000;
  const out = { ok: true, phase, ms: 0 };

  const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
    ? config.sftp.remoteDirs
    : [config.sftp.remoteDir];

  try {
    if (phase === 'probe') {
      const conn = await openConnection();
      out.roots = [];
      try {
        for (const root of roots) {
          const t0 = Date.now();
          const entries = await conn.list(root);
          let dirs = 0, files = 0;
          for (const e of entries) {
            if (!e || !e.name) continue;
            if (e.type === 'd') dirs++;
            else if (e.type === '-') files++;
          }
          out.roots.push({ root, ms: Date.now() - t0, dirs, files });
        }
      } finally {
        await conn.close().catch(() => {});
      }
    } else {
      if (!walkState) {
        walkState = newWalkState(roots);
        walkState.conn = await openConnection();
      }
      const wasDone = walkState.done;
      await continueWalk(walkState, timeoutMs);
      out.stats = {
        dirs: walkState.dirs,
        files: walkState.files,
        listErrors: walkState.listErrors,
        errorDirs: walkState.errorDirs,
      };
      out.done = walkState.done;
      if (walkState.done && walkState.conn) {
        await walkState.conn.close().catch(() => {});
        walkState.conn = null;
      }
    }
  } catch (err) {
    out.ok = false;
    out.error = err.message;
  }
  out.ms = Date.now() - started;
  return res.status(200).json(out);
};
