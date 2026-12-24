// Quiz: Fragensammlung, Spielstand der Tafel und ihre Darstellung (für Host und Anzeige)
export const VALUES = [100, 200, 300, 600, 1000];
const COLS = 5, KEY = 'quiz-fragen';

/* ---------- Fragensammlung (bleibt nur auf diesem Gerät) ---------- */
const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
// Bringt beliebige Daten in die feste Form 5 Kategorien x 5 Fragen
export function clean(data) {
  const cats = data && Array.isArray(data.cats) ? data.cats : [];
  return {cats: Array.from({length: COLS}, (_, c) => {
    const cat = cats[c] || {}, q = Array.isArray(cat.q) ? cat.q : [];
    return {name: text(cat.name, 30), q: VALUES.map((_, r) => ({f: text((q[r] || {}).f, 400), a: text((q[r] || {}).a, 200)}))};
  })};
}
let unsaved = null; // falls der Browser nichts speichern darf: wenigstens bis zum Neuladen merken
export function loadQuestions() { if (unsaved) return clean(unsaved); try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(); } }
export function saveQuestions(data) { try { localStorage.setItem(KEY, JSON.stringify(data)); unsaved = null; return true; } catch { unsaved = data; return false; } }
export const filled = q => !!(q.f.trim() && q.a.trim());
export const countFilled = data => data.cats.reduce((n, cat) => n + cat.q.filter(filled).length, 0);
// Liest eine Fragendatei, wirft einen Fehler, wenn sie nicht passt
export async function readFile(file) {
  const raw = JSON.parse(await file.text());
  if (!raw || !Array.isArray(raw.cats)) throw new Error('Format');
  return clean(raw);
}

/* ---------- Spielstand der Tafel ----------
   phase: lobby (Sitzung offen, noch keine Runde), board (Feld wählen), question (Frage läuft), solved (aufgelöst), end (alle Felder gespielt)
   Ein Feld hat die Nummer Kategorie * 5 + Zeile. */
export const newQuiz = data => ({cats: data.cats, done: [], sel: null, phase: 'board', chooser: null, result: null});
export const newLobby = () => ({...newQuiz({cats: []}), phase: 'lobby'});
export const between = z => z.phase === 'lobby' || z.phase === 'end'; // keine Runde läuft: Fragen dürfen geändert werden
export const total = z => countFilled(z);
export const factor = z => z.done.length >= Math.ceil(total(z) / 2) ? 2 : 1; // ab der Hälfte doppelt
export const question = z => z.sel && z.cats[z.sel.c].q[z.sel.r];
export const catName = (z, c) => z.cats[c].name.trim() || `Kategorie ${c + 1}`;

// Was die Anzeige sehen darf: die Antwort erst nach dem Auflösen
export function publicQuiz(z) {
  const q = question(z);
  return {
    phase: z.phase, cats: z.cats.map((_, c) => catName(z, c)), has: z.cats.map(cat => cat.q.map(filled)),
    done: z.done, fac: factor(z), sel: z.sel, result: z.result,
    f: q ? q.f : '', a: q && z.phase === 'solved' ? q.a : ''
  };
}

/* ---------- Tafel zeichnen ---------- */
export function drawBoard(el, b, onPick) {
  const cells = b.cats.map((name, c) => {
    const d = document.createElement('div');
    d.className = `cat c${c}`; d.textContent = name;
    return d;
  });
  VALUES.forEach((v, r) => b.cats.forEach((name, c) => {
    const d = document.createElement(onPick ? 'button' : 'div'), done = b.done.includes(c * COLS + r), has = b.has[c][r];
    d.className = `field c${c} r${r}` + (done || !has ? ' done' : '');
    d.textContent = has ? v * (done ? 1 : b.fac) : '';
    if (onPick) {
      d.disabled = done || !has;
      d.setAttribute('aria-label', `${name}, ${v * b.fac}`);
      d.onclick = () => onPick(c, r);
    }
    cells.push(d);
  }));
  el.replaceChildren(...cells);
}
