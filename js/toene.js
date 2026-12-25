// Töne: ein eigener Buzzer-Ton pro Person (spielt auf ihrem Handy), "Zeit um" und die Tonfolge bei doppelten Punkten
let audio = null;
// Browser erlauben Ton erst nach einem Tippen, deshalb bei jedem Tippen aufrufen
export function unlockAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume().catch(() => {}); } catch {}
}

// Eine Note: [Klang, Tonhöhe am Anfang, Tonhöhe am Ende, Beginn in s, Dauer in s, Lautstärke]
export const TONES = [
  ['Hupe', [['square', 220, 220, 0, .7, .3], ['square', 277, 277, 0, .7, .3]]],
  ['Klingel', [['sine', 1319, 1319, 0, .35, .5], ['sine', 1047, 1047, .25, .7, .5]]],
  ['Laser', [['sawtooth', 1800, 120, 0, .45, .4]]],
  ['Trompete', [['sawtooth', 392, 392, 0, .16, .35], ['sawtooth', 523, 523, .16, .16, .35], ['sawtooth', 659, 659, .32, .5, .35]]],
  ['Roboter', [['square', 440, 440, 0, .12, .3], ['square', 220, 220, .13, .12, .3], ['square', 550, 550, .26, .12, .3], ['square', 330, 330, .39, .25, .3]]],
  ['Tropfen', [['sine', 400, 1200, 0, .16, .6], ['sine', 500, 1500, .2, .16, .6], ['sine', 600, 1800, .4, .2, .6]]],
  ['Gong', [['sine', 147, 147, 0, 1.3, .6], ['triangle', 293, 290, 0, 1, .35], ['sine', 415, 411, 0, .7, .2]]],
  ['Pfiff', [['sine', 900, 2200, 0, .25, .5], ['sine', 2200, 1000, .3, .4, .5]]],
  ['Sirene', [['triangle', 500, 1000, 0, .3, .6], ['triangle', 1000, 500, .3, .3, .6], ['triangle', 500, 1000, .6, .3, .6]]],
  ['Frosch', [['sawtooth', 110, 190, 0, .16, .5], ['sawtooth', 110, 230, .24, .24, .5]]],
  ['Orgel', [['triangle', 262, 262, 0, .8, .3], ['triangle', 330, 330, 0, .8, .3], ['triangle', 392, 392, 0, .8, .3]]],
  ['Münze', [['square', 988, 988, 0, .09, .3], ['square', 1319, 1319, .09, .5, .3]]]
];
const TIME_UP = [['sawtooth', 311, 300, 0, .28, .3], ['sawtooth', 233, 180, .3, .7, .35]];
const DOUBLE = [523, 659, 784, 1047].map((f, i) => ['square', f, f, i * .11, i === 3 ? .5 : .12, .16]);

export function playOn(ctx, notes) {
  for (const [type, from, to, at, len, vol] of notes) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + len);
  }
}
function play(notes) {
  if (!audio) return;
  audio.resume().catch(() => {});
  playOn(audio, notes);
}
export const playTone = i => play((TONES[i] || TONES[0])[1]);
// kind: tone (Buzzer-Ton Nummer i), up (Zeit um) oder double (doppelte Punkte)
export const playSound = (kind, i) => kind === 'up' ? play(TIME_UP) : kind === 'double' ? play(DOUBLE) : playTone(i);
export const audioReady = () => !!audio && audio.state === 'running';
