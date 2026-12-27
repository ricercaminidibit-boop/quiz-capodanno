(function () {
  const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#00acc1', '#d81b60'];

  const joinScreen = document.getElementById('join-screen');
  const playScreen = document.getElementById('play-screen');
  const rosterJoinCard = document.getElementById('roster-join-card');
  const freeJoinCard = document.getElementById('free-join-card');
  const rosterNameList = document.getElementById('roster-name-list');
  const rosterError = document.getElementById('roster-error');
  const nameInput = document.getElementById('name-input');
  const teamListEl = document.getElementById('team-list');
  const newTeamInput = document.getElementById('new-team-input');
  const colorPicker = document.getElementById('color-picker');
  const joinBtn = document.getElementById('join-btn');
  const joinError = document.getElementById('join-error');
  const buzzBtn = document.getElementById('buzz-btn');
  const buzzLabel = document.getElementById('buzz-label');
  const statusLine = document.getElementById('status-line');
  const myTeamDot = document.getElementById('my-team-dot');
  const myTeamName = document.getElementById('my-team-name');
  const myPlayerName = document.getElementById('my-player-name');
  const myTeamScore = document.getElementById('my-team-score');
  const changeTeamBtn = document.getElementById('change-team-btn');
  const renameTeamBtn = document.getElementById('rename-team-btn');
  const toast = document.getElementById('toast');

  let myName = localStorage.getItem('nye_name') || '';
  let myTeamId = null;
  let selectedExistingTeamId = null;
  let selectedColor = COLORS[0];
  let lastState = null;
  let joined = false;

  nameInput.value = myName;

  function showToast(text, ms = 2200) {
    toast.textContent = text;
    toast.style.display = 'block';
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => (toast.style.display = 'none'), ms);
  }

  function beep(freq = 440, dur = 0.12, type = 'sine') {
    try {
      const ctx = beep._ctx || (beep._ctx = new (window.AudioContext || window.webkitAudioContext)());
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = type;
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + dur);
    } catch (e) {}
  }

  function renderColorPicker() {
    colorPicker.innerHTML = '';
    COLORS.forEach(c => {
      const sw = document.createElement('div');
      sw.className = 'color-swatch' + (c === selectedColor ? ' selected' : '');
      sw.style.background = c;
      sw.addEventListener('click', () => { selectedColor = c; renderColorPicker(); });
      colorPicker.appendChild(sw);
    });
  }
  renderColorPicker();

  function renderTeamList(teams) {
    teamListEl.innerHTML = '';
    if (!teams.length) {
      teamListEl.innerHTML = '<p class="muted">Nessuna squadra ancora: creane una qui sotto 👇</p>';
      return;
    }
    teams.forEach(t => {
      const el = document.createElement('div');
      el.className = 'team-pick' + (selectedExistingTeamId === t.id ? ' selected' : '');
      el.innerHTML = `<span class="team-dot" style="background:${t.color}"></span><span>${escapeHtml(t.name)}</span>`;
      el.addEventListener('click', () => {
        selectedExistingTeamId = t.id;
        newTeamInput.value = '';
        renderTeamList(teams);
      });
      teamListEl.appendChild(el);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  newTeamInput.addEventListener('input', () => {
    if (newTeamInput.value.trim()) {
      selectedExistingTeamId = null;
      renderTeamList(lastState ? lastState.teams : []);
    }
  });

  let rosterClaiming = false;
  function renderRosterList(names) {
    rosterNameList.innerHTML = '';
    if (!names.length) {
      rosterNameList.innerHTML = '<p class="muted">Tutti i posti sono stati scelti: chiedi al conduttore.</p>';
      return;
    }
    names.forEach(n => {
      const el = document.createElement('div');
      el.className = 'team-pick';
      el.textContent = n.name;
      el.addEventListener('click', () => {
        if (rosterClaiming) return;
        rosterClaiming = true;
        rosterError.style.display = 'none';
        socket.emit('player:claimRoster', { rosterId: n.id });
      });
      rosterNameList.appendChild(el);
    });
  }

  const socket = io();
  const storedPlayerId = localStorage.getItem('nye_player_id') || null;

  socket.on('connect', () => {
    socket.emit('hello', { role: 'player', playerId: storedPlayerId });
  });

  socket.on('player:session', ({ playerId, name, teamId }) => {
    localStorage.setItem('nye_player_id', playerId);
    localStorage.setItem('nye_name', name);
    myName = name;
    myTeamId = teamId;
    joined = true;
    rosterClaiming = false;
    showJoinedUI();
  });

  socket.on('player:claimError', ({ message } = {}) => {
    rosterClaiming = false;
    rosterError.textContent = message || 'Qualcosa è andato storto, riprova.';
    rosterError.style.display = '';
  });

  socket.on('state:public', (state) => {
    lastState = state;
    if (!joined) {
      if (state.rosterActive) {
        rosterJoinCard.style.display = '';
        freeJoinCard.style.display = 'none';
        renderRosterList(state.rosterAvailable);
      } else {
        rosterJoinCard.style.display = 'none';
        freeJoinCard.style.display = '';
        renderTeamList(state.teams);
      }
      return;
    }
    const myTeam = state.teams.find(t => t.id === myTeamId);
    if (!myTeam) {
      joined = false;
      myTeamId = null;
      showJoinScreen();
      if (state.rosterActive) {
        rosterJoinCard.style.display = '';
        freeJoinCard.style.display = 'none';
        renderRosterList(state.rosterAvailable);
      } else {
        rosterJoinCard.style.display = 'none';
        freeJoinCard.style.display = '';
        renderTeamList(state.teams);
      }
      return;
    }
    changeTeamBtn.style.display = state.rosterActive ? 'none' : '';
    updatePlayScreen(state, myTeam);
  });

  socket.on('fx:correct', (d) => {
    if (d.teamId === myTeamId) {
      showToast(`✅ Risposta corretta! +${d.points} punti`);
      beep(660, 0.25, 'triangle');
      navigator.vibrate && navigator.vibrate([60, 40, 60]);
    }
  });
  socket.on('fx:wrong', (d) => {
    if (d.teamId === myTeamId) {
      showToast('❌ Risposta sbagliata, tocca alle altre squadre');
      beep(180, 0.3, 'sawtooth');
      navigator.vibrate && navigator.vibrate(200);
    }
  });
  socket.on('fx:buzz', (d) => {
    if (d.teamId !== myTeamId) beep(300, 0.08, 'square');
  });

  function showJoinScreen() {
    joinScreen.style.display = '';
    playScreen.style.display = 'none';
  }
  function showJoinedUI() {
    joinScreen.style.display = 'none';
    playScreen.style.display = '';
    myPlayerName.textContent = myName;
  }

  joinBtn.addEventListener('click', () => {
    const name = nameInput.value.trim();
    joinError.style.display = 'none';
    if (!name) {
      joinError.textContent = 'Inserisci il tuo nome.';
      joinError.style.display = '';
      return;
    }
    if (!selectedExistingTeamId && !newTeamInput.value.trim()) {
      joinError.textContent = 'Scegli una squadra esistente oppure creane una nuova.';
      joinError.style.display = '';
      return;
    }
    localStorage.setItem('nye_name', name);
    socket.emit('player:join', {
      name,
      teamId: selectedExistingTeamId || null,
      newTeamName: selectedExistingTeamId ? null : newTeamInput.value.trim(),
      color: selectedColor,
      playerId: storedPlayerId
    });
  });

  renameTeamBtn.addEventListener('click', () => {
    const current = myTeamName.textContent || '';
    const name = prompt('Nuovo nome della vostra squadra:', current);
    if (name && name.trim() && name.trim() !== current) {
      socket.emit('player:team:rename', { name: name.trim() });
    }
  });

  changeTeamBtn.addEventListener('click', () => {
    joined = false;
    myTeamId = null;
    showJoinScreen();
    if (lastState) renderTeamList(lastState.teams);
  });

  let lastBuzzOwnerKnown = false;
  function updatePlayScreen(state, myTeam) {
    myTeamDot.style.background = myTeam.color;
    myTeamName.textContent = myTeam.name;
    myTeamScore.textContent = `${myTeam.score} pt`;

    buzzBtn.classList.remove('locked-mine', 'excluded', 'pulse');
    buzzBtn.disabled = true;

    if (state.phase !== 'question') {
      buzzLabel.textContent = 'ATTENDI...';
      statusLine.textContent = state.phase === 'reveal' && state.revealed && state.answer
        ? `💡 Risposta: ${state.answer}`
        : 'Il conduttore sta preparando la prossima domanda.';
      return;
    }

    if (state.excludedTeams.includes(myTeam.id)) {
      buzzBtn.classList.add('excluded');
      buzzLabel.textContent = 'AVETE GIÀ SBAGLIATO';
      statusLine.textContent = 'Aspetta la prossima domanda.';
      return;
    }

    if (state.buzzOrder.length > 0) {
      const first = state.buzzOrder[0];
      if (first.teamId === myTeam.id) {
        buzzBtn.classList.add('locked-mine');
        buzzLabel.textContent = 'HAI PRENOTATO! 🙌';
        statusLine.textContent = 'Rispondi ad alta voce!';
      } else {
        buzzLabel.textContent = `${first.teamName} HA PRENOTATO`;
        statusLine.textContent = 'Non sei stato il più veloce questa volta.';
      }
      return;
    }

    if (state.buzzerOpen) {
      buzzBtn.disabled = false;
      buzzBtn.classList.add('pulse');
      buzzLabel.textContent = 'PRENOTATI! 🔴';
      statusLine.textContent = 'Premi ora se sai la risposta!';
    } else {
      buzzLabel.textContent = 'ATTENDI IL VIA...';
      statusLine.textContent = 'Il buzzer non è ancora aperto.';
    }
  }

  buzzBtn.addEventListener('click', () => {
    if (buzzBtn.disabled) return;
    socket.emit('player:buzz');
    beep(500, 0.1, 'square');
    navigator.vibrate && navigator.vibrate(80);
  });
})();
