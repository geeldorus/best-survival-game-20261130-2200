// All sound is synthesized with WebAudio: no audio files, nothing over the network.
// Short named effects (chop, pickup, craft, hit, eat, growl, wail) plus a quiet ambient
// bed that changes with day and night. Created lazily on the first user gesture, so
// browsers never block it; M toggles mute.

export function createAudio() {
  let context = null;
  let master = null;
  let muted = false;
  let ambientNodes = null;
  let nightMix = 0;

  function ensure() {
    if (context) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      context = new AC();
      master = context.createGain();
      master.gain.value = 0.5;
      master.connect(context.destination);
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type, vol, slideTo, delay = 0) {
    if (!ensure() || muted) return;
    const t0 = context.currentTime + delay;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  function noise(dur, vol, filterFreq, delay = 0) {
    if (!ensure() || muted) return;
    const t0 = context.currentTime + delay;
    const len = Math.max(1, Math.floor(context.sampleRate * dur));
    const buffer = context.createBuffer(1, len, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = context.createBufferSource();
    src.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = context.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t0);
  }

  /** Start the ambient bed: a soft day pad and a low night drone, crossfaded by setNight. */
  function startAmbient() {
    if (!ensure() || ambientNodes) return;
    const pad = context.createOscillator();
    pad.type = 'sine';
    pad.frequency.value = 110;
    const pad2 = context.createOscillator();
    pad2.type = 'sine';
    pad2.frequency.value = 164.8;
    const drone = context.createOscillator();
    drone.type = 'sawtooth';
    drone.frequency.value = 55;
    const droneFilter = context.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 220;
    const padGain = context.createGain();
    padGain.gain.value = 0.035;
    const droneGain = context.createGain();
    droneGain.gain.value = 0;
    pad.connect(padGain);
    pad2.connect(padGain);
    padGain.connect(master);
    drone.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(master);
    pad.start();
    pad2.start();
    drone.start();
    ambientNodes = { padGain, droneGain };
  }

  /** 0 for full day, 1 for deep night: crossfades the ambient bed. */
  function setNight(value) {
    nightMix = value;
    if (!ambientNodes || muted) return;
    ambientNodes.padGain.gain.setTargetAtTime(0.035 * (1 - value * 0.7), context.currentTime, 0.5);
    ambientNodes.droneGain.gain.setTargetAtTime(0.05 * value, context.currentTime, 0.5);
  }

  const sfx = {
    unlock() { ensure(); if (context && context.state === 'suspended') context.resume(); startAmbient(); },
    chop() { noise(0.09, 0.5, 900); tone(180, 0.08, 'square', 0.12, 90); },
    pickup() { tone(660, 0.09, 'sine', 0.2, 990); },
    craft() { tone(523, 0.12, 'triangle', 0.22); tone(659, 0.12, 'triangle', 0.22, 0, 0.09); tone(784, 0.2, 'triangle', 0.22, 0, 0.18); },
    hit() { noise(0.15, 0.5, 500); tone(120, 0.18, 'sawtooth', 0.25, 60); },
    swing() { noise(0.08, 0.18, 2400); },
    eat() { tone(300, 0.07, 'sine', 0.2, 200); tone(260, 0.07, 'sine', 0.18, 180, 0.12); },
    hurt() { tone(220, 0.25, 'sawtooth', 0.3, 70); },
    growl() { tone(90, 0.5, 'sawtooth', 0.22, 55); noise(0.4, 0.12, 300); },
    wail() { tone(880, 0.7, 'sine', 0.14, 440); tone(932, 0.7, 'sine', 0.1, 466, 0.05); },
    enemyDie() { tone(330, 0.2, 'square', 0.16, 110); noise(0.2, 0.25, 700); },
    jobDone() { tone(523, 0.14, 'triangle', 0.25); tone(784, 0.22, 'triangle', 0.25, 0, 0.12); },
    dawn() { tone(392, 0.3, 'sine', 0.2); tone(523, 0.4, 'sine', 0.2, 0, 0.15); tone(659, 0.5, 'sine', 0.18, 0, 0.3); },
    nightfall() { tone(196, 0.5, 'sine', 0.2, 98); tone(147, 0.6, 'sine', 0.16, 73, 0.2); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.35, 'triangle', 0.25, 0, i * 0.16)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.5, 'sine', 0.22, 0, i * 0.22)); },
    rain() { noise(0.5, 0.05, 1200); },
    click() { tone(700, 0.05, 'sine', 0.15); },
  };

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.5;
    return muted;
  }

  return { ...sfx, setNight, toggleMute, isMuted: () => muted };
}
