const $ = s => document.querySelector(s);
const MODEL = 'gemini-flash-latest';
const ld = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const sv = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let cfg = ld('sb_cfg', { proxy: '', key: '', lang: 'en' });

const LANG = {
  en: 'English',
  ur: 'Urdu (written in Urdu script)',
  ro: 'Roman Urdu (Urdu written in English letters)'
};
const VOICE = { en: 'en-US', ur: 'ur-PK', ro: 'en-IN' };

const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fmt = t => esc(t).replace(/^\* /gm, '• ').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
const b64 = f => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = no;
  r.readAsDataURL(f);
});

/* ---------- Gemini call (via proxy, or your own key on your own device) ---------- */
async function ai(contents, { system = '', json = false } = {}) {
  const body = {
    contents,
    systemInstruction: { parts: [{ text: `${system}\nAlways reply in ${LANG[cfg.lang]}.` }] }
  };
  if (json) body.generationConfig = { responseMimeType: 'application/json' };
  const opt = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  let url;
  if (cfg.proxy) url = cfg.proxy;
  else if (cfg.key) {
    url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
    opt.headers['x-goog-api-key'] = cfg.key;
  } else throw new Error('Open Settings (⚙) and add your proxy URL or API key first.');
  let r, d;
  try { r = await fetch(url, opt); d = await r.json(); }
  catch { throw new Error('Network problem. Check your connection and the proxy URL.'); }
  if (!r.ok) throw new Error(d.error?.message || 'The AI request failed.');
  const t = d.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
  if (!t) throw new Error('No answer came back. Try rephrasing.');
  return t;
}

/* ---------- Voice ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(cb) {
  if (!SR) return alert('Voice input is not supported in this browser. Try Chrome on Android.');
  const r = new SR();
  r.lang = VOICE[cfg.lang];
  r.onresult = e => cb(e.results[0][0].transcript);
  r.start();
}
function speak(t) {
  if (!('speechSynthesis' in window)) return alert('Read-aloud is not supported in this browser.');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t.replace(/[*#]/g, ''));
  u.lang = VOICE[cfg.lang];
  speechSynthesis.speak(u);
}

/* ---------- Chat + Teacher (same component, different instructions) ---------- */
const views = {};
function chatView(id, system, hint) {
  const root = $('#' + id);
  root.innerHTML = `<div class="msgs"></div>
    <div class="bar">
      <button class="ic mic" aria-label="Voice input">🎤</button>
      <button class="ic new" aria-label="New conversation">✚</button>
      <textarea rows="1" placeholder="${hint}"></textarea>
      <button class="ic go" aria-label="Send">➤</button>
    </div>`;
  const box = root.querySelector('.msgs'), ta = root.querySelector('textarea');
  let chat, busy = false;

  const fresh = () => {
    chat = { id: Date.now(), mode: id, title: '', msgs: [] };
    box.innerHTML = `<p class="hint">${hint}</p>`;
  };
  const add = (role, text) => {
    box.querySelector('.hint')?.remove();
    const el = document.createElement('div');
    el.className = 'm ' + (role === 'user' ? 'user' : 'ai');
    el.dir = 'auto';
    el._t = text;
    el.innerHTML = fmt(text);
    if (role !== 'user') el.insertAdjacentHTML('beforeend', '<button class="spk" aria-label="Read aloud">🔊</button>');
    box.appendChild(el);
    box.scrollTop = box.scrollHeight;
    return el;
  };
  const save = () => {
    if (!chat.title) chat.title = chat.msgs[0].text.slice(0, 40);
    const all = ld('sb_chats', []).filter(c => c.id !== chat.id);
    all.unshift(chat);
    sv('sb_chats', all.slice(0, 50));
  };
  async function send() {
    const t = ta.value.trim();
    if (!t || busy) return;
    busy = true; ta.value = '';
    chat.msgs.push({ role: 'user', text: t });
    add('user', t);
    const el = add('ai', '…');
    try {
      const out = await ai(chat.msgs.map(m => ({ role: m.role, parts: [{ text: m.text }] })), { system });
      chat.msgs.push({ role: 'model', text: out });
      el.remove(); add('model', out);
      save();
    } catch (e) {
      chat.msgs.pop();
      el.textContent = '⚠ ' + e.message;
      ta.value = t;
    }
    busy = false;
  }

  root.querySelector('.go').onclick = send;
  root.querySelector('.new').onclick = fresh;
  root.querySelector('.mic').onclick = () => listen(t => { ta.value = (ta.value + ' ' + t).trim(); });
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && innerWidth > 700) { e.preventDefault(); send(); } };
  box.onclick = e => { if (e.target.classList.contains('spk')) speak(e.target.parentElement._t); };
  fresh();
  views[id] = {
    load(c) { chat = c; box.innerHTML = ''; c.msgs.forEach(m => add(m.role, m.text)); }
  };
}

