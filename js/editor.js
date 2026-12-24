// Editor: Kategorien, Fragen und Antworten eingeben, als Datei sichern und laden
import {$, show, twoTap} from './main.js?v=6';
import {VALUES, clean, countFilled, loadQuestions, readFile, saveQuestions} from './quiz.js?v=6';

let data = null, tab = 0, back = null; // back: wohin "Fertig" führt, sonst zur Startseite

export function openEditor(onDone) {
  back = onDone || null;
  $('editDone').textContent = back ? 'Zurück zur Sitzung' : 'Fertig';
  data = loadQuestions(); tab = 0;
  $('editMsg').textContent = '';
  show('edit'); draw(); scrollTo(0, 0);
}
function save() {
  if (!saveQuestions(data)) $('editMsg').textContent = 'Speichern hat nicht geklappt. Sichere die Fragen als Datei.';
  progress();
}
function progress() {
  $('editCount').textContent = `${countFilled(data)} von 25 Fragen fertig`;
  [...$('editTabs').children].forEach((b, c) => {
    b.textContent = data.cats[c].name.trim() || `Kategorie ${c + 1}`;
    b.setAttribute('aria-pressed', c === tab);
  });
}
function field(label, id, value, max, onInput) {
  const l = document.createElement('label'), t = document.createElement('textarea');
  l.append(label, t);
  t.id = id; t.rows = 2; t.maxLength = max; t.value = value;
  t.oninput = () => { onInput(t.value); save(); };
  return l;
}
function draw() {
  $('editTabs').replaceChildren(...data.cats.map((_, c) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `c${c}`;
    b.onclick = () => { tab = c; draw(); };
    return b;
  }));
  const cat = data.cats[tab];
  $('catName').value = cat.name;
  $('editQuestions').replaceChildren(...cat.q.map((q, r) => {
    const s = document.createElement('section'), h = document.createElement('h2');
    s.className = 'card'; h.textContent = `${VALUES[r]} Punkte`;
    s.append(h, field('Frage', `f${r}`, q.f, 400, v => { q.f = v; }), field('Antwort', `a${r}`, q.a, 200, v => { q.a = v; }));
    return s;
  }));
  progress();
}
const empty = () => !data.cats.some(c => c.name.trim() || c.q.some(q => q.f.trim() || q.a.trim()));

// Wird einmal von main.js aufgerufen
export function initEditor() {
  $('catName').oninput = e => { data.cats[tab].name = e.target.value; save(); };
  $('editDone').onclick = () => { if (back) back(); else { $('homeMsg').textContent = ''; show('home'); } scrollTo(0, 0); };
  $('editExport').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], {type: 'application/json'}));
    a.download = 'quizfragen.json';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  const pick = () => $('editFile').click();
  twoTap($('editImport'), 'Ersetzt alle Fragen. Nochmal tippen', pick);
  const ask = $('editImport').onclick;
  $('editImport').onclick = () => empty() ? pick() : ask(); // ohne Rückfrage, wenn nichts verloren geht
  $('editFile').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      data = await readFile(file); tab = 0; $('editMsg').textContent = 'Fragen geladen.';
      save(); draw();
    } catch { $('editMsg').textContent = 'Das ist keine gültige Fragendatei. Es wurde nichts geändert.'; }
  };
  twoTap($('editClear'), 'Wirklich alles löschen? Nochmal tippen', () => {
    data = clean(); tab = 0; $('editMsg').textContent = 'Alle Fragen gelöscht.'; save(); draw();
  });
}
