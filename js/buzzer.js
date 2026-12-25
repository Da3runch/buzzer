// Buzzer: Beitreten, Knopf drücken und Anzeige auf den Handys der Mitspieler
import {DEAD, PATIENCE, now, rnd, secrets, openLink, noGame} from './verbindung.js?v=12';
import {$, store, show, stayAwake, twoTap} from './main.js?v=12';
import {paint, winsText, confetti, stopConfetti, watchDouble, stopDouble} from './effekte.js?v=12';
import {TONES, unlockAudio, audioReady, playTone} from './toene.js?v=12';

let C = null;

export function join(code, name, id) {
  C = {code, name, id: id || knownId(code, name) || rnd(16), tab: rnd(8), link: null, conn: '', seen: 0, tried: 0, joined: false, st: null, sent: 0, at: 0, n: {}};
  try { localStorage.setItem(ME, JSON.stringify({code, name, id: C.id, tab: C.tab})); } catch {}
  $('homeMsg').textContent = 'Verbinde …'; $('joinBtn').disabled = true;
  connect();
}
// Das Handy merkt sich, wer es im letzten Spiel war. Wer den QR-Code neu scannt, bekommt so seine Punkte wieder.
const ME = 'buzzer-ich';
const me = () => { try { return JSON.parse(localStorage.getItem(ME)) || {}; } catch { return {}; } };
const knownId = (code, name) => { const m = me(); return m.code === code && String(m.name).toLowerCase() === name.toLowerCase() ? m.id : ''; };
function moved() { // spielt dieselbe Person inzwischen in einem neueren Tab? Dann hier aufhören
  const m = me();
  if (m.id !== C.id || m.tab === C.tab) return false;
  quit('Du spielst in einem anderen Tab weiter.');
  return true;
}
const toHost = msg => { if (C && C.link) C.link.send('h', {...msg, f: C.conn}); };
const hello = () => { if (!moved()) toHost({t: 'join', id: C.id, name: C.name}); };
async function connect() {
  const c = C;
  c.tried = now();
  const sec = await secrets(c.code);
  if (C !== c) return;
  if (c.link) c.link.close();
  c.conn = rnd(16);
  const link = c.link = openLink(sec, ['all', 'c/' + c.conn], {
    up() { if (C === c && c.link === link) hello(); },
    down() { if (C === c && c.link === link) { c.seen = 0; drawPlay(); } },
    msg(m, at) { if (C === c && c.link === link) receive(m, at); }
  });
}
// Ganz neu verbinden, wenn nötig und der letzte Versuch mindestens "wait" ms her ist.
// Einzelne Server verbinden sich in openLink von selbst neu, laufende Versuche brauchen Zeit.
function retry(wait) {
  if (!C || !C.joined || linked() || now() - C.tried < wait) return;
  if (C.st.s === 'free') C.sent = 0; // Druck kam evtl. nicht an: nochmal erlauben
  connect();
}
function receive(m, at) {
  if (m.n <= C.n[m.t]) return; // je Art, denn Kanäle können sich überholen
  C.n[m.t] = m.n;
  if (m.t === 'hello') return hello(); // Host ist (wieder) da
  if (m.t === 'ping') {
    if (C.joined && C.seen) C.seen = at;
    return toHost({t: 'pong', h: m.h, c: at});
  }
  if (m.t === 'kick') return quit('Der Host hat dich aus dem Spiel entfernt.');
  if (m.t === 'end') return quit('Der Host hat das Spiel beendet.');
  const mine = m.t === 'state' && m.to && m.to[C.conn]; // mein Eintrag im Stand für alle
  if (!mine) return;
  C.seen = at;
  if (!C.joined) {
    C.joined = true; stayAwake(true);
    store.set('client2', {code: C.code, name: C.name, id: C.id});
    try { localStorage.setItem('buzzer-name', C.name); } catch {}
    $('homeMsg').textContent = ''; $('joinBtn').disabled = false;
    $('me').textContent = C.name; show('play');
  }
  const wasTurn = C.st && C.st.s === 'turn';
  const wasEnd = C.st && C.st.rank, oldSound = C.st && C.st.snd;
  C.st = m = {...m, ...mine};
  if (!m.open && m.s === 'free') C.sent = 0; // nach der nächsten Freigabe wieder drücken können
  paint($('play'), m.col);
  if (C.try && m.snd !== oldSound) { C.try = false; playTone(m.snd); } // neuen Ton gleich vorspielen
  if (m.won && !wasEnd) confetti();
  if (!m.rank && wasEnd) stopConfetti(); // neue Runde
  if (watchDouble(C, m.fac)) vibrate([50, 50, 50, 50, 200]);
  if (m.s === 'turn' && !wasTurn) {
    vibrate([80, 60, 160]);
    if (C.canPlay) playTone(m.snd); // sonst spielt der Host oder die Anzeige den Ton
    C.canPlay = false; // nach "Rückgängig" nicht nochmal
  }
  drawPlay();
}
const linked = () => C.link && C.link.up && C.seen > 0 && now() - C.seen < DEAD;
function drawPlay() {
  if (!C || !C.joined) return;
  const s = C.st, ok = linked(), pressed = C.sent === s.key;
  $('me').textContent = s.team ? `${C.name}, ${s.team}` : C.name;
  $('sound').textContent = `Dein Ton: ${(TONES[s.snd] || TONES[0])[0]} (ändern)`;
  $('sound').style.visibility = s.rank || (s.open && s.total !== undefined) ? 'hidden' : ''; // während einer Frage nicht aus Versehen treffen
  $('score').textContent = s.score;
  $('session').hidden = s.total === undefined; // nur im Quiz
  $('session').textContent = s.total === undefined ? '' : `Gesamt ${s.total}, ${winsText(s.wins)}`;
  $('buzz').hidden = !!s.rank; $('place').hidden = !s.rank;
  $('place').textContent = s.rank ? `${s.rank}.` : '';
  $('buzz').disabled = !ok || !s.open || s.s !== 'free' || pressed;
  $('buzz').classList.toggle('sent', ok && pressed && (s.s === 'free' || s.s === 'turn')); // bleibt gedrückt und farbig
  $('status').textContent = !ok ? 'Verbindung weg, verbinde neu …'
    : s.rank ? (s.won ? 'Gewonnen!' : `Platz ${s.rank} von ${s.of}`)
    : s.s === 'turn' ? 'Du bist dran!'
    : s.s === 'wrong' ? (s.by ? `${s.by} lag falsch` : 'Leider falsch')
    : s.s === 'wait' ? `Platz ${s.pos}. ${s.cur} ist dran`
    : pressed ? 'Gedrückt!'
    : s.cur ? `${s.cur} ist dran` : !s.open ? 'Warte auf Freigabe' : s.again ? 'Neu buzzern!' : 'Bereit!';
  document.body.classList.toggle('turn', ok && s.s === 'turn');
  $('play').classList.toggle('turn', ok && s.s === 'turn');
}
// Android vibriert. iPhones können das im Browser nicht, dort hilft der Schalter in initBuzzer.
const vibrate = pattern => { if (navigator.vibrate) navigator.vibrate(pattern); };
function press() {
  if (!C || !C.st || $('buzz').disabled) return;
  C.at = now(); C.canPlay = C.audio = audioReady();
  toHost({t: 'buzz', c: C.at, k: C.st.key, audio: C.audio});
  C.sent = C.st.key;
  vibrate(90);
  const ring = document.createElement('i'); // Welle rund um den Buzzer
  ring.className = 'ring'; $('press').append(ring); setTimeout(() => ring.remove(), 600);
  drawPlay();
}
function quit(msg) {
  const link = C && C.link;
  toHost({t: 'bye'});
  C = null; stayAwake(false); stopConfetti(); stopDouble();
  store.del('client2');
  if (link) link.close();
  document.body.classList.remove('turn'); $('play').classList.remove('turn');
  $('joinBtn').disabled = false; $('homeMsg').textContent = msg || '';
  show('home');
}

