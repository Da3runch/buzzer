// Host: Spielstand (H), Abfragen dazu und das Speichern. Ändert selbst keine Regeln und zeichnet nichts.
import {CODE, now} from './verbindung.js?v=12';
import {store} from './main.js?v=12';
import {factor} from './quiz.js?v=12';
import {rarest} from './effekte.js?v=12';

export let H = null; // das laufende Spiel, nur setH darf es austauschen
export const setH = game => { H = game; };
export const TEAMS = ['Rot', 'Blau', 'Grün', 'Lila']; // passend zu den ersten vier Spielerfarben
export const noStats = () => ({first: 0, right: 0, wrong: 0, best: null}); // Statistik einer Person in dieser Runde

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
export function forgetLast(code) { const s = lastSession(); if (s && s.code === code) try { localStorage.removeItem(LAST); } catch {} }
export function saveHost() {
  const data = {code: H.code, round: H.round, key: H.key, open: H.open, out: H.out.map(p => p.id), limit: H.limit, teamN: H.teamN, teams: H.teams,
    quiz: H.quiz && {...H.quiz, chooser: H.quiz.chooser && H.quiz.chooser.id},
    players: [...H.players.values()].map(({id, name, score, col, total, wins, snd, team, st}) => ({id, name, score, col, total, wins, snd, team, st}))};
  store.set('host2', data);
  // Erst ab dem ersten Mitspieler, damit eine versehentlich neu geöffnete Sitzung die alte nicht überschreibt
  if (H.players.size) try { localStorage.setItem(LAST, JSON.stringify({...data, at: Date.now()})); } catch {}
}
export function loadSoundAt() { try { return localStorage.getItem('ton-geraet') === 'view' ? 'view' : 'host'; } catch { return 'host'; } }

/* ---------- Teams ----------
   Punkte sammelt immer eine "Einheit": ein Team oder, ohne Teams, die Person selbst.
   Gebuzzert wird weiter einzeln. Lag jemand falsch, ist das ganze Team raus. */
export const members = u => H.teamN ? [...H.players.values()].filter(p => H.teams[p.team] === u) : [u];
export const units = () => H.teamN ? H.teams.slice(0, H.teamN).filter(t => members(t).length) : [...H.players.values()];
export const owner = p => H.teamN ? H.teams[p.team] : p;
export const label = p => H.teamN ? `${p.name} (${owner(p).name})` : p.name;
export const isOut = p => H.out.some(x => owner(x) === owner(p));
export const hasPhone = u => members(u).some(p => p.conn); // ist jemand davon verbunden?
export function assignTeams() { // wer noch kein Team hat, kommt ins kleinste
  const ps = [...H.players.values()];
  for (const p of ps) if (H.teamN && !(p.team >= 0 && p.team < H.teamN)) { p.team = -1; p.team = rarest(ps.filter(x => x.team >= 0 && x.team < H.teamN), 'team', H.teamN); }
}
export const canMove = () => H.quiz.phase !== 'question'; // während einer Frage nicht, sonst wandert die Sperre nach einer falschen Antwort mit

export const current = () => H.order[0];
// Im Quiz darf nur während einer Frage gebuzzert werden
export const isOpen = () => H.open && (!H.quiz || H.quiz.phase === 'question');
export const boardFactor = () => H.quiz && H.quiz.phase === 'board' ? factor(H.quiz) : 0;
export const timeLeft = () => H.time ? Math.max(0, Math.round(H.time.end - now())) : 0; // Restzeit in ms, jedes Gerät zählt selbst weiter

/* ---------- Gesamtstand der Sitzung ----------
   score sind die Punkte der Runde, total und wins die abgeschlossenen Runden davor (je Person oder Team).
   Die aktuelle Runde kommt erst beim Start der nächsten fest dazu, so bleibt "Rückgängig" einfach.
   quiz.counted: diese Runde zählt nicht mehr mit (Gesamtstand wurde nach ihrem Ende zurückgesetzt). */
export function wonRound(u) { // haben alle 0 Punkte, hat niemand gewonnen
  const scores = units().map(x => x.score);
  return H.quiz.phase === 'end' && scores.some(Boolean) && u.score === Math.max(...scores);
}
export function session(p) {
  const z = H.quiz;
  if (z.phase === 'lobby' || z.counted) return {total: p.total, wins: p.wins};
  return {total: p.total + p.score, wins: p.wins + (wonRound(p) ? 1 : 0)};
}

/* ---------- Statistik der Runde ---------- */
export function awards() {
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
