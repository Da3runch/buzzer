// Host: Spielregeln. Buzzern auswerten, Punkte, Tafel, Teams, Rückgängig und Töne.
import {now, rnd} from './verbindung.js?v=12';
import {$} from './main.js?v=12';
import {VALUES, between, countFilled, factor, filled, loadQuestions, newLobby, newQuiz, setPlayed, total} from './quiz.js?v=12';
import {spin} from './effekte.js?v=12';
import {playSound} from './toene.js?v=12';
import {H, assignTeams, canMove, current, hasPhone, isOpen, label, noStats, owner, saveHost, session, units} from './host-stand.js?v=12';
import {send, sendStates} from './host-verbindung.js?v=12';
import {hideFileMsg, render, renderQuiz} from './host-ansicht.js?v=12';

export const SETTLE = 600;                          // ms warten, bis die Reihenfolge feststeht (einzelne Signale brauchen bis zu 0,5 s)

/* ---------- Töne ----------
   Den Buzzer-Ton spielt das Handy der Person, die dran ist. Alle anderen Töne spielt der Host oder die Anzeige. Hat gerade keine Anzeige Ton (nicht verbunden oder vom Browser gesperrt), springt der Host ein. */
export const viewPlays = () => H.soundAt === 'view' && [...H.views.values()].some(v => v.audio);
export function sound(kind, i) {
  if (!viewPlays()) return playSound(kind, i);
  H.sfx = {id: rnd(6), kind, i, at: now()}; sendStates();
}

function toLobby() { // nach einer Runde: Ergebnis fest verbuchen, damit neue Teams bei null anfangen
  if (H.quiz.phase !== 'end') return;
  commit(); H.quiz = newLobby(); H.hist = []; H.out = [];
}
export function setTeams(n) {
  if (!H.quiz || !between(H.quiz)) return;
  toLobby();
  H.teamN = n; assignTeams();
  if (units().length < n) [...H.players.values()].forEach((p, i) => { p.team = i % n; }); // ein Team wäre leer: gleichmäßig verteilen
  saveHost(); render();
}
export function mixTeams() {
  if (!H.quiz || !between(H.quiz)) return;
  toLobby();
  const order = [...H.players.values()].map(p => [crypto.getRandomValues(new Uint32Array(1))[0], p]).sort((a, b) => a[0] - b[0]);
  order.forEach(([, p], i) => { p.team = i % H.teamN; });
  saveHost(); render();
}
export function moveTeam(p) { // ins nächste Team
  if (!canMove()) return;
  p.team = (p.team + 1) % H.teamN;
  if (H.quiz.chooser && !units().includes(H.quiz.chooser)) H.quiz.chooser = null; // altes Team ist jetzt leer
  saveHost(); render();
}

export function settle() {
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
export function resetQuestion() { H.out = []; release(); }             // gleiche Runde, alle dürfen wieder
export function newRound() { H.round++; resetQuestion(); }              // Freigabe-Schalter bleibt, wie er ist

/* ---------- Quiz ---------- */
// Stand vor jedem Schritt merken, für "Rückgängig"
export function remember() {
  const {done, sel, phase, chooser, result} = H.quiz;
  H.hist.push({quiz: {done: [...done], sel, phase, chooser, result}, scores: [...H.players.values(), ...H.teams].map(u => [u, u.score]),
    stats: [...H.players.values()].map(p => [p, {...p.st}]), out: [...H.out], order: [...H.order], round: H.round});
  if (H.hist.length > 60) H.hist.shift();
}
export function undo() {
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
export function pick(c, r) {
  const z = H.quiz;
  if (H.roll || z.phase !== 'board' || z.done.includes(c * 5 + r) || !filled(z.cats[c].q[r])) return;
  remember();
  z.sel = {c, r, val: VALUES[r] * factor(z)}; z.phase = 'question'; z.result = null;
  H.out = []; H.round++; $('invite').hidden = true;
  release(); scrollTo(0, 0);
}
export function finish(winner) { // Frage auflösen, mit oder ohne Gewinner
  const z = H.quiz;
  z.done.push(z.sel.c * 5 + z.sel.r); z.phase = 'solved';
  z.result = winner ? {name: label(winner), val: z.sel.val} : null;
  if (winner) z.chooser = owner(winner); // weiß es niemand, wählt dieselbe Person nochmal
  H.out = []; release();
}
export function toBoard() {
  const z = H.quiz;
  remember();
  z.phase = z.done.length >= total(z) ? 'end' : 'board'; z.sel = null;
  if (z.phase === 'end') markPlayed();
  release();
}
function markPlayed() { if (setPlayed(H.quiz.src, true)) H.quiz.marked = true; } // marked: "Rückgängig" darf das Häkchen wieder entfernen
// Zufällig unter den verbundenen Mitspielern auslosen, wer auswählt. Anzeige und Host zeigen dieselbe Auslosung.
export function rollChooser() {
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
export function stopRoll() { if (H && H.roll) { H.roll.stop(); H.roll = null; } }

export function answer(right) {
  const c = current(), z = H.quiz;
  if (!c) return;
  if (z) { remember(); owner(c.p).score += right ? z.sel.val : -z.sel.val; c.p.st[right ? 'right' : 'wrong']++; }
  else if (right) c.p.score++;
  if (!right) { H.out.push(c.p); release(); }
  else if (z) finish(c.p);
  else newRound();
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
export function resetSession() {
  for (const u of [...H.players.values(), ...H.teams]) u.total = u.wins = 0;
  if (H.quiz.phase === 'end') H.quiz.counted = true;
  saveHost(); render();
}
export function restartRound() { // gleiche Fragen von vorn, der Gesamtstand davor bleibt
  stopRoll(); clearRound();
  H.quiz = newQuiz(H.quiz); H.hist = []; H.round = 0;
  newRound(); scrollTo(0, 0);
}

export function startNew() {
  const data = loadQuestions();
  if (!H.quiz || !between(H.quiz) || !countFilled(data)) return;
  commit(); assignTeams();
  H.quiz = newQuiz(data); H.hist = []; H.round = 0;
  hideFileMsg(); newRound(); scrollTo(0, 0);
}
export function stopRound() { // direkt zur Siegerehrung, "Rückgängig" führt zurück
  stopRoll(); remember();
  if (H.quiz.done.length || H.quiz.sel) markPlayed(); // nur, wenn mindestens eine Frage zu sehen war
  H.quiz.phase = 'end'; H.quiz.sel = null; H.out = [];
  release(); scrollTo(0, 0);
}
export function kick(p) { // jemanden aus dem Spiel entfernen
  send(p.conn, {t: 'kick'});
  p.conn = null;
  const wasFirst = current() && current().p === p;
  H.players.delete(p.id);
  H.order = H.order.filter(b => b.p !== p); H.pending = H.pending.filter(b => b.p !== p); H.out = H.out.filter(x => x !== p);
  if (wasFirst) { H.time = null; startTurn(); } // die nächste Person rückt nach
  if (H.quiz && !units().includes(H.quiz.chooser)) H.quiz.chooser = null;
  saveHost(); render();
}
