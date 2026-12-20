let ctx: AudioContext | undefined,
  enabled = false,
  volume = 0.3;
const notes = {
  bandTick: [180, 160],
  roundBell: [880, 1318, 1760],
  hitImpact: [180, 75, 38],
  outbandedKO: [523, 392, 262, 131],
  crowdCombo: [330, 523, 660, 880],
  receiptTick: [86, 138],
  rankBroke: [440, 320, 196, 122],
  rankNormal: [640, 880],
  dust: [262, 196, 131],
  decent: [392, 494, 587, 784],
  cooking: [330, 415, 494, 659, 831, 988],
  shark: [220, 440, 523, 659, 880, 1047],
  whale: [131, 196, 262, 392, 523, 659, 784, 1047],
  bossGoat: [392, 523, 659, 784, 1046, 1318, 1568],
  draftBan: [130, 65, 42],
  draftPick: [760, 1020],
  timerWarn: [880],
  warVictory: [440, 554, 659, 880, 659, 880, 1108],
};
export function soundPrefs(on: boolean, level: number) {
  enabled = on;
  volume = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0.3;
}
export function wake() {
  if (!enabled || typeof AudioContext === "undefined") return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  } catch {
    return;
  }
}
let lastCrowd = 0;
export function play(key: keyof typeof notes) {
  if (key === "crowdCombo") {
    if (Date.now() - lastCrowd < 2000) return;
    lastCrowd = Date.now();
  }
  const c = ctx;
  if (!enabled || volume <= 0 || !c || c.state === "closed") return;
  const step =
    key === "receiptTick" ? 0.022 : key === "rankBroke" ? 0.17 : 0.092;
  if (c.state !== "running" && key === "receiptTick") return;
  notes[key].forEach((hz, i) => {
    const start = c.currentTime + i * step,
      g = c.createGain(),
      o = c.createOscillator();
    const final =
      i === notes[key].length - 1 && (key === "bossGoat" || key === "whale");
    o.type = key === "draftBan" ? "sawtooth" : i % 2 ? "triangle" : "square";
    o.frequency.value = hz;
    g.gain.setValueAtTime(Math.max(0.0002, volume * 0.065), start);
    g.gain.exponentialRampToValueAtTime(
      0.0001,
      start + (final ? 0.68 : step * 1.7),
    );
    o.connect(g);
    g.connect(c.destination);
    o.start(start);
    o.stop(start + (final ? 0.7 : step * 2));
    if (key === "receiptTick" && !i) {
      const b = c.createBuffer(1, 600, c.sampleRate),
        a = b.getChannelData(0);
      for (let n = 0; n < a.length; n++) a[n] = Math.random() * 2 - 1;
      const src = c.createBufferSource();
      src.buffer = b;
      src.connect(g);
      src.start(start);
    }
  });
}

const chords: Record<string, keyof typeof notes> = {
  DUST: "dust",
  BROKE: "rankBroke",
  DECENT: "decent",
  COOKING: "cooking",
  SHARK: "shark",
  WHALE: "whale",
  GOAT: "bossGoat",
};
export function playRank(key: string, preview = false) {
  const before = enabled,
    oldVolume = volume;
  if (preview) {
    enabled = true;
    if (!volume) volume = 0.3;
    wake();
  }
  try {
    if (!ctx || (ctx.state !== "running" && !preview)) return;
    play(Object.hasOwn(chords, key) ? chords[key] : "rankNormal");
  } finally {
    enabled = before;
    volume = oldVolume;
  }
}
