// VOLTLINE audio: five original music tracks plus sound effects, all made live with Web Audio.
const Sound = (() => {
  let ac = null, master, musicBus, sfxBus, engineOsc, engineGain, engineFilter;
  let muted = false, playing = false, step = 0, nextTime = 0, timer = null;
  let sirenO = null, sirenL = null, sirenG = null;
  let throb, throbOsc, engineOsc2, windG, scrG, rainG, lastGear = 1, hornT = 0;
  // five original tracks, each with its own tempo, chords and style. A new one plays each race.
  const SONGS = [
    { name: 'NEON HIGHWAY', style: 'synth', bpm: 124, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], bass: [45, 41, 36, 43] },
    { name: 'REDLINE RIOT', style: 'rock', bpm: 150, chords: [[52, 59, 64], [48, 55, 60], [50, 57, 62], [47, 54, 59]], bass: [40, 36, 38, 35] },
    { name: 'COASTAL CRUISE', style: 'chill', bpm: 108, chords: [[62, 65, 69, 72], [58, 62, 65, 69], [60, 64, 67, 70], [57, 60, 64, 67]], bass: [38, 34, 36, 33] },
    { name: 'MIDNIGHT RUN', style: 'dark', bpm: 132, chords: [[56, 59, 63], [56, 59, 63], [52, 56, 59], [54, 58, 61]], bass: [44, 44, 40, 42] },
    { name: 'TURBO BREAK', style: 'dnb', bpm: 172, chords: [[61, 64, 68], [57, 61, 64], [59, 63, 66], [56, 59, 63]], bass: [37, 33, 35, 32] }
  ];
  let song = SONGS[0], STEP_LEN = 60 / song.bpm / 4, CHORDS = song.chords, BASS = song.bass;
  function useSong(k) { song = SONGS[k]; STEP_LEN = 60 / song.bpm / 4; CHORDS = song.chords; BASS = song.bass; step = 0; if (ac) nextTime = ac.currentTime + 0.08; }
  const hz = n => 440 * Math.pow(2, (n - 69) / 12);

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain(); master.gain.value = 0.7; master.connect(ac.destination);
    musicBus = ac.createGain(); musicBus.gain.value = 0.45; musicBus.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
    // engine hum
    engineOsc = ac.createOscillator(); engineOsc.type = 'sawtooth';
    engineFilter = ac.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 400;
    engineGain = ac.createGain(); engineGain.gain.value = 0;
    // engine: saw + square voices -> soft distortion (grit) -> low-pass (exhaust body), with a throb at the firing rate
    const shaper = ac.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.6); }
    shaper.curve = curve; shaper.oversample = '2x';
    throb = ac.createGain(); throb.gain.value = 1;
    throbOsc = ac.createOscillator(); throbOsc.type = 'triangle'; throbOsc.frequency.value = 20;
    const throbDepth = ac.createGain(); throbDepth.gain.value = 0.35; throbOsc.connect(throbDepth); throbDepth.connect(throb.gain); throbOsc.start();
    const body = ac.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 180; body.Q.value = 1.2; body.gain.value = 6;
    engineOsc.connect(shaper); shaper.connect(engineFilter); engineFilter.connect(body); body.connect(throb); throb.connect(engineGain); engineGain.connect(sfxBus);
    engineOsc.start();
    engineOsc2 = ac.createOscillator(); engineOsc2.type = 'square';
    const e2 = ac.createGain(); e2.gain.value = 0.5; engineOsc2.connect(e2); e2.connect(shaperIn()); engineOsc2.start();
    // one looping noise feeds wind, tyre screech and rain
    const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = nb; src.loop = true; src.start();
    const branch = (type, f, q) => { const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = ac.createGain(); g.gain.value = 0; src.connect(fl); fl.connect(g); g.connect(sfxBus); return g; };
    windG = branch('lowpass', 600, 0.7); scrG = branch('bandpass', 2700, 6); rainG = branch('bandpass', 4200, 0.4);
  }

  function shaperIn() { return engineOsc.__in || (engineOsc.__in = (() => { const g = ac.createGain(); g.connect(engineFilter); return g; })()); }
  function tone(freq, start, dur, type, vol, bus, cutoff) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    let node = o;
    if (cutoff) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); node = f; }
    node.connect(g); g.connect(bus || musicBus);
    o.start(start); o.stop(start + dur + 0.05);
  }

  let noiseBuf = null;
  function noise(start, dur, vol, hp, bus) {
    if (!noiseBuf) {
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = hp;
    g.gain.setValueAtTime(vol, start); g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    s.connect(f); f.connect(g); g.connect(bus || musicBus);
    s.start(start); s.stop(start + dur + 0.05);
  }

  function kick(t) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g); g.connect(musicBus); o.start(t); o.stop(t + 0.35);
  }

  function snare(t, v = 0.35) { noise(t, 0.18, v, 1500); tone(190, t, 0.08, 'triangle', v * 0.5); }
  function hat(t, v = 0.12, open) { noise(t, open ? 0.14 : 0.04, v, 7000); }
  function playStep(s, t) {
    const bar = Math.floor(s / 16) % 4, i = s % 16, chord = CHORDS[bar], phrase = Math.floor(s / 64) % 2;
    if (song.style === 'rock') {                     // pounding drums, distorted power chords, galloping bass
      if (i === 0 || i === 8 || i === 10) kick(t);
      if (i === 4 || i === 12) snare(t, 0.45);
      if (i % 2 === 0) hat(t, 0.1, i === 14);
      tone(hz(BASS[bar] + (i % 4 === 3 ? 12 : 0)), t, STEP_LEN * 0.8, 'sawtooth', 0.24, musicBus, 900);
      if (i % 4 === 0 || i === 6 || i === 14) [0, 1].forEach(k => tone(hz(chord[k] - 12), t, STEP_LEN * (i % 4 === 0 ? 1.8 : 0.9), 'sawtooth', 0.09, musicBus, 1900));
      if (phrase === 1 && i % 2 === 0) tone(hz(chord[[0, 1, 2, 1, 2, 1, 0, 2][i / 2]] + 12), t, STEP_LEN * 1.6, 'square', 0.06, musicBus, 3200);
      return;
    }
    if (song.style === 'chill') {                    // soft beach house: offbeat hats, warm keys, slow melody
      if (i % 4 === 0) kick(t);
      if (i % 4 === 2) hat(t, 0.09, true);
      if (i === 4 || i === 12) noise(t, 0.12, 0.12, 3000);
      if (i === 0 || i === 7 || i === 10) tone(hz(BASS[bar]), t, STEP_LEN * 2.5, 'triangle', 0.3, musicBus, 500);
      if (i === 2 || i === 6 || i === 10 || i === 14) chord.forEach(n => tone(hz(n), t, STEP_LEN * 1.5, 'triangle', 0.035, musicBus, 2200));
      const mel = [[0, 2], [3, 1], [6, 3], [10, 2], [12, 0]];
      for (const [at, k] of mel) if (i === at && (bar + phrase) % 2 === 0) tone(hz(chord[k] + 12), t, STEP_LEN * 3, 'sine', 0.09, musicBus);
      return;
    }
    if (song.style === 'dark') {                     // night drive: rolling 16th bass, sparse stabs, tension
      if (i % 4 === 0) kick(t);
      if (i === 4 || i === 12) noise(t, 0.25, 0.22, 900);
      if (i % 4 === 2) hat(t, 0.1);
      tone(hz(BASS[bar] + ([0, 0, 12, 0][i % 4])), t, STEP_LEN * 0.7, 'sawtooth', 0.2, musicBus, 450 + 250 * Math.sin(s / 10));
      if (i === 3 || i === 11) chord.forEach(n => tone(hz(n), t, STEP_LEN * 0.6, 'square', 0.04, musicBus, 1600));
      if (i === 0 && bar % 2 === 0) chord.forEach(n => tone(hz(n - 12), t, STEP_LEN * 30, 'sawtooth', 0.025, musicBus, 700));
      if (phrase === 1 && (i === 0 || i === 6)) tone(hz(chord[2] + 12), t, STEP_LEN * 4, 'triangle', 0.08, musicBus);
      return;
    }
    if (song.style === 'dnb') {                      // fast breakbeat with a deep wobbling bass
      if (i === 0 || i === 10) kick(t);
      if (i === 4 || i === 12 || (i === 15 && bar % 2)) snare(t, 0.4);
      hat(t, i % 2 ? 0.05 : 0.1);
      if (i % 8 === 0) tone(hz(BASS[bar] - 12), t, STEP_LEN * 7, 'sine', 0.42, musicBus);
      if (i % 8 === 0) tone(hz(BASS[bar]), t, STEP_LEN * 7, 'sawtooth', 0.08, musicBus, 300 + (i ? 400 : 150));
      if (i === 0) chord.forEach(n => tone(hz(n), t, STEP_LEN * 15, 'triangle', 0.05, musicBus));
      if (i % 4 === 2) tone(hz(chord[(s >> 2) % 3] + 24), t, STEP_LEN * 1.2, 'square', 0.04, musicBus, 4000);
      return;
    }
    if (i % 4 === 0) kick(t);
    if (i === 4 || i === 12) noise(t, 0.18, 0.35, 1500);
    if (i % 2 === 0) noise(t, 0.04, 0.12, 7000);
    // driving octave bass
    tone(hz(BASS[bar] + (i % 2 ? 12 : 0)), t, STEP_LEN * 0.9, 'sawtooth', 0.22, musicBus, 700);
    // arpeggio
    const arp = [0, 1, 2, 1, 0, 2, 1, 2];
    tone(hz(chord[arp[i % 8]] + 12), t, STEP_LEN * 0.8, 'square', 0.07, musicBus, 2600);
    // pad on each new bar
    if (i === 0) chord.forEach(n => tone(hz(n), t, STEP_LEN * 15, 'triangle', 0.06, musicBus));
    // little lead hook every other bar
    if (Math.floor(s / 16) % 2 === 1 && (i === 0 || i === 3 || i === 6 || i === 10)) {
      tone(hz(chord[[2, 1, 0, 1][[0, 3, 6, 10].indexOf(i)]] + 24), t, STEP_LEN * 2.5, 'sawtooth', 0.06, musicBus, 3500);
    }
  }

  function scheduler() {
    while (nextTime < ac.currentTime + 0.12) {
      playStep(step, nextTime);
      step++; nextTime += STEP_LEN;
    }
  }

  return {
    start() {
      init();
      if (playing) return;
      playing = true; step = 0; nextTime = ac.currentTime + 0.05;
      timer = setInterval(scheduler, 25);
    },
    // victory fanfare: a rising brass-like phrase over a final chord
    fanfare() {
      init(); const t = ac.currentTime + 0.05;
      const notes = [[523, 0, 0.16], [659, 0.16, 0.16], [784, 0.32, 0.16], [1047, 0.48, 0.5], [784, 0.98, 0.16], [1047, 1.14, 0.9]];
      for (const [f, at, d] of notes) { tone(f, t + at, d, 'sawtooth', 0.12, sfxBus, 2400); tone(f * 0.5, t + at, d, 'square', 0.06, sfxBus, 1200); }
      for (const f of [523, 659, 784]) tone(f, t + 1.14, 1.2, 'triangle', 0.08, sfxBus, 3000);
      noise(t + 1.14, 0.8, 0.12, 6000, sfxBus);
    },
    // sad sting: a slow, falling minor phrase (lost race, busted, wrecked)
    sad() {
      init(); const t = ac.currentTime + 0.05;
      const notes = [[392, 0, 0.45], [370, 0.45, 0.45], [349, 0.9, 0.45], [330, 1.35, 1.4]];
      for (const [f, at, d] of notes) { tone(f, t + at, d, 'triangle', 0.13, sfxBus, 1400); tone(f / 2, t + at, d, 'sawtooth', 0.05, sfxBus, 600); }
      tone(165, t + 1.35, 1.6, 'sine', 0.1, sfxBus, 800);
    },
    // comedy "wah wah wah waaah" for a lost race
    trombone() {
      init(); const t = ac.currentTime + 0.1;
      const notes = [[311, 0, 0.42], [294, 0.45, 0.42], [277, 0.9, 0.42]];
      for (const [f, at, d] of notes) { tone(f, t + at, d, 'sawtooth', 0.11, sfxBus, 900); tone(f * 1.003, t + at, d, 'square', 0.04, sfxBus, 700); }
      for (let k = 0; k < 14; k++) { const f = 262 + (k % 2 ? 7 : -7); tone(f, t + 1.35 + k * 0.09, 0.1, 'sawtooth', 0.11 * (1 - k / 18), sfxBus, 900); }
    },
    // firework: launch whistle, then a bang and crackle
    firework(delay = 0) {
      if (!ac) return; const t = ac.currentTime + delay;
      noise(t, 0.08, 0.05, 3000, sfxBus);
      noise(t + 0.6, 0.35, 0.25, 200, sfxBus);
      for (let k = 0; k < 6; k++) noise(t + 0.75 + Math.random() * 0.5, 0.03, 0.08, 4000, sfxBus);
    },
    isMuted() { return muted; },
    click() { if (!ac) return; tone(880, ac.currentTime, 0.05, 'square', 0.05, sfxBus, 3000); },
    // a different song: the next one, or a random new one
    nextSong(random) {
      let k = SONGS.indexOf(song);
      if (random) { let n; do { n = Math.floor(Math.random() * SONGS.length); } while (n === k && SONGS.length > 1); k = n; } else k = (k + 1) % SONGS.length;
      useSong(k); return song.name;
    },
    songName() { return song.name; },
    toggleMute() {
      if (!ac) return muted;
      muted = !muted;
      master.gain.setTargetAtTime(muted ? 0 : 0.7, ac.currentTime, 0.05);
      return muted;
    },
    // six-speed gearbox: revs climb inside each gear, then drop on the shift. Returns the gear.
    engine(speedPct, boost, on) {
      const G = [0, 0.12, 0.26, 0.42, 0.6, 0.8, 1.01];
      let g = 1; while (g < 6 && speedPct > G[g]) g++;
      const rpm = Math.min(1, Math.max(0, (speedPct - G[g - 1]) / (G[g] - G[g - 1])));
      if (!ac) return g;
      const t = ac.currentTime, f = 38 + rpm * 92 + g * 7 + (boost ? 18 : 0);
      if (g !== lastGear) { engineGain.gain.setValueAtTime(on ? 0.03 : 0, t); lastGear = g; }
      engineOsc.frequency.setTargetAtTime(f, t, 0.05); engineOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.05); throbOsc.frequency.setTargetAtTime(f * 0.25, t, 0.05);
      engineFilter.frequency.setTargetAtTime(350 + rpm * 1100 + (boost ? 700 : 0), t, 0.06);
      engineGain.gain.setTargetAtTime(on ? 0.045 + rpm * 0.05 + speedPct * 0.02 : 0, t, 0.08);
      return g;
    },
    env(wind, screech, rain) {
      if (!ac) return; const t = ac.currentTime;
      windG.gain.setTargetAtTime(wind, t, 0.2); scrG.gain.setTargetAtTime(screech, t, 0.05); rainG.gain.setTargetAtTime(rain, t, 0.5);
    },
    horn(vol) {
      if (!ac || ac.currentTime < hornT) return; const t = ac.currentTime; hornT = t + 1.2;
      tone(392, t, 0.45, 'square', 0.08 * vol, sfxBus, 1400); tone(494, t, 0.45, 'square', 0.07 * vol, sfxBus, 1400);
    },
    hit() { if (!ac) return; const t = ac.currentTime; noise(t, 0.12, 0.5, 2500, sfxBus); tone(880, t, 0.1, 'square', 0.15, sfxBus); },
    hurt() { if (!ac) return; const t = ac.currentTime; noise(t, 0.2, 0.5, 400, sfxBus); tone(120, t, 0.25, 'sawtooth', 0.25, sfxBus, 600); },
    crash() { if (!ac) return; const t = ac.currentTime; noise(t, 0.6, 0.8, 120, sfxBus); tone(70, t, 0.5, 'sawtooth', 0.3, sfxBus, 400); },
    ko() { if (!ac) return; const t = ac.currentTime; [0, 4, 7, 12].forEach((n, i) => tone(hz(72 + n), t + i * 0.06, 0.18, 'square', 0.12, sfxBus)); },
    pickup() { if (!ac) return; const t = ac.currentTime; tone(1320, t, 0.08, 'sine', 0.2, sfxBus); tone(1760, t + 0.06, 0.12, 'sine', 0.2, sfxBus); },
    siren(on) {
      if (!ac) return;
      if (on && !sirenO) {
        sirenO = ac.createOscillator(); sirenO.type = 'square'; sirenO.frequency.value = 900;
        sirenL = ac.createOscillator(); sirenL.frequency.value = 1.4;
        const depth = ac.createGain(); depth.gain.value = 280; sirenL.connect(depth); depth.connect(sirenO.frequency);
        const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
        sirenG = ac.createGain(); sirenG.gain.value = 0.0;
        sirenO.connect(f); f.connect(sirenG); sirenG.connect(sfxBus);
        sirenO.start(); sirenL.start();
      } else if (!on && sirenO) { sirenO.stop(); sirenL.stop(); sirenO = sirenL = sirenG = null; }
    },
    sirenLevel(v) { if (sirenG) sirenG.gain.setTargetAtTime(v, ac.currentTime, 0.15); },
    beep(high) { if (!ac) return; tone(high ? 1046 : 523, ac.currentTime, 0.25, 'square', 0.15, sfxBus); }
  };
})();
