(function () {
  const stageViews = {
    lobby: document.getElementById('lobby-view'),
    question: document.getElementById('question-view'),
    reveal: document.getElementById('question-view'),
    wheel: document.getElementById('wheel-view'),
    countdown: document.getElementById('countdown-view'),
    podium: document.getElementById('podium-view'),
    stats: document.getElementById('stats-view'),
    teamDraw: document.getElementById('team-draw-view'),
    categoryWheel: document.getElementById('category-wheel-view'),
    categoryIntro: document.getElementById('category-intro-view'),
    categoryQuestion: document.getElementById('category-question-view'),
    categoryExhausted: document.getElementById('category-exhausted-view'),
    categoryAllDone: document.getElementById('category-all-done-view'),
    categoryHistory: document.getElementById('category-history-view'),
    categoryGrid: document.getElementById('category-grid-view'),
    categoryBuzz: document.getElementById('category-buzz-view')
  };
  const categoryHistoryText = document.getElementById('category-history-text');
  const categoryHistoryTimer = document.getElementById('category-history-timer');
  const categoryGridTitle = document.getElementById('category-grid-title');
  const categoryGridTable = document.getElementById('category-grid-table');
  const categoryBuzzBadge = document.getElementById('category-buzz-badge');
  const categoryBuzzText = document.getElementById('category-buzz-text');
  const categoryBuzzImage = document.getElementById('category-buzz-image');
  const categoryBuzzCircuit = document.getElementById('category-buzz-circuit');
  let catBuzzCircuitRenderedForQ = null;
  const categoryBuzzAudioBadge = document.getElementById('category-buzz-audio-badge');
  const categoryBuzzStatus = document.getElementById('category-buzz-status');
  const categoryBuzzReveal = document.getElementById('category-buzz-reveal');
  const categoryHistoryMapImg = document.getElementById('category-history-map-img');
  const categoryHistoryCircles = document.getElementById('category-history-circles');
  const questionTypeBadge = document.getElementById('question-type-badge');
  const questionText = document.getElementById('question-text');
  const imageWrap = document.getElementById('image-wrap');
  const questionImage = document.getElementById('question-image');
  const songWrap = document.getElementById('song-wrap');
  const vinyl = document.getElementById('vinyl');
  const songAudio = document.getElementById('song-audio');
  const circuitWrap = document.getElementById('circuit-wrap');
  let circuitRenderedForQ = null;
  const buzzBanner = document.getElementById('buzz-banner');
  const buzzBannerText = document.getElementById('buzz-banner-text');
  const answerTimerTrack = document.getElementById('answer-timer-track');
  const answerTimerFill = document.getElementById('answer-timer-fill');
  const answerTimerSeconds = document.getElementById('answer-timer-seconds');
  const excludedRow = document.getElementById('excluded-row');
  const answerBanner = document.getElementById('answer-banner');
  const answerText = document.getElementById('answer-text');
  const wheelCanvas = document.getElementById('wheel-canvas');
  const wheelResultEl = document.getElementById('wheel-result');
  const unlockOverlay = document.getElementById('unlock-overlay');
  const unlockBtn = document.getElementById('unlock-btn');
  const scarsissimaOverlay = document.getElementById('scarsissima-overlay');
  const scarsissimaTitle = document.getElementById('scarsissima-title');
  const scarsissimaSub = document.getElementById('scarsissima-sub');
  const scarsissimaResult = document.getElementById('scarsissima-result');
  const scarsissimaOptBonus = document.getElementById('scarsissima-opt-bonus');
  const scarsissimaOptMalus = document.getElementById('scarsissima-opt-malus');
  let lastScarsissimaToken = null;
  let scarsissimaFlickerTimer = null;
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
  const categoryWheelCanvas = document.getElementById('category-wheel-canvas');
  const categoryWheelResultEl = document.getElementById('category-wheel-result');
  const categoryIntroEmoji = document.getElementById('category-intro-emoji');
  const categoryIntroLabel = document.getElementById('category-intro-label');
  const categoryIntroCount = document.getElementById('category-intro-count');
  const categoryIntroCard = document.getElementById('category-intro-card');
  const categoryClaimRows = document.getElementById('category-claim-rows');
  const categoryCatBadge = document.getElementById('category-cat-badge');
  const categoryQuestionText = document.getElementById('category-question-text');
  const categoryOptionsList = document.getElementById('category-options-list');
  const categoryTeamTimers = document.getElementById('category-team-timers');
  const categoryExhaustedLabel = document.getElementById('category-exhausted-label');

  const CATEGORY_META = {
    lingue: { label: 'Lingue', color: '#f4a6a6', emoji: '🗣️' },
    cg: { label: 'Cultura Generale', color: '#ffcf9e', emoji: '🧠' },
    musica: { label: 'Sarabanda', color: '#f6b4d6', emoji: '🎵' },
    logica: { label: 'Logica', color: '#c9aef0', emoji: '🧩' },
    scienza: { label: 'Scienza', color: '#a3c9f2', emoji: '🔬' },
    opera: { label: "Riconosci l'opera", color: '#9fe0c7', emoji: '🖼️' },
    storia: { label: 'Storia', color: '#d9c9a3', emoji: '🗺️' },
    spettacolo: { label: 'Spettacolo', color: '#f5e39e', emoji: '🎬' }
  };

  const TYPE_LABEL = { classic: '❓ Domanda', song: '🎵 Indovina la canzone', image: '🖼️ Indovina l\'immagine', circuit: '🔌 Circuito logico' };
  const BLUR_STEPS = [40, 32, 24, 14, 6, 0];

  const wheel = new SpinWheel(wheelCanvas);
  const catWheel = new SpinWheel(categoryWheelCanvas);
  let audioCtx = null;
  let lastSpinToken = null;
  let lastSongToken = null;
  let lastCatSongToken = null;
  const categoryAudioBadge = document.getElementById('category-audio-badge');
  const categoryQuestionImage = document.getElementById('category-question-image');
  const categoryMatchGrid = document.getElementById('category-match-grid');
  const categoryMatchCities = document.getElementById('category-match-cities');
  let wheelHideTimer = null;
  let showingWheel = false;
  let showingReveal = false;
  let showingCatWheel = false;
  let lastCatSpinToken = null;
  let catWheelHideTimer = null;
  let catTimerRAF = null;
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
  function sfxAnswered() { tone(520, 0, 0.12, 'sine', 0.2); }
  function sfxWheel() { [392, 494, 587, 784].forEach((f, i) => tone(f, i * 0.05, 0.4, 'triangle', 0.18)); }
  function sfxTimeout() { tone(220, 0, 0.4, 'square', 0.2); }
  function sfxMidnight() {
    [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.15, 0.9, 'triangle', 0.22));
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Riduce il font quando il testo è lungo, così la domanda entra sempre nello schermo senza scroll
  function fitTextToScreen(el, text) {
    el.textContent = text || '';
    const len = (text || '').length;
    el.classList.remove('long-text', 'very-long-text');
    if (len > 260) el.classList.add('very-long-text');
    else if (len > 140) el.classList.add('long-text');
  }

  function fitOptionsToScreen(listEl, options, hasImage) {
    const totalLen = (options || []).reduce((sum, o) => sum + String(o).length, 0) + (hasImage ? 160 : 0);
    listEl.classList.remove('compact-options', 'very-compact-options');
    if (totalLen > 320) listEl.classList.add('very-compact-options');
    else if (totalLen > 180) listEl.classList.add('compact-options');
  }

  // QR code for players to join: big & centered in the lobby, small corner icon once the game is underway
  const qrCorner = document.getElementById('qr-corner');
  fetch('/api/network').then(r => r.json()).then(({ addresses, port, publicUrl }) => {
    const url = publicUrl ? `${publicUrl}/player` : `http://${addresses[0] || location.hostname}:${port}/player`;
    const qrSrc = `/api/qrcode?text=${encodeURIComponent(url)}`;
    qrJoin.innerHTML = `<img src="${qrSrc}" alt="QR">
      <div style="text-align:left;"><div class="muted" style="font-size:1.1rem;">Scansiona per entrare</div><code class="url" style="font-size:0.9rem;">${url}</code></div>`;
    qrCorner.innerHTML = `<img src="${qrSrc}" alt="QR">`;
  }).catch(() => {});

  function setView(name) {
    const els = [...new Set(Object.values(stageViews))];
    els.forEach(el => (el.style.display = 'none'));
    if (stageViews[name]) stageViews[name].style.display = 'flex';
    qrCorner.style.display = name === 'lobby' ? 'none' : 'block';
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
    answerTimerSeconds.textContent = `⏱️ ${Math.ceil(Math.max(0, remain) / 1000)}s`;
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
    answerTimerSeconds.textContent = '';
  }

  // ---------- Final podium (animated hype reveal) ----------
  function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

  const RISER_HEIGHT = { 1: 220, 2: 160, 3: 120 };

  function animateReveal(scoreEl, riserEl, finalValue, finalHeight, durationMs) {
    return new Promise(resolve => {
      const start = performance.now();
      function step(now) {
        const progress = Math.min(1, (now - start) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 2);
        scoreEl.textContent = `${Math.round(finalValue * eased)} pt`;
        riserEl.style.height = `${Math.round(finalHeight * eased)}px`;
        if (progress < 1) requestAnimationFrame(step);
        else { scoreEl.textContent = `${finalValue} pt`; riserEl.style.height = `${finalHeight}px`; resolve(); }
      }
      requestAnimationFrame(step);
    });
  }

  function sfxTick() { tone(1200, 0, 0.04, 'square', 0.07); }
  function sfxDrumroll(durationMs) {
    const steps = Math.floor(durationMs / 90);
    for (let i = 0; i < steps; i++) tone(140 + (i % 3) * 20, i * 0.09, 0.07, 'square', 0.12);
  }

  let podiumRevealed = false;
  let podiumRevealing = false;

  async function runPodiumReveal(teams) {
    if (podiumRevealing) return;
    podiumRevealing = true;
    const sorted = [...teams].sort((a, b) => b.score - a.score);
    const top3 = sorted.slice(0, 3);
    const rest = sorted.slice(3);
    const medals = ['🥇', '🥈', '🥉'];

    podiumRest.innerHTML = rest.map((t) => `
      <span class="chip" style="background:${t.color}22; border:1px solid ${t.color};">${escapeHtml(t.name)}</span>`).join('');

    podiumStage.innerHTML = top3.map((t, i) => `
      <div class="podium-step rank-${i + 1}" data-rank="${i + 1}" style="visibility:hidden;">
        <div class="podium-name">${medals[i]} ${escapeHtml(t.name)}</div>
        <div class="podium-score">0 pt</div>
        <div class="podium-riser" style="background-color:${t.color}; height:0px;">${i + 1}</div>
      </div>`).join('');

    const revealOrder = [2, 1, 0]; // 3rd, then 2nd, then 1st posto
    for (const idx of revealOrder) {
      const t = top3[idx];
      if (!t) continue;
      const isWinner = idx === 0;
      const suspense = isWinner ? 3300 : 1350;
      sfxDrumroll(suspense);
      await wait(suspense);
      const stepEl = podiumStage.querySelector(`[data-rank="${idx + 1}"]`);
      if (!stepEl) continue;
      stepEl.style.visibility = 'visible';
      const scoreEl = stepEl.querySelector('.podium-score');
      const riserEl = stepEl.querySelector('.podium-riser');
      const tickInterval = setInterval(sfxTick, 90);
      await animateReveal(scoreEl, riserEl, t.score, RISER_HEIGHT[idx + 1], isWinner ? 2700 : 1650);
      clearInterval(tickInterval);
      if (isWinner) {
        confettiBurst(confettiCanvas, { colors: [t.color, '#f5c542', '#fff'] });
        sfxCorrect();
      }
      await wait(isWinner ? 450 : 750);
    }
    podiumRevealing = false;
  }

  // ---------- End-of-night stats highlights ----------
  const statsCards = document.getElementById('stats-cards');
  let lastStatsSignature = null;

  function renderStatsCards(stats) {
    const signature = JSON.stringify(stats);
    if (signature === lastStatsSignature) return; // già disegnato con questi stessi dati
    lastStatsSignature = signature;

    const cards = [];
    cards.push(`<div class="stats-card"><div class="stats-card-emoji">🎯</div><div class="stats-card-label">Cambi di punteggio nella serata</div><div class="stats-card-value">${stats.totalEvents}</div></div>`);
    cards.push(`<div class="stats-card"><div class="stats-card-emoji">🔄</div><div class="stats-card-label">Cambi di leadership</div><div class="stats-card-value">${stats.leadChanges}</div></div>`);
    if (stats.biggestGain) {
      cards.push(`<div class="stats-card" style="border-color:${stats.biggestGain.color}"><div class="stats-card-emoji">💥</div><div class="stats-card-label">Il colpo più pesante</div><div class="stats-card-value" style="color:${stats.biggestGain.color}">${escapeHtml(stats.biggestGain.teamName)}</div><div class="stats-card-sub">+${stats.biggestGain.delta} pt · ${escapeHtml(stats.biggestGain.reason)}</div></div>`);
    }
    if (stats.biggestLoss) {
      cards.push(`<div class="stats-card" style="border-color:${stats.biggestLoss.color}"><div class="stats-card-emoji">📉</div><div class="stats-card-label">La batosta peggiore</div><div class="stats-card-value" style="color:${stats.biggestLoss.color}">${escapeHtml(stats.biggestLoss.teamName)}</div><div class="stats-card-sub">${stats.biggestLoss.delta} pt · ${escapeHtml(stats.biggestLoss.reason)}</div></div>`);
    }
    if (stats.topGainer) {
      cards.push(`<div class="stats-card" style="border-color:${stats.topGainer.color}"><div class="stats-card-emoji">📈</div><div class="stats-card-label">Chi ha guadagnato più punti in totale</div><div class="stats-card-value" style="color:${stats.topGainer.color}">${escapeHtml(stats.topGainer.teamName)}</div><div class="stats-card-sub">+${stats.topGainer.gained} pt guadagnati</div></div>`);
    }
    if (stats.mostActiveTeam) {
      cards.push(`<div class="stats-card" style="border-color:${stats.mostActiveTeam.color}"><div class="stats-card-emoji">⚡</div><div class="stats-card-label">Squadra più sul pezzo</div><div class="stats-card-value" style="color:${stats.mostActiveTeam.color}">${escapeHtml(stats.mostActiveTeam.teamName)}</div><div class="stats-card-sub">${stats.mostActiveTeam.events} variazioni di punteggio</div></div>`);
    }
    statsCards.innerHTML = cards.join('');
  }

  let exitAppBannerTimer = null;
  let lastHiddenSignature = '';
  function hideExitAppBanner() {
    const el = document.getElementById('exit-app-banner');
    if (el) el.classList.remove('show');
    clearTimeout(exitAppBannerTimer);
    lastHiddenSignature = '';
  }
  function updateExitAppBanner(state) {
    let el = document.getElementById('exit-app-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'exit-app-banner';
      document.body.appendChild(el);
    }
    const vis = (state.category && state.category.visibility) || {};
    const hiddenEntries = Object.entries(vis).filter(([, v]) => v && v.hidden);
    if (!hiddenEntries.length) {
      lastHiddenSignature = '';
      el.classList.remove('show');
      clearTimeout(exitAppBannerTimer);
      return;
    }
    // Mostra solo un flash temporaneo quando cambia l'insieme di squadre "uscite", non uno stato
    // persistente: altrimenti, se una squadra non torna mai esplicitamente visibile (frequente su
    // iPhone quando lo schermo si blocca), il banner resterebbe acceso per il resto della serata.
    const signature = hiddenEntries.map(([id]) => id).sort().join(',');
    if (signature !== lastHiddenSignature) {
      lastHiddenSignature = signature;
      const names = hiddenEntries.map(([id]) => {
        const t = (state.teams || []).find(x => x.id === id);
        return t ? t.name : 'Una squadra';
      });
      el.textContent = `⚠️ ${names.join(', ')} ${names.length > 1 ? 'hanno' : 'ha'} lasciato l'app!`;
      el.classList.add('show');
      clearTimeout(exitAppBannerTimer);
      exitAppBannerTimer = setTimeout(() => el.classList.remove('show'), 6000);
    }
  }

  const practiceBadge = document.getElementById('practice-badge');
  function updatePracticeBadge(state) {
    if (!practiceBadge) return;
    practiceBadge.classList.toggle('show', !!state.practiceMode);
  }

  function render(state) {
    gameTitle.textContent = `🎉 ${state.settings.title || 'Quiz di Capodanno'} 🥂`;
    updatePracticeBadge(state);
    if ((state.countdown && state.countdown.active) || state.podium || state.stats) {
      hideExitAppBanner();
      hideBonusBanner();
      hideCelebration();
    } else {
      updateExitAppBanner(state);
    }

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

    if (showingWheel || showingReveal || showingCatWheel) return; // overlay takes priority while active

    if (state.podium) {
      setView('podium');
      if (!podiumRevealed) {
        podiumRevealed = true;
        runPodiumReveal(state.teams);
      }
      return;
    } else {
      podiumRevealed = false;
    }

    if (state.stats) {
      setView('stats');
      renderStatsCards(state.stats);
      return;
    }

    if (state.category && state.category.active) {
      renderCategoryMode(state);
      return;
    } else {
      stopCategoryTimers();
    }

    if (state.phase === 'lobby' || !state.question) {
      setView('lobby');
      return;
    }

    setView(state.phase === 'reveal' ? 'reveal' : 'question');
    const q = state.question;
    questionTypeBadge.style.display = '';
    questionTypeBadge.textContent = TYPE_LABEL[q.type] || '❓ Domanda';
    fitTextToScreen(questionText, q.text || '');

    imageWrap.style.display = q.type === 'image' ? '' : 'none';
    if (q.type === 'image') {
      if (questionImage.src !== location.origin + q.imageAssetUrl) questionImage.src = q.imageAssetUrl || '';
      const step = Math.max(0, Math.min(5, state.imageRevealStep || 0));
      questionImage.style.filter = `blur(${BLUR_STEPS[step]}px)`;
    }

    circuitWrap.style.display = q.type === 'circuit' ? '' : 'none';
    if (q.type === 'circuit') {
      if (circuitRenderedForQ !== q.id) {
        circuitRenderedForQ = q.id;
        circuitWrap.innerHTML = circuitWidgetMarkup();
        initCircuitWidget(circuitWrap);
      }
    } else {
      circuitRenderedForQ = null;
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

  // ---------- Category quiz mode ----------
  function renderCategoryMode(state) {
    const cat = state.category;
    if (cat.wheelSpinToken && cat.wheelSpinToken !== lastCatSpinToken) {
      lastCatSpinToken = cat.wheelSpinToken;
      runCategoryWheelSpin(cat);
      return;
    }
    if (cat.phase === 'wheelReady') {
      stopCategoryTimers();
      if (!cat.wheelSegments.length) {
        setView('categoryAllDone');
        return;
      }
      setView('categoryWheel');
      catWheel.setSegments(cat.wheelSegments.map(c => ({ label: `${c.emoji} ${c.label}`, color: c.color })));
      categoryWheelResultEl.style.display = 'none';
      return;
    }
    if (cat.phase === 'intro' || cat.phase === 'claiming') {
      stopCategoryTimers();
      renderCategoryIntro(state);
      setView('categoryIntro');
      return;
    }
    if (cat.phase === 'questionTextOnly' || cat.phase === 'question' || cat.phase === 'reveal') {
      renderCategoryQuestion(state);
      setView('categoryQuestion');
      return;
    }
    if (cat.phase === 'grid') {
      stopCategoryTimers();
      renderCategoryGrid(cat);
      setView('categoryGrid');
      return;
    }
    if (cat.phase === 'buzzQuestion') {
      stopCategoryTimers();
      renderCategoryBuzz(cat);
      setView('categoryBuzz');
      return;
    }
    if (cat.phase === 'exhausted') {
      stopCategoryTimers();
      const meta = CATEGORY_META[cat.categoryKey] || {};
      categoryExhaustedLabel.textContent = `${meta.emoji || ''} ${meta.label || ''} esaurita!`;
      setView('categoryExhausted');
      return;
    }
    if (cat.phase === 'historyGame' || cat.phase === 'historyScoring') {
      stopCategoryTimers();
      renderCategoryHistory(cat);
      setView('categoryHistory');
      return;
    }
    setView('categoryWheel');
  }

  let historyTimerTick = null;
  let historyRevealedSeen = new Set();

  function renderCategoryHistory(cat) {
    const hg = cat.historyGame;
    if (!hg) return;
    categoryHistoryText.textContent = hg.text || '';
    categoryHistoryMapImg.src = hg.mapImageUrl || '';
    categoryHistoryCircles.innerHTML = (hg.characters || []).map(c => `
      <div class="category-history-circle${c.revealed ? ' revealed' : ''}" style="left:${c.x}%; top:${c.y}%;" data-history-circle="${c.id}">
        ${c.revealed ? `<img src="${c.imageUrl}"><span class="category-history-name">${escapeHtml(c.name)}</span>` : ''}
      </div>`).join('');

    clearInterval(historyTimerTick);
    const updateTimerText = () => {
      if (!hg.timerDeadline) { categoryHistoryTimer.textContent = ''; return; }
      const secs = Math.ceil(Math.max(0, hg.timerDeadline - Date.now()) / 1000);
      categoryHistoryTimer.textContent = `⏱️ ${secs}s`;
    };
    updateTimerText();
    if (hg.timerRunning) historyTimerTick = setInterval(updateTimerText, 250);
  }

  function runCategoryWheelSpin(cat) {
    showingCatWheel = true;
    clearTimeout(catWheelHideTimer);
    setView('categoryWheel');
    categoryWheelResultEl.style.display = 'none';
    const segs = cat.wheelSegments.map(c => ({ label: `${c.emoji} ${c.label}`, color: c.color }));
    catWheel.setSegments(segs);
    catWheel.spinTo(cat.wheelResultIndex, 5000).then(() => {
      const seg = segs[cat.wheelResultIndex];
      categoryWheelResultEl.textContent = seg ? `🎉 ${seg.label}!` : '';
      categoryWheelResultEl.style.display = '';
      sfxWheel();
      confettiBurst(confettiCanvas, { colors: [seg ? seg.color : '#fff', '#f5c542', '#fff'] });
      catWheelHideTimer = setTimeout(() => {
        showingCatWheel = false;
        if (lastKnownState) render(lastKnownState);
      }, 3200);
    });
  }

  function renderCategoryIntro(state) {
    const cat = state.category;
    const meta = CATEGORY_META[cat.categoryKey] || {};
    categoryIntroCard.style.background = meta.color || '#333';
    categoryIntroEmoji.textContent = meta.emoji || '';
    categoryIntroLabel.textContent = meta.label || cat.categoryKey || '';
    categoryIntroCount.textContent = `Domande in questa categoria: ${cat.questionsLeftInCategory}`;
    categoryClaimRows.innerHTML = (state.teams || []).map(t => {
      const r = cat.responders[t.id];
      const status = cat.openToAll ? '🔓 Chiunque può rispondere' : (r ? '✅ ' + escapeHtml(r.playerName) : '⏳ in attesa...');
      return `<div class="category-claim-row" style="border-color:${t.color}">
        <span class="dot" style="background:${t.color}"></span>
        <span class="grow">${escapeHtml(t.name)}</span>
        <span>${status}</span>
      </div>`;
    }).join('');
  }

  function renderCategoryBuzz(cat) {
    const q = cat.question;
    const meta = CATEGORY_META[cat.categoryKey] || {};
    categoryBuzzBadge.style.background = meta.color || '#333';
    categoryBuzzBadge.style.color = '#1a1a1a';
    categoryBuzzBadge.textContent = `${meta.emoji || ''} ${meta.label || ''}`;
    categoryBuzzText.textContent = q ? q.text : '';

    if (q && q.imageAssetUrl) {
      categoryBuzzImage.src = q.imageAssetUrl;
      categoryBuzzImage.style.display = '';
    } else {
      categoryBuzzImage.style.display = 'none';
    }

    if (q && q.type === 'circuit') {
      categoryBuzzCircuit.style.display = '';
      if (catBuzzCircuitRenderedForQ !== q.id) {
        catBuzzCircuitRenderedForQ = q.id;
        categoryBuzzCircuit.innerHTML = circuitWidgetMarkup();
        initCircuitWidget(categoryBuzzCircuit);
      }
    } else {
      categoryBuzzCircuit.style.display = 'none';
      catBuzzCircuitRenderedForQ = null;
    }

    if (q && q.type === 'song' && q.audioAssetUrl) {
      categoryBuzzAudioBadge.style.display = '';
      const src = q.audioAssetUrl || '';
      if (src && !songAudio.src.endsWith(src)) songAudio.src = src;
      if (cat.songToken !== lastCatSongToken) {
        lastCatSongToken = cat.songToken;
        songAudio.currentTime = 0;
      }
      if (cat.songPlaying) { songAudio.play().catch(() => {}); categoryBuzzAudioBadge.textContent = '🎵 In riproduzione...'; }
      else { songAudio.pause(); categoryBuzzAudioBadge.textContent = '🎵 In pausa...'; }
    } else {
      categoryBuzzAudioBadge.style.display = 'none';
      songAudio.pause();
    }

    const current = (cat.buzzOrder || [])[0];
    if (current) {
      categoryBuzzStatus.innerHTML = `<span class="chip" style="background:${current.color}; color:#1a1a1a;">🔔 ${escapeHtml(current.teamName)}</span>`;
    } else if (!cat.buzzDone) {
      categoryBuzzStatus.innerHTML = cat.buzzerOpen ? '<span class="chip">🔴 Buzzer aperto!</span>' : '';
    } else {
      categoryBuzzStatus.innerHTML = '';
    }

    if (cat.buzzDone && q) {
      categoryBuzzReveal.style.display = '';
      categoryBuzzReveal.textContent = `Risposta: ${q.answer || ''}`;
    } else {
      categoryBuzzReveal.style.display = 'none';
    }
  }

  const GRID_SHAPES = ['⬛', '🔺', '⚪', '⭐', '💠'];

  function renderCategoryGrid(cat) {
    const g = cat.gridGame;
    const teams = (lastKnownState && lastKnownState.teams) || [];
    if (!g) return;
    categoryGridTitle.textContent = g.text || '';
    const shapeFor = (teamId) => {
      const idx = teams.findIndex(t => t.id === teamId);
      return idx >= 0 ? GRID_SHAPES[idx % GRID_SHAPES.length] : '?';
    };
    const colorFor = (teamId) => {
      const t = teams.find(t => t.id === teamId);
      return t ? t.color : '#555';
    };
    let html = '<div class="category-grid-row"><div class="category-grid-cell category-grid-corner"></div>' +
      (g.cols || []).map(c => `<div class="category-grid-cell category-grid-head">${escapeHtml(c)}</div>`).join('') + '</div>';
    (g.rows || []).forEach((rLabel, r) => {
      html += '<div class="category-grid-row">' +
        `<div class="category-grid-cell category-grid-head">${escapeHtml(rLabel)}</div>` +
        (g.cols || []).map((c, cIdx) => {
          const occupant = g.cells[`${r}-${cIdx}`];
          if (occupant) {
            return `<div class="category-grid-cell category-grid-filled" style="background:${colorFor(occupant)}">${shapeFor(occupant)}</div>`;
          }
          return '<div class="category-grid-cell category-grid-empty"></div>';
        }).join('') + '</div>';
    });
    categoryGridTable.innerHTML = html;
  }

  function renderCategoryQuestion(state) {
    const cat = state.category;
    const q = cat.question;
    const meta = CATEGORY_META[cat.categoryKey] || {};
    const revealed = cat.phase === 'reveal';
    categoryCatBadge.style.display = '';
    categoryCatBadge.style.background = meta.color || '#333';
    categoryCatBadge.style.color = '#1a1a1a';
    categoryCatBadge.textContent = `${meta.emoji || ''} ${meta.label || ''}`;
    fitTextToScreen(categoryQuestionText, q ? q.text : '');
    categoryOptionsList.innerHTML = q && q.options ? q.options.map((o, i) => {
      const isCorrect = revealed && i === cat.correctIndex;
      return `<div class="category-option${isCorrect ? ' correct' : ''}">${escapeHtml(o)}</div>`;
    }).join('') : '';
    if (q && q.options) fitOptionsToScreen(categoryOptionsList, q.options, !!(q && q.imageAssetUrl));
    else categoryOptionsList.classList.remove('compact-options', 'very-compact-options');
    if (revealed && q && q.type === 'open' && cat.referenceAnswer) {
      categoryOptionsList.innerHTML = `<div class="category-option correct">✅ ${escapeHtml(cat.referenceAnswer)}</div>`;
    }

    if (q && q.type === 'match') {
      categoryMatchGrid.style.display = '';
      categoryMatchCities.style.display = '';
      categoryOptionsList.style.display = 'none';
      categoryMatchGrid.innerHTML = (q.images || []).map(img => `
        <div class="category-match-cell">
          <div class="category-match-letter">${escapeHtml(img.letter)}</div>
          <img src="${img.url}">
        </div>`).join('');
      categoryMatchCities.innerHTML = (q.cities || []).map((city, i) => {
        const correctLetter = revealed && cat.correctLetters ? cat.correctLetters[i] : null;
        return `<div class="category-match-city-row">${i + 1}. ${escapeHtml(city)}${correctLetter ? ` <strong>→ ${escapeHtml(correctLetter)}</strong>` : ''}</div>`;
      }).join('');
    } else {
      categoryMatchGrid.style.display = 'none';
      categoryMatchCities.style.display = 'none';
      categoryOptionsList.style.display = '';
    }

    if (q && q.imageAssetUrl && q.type !== 'match') {
      categoryQuestionImage.src = q.imageAssetUrl;
      categoryQuestionImage.style.display = '';
    } else {
      categoryQuestionImage.style.display = 'none';
    }

    if (q && q.type === 'open' && q.audioAssetUrl) {
      categoryAudioBadge.style.display = '';
      const src = q.audioAssetUrl || '';
      if (src && !songAudio.src.endsWith(src)) songAudio.src = src;
      if (cat.songToken !== lastCatSongToken) {
        lastCatSongToken = cat.songToken;
        songAudio.currentTime = 0;
      }
      if (cat.songPlaying) { songAudio.play().catch(() => {}); categoryAudioBadge.textContent = '🎵 In riproduzione...'; }
      else { songAudio.pause(); categoryAudioBadge.textContent = '🎵 Ascolta...'; }
    } else {
      categoryAudioBadge.style.display = 'none';
      songAudio.pause();
    }

    categoryTeamTimers.innerHTML = (state.teams || []).map(t => {
      const sub = cat.submissions[t.id];
      let statusText = '⏳ in attesa...';
      if (sub) {
        if (sub.timedOut) statusText = '⌛ tempo scaduto';
        else if (revealed) {
          if (q && q.type === 'open') {
            const quoted = `"${escapeHtml(sub.answerText || '')}"`;
            statusText = sub.correct === null ? `⏳ in giudizio: ${quoted}` : (sub.correct ? `✅ corretta: ${quoted}` : `❌ sbagliata: ${quoted}`);
          } else {
            statusText = sub.correct ? '✅ corretta!' : '❌ sbagliata';
          }
        }
        else statusText = '✅ ha risposto';
      } else if (revealed) {
        statusText = '— nessuna risposta';
      }
      return `<div class="category-team-timer" data-team="${t.id}" style="--team-color:${t.color}">
        <div class="category-team-timer-head"><span>${escapeHtml(t.name)}</span><span data-seconds="${t.id}" class="category-timer-seconds"></span><span>${statusText}</span></div>
        <div class="category-timer-track"><div class="category-timer-fill" data-fill="${t.id}"></div></div>
      </div>`;
    }).join('');

    if (!revealed) startCategoryTimers(); else stopCategoryTimers();
  }

  function startCategoryTimers() {
    if (!catTimerRAF) catTimerRAF = requestAnimationFrame(tickCategoryTimers);
  }
  function stopCategoryTimers() {
    if (catTimerRAF) { cancelAnimationFrame(catTimerRAF); catTimerRAF = null; }
  }
  function tickCategoryTimers() {
    if (!lastKnownState || !lastKnownState.category || !lastKnownState.category.active) { catTimerRAF = null; return; }
    const cat = lastKnownState.category;
    if (cat.phase !== 'question') { catTimerRAF = null; return; }
    const now = Date.now();
    const total = cat.timeLimitMs || 90000;
    (lastKnownState.teams || []).forEach(t => {
      const fill = categoryTeamTimers.querySelector(`[data-fill="${t.id}"]`);
      const secondsEl = categoryTeamTimers.querySelector(`[data-seconds="${t.id}"]`);
      if (!fill) return;
      if (cat.submissions[t.id]) { fill.style.transform = 'scaleX(0)'; if (secondsEl) secondsEl.textContent = ''; return; }
      const deadline = cat.teamDeadlines[t.id];
      const remain = deadline ? deadline - now : 0;
      const frac = Math.max(0, Math.min(1, remain / total));
      fill.style.transform = `scaleX(${frac})`;
      fill.classList.toggle('urgent', frac < 0.3);
      if (secondsEl) secondsEl.textContent = `⏱️ ${Math.ceil(Math.max(0, remain) / 1000)}s`;
    });
    catTimerRAF = requestAnimationFrame(tickCategoryTimers);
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
    renderScarsissima(state.scarsissima);
    if (state.wheel.spinToken && state.wheel.spinToken !== lastSpinToken && state.wheel.spinning) {
      lastSpinToken = state.wheel.spinToken;
      runWheelSpin(state);
      return;
    }
    render(state);
    processRevealQueue();
  });

  function renderScarsissima(s) {
    if (!s || !s.active) {
      scarsissimaOverlay.classList.add('hidden');
      clearInterval(scarsissimaFlickerTimer);
      scarsissimaFlickerTimer = null;
      return;
    }
    scarsissimaOverlay.classList.remove('hidden');
    if (s.token !== lastScarsissimaToken) {
      lastScarsissimaToken = s.token;
      scarsissimaTitle.textContent = `🙈 ${s.teamName} è SQUADRA SCARSISSIMA!`;
      scarsissimaTitle.style.color = s.color || '#fff';
      scarsissimaSub.textContent = 'La ruota del destino sta decidendo...';
      scarsissimaResult.style.display = 'none';
      scarsissimaOptBonus.classList.remove('chosen', 'dim');
      scarsissimaOptMalus.classList.remove('chosen', 'dim');
      sfxWheel();
      clearInterval(scarsissimaFlickerTimer);
      let flickerOn = true;
      scarsissimaFlickerTimer = setInterval(() => {
        scarsissimaOptBonus.classList.toggle('chosen', flickerOn);
        scarsissimaOptMalus.classList.toggle('chosen', !flickerOn);
        flickerOn = !flickerOn;
      }, 220);
    }
    if (s.outcome) {
      clearInterval(scarsissimaFlickerTimer);
      scarsissimaFlickerTimer = null;
      const isBonus = s.outcome === 'bonus';
      scarsissimaOptBonus.classList.toggle('chosen', isBonus);
      scarsissimaOptBonus.classList.toggle('dim', !isBonus);
      scarsissimaOptMalus.classList.toggle('chosen', !isBonus);
      scarsissimaOptMalus.classList.toggle('dim', isBonus);
      scarsissimaSub.textContent = '';
      scarsissimaResult.style.display = '';
      if (isBonus) {
        scarsissimaResult.textContent = s.targetTeamName
          ? `🎁 +2 punti a ${s.teamName}, rubati a ${s.targetTeamName}!`
          : `🎁 +2 punti a ${s.teamName}!`;
        confettiBurst(confettiCanvas, { colors: [s.color, '#f5c542', '#fff'] });
        sfxCorrect();
      } else {
        scarsissimaResult.textContent = `💀 -2 punti a ${s.teamName}...`;
        sfxWrong();
      }
    }
  }

  function pointsWord(n) { return n === 1 ? 'punto' : 'punti'; }

  socket.on('fx:teamReveal', (d) => { revealQueue.push(d); processRevealQueue(); });
  socket.on('fx:buzz', (d) => { sfxBuzz(); });
  socket.on('fx:correct', (d) => {
    sfxCorrect();
    confettiBurst(confettiCanvas, { colors: [d.color, '#f5c542', '#fff'] });
    showBonusBanner(`✅ +${d.points} ${pointsWord(d.points)} a ${d.teamName}!`, d.color);
    showCelebration({ icon: '✅', title: `+${d.points} ${pointsWord(d.points)}`, sub: d.teamName, color: d.color });
  });
  socket.on('fx:wrong', (d) => { sfxAnswered(); });
  socket.on('fx:scarsissimaEligible', (d) => {
    sfxBuzz();
    showBonusBanner(`🙈 Squadra ${d.teamName} è squadra scarsissima!`, d.color);
    showCelebration({ icon: '🙈', title: 'SQUADRA SCARSISSIMA!', sub: d.teamName, color: d.color });
  });
  socket.on('fx:bonusUnlocked', (d) => {
    confettiBurst(confettiCanvas, { colors: [d.color, '#f5c542', '#fff'] });
    sfxCorrect();
    const bonusLabel = d.bonusType === 'steal' ? 'Puoi rubare 1 punto!' : 'Hai vinto un 50/50!';
    showBonusBanner(`🎉 Complimenti ${d.teamName}! ${bonusLabel}`, d.color);
    showCelebration({ icon: d.bonusType === 'steal' ? '🔓' : '🎯', title: `Complimenti ${d.teamName}!`, sub: bonusLabel, color: d.color });
  });
  socket.on('fx:bonusUsed', (d) => {
    sfxWheel();
    if (d.type === 'steal') {
      showBonusBanner(`🔓 ${d.teamName} ruba 1 punto a ${d.targetTeamName}!`, d.color);
      showCelebration({ icon: '🔓', title: 'PUNTO RUBATO!', sub: `${d.teamName} ruba a ${d.targetTeamName}`, color: d.color });
    } else {
      showBonusBanner(`🎯 ${d.teamName} ha usato il 50:50!`, d.color);
      showCelebration({ icon: '🎯', title: '50:50 USATO!', sub: d.teamName, color: d.color });
    }
  });

  let bonusBannerTimer = null;
  function showBonusBanner(text, color) {
    let el = document.getElementById('bonus-banner');
    if (!el) {
      el = document.createElement('div');
      el.id = 'bonus-banner';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.borderColor = color || '#f5c542';
    el.classList.add('show');
    clearTimeout(bonusBannerTimer);
    bonusBannerTimer = setTimeout(() => el.classList.remove('show'), 2000);
  }
  function hideBonusBanner() {
    const el = document.getElementById('bonus-banner');
    if (el) el.classList.remove('show');
    clearTimeout(bonusBannerTimer);
  }

  // Popup grande e centrale, più evidente del semplice banner: usato per punti guadagnati
  // e per bonus/malus sbloccati o usati. Dura al massimo 3 secondi in totale (mostrato + dissolvenza).
  let celebrationTimer = null;
  function showCelebration({ icon, title, sub, color }) {
    const el = document.getElementById('celebration-popup');
    if (!el) return;
    el.style.setProperty('--cel-color', color || '#f5c542');
    el.querySelector('.celebration-icon').textContent = icon || '';
    el.querySelector('.celebration-title').textContent = title || '';
    el.querySelector('.celebration-sub').textContent = sub || '';
    el.classList.remove('hide-out');
    void el.offsetWidth; // forza il reflow: ogni nuova chiamata rifà il bounce da capo
    el.classList.add('show');
    clearTimeout(celebrationTimer);
    celebrationTimer = setTimeout(() => {
      el.classList.add('hide-out');
      el.classList.remove('show');
    }, 2500);
  }
  function hideCelebration() {
    const el = document.getElementById('celebration-popup');
    if (el) { el.classList.remove('show'); el.classList.add('hide-out'); }
    clearTimeout(celebrationTimer);
  }
  // Nella risposta multipla/abbinamento il server ora rivela i risultati solo a manche
  // conclusa (uno alla volta, con un piccolo ritardo tra una squadra e l'altra): qui riceviamo
  // quindi questo evento solo in quel momento, mai mentre le altre squadre stanno ancora
  // rispondendo. fx:category:halved invece arriva subito, appena qualcuno risponde.
  socket.on('fx:category:answered', (d) => {
    const row = categoryTeamTimers.querySelector(`[data-team="${d.teamId}"]`);
    if (row && d.correct !== null) {
      const cls = d.correct ? 'flash-correct' : 'flash-wrong';
      row.classList.add(cls);
      setTimeout(() => row.classList.remove(cls), 900);
    }
    sfxAnswered();
    if (d.correct && d.points > 0) {
      confettiBurst(confettiCanvas, { colors: [d.color, '#f5c542', '#fff'] });
      showBonusBanner(`✅ +${d.points} ${pointsWord(d.points)} a ${d.teamName}!`, d.color);
      showCelebration({ icon: '✅', title: `+${d.points} ${pointsWord(d.points)}`, sub: d.teamName, color: d.color });
    }
  });
  socket.on('fx:category:halved', () => {
    categoryTeamTimers.classList.add('halved-flash');
    tone(660, 0, 0.15, 'square', 0.18);
    tone(440, 0.12, 0.15, 'square', 0.18);
    setTimeout(() => categoryTeamTimers.classList.remove('halved-flash'), 700);
  });

  socket.on('fx:history:reveal', () => {
    sfxCorrect();
    confettiBurst(confettiCanvas, { colors: ['#d9c9a3', '#f5c542', '#fff'] });
  });

  socket.on('fx:history:pointsAwarded', (d) => {
    const awarded = (d && d.awarded) || [];
    awarded.forEach((a, i) => {
      setTimeout(() => {
        confettiBurst(confettiCanvas, { colors: [a.color, '#f5c542', '#fff'] });
        showBonusBanner(`✅ +${a.points} ${pointsWord(a.points)} a ${a.teamName}!`, a.color);
        showCelebration({ icon: '✅', title: `+${a.points} ${pointsWord(a.points)}`, sub: a.teamName, color: a.color });
      }, i * 2600);
    });
  });

  function circuitWidgetMarkup() {
    return `
      <svg width="100%" viewBox="0 0 680 240" role="img">
        <title>Circuito logico</title>
        <desc>A e B entrano in una porta AND, C in una porta NOT; le due uscite entrano in una porta OR che produce Y.</desc>
        <g fill="none" stroke-width="2.5">
          <path class="circuit-wire" data-wire="a" d="M100 60H220"></path>
          <path class="circuit-wire" data-wire="b" d="M100 100H220"></path>
          <path class="circuit-wire" data-wire="c" d="M100 190H225"></path>
          <path class="circuit-wire" data-wire="and" d="M290 80H360V120H414"></path>
          <path class="circuit-wire" data-wire="not" d="M282 190H360V150H414"></path>
          <path class="circuit-wire" data-wire="y" d="M480 135H560"></path>
        </g>
        <g stroke-width="1">
          <path class="circuit-box" d="M220 45H255C302 45 302 115 255 115H220Z"></path>
          <path class="circuit-box" d="M225 170L270 190L225 210Z"></path>
          <circle class="circuit-box" cx="276" cy="190" r="6"></circle>
          <path class="circuit-box" d="M405 105Q455 105 480 135Q455 165 405 165Q425 135 405 105Z"></path>
        </g>
        <text class="circuit-label" x="80" y="65">A</text>
        <text class="circuit-label" x="80" y="105">B</text>
        <text class="circuit-label" x="80" y="195">C</text>
        <circle class="circuit-lamp" data-lamp cx="580" cy="135" r="20" stroke-width="2"></circle>
        <text class="circuit-label" x="612" y="140">Y</text>
      </svg>
      <div class="circuit-controls">
        <button class="circuit-btn" data-k="a">A = 0</button>
        <button class="circuit-btn" data-k="b">B = 0</button>
        <button class="circuit-btn" data-k="c">C = 0</button>
      </div>`;
  }

  function initCircuitWidget(root) {
    if (!root) return;
    const s = { a: 0, b: 0, c: 0 };
    const lamp = root.querySelector('[data-lamp]');
    function setWire(k, v) {
      const el = root.querySelector(`[data-wire="${k}"]`);
      if (el) el.classList.toggle('on', !!v);
    }
    function draw() {
      const and = s.a & s.b, not = s.c ^ 1, y = and | not;
      setWire('a', s.a); setWire('b', s.b); setWire('c', s.c);
      setWire('and', and); setWire('not', not); setWire('y', y);
      if (lamp) lamp.classList.toggle('on', !!y);
    }
    root.querySelectorAll('.circuit-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.k;
        s[k] ^= 1;
        btn.textContent = `${k.toUpperCase()} = ${s[k]}`;
        btn.classList.toggle('active', !!s[k]);
        draw();
      });
    });
    draw();
  }

  // Tiene sveglio il server (evita lo spegnimento per inattività dei piani hosting gratuiti)
  setInterval(() => { fetch('/api/keepalive').catch(() => {}); }, 5 * 60 * 1000);
})();
