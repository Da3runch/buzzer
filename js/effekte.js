// Spielerfarben, QR-Code, Antwortzeit, Zufallsauswahl, Siegerehrung und Konfetti (für Host, Anzeige und Buzzer)
import {now} from './verbindung.js?v=11';
export const COLORS = 12; // so viele Farben .p0 bis .p11 stehen in style.css

// Gibt einem Element die Farbe eines Spielers, ohne seine übrigen Klassen zu ändern
export function paint(el, col) {
  el.classList.remove(...[...el.classList].filter(c => /^p\d+$/.test(c)));
  if (Number.isInteger(col)) el.classList.add(`p${col}`);
}
// Die am seltensten vergebene Farbe (key: col) oder der seltenste Ton (key: snd), bei Gleichstand der erste
export function rarest(players, key, count) {
  const used = Array(count).fill(0);
  for (const p of players) if (Number.isInteger(p[key])) used[p[key]]++;
  return used.indexOf(Math.min(...used));
}

export function drawQr(box, code) { // Link zum Mitspielen
  if (box.dataset.code === code) return;
  box.dataset.code = code;
  const q = qrcode(0, 'M');
  q.addData(location.href.split('#')[0] + '#' + code); q.make();
  box.innerHTML = q.createSvgTag({cellSize: 6, margin: 12, scalable: true});
}

/* ---------- Antwortzeit ---------- */
const clocks = new Map(); // Element -> {id, lim, end, onEnd}
let ticking = 0;
// t: {id, lim (Sekunden), end (Zeitpunkt)} oder nichts zum Ausblenden. Gleiche id: Uhr läuft weiter.
export function countdown(box, t, onEnd) {
  const old = clocks.get(box);
  if (!t) { clocks.delete(box); box.hidden = true; return; }
  if (old && old.id === t.id) { old.end = Math.min(old.end, t.end); return; } // die schnellste Nachricht ist die genaueste
  clocks.set(box, {...t, onEnd}); box.hidden = false;
  box.replaceChildren(el('b', '', ''), el('i', '', ''));
  tick();
  if (!ticking) ticking = setInterval(tick, 100);
}
function tick() {
  if (!clocks.size) { clearInterval(ticking); ticking = 0; return; }
  for (const [box, c] of clocks) {
    const left = Math.max(0, c.end - now()), [num, bar] = box.children;
    num.textContent = left ? Math.ceil(left / 1000) : 'Zeit um!';
    bar.style.transform = `scaleX(${Math.min(1, left / c.lim / 1000)})`;
    box.classList.toggle('low', left <= 3000); box.classList.toggle('over', !left);
    if (!left && c.onEnd) { const f = c.onEnd; c.onEnd = null; f(); }
  }
}

/* ---------- Zufallsauswahl ---------- */
// Läuft durch die Liste, wird langsamer und endet bei target. Gibt eine Funktion zum Abbrechen zurück.
export function spin(list, target, onStep, onEnd) {
  const MS = 2600, STEPS = 24, start = performance.now();
  let last = -1;
  const timer = setInterval(() => {
    const t = Math.min(1, (performance.now() - start) / MS), step = Math.floor(STEPS * (1 - (1 - t) ** 2));
    if (step !== last) {
      last = step;
      onStep(list[(((target - STEPS + step) % list.length) + list.length) % list.length]);
    }
    if (t === 1) { clearInterval(timer); onEnd(); }
  }, 40);
  return () => clearInterval(timer);
}

