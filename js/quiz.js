// Quiz: Fragensammlung, Spielstand der Tafel und ihre Darstellung (für Host und Anzeige)
export const VALUES = [100, 200, 300, 600, 1000];
const COLS = 5, KEY = 'quiz-sammlung', OLD = 'quiz-fragen'; // OLD: früher gab es nur ein einziges Quiz

/* ---------- Quiz-Sammlung (bleibt nur auf diesem Gerät) ----------
   Gespeichert als {cur, list}: cur ist die Nummer des gewählten Quiz, list enthält {id, title, played, cats}. */
const text = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
// Bringt beliebige Daten in die feste Form 5 Kategorien x 5 Fragen
export function clean(data) {
  const cats = data && Array.isArray(data.cats) ? data.cats : [];
  return {cats: Array.from({length: COLS}, (_, c) => {
    const cat = cats[c] || {}, q = Array.isArray(cat.q) ? cat.q : [];
    return {name: text(cat.name, 30), q: VALUES.map((_, r) => ({f: text((q[r] || {}).f, 400), a: text((q[r] || {}).a, 200)}))};
  })};
}
export const filled = q => !!(q.f.trim() && q.a.trim());
export const countFilled = data => data.cats.reduce((n, cat) => n + cat.q.filter(filled).length, 0);
export const isEmpty = data => !data.cats.some(c => c.name.trim() || c.q.some(q => q.f.trim() || q.a.trim()));

let unsaved = null; // falls der Browser nichts speichern darf: wenigstens bis zum Neuladen merken
function read() {
  if (unsaved) return structuredClone(unsaved);
  const get = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
  const all = get(KEY);
  if (all && Array.isArray(all.list)) return {cur: all.cur, list: all.list.map(q => ({id: String(q.id), title: text(q.title, 40), played: !!q.played, ...clean(q)}))};
  const old = clean(get(OLD)); // Fragen aus der Zeit vor der Sammlung übernehmen
  return isEmpty(old) ? {cur: '', list: []} : {cur: 'alt', list: [{id: 'alt', title: 'Mein Quiz', played: false, ...old}]};
}
function write(all) { try { localStorage.setItem(KEY, JSON.stringify(all)); unsaved = null; return true; } catch { unsaved = all; return false; } }
const newId = () => Math.random().toString(36).slice(2, 10);
const freeTitle = (list, title) => { // "Quiz 1" gibt es schon: "Quiz 1 (2)"
  let t = title, i = 2;
  while (list.some(q => q.title === t)) t = `${title} (${i++})`;
  return t;
};
const countText = n => n === 1 ? '1 Frage' : `${n} Fragen`;
export const titleOf = q => q.title.trim() || 'Ohne Namen';
export const allQuizzes = () => read().list;
export function loadQuestions() { // das gewählte Quiz, oder ein leeres
  const all = read();
  return all.list.find(q => q.id === all.cur) || all.list[0] || {id: '', title: '', played: false, ...clean()};
}
export function saveQuestions(quiz) { // speichert und wählt es aus
  const all = read(), i = all.list.findIndex(q => q.id === quiz.id);
  if (i < 0) { quiz.id = newId(); quiz.title = quiz.title || freeTitle(all.list, 'Mein Quiz'); all.list.push(quiz); } else all.list[i] = quiz;
  all.cur = quiz.id;
  return write(all);
}
export function addQuiz(cats, title) {
  const all = read(), quiz = {id: newId(), title: freeTitle(all.list, title || 'Neues Quiz'), played: false, cats: cats || clean().cats};
  all.list.push(quiz); all.cur = quiz.id;
  return write(all);
}
export function chooseQuiz(id) { const all = read(); all.cur = id; write(all); }
export function removeQuiz(id) { const all = read(); all.list = all.list.filter(q => q.id !== id); write(all); }
export function setPlayed(id, on) { // gibt zurück, ob sich etwas geändert hat
  const all = read(), q = all.list.find(x => x.id === id);
  if (!q || q.played === on) return false;
  q.played = on; write(all);
  return true;
}
// Füllt ein Auswahlfeld mit der Sammlung, gespielte Quizze bekommen ein Häkchen
export function fillQuizSelect(select) {
  const list = allQuizzes(), sig = JSON.stringify(list.map(q => [q.id, q.title, q.played, countFilled(q)]));
  if (select.dataset.sig !== sig) { // nur bei Änderungen neu füllen, sonst schließt sich die Auswahl
    select.dataset.sig = sig;
    select.replaceChildren(...list.map(q => new Option(`${q.played ? '✓ ' : ''}${titleOf(q)} (${q.played ? 'gespielt' : countText(countFilled(q))})`, q.id)));
  }
  select.value = loadQuestions().id;
}
// Liest Fragendateien in die Sammlung ein und wählt die erste davon aus. Gibt eine Meldung für den Nutzer zurück.
export async function loadFiles(files) {
  const bad = [];
  let first = '', added = 0, known = 0, saved = true;
  for (const file of files) {
    let quiz = null;
    try {
      const raw = JSON.parse(await file.text());
      if (raw && Array.isArray(raw.cats)) quiz = {title: text(raw.title, 40).trim(), ...clean(raw)};
    } catch {}
    if (!quiz || isEmpty(quiz)) { bad.push(file.name); continue; }
    const same = allQuizzes().find(q => JSON.stringify(q.cats) === JSON.stringify(quiz.cats));
    if (same) { known++; first = first || same.id; continue; }
    const name = file.name.replace(/\.json$/i, '').replace(/[-_]+/g, ' ').trim().slice(0, 40);
    saved = addQuiz(quiz.cats, quiz.title || name.charAt(0).toUpperCase() + name.slice(1)) && saved;
    added++; first = first || loadQuestions().id;
  }
  if (first) chooseQuiz(first);
  return [added && (added === 1 ? 'Quiz geladen.' : `${added} Quizze geladen.`), known && (known === 1 ? 'Ein Quiz war schon in der Sammlung.' : `${known} Quizze waren schon in der Sammlung.`),
    bad.length && `Keine gültige Fragendatei: ${bad.join(', ')}.`, !saved && 'Dieser Browser speichert nicht, nach dem Neuladen sind die Fragen weg.'].filter(Boolean).join(' ');
}

/* ---------- Spielstand der Tafel ----------
   phase: lobby (Sitzung offen, noch keine Runde), board (Feld wählen), question (Frage läuft), solved (aufgelöst), end (alle Felder gespielt)
   Ein Feld hat die Nummer Kategorie * 5 + Zeile. */
export const newQuiz = data => ({src: data.src || data.id || '', cats: data.cats, done: [], sel: null, phase: 'board', chooser: null, result: null}); // src: Nummer in der Sammlung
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
