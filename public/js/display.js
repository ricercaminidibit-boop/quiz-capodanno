(function () {
  const stageViews = {
    lobby: document.getElementById('lobby-view'),
    question: document.getElementById('question-view'),
    reveal: document.getElementById('question-view'),
    wheel: document.getElementById('wheel-view'),
    countdown: document.getElementById('countdown-view'),
    podium: document.getElementById('podium-view'),
    teamDraw: document.getElementById('team-draw-view')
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
  const answerTimerTrack = document.getElementById('answer-timer-track');
  const answerTimerFill = document.getElementById('answer-timer-fill');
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
  const countdownDigits = document.getElementById('countdown-digits');
  const countdownFinale = document.getElementById('countdown-finale');
  const countdownLabel = document.querySelector('.countdown-label');
  const podiumStage = document.getElementById('podium-stage');
  const podiumRest = document.getElementById('podium-rest');
  const revealPlayerName = document.getElementById('reveal-player-name');
  const revealCards = document.getElementById('reveal-cards');
  const revealResult = document.getElementById('reveal-result');

  const TYPE_LABEL = { classic: '❓ Domanda', song: '🎵 Indovina la canzone', image: '🖼️ Indovina l\'immagine' };
  const BLUR_STEPS = [40, 32, 24, 14, 6, 0];

  const wheel = new SpinWheel(wheelCanvas);
  let audioCtx = null;
  let lastSpinToken = null;
  let lastSongToken = null;
  let wheelHideTimer = null;
  let showingWheel = false;
  let showingReveal = false;
  const revealQueue = [];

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
  function sfxTimeout() { tone(220, 0, 0.4, 'square', 0.2); }
  function sfxMidnight() {
    [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.15, 0.9, 'triangle', 0.22));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // QR code for players to join
  fetch('/api/network').then(r => r.json()).then(({ addresses, port, publicUrl }) => {
    const url = publicUrl ? `${publicUrl}/player` : `http://${addresses[0] || location.hostname}:${port}/player`;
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

  // ---------- Midnight countdown ----------
  let countdownTimer = null;
  let lastCountdownToken = null;
  let midnightFired = false;
  let confettiLoopTimer = null;

  function formatCountdown(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function countdownTick(targetTime) {
    const remain = targetTime - Date.now();
    if (remain <= 0) {
      if (!midnightFired) {
        midnightFired = true;
        countdownDigits.style.display = 'none';
        countdownLabel.style.display = 'none';
        countdownFinale.style.display = '';
        sfxMidnight();
        confettiBurst(confettiCanvas, { count: 260 });
        let bursts = 0;
        clearInterval(confettiLoopTimer);
        confettiLoopTimer = setInterval(() => {
          confettiBurst(confettiCanvas, { count: 180 });
          bursts++;
          if (bursts > 6) clearInterval(confettiLoopTimer);
        }, 1500);
      }
      return;
    }
    countdownDigits.textContent = formatCountdown(remain);
    countdownDigits.classList.toggle('final-seconds', remain < 10000);
  }

  function startCountdown(targetTime) {
    stopCountdown(false);
    midnightFired = false;
    countdownDigits.style.display = '';
    countdownLabel.style.display = '';
    countdownFinale.style.display = 'none';
    countdownTick(targetTime);
    countdownTimer = setInterval(() => countdownTick(targetTime), 200);
  }

  function stopCountdown(resetView) {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    if (confettiLoopTimer) { clearInterval(confettiLoopTimer); confettiLoopTimer = null; }
    if (resetView) {
      countdownFinale.style.display = 'none';
      countdownDigits.style.display = '';
      countdownLabel.style.display = '';
    }
  }

  // ---------- Answer timer bar ----------
  let answerTimerRAF = null;
  let answerTimerTotal = null;
  let answerTimerDeadline = null;

  function tickAnswerTimer() {
    if (!answerTimerDeadline) { answerTimerRAF = null; return; }
    const remain = answerTimerDeadline - Date.now();
    const frac = Math.max(0, Math.min(1, remain / answerTimerTotal));
    answerTimerFill.style.transform = `scaleX(${frac})`;
    answerTimerFill.classList.toggle('urgent', frac < 0.3);
    if (remain > 0) answerTimerRAF = requestAnimationFrame(tickAnswerTimer);
    else answerTimerRAF = null; // the server's own fx:wrong (timeout:true) provides the sound cue
  }

  function startAnswerTimer(deadline) {
    if (!deadline) { stopAnswerTimer(); return; }
    answerTimerTrack.style.display = '';
    if (deadline !== answerTimerDeadline) {
      answerTimerDeadline = deadline;
      answerTimerTotal = Math.max(1, deadline - Date.now());
    }
    if (!answerTimerRAF) answerTimerRAF = requestAnimationFrame(tickAnswerTimer);
  }

  function stopAnswerTimer() {
    answerTimerDeadline = null;
    answerTimerTotal = null;
    if (answerTimerRAF) { cancelAnimationFrame(answerTimerRAF); answerTimerRAF = null; }
    answerTimerTrack.style.display = 'none';
    answerTimerFill.style.transform = 'scaleX(1)';
    answerTimerFill.classList.remove('urgent');
  }

  // ---------- Final podium ----------
  function renderPodium(teams) {
    const sorted = [...teams].sort((a, b) => b.score - a.score);
    const top3 = sorted.slice(0, 3);
    const rest = sorted.slice(3);
    const medals = ['🥇', '🥈', '🥉'];
    podiumStage.innerHTML = top3.map((t, i) => `
      <div class="podium-step rank-${i + 1}">
        <div class="podium-name">${medals[i]} ${escapeHtml(t.name)}</div>
        <div class="podium-score">${t.score} pt</div>
        <div class="podium-riser" style="background-color:${t.color}">${i + 1}</div>
      </div>`).join('');
    podiumRest.innerHTML = rest.map((t, i) => `
      <span class="chip" style="background:${t.color}22; border:1px solid ${t.color};">
        ${i + 4}º ${escapeHtml(t.name)} — ${t.score} pt
      </span>`).join('');
  }

  function render(state) {
    gameTitle.textContent = `🎉 ${state.settings.title || 'Quiz di Capodanno'} 🥂`;
    renderScoreboard(state.teams);

    // Midnight countdown takes priority over everything else
    if (state.countdown && state.countdown.active) {
      if (state.countdown.token !== lastCountdownToken) {
        lastCountdownToken = state.countdown.token;
        startCountdown(state.countdown.targetTime);
      }
      setView('countdown');
      return;
    } else if (lastCountdownToken !== null) {
      lastCountdownToken = null;
      stopCountdown(true);
    }

    if (showingWheel || showingReveal) return; // overlay takes priority while active

    if (state.podium) {
      renderPodium(state.teams);
      setView('podium');
      return;
    }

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
      startAnswerTimer(state.answerDeadline);
    } else {
      buzzBanner.style.display = 'none';
      stopAnswerTimer();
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

  // ---------- Team reveal (fake random draw) ----------
  function processRevealQueue() {
    if (showingReveal || !revealQueue.length) return;
    if (lastKnownState && lastKnownState.countdown && lastKnownState.countdown.active) return; // midnight takes priority
    const d = revealQueue.shift();
    runTeamReveal(d);
  }

  function runTeamReveal(d) {
    const teams = (lastKnownState && lastKnownState.teams) || [];
    const targetIndex = teams.findIndex(t => t.id === d.teamId);
    if (targetIndex === -1) { processRevealQueue(); return; }

    showingReveal = true;
    setView('teamDraw');
    revealPlayerName.textContent = d.playerName;
    revealResult.style.display = 'none';
    revealCards.innerHTML = teams.map(t => `
      <div class="reveal-card" data-team="${t.id}">
        <div class="reveal-dot" style="background:${t.color}"></div>
        <div class="reveal-name">${escapeHtml(t.name)}</div>
      </div>`).join('');
    const cards = [...revealCards.querySelectorAll('.reveal-card')];

    let steps = 16;
    const stepDelayBase = 90;
    function tick() {
      cards.forEach(c => c.classList.remove('active'));
      if (steps <= 0) {
        cards[targetIndex].classList.add('active', 'landed');
        revealResult.textContent = `🎊 ${d.playerName} è nella ${d.teamName}!`;
        revealResult.style.display = '';
        sfxCorrect();
        confettiBurst(confettiCanvas, { colors: [d.teamColor, '#f5c542', '#fff'] });
        setTimeout(() => {
          showingReveal = false;
          if (lastKnownState) render(lastKnownState);
          processRevealQueue();
        }, 2400);
        return;
      }
      const idx = Math.floor(Math.random() * cards.length);
      cards[idx].classList.add('active');
      tone(300 + idx * 90, 0, 0.05, 'square', 0.12);
      steps--;
      setTimeout(tick, stepDelayBase + (16 - steps) * 14);
    }
    tick();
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
    processRevealQueue();
  });

  socket.on('fx:teamReveal', (d) => { revealQueue.push(d); processRevealQueue(); });
  socket.on('fx:buzz', (d) => { flashChip(d.teamId, 'flash-buzz'); sfxBuzz(); });
  socket.on('fx:correct', (d) => {
    flashChip(d.teamId, 'flash-correct');
    sfxCorrect();
    confettiBurst(confettiCanvas, { colors: [d.color, '#f5c542', '#fff'] });
  });
  socket.on('fx:wrong', (d) => { flashChip(d.teamId, 'flash-wrong'); d.timeout ? sfxTimeout() : sfxWrong(); });
})();
