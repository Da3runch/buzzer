// Anzeige für Fernseher oder Laptop: zeigt nur, was der Host schickt
import {DEAD, PATIENCE, now, rnd, secrets, openLink, noGame} from './verbindung.js?v=3';
import {$, store, show, stayAwake, twoTap} from './main.js?v=3';
import {drawBoard} from './quiz.js?v=3';

let V = null;

export function watch(code) {
  V = {code, link: null, conn: '', seen: 0, tried: 0, n: {}, last: ''};
  $('homeMsg').textContent = 'Verbinde …';
  connect();
}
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
    up() { if (V === v && v.link === link) toHost({t: 'watch'}); },
    down() { if (V === v && v.link === link) v.seen = 0; },
    msg(m, at) { if (V === v && v.link === link) receive(m, at); }
  });
}
function receive(m, at) {
  if (m.n <= V.n[m.t]) return;
  V.n[m.t] = m.n;
  if (m.t === 'hello') return toHost({t: 'watch'}); // Host ist (wieder) da
  if (m.t === 'end') return quit('Der Host hat das Spiel beendet.');
  if (m.t !== 'board') return;
  if ($('view').hidden) {
    store.set('view2', {code: V.code}); stayAwake(true);
    $('homeMsg').textContent = ''; show('view');
    $('viewCode').textContent = V.code.slice(0, 5) + '-' + V.code.slice(5);
  }
  V.seen = at; $('viewMsg').textContent = '';
  const {n, ...rest} = m, same = JSON.stringify(rest);
  if (same !== V.last) { V.last = same; draw(m); }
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
  $('viewPlain').hidden = !!z && z.phase !== 'end';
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
  const solved = asking && z.phase === 'solved', chooser = m.players.find(p => p.ch);
  $('viewBuzz').className = m.cur ? 'hit' : solved && z.result ? 'good' : '';
  $('viewBuzz').textContent = m.cur || (solved ? (z.result ? `${z.result.name} +${z.result.val}` : 'Niemand wusste es')
    : asking ? (m.open ? (m.out.length ? 'Neu buzzern!' : 'Buzzer frei') : 'Gleich geht’s los')
    : z && z.phase === 'board' ? (chooser ? `${chooser.name} wählt aus` : 'Wer fängt an?') : '');
  $('viewBuzz').hidden = !$('viewBuzz').textContent;
  if (!$('viewPlain').hidden) {
    const best = Math.max(...m.players.map(p => p.score)), win = m.players.filter(p => p.score === best).map(p => p.name);
    $('viewPlain').textContent = z ? (win.length ? `${win.join(' und ')} ${win.length > 1 ? 'gewinnen' : 'gewinnt'}!` : 'Ende')
      : m.cur ? '' : !m.players.length ? 'Warte auf Mitspieler' : m.open ? (m.out.length ? 'Neu buzzern!' : 'Bereit!') : 'Gesperrt';
  }
  $('viewPlayers').replaceChildren(...m.players.map(p => {
    const d = el('div', [m.cur === p.name ? 'cur' : '', p.ch ? 'ch' : '', p.on ? '' : 'off', m.out.includes(p.name) ? 'out' : ''].join(' '), '');
    d.append(el('b', '', p.name), el('span', '', p.score));
    return d;
  }));
}
function quit(msg) {
  const link = V && V.link;
  toHost({t: 'bye'});
  V = null; stayAwake(false); store.del('view2');
  if (link) link.close();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('homeMsg').textContent = msg || '';
  show('home');
}

// Wird einmal von main.js aufgerufen
export function initAnzeige() {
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
    toHost({t: 'watch'}); // Lebenszeichen, der Host schickt dann den Stand
    if ($('view').hidden) {
      if (noGame(V.link) || now() - V.tried > PATIENCE + 2000) quit(V.link && V.link.up ? 'Kein Spiel mit diesem Code gefunden. Prüfe den Code.' : 'Keine Verbindung zum Vermittlungsserver. Prüfe das Internet.');
    } else if (!linked()) { $('viewMsg').textContent = 'Verbindung weg, verbinde neu …'; retry(PATIENCE); }
  }, 2000);
}
