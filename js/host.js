// Host: Spielregeln, Reihenfolge, Punkte und Anzeige auf dem Host-Handy
import {CODE, DEAD, PATIENCE, now, rnd, secrets, openLink} from './verbindung.js?v=11';
import {$, store, show, stayAwake, twoTap} from './main.js?v=11';
import {openEditor} from './editor.js?v=11';
import {drawBoard, newQuiz, total, factor, question, catName, publicQuiz, VALUES, filled, countFilled, loadQuestions, loadFiles, chooseQuiz, fillQuizSelect, setPlayed, newLobby, between} from './quiz.js?v=11';
import {COLORS, paint, rarest, drawQr, countdown, spin, ranking, winsText, drawPodium, drawStats, confetti, stopConfetti, watchDouble, stopDouble} from './effekte.js?v=11';
import {TONES, unlockAudio, playSound} from './toene.js?v=11';

const SETTLE = 600;                          // ms warten, bis die Reihenfolge feststeht (einzelne Signale brauchen bis zu 0,5 s)
// Die Vermittlungsserver bremsen aus, wer mehr als etwa 10 Nachrichten pro Sekunde schickt. Der Host fasst deshalb zusammen.
const GAP = 250;                             // ms Mindestabstand zwischen zwei Ständen
let H = null;
const TEAMS = ['Rot', 'Blau', 'Grün', 'Lila']; // passend zu den ersten vier Spielerfarben
const noStats = () => ({first: 0, right: 0, wrong: 0, best: null}); // Statistik einer Person in dieser Runde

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
    roll: null, party: false, // laufende Zufallsauswahl, Siegerehrung schon gezeigt?
    limit: saved && Number.isInteger(saved.limit) ? saved.limit : quiz ? 10 : 0, // Antwortzeit in Sekunden, 0: aus
    time: null, openAt: 0,       // laufende Antwortzeit, Zeitpunkt der letzten Freigabe
    soundAt: loadSoundAt(), sfx: null, // welches Gerät die Töne spielt (host oder view), letzter Ton für die Anzeige
    teamN: saved ? saved.teamN || 0 : 0, // Zahl der Teams, 0: jeder für sich
    teams: saved && saved.teams || TEAMS.map((name, i) => ({id: `team${i}`, name: `Team ${name}`, col: i, score: 0, total: 0, wins: 0}))
  };
  for (const p of H.players.values()) {
    p.total = p.total || 0; p.wins = p.wins || 0; p.st = p.st || noStats();
    if (!Number.isInteger(p.col)) p.col = rarest(H.players.values(), 'col', COLORS);
    if (!Number.isInteger(p.snd)) p.snd = rarest(H.players.values(), 'snd', TONES.length);
  }
  hideFileMsg();
  if (H.quiz) H.quiz.chooser = units().find(u => u.id === H.quiz.chooser) || null;
  if (saved) H.out = saved.out.map(id => H.players.get(id)).filter(Boolean);
  stayAwake(true);
  $('invite').hidden = false;
  holdLock(H);
  show('host'); drawInvite(); openHost(); render();
}

/* ---------- Letzte Sitzung ----------
   sessionStorage übersteht nur das Neuladen. Die Kopie in localStorage übersteht auch einen geschlossenen Tab
   und lässt sich von der Startseite aus fortsetzen. */
