(function () {
  const stageViews = {
    lobby: document.getElementById('lobby-view'),
    question: document.getElementById('question-view'),
    reveal: document.getElementById('question-view'),
    wheel: document.getElementById('wheel-view')
  };
  const questionTypeBadge = document.getElementById('question-type-badge');
  const questionText = document.getElementById('question-text');
  const imageWrap = document.getElementById('image-wrap');
  const questionImage = document.getElementById('question-image');
  const songWrap = document.getElementById('song-wrap');
  const vinyl = document.getElementById('vinyl');
  const songAudio = document.getElementById('song-audio');
  const buzzBanner = document.getElementById('buzz-banner');
  const buzzBannerText = document.getElementById('buzz-banner-text');
  const excludedRow = document.getElementById('excluded-row');
  const answerBanner = document.getElementById('answer-banner');
  const answerText = document.getElementById('answer-text');
  const scoreboard = document.getElementById('scoreboard');
  const wheelCanvas = document.getElementById('wheel-canvas');
  const wheelResultEl = document.getElementById('wheel-result');
  const unlockOverlay = document.getElementById('unlock-overlay');
  const unlockBtn = document.getElementById('unlock-btn');
  const confettiCanvas = document.getElementById('confetti-canvas');
  const fireworksCanvas = document.getElementById('fireworks-canvas');
  const gameTitle = document.getElementById('game-title');
  const qrJoin = document.getElementById('qr-join');

  const TYPE_LABEL = { classic: '❓ Domanda', song: '🎵 Indovina la canzone', image: '🖼️ Indovina l\'immagine' };
  const BLUR_STEPS = [40, 32, 24, 14, 6, 0];

  const wheel = new SpinWheel(wheelCanvas);
  let audioCtx = null;
  let lastSpinToken = null;
  let lastSongToken = null;
  let wheelHideTimer = null;
  let showingWheel = false;

  startFireworks(fireworksCanvas, { density: 0.5 });

  function unlockAudio() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) {}
    songAudio.play().then(() => songAudio.pause()).catch(() => {});
    unlockOverlay.classList.add('hidden');
  }
  unlockBtn.addEventListener('click', unlockAudio);

  function tone(freq, start, dur, type = 'sine', gainVal = 0.2) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(gainVal, audioCtx.currentTime + start);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + start + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(audioCtx.currentTime + start);
    osc.stop(audioCtx.currentTime + start + dur + 0.05);
  }
  function sfxCorrect() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.3, 'triangle', 0.22)); }
  function sfxWrong() { tone(160, 0, 0.5, 'sawtooth', 0.22); tone(110, 0.1, 0.5, 'sawtooth', 0.18); }
  function sfxBuzz() { tone(880, 0, 0.12, 'square', 0.15); }
  function sfxWheel() { [392, 494, 587, 784].forEach((f, i) => tone(f, i * 0.05, 0.4, 'triangle', 0.18)); }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // QR code for players to join
  fetch('/api/network').then(r => r.json()).then(({ addresses, port }) => {
    const addr = addresses[0] || location.hostname;
    const url = `http://${addr}:${port}/player`;
    qrJoin.innerHTML = `<img src="/api/qrcode?text=${encodeURIComponent(url)}" width="110" height="110" alt="QR">
      <div style="text-align:left;"><div class="muted" style="font-size:0.95rem;">Scansiona per entrare</div><code class="url" style="font-size:0.8rem;">${url}</code></div>`;
  }).catch(() => {});

  function setView(name) {
    const els = [...new Set(Object.values(stageViews))];
    els.forEach(el => (el.style.display = 'none'));
    if (stageViews[name]) stageViews[name].style.display = 'flex';
  }

  function renderScoreboard(teams) {
    const sorted = [...teams].sort((a, b) => b.score - a.score);
    const medals = ['🥇', '🥈', '🥉'];
    scoreboard.innerHTML = sorted.map((t, i) => `
      <div class="score-chip" data-team="${t.id}">
        <span class="rank">${medals[i] || i + 1}</span>
        <span class="team-dot" style="background:${t.color}"></span>
        <span>${escapeHtml(t.name)}</span>
        <span class="pts">${t.score} pt</span>
      </div>`).join('');
  }

  function flashChip(teamId, cls) {
    const chip = scoreboard.querySelector(`.score-chip[data-team="${teamId}"]`);
    if (!chip) return;
    chip.classList.add(cls);
    setTimeout(() => chip.classList.remove(cls), 1400);
  }

  function render(state) {
    gameTitle.textContent = `🎉 ${state.settings.title || 'Quiz di Capodanno'} 🥂`;
    renderScoreboard(state.teams);

    if (showingWheel) return; // wheel overlay takes priority while active

    if (state.phase === 'lobby' || !state.question) {
      setView('lobby');
      return;
    }

    setView(state.phase === 'reveal' ? 'reveal' : 'question');
    const q = state.question;
    questionTypeBadge.style.display = '';
    questionTypeBadge.textContent = TYPE_LABEL[q.type] || '❓ Domanda';
    questionText.textContent = q.text || '';

    imageWrap.style.display = q.type === 'image' ? '' : 'none';
    if (q.type === 'image') {
      if (questionImage.src !== location.origin + q.imageAssetUrl) questionImage.src = q.imageAssetUrl || '';
      const step = Math.max(0, Math.min(5, state.imageRevealStep || 0));
      questionImage.style.filter = `blur(${BLUR_STEPS[step]}px)`;
    }

    songWrap.style.display = q.type === 'song' ? '' : 'none';
    if (q.type === 'song') {
      const src = q.audioAssetUrl || '';
      if (src && !songAudio.src.endsWith(src)) songAudio.src = src;
      if (state.songToken !== lastSongToken) {
        lastSongToken = state.songToken;
        songAudio.currentTime = 0;
      }
      if (state.songPlaying) {
        songAudio.play().catch(() => {});
        vinyl.classList.add('spinning');
      } else {
        songAudio.pause();
        vinyl.classList.remove('spinning');
      }
    } else {
      songAudio.pause();
    }

    if (state.buzzOrder.length > 0) {
      const first = state.buzzOrder[0];
      buzzBanner.style.display = '';
      buzzBanner.style.background = first.color;
      buzzBannerText.textContent = `🙋 ${first.teamName}${first.playerName ? ' (' + first.playerName + ')' : ''} ha premuto!`;
    } else {
      buzzBanner.style.display = 'none';
    }

    excludedRow.innerHTML = state.excludedTeams.map(id => {
      const t = state.teams.find(tt => tt.id === id);
      return t ? `<span class="chip">${escapeHtml(t.name)} ❌</span>` : '';
    }).join('');

    if (state.revealed && state.answer) {
      answerBanner.style.display = '';
      answerText.textContent = `💡 Risposta: ${state.answer}`;
    } else {
      answerBanner.style.display = 'none';
    }
  }

  function runWheelSpin(state) {
    showingWheel = true;
    clearTimeout(wheelHideTimer);
    setView('wheel');
    wheelResultEl.style.display = 'none';
    wheel.setSegments(state.wheel.segments);
    wheel.spinTo(state.wheel.resultIndex, 5000).then(() => {
      const seg = state.wheel.segments[state.wheel.resultIndex];
      wheelResultEl.textContent = `🎉 ${seg.label}!`;
      wheelResultEl.style.display = '';
      sfxWheel();
      confettiBurst(confettiCanvas, { colors: [seg.color, '#f5c542', '#fff'] });
      wheelHideTimer = setTimeout(() => {
        showingWheel = false;
        if (lastKnownState) render(lastKnownState);
      }, 4500);
    });
  }

  let lastKnownState = null;
  const socket = io();
  socket.on('connect', () => socket.emit('hello', { role: 'display' }));

  socket.on('state:public', (state) => {
    lastKnownState = state;
    wheel.setSegments(state.wheel.segments);
    if (state.wheel.spinToken && state.wheel.spinToken !== lastSpinToken && state.wheel.spinning) {
      lastSpinToken = state.wheel.spinToken;
      runWheelSpin(state);
      return;
    }
    render(state);
  });

  socket.on('fx:buzz', (d) => { flashChip(d.teamId, 'flash-buzz'); sfxBuzz(); });
  socket.on('fx:correct', (d) => {
    flashChip(d.teamId, 'flash-correct');
    sfxCorrect();
    confettiBurst(confettiCanvas, { colors: [d.color, '#f5c542', '#fff'] });
  });
  socket.on('fx:wrong', (d) => { flashChip(d.teamId, 'flash-wrong'); sfxWrong(); });
})();
