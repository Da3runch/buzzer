// Host: alles, was auf dem Host-Gerät zu sehen ist
import {$, show, twoTap} from './main.js?v=12';
import {openEditor} from './editor.js?v=12';
import {between, catName, countFilled, drawBoard, factor, fillQuizSelect, loadFiles, loadQuestions, publicQuiz, question, total} from './quiz.js?v=12';
import {confetti, countdown, drawPodium, drawQr, drawStats, paint, stopConfetti, watchDouble, winsText} from './effekte.js?v=12';
import {H, awards, boardFactor, canMove, current, hasPhone, isOut, members, owner, saveHost, session, units} from './host-stand.js?v=12';
import {kick, moveTeam, pick, remember, sound, stopRoll, viewPlays} from './host-regeln.js?v=12';
import {sendStates} from './host-verbindung.js?v=12';

export function drawInvite() {
  $('hostCode').textContent = H.code.slice(0, 5) + '-' + H.code.slice(5);
  drawQr($('qr'), H.code);
}

export function drawSoundHint() {
  $('soundAt').value = H.soundAt;
  $('soundHint').hidden = H.soundAt !== 'view' || viewPlays();
  $('soundHint').textContent = H.views.size ? 'Tippe an der Anzeige einmal auf „Ton einschalten“. Bis dahin spielt der Host.' : 'Keine Anzeige verbunden. Bis dahin spielt der Host.';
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
export function saveScore() {
  const n = parseInt($('scoreIn').value, 10), u = editing;
  $('scoreDlg').close();
  if (!H || !Number.isFinite(n) || n === u.score || !units().includes(u)) return;
  if (H.quiz) { stopRoll(); remember(); }
  u.score = Math.max(-99999, Math.min(99999, n));
  saveHost(); render();
}

/* ---------- Neue Fragen in derselben Sitzung ---------- */
export function hideFileMsg() { $('fileMsg').hidden = true; }
export function editInGame() {
  stopConfetti();
  const h = H;
  hideFileMsg();
  openEditor(() => { if (H === h) { show('host'); render(); } });
}
export async function loadNew(files) {
  const h = H;
  hideFileMsg();
  const msg = await loadFiles(files);
  if (H !== h || !H || !H.quiz) return;
  $('fileMsg').textContent = msg; $('fileMsg').hidden = false;
  render();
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
export function renderQuiz() {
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

function item(text, info, cls, col) {
  const li = document.createElement('li'), dot = document.createElement('i'), b = document.createElement('b'), s = document.createElement('span');
  dot.className = 'dot'; paint(dot, col);
  b.textContent = text; s.textContent = info; li.className = cls; li.append(dot, b, s);
  return li;
}
function kickButton(p) {
  const x = document.createElement('button');
  x.textContent = '×'; x.setAttribute('aria-label', `${p.name} entfernen`);
  twoTap(x, '?', () => kick(p));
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
export function render() {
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
