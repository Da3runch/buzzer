// Host: Nachrichten der Handys und Anzeigen annehmen und ihnen den Stand schicken
import {now, openLink, secrets} from './verbindung.js?v=12';
import {$} from './main.js?v=12';
import {publicQuiz} from './quiz.js?v=12';
import {COLORS, ranking, rarest} from './effekte.js?v=12';
import {TONES} from './toene.js?v=12';
import {H, assignTeams, awards, boardFactor, current, hasPhone, isOpen, isOut, label, members, noStats, owner, saveHost, session, timeLeft, units, wonRound} from './host-stand.js?v=12';
import {SETTLE, settle} from './host-regeln.js?v=12';
import {drawSoundHint, render} from './host-ansicht.js?v=12';

// Die Vermittlungsserver bremsen aus, wer mehr als etwa 10 Nachrichten pro Sekunde schickt. Der Host fasst deshalb zusammen.
const GAP = 250;                             // ms Mindestabstand zwischen zwei Ständen

export const send = (conn, msg) => { if (conn && H && H.link) H.link.send('c/' + conn.id, msg); };
export const sendAll = msg => { if (H && H.link) H.link.send('all', msg); };
export async function openHost() {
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
// Sofort senden, bei schnellen Änderungen aber höchstens alle GAP ms (dann mit dem neuesten Stand)
export function sendStates() {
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