/* ---------- Siegerehrung ---------- */
// Sortiert nach Punkten. Bei Gleichstand gleicher Platz, der nächste wird übersprungen (1, 1, 3).
export function ranking(players) {
  return players.map(p => ({name: p.name, score: p.score, col: p.col, id: p.id, rank: 1 + players.filter(x => x.score > p.score).length}))
    .sort((a, b) => a.rank - b.rank);
}
export const winsText = n => n === 1 ? '1 Sieg' : `${n} Siege`; // gewonnene Runden
function el(tag, cls, text) {
  const e = document.createElement(tag);
  e.className = cls; e.textContent = text || '';
  return e;
}
export function drawPodium(box, players) {
  const list = ranking(players), sig = JSON.stringify(list);
  if (box.dataset.sig === sig) return; // unverändert: Treppchen nicht nochmal hochfahren lassen
  box.dataset.sig = sig;
  const stairs = el('div', 'stairs'), rest = el('ol', 'rest');
  for (const rank of [2, 1, 3]) {
    const here = list.filter(p => p.rank === rank);
    if (!here.length) continue;
    const col = el('div', `step s${rank}`), names = el('div', 'names'), block = el('div', 'block');
    names.append(...here.map(p => el('b', `p${p.col}`, p.name)));
    block.append(el('strong', '', String(rank)), el('span', '', String(here[0].score)));
    block.setAttribute('aria-label', `Platz ${rank}, ${here[0].score} Punkte`);
    col.append(names, block); stairs.append(col);
  }
  rest.append(...list.filter(p => p.rank > 3).map(p => {
    const li = el('li', '');
    li.append(el('span', '', `${p.rank}.`), el('b', `p${p.col}`, p.name), el('span', '', String(p.score)));
    return li;
  }));
  box.replaceChildren(stairs, rest);
}

// Auszeichnungen der Runde: [{label, who: [{name, col}], info}]
export function drawStats(box, list) {
  const sig = JSON.stringify(list || []);
  box.hidden = !list || !list.length;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...(list || []).map(s => {
    const d = el('div', ''), names = el('p', '');
    names.append(...s.who.map(p => el('b', `p${p.col}`, p.name)));
    d.append(el('small', '', s.label), names, el('span', '', s.info));
    return d;
  }));
}

let canvas = null;
export function stopConfetti() { if (canvas) canvas.remove(); canvas = null; }
export function confetti() {
  stopConfetti();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; // wer Bewegung abschaltet, bekommt keine
  const c = canvas = el('canvas', 'confetti'), g = c.getContext('2d');
  c.setAttribute('aria-hidden', 'true');
  document.body.append(c);
  const w = c.width = innerWidth, h = c.height = innerHeight, size = Math.max(8, Math.min(w, h) / 60);
  const colors = ['#08d9d6', '#ff2e63', '#f8f32b', '#b79cff', '#ffa94d', '#f4f4f4'];
  const bits = Array.from({length: 170}, (_, i) => ({x: Math.random() * w, y: -Math.random() * h * 1.2 - size, v: h * (.22 + Math.random() * .2),
    sway: Math.random() * 6, turn: Math.random() * 6, spin: 2 + Math.random() * 5, color: colors[i % colors.length]}));
  const start = performance.now();
  const frame = at => {
    if (canvas !== c) return;
    const t = (at - start) / 1000;
    g.clearRect(0, 0, w, h);
    let alive = false;
    for (const b of bits) {
      const y = b.y + b.v * t;
      if (y > h + size) continue;
      alive = true;
      g.save();
      g.translate(b.x + Math.sin(t * 2 + b.sway) * size * 2, y); g.rotate(b.turn + t * b.spin); g.scale(1, Math.cos(t * b.spin));
      g.fillStyle = b.color; g.fillRect(-size / 2, -size / 3, size, size / 1.5);
      g.restore();
    }
    if (alive) requestAnimationFrame(frame); else stopConfetti();
  };
  requestAnimationFrame(frame);
}

/* ---------- Doppelte Punkte ---------- */
let double = null;
export function stopDouble() { if (double) double.remove(); double = null; }
// fac: 1 oder 2, solange die Tafel zu sehen ist, sonst 0. Zeigt den Effekt nur beim Wechsel von 1 auf 2,
// also nicht nach einem Neuladen mitten in der zweiten Hälfte. Gibt zurück, ob er gestartet ist.
// who: das Spielobjekt der Ansicht, es merkt sich den letzten Wert.
export function watchDouble(who, fac) {
  if (!fac) { stopDouble(); return false; } // Frage wurde gewählt: nicht verdecken
  const start = who.fac === 1 && fac === 2;
  who.fac = fac;
  if (fac === 1) stopDouble();
  if (!start) return false;
  stopDouble();
  const d = double = el('div', 'double');
  d.setAttribute('aria-hidden', 'true');
  d.append(el('i', 'rays'), el('strong', '', '×2'), el('span', '', 'Doppelte Punkte!'));
  document.body.append(d);
  setTimeout(() => { if (double === d) stopDouble(); }, 2600);
  return true;
}
