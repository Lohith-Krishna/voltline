// VOLTLINE audio: an original synthwave loop plus sound effects, all made live with Web Audio.
const Sound = (() => {
  let ac = null, master, musicBus, sfxBus, engineOsc, engineGain, engineFilter;
  let muted = false, playing = false, step = 0, nextTime = 0, timer = null;
  const BPM = 124, STEP_LEN = 60 / BPM / 4; // 16th notes

  // A minor -> F -> C -> G, one bar each
  const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const BASS = [45, 41, 36, 43];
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
    engineOsc.connect(engineFilter); engineFilter.connect(engineGain); engineGain.connect(sfxBus);
    engineOsc.start();
  }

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

  function playStep(s, t) {
    const bar = Math.floor(s / 16) % 4, i = s % 16;
    const chord = CHORDS[bar];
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
    toggleMute() {
      if (!ac) return muted;
      muted = !muted;
      master.gain.setTargetAtTime(muted ? 0 : 0.7, ac.currentTime, 0.05);
      return muted;
    },
    engine(speedPct, boost, on) {
      if (!ac) return;
      const t = ac.currentTime;
      engineOsc.frequency.setTargetAtTime(55 + speedPct * 140 + (boost ? 40 : 0), t, 0.08);
      engineFilter.frequency.setTargetAtTime(300 + speedPct * 900 + (boost ? 800 : 0), t, 0.08);
      engineGain.gain.setTargetAtTime(on ? 0.05 + speedPct * 0.05 : 0, t, 0.1);
    },
    hit() { if (!ac) return; const t = ac.currentTime; noise(t, 0.12, 0.5, 2500, sfxBus); tone(880, t, 0.1, 'square', 0.15, sfxBus); },
    hurt() { if (!ac) return; const t = ac.currentTime; noise(t, 0.2, 0.5, 400, sfxBus); tone(120, t, 0.25, 'sawtooth', 0.25, sfxBus, 600); },
    crash() { if (!ac) return; const t = ac.currentTime; noise(t, 0.6, 0.8, 120, sfxBus); tone(70, t, 0.5, 'sawtooth', 0.3, sfxBus, 400); },
    ko() { if (!ac) return; const t = ac.currentTime; [0, 4, 7, 12].forEach((n, i) => tone(hz(72 + n), t + i * 0.06, 0.18, 'square', 0.12, sfxBus)); },
    pickup() { if (!ac) return; const t = ac.currentTime; tone(1320, t, 0.08, 'sine', 0.2, sfxBus); tone(1760, t + 0.06, 0.12, 'sine', 0.2, sfxBus); },
    beep(high) { if (!ac) return; tone(high ? 1046 : 523, ac.currentTime, 0.25, 'square', 0.15, sfxBus); }
  };
})();
