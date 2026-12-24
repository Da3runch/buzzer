// Host: Spielregeln, Reihenfolge, Punkte und Anzeige auf dem Host-Handy
import {DEAD, PATIENCE, now, rnd, secrets, openLink} from './verbindung.js?v=9';
import {$, store, show, stayAwake, twoTap} from './main.js?v=9';
import {openEditor} from './editor.js?v=9';
import {drawBoard, newQuiz, total, factor, question, catName, publicQuiz, VALUES, filled, readFile, countFilled, loadQuestions, saveQuestions, newLobby, between} from './quiz.js?v=9';
import {paint, freeColor, spin, ranking, winsText, drawPodium, confetti, stopConfetti, watchDouble, stopDouble} from './effekte.js?v=9';

const SETTLE = 600;                          // ms warten, bis die Reihenfolge feststeht (einzelne Signale brauchen bis zu 0,5 s)
// Die Vermittlungsserver bremsen aus, wer mehr als etwa 10 Nachrichten pro Sekunde schickt. Der Host fasst deshalb zusammen.
const GAP = 250;                             // ms Mindestabstand zwischen zwei Ständen
let H = null, audio = null;

function beep() {
  if (!audio) return;
  audio.resume().catch(() => {});
  const t = audio.currentTime, g = audio.createGain();
  g.connect(audio.destination);
  g.gain.setValueAtTime(.35, t); g.gain.exponentialRampToValueAtTime(.001, t + .7);
  for (const f of [220, 277]) {
    const o = audio.createOscillator();
    o.type = 'square'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + .7);
  }
}
function fanfare() { // aufsteigende Töne, wenn sich die Punkte verdoppeln
  if (!audio) return;
  audio.resume().catch(() => {});
  [523, 659, 784, 1047].forEach((f, i) => {
    const t = audio.currentTime + i * .11, len = i === 3 ? .5 : .12, o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = f; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(.16, t); g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.start(t); o.stop(t + len);
  });
}
function unlockAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume().catch(() => {}); } catch {}
}