// Knöpfe und Takt, wird einmal von main.js aufgerufen
export function initBuzzer() {
  // Sofort nach Bildschirmsperre oder Netzwechsel, nicht erst beim nächsten Takt
  document.addEventListener('visibilitychange', () => { if (!document.hidden) retry(4000); });
  addEventListener('online', () => retry(4000));
  // pointerdown statt click: zählt beim Berühren, nicht erst beim Loslassen
  $('buzz').addEventListener('pointerdown', e => { e.preventDefault(); press(); });
  // iPhone: Nur ein echter Fingertipp auf einen Schalter von Apple löst ein kurzes Ticken aus (inoffiziell, kann entfallen).
  // Deshalb liegt dort ein unsichtbarer Schalter über dem Buzzer. Gebuzzert wird trotzdem schon beim Berühren.
  if (!navigator.vibrate && 'switch' in HTMLInputElement.prototype) {
    $('tap').hidden = false;
    $('tap').addEventListener('pointerdown', press);
  }
  $('buzz').addEventListener('keydown', e => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) press(); });
  $('play').addEventListener('contextmenu', e => e.preventDefault());
  twoTap($('leave'), 'Wirklich? Nochmal tippen', () => quit());
  // Browser erlauben Ton erst nach einem Tippen. "Beitreten" genügt, nach einem Neuladen das erste Tippen.
  for (const e of ['click', 'pointerup', 'touchend', 'keydown']) document.addEventListener(e, () => { if (C && !audioReady()) unlockAudio(); }, true);
  $('joinForm').addEventListener('submit', unlockAudio);
  $('sound').onclick = () => { unlockAudio(); C.try = true; toHost({t: 'sound'}); };
  setInterval(() => {
    if (!C || moved()) return;
    if (C.joined) {
      drawPlay();
      // Kam der Druck nicht an? Mit der ursprünglichen Zeit nochmal senden
      if (linked() && C.st.s === 'free' && C.sent === C.st.key) toHost({t: 'buzz', c: C.at, k: C.sent, audio: C.audio});
      if (!linked()) hello(); // Leitung steht evtl. schon wieder: beim Host zurückmelden
      retry(PATIENCE);
    } else if (noGame(C.link) || now() - C.tried > PATIENCE + 5000) {
      quit(C.link && C.link.up ? 'Kein Spiel mit diesem Code gefunden. Prüfe den Code.' : 'Keine Verbindung zum Vermittlungsserver. Prüfe das Internet.');
    } else hello();
  }, 1000);
}
