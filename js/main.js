// Start der App und gemeinsame Helfer.
// host*.js, buzzer.js, anzeige.js und editor.js nutzen die Helfer von hier. Damit das trotz gegenseitigem Import klappt,
// tun sie beim Laden selbst nichts, sondern erst in ihrer init-Funktion.
//
// Nach einer Änderung an CSS oder JS: alle "?v=12" in index.html und js/ gemeinsam hochzählen,
// sonst mischen Browser alte und neue Dateien.
import {CODE} from './verbindung.js?v=12';
import {initHost, startHost, resumeLast} from './host.js?v=12';
import {lastSession} from './host-stand.js?v=12';
import {initBuzzer, join} from './buzzer.js?v=12';
import {initAnzeige, watch} from './anzeige.js?v=12';
import {initEditor, openEditor} from './editor.js?v=12';

/* ---------- Helfer ---------- */
export const $ = id => document.getElementById(id);
export const store = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { sessionStorage.removeItem(k); } catch {} }
};
export const show = id => {
  for (const m of ['home', 'host', 'play', 'edit', 'view']) $(m).hidden = m !== id;
  if (id === 'home') drawResume();
};
function drawResume() { // Angebot, die letzte Sitzung als Host fortzusetzen
  const s = lastSession();
  $('resume').hidden = !s;
  if (s) $('resumeInfo').textContent = `Mit ${s.players.map(p => p.name).join(', ')}, zuletzt um ${new Date(s.at).toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})} Uhr`;
}

// Bildschirm anlassen (nur über HTTPS verfügbar)
let awake = false;
const keepAwake = async () => {
  if (awake && document.visibilityState === 'visible') try { await navigator.wakeLock.request('screen'); } catch {}
};
export function stayAwake(on) { awake = on; keepAwake(); }

// Zweimal tippen statt Rückfrage-Dialog
export function twoTap(btn, ask, fn) {
  const text = btn.textContent; let armed = false;
  btn.onclick = () => {
    if (armed) { armed = false; btn.textContent = text; return fn(); }
    armed = true; btn.textContent = ask;
    setTimeout(() => { armed = false; btn.textContent = text; }, 2500);
  };
}

/* ---------- Start ---------- */
function libsOk() {
  const ok = typeof mqtt !== 'undefined' && typeof qrcode !== 'undefined';
  if (!ok) $('homeMsg').textContent = 'Die Seite wurde nicht vollständig geladen. Prüfe das Internet und lade sie neu.';
  return ok;
}
document.addEventListener('visibilitychange', keepAwake);
initHost();
initBuzzer();
initAnzeige();
initEditor();
$('resumeBtn').onclick = async () => { if (libsOk()) $('homeMsg').textContent = await resumeLast(); };
$('hostBtn').onclick = () => { if (libsOk()) startHost(); };
$('editBtn').onclick = () => openEditor();
$('quizBtn').onclick = () => { $('homeMsg').textContent = ''; if (libsOk()) startHost(null, true); }; // Fragen kommen erst in der Sitzung
const typedCode = () => $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
$('viewBtn').onclick = () => {
  if (!CODE.test(typedCode())) { $('homeMsg').textContent = 'Bitte zuerst den 10-stelligen Code eingeben.'; return; }
  if (libsOk()) watch(typedCode());
};
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const code = typedCode(), name = $('name').value.trim();
  if (!CODE.test(code) || !name) { $('homeMsg').textContent = 'Bitte den 10-stelligen Code und einen Namen eingeben.'; return; }
  if (libsOk()) join(code, name);
};
const fromHash = () => {
  const code = location.hash.slice(1).toUpperCase();
  if (!CODE.test(code)) return null;
  $('code').value = code.slice(0, 5) + '-' + code.slice(5);
  return code;
};
addEventListener('hashchange', fromHash);
try { $('name').value = localStorage.getItem('buzzer-name') || ''; } catch {}
const linkCode = fromHash(), oldHost = store.get('host2'), oldClient = store.get('client2'), oldView = store.get('view2');
drawResume();
if (oldHost && libsOk()) startHost(oldHost);                       // Host hat neu geladen
else if (oldView && (!linkCode || linkCode === oldView.code) && libsOk()) watch(oldView.code);
else if (oldClient && (!linkCode || linkCode === oldClient.code) && libsOk()) join(oldClient.code, oldClient.name, oldClient.id);