// quiz: Quiz-Sitzung, sie beginnt ohne Fragen im Warteraum. Sonst läuft der reine Buzzer-Modus.
export function startHost(saved, quiz) {
  H = {
    code: saved ? saved.code : rnd(10), link: null, echo: 0, round: saved ? saved.round : 1,
    players: new Map((saved ? saved.players : []).map(p => [p.id, {...p, conn: null, seen: 0, rtt: Infinity, offset: 0}])),
    key: saved ? saved.key + 1 : 1,  // zählt jede Freigabe der Buzzer
    open: saved ? saved.open : false, // ist die Frage freigegeben?
    out: [], order: [], pending: [], timer: 0,
    views: new Map(), // verbundene Anzeigen
    pings: 0, sentAt: 0, sendTimer: 0, board: '', boardAt: 0, // offene Messungen, letzter Versand der Stände
    quiz: saved ? saved.quiz || null : quiz ? newLobby() : null, hist: [],
    roll: null, party: false // laufende Zufallsauswahl, Siegerehrung schon gezeigt?
  };
  for (const p of H.players.values()) { p.total = p.total || 0; p.wins = p.wins || 0; }
  for (const p of H.players.values()) if (!Number.isInteger(p.col)) p.col = freeColor(H.players.values());
  hideFileMsg();
  if (H.quiz) H.quiz.chooser = H.players.get(H.quiz.chooser) || null;
  if (saved) H.out = saved.out.map(id => H.players.get(id)).filter(Boolean);
  stayAwake(true);
  $('invite').hidden = false;
  show('host'); drawInvite(); openHost(); render();
}
function saveHost() {
  store.set('host2', {code: H.code, round: H.round, key: H.key, open: H.open, out: H.out.map(p => p.id),
    quiz: H.quiz && {...H.quiz, chooser: H.quiz.chooser && H.quiz.chooser.id}, players: [...H.players.values()].map(({id, name, score, col, total, wins}) => ({id, name, score, col, total, wins}))});
}
function drawInvite() {
  $('hostCode').textContent = H.code.slice(0, 5) + '-' + H.code.slice(5);
  const q = qrcode(0, 'M');
  q.addData(location.href.split('#')[0] + '#' + H.code); q.make();
  $('qr').innerHTML = q.createSvgTag({cellSize: 6, margin: 12, scalable: true});
}
const send = (conn, msg) => { if (conn && H && H.link) H.link.send('c/' + conn.id, msg); };
const sendAll = msg => { if (H && H.link) H.link.send('all', msg); };
async function openHost() {
  const h = H;
  $('hostMsg').textContent = 'Verbinde …';
  const sec = await secrets(h.code);
  if (H !== h) return;
  if (h.link) h.link.close();
  h.echo = now();
  const link = h.link = openLink(sec, ['h', 'all'], {
    up() { if (H === h && h.link === link) { h.echo = now(); $('hostMsg').textContent = ''; saveHost(); sendAll({t: 'hello'}); } },
    down() { if (H === h && h.link === link) $('hostMsg').textContent = 'Verbindung weg, verbinde neu …'; },
    msg(m, at) { if (H === h && h.link === link) hostReceive(m, at); }
  });
}
function hostReceive(m, at) {
  if (m.t === 'ping' || m.t === 'hello') { H.echo = at; return; } // eigenes Echo: Leitung steht
  if (typeof m.f !== 'string') return;
  if (m.t === 'watch') {
    if (!H.views.has(m.f)) H.board = ''; // neue Anzeige: Stand sofort schicken
    H.views.set(m.f, at); sendStates(); return;
  }
  if (m.t === 'join') {
    const id = String(m.id).slice(0, 40), name = String(m.name).trim().slice(0, 20) || 'Ohne Namen';
    let p = H.players.get(id);
    if (p && m.n <= p.n) return;
    if (!p) {
      // Getrennter Spieler gleichen Namens: Punkte behalten, neues Gerät übernehmen
      p = [...H.players.values()].find(x => !x.conn && x.name.toLowerCase() === name.toLowerCase()) || {score: 0, total: 0, wins: 0, col: freeColor(H.players.values())};
      H.players.delete(p.id); p.id = id; H.players.set(id, p);
    }
    p.n = m.n; p.seen = at;
    if (!p.conn || p.conn.id !== m.f) {
      const conn = {id: m.f};
      Object.assign(p, {name, conn, rtt: Infinity, offset: 0});
      if (!H.pings) setTimeout(measure, 0);
      H.pings = 10; // Uhrenabgleich: viele kurze Messungen gleich nach dem Beitritt
      saveHost();
    }
    render();
    return;
  }
  const p = [...H.players.values()].find(x => x.conn && x.conn.id === m.f);
  if (!p) { if (m.t === 'bye') H.views.delete(m.f); else send({id: m.f}, {t: 'hello'}); return; } // unbekannt: bitte neu anmelden
  if (m.n <= p.n) return;
  p.n = m.n; p.seen = at;
  if (m.t === 'bye') { p.conn = null; render(); }
  if (m.t === 'pong' && Number.isFinite(m.h) && Number.isFinite(m.c)) {
    // Uhrenabgleich: die Messung mit der kürzesten Laufzeit ist die genaueste
    const rtt = at - m.h, offset = m.h + rtt / 2 - m.c;
    if (rtt >= 0 && (rtt <= p.rtt || Math.abs(offset - p.offset) > (rtt + p.rtt) / 2 + 5)) { p.rtt = rtt; p.offset = offset; }
    else p.rtt += .5; // alte Messungen langsam entwerten
  }
  if (m.t === 'buzz' && isOpen() && m.k === H.key && !H.out.includes(p)) {
    if ([...H.order, ...H.pending].some(b => b.p === p)) return;
    H.pending.push({p, at, c: m.c, time: at});
    if (!H.timer) H.timer = setTimeout(settle, SETTLE);
  }
}
function measure() { // eine Messung geht an alle zugleich
  if (!H || !H.pings) return;
  H.pings--; sendAll({t: 'ping', h: now()});
  if (H.pings) setTimeout(measure, 300);
}
const current = () => H.order[0];
// Im Quiz darf nur während einer Frage gebuzzert werden
const isOpen = () => H.open && (!H.quiz || H.quiz.phase === 'question');
function settle() {
  H.timer = 0;
  // Druckzeit erst jetzt umrechnen, dann zählen auch die neuesten Messungen des Uhrenabgleichs
  for (const b of H.pending) if (b.p.rtt < Infinity && Number.isFinite(b.c)) b.time = Math.min(b.at, Math.max(b.at - 1000, b.c + b.p.offset));
  // Wer schon dran ist, bleibt stehen; dahinter wird nach Druckzeit sortiert.
  const cur = current(), fixed = cur ? 1 : 0;
  const rest = [...H.order.slice(fixed), ...H.pending].sort((a, b) => a.time - b.time);
  H.order = [...H.order.slice(0, fixed), ...rest];
  H.pending = [];
  if (!cur) { beep(); $('invite').hidden = true; }
  render();
}
function release(order = []) { // Buzzer neu freigeben
  clearTimeout(H.timer);
  H.key++; H.order = order; H.pending = []; H.timer = 0;
  saveHost(); render();
}
function resetQuestion() { H.out = []; release(); }             // gleiche Runde, alle dürfen wieder
function newRound() { H.round++; resetQuestion(); }              // Freigabe-Schalter bleibt, wie er ist

