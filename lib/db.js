const path = require('path');
const fs = require('fs');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');

const DATA_DIR = path.join(__dirname, '..', 'data');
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
  settings: { title: 'Quiz di Capodanno', answerTimeLimit: 0, rosterEnabled: false },
  categoryGame: { usedCategories: [] }
}).write();

module.exports = db;
module.exports.DEFAULT_WHEEL_SEGMENTS = DEFAULT_WHEEL_SEGMENTS;
