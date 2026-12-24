// Host: Spielregeln, Reihenfolge, Punkte und Anzeige auf dem Host-Handy
import {DEAD, now, rnd, secrets, openLink} from './verbindung.js?v=1';
import {$, store, show, stayAwake, twoTap} from './main.js?v=1';

const SETTLE = 600;                          // ms warten, bis die Reihenfolge feststeht (einzelne Signale brauchen bis zu 0,5 s)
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

export function startHost(saved) {
  H = {
    code: saved ? saved.code : rnd(10), link: null, echo: 0, round: saved ? saved.round : 1,
    players: new Map((saved ? saved.players : []).map(p => [p.id, {...p, conn: null, seen: 0, rtt: Infinity, offset: 0}])),
    key: saved ? saved.key + 1 : 1,  // zählt jede Freigabe der Buzzer
    open: saved ? saved.open : false, // ist die Frage freigegeben?
    out: [], order: [], pending: [], timer: 0
  };
  if (saved) H.out = saved.out.map(id => H.players.get(id)).filter(Boolean);
  stayAwake(true);
  $('invite').hidden = false;
  show('host'); drawInvite(); openHost(); render();
}
function saveHost() {
  store.set('host2', {code: H.code, round: H.round, key: H.key, open: H.open, out: H.out.map(p => p.id), players: [...H.players.values()].map(({id, name, score}) => ({id, name, score}))});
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
      for (let i = 0; i < 5; i++) setTimeout(() => { if (p.conn === conn) send(conn, {t: 'ping', h: now()}); }, i * 150);
      saveHost();
    }
    render();
    return;
  }
  const p = [...H.players.values()].find(x => x.conn && x.conn.id === m.f);
  if (!p) { if (m.t !== 'bye') send({id: m.f}, {t: 'hello'}); return; } // unbekannt: bitte neu anmelden
  if (m.n <= p.n) return;
  p.n = m.n; p.seen = at;
  if (m.t === 'bye') { p.conn = null; render(); }
  if (m.t === 'pong' && Number.isFinite(m.h) && Number.isFinite(m.c)) {
    // Uhrenabgleich: die Messung mit der kürzesten Laufzeit ist die genaueste
    const rtt = at - m.h, offset = m.h + rtt / 2 - m.c;
    if (rtt >= 0 && (rtt <= p.rtt || Math.abs(offset - p.offset) > (rtt + p.rtt) / 2 + 5)) { p.rtt = rtt; p.offset = offset; }
    else p.rtt += .5; // alte Messungen langsam entwerten
  }
  if (m.t === 'buzz' && H.open && m.k === H.key && !H.out.includes(p)) {
    if ([...H.order, ...H.pending].some(b => b.p === p)) return;
    const est = p.rtt < Infinity && Number.isFinite(m.c) ? m.c + p.offset : at;
    H.pending.push({p, time: Math.min(at, Math.max(at - 1000, est))});
    if (!H.timer) H.timer = setTimeout(settle, SETTLE);
  }
}
const current = () => H.order[0];
function settle() {
  H.timer = 0;
  // Wer schon dran ist, bleibt stehen; dahinter wird nach Druckzeit sortiert.
  const cur = current(), fixed = cur ? 1 : 0;
  const rest = [...H.order.slice(fixed), ...H.pending].sort((a, b) => a.time - b.time);
  H.order = [...H.order.slice(0, fixed), ...rest];
  H.pending = [];
  if (!cur) { beep(); $('invite').hidden = true; }
  render();
}
function release() { // Buzzer freigeben
  clearTimeout(H.timer);
  H.key++; H.order = []; H.pending = []; H.timer = 0;
  saveHost(); render();
}
function resetQuestion() { H.out = []; release(); }             // gleiche Runde, alle dürfen wieder
function newRound() { H.round++; resetQuestion(); }              // Freigabe-Schalter bleibt, wie er ist
function item(text, info, cls) {
  const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span');
  b.textContent = text; s.textContent = info; li.className = cls; li.append(b, s);
  return li;
}
function render() {
  const cur = current(), ps = [...H.players.values()], online = ps.filter(p => p.conn).length;
  const left = ps.some(p => p.conn && !H.out.includes(p)); // darf noch jemand buzzern?
  $('round').textContent = H.round;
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
      saveHost(); render();
    });
    li.append(x);
    return li;
  }));
  sendStates();
}
function sendStates() {
  const cur = current();
  for (const p of H.players.values()) if (p.conn) {
    const i = H.order.findIndex(b => b.p === p);
    send(p.conn, {t: 'state', key: H.key, score: p.score, cur: cur ? cur.p.name : '', again: H.out.length > 0, open: H.open,
      s: H.out.includes(p) ? 'wrong' : i < 0 ? 'free' : i ? 'wait' : 'turn', pos: i + 1});
  }
}

// Knöpfe und Takt, wird einmal von main.js aufgerufen
export function initHost() {
  document.addEventListener('click', () => { if (H) unlockAudio(); });
  setInterval(() => {
    if (!H) return;
    if (H.link && H.link.up && now() - H.echo > DEAD) return openHost(); // Leitung hängt, z. B. nach Bildschirmsperre
    let changed = false;
    for (const p of H.players.values()) if (p.conn && now() - p.seen > DEAD) { p.conn = null; changed = true; }
    sendAll({t: 'ping', h: now()});
    if (changed) render(); else sendStates(); // regelmäßig, falls eine Nachricht verloren ging
  }, 2000);

  $('inviteBtn').onclick = () => { $('invite').hidden = !$('invite').hidden; };
  $('right').onclick = () => { const c = current(); if (c) { c.p.score++; newRound(); } };
  $('wrong').onclick = () => { const c = current(); if (c) { H.out.push(c.p); release(); } };
  $('next').onclick = newRound;
  $('reset').onclick = resetQuestion;
  $('open').onclick = () => { H.open = !H.open; saveHost(); render(); };
  twoTap($('resetGame'), 'Alle Punkte löschen? Nochmal tippen', () => {
    for (const p of H.players.values()) p.score = 0;
    H.round = 0; newRound(); scrollTo(0, 0);
  });
  twoTap($('endBtn'), 'Wirklich beenden? Nochmal tippen', () => {
    sendAll({t: 'end'});
    const link = H.link; clearTimeout(H.timer); H = null; stayAwake(false); store.del('host2');
    if (link) link.close();
    show('home');
  });
}
