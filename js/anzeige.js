// Anzeige für Fernseher oder Laptop: zeigt nur, was der Host schickt
import {DEAD, PATIENCE, now, rnd, secrets, openLink, noGame} from './verbindung.js?v=12';
import {$, store, show, stayAwake, twoTap} from './main.js?v=12';
import {drawBoard} from './quiz.js?v=12';
import {unlockAudio, audioReady, playSound} from './toene.js?v=12';
import {paint, drawQr, countdown, winsText, spin, drawPodium, drawStats, confetti, stopConfetti, watchDouble, stopDouble} from './effekte.js?v=12';

let V = null;

export function watch(code) {
  V = {code, link: null, conn: '', seen: 0, tried: 0, n: {}, last: '', m: null, roll: '', now: null, stop: null, party: false};
  $('homeMsg').textContent = 'Verbinde …';
  connect();
}
const watchMsg = () => ({t: 'watch', audio: audioReady()}); // der Host muss wissen, ob hier Ton möglich ist
const drawSound = () => { if (V) $('viewSound').hidden = !V.m || V.m.snd !== 'view' || audioReady(); };
const toHost = msg => { if (V && V.link) V.link.send('h', {...msg, f: V.conn}); };
const linked = () => V.link && V.link.up && V.seen > 0 && now() - V.seen < DEAD;
async function connect() {
  const v = V;
  v.tried = now();
  const sec = await secrets(v.code);
  if (V !== v) return;
  if (v.link) v.link.close();
  v.conn = rnd(16);
  const link = v.link = openLink(sec, ['all', 'd'], {
    up() { if (V === v && v.link === link) toHost(watchMsg()); },
    down() { if (V === v && v.link === link) v.seen = 0; },
    msg(m, at) { if (V === v && v.link === link) receive(m, at); }
  });
}
function receive(m, at) {
  if (m.n <= V.n[m.t]) return;
  V.n[m.t] = m.n;
  if (m.t === 'hello') return toHost(watchMsg()); // Host ist (wieder) da
  if (m.t === 'end') return quit('Der Host hat das Spiel beendet.');
  if (m.t !== 'board') return;
  if ($('view').hidden) {
    store.set('view2', {code: V.code}); stayAwake(true);
    $('homeMsg').textContent = ''; show('view');
    $('viewCode').textContent = $('viewBig').textContent = V.code.slice(0, 5) + '-' + V.code.slice(5);
    drawQr($('viewQr'), V.code);
  }
  V.seen = at; $('viewMsg').textContent = '';
  if (m.sfx && m.sfx.id !== V.sfx) { V.sfx = m.sfx.id; playSound(m.sfx.kind, m.sfx.i); }
  countdown($('viewTime'), m.time && {...m.time, end: at + m.left});
  const {n, left, ...rest} = m, same = JSON.stringify(rest);
  if (same !== V.last) { V.last = same; update(m); }
  drawSound();
}
// Läuft gerade eine Auslosung, wartet der neue Stand, bis sie zu Ende ist
function update(m) {
  const v = V;
  V.m = m;
  if (V.stop && (!m.quiz || m.quiz.phase !== 'board' || (!m.roll && !m.players.some(p => p.ch)))) { V.stop(); V.stop = null; } // der Host hat sie abgebrochen
  if (m.roll && m.roll.id !== V.roll) {
    if (V.stop) V.stop();
    V.roll = m.roll.id;
    V.stop = spin(m.roll.names, m.roll.to, p => { if (V === v) { V.now = p; draw(V.m); } }, () => { if (V === v) { V.stop = null; draw(V.m); } });
  }
  if (!V.stop) draw(m);
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  e.className = cls; e.textContent = text;
  return e;
}
function draw(m) {
  const z = m.quiz, asking = !!z && (z.phase === 'question' || z.phase === 'solved');
  $('viewBoard').hidden = !z || z.phase !== 'board';
  $('viewQuestion').hidden = !asking;
  const end = !!z && z.phase === 'end', roll = V.stop || m.roll ? V.now : null; // roll: Name, auf dem die Auslosung steht
  const lobby = !!z && z.phase === 'lobby';
  $('viewPlain').hidden = !!z && !lobby;
  $('viewPodium').hidden = !end; $('viewSum').hidden = !end;
  $('viewInvite').hidden = !lobby && (!!z || m.players.length > 0); // Warteraum: groß zum Mitspielen einladen
  drawStats($('viewStats'), end ? m.stats : null);
  watchDouble(V, z && z.phase === 'board' ? z.fac : 0);
  if (end) drawPodium($('viewPodium'), m.players);
  if (end && !V.party) confetti();
  if (!end && V.party) stopConfetti();
  V.party = end;
  $('viewDouble').hidden = !z || z.phase !== 'board' || z.fac === 1;
  if (z && z.phase === 'board') drawBoard($('viewBoard'), z);
  if (asking) {
    $('vqTag').textContent = `${z.cats[z.sel.c]}, ${z.sel.val} Punkte`;
    $('vqTag').className = `c${z.sel.c}`;
    $('vqText').textContent = z.f;
    $('vqText').className = z.f.length > 220 ? 'xlong' : z.f.length > 100 ? 'long' : '';
    $('vqAnswer').hidden = z.phase !== 'solved';
    $('vqAnswer').textContent = z.a;
  }
  // Zeile für den Buzzer
  const solved = asking && z.phase === 'solved', chooser = roll || m.players.find(p => p.ch);
  $('viewBuzz').className = m.cur || (z && z.phase === 'board' && chooser) ? 'hit' : solved && z.result ? 'good' : '';
  paint($('viewBuzz'), m.cur ? m.cc : z && z.phase === 'board' && chooser ? chooser.col : null);
  $('viewBuzz').textContent = m.cur || (solved ? (z.result ? `${z.result.name} +${z.result.val}` : 'Niemand wusste es')
    : asking ? (m.open ? (m.again ? 'Neu buzzern!' : 'Buzzer frei') : 'Gleich geht’s los')
    : z && z.phase === 'board' ? (roll ? roll.name : chooser ? `${chooser.name} wählt aus` : 'Wer fängt an?') : '');
  $('viewBuzz').hidden = !$('viewBuzz').textContent;
  if (!$('viewPlain').hidden) {
    $('viewPlain').className = $('viewInvite').hidden ? '' : 'small';
    $('viewPlain').textContent = m.cur ? '' : !m.players.length ? 'Warte auf Mitspieler' : lobby ? 'Gleich geht’s los!' : m.open ? (m.again ? 'Neu buzzern!' : 'Bereit!') : 'Gesperrt';
  }
  $('viewPlayers').replaceChildren(...(end ? [...m.players].sort((a, b) => b.total - a.total) : m.players).map(p => {
    const d = el('div', [p.cur ? 'cur' : '', (roll ? roll.name === p.name && roll.col === p.col : p.ch) ? 'ch' : '', p.on ? '' : 'off', p.out ? 'out' : '', `p${p.col}`].join(' '), '');
    d.append(el('b', '', p.name), el('span', '', end ? p.total : p.score)); // nach der Runde zählt der Gesamtstand
    if (z) d.append(el('small', '', end ? winsText(p.wins) : `Gesamt ${p.total}, ${winsText(p.wins)}`));
    if (p.who) d.append(el('small', 'who', p.who.join(', ')));
    return d;
  }));
}
function quit(msg) {
  const link = V && V.link;
  toHost({t: 'bye'});
  if (V && V.stop) V.stop();
  V = null; stayAwake(false); stopConfetti(); stopDouble(); countdown($('viewTime'), null); store.del('view2');
  if (link) link.close();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('homeMsg').textContent = msg || '';
  show('home');
}

