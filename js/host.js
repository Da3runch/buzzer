// Host: Spielregeln, Reihenfolge, Punkte und Anzeige auf dem Host-Handy
import {DEAD, PATIENCE, now, rnd, secrets, openLink} from './verbindung.js?v=4';
import {$, store, show, stayAwake, twoTap} from './main.js?v=4';
import {drawBoard, newQuiz, total, factor, question, catName, publicQuiz, VALUES, filled} from './quiz.js?v=4';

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
function unlockAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume().catch(() => {}); } catch {}
}

// questions: Fragensammlung für ein neues Quiz, ohne sie läuft der reine Buzzer-Modus
export function startHost(saved, questions) {
  H = {
    code: saved ? saved.code : rnd(10), link: null, echo: 0, round: saved ? saved.round : 1,
    players: new Map((saved ? saved.players : []).map(p => [p.id, {...p, conn: null, seen: 0, rtt: Infinity, offset: 0}])),
    key: saved ? saved.key + 1 : 1,  // zählt jede Freigabe der Buzzer
    open: saved ? saved.open : false, // ist die Frage freigegeben?
    out: [], order: [], pending: [], timer: 0,
    views: new Map(), // verbundene Anzeigen
    pings: 0, sentAt: 0, sendTimer: 0, board: '', boardAt: 0, // offene Messungen, letzter Versand der Stände
    quiz: saved ? saved.quiz || null : questions ? newQuiz(questions) : null, hist: []
  };
  if (H.quiz) H.quiz.chooser = H.players.get(H.quiz.chooser) || null;
  if (saved) H.out = saved.out.map(id => H.players.get(id)).filter(Boolean);
  stayAwake(true);
  $('invite').hidden = false;
  show('host'); drawInvite(); openHost(); render();
}
function saveHost() {
  store.set('host2', {code: H.code, round: H.round, key: H.key, open: H.open, out: H.out.map(p => p.id),
    quiz: H.quiz && {...H.quiz, chooser: H.quiz.chooser && H.quiz.chooser.id}, players: [...H.players.values()].map(({id, name, score}) => ({id, name, score}))});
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
      p = [...H.players.values()].find(x => !x.conn && x.name.toLowerCase() === name.toLowerCase()) || {score: 0};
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
  const s = H.hist.pop();
  if (!s) return;
  const here = p => [...H.players.values()].includes(p);
  Object.assign(H.quiz, s.quiz);
  if (H.quiz.chooser && !here(H.quiz.chooser)) H.quiz.chooser = null;
  for (const [p, score] of s.scores) p.score = score;
  H.out = s.out.filter(here); H.round = s.round;
  release(s.order.filter(b => here(b.p)));
}
function pick(c, r) {
  const z = H.quiz;
  if (z.phase !== 'board' || z.done.includes(c * 5 + r) || !filled(z.cats[c].q[r])) return;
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
function answer(right) {
  const c = current(), z = H.quiz;
  if (!c) return;
  if (z) { remember(); c.p.score += right ? z.sel.val : -z.sel.val; }
  else if (right) c.p.score++;
  if (!right) { H.out.push(c.p); release(); }
  else if (z) finish(c.p);
  else newRound();
}
function renderQuiz() {
  const z = H.quiz, phase = z ? z.phase : '';
  $('quizCard').hidden = !z || phase === 'end';
  $('answerRow').hidden = !!z && phase !== 'question';
  $('solve').hidden = phase !== 'question';
  $('toBoard').hidden = phase !== 'solved';
  $('undo').hidden = !z; $('undo').disabled = !H.hist.length;
  $('roundRow').hidden = !!z;
  $('host').classList.toggle('quiz', !!z);
  if (!z) return;
  const all = total(z), cur = current(), q = question(z);
  $('roundLine').textContent = `Frage ${Math.min(all, z.done.length + (phase === 'solved' || phase === 'end' ? 0 : 1))} von ${all}`;
  $('hostPick').hidden = phase !== 'board'; $('hostQuestion').hidden = !q;
  if (phase === 'board') {
    const ps = [...H.players.values()], sig = JSON.stringify(ps.map(p => [p.id, p.name]));
    if ($('chooser').dataset.sig !== sig) { // nur bei Änderungen neu füllen, sonst schließt sich die Auswahl
      $('chooser').dataset.sig = sig;
      $('chooser').replaceChildren(new Option('Noch offen', ''), ...ps.map(p => new Option(p.name, p.id)));
    }
    $('chooser').value = z.chooser ? z.chooser.id : '';
    $('hostDouble').hidden = factor(z) === 1;
    drawBoard($('hostBoard'), publicQuiz(z), pick);
  }
  if (q) {
    $('hqTag').textContent = `${catName(z, z.sel.c)}, ${z.sel.val} Punkte`; $('hqTag').className = `c${z.sel.c}`;
    $('hqText').textContent = q.f; $('hqAnswer').textContent = q.a;
  }
  if (cur) return;
  const ps = [...H.players.values()], best = Math.max(...ps.map(p => p.score));
  const [first, sub] = phase === 'board' ? (z.chooser ? [z.chooser.name, 'wählt ein Feld aus'] : ['Wer fängt an?', 'Lege unten fest, wer auswählt'])
    : phase === 'solved' ? (z.result ? [z.result.name, `richtig, +${z.result.val} Punkte`] : ['Aufgelöst', 'Niemand wusste es'])
    : phase === 'end' ? [ps.filter(p => p.score === best).map(p => p.name).join(' und ') || 'Ende', !ps.length ? '' : ps.filter(p => p.score === best).length > 1 ? 'haben gewonnen' : 'hat gewonnen'] : [];
  if (first) { $('first').textContent = first; $('sub').textContent = sub; }
  else if ($('sub').textContent === 'Starte eine neue Runde') $('sub').textContent = 'Tippe auf „Auflösen“';
}
function sendBoard() {
  if (!H.views.size || !H.link) return;
  const cur = current();
  const board = {t: 'board', open: isOpen(), cur: cur ? cur.p.name : '', out: H.out.map(p => p.name),
    players: [...H.players.values()].map(p => ({name: p.name, score: p.score, on: !!p.conn, ch: !!H.quiz && H.quiz.phase === 'board' && H.quiz.chooser === p})),
    quiz: H.quiz && publicQuiz(H.quiz)}, same = JSON.stringify(board);
  if (same === H.board && now() - H.boardAt < 1500) return; // unverändert: nur ab und zu wiederholen
  H.board = same; H.boardAt = now();
  H.link.send('d', board);
}

function item(text, info, cls) {
  const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span');
  b.textContent = text; s.textContent = info; li.className = cls; li.append(b, s);
  return li;
}
function render() {
  const cur = current(), ps = [...H.players.values()], online = ps.filter(p => p.conn).length;
  const left = ps.some(p => p.conn && !H.out.includes(p)); // darf noch jemand buzzern?
  $('roundLine').textContent = `Runde ${H.round}`;
  $('stage').className = cur ? 'hit' : '';
  $('first').textContent = cur ? cur.p.name : online ? (!left ? 'Alle falsch' : H.open ? 'Bereit' : 'Gesperrt') : 'Warte auf Mitspieler';
  $('sub').textContent = cur ? 'hat zuerst gebuzzert'
    : online && !left ? 'Starte eine neue Runde' : online && !H.open ? 'Gib die Frage frei, sobald gebuzzert werden darf'
    : H.out.length ? 'Falsch! Die anderen können neu buzzern' : online ? 'Noch niemand hat gebuzzert' : '';
  $('open').setAttribute('aria-checked', H.open);
  $('right').disabled = $('wrong').disabled = !cur;
  $('orderCard').hidden = !H.order.length && !H.out.length;
  const t0 = H.order.length ? Math.min(...H.order.map(b => b.time)) : 0;
  $('order').replaceChildren(...H.out.map(p => item(p.name, 'falsch', 'wrong')), ...H.order.map((b, i) =>
    item(`${i + 1}. ${b.p.name}`, b.time === t0 ? '' : `+${((b.time - t0) / 1000).toFixed(2).replace('.', ',')} s`, '')));
  $('players').replaceChildren(...ps.sort((a, b) => b.score - a.score).map(p => {
    const li = item(p.name + (p.conn ? '' : ' (getrennt)'), `${p.score} ${p.score === 1 ? 'Punkt' : 'Punkte'}`, p.conn ? '' : 'off');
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
  const cur = current(), to = {};
  for (const p of H.players.values()) if (p.conn) {
    const i = H.order.findIndex(b => b.p === p);
    to[p.conn.id] = {score: p.score, s: H.out.includes(p) ? 'wrong' : i < 0 ? 'free' : i ? 'wait' : 'turn', pos: i + 1};
  }
  // Eine Nachricht für alle, jedes Handy sucht sich seinen Eintrag heraus
  if (Object.keys(to).length) sendAll({t: 'state', key: H.key, cur: cur ? cur.p.name : '', again: H.out.length > 0, open: isOpen(), to});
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

  $('inviteBtn').onclick = () => { $('invite').hidden = !$('invite').hidden; };
  $('right').onclick = () => answer(true);
  $('wrong').onclick = () => answer(false);
  $('solve').onclick = () => { remember(); finish(null); };
  $('toBoard').onclick = toBoard;
  $('undo').onclick = undo;
  $('chooser').onchange = e => { remember(); H.quiz.chooser = H.players.get(e.target.value) || null; saveHost(); render(); };
  $('next').onclick = newRound;
  $('reset').onclick = resetQuestion;
  $('open').onclick = () => { H.open = !H.open; saveHost(); render(); };
  twoTap($('resetGame'), 'Alle Punkte löschen? Nochmal tippen', () => {
    for (const p of H.players.values()) p.score = 0;
    if (H.quiz) { H.quiz = newQuiz(H.quiz); H.hist = []; }
    H.round = 0; newRound(); scrollTo(0, 0);
  });
  twoTap($('endBtn'), 'Wirklich beenden? Nochmal tippen', () => {
    sendAll({t: 'end'});
    const link = H.link;
    if (link) setTimeout(() => { link.send('all', {t: 'end'}); link.close(); }, 700); // zur Sicherheit zweimal
    clearTimeout(H.timer); H = null; stayAwake(false); store.del('host2');
    show('home');
  });
}
