// Lancia tutti i file *.test.js in questa cartella passandoli come argomenti espliciti a
// "node --test", invece di affidarsi al glob pattern del test runner ("tests/**/*.test.js"):
// quel glob non è supportato dal test runner di ogni versione di Node (es. fallisce su
// Node 18 in CI), mentre un elenco esplicito di file funziona dappertutto.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const testDir = __dirname;
const files = fs.readdirSync(testDir)
  .filter(name => name.endsWith('.test.js'))
  .sort()
  .map(name => path.join(testDir, name));

if (!files.length) {
  console.error('Nessun file *.test.js trovato in ' + testDir);
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status === null ? 1 : result.status);
