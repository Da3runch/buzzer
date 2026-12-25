// Editor: Kategorien, Fragen und Antworten eingeben, als Datei sichern und laden
import {$, show, twoTap} from './main.js?v=11';
import {VALUES, addQuiz, chooseQuiz, countFilled, fillQuizSelect, isEmpty, loadFiles, loadQuestions, removeQuiz, saveQuestions, titleOf} from './quiz.js?v=11';

let data = null, tab = 0, back = null; // back: wohin "Fertig" führt, sonst zur Startseite

export function openEditor(onDone) {
  back = onDone || null;
  $('editDone').textContent = back ? 'Zurück zur Sitzung' : 'Fertig';
  $('editMsg').textContent = '';
  show('edit'); reload(); scrollTo(0, 0);
}
function reload(msg) { // das gewählte Quiz aus der Sammlung zeigen
  data = loadQuestions(); tab = 0;
  if (msg) $('editMsg').textContent = msg;
  draw();
}
function save() {
  $('editMsg').textContent = saveQuestions(data) ? '' : 'Speichern hat nicht geklappt. Sichere die Fragen als Datei.';
  progress();
}
function progress() {
  fillQuizSelect($('editQuiz'));
  $('editPick').hidden = !$('editQuiz').options.length;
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
  $('quizTitle').value = data.title; $('quizPlayed').checked = data.played;
  $('catName').value = cat.name;
  $('editQuestions').replaceChildren(...cat.q.map((q, r) => {
    const s = document.createElement('section'), h = document.createElement('h2');
    s.className = 'card'; h.textContent = `${VALUES[r]} Punkte`;
    s.append(h, field('Frage', `f${r}`, q.f, 400, v => { q.f = v; }), field('Antwort', `a${r}`, q.a, 200, v => { q.a = v; }));
    return s;
  }));
  progress();
}

// Wird einmal von main.js aufgerufen
export function initEditor() {
  $('catName').oninput = e => { data.cats[tab].name = e.target.value; save(); };
  $('editDone').onclick = () => { if (back) back(); else { $('homeMsg').textContent = ''; show('home'); } scrollTo(0, 0); };
  $('editQuiz').onchange = e => { chooseQuiz(e.target.value); $('editMsg').textContent = ''; reload(); };
  $('quizTitle').oninput = e => { data.title = e.target.value; save(); };
  $('quizPlayed').onchange = e => { data.played = e.target.checked; save(); };
  $('editNew').onclick = () => { // ein noch leeres Quiz nicht verdoppeln
    if (data.id && isEmpty(data)) { $('editMsg').textContent = 'Dieses Quiz ist noch leer, schreib einfach los.'; return; }
    addQuiz(); reload('Neues Quiz angelegt.');
  };
  $('editExport').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({title: titleOf(data), cats: data.cats}, null, 1)], {type: 'application/json'}));
    a.download = `${titleOf(data).replace(/[^\wäöüßÄÖÜ -]/g, '').trim() || 'quizfragen'}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  $('editImport').onclick = () => $('editFile').click();
  $('editFile').onchange = async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (files.length) reload(await loadFiles(files));
  };
  twoTap($('editClear'), 'Wirklich löschen? Nochmal tippen', () => { removeQuiz(data.id); reload('Quiz gelöscht.'); });
}