chatView('chat',
  'You are StudyBuddy, a friendly AI study assistant. Be clear and concise.',
  'Ask me anything about your studies.');
chatView('teach',
  'You are a patient teacher. Explain the topic step by step: short numbered steps in simple words, one easy example, then a one-line recap.',
  'Type a topic and I will teach it step by step.');

/* ---------- Summarizer ---------- */
$('#sumFile').onchange = async e => {
  const f = e.target.files[0];
  if (f && f.name.toLowerCase().endsWith('.txt')) $('#sumText').value = await f.text();
};
$('#sumGo').onclick = async () => {
  const f = $('#sumFile').files[0], txt = $('#sumText').value.trim();
  const pdf = f && f.name.toLowerCase().endsWith('.pdf');
  const out = $('#sumOut'), btn = $('#sumGo');
  if (!pdf && !txt) return alert('Paste some text or choose a PDF first.');
  if (pdf && f.size > 10e6) return alert('This PDF is over 10 MB. Choose a smaller file.');
  const parts = [];
  if (pdf) parts.push({ inline_data: { mime_type: 'application/pdf', data: await b64(f) } });
  parts.push({ text: 'Summarize this in a 2-3 sentence overview followed by clear bullet points of the key ideas.' + (pdf ? '' : '\n\n' + txt) });
  btn.disabled = true; out.hidden = false; out.textContent = 'Summarizing…';
  try {
    const r = await ai([{ role: 'user', parts }], { system: 'You are an expert summarizer.' });
    out.dir = 'auto'; out._t = r;
    out.innerHTML = fmt(r) + '<button class="spk" aria-label="Read aloud">🔊</button>';
    out.querySelector('.spk').onclick = () => speak(r);
  } catch (e) { out.textContent = '⚠ ' + e.message; }
  btn.disabled = false;
};