/* ---------- Quiz ---------- */
// Stand vor jedem Schritt merken, für "Rückgängig"
function remember() {
  const {done, sel, phase, chooser, result} = H.quiz;
  H.hist.push({quiz: {done: [...done], sel, phase, chooser, result}, scores: [...H.players.values()].map(p => [p, p.score]),
    out: [...H.out], order: [...H.order], round: H.round});
  if (H.hist.length > 60) H.hist.shift();
}
function undo() {
  stopRoll();
  const s = H.hist.pop();
  if (!s) return;
  const here = p => [...H.players.values()].includes(p);
  Object.assign(H.quiz, s.quiz); H.quiz.counted = false;
  if (H.quiz.chooser && !here(H.quiz.chooser)) H.quiz.chooser = null;
  for (const [p, score] of s.scores) p.score = score;
  H.out = s.out.filter(here); H.round = s.round;
  release(s.order.filter(b => here(b.p)));
}
function pick(c, r) {
  const z = H.quiz;
  if (H.roll || z.phase !== 'board' || z.done.includes(c * 5 + r) || !filled(z.cats[c].q[r])) return;
  remember();
  z.sel = {c, r, val: VALUES[r] * factor(z)}; z.phase = 'question'; z.result = null;
  H.out = []; H.round++; $('invite').hidden = true;
  release(); scrollTo(0, 0);
}
function finish(winner) { // Frage auflösen, mit oder ohne Gewinner
  const z = H.quiz;
  z.done.push(z.sel.c * 5 + z.sel.r); z.phase = 'solved';
  z.result = winner ? {name: winner.name, val: z.sel.val} : null;
  if (winner) z.chooser = winner; // weiß es niemand, wählt dieselbe Person nochmal
  H.out = []; release();
}
function toBoard() {
  const z = H.quiz;
  remember();
  z.phase = z.done.length >= total(z) ? 'end' : 'board'; z.sel = null;
  release();
}
// Zufällig unter den verbundenen Mitspielern auslosen, wer auswählt. Anzeige und Host zeigen dieselbe Auslosung.
function rollChooser() {
  const ps = [...H.players.values()].filter(p => p.conn), h = H;
  if (H.roll || !ps.length) return;
  const to = crypto.getRandomValues(new Uint32Array(1))[0] % ps.length;
  H.roll = {id: rnd(6), now: ps[to], to, names: ps.map(p => ({name: p.name, col: p.col})), stop: null};
  H.roll.stop = spin(ps, to, p => { if (H === h && H.roll) { H.roll.now = p; renderQuiz(); } }, () => {
    if (H !== h || !H.roll) return;
    H.roll = null; remember();
    H.quiz.chooser = [...H.players.values()].includes(ps[to]) ? ps[to] : null; // inzwischen entfernt?
    saveHost(); render();
  });
  render();
}
function stopRoll() { if (H && H.roll) { H.roll.stop(); H.roll = null; } }

/* ---------- Gesamtstand der Sitzung ----------
   p.score sind die Punkte der Runde, p.total und p.wins die abgeschlossenen Runden davor.
   Die aktuelle Runde kommt erst beim Start der nächsten fest dazu, so bleibt "Rückgängig" einfach.
   quiz.counted: diese Runde zählt nicht mehr mit (Gesamtstand wurde nach ihrem Ende zurückgesetzt). */
