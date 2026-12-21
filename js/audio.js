/* =========================================================
 * 音效與背景音樂：全部用 Web Audio 即時合成，不需要音檔
 * ========================================================= */
var TDAudio = (function () {
  'use strict';

  let ctx = null, master, sfxBus, musicBus, noiseBuf;
  const state = { sfx: load('td_sfx', true), music: load('td_music', true), sfxVol: loadVol('td_sfx_vol'), musicVol: loadVol('td_music_vol') };
  // 音量 0~100（預設 80）；100 時的實際增益
  const SFX_MAX = 1.0, MUSIC_MAX = 0.275;
  const lastPlay = {};

  function load(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v === '1'; } catch (e) { return d; } }
  function loadVol(k) { try { const v = parseInt(localStorage.getItem(k), 10); return isNaN(v) ? 80 : Math.max(0, Math.min(100, v)); } catch (e) { return 80; } }
  function save(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) { /* ignore */ } }
  const midi = m => 440 * Math.pow(2, (m - 69) / 12);

  /* 瀏覽器規定要在使用者點擊後才能發聲 */
  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.gain.value = sfxGain(); sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = musicGain(); musicBus.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      setInterval(scheduleMusic, 50);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  /* ---------- 基本音源 ---------- */
  function tone(o) {
    const { type = 'sine', f = 440, f2 = 0, t = 0, dur = 0.15, vol = 0.2, attack = 0.005, dest = sfxBus } = o;
    const now = ctx.currentTime + t;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, now);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, now + dur);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g); g.connect(dest);
    osc.start(now); osc.stop(now + dur + 0.05);
  }

  function noise(o) {
    const { t = 0, dur = 0.2, vol = 0.3, freq = 1000, f2 = 0, filter = 'lowpass', q = 1, dest = sfxBus } = o;
    const now = ctx.currentTime + t;
    const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noiseBuf;
    flt.type = filter; flt.Q.value = q;
    flt.frequency.setValueAtTime(freq, now);
    if (f2) flt.frequency.exponentialRampToValueAtTime(f2, now + dur);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(flt); flt.connect(g); g.connect(dest);
    src.start(now, Math.random() * 0.5); src.stop(now + dur + 0.05);
  }

  const arp = (notes, step, type, vol, dur) =>
    notes.forEach((n, i) => tone({ type, f: midi(n), t: i * step, dur: dur || step * 1.6, vol }));

  /* ---------- 音效表 ---------- */
  const SFX = {
    shoot_arrow: { gap: 0.05, fn: () => { noise({ dur: 0.07, vol: 0.12, freq: 3500, filter: 'highpass' }); tone({ type: 'triangle', f: 900, f2: 450, dur: 0.06, vol: 0.06 }); } },
    shoot_cannon: { gap: 0.08, fn: () => { noise({ dur: 0.25, vol: 0.3, freq: 700, f2: 150 }); tone({ f: 140, f2: 50, dur: 0.22, vol: 0.3 }); } },
    shoot_ice: { gap: 0.06, fn: () => { tone({ f: 1800, f2: 2700, dur: 0.12, vol: 0.06 }); tone({ type: 'triangle', f: 2600, t: 0.03, dur: 0.1, vol: 0.04 }); } },
    shoot_magic: { gap: 0.06, fn: () => { tone({ type: 'sawtooth', f: 250, f2: 1400, dur: 0.18, vol: 0.06 }); tone({ type: 'square', f: 1200, f2: 300, dur: 0.15, vol: 0.03 }); } },
    boom: { gap: 0.07, fn: () => noise({ dur: 0.4, vol: 0.28, freq: 900, f2: 80 }) },
    frost: { gap: 0.08, fn: () => noise({ dur: 0.18, vol: 0.08, freq: 6000, filter: 'highpass' }) },
    kill: { gap: 0.04, fn: () => tone({ type: 'square', f: 520, f2: 1000, dur: 0.08, vol: 0.05 }) },
    bossKill: { gap: 0, fn: () => { noise({ dur: 1.4, vol: 0.5, freq: 1200, f2: 40 }); arp([60, 64, 67, 72, 76, 79, 84], 0.09, 'square', 0.07); } },
    build: { gap: 0, fn: () => { noise({ dur: 0.12, vol: 0.25, freq: 500 }); tone({ type: 'triangle', f: 220, f2: 110, dur: 0.15, vol: 0.2 }); } },
    upgrade: { gap: 0, fn: () => arp([72, 76, 79, 84], 0.06, 'square', 0.06) },
    coin: { gap: 0, fn: () => { tone({ type: 'square', f: 988, dur: 0.08, vol: 0.06 }); tone({ type: 'square', f: 1319, t: 0.07, dur: 0.2, vol: 0.06 }); } },
    error: { gap: 0.2, fn: () => { tone({ type: 'square', f: 150, dur: 0.1, vol: 0.08 }); tone({ type: 'square', f: 120, t: 0.12, dur: 0.14, vol: 0.08 }); } },
    leak: { gap: 0.1, fn: () => { tone({ type: 'triangle', f: 330, f2: 160, dur: 0.25, vol: 0.1 }); } },
    // Boss 漏怪：低沉重擊 + 崩塌聲 + 四聲警報 + 長低音，音量遠大於一般漏怪
    bossLeak: { gap: 0, fn: () => {
      tone({ type: 'sine', f: 90, f2: 28, dur: 1.2, vol: 0.9 });
      tone({ type: 'square', f: 55, f2: 35, dur: 0.6, vol: 0.25 });
      noise({ dur: 1.6, vol: 0.7, freq: 1500, f2: 60 });
      noise({ t: 0.15, dur: 1.2, vol: 0.4, freq: 400, f2: 80 });
      [0.25, 0.65, 1.05, 1.45].forEach((t, i) => tone({ type: 'sawtooth', f: i % 2 ? 330 : 440, f2: i % 2 ? 260 : 350, t, dur: 0.36, vol: 0.22, attack: 0.02 }));
      tone({ type: 'sawtooth', f: midi(28), t: 0.2, dur: 2.2, vol: 0.2, attack: 0.1 });
    } },
    waveStart: { gap: 0, fn: () => { tone({ type: 'sawtooth', f: midi(55), dur: 0.5, vol: 0.07, attack: 0.05 }); tone({ type: 'sawtooth', f: midi(62), t: 0.2, dur: 0.6, vol: 0.07, attack: 0.05 }); } },
    waveClear: { gap: 0, fn: () => arp([67, 72, 76, 79], 0.08, 'triangle', 0.12) },
    bossSpawn: { gap: 0, fn: () => {
      [33, 40].forEach(n => tone({ type: 'sawtooth', f: midi(n), dur: 1.8, vol: 0.14, attack: 0.3 }));
      noise({ dur: 1.6, vol: 0.25, freq: 200 });
      tone({ type: 'square', f: midi(57), t: 0.2, dur: 0.25, vol: 0.06 }); tone({ type: 'square', f: midi(56), t: 0.5, dur: 0.6, vol: 0.06 });
    } },
    bossAbility: { gap: 0.3, fn: () => { tone({ type: 'sawtooth', f: 500, f2: 70, dur: 0.6, vol: 0.12 }); noise({ dur: 0.5, vol: 0.15, freq: 400, f2: 100 }); } },
    summon: { gap: 0.3, fn: () => { tone({ type: 'sine', f: 200, f2: 800, dur: 0.4, vol: 0.12 }); tone({ type: 'sine', f: 210, f2: 820, t: 0.05, dur: 0.4, vol: 0.08 }); } },
    shield: { gap: 0.3, fn: () => { tone({ type: 'triangle', f: 300, f2: 900, dur: 0.5, vol: 0.12 }); tone({ type: 'sine', f: 1200, t: 0.2, dur: 0.5, vol: 0.06 }); } },
    silence: { gap: 0.3, fn: () => { noise({ dur: 0.9, vol: 0.35, freq: 2000, f2: 60, filter: 'bandpass', q: 2 }); tone({ type: 'square', f: 90, dur: 0.8, vol: 0.1 }); } },
    victory: { gap: 0, fn: () => { arp([60, 64, 67, 72], 0.13, 'square', 0.08); arp([67, 72, 76, 79, 84], 0.13, 'triangle', 0.1, 0.5);setTimeout(() => state.sfx && arp([72, 76, 79, 84], 0.18, 'triangle', 0.12, 0.8), 650); } },
    gameOver: { gap: 0, fn: () => arp([67, 63, 60, 55, 51, 48], 0.22, 'triangle', 0.13, 0.5) },
    meteorWarn: { gap: 0.5, fn: () => { tone({ type: 'sine', f: 1400, f2: 300, dur: 1.6, vol: 0.08, attack: 0.2 }); noise({ dur: 1.6, vol: 0.12, freq: 3000, f2: 400, filter: 'bandpass', q: 1.5 }); } },
    meteor: { gap: 0.1, fn: () => { noise({ dur: 0.9, vol: 0.55, freq: 1500, f2: 50 }); tone({ f: 90, f2: 30, dur: 0.7, vol: 0.4 }); } },
    bloodmoonWarn: { gap: 1, fn: () => { [0, 0.5, 1].forEach(t => tone({ type: 'sine', f: 80, t, dur: 0.4, vol: 0.3 })); tone({ type: 'sawtooth', f: midi(45), t: 0.2, dur: 1.8, vol: 0.06, attack: 0.5 }); } },
    bloodmoon: { gap: 1, fn: () => { tone({ type: 'sawtooth', f: 110, f2: 220, dur: 1.2, vol: 0.12, attack: 0.1 }); noise({ dur: 1, vol: 0.2, freq: 600, f2: 3000, filter: 'bandpass', q: 3 }); } },
    nova: { gap: 0.3, fn: () => { noise({ dur: 0.8, vol: 0.25, freq: 8000, f2: 1500, filter: 'highpass' }); tone({ type: 'triangle', f: 2400, f2: 600, dur: 0.6, vol: 0.08 }); } },
    phylactery: { gap: 0.5, fn: () => arp([60, 63, 67, 70, 75, 79], 0.08, 'sine', 0.12, 0.6) },
    revive: { gap: 0.15, fn: () => { tone({ type: 'square', f: 180, f2: 420, dur: 0.18, vol: 0.05 }); noise({ dur: 0.12, vol: 0.08, freq: 1500, filter: 'bandpass', q: 4 }); } },
    promote: { gap: 0.3, fn: () => { arp([60, 64, 67, 72, 76, 79, 84], 0.06, 'triangle', 0.12, 0.5); noise({ dur: 0.5, vol: 0.08, freq: 6000, filter: 'highpass' }); } },
    click: { gap: 0.03, fn: () => tone({ type: 'square', f: 700, dur: 0.03, vol: 0.04 }) }
  };

  function play(name) {
    if (!ctx || !state.sfx) return;
    const s = SFX[name];
    if (!s) return;
    const now = ctx.currentTime;
    if (s.gap && lastPlay[name] && now - lastPlay[name] < s.gap) return;   // 同音效太密集時節流
    lastPlay[name] = now;
    s.fn();
  }

  /* ---------- 背景音樂（簡單的循環編曲，Boss 時切換緊張版） ---------- */
  const SONGS = {
    calm: { bpm: 100, chords: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]], bass: [45, 41, 43, 40], bassSteps: [0, 6, 8], arpEvery: 2, lead: [69, 0, 72, 0, 71, 0, 67, 0, 69, 0, 0, 0, 64, 0, 0, 0] },
    boss: { bpm: 150, chords: [[57, 60, 64], [58, 62, 65], [56, 60, 63], [57, 61, 64]], bass: [33, 34, 32, 33], bassSteps: [0, 2, 4, 6, 8, 10, 12, 14], arpEvery: 1, lead: [69, 0, 0, 70, 0, 0, 69, 0, 68, 0, 0, 0, 69, 0, 72, 0] }
  };
  let mode = null, step = 0, nextTime = 0, bar = 0;

  function setMusic(m) {
    if (m === mode) return;
    mode = m;
    if (ctx && m) { nextTime = ctx.currentTime + 0.1; step = 0; bar = 0; }
  }

  function scheduleMusic() {
    if (!ctx || !mode || !state.music) return;
    const song = SONGS[mode], stepDur = 60 / song.bpm / 4;
    if (nextTime < ctx.currentTime - 0.5) nextTime = ctx.currentTime + 0.05;
    while (nextTime < ctx.currentTime + 0.2) {
      const t = nextTime - ctx.currentTime;
      const chord = song.chords[bar % song.chords.length];
      if (song.bassSteps.includes(step)) {
        tone({ type: mode === 'boss' ? 'sawtooth' : 'triangle', f: midi(song.bass[bar % song.bass.length]), t, dur: stepDur * 1.8, vol: mode === 'boss' ? 0.22 : 0.4, dest: musicBus });
      }
      if (step % song.arpEvery === 0) {
        const n = chord[(step / song.arpEvery) % chord.length] + 12;
        tone({ type: 'triangle', f: midi(n), t, dur: stepDur * 1.5, vol: 0.12, dest: musicBus });
      }
      const ld = song.lead[step];
      if (ld && bar % 2 === 1) tone({ type: 'square', f: midi(ld), t, dur: stepDur * 2.5, vol: 0.05, dest: musicBus });
      if (mode === 'boss' && step % 4 === 0) noise({ t, dur: 0.08, vol: 0.12, freq: 150, dest: musicBus });
      if (mode === 'boss' && step % 8 === 4) noise({ t, dur: 0.1, vol: 0.1, freq: 3000, filter: 'highpass', dest: musicBus });
      nextTime += stepDur;
      step = (step + 1) % 16;
      if (step === 0) bar++;
    }
  }

  /* ---------- 開關 ---------- */
  function sfxGain() { return state.sfx ? SFX_MAX * state.sfxVol / 100 : 0; }
  function musicGain() { return state.music ? MUSIC_MAX * state.musicVol / 100 : 0; }
  // 平滑調整，避免拉動滑桿時發出爆音
  function applyGains() {
    if (!ctx) return;
    sfxBus.gain.setTargetAtTime(sfxGain(), ctx.currentTime, 0.02);
    musicBus.gain.setTargetAtTime(musicGain(), ctx.currentTime, 0.02);
  }
  function toggleSfx() {
    state.sfx = !state.sfx; save('td_sfx', state.sfx);
    if (state.sfx && state.sfxVol === 0) { state.sfxVol = 80; saveVol('td_sfx_vol', 80); }
    applyGains();
    return state.sfx;
  }
  function toggleMusic() {
    state.music = !state.music; save('td_music', state.music);
    if (state.music && state.musicVol === 0) { state.musicVol = 80; saveVol('td_music_vol', 80); }
    applyGains();
    return state.music;
  }
  function saveVol(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { /* ignore */ } }
  /* 音量滑桿：拉到 0 等於靜音，從 0 往上拉會自動取消靜音 */
  function setSfxVolume(v) {
    state.sfxVol = Math.max(0, Math.min(100, Math.round(v))); saveVol('td_sfx_vol', state.sfxVol);
    const on = state.sfxVol > 0; if (on !== state.sfx) { state.sfx = on; save('td_sfx', on); }
    applyGains();
  }
  function setMusicVolume(v) {
    state.musicVol = Math.max(0, Math.min(100, Math.round(v))); saveVol('td_music_vol', state.musicVol);
    const on = state.musicVol > 0; if (on !== state.music) { state.music = on; save('td_music', on); }
    applyGains();
  }

  return { unlock, play, setMusic, toggleSfx, toggleMusic, setSfxVolume, setMusicVolume, state };
})();
