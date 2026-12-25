// Host: Sitzung starten, fortsetzen und beenden, Knöpfe und Takt. Spielstand, Regeln, Verbindung und Ansicht stehen in host-*.js.
import {DEAD, PATIENCE, now, rnd} from './verbindung.js?v=12';
import {$, show, stayAwake, store, twoTap} from './main.js?v=12';
import {chooseQuiz, newLobby} from './quiz.js?v=12';
import {COLORS, countdown, rarest, stopConfetti, stopDouble} from './effekte.js?v=12';
import {TONES, unlockAudio} from './toene.js?v=12';
import {H, TEAMS, forgetLast, isOpen, lastSession, loadSoundAt, noStats, saveHost, setH, units} from './host-stand.js?v=12';
import {answer, finish, mixTeams, newRound, remember, resetQuestion, resetSession, restartRound, rollChooser, setTeams, startNew, stopRoll, stopRound, toBoard, undo} from './host-regeln.js?v=12';
import {openHost, sendAll, sendStates} from './host-verbindung.js?v=12';
import {drawInvite, drawSoundHint, editInGame, hideFileMsg, loadNew, render, saveScore} from './host-ansicht.js?v=12';

// quiz: Quiz-Sitzung, sie beginnt ohne Fragen im Warteraum. Sonst läuft der reine Buzzer-Modus.
export function startHost(saved, quiz) {
  setH({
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
  });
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
    clearTimeout(H.timer); if (H.unlock) H.unlock(); forgetLast(H.code); setH(null); stayAwake(false); store.del('host2');
    show('home');
  });
}