const LAST = 'host-sitzung', KEEP = 24 * 3600 * 1000; // ms, danach wird sie nicht mehr angeboten
export function lastSession() {
  try {
    const s = JSON.parse(localStorage.getItem(LAST));
    return s && CODE.test(s.code) && Array.isArray(s.players) && Date.now() - s.at < KEEP ? s : null;
  } catch { return null; }
}
function forgetLast(code) { const s = lastSession(); if (s && s.code === code) try { localStorage.removeItem(LAST); } catch {} }
// Solange ein Tab das Spiel leitet, hält er eine Sperre. So kann kein zweiter Tab dieselbe Sitzung leiten.
const lockName = code => 'buzzer-host-' + code;
function holdLock(h) {
  if (navigator.locks) navigator.locks.request(lockName(h.code), () => new Promise(free => { if (H === h) h.unlock = free; else free(); })).catch(() => {});
}
export async function resumeLast() {
  const s = lastSession();
  if (!s) return 'Es gibt keine Sitzung zum Fortsetzen.';
  const busy = navigator.locks && (await navigator.locks.query()).held.some(l => l.name === lockName(s.code));
  if (busy) return 'Diese Sitzung läuft noch in einem anderen Tab.';
  if (!H) startHost(s);
  return '';
}
function saveHost() {
  const data = {code: H.code, round: H.round, key: H.key, open: H.open, out: H.out.map(p => p.id), limit: H.limit, teamN: H.teamN, teams: H.teams,
    quiz: H.quiz && {...H.quiz, chooser: H.quiz.chooser && H.quiz.chooser.id},
    players: [...H.players.values()].map(({id, name, score, col, total, wins, snd, team, st}) => ({id, name, score, col, total, wins, snd, team, st}))};
  store.set('host2', data);
  // Erst ab dem ersten Mitspieler, damit eine versehentlich neu geöffnete Sitzung die alte nicht überschreibt
  if (H.players.size) try { localStorage.setItem(LAST, JSON.stringify({...data, at: Date.now()})); } catch {}
}
function drawInvite() {
  $('hostCode').textContent = H.code.slice(0, 5) + '-' + H.code.slice(5);
  drawQr($('qr'), H.code);
}

/* ---------- Töne ----------
   Den Buzzer-Ton spielt das Handy der Person, die dran ist. Alle anderen Töne spielt der Host oder die Anzeige. Hat gerade keine Anzeige Ton (nicht verbunden oder vom Browser gesperrt), springt der Host ein. */
function loadSoundAt() { try { return localStorage.getItem('ton-geraet') === 'view' ? 'view' : 'host'; } catch { return 'host'; } }
const viewPlays = () => H.soundAt === 'view' && [...H.views.values()].some(v => v.audio);
function sound(kind, i) {
  if (!viewPlays()) return playSound(kind, i);
  H.sfx = {id: rnd(6), kind, i, at: now()}; sendStates();
}
function drawSoundHint() {
  $('soundAt').value = H.soundAt;
  $('soundHint').hidden = H.soundAt !== 'view' || viewPlays();
  $('soundHint').textContent = H.views.size ? 'Tippe an der Anzeige einmal auf „Ton einschalten“. Bis dahin spielt der Host.' : 'Keine Anzeige verbunden. Bis dahin spielt der Host.';
}

/* ---------- Teams ----------
   Punkte sammelt immer eine "Einheit": ein Team oder, ohne Teams, die Person selbst.
   Gebuzzert wird weiter einzeln. Lag jemand falsch, ist das ganze Team raus. */