function wonRound(p) { // haben alle 0 Punkte, hat niemand gewonnen
  const scores = [...H.players.values()].map(x => x.score);
  return H.quiz.phase === 'end' && scores.some(Boolean) && p.score === Math.max(...scores);
}
function session(p) {
  const z = H.quiz;
  if (z.phase === 'lobby' || z.counted) return {total: p.total, wins: p.wins};
  return {total: p.total + p.score, wins: p.wins + (wonRound(p) ? 1 : 0)};
}
function resetSession() {
  for (const p of H.players.values()) p.total = p.wins = 0;
  if (H.quiz.phase === 'end') H.quiz.counted = true;
  saveHost(); render();
}
function restartRound() { // gleiche Fragen von vorn, der Gesamtstand davor bleibt
  stopRoll();
  for (const p of H.players.values()) p.score = 0;
  H.quiz = newQuiz(H.quiz); H.hist = []; H.round = 0;
  newRound(); scrollTo(0, 0);
}

/* ---------- Neue Fragen in derselben Sitzung ---------- */
function hideFileMsg() { $('fileMsg').hidden = true; }
function editInGame() {
  stopConfetti();
  const h = H;
  hideFileMsg();
  openEditor(() => { if (H === h) { show('host'); render(); } });
}
async function loadNew(file) {
  const h = H;
  hideFileMsg();
  let data = null;
  try { data = await readFile(file); } catch {}
  if (H !== h || !H || !H.quiz) return;
  if (data && countFilled(data)) saveQuestions(data);
  else {
    $('fileMsg').textContent = (data ? 'In dieser Datei ist keine fertige Frage.' : 'Das ist keine gültige Fragendatei.') + ' Es wurde nichts geändert.';
    $('fileMsg').hidden = false;
  }
  render();
}
function startNew() {
  const data = loadQuestions();
  if (!H.quiz || !between(H.quiz) || !countFilled(data)) return;
  const sums = [...H.players.values()].map(p => [p, session(p)]); // erst alle ausrechnen, dann ändern
  for (const [p, s] of sums) { Object.assign(p, s); p.score = 0; }
  H.quiz = newQuiz(data); H.hist = []; H.round = 0;
  hideFileMsg(); newRound(); scrollTo(0, 0);
}
function stopRound() { // direkt zur Siegerehrung, "Rückgängig" führt zurück
  stopRoll(); remember();
  H.quiz.phase = 'end'; H.quiz.sel = null; H.out = [];
  release(); scrollTo(0, 0);
}
function renderPrep() {
  const data = loadQuestions(), n = countFilled(data), names = data.cats.map(c => c.name.trim()).filter(Boolean).join(', ');
  $('prepInfo').textContent = !n ? 'Es gibt noch keine Fragen. Schreibe welche oder lade eine Datei.'
    : `${n} von 25 Fragen fertig${names ? ': ' + names : ''}.` + (n < 25 ? ' Die anderen Felder bleiben leer.' : '')
      + (H.quiz.phase === 'end' && JSON.stringify(data.cats) === JSON.stringify(H.quiz.cats) ? ' Diese Fragen habt ihr gerade gespielt.' : '');
  $('startRound').disabled = !n;
}
function answer(right) {
  const c = current(), z = H.quiz;
  if (!c) return;
  if (z) { remember(); c.p.score += right ? z.sel.val : -z.sel.val; }
  else if (right) c.p.score++;
  if (!right) { H.out.push(c.p); release(); }
  else if (z) finish(c.p);
  else newRound();
}
const boardFactor = () => H.quiz && H.quiz.phase === 'board' ? factor(H.quiz) : 0;
function renderQuiz() {
  const z = H.quiz, phase = z ? z.phase : '';
  const end = phase === 'end';
  const pause = !!z && between(z); // vor der ersten und nach jeder Runde
  $('quizCard').hidden = !z || pause;
  $('stage').hidden = end; $('open').hidden = pause || phase === 'solved'; $('startRound').hidden = !pause;
  $('hostPodium').hidden = !end;
  $('host').dataset.phase = phase || 'plain'; // für die Reihenfolge der Karten in style.css
  $('prepCard').hidden = !pause; $('stopRound').hidden = $('restartRound').hidden = !z || pause;
  $('resetSession').hidden = !z || phase === 'lobby'; $('resetGame').hidden = !!z;
  $('playersHead').textContent = end ? 'Gesamtstand' : 'Mitspieler';
  if (pause) renderPrep(); else hideFileMsg();
  if (end) drawPodium($('hostPodium'), [...H.players.values()]);
  if (end && !H.party) confetti();
  if (!end && H.party) stopConfetti();
  H.party = end;
  if (watchDouble(H, boardFactor())) fanfare();
  $('answerRow').hidden = !!z && phase !== 'question';
  $('solve').hidden = phase !== 'question';
  $('toBoard').hidden = phase !== 'solved';
  $('undo').hidden = !z || phase === 'lobby'; $('undo').disabled = !H.hist.length || !!H.roll;
  $('roundRow').hidden = !!z;
  $('host').classList.toggle('quiz', !!z);
  if (!z) return;
  const all = total(z), cur = current(), q = question(z);
  $('roundLine').textContent = phase === 'lobby' ? 'Warteraum' : end ? 'Siegerehrung' : `Frage ${Math.min(all, z.done.length + (phase === 'solved' || phase === 'end' ? 0 : 1))} von ${all}`;
  $('hostPick').hidden = phase !== 'board'; $('hostQuestion').hidden = !q;
  if (phase === 'board') {
    const ps = [...H.players.values()], sig = JSON.stringify(ps.map(p => [p.id, p.name]));
    if ($('chooser').dataset.sig !== sig) { // nur bei Änderungen neu füllen, sonst schließt sich die Auswahl
      $('chooser').dataset.sig = sig;
      $('chooser').replaceChildren(new Option('Noch offen', ''), ...ps.map(p => new Option(p.name, p.id)));
    }
    $('chooser').value = z.chooser ? z.chooser.id : '';
    $('chooser').disabled = !!H.roll; $('random').disabled = !!H.roll || !ps.some(p => p.conn);
    $('hostDouble').hidden = factor(z) === 1;
    drawBoard($('hostBoard'), publicQuiz(z), pick);
  }
  if (q) {
    $('hqTag').textContent = `${catName(z, z.sel.c)}, ${z.sel.val} Punkte`; $('hqTag').className = `c${z.sel.c}`;
    $('hqText').textContent = q.f; $('hqAnswer').textContent = q.a;
  }
  if (cur) return;
  const here = [...H.players.values()].filter(p => p.conn).length;
  const [first, sub] = phase === 'lobby' ? (here ? [`${here} Mitspieler`, 'Starte die Runde, wenn alle da sind'] : ['Warte auf Mitspieler', ''])
    : phase === 'board' ? (H.roll ? [H.roll.now.name, 'Wer fängt an?'] : z.chooser ? [z.chooser.name, 'wählt ein Feld aus'] : ['Wer fängt an?', 'Lege unten fest, wer auswählt'])
    : phase === 'solved' ? (z.result ? [z.result.name, `richtig, +${z.result.val} Punkte`] : ['Aufgelöst', 'Niemand wusste es']) : [];
  $('stage').classList.toggle('hit', !!H.roll);
  paint($('stage'), phase === 'board' ? (H.roll ? H.roll.now : z.chooser || {}).col : null);
  if (first) { $('first').textContent = first; $('sub').textContent = sub; }
  else if ($('sub').textContent === 'Starte eine neue Runde') $('sub').textContent = 'Tippe auf „Auflösen“';
}
function sendBoard() {
  if (!H.views.size || !H.link) return;
  const cur = current();
  const board = {t: 'board', open: isOpen(), cur: cur ? cur.p.name : '', cc: cur ? cur.p.col : null, out: H.out.map(p => p.name),
    players: [...H.players.values()].map(p => ({name: p.name, score: p.score, col: p.col, on: !!p.conn, ...(H.quiz && session(p)), ch: !!H.quiz && H.quiz.phase === 'board' && H.quiz.chooser === p})),
    roll: H.roll && {id: H.roll.id, to: H.roll.to, names: H.roll.names}, quiz: H.quiz && publicQuiz(H.quiz)}, same = JSON.stringify(board);
  if (same === H.board && now() - H.boardAt < 1500) return; // unverändert: nur ab und zu wiederholen
  H.board = same; H.boardAt = now();
  H.link.send('d', board);
}