// Wird einmal von main.js aufgerufen
export function initAnzeige() {
  // Browser erlauben Ton erst nach einem Tippen oder Tastendruck. Danach dem Host gleich Bescheid geben.
  const wake = () => { if (V && !audioReady()) { unlockAudio(); setTimeout(() => { if (V) { drawSound(); toHost(watchMsg()); } }, 300); } };
  document.addEventListener('click', wake);
  document.addEventListener('keydown', wake);
  twoTap($('viewLeave'), 'Wirklich? Nochmal tippen', () => quit());
  $('viewFull').hidden = !document.documentElement.requestFullscreen;
  $('viewFull').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {});
  };
  const retry = wait => { if (V && !$('view').hidden && !linked() && now() - V.tried > wait) connect(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) retry(4000); });
  addEventListener('online', () => retry(4000));
  setInterval(() => {
    if (!V) return;
    toHost(watchMsg()); drawSound(); // Lebenszeichen, der Host schickt dann den Stand
    if ($('view').hidden) {
      if (noGame(V.link) || now() - V.tried > PATIENCE + 5000) quit(V.link && V.link.up ? 'Kein Spiel mit diesem Code gefunden. Prüfe den Code.' : 'Keine Verbindung zum Vermittlungsserver. Prüfe das Internet.');
    } else if (!linked()) { $('viewMsg').textContent = 'Verbindung weg, verbinde neu …'; retry(PATIENCE); }
  }, 2000);
}