const members = u => H.teamN ? [...H.players.values()].filter(p => H.teams[p.team] === u) : [u];
const units = () => H.teamN ? H.teams.slice(0, H.teamN).filter(t => members(t).length) : [...H.players.values()];
const owner = p => H.teamN ? H.teams[p.team] : p;
const label = p => H.teamN ? `${p.name} (${owner(p).name})` : p.name;
const isOut = p => H.out.some(x => owner(x) === owner(p));
const hasPhone = u => members(u).some(p => p.conn); // ist jemand davon verbunden?
function assignTeams() { // wer noch kein Team hat, kommt ins kleinste
  const ps = [...H.players.values()];
  for (const p of ps) if (H.teamN && !(p.team >= 0 && p.team < H.teamN)) { p.team = -1; p.team = rarest(ps.filter(x => x.team >= 0 && x.team < H.teamN), 'team', H.teamN); }
}
function toLobby() { // nach einer Runde: Ergebnis fest verbuchen, damit neue Teams bei null anfangen
  if (H.quiz.phase !== 'end') return;
  commit(); H.quiz = newLobby(); H.hist = []; H.out = [];
}
function setTeams(n) {
  if (!H.quiz || !between(H.quiz)) return;
  toLobby();
  H.teamN = n; assignTeams();
  if (units().length < n) [...H.players.values()].forEach((p, i) => { p.team = i % n; }); // ein Team wäre leer: gleichmäßig verteilen
  saveHost(); render();
}
function mixTeams() {
  if (!H.quiz || !between(H.quiz)) return;
  toLobby();
  const order = [...H.players.values()].map(p => [crypto.getRandomValues(new Uint32Array(1))[0], p]).sort((a, b) => a[0] - b[0]);
  order.forEach(([, p], i) => { p.team = i % H.teamN; });
  saveHost(); render();
}
const canMove = () => H.quiz.phase !== 'question'; // während einer Frage nicht, sonst wandert die Sperre nach einer falschen Antwort mit
function moveTeam(p) { // ins nächste Team
  if (!canMove()) return;
  p.team = (p.team + 1) % H.teamN;
  if (H.quiz.chooser && !units().includes(H.quiz.chooser)) H.quiz.chooser = null; // altes Team ist jetzt leer
  saveHost(); render();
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
    H.views.set(m.f, {seen: at, audio: !!m.audio}); drawSoundHint(); sendStates(); return;
  }
  if (m.t === 'join') {
    const id = String(m.id).slice(0, 40), name = String(m.name).trim().slice(0, 20) || 'Ohne Namen';
    let p = H.players.get(id);
    if (p && m.n <= p.n) return;
    if (!p) {
      // Getrennter Spieler gleichen Namens: Punkte behalten, neues Gerät übernehmen
      p = [...H.players.values()].find(x => !x.conn && x.name.toLowerCase() === name.toLowerCase()) || {score: 0, total: 0, wins: 0, st: noStats(), col: rarest(H.players.values(), 'col', COLORS), snd: rarest(H.players.values(), 'snd', TONES.length)};
      H.players.delete(p.id); p.id = id; H.players.set(id, p); assignTeams();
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
  if (m.t === 'sound') { // nächster Ton, den noch niemand hat
    const used = new Set([...H.players.values()].filter(x => x !== p).map(x => x.snd));
    let next = p.snd;
    for (let i = 1; i < TONES.length; i++) if (!used.has((p.snd + i) % TONES.length)) { next = (p.snd + i) % TONES.length; break; }
    p.snd = next === p.snd ? (p.snd + 1) % TONES.length : next;
    saveHost(); sendStates();
  }
  if (m.t === 'buzz' && isOpen() && m.k === H.key && !isOut(p)) {
    if ([...H.order, ...H.pending].some(b => b.p === p)) return;
    H.pending.push({p, at, c: m.c, time: at, audio: !!m.audio});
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
  for (const b of H.pending) {
    if (b.p.rtt < Infinity && Number.isFinite(b.c)) b.time = Math.min(b.at, Math.max(b.at - 1000, b.c + b.p.offset));
    if (H.openAt) b.p.st.best = Math.min(b.p.st.best === null ? Infinity : b.p.st.best, Math.max(0, b.time - H.openAt));
  }
  // Wer schon dran ist, bleibt stehen; dahinter wird nach Druckzeit sortiert.
  const cur = current(), fixed = cur ? 1 : 0;
  const rest = [...H.order.slice(fixed), ...H.pending].sort((a, b) => a.time - b.time);
  H.order = [...H.order.slice(0, fixed), ...rest];
  H.pending = [];
  if (!cur) startTurn();
  render();
}
function startTurn() { // die Person an erster Stelle ist jetzt dran
  if (!current()) return; // wurde inzwischen entfernt
  const {p, audio} = current();
  p.st.first++; $('invite').hidden = true;
  H.time = H.limit ? {id: rnd(6), lim: H.limit, end: now() + H.limit * 1000} : null;
  if (!audio) sound('tone', p.snd); // das Handy kann (noch) keinen Ton abspielen
}
function release(order = []) { // Buzzer neu freigeben
  clearTimeout(H.timer);
  H.key++; H.order = order; H.pending = []; H.timer = 0; H.time = null; H.openAt = isOpen() ? now() : 0;
  saveHost(); render();
}
function resetQuestion() { H.out = []; release(); }             // gleiche Runde, alle dürfen wieder
function newRound() { H.round++; resetQuestion(); }              // Freigabe-Schalter bleibt, wie er ist

/* ---------- Quiz ---------- */
// Stand vor jedem Schritt merken, für "Rückgängig"
function remember() {
  const {done, sel, phase, chooser, result} = H.quiz;
  H.hist.push({quiz: {done: [...done], sel, phase, chooser, result}, scores: [...H.players.values(), ...H.teams].map(u => [u, u.score]),
    stats: [...H.players.values()].map(p => [p, {...p.st}]), out: [...H.out], order: [...H.order], round: H.round});
  if (H.hist.length > 60) H.hist.shift();
}
function undo() {
  stopRoll();
  const s = H.hist.pop();
  if (!s) return;
  const here = p => [...H.players.values()].includes(p);
  Object.assign(H.quiz, s.quiz);
  if (H.quiz.phase !== 'end') {
    H.quiz.counted = false;
    if (H.quiz.marked) { setPlayed(H.quiz.src, false); H.quiz.marked = false; }
  }
  if (H.quiz.chooser && !units().includes(H.quiz.chooser)) H.quiz.chooser = null;
  for (const [u, score] of s.scores) u.score = score;
  for (const [p, st] of s.stats) p.st = {...st};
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
  z.result = winner ? {name: label(winner), val: z.sel.val} : null;
  if (winner) z.chooser = owner(winner); // weiß es niemand, wählt dieselbe Person nochmal
  H.out = []; release();
}
function toBoard() {
  const z = H.quiz;
  remember();
  z.phase = z.done.length >= total(z) ? 'end' : 'board'; z.sel = null;
  if (z.phase === 'end') markPlayed();
  release();
}
function markPlayed() { if (setPlayed(H.quiz.src, true)) H.quiz.marked = true; } // marked: "Rückgängig" darf das Häkchen wieder entfernen
// Zufällig unter den verbundenen Mitspielern auslosen, wer auswählt. Anzeige und Host zeigen dieselbe Auslosung.
function rollChooser() {
  const ps = units().filter(hasPhone), h = H;
  if (H.roll || !ps.length) return;
  const to = crypto.getRandomValues(new Uint32Array(1))[0] % ps.length;
  H.roll = {id: rnd(6), now: ps[to], to, names: ps.map(p => ({name: p.name, col: p.col})), stop: null};
  H.roll.stop = spin(ps, to, p => { if (H === h && H.roll) { H.roll.now = p; renderQuiz(); } }, () => {
    if (H !== h || !H.roll) return;
    H.roll = null; remember();
    H.quiz.chooser = units().includes(ps[to]) ? ps[to] : null; // inzwischen entfernt?
    saveHost(); render();
  });
  render();
}
function stopRoll() { if (H && H.roll) { H.roll.stop(); H.roll = null; } }

/* ---------- Gesamtstand der Sitzung ----------
   score sind die Punkte der Runde, total und wins die abgeschlossenen Runden davor (je Person oder Team).
   Die aktuelle Runde kommt erst beim Start der nächsten fest dazu, so bleibt "Rückgängig" einfach.
   quiz.counted: diese Runde zählt nicht mehr mit (Gesamtstand wurde nach ihrem Ende zurückgesetzt). */
function wonRound(u) { // haben alle 0 Punkte, hat niemand gewonnen
  const scores = units().map(x => x.score);
  return H.quiz.phase === 'end' && scores.some(Boolean) && u.score === Math.max(...scores);
}
function commit() { // Runde fest zum Gesamtstand zählen und alles für die nächste auf null
  const all = H.teamN ? H.teams.slice(0, H.teamN) : units(); // auch Teams, aus denen gerade alle gewechselt sind
  const sums = all.map(u => [u, session(u)]); // erst alle ausrechnen, dann ändern
  for (const [u, s] of sums) Object.assign(u, s);
  clearRound();
}
function clearRound() {
  for (const u of [...H.players.values(), ...H.teams]) u.score = 0;
  for (const p of H.players.values()) p.st = noStats();
}
function session(p) {
  const z = H.quiz;
  if (z.phase === 'lobby' || z.counted) return {total: p.total, wins: p.wins};
  return {total: p.total + p.score, wins: p.wins + (wonRound(p) ? 1 : 0)};
}
function resetSession() {
  for (const u of [...H.players.values(), ...H.teams]) u.total = u.wins = 0;
  if (H.quiz.phase === 'end') H.quiz.counted = true;
  saveHost(); render();
}
function restartRound() { // gleiche Fragen von vorn, der Gesamtstand davor bleibt
  stopRoll(); clearRound();
  H.quiz = newQuiz(H.quiz); H.hist = []; H.round = 0;
  newRound(); scrollTo(0, 0);
}

/* ---------- Statistik der Runde ---------- */
function awards() {
  const ps = [...H.players.values()], list = [];
  const add = (name, value, info, low) => { // die Besten, bei Gleichstand bis zu drei
    const vals = ps.map(value).filter(v => v !== null && (low || v > 0));
    if (!vals.length) return;
    const top = low ? Math.min(...vals) : Math.max(...vals), best = ps.filter(p => value(p) === top);
    if (best.length < 4) list.push({label: name, who: best.map(p => ({name: p.name, col: owner(p).col})), info: info(top)});
  };
  const times = n => n === 1 ? '1-mal' : `${n}-mal`;
  add('Schnellster Finger', p => p.st.best === null ? null : Math.round(p.st.best / 10), n => `${(n / 100).toFixed(2).replace('.', ',')} s nach der Freigabe`, true);
  add('Am häufigsten zuerst', p => p.st.first, times);
  add('Meiste richtige Antworten', p => p.st.right, times);
  add('Am häufigsten daneben', p => p.st.wrong, times);
  return list;
}

/* ---------- Punkte von Hand ändern ---------- */
let editing = null; // Person oder Team im Fenster
function openScore(u) {
  const step = H.quiz ? 100 : 1;
  editing = u;
  $('scoreName').textContent = `Punkte von ${u.name}`; $('scoreIn').value = u.score;
  $('scoreMinus').textContent = `−${step}`; $('scorePlus').textContent = `+${step}`;
  $('scoreMinus').onclick = () => { $('scoreIn').value = (parseInt($('scoreIn').value, 10) || 0) - step; };
  $('scorePlus').onclick = () => { $('scoreIn').value = (parseInt($('scoreIn').value, 10) || 0) + step; };
  $('scoreDlg').showModal();
}
function saveScore() {
  const n = parseInt($('scoreIn').value, 10), u = editing;
  $('scoreDlg').close();
  if (!H || !Number.isFinite(n) || n === u.score || !units().includes(u)) return;
  if (H.quiz) { stopRoll(); remember(); }
  u.score = Math.max(-99999, Math.min(99999, n));
  saveHost(); render();
}

/* ---------- Neue Fragen in derselben Sitzung ---------- */
function hideFileMsg() { $('fileMsg').hidden = true; }
function editInGame() {
  stopConfetti();
  const h = H;
  hideFileMsg();
  openEditor(() => { if (H === h) { show('host'); render(); } });
}
async function loadNew(files) {
  const h = H;
  hideFileMsg();
  const msg = await loadFiles(files);
  if (H !== h || !H || !H.quiz) return;
  $('fileMsg').textContent = msg; $('fileMsg').hidden = false;
  render();
}
function startNew() {
  const data = loadQuestions();
  if (!H.quiz || !between(H.quiz) || !countFilled(data)) return;
  commit(); assignTeams();
  H.quiz = newQuiz(data); H.hist = []; H.round = 0;
  hideFileMsg(); newRound(); scrollTo(0, 0);
}
function stopRound() { // direkt zur Siegerehrung, "Rückgängig" führt zurück
  stopRoll(); remember();
  if (H.quiz.done.length || H.quiz.sel) markPlayed(); // nur, wenn mindestens eine Frage zu sehen war
  H.quiz.phase = 'end'; H.quiz.sel = null; H.out = [];
  release(); scrollTo(0, 0);
}
function renderPrep() {
  const data = loadQuestions(), n = countFilled(data), names = data.cats.map(c => c.name.trim()).filter(Boolean).join(', ');
  fillQuizSelect($('prepQuiz')); $('prepPick').hidden = !data.id;
  $('teamSel').value = H.teamN; $('mix').hidden = !H.teamN;
  $('prepInfo').textContent = !n ? (data.id ? 'In diesem Quiz ist noch keine Frage fertig.' : 'Es gibt noch keine Fragen. Schreibe welche oder lade Dateien.')
    : `${n} von 25 Fragen fertig${names ? ': ' + names : ''}.` + (n < 25 ? ' Die anderen Felder bleiben leer.' : '')
      + (H.quiz.phase === 'end' && JSON.stringify(data.cats) === JSON.stringify(H.quiz.cats) ? ' Diese Fragen habt ihr gerade gespielt.' : '');
  $('startRound').disabled = !n;
}
function answer(right) {
  const c = current(), z = H.quiz;
  if (!c) return;
  if (z) { remember(); owner(c.p).score += right ? z.sel.val : -z.sel.val; c.p.st[right ? 'right' : 'wrong']++; }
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
  $('prepCard').hidden = $('teamCard').hidden = !pause; $('stopRound').hidden = $('restartRound').hidden = !z || pause;
  $('resetSession').hidden = !z || (phase === 'lobby' && !units().some(u => u.total || u.wins)); $('resetGame').hidden = !!z;
  $('playersHead').textContent = end ? 'Gesamtstand' : 'Mitspieler';
  if (pause) renderPrep(); else hideFileMsg();
  if (end) drawPodium($('hostPodium'), units());
  drawStats($('hostStats'), end ? awards() : null);
  if (end && !H.party) confetti();
  if (!end && H.party) stopConfetti();
  H.party = end;
  if (watchDouble(H, boardFactor())) sound('double');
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
    const ps = units(), sig = JSON.stringify(ps.map(p => [p.id, p.name]));
    if ($('chooser').dataset.sig !== sig) { // nur bei Änderungen neu füllen, sonst schließt sich die Auswahl
      $('chooser').dataset.sig = sig;
      $('chooser').replaceChildren(new Option('Noch offen', ''), ...ps.map(p => new Option(p.name, p.id)));
    }
    $('chooser').value = z.chooser ? z.chooser.id : '';
    $('chooser').disabled = !!H.roll; $('random').disabled = !!H.roll || !ps.some(hasPhone);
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
  const board = {t: 'board', open: isOpen(), cur: cur ? label(cur.p) : '', cc: cur ? owner(cur.p).col : null, again: H.out.length > 0,
    players: units().map(u => ({name: u.name, score: u.score, col: u.col, on: hasPhone(u), ...(H.quiz && session(u)), ch: !!H.quiz && H.quiz.phase === 'board' && H.quiz.chooser === u,
      cur: !!cur && owner(cur.p) === u, out: H.out.some(p => owner(p) === u), ...(H.teamN && {who: members(u).map(p => p.name)})})),
    stats: H.quiz && H.quiz.phase === 'end' ? awards() : null, time: H.time && {id: H.time.id, lim: H.time.lim},
    snd: H.soundAt, sfx: H.sfx && now() - H.sfx.at < 3000 ? H.sfx : null, // nur frische Töne, nach einer Störung nichts nachholen
    roll: H.roll && {id: H.roll.id, to: H.roll.to, names: H.roll.names}, quiz: H.quiz && publicQuiz(H.quiz)}, same = JSON.stringify(board);
  if (same === H.board && now() - H.boardAt < 1500) return; // unverändert: nur ab und zu wiederholen
  H.board = same; H.boardAt = now();
  H.link.send('d', {...board, left: timeLeft()});
}
const timeLeft = () => H.time ? Math.max(0, Math.round(H.time.end - now())) : 0; // Restzeit in ms, jedes Gerät zählt selbst weiter


function item(text, info, cls, col) {
  const li = document.createElement('li'), dot = document.createElement('i'), b = document.createElement('b'), s = document.createElement('span');
  dot.className = 'dot'; paint(dot, col);
  b.textContent = text; s.textContent = info; li.className = cls; li.append(dot, b, s);
  return li;
}
function kickButton(p) {
  const x = document.createElement('button');
  x.textContent = '×'; x.setAttribute('aria-label', `${p.name} entfernen`);
  twoTap(x, '?', () => {
    send(p.conn, {t: 'kick'});
    p.conn = null;
    const wasFirst = current() && current().p === p;
    H.players.delete(p.id);
    H.order = H.order.filter(b => b.p !== p); H.pending = H.pending.filter(b => b.p !== p); H.out = H.out.filter(x => x !== p);
    if (wasFirst) { H.time = null; startTurn(); } // die nächste Person rückt nach
    if (H.quiz && !units().includes(H.quiz.chooser)) H.quiz.chooser = null;
    saveHost(); render();
  });
  return x;
}
const offline = p => p.conn ? '' : ' (getrennt)';
const points = n => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;
// Eine Zeile mit Punkten für eine Person oder ein Team. Antippen der Punkte öffnet das Fenster zum Ändern.
function unitRow(u, sum, pause) {
  const li = item(u.name + (H.teamN ? '' : offline(u)), '', H.teamN ? 'team' : u.conn ? '' : 'off', u.col);
  const info = document.createElement(H.quiz && H.quiz.phase === 'lobby' ? 'span' : 'button');
  info.append(points(pause ? sum.total : u.score));
  if (H.quiz) { // zweite Zeile: Gesamtstand
    const small = document.createElement('small');
    small.textContent = pause ? winsText(sum.wins) : `Gesamt ${sum.total}, ${winsText(sum.wins)}`;
    info.append(small);
  }
  if (info.tagName === 'BUTTON') { info.className = 'points'; info.title = `Punkte von ${u.name} ändern`; info.onclick = () => openScore(u); }
  li.querySelector('span').replaceWith(info);
  if (!H.teamN) li.append(kickButton(u));
  return li;
}
function memberRow(p) {
  const li = item(p.name + offline(p), '', p.conn ? 'member' : 'member off', null), b = document.createElement('button');
  b.className = 'move'; b.textContent = 'Team wechseln'; b.onclick = () => moveTeam(p); b.hidden = !canMove();
  li.querySelector('.dot').remove(); li.querySelector('span').replaceWith(b); li.append(kickButton(p));
  return li;
}
function render() {
  const cur = current(), ps = [...H.players.values()], online = ps.filter(p => p.conn).length;
  const left = ps.some(p => p.conn && !isOut(p)); // darf noch jemand buzzern?
  $('roundLine').textContent = `Runde ${H.round}`;
  $('stage').className = cur ? 'hit' : ''; paint($('stage'), cur && owner(cur.p).col);
  countdown($('hostTime'), H.time, () => sound('up'));
  $('first').textContent = cur ? cur.p.name : online ? (!left ? 'Alle falsch' : H.open ? 'Bereit' : 'Gesperrt') : 'Warte auf Mitspieler';
  $('sub').textContent = cur ? (H.teamN ? `${owner(cur.p).name}, hat zuerst gebuzzert` : 'hat zuerst gebuzzert')
    : online && !left ? 'Starte eine neue Runde' : online && !H.open ? 'Gib die Frage frei, sobald gebuzzert werden darf'
    : H.out.length ? 'Falsch! Die anderen können neu buzzern' : online ? 'Noch niemand hat gebuzzert' : '';
  $('open').setAttribute('aria-checked', H.open);
  $('right').disabled = $('wrong').disabled = !cur;
  $('orderCard').hidden = !H.order.length && !H.out.length;
  const t0 = H.order.length ? Math.min(...H.order.map(b => b.time)) : 0;
  $('order').replaceChildren(...H.out.map(p => item(p.name, 'falsch', 'wrong', owner(p).col)), ...H.order.map((b, i) =>
    item(`${i + 1}. ${b.p.name}`, b.time === t0 ? '' : `+${((b.time - t0) / 1000).toFixed(2).replace('.', ',')} s`, '', owner(b.p).col)));
  const us = units(), sums = new Map(H.quiz ? us.map(u => [u, session(u)]) : []), pause = !!H.quiz && between(H.quiz);
  const sortBy = u => pause ? sums.get(u).total : u.score;
  $('players').replaceChildren(...us.sort((a, b) => sortBy(b) - sortBy(a)).flatMap(u =>
    [unitRow(u, sums.get(u), pause), ...(H.teamN ? members(u).map(memberRow) : [])]));
  renderQuiz();
  sendStates();
}
// Sofort senden, bei schnellen Änderungen aber höchstens alle GAP ms (dann mit dem neuesten Stand)
function sendStates() {
  if (H.sendTimer) return;
  const h = H, wait = H.sentAt + (H.pings ? 2 * GAP : GAP) - now(); // während der Messungen seltener
  if (wait > 0) { H.sendTimer = setTimeout(() => { h.sendTimer = 0; if (H === h) sendStates(); }, wait); return; }
  H.sentAt = now();
  const cur = current(), to = {}, us = units(), places = H.quiz && H.quiz.phase === 'end' ? ranking(us) : null;
  for (const p of H.players.values()) if (p.conn) {
    const i = H.order.findIndex(b => b.p === p), u = owner(p), wrong = H.out.find(x => owner(x) === u);
    to[p.conn.id] = {score: u.score, col: u.col, snd: p.snd, rank: places ? places.find(x => x.id === u.id).rank : 0, of: us.length, ...(H.quiz && {...session(u), won: wonRound(u)}),
      ...(H.teamN && {team: u.name}), ...(wrong && wrong !== p && {by: wrong.name}), s: wrong ? 'wrong' : i < 0 ? 'free' : i ? 'wait' : 'turn', pos: i + 1};
  }
  // Eine Nachricht für alle, jedes Handy sucht sich seinen Eintrag heraus
  if (Object.keys(to).length) sendAll({t: 'state', key: H.key, cur: cur ? label(cur.p) : '', again: H.out.length > 0, open: isOpen(), fac: boardFactor(), to});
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
    for (const [id, v] of H.views) if (now() - v.seen > DEAD) H.views.delete(id);
    drawSoundHint();
    sendAll({t: 'ping', h: now()});
    if (changed) render(); else sendStates(); // regelmäßig, falls eine Nachricht verloren ging
  }, 2000);

  const menu = $('menu'), close = fn => () => { menu.close(); fn(); }; // Menü schließen, sobald die Aktion bestätigt ist
  $('menuBtn').onclick = () => {
    $('limit').value = H.limit; drawSoundHint();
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
  $('chooser').onchange = e => { remember(); H.quiz.chooser = units().find(u => u.id === e.target.value) || null; saveHost(); render(); };
  $('limit').onchange = e => { H.limit = Number(e.target.value); saveHost(); }; // gilt ab dem nächsten Buzzern
  $('soundAt').onchange = e => {
    H.soundAt = e.target.value;
    try { localStorage.setItem('ton-geraet', H.soundAt); } catch {} // gilt auch fürs nächste Spiel
    drawSoundHint(); sendStates();
  };
  $('teamSel').onchange = e => setTeams(Number(e.target.value));
  $('mix').onclick = mixTeams;
  $('prepQuiz').onchange = e => { chooseQuiz(e.target.value); hideFileMsg(); render(); };
  $('scoreSave').onclick = saveScore;
  $('scoreIn').onkeydown = e => { if (e.key === 'Enter') saveScore(); };
  $('scoreClose').onclick = () => $('scoreDlg').close();
  $('random').onclick = rollChooser;
  $('newFile').onclick = () => $('hostFile').click();
  $('editInGame').onclick = editInGame;
  $('startRound').onclick = startNew;
  twoTap($('restartRound'), 'Punkte dieser Runde löschen? Nochmal tippen', close(restartRound));
  twoTap($('resetSession'), 'Gesamtstand löschen? Nochmal tippen', close(resetSession));
  twoTap($('stopRound'), 'Wirklich beenden? Nochmal tippen', close(stopRound));
  $('hostFile').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) loadNew(files); };
  $('next').onclick = newRound;
  $('reset').onclick = resetQuestion;
  $('open').onclick = () => { H.open = !H.open; H.openAt = isOpen() ? now() : 0; saveHost(); render(); };
  twoTap($('resetGame'), 'Alle Punkte löschen? Nochmal tippen', () => {
    menu.close();
    for (const p of H.players.values()) p.score = 0;
    H.round = 0; newRound(); scrollTo(0, 0);
  });
  twoTap($('endBtn'), 'Wirklich beenden? Nochmal tippen', () => {
    menu.close();
    stopRoll(); hideFileMsg(); stopConfetti(); stopDouble(); countdown($('hostTime'), null);
    sendAll({t: 'end'});
    const link = H.link;
    if (link) setTimeout(() => { link.send('all', {t: 'end'}); link.close(); }, 700); // zur Sicherheit zweimal
    clearTimeout(H.timer); if (H.unlock) H.unlock(); forgetLast(H.code); H = null; stayAwake(false); store.del('host2');
    show('home');
  });
}