function item(text, info, cls, col) {
  const li = document.createElement('li'), dot = document.createElement('i'), b = document.createElement('b'), s = document.createElement('span');
  dot.className = 'dot'; paint(dot, col);
  b.textContent = text; s.textContent = info; li.className = cls; li.append(dot, b, s);
  return li;
}
function render() {
  const cur = current(), ps = [...H.players.values()], online = ps.filter(p => p.conn).length;
  const left = ps.some(p => p.conn && !H.out.includes(p)); // darf noch jemand buzzern?
  $('roundLine').textContent = `Runde ${H.round}`;
  $('stage').className = cur ? 'hit' : ''; paint($('stage'), cur && cur.p.col);
  $('first').textContent = cur ? cur.p.name : online ? (!left ? 'Alle falsch' : H.open ? 'Bereit' : 'Gesperrt') : 'Warte auf Mitspieler';
  $('sub').textContent = cur ? 'hat zuerst gebuzzert'
    : online && !left ? 'Starte eine neue Runde' : online && !H.open ? 'Gib die Frage frei, sobald gebuzzert werden darf'
    : H.out.length ? 'Falsch! Die anderen können neu buzzern' : online ? 'Noch niemand hat gebuzzert' : '';
  $('open').setAttribute('aria-checked', H.open);
  $('right').disabled = $('wrong').disabled = !cur;
  $('orderCard').hidden = !H.order.length && !H.out.length;
  const t0 = H.order.length ? Math.min(...H.order.map(b => b.time)) : 0;
  $('order').replaceChildren(...H.out.map(p => item(p.name, 'falsch', 'wrong', p.col)), ...H.order.map((b, i) =>
    item(`${i + 1}. ${b.p.name}`, b.time === t0 ? '' : `+${((b.time - t0) / 1000).toFixed(2).replace('.', ',')} s`, '', b.p.col)));
  const sums = new Map(H.quiz ? ps.map(p => [p, session(p)]) : []), pause = !!H.quiz && between(H.quiz);
  const sortBy = p => pause ? sums.get(p).total : p.score;
  $('players').replaceChildren(...ps.sort((a, b) => sortBy(b) - sortBy(a)).map(p => {
    const li = item(p.name + (p.conn ? '' : ' (getrennt)'), `${p.score} ${p.score === 1 ? 'Punkt' : 'Punkte'}`, p.conn ? '' : 'off', p.col);
    if (H.quiz) { // zweite Zeile: Gesamtstand
      const s = sums.get(p), info = li.querySelector('span'), small = document.createElement('small');
      small.textContent = pause ? winsText(s.wins) : `Gesamt ${s.total}, ${winsText(s.wins)}`;
      if (pause) info.textContent = `${s.total} ${s.total === 1 ? 'Punkt' : 'Punkte'}`;
      info.append(small);
    }
    const x = document.createElement('button');
    x.textContent = '×'; x.setAttribute('aria-label', `${p.name} entfernen`);
    twoTap(x, '?', () => {
      send(p.conn, {t: 'kick'});
      p.conn = null;
      H.players.delete(p.id);
      H.order = H.order.filter(b => b.p !== p); H.pending = H.pending.filter(b => b.p !== p); H.out = H.out.filter(x => x !== p);
      if (H.quiz && H.quiz.chooser === p) H.quiz.chooser = null;
      saveHost(); render();
    });
    li.append(x);
    return li;
  }));
  renderQuiz();
  sendStates();
}
// Sofort senden, bei schnellen Änderungen aber höchstens alle GAP ms (dann mit dem neuesten Stand)
function sendStates() {
  if (H.sendTimer) return;
  const h = H, wait = H.sentAt + (H.pings ? 2 * GAP : GAP) - now(); // während der Messungen seltener
  if (wait > 0) { H.sendTimer = setTimeout(() => { h.sendTimer = 0; if (H === h) sendStates(); }, wait); return; }
  H.sentAt = now();
  const cur = current(), to = {}, places = H.quiz && H.quiz.phase === 'end' ? ranking([...H.players.values()]) : null;
  for (const p of H.players.values()) if (p.conn) {
    const i = H.order.findIndex(b => b.p === p);
    to[p.conn.id] = {score: p.score, col: p.col, rank: places ? places.find(x => x.id === p.id).rank : 0, of: H.players.size, ...(H.quiz && {...session(p), won: wonRound(p)}), s: H.out.includes(p) ? 'wrong' : i < 0 ? 'free' : i ? 'wait' : 'turn', pos: i + 1};
  }
  // Eine Nachricht für alle, jedes Handy sucht sich seinen Eintrag heraus
  if (Object.keys(to).length) sendAll({t: 'state', key: H.key, cur: cur ? cur.p.name : '', again: H.out.length > 0, open: isOpen(), fac: boardFactor(), to});
  sendBoard();
}
// Knöpfe und Takt, wird einmal von main.js aufgerufen
export function initHost() {
  document.addEventListener('click', () => { if (H) unlockAudio(); });
  setInterval(() => {
    if (!H) return;
    if (H.link && H.link.up && now() - H.echo > PATIENCE) return openHost(); // Leitung hängt, z. B. nach Bildschirmsperre
    let changed = false;
    for (const p of H.players.values()) if (p.conn && now() - p.seen > DEAD) { p.conn = null; changed = true; }
    for (const [id, seen] of H.views) if (now() - seen > DEAD) H.views.delete(id);
    sendAll({t: 'ping', h: now()});
    if (changed) render(); else sendStates(); // regelmäßig, falls eine Nachricht verloren ging
  }, 2000);

  const menu = $('menu'), close = fn => () => { menu.close(); fn(); }; // Menü schließen, sobald die Aktion bestätigt ist
  $('menuBtn').onclick = () => {
    $('inviteBtn').textContent = $('invite').hidden ? 'Einladen: Code anzeigen' : 'Code ausblenden';
    menu.showModal();
  };
  $('menuClose').onclick = () => menu.close();
  menu.onclick = e => { if (e.target === menu) menu.close(); }; // neben das Menü getippt
  $('inviteBtn').onclick = close(() => { $('invite').hidden = !$('invite').hidden; scrollTo(0, 0); });
  $('right').onclick = () => answer(true);
  $('wrong').onclick = () => answer(false);
  $('solve').onclick = () => { remember(); finish(null); };
  $('toBoard').onclick = toBoard;
  $('undo').onclick = undo;
  $('chooser').onchange = e => { remember(); H.quiz.chooser = H.players.get(e.target.value) || null; saveHost(); render(); };
  $('random').onclick = rollChooser;
  const file = () => $('hostFile').click();
  twoTap($('newFile'), 'Ersetzt die Fragen. Nochmal tippen', file);
  const ask = $('newFile').onclick;
  $('newFile').onclick = () => countFilled(loadQuestions()) ? ask() : file(); // ohne Rückfrage, wenn nichts verloren geht
  $('editInGame').onclick = editInGame;
  $('startRound').onclick = startNew;
  twoTap($('restartRound'), 'Punkte dieser Runde löschen? Nochmal tippen', close(restartRound));
  twoTap($('resetSession'), 'Gesamtstand löschen? Nochmal tippen', close(resetSession));
  twoTap($('stopRound'), 'Wirklich beenden? Nochmal tippen', close(stopRound));
  $('hostFile').onchange = e => { const file = e.target.files[0]; e.target.value = ''; if (file) loadNew(file); };
  $('next').onclick = newRound;
  $('reset').onclick = resetQuestion;
  $('open').onclick = () => { H.open = !H.open; saveHost(); render(); };
  twoTap($('resetGame'), 'Alle Punkte löschen? Nochmal tippen', () => {
    menu.close();
    for (const p of H.players.values()) p.score = 0;
    H.round = 0; newRound(); scrollTo(0, 0);
  });
  twoTap($('endBtn'), 'Wirklich beenden? Nochmal tippen', () => {
    menu.close();
    stopRoll(); hideFileMsg(); stopConfetti(); stopDouble();
    sendAll({t: 'end'});
    const link = H.link;
    if (link) setTimeout(() => { link.send('all', {t: 'end'}); link.close(); }, 700); // zur Sicherheit zweimal
    clearTimeout(H.timer); H = null; stayAwake(false); store.del('host2');
    show('home');
  });
}
