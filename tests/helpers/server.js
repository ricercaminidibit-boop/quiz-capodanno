// Helper per i test: avvia una vera istanza del server come processo figlio, isolata
// (porta libera + cartella dati temporanea), e la ferma a fine test. Ogni test file la usa
// per parlare col server via socket.io-client esattamente come farebbe un client reale.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');

const SERVER_PATH = path.join(__dirname, '..', '..', 'server.js');
const ADMIN_PASSWORD = 'test-password';

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function waitForReady(proc, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('Timeout avvio server:\n' + out)), timeoutMs);
    function onData(d) {
      out += d.toString();
      if (out.includes('Quiz di Capodanno - server avviato')) {
        clearTimeout(timer);
        proc.stdout.off('data', onData);
        resolve();
      }
    }
    proc.stdout.on('data', onData);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Il server è uscito subito (codice ${code}):\n${out}`));
    });
  });
}

// seedMode: 'default' usa il fixture reale (seed/default-state.json), 'empty' parte senza
// squadre/domande/roster (SEED_DISABLE=1), utile per test che vogliono uno stato pulito.
async function startTestServer({ seedMode = 'empty' } = {}) {
  const port = await findFreePort();
  const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nye-quiz-test-'));
  const env = {
    ...process.env,
    PORT: String(port),
    ADMIN_PASSWORD,
    DB_DIR: dbDir,
    PUBLIC_URL: ''
  };
  if (seedMode === 'empty') env.SEED_DISABLE = '1';

  const proc = spawn(process.execPath, [SERVER_PATH], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderrBuf = '';
  proc.stderr.on('data', (d) => { stderrBuf += d.toString(); });
  await waitForReady(proc);

  return {
    port,
    url: `http://localhost:${port}`,
    adminPassword: ADMIN_PASSWORD,
    getStderr: () => stderrBuf,
    async stop() {
      proc.kill('SIGTERM');
      await new Promise((resolve) => proc.once('exit', resolve));
      fs.rmSync(dbDir, { recursive: true, force: true });
    }
  };
}

module.exports = { startTestServer };