/* ---------- Quiz ---------- */
function showQuiz(qs, topic) {
  const out = $('#quizOut');
  let done = 0, score = 0;
  out.innerHTML = `<p class="note" id="qScore">Score: 0 / ${qs.length}</p>`;
  qs.forEach((q, i) => {
    const d = document.createElement('div');
    d.className = 'card'; d.style.marginTop = '12px';
    d.innerHTML = `<p dir="auto"><b>${i + 1}. ${esc(q.q)}</b></p>` +
      q.options.map((o, j) => `<button class="opt" data-j="${j}" dir="auto">${esc(String(o))}</button>`).join('') +
      '<p class="exp" dir="auto" hidden></p>';
    d.onclick = e => {
      const b = e.target.closest('.opt');
      if (!b || d.dataset.done) return;
      d.dataset.done = 1;
      d.querySelectorAll('.opt').forEach((x, k) => { x.disabled = true; if (k === q.answer) x.classList.add('ok'); });
      if (+b.dataset.j === q.answer) score++; else b.classList.add('bad');
      const ex = d.querySelector('.exp');
      ex.hidden = false; ex.textContent = '💡 ' + (q.explanation || '');
      done++;
      $('#qScore').textContent = `Score: ${score} / ${qs.length}`;
      if (done === qs.length) {
        out.insertAdjacentHTML('beforeend', `<div class="card final" style="margin-top:12px">Final score: ${score} / ${qs.length}</div>`);
        const h = ld('sb_quiz', []);
        h.unshift({ topic: topic.slice(0, 40), score, total: qs.length, ts: Date.now() });
        sv('sb_quiz', h.slice(0, 50));
      }
    };
    out.appendChild(d);
  });
}
$('#quizGo').onclick = async () => {
  const topic = $('#quizTopic').value.trim(), n = $('#quizN').value, btn = $('#quizGo');
  if (!topic) return alert('Type a topic or paste notes first.');
  btn.disabled = true; $('#quizOut').innerHTML = '<p class="note">Making your quiz…</p>';
  try {
    const raw = await ai([{ role: 'user', parts: [{ text:
      `Create ${n} multiple-choice questions about the topic or notes below. Each has exactly 4 options. ` +
      `Return ONLY a JSON array like [{"q":"...","options":["A","B","C","D"],"answer":0,"explanation":"..."}] ` +
      `where answer is the 0-based index of the correct option. Keep the JSON keys in English.\n\n${topic}` }] }],
      { system: 'You write accurate study quizzes.', json: true });
    let qs;
    try { qs = JSON.parse(raw.replace(/```json|```/g, '').trim()); } catch { throw new Error('The quiz could not be read. Try again.'); }
    qs = (Array.isArray(qs) ? qs : []).filter(q => q.q && Array.isArray(q.options) && q.options.length === 4 && q.answer >= 0 && q.answer < 4);
    if (!qs.length) throw new Error('The quiz could not be built. Try again.');
    showQuiz(qs, topic);
  } catch (e) { $('#quizOut').innerHTML = `<p class="note">⚠ ${esc(e.message)}</p>`; }
  btn.disabled = false;
};

/* ---------- History ---------- */
function renderHist() {
  const c = ld('sb_chats', []), q = ld('sb_quiz', []);
  const day = ts => new Date(ts).toLocaleDateString();
  $('#hist').innerHTML =
    '<h2>Conversations</h2>' +
    (c.map(x => `<div class="card row item" data-id="${x.id}"><span dir="auto">${x.mode === 'teach' ? '🎓' : '💬'} ${esc(x.title)}<small>${day(x.id)}</small></span><button class="del" data-id="${x.id}" aria-label="Delete">✕</button></div>`).join('') ||
      '<p class="note">Nothing saved yet. Start a chat and it will appear here.</p>') +
    '<h2>Quiz results</h2>' +
    (q.map(x => `<div class="card row"><span dir="auto">🧠 ${esc(x.topic)}<small class="note" style="display:block">${day(x.ts)}</small></span><b>${x.score}/${x.total}</b></div>`).join('') ||
      '<p class="note">No quizzes taken yet.</p>') +
    '<button class="btn ghost" id="clr">Clear all history</button>';
}
$('#hist').onclick = e => {
  if (e.target.id === 'clr') {
    if (confirm('Delete all saved chats and quiz results?')) { sv('sb_chats', []); sv('sb_quiz', []); renderHist(); }
    return;
  }
  const del = e.target.closest('.del');
  if (del) { sv('sb_chats', ld('sb_chats', []).filter(c => String(c.id) !== del.dataset.id)); renderHist(); return; }
  const it = e.target.closest('.item');
  if (it) {
    const c = ld('sb_chats', []).find(x => String(x.id) === it.dataset.id);
    if (c) { views[c.mode].load(c); show(c.mode); }
  }
};

/* ---------- Navigation + settings ---------- */
function show(id) {
  document.querySelectorAll('main>section').forEach(s => s.classList.toggle('on', s.id === id));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === id));
  if (id === 'hist') renderHist();
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => show(b.dataset.v));
$('#gear').onclick = () => show('set');
$('#lang').value = cfg.lang;
$('#lang').onchange = e => { cfg.lang = e.target.value; sv('sb_cfg', cfg); };
$('#cfgProxy').value = cfg.proxy;
$('#cfgKey').value = cfg.key;
$('#cfgSave').onclick = () => {
  cfg.proxy = $('#cfgProxy').value.trim();
  cfg.key = $('#cfgKey').value.trim();
  sv('sb_cfg', cfg);
  alert('Saved.');
  show('chat');
};

show('chat');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
