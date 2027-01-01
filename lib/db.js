const path = require('path');
const fs = require('fs');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');

// DB_DIR è configurabile (usato dalla suite di test per isolare ogni run in una
// cartella temporanea); di default resta "data/" come sempre.
const DATA_DIR = process.env.DB_DIR ? path.resolve(process.env.DB_DIR) : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'db.json');
const adapter = new FileSync(DB_PATH);
const db = low(adapter);

const DEFAULT_WHEEL_SEGMENTS = [
  { id: 'w1', label: '+10 punti', color: '#2e7d32', points: 10 },
  { id: 'w2', label: '-10 punti', color: '#c62828', points: -10 },
  { id: 'w3', label: '+20 punti', color: '#1565c0', points: 20 },
  { id: 'w4', label: 'Sorpresa!', color: '#6a1b9a', points: 0 },
  { id: 'w5', label: '+5 punti', color: '#00838f', points: 5 },
  { id: 'w6', label: 'Jolly: doppio turno', color: '#ef6c00', points: 0 },
  { id: 'w7', label: '-5 punti', color: '#ad1457', points: -5 },
  { id: 'w8', label: '+15 punti', color: '#2e7d32', points: 15 }
];

db.defaults({
  teams: [],
  players: [],
  roster: [],
  questions: [],
  assets: [],
  wheel: { segments: DEFAULT_WHEEL_SEGMENTS },
  settings: { title: 'Quiz di Capodanno', answerTimeLimit: 0, rosterEnabled: false, rosterMode: 'fixed' },
  categoryGame: { usedCategories: [] },
  pointsLog: []
}).write();

// db.defaults() non aggiunge chiavi nuove dentro un oggetto "settings" già esistente su un
// db.json creato prima che questa chiave esistesse: la retrocompiliamo qui esplicitamente.
if (db.get('settings.rosterMode').value() === undefined) db.set('settings.rosterMode', 'fixed').write();

// Auto-popolamento: su un host con disco non persistente (es. Render free tier), ogni
// redeploy riparte da un database vuoto. Se non c'è traccia di squadre o domande, ricarica
// il contenuto di default committato nel codice, così il sito funziona subito senza bisogno
// di rilanciare script manuali dopo ogni aggiornamento. Non tocca nulla se il conduttore ha
// già impostato qualcosa (squadre O domande presenti), per non sovrascrivere mai dati reali.
const SEED_PATH = path.join(__dirname, '..', 'seed', 'default-state.json');
if (!process.env.SEED_DISABLE && db.get('teams').value().length === 0 && db.get('questions').value().length === 0 && fs.existsSync(SEED_PATH)) {
  try {
    const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
    if (Array.isArray(seed.teams)) db.set('teams', seed.teams).write();
    if (Array.isArray(seed.roster)) db.set('roster', seed.roster).write();
    if (Array.isArray(seed.questions)) db.set('questions', seed.questions).write();
    if (seed.wheel && Array.isArray(seed.wheel.segments)) db.set('wheel', seed.wheel).write();
    if (seed.settings) db.set('settings', seed.settings).write();
    if (seed.categoryGame) db.set('categoryGame', seed.categoryGame).write();
    console.log(`[seed] Dati di default caricati: ${seed.teams.length} squadre, ${seed.roster.length} nomi in rosa, ${seed.questions.length} domande.`);
  } catch (e) {
    console.error('[seed] Errore nel caricamento del fixture di default:', e.message);
  }
}

module.exports = db;
module.exports.DEFAULT_WHEEL_SEGMENTS = DEFAULT_WHEEL_SEGMENTS;
