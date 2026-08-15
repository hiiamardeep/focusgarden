/* Focus Garden — vanilla JS application */

(function () {
  "use strict";

  const STORAGE_KEY = "focusGarden.v3";
  const CIRCUMFERENCE = 2 * Math.PI * 104; // r=104

  const NAME_THRESHOLDS = [0, 1, 2, 4, 6, 8, 10, 11];
  const NAME_LABELS = [
    "Seed",
    "Sprout",
    "Seedling",
    "Small plant",
    "Growing plant",
    "Budding plant",
    "Blooming plant",
    "Flowering tree",
  ];

  const TRACKS = ["Rain", "Ocean waves", "Fireplace", "Soft wind", "Gentle piano pad"];

  // ─── Default state ───────────────────────────────────────────
  function defaultState() {
    return {
      settings: {
        focusMin: 25,
        shortMin: 5,
        longMin: 15,
        sessionsPerLong: 4,
        dailyGoal: 4,
        clock24: false,
        notifications: false,
        completionSound: true,
      },
      tasks: [],
      activeTaskId: null,
      stats: {
        byDay: {}, // { "YYYY-MM-DD": { pomos: n, focusSec: n } }
        totalPomos: 0,
        streak: 0,
      },
      plantTotal: 0,
      music: {
        trackIndex: 0,
        volume: 0.4,
        playing: false,
      },
      timer: {
        mode: "focus", // focus | short | long
        isRunning: false,
        remainingSec: 25 * 60,
        endAt: null,
        completedInCycle: 0,
      },
      theme: "dark",
    };
  }

  let state = defaultState();
  let uiInterval = null;
  let toastTimer = null;
  let audioCtx = null;
  let ambientNodes = null;
  let ambientGain = null;

  // ─── Storage ─────────────────────────────────────────────────
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const base = defaultState();
      state = {
        ...base,
        ...parsed,
        settings: { ...base.settings, ...(parsed.settings || {}) },
        stats: { ...base.stats, ...(parsed.stats || {}), byDay: { ...base.stats.byDay, ...(parsed.stats?.byDay || {}) } },
        timer: { ...base.timer, ...(parsed.timer || {}) },
        music: { ...base.music, ...(parsed.music || {}) },
      };
      // Don't resume running timer across reloads with stale endAt
      if (state.timer.isRunning && state.timer.endAt) {
        const rem = Math.round((state.timer.endAt - Date.now()) / 1000);
        if (rem > 0) {
          state.timer.remainingSec = rem;
        } else {
          state.timer.isRunning = false;
          state.timer.endAt = null;
          state.timer.remainingSec = durationForMode(state.timer.mode);
        }
      } else {
        state.timer.isRunning = false;
        state.timer.endAt = null;
        if (!state.timer.remainingSec || state.timer.remainingSec <= 0) {
          state.timer.remainingSec = durationForMode(state.timer.mode);
        }
      }
    } catch (e) {
      console.warn("Focus Garden: could not load state", e);
    }
  }

  function saveState() {
    try {
      const toSave = {
        settings: state.settings,
        tasks: state.tasks,
        activeTaskId: state.activeTaskId,
        stats: state.stats,
        plantTotal: state.plantTotal,
        music: {
          trackIndex: state.music.trackIndex,
          volume: state.music.volume,
          playing: false, // never auto-resume audio
        },
        timer: {
          mode: state.timer.mode,
          isRunning: false,
          remainingSec: state.timer.remainingSec,
          endAt: null,
          completedInCycle: state.timer.completedInCycle,
        },
        theme: state.theme,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch (e) {
      // localStorage unavailable — continue silently
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function durationForMode(mode) {
    if (mode === "short") return state.settings.shortMin * 60;
    if (mode === "long") return state.settings.longMin * 60;
    return state.settings.focusMin * 60;
  }

  function formatMinSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function formatHoursMinutes(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
    return `${m}m`;
  }

  function formatClock(date) {
    const h24 = date.getHours();
    const m = String(date.getMinutes()).padStart(2, "0");
    const s = String(date.getSeconds()).padStart(2, "0");
    if (state.settings.clock24) {
      return `${String(h24).padStart(2, "0")}:${m}:${s}`;
    }
    const ampm = h24 >= 12 ? "PM" : "AM";
    let h = h24 % 12;
    if (h === 0) h = 12;
    return `${h}:${m}:${s} ${ampm}`;
  }

  function getPlantStage(total) {
    let stage = 0;
    for (let i = NAME_THRESHOLDS.length - 1; i >= 0; i--) {
      if (total >= NAME_THRESHOLDS[i]) {
        stage = i;
        break;
      }
    }
    return stage;
  }

  function getNextPlantStage(total) {
    const stage = getPlantStage(total);
    if (stage >= NAME_THRESHOLDS.length - 1) return null;
    const nextThresh = NAME_THRESHOLDS[stage + 1];
    return { label: NAME_LABELS[stage + 1], remaining: nextThresh - total };
  }

  function ensureTodayStats() {
    const key = todayKey();
    if (!state.stats.byDay[key]) {
      state.stats.byDay[key] = { pomos: 0, focusSec: 0 };
    }
    return state.stats.byDay[key];
  }

  function calculateStreak() {
    const goal = state.settings.dailyGoal;
    const byDay = state.stats.byDay;
    const today = todayKey();
    let streak = 0;
    let d = new Date();
    // If today hasn't reached goal, start from yesterday
    const todayPomos = byDay[today]?.pomos || 0;
    if (todayPomos < goal) {
      d.setDate(d.getDate() - 1);
    }
    for (let i = 0; i < 365; i++) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const day = byDay[key];
      if (day && day.pomos >= goal) {
        streak++;
        d.setDate(d.getDate() - 1);
      } else {
        break;
      }
    }
    state.stats.streak = streak;
    return streak;
  }

  // ─── Timer ───────────────────────────────────────────────────
  function startTimer() {
    if (state.timer.isRunning) return;
    if (state.timer.remainingSec <= 0) {
      state.timer.remainingSec = durationForMode(state.timer.mode);
    }
    state.timer.isRunning = true;
    state.timer.endAt = Date.now() + state.timer.remainingSec * 1000;
    saveState();
    startUiTick();
    render();
  }

  function pauseTimer() {
    if (!state.timer.isRunning) return;
    const rem = Math.round((state.timer.endAt - Date.now()) / 1000);
    state.timer.remainingSec = Math.max(0, rem);
    state.timer.isRunning = false;
    state.timer.endAt = null;
    stopUiTick();
    saveState();
    render();
  }

  function resetTimer() {
    state.timer.isRunning = false;
    state.timer.endAt = null;
    state.timer.remainingSec = durationForMode(state.timer.mode);
    stopUiTick();
    saveState();
    render();
  }

  function skipTimer() {
    completeSession(true);
  }

  function switchMode(mode) {
    if (state.timer.isRunning) return;
    state.timer.mode = mode;
    state.timer.remainingSec = durationForMode(mode);
    state.timer.endAt = null;
    saveState();
    render();
  }

  function completeSession(skipped = false) {
    const wasFocus = state.timer.mode === "focus";
    state.timer.isRunning = false;
    state.timer.endAt = null;
    stopUiTick();

    // If user skipped a focus session, treat it as a skip-to-break
    if (wasFocus && skipped) {
      // Move to a short break (do not award pomodoros)
      state.timer.mode = "short";
      state.timer.remainingSec = durationForMode("short");
      saveState();
      render();
      // Don't auto-start break when skipping; user can start it manually
      return;
    }

    if (wasFocus && !skipped) {
      // Count session
      const today = ensureTodayStats();
      today.pomos += 1;
      today.focusSec += state.settings.focusMin * 60;
      state.stats.totalPomos += 1;
      state.plantTotal += 1;
      state.timer.completedInCycle += 1;

      // Active task
      if (state.activeTaskId) {
        const task = state.tasks.find((t) => t.id === state.activeTaskId);
        if (task && !task.completed) {
          task.pomodoros = (task.pomodoros || 0) + 1;
        }
      }

      calculateStreak();
      playCompletionSound();
      showToast("Focus session complete. Your plant is growing.");
      notify("Focus session complete", "Time for a break.");

      // Next plant message
      const next = getNextPlantStage(state.plantTotal);
      if (next && next.remaining > 0) {
        setTimeout(() => {
          showToast(`${next.remaining} session${next.remaining === 1 ? "" : "s"} until ${next.label.toLowerCase()}.`);
        }, 3200);
      }

      // Switch to break
      if (state.timer.completedInCycle >= state.settings.sessionsPerLong) {
        state.timer.mode = "long";
        state.timer.completedInCycle = 0;
      } else {
        state.timer.mode = "short";
      }
      state.timer.remainingSec = durationForMode(state.timer.mode);
      saveState();
      render();
      // Auto-start break
      setTimeout(() => startTimer(), 400);
      return;
    }

    // Break completed (or skip)
    if (!wasFocus && !skipped) {
      playCompletionSound();
      showToast("Break's over. Ready to focus?");
      notify("Break complete", "Time to focus.");
    }

    state.timer.mode = "focus";
    state.timer.remainingSec = durationForMode("focus");
    saveState();
    render();

    if (!skipped && !wasFocus) {
      // Don't auto-start focus — user decides
    }
  }

  function startUiTick() {
    stopUiTick();
    uiInterval = setInterval(() => {
      if (!state.timer.isRunning || !state.timer.endAt) return;
      const rem = Math.round((state.timer.endAt - Date.now()) / 1000);
      state.timer.remainingSec = Math.max(0, rem);
      if (rem <= 0) {
        completeSession(false);
      } else {
        renderTimer();
      }
    }, 250);
  }

  function stopUiTick() {
    if (uiInterval) {
      clearInterval(uiInterval);
      uiInterval = null;
    }
  }

  // ─── Tasks ───────────────────────────────────────────────────
  function addTask(text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    state.tasks.unshift({
      id: "t_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text: trimmed,
      completed: false,
      pomodoros: 0,
    });
    saveState();
    renderTasks();
  }

  function toggleTask(id) {
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return;
    task.completed = !task.completed;
    if (task.completed && state.activeTaskId === id) {
      state.activeTaskId = null;
    }
    saveState();
    renderTasks();
  }

  function deleteTask(id) {
    state.tasks = state.tasks.filter((t) => t.id !== id);
    if (state.activeTaskId === id) state.activeTaskId = null;
    saveState();
    renderTasks();
  }

  function setFocusTask(id) {
    if (state.activeTaskId === id) {
      state.activeTaskId = null;
    } else {
      state.activeTaskId = id;
    }
    saveState();
    renderTasks();
  }

  // ─── Theme ───────────────────────────────────────────────────
  function applyTheme(theme) {
    state.theme = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = state.theme;
    const icon = document.getElementById("theme-icon");
    if (icon) {
      icon.setAttribute("data-lucide", state.theme === "dark" ? "moon" : "sun");
      if (window.lucide) lucide.createIcons({ nodes: [icon] });
    }
    saveState();
  }

  function toggleTheme() {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  }

  // ─── Notifications ───────────────────────────────────────────
  function requestNotificationPermission() {
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") {
      state.settings.notifications = true;
      saveState();
      return;
    }
    if (Notification.permission !== "denied") {
      Notification.requestPermission().then((p) => {
        state.settings.notifications = p === "granted";
        saveState();
        renderSettings();
      });
    }
  }

  function notify(title, body) {
    if (!state.settings.notifications) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      new Notification(title, { body, icon: undefined });
    } catch (_) {}
  }

  // ─── Completion sound (Web Audio) ────────────────────────────
  function playCompletionSound() {
    if (!state.settings.completionSound) return;
    try {
      const ctx = getAudioCtx();
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99]; // C5 E5 G5
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, now + i * 0.12);
        gain.gain.linearRampToValueAtTime(0.12, now + i * 0.12 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.12);
        osc.stop(now + i * 0.12 + 0.5);
      });
    } catch (_) {}
  }

  // ─── Ambient audio ───────────────────────────────────────────
  function getAudioCtx() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  }

  function createNoiseBuffer(type, duration = 2) {
    const ctx = getAudioCtx();
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * duration;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (type === "brown") {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else if (type === "pink") {
        // simple pink-ish
        last = 0.98 * last + 0.02 * white;
        data[i] = (white + last) * 0.5;
      } else {
        data[i] = white;
      }
    }
    return buffer;
  }

  function stopAmbientTrack() {
    if (ambientNodes) {
      ambientNodes.forEach((n) => {
        try {
          if (n.stop) n.stop();
          if (n.disconnect) n.disconnect();
        } catch (_) {}
      });
      ambientNodes = null;
    }
    if (ambientGain) {
      try {
        ambientGain.disconnect();
      } catch (_) {}
      ambientGain = null;
    }
    state.music.playing = false;
  }

  function startAmbientTrack() {
    stopAmbientTrack();
    const ctx = getAudioCtx();
    ambientGain = ctx.createGain();
    ambientGain.gain.value = state.music.volume;
    ambientGain.connect(ctx.destination);
    ambientNodes = [];

    const name = TRACKS[state.music.trackIndex];
    const now = ctx.currentTime;

    if (name === "Rain") {
      const buffer = createNoiseBuffer("pink", 3);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 400;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 6000;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(ambientGain);
      src.start();
      ambientNodes.push(src);
      // occasional droplet
      const dropInterval = setInterval(() => {
        if (!state.music.playing) {
          clearInterval(dropInterval);
          return;
        }
        try {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = 1200 + Math.random() * 800;
          g.gain.setValueAtTime(0.04, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
          o.connect(g);
          g.connect(ambientGain);
          o.start();
          o.stop(ctx.currentTime + 0.1);
        } catch (_) {}
      }, 400 + Math.random() * 600);
      ambientNodes.push({ stop: () => clearInterval(dropInterval), disconnect: () => {} });
    } else if (name === "Ocean waves") {
      const buffer = createNoiseBuffer("brown", 4);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 500;
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.08;
      lfoGain.gain.value = 0.25;
      const vol = ctx.createGain();
      vol.gain.value = 0.7;
      lfo.connect(lfoGain);
      lfoGain.connect(vol.gain);
      src.connect(lp);
      lp.connect(vol);
      vol.connect(ambientGain);
      src.start();
      lfo.start();
      ambientNodes.push(src, lfo);
    } else if (name === "Fireplace") {
      const buffer = createNoiseBuffer("brown", 3);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 800;
      src.connect(lp);
      lp.connect(ambientGain);
      src.start();
      ambientNodes.push(src);
      const crackle = setInterval(() => {
        if (!state.music.playing) {
          clearInterval(crackle);
          return;
        }
        try {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = "sawtooth";
          o.frequency.value = 80 + Math.random() * 200;
          g.gain.setValueAtTime(0.06, ctx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05 + Math.random() * 0.1);
          o.connect(g);
          g.connect(ambientGain);
          o.start();
          o.stop(ctx.currentTime + 0.15);
        } catch (_) {}
      }, 200 + Math.random() * 400);
      ambientNodes.push({ stop: () => clearInterval(crackle), disconnect: () => {} });
    } else if (name === "Soft wind") {
      const buffer = createNoiseBuffer("pink", 4);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 600;
      bp.Q.value = 0.7;
      const lfo = ctx.createOscillator();
      const lfoG = ctx.createGain();
      lfo.frequency.value = 0.05;
      lfoG.gain.value = 300;
      lfo.connect(lfoG);
      lfoG.connect(bp.frequency);
      src.connect(bp);
      bp.connect(ambientGain);
      src.start();
      lfo.start();
      ambientNodes.push(src, lfo);
    } else {
      // Gentle piano pad — soft oscillators, slow chords
      const chords = [
        [261.63, 329.63, 392.0],
        [220.0, 261.63, 329.63],
        [196.0, 246.94, 293.66],
        [174.61, 220.0, 261.63],
      ];
      let chordIdx = 0;
      const playChord = () => {
        if (!state.music.playing) return;
        const freqs = chords[chordIdx % chords.length];
        chordIdx++;
        freqs.forEach((f, i) => {
          try {
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            const ftr = ctx.createBiquadFilter();
            ftr.type = "lowpass";
            ftr.frequency.value = 1200;
            o.type = "sine";
            o.frequency.value = f;
            g.gain.setValueAtTime(0, ctx.currentTime);
            g.gain.linearRampToValueAtTime(0.04, ctx.currentTime + 1.2);
            g.gain.linearRampToValueAtTime(0.025, ctx.currentTime + 4);
            g.gain.linearRampToValueAtTime(0.001, ctx.currentTime + 7);
            o.connect(ftr);
            ftr.connect(g);
            g.connect(ambientGain);
            o.start();
            o.stop(ctx.currentTime + 7.2);
            ambientNodes.push(o);
          } catch (_) {}
        });
      };
      playChord();
      const chordTimer = setInterval(playChord, 6500);
      ambientNodes.push({ stop: () => clearInterval(chordTimer), disconnect: () => {} });
    }

    state.music.playing = true;
    renderMusicPlayer();
  }

  function setMusicVolume(v) {
    state.music.volume = Math.max(0, Math.min(1, v));
    if (ambientGain) ambientGain.gain.value = state.music.volume;
    saveState();
  }

  function nextTrack() {
    const wasPlaying = state.music.playing;
    state.music.trackIndex = (state.music.trackIndex + 1) % TRACKS.length;
    if (wasPlaying) startAmbientTrack();
    else renderMusicPlayer();
    saveState();
  }

  function prevTrack() {
    const wasPlaying = state.music.playing;
    state.music.trackIndex = (state.music.trackIndex - 1 + TRACKS.length) % TRACKS.length;
    if (wasPlaying) startAmbientTrack();
    else renderMusicPlayer();
    saveState();
  }

  function toggleMusic() {
    if (state.music.playing) {
      stopAmbientTrack();
      renderMusicPlayer();
    } else {
      startAmbientTrack();
    }
  }

  // ─── Toast ───────────────────────────────────────────────────
  function showToast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 3000);
  }

  // ─── Modal ───────────────────────────────────────────────────
  let currentModal = null;

  function openModal(type) {
    currentModal = type;
    const overlay = document.getElementById("modal-overlay");
    const title = document.getElementById("modal-title");
    const body = document.getElementById("modal-body");
    if (!overlay || !title || !body) return;

    if (type === "settings") {
      title.textContent = "Settings";
      body.innerHTML = renderSettingsHTML();
      bindSettingsEvents(body);
    } else if (type === "stats") {
      title.textContent = "Statistics";
      body.innerHTML = renderStatsHTML();
    }

    overlay.classList.remove("hidden");
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
    document.getElementById("modal-close")?.focus();
    if (window.lucide) lucide.createIcons({ nodes: overlay.querySelectorAll("[data-lucide]") });
  }

  function closeModal() {
    const overlay = document.getElementById("modal-overlay");
    if (!overlay) return;
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    setTimeout(() => overlay.classList.add("hidden"), 280);
    currentModal = null;
  }

  function renderSettingsHTML() {
    const s = state.settings;
    return `
      <div class="settings-field">
        <label for="set-focus">Focus duration (minutes)</label>
        <input type="number" id="set-focus" min="1" max="90" value="${s.focusMin}" />
      </div>
      <div class="settings-field">
        <label for="set-short">Short break (minutes)</label>
        <input type="number" id="set-short" min="1" max="30" value="${s.shortMin}" />
      </div>
      <div class="settings-field">
        <label for="set-long">Long break (minutes)</label>
        <input type="number" id="set-long" min="1" max="60" value="${s.longMin}" />
      </div>
      <div class="settings-field">
        <label for="set-sessions">Sessions before long break</label>
        <input type="number" id="set-sessions" min="1" max="12" value="${s.sessionsPerLong}" />
      </div>
      <div class="settings-field">
        <label for="set-goal">Daily goal (pomodoros)</label>
        <input type="number" id="set-goal" min="1" max="20" value="${s.dailyGoal}" />
      </div>
      <div class="mt-4">
        <div class="toggle-row">
          <span class="toggle-label">24-hour clock</span>
          <button type="button" class="toggle ${s.clock24 ? "on" : ""}" data-setting="clock24" role="switch" aria-checked="${s.clock24}" aria-label="24-hour clock"></button>
        </div>
        <div class="toggle-row">
          <span class="toggle-label">Notifications</span>
          <button type="button" class="toggle ${s.notifications ? "on" : ""}" data-setting="notifications" role="switch" aria-checked="${s.notifications}" aria-label="Notifications"></button>
        </div>
        <div class="toggle-row">
          <span class="toggle-label">Completion sound</span>
          <button type="button" class="toggle ${s.completionSound ? "on" : ""}" data-setting="completionSound" role="switch" aria-checked="${s.completionSound}" aria-label="Completion sound"></button>
        </div>
      </div>
    `;
  }

  function bindSettingsEvents(container) {
    const numIds = [
      ["set-focus", "focusMin", 1, 90],
      ["set-short", "shortMin", 1, 30],
      ["set-long", "longMin", 1, 60],
      ["set-sessions", "sessionsPerLong", 1, 12],
      ["set-goal", "dailyGoal", 1, 20],
    ];
    numIds.forEach(([id, key, min, max]) => {
      const el = container.querySelector("#" + id);
      if (!el) return;
      el.addEventListener("change", () => {
        let v = parseInt(el.value, 10);
        if (isNaN(v)) v = state.settings[key];
        v = Math.max(min, Math.min(max, v));
        state.settings[key] = v;
        el.value = v;
        // Update current remaining if not running and mode matches
        if (!state.timer.isRunning) {
          if (
            (key === "focusMin" && state.timer.mode === "focus") ||
            (key === "shortMin" && state.timer.mode === "short") ||
            (key === "longMin" && state.timer.mode === "long")
          ) {
            state.timer.remainingSec = durationForMode(state.timer.mode);
          }
        }
        if (key === "dailyGoal") renderGoal();
        saveState();
        render();
      });
    });

    container.querySelectorAll(".toggle").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.setting;
        if (key === "notifications") {
          if (!state.settings.notifications) {
            requestNotificationPermission();
            // optimistic UI; permission callback will sync
            state.settings.notifications = true;
          } else {
            state.settings.notifications = false;
          }
        } else {
          state.settings[key] = !state.settings[key];
        }
        btn.classList.toggle("on", state.settings[key]);
        btn.setAttribute("aria-checked", String(state.settings[key]));
        saveState();
        if (key === "clock24") updateClock();
      });
    });
  }

  function renderSettings() {
    if (currentModal === "settings") {
      const body = document.getElementById("modal-body");
      if (body) {
        body.innerHTML = renderSettingsHTML();
        bindSettingsEvents(body);
      }
    }
  }

  function renderStatsHTML() {
    calculateStreak();
    const today = ensureTodayStats();
    const stage = getPlantStage(state.plantTotal);
    const days = [];
    const d = new Date();
    for (let i = 0; i < 7; i++) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const dayData = state.stats.byDay[key] || { pomos: 0, focusSec: 0 };
      const label = d.toLocaleDateString(undefined, { weekday: "short" });
      days.push({ label, pomos: dayData.pomos, focusSec: dayData.focusSec });
      d.setDate(d.getDate() - 1);
    }

    return `
      <div class="stat-grid">
        <div class="stat-item">
          <div class="label">Today</div>
          <div class="value">${today.pomos} Pomodoros</div>
          <div class="text-xs text-garden-muted mt-0.5">${formatHoursMinutes(today.focusSec)}</div>
        </div>
        <div class="stat-item">
          <div class="label">Streak</div>
          <div class="value">${state.stats.streak} day${state.stats.streak === 1 ? "" : "s"}</div>
        </div>
        <div class="stat-item">
          <div class="label">Total</div>
          <div class="value">${state.stats.totalPomos} Pomodoros</div>
        </div>
        <div class="stat-item">
          <div class="label">Plant</div>
          <div class="value" style="font-family:Fraunces,Georgia,serif;font-size:1rem">${NAME_LABELS[stage]}</div>
        </div>
      </div>
      <p class="text-sm text-garden-muted mb-2">Recent history</p>
      <ul class="history-list">
        ${days
          .map(
            (day) => `
          <li>
            <span class="day">${day.label}</span>
            <span class="val">${day.pomos} · ${formatHoursMinutes(day.focusSec)}</span>
          </li>`
          )
          .join("")}
      </ul>
    `;
  }

  function renderPlant() {
    const el = document.getElementById("plant-stage");
    const label = document.getElementById("plant-label");
    const sub = document.getElementById("plant-sub");

    if (!window.Plant || typeof window.Plant.renderPlant !== "function") return;

    window.Plant.renderPlant({
      container: el,
      labelEl: label,
      subEl: sub,
      total: state.plantTotal,
      nameLabels: NAME_LABELS,
      thresholds: NAME_THRESHOLDS,
      getNextPlantStage,
    });
  }

  // ─── Render pieces ───────────────────────────────────────────
  function renderTimer() {
    const display = document.getElementById("timer-display");
    const modeLabel = document.getElementById("timer-mode-label");
    const progress = document.getElementById("timer-progress");
    const playIcon = document.getElementById("play-icon");
    const playBtn = document.getElementById("btn-play");

    if (display) display.textContent = formatMinSec(state.timer.remainingSec);

    const labels = { focus: "Focus", short: "Short break", long: "Long break" };
    if (modeLabel) modeLabel.textContent = labels[state.timer.mode] || "Focus";

    const total = durationForMode(state.timer.mode);
    const ratio = total > 0 ? state.timer.remainingSec / total : 0;
    if (progress) {
      progress.style.strokeDasharray = String(CIRCUMFERENCE);
      progress.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - ratio));
    }

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      const m = btn.dataset.mode;
      const active = m === state.timer.mode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
      btn.disabled = state.timer.isRunning;
    });

    if (playIcon) {
      playIcon.setAttribute("data-lucide", state.timer.isRunning ? "pause" : "play");
      if (window.lucide) lucide.createIcons({ nodes: [playIcon] });
    }
    if (playBtn) {
      playBtn.setAttribute("aria-label", state.timer.isRunning ? "Pause timer" : "Start timer");
    }
  }

  function renderGoal() {
    const today = ensureTodayStats();
    const goal = state.settings.dailyGoal;
    const cur = document.getElementById("goal-current");
    const tgt = document.getElementById("goal-target");
    const dots = document.getElementById("goal-dots");
    if (cur) cur.textContent = String(today.pomos);
    if (tgt) tgt.textContent = String(goal);
    if (dots) {
      const maxDots = Math.min(goal, 12);
      let html = "";
      for (let i = 0; i < maxDots; i++) {
        html += `<span class="goal-dot ${i < today.pomos ? "filled" : ""}" role="listitem" aria-label="${i < today.pomos ? "completed" : "remaining"}"></span>`;
      }
      if (goal > 12) {
        html += `<span class="text-xs text-garden-muted ml-1">+${goal - 12}</span>`;
      }
      dots.innerHTML = html;
    }
  }

  function renderTasks() {
    const list = document.getElementById("task-list");
    const empty = document.getElementById("task-empty");
    if (!list) return;

    if (state.tasks.length === 0) {
      list.innerHTML = "";
      if (empty) empty.classList.remove("hidden");
      return;
    }
    if (empty) empty.classList.add("hidden");

    list.innerHTML = state.tasks
      .map((task) => {
        const active = state.activeTaskId === task.id;
        return `
        <li class="task-row ${task.completed ? "completed" : ""} ${active ? "active" : ""}" data-id="${task.id}">
          <button type="button" class="task-check ${task.completed ? "done" : ""}" aria-label="${task.completed ? "Mark incomplete" : "Mark complete"}" data-action="toggle">
            ${task.completed ? '<i data-lucide="check" class="w-3 h-3"></i>' : ""}
          </button>
          <span class="task-text">${escapeHtml(task.text)}</span>
          <span class="task-pomos">${task.pomodoros || 0}×</span>
          <button type="button" class="task-target ${active ? "active" : ""}" aria-label="Focus on task" aria-pressed="${active}" data-action="focus">
            <i data-lucide="target" class="w-3.5 h-3.5"></i>
          </button>
          <button type="button" class="task-delete" aria-label="Delete task" data-action="delete">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </li>`;
      })
      .join("");

    if (window.lucide) lucide.createIcons({ nodes: list.querySelectorAll("[data-lucide]") });
    // Ensure buttons work even if icons are replaced by SVGs — bind once per element
    list.querySelectorAll("button[data-action]").forEach((btn) => {
      if (btn.dataset.bound === "1") return;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const row = btn.closest("li[data-id]");
        if (!row) return;
        const id = row.getAttribute("data-id");
        const action = btn.getAttribute("data-action");
        if (action === "toggle") toggleTask(id);
        else if (action === "delete") deleteTask(id);
        else if (action === "focus") setFocusTask(id);
      });
      btn.dataset.bound = "1";
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderMusicPlayer() {
    const name = document.getElementById("music-track-name");
    const icon = document.getElementById("music-play-icon");
    const vol = document.getElementById("music-volume");
    if (name) name.textContent = TRACKS[state.music.trackIndex];
    if (icon) {
      icon.setAttribute("data-lucide", state.music.playing ? "pause" : "play");
      if (window.lucide) lucide.createIcons({ nodes: [icon] });
    }
    const playBtn = document.getElementById("music-play");
    if (playBtn) playBtn.setAttribute("aria-label", state.music.playing ? "Pause ambient sound" : "Play ambient sound");
    if (vol) vol.value = String(Math.round(state.music.volume * 100));
  }

  function updateClock() {
    const el = document.getElementById("live-clock");
    if (el) el.textContent = formatClock(new Date());
  }

  function render() {
    renderPlant();
    renderTimer();
    renderGoal();
    renderTasks();
    renderMusicPlayer();
    updateClock();
    applyTheme(state.theme);
    if (window.lucide) lucide.createIcons();
  }

  // ─── Events ──────────────────────────────────────────────────
  function bindEvents() {
    document.getElementById("btn-play")?.addEventListener("click", () => {
      if (state.timer.isRunning) pauseTimer();
      else startTimer();
    });
    document.getElementById("btn-reset")?.addEventListener("click", resetTimer);
    document.getElementById("btn-skip")?.addEventListener("click", skipTimer);

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.timer.isRunning) switchMode(btn.dataset.mode);
      });
    });

    document.getElementById("btn-theme")?.addEventListener("click", toggleTheme);
    document.getElementById("btn-settings")?.addEventListener("click", () => openModal("settings"));
    document.getElementById("btn-stats")?.addEventListener("click", () => openModal("stats"));
    document.getElementById("modal-close")?.addEventListener("click", closeModal);
    document.getElementById("modal-overlay")?.addEventListener("click", (e) => {
      if (e.target.hasAttribute("data-close-modal") || e.target.id === "modal-overlay") closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && currentModal) closeModal();
    });

    document.getElementById("task-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = document.getElementById("task-input");
      if (input) {
        addTask(input.value);
        input.value = "";
        input.focus();
      }
    });

    document.getElementById("task-list")?.addEventListener("click", (e) => {
      // Prefer buttons with explicit data-action (handles clicks on icons/svg)
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const row = btn.closest("li[data-id]");
      if (!row) return;
      const id = row.getAttribute("data-id");
      const action = btn.getAttribute("data-action");
      if (action === "toggle") toggleTask(id);
      else if (action === "delete") deleteTask(id);
      else if (action === "focus") setFocusTask(id);
    });

    document.getElementById("music-play")?.addEventListener("click", toggleMusic);
    document.getElementById("music-prev")?.addEventListener("click", prevTrack);
    document.getElementById("music-next")?.addEventListener("click", nextTrack);
    document.getElementById("music-volume")?.addEventListener("input", (e) => {
      setMusicVolume(Number(e.target.value) / 100);
    });
  }

  // ─── Init ────────────────────────────────────────────────────
  function init() {
    loadState();
    applyTheme(state.theme);
    bindEvents();
    render();
    updateClock();
    setInterval(updateClock, 1000);

    // Resume UI tick if somehow running
    if (state.timer.isRunning && state.timer.endAt) {
      startUiTick();
    }

    // Lucide icons
    if (window.lucide) lucide.createIcons();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
