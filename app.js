/* Jarvis PWA: files stored on the phone (IndexedDB), voice assistant that works offline
   with built-in commands and, when online with an API key, answers anything via Claude. */
'use strict';

const $ = (id) => document.getElementById(id);
const settings = {
  get lang() { return localStorage.getItem('lang') || 'en-US'; },
  set lang(v) { localStorage.setItem('lang', v); },
  get speak() { return localStorage.getItem('speak') !== '0'; },
  set speak(v) { localStorage.setItem('speak', v ? '1' : '0'); },
  get apiKey() { return localStorage.getItem('apiKey') || ''; },
  set apiKey(v) { localStorage.setItem('apiKey', v); },
};

/* ---------- Storage (IndexedDB) ---------- */
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('jarvis', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
      d.createObjectStore('notes', { keyPath: 'id', autoIncrement: true });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function store(name, mode = 'readonly') { return (await db()).transaction(name, mode).objectStore(name); }
const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const all = async (name) => wrap((await store(name)).getAll());
const add = async (name, v) => wrap((await store(name, 'readwrite')).add(v));
const del = async (name, id) => wrap((await store(name, 'readwrite')).delete(id));
const get = async (name, id) => wrap((await store(name)).get(id));

/* ---------- Tabs, network status ---------- */
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'files') renderFiles();
  if (b.dataset.tab === 'settings') renderNotes();
});
function updateNet() {
  $('net').classList.toggle('on', navigator.onLine);
  $('net').textContent = navigator.onLine ? '● Онлайн' : '● Офлайн';
}
addEventListener('online', updateNet); addEventListener('offline', updateNet); updateNet();

/* ---------- Files ---------- */
const icon = (t = '', n = '') => t.startsWith('image/') ? '🖼️' : t.startsWith('video/') ? '🎬' : t.startsWith('audio/') ? '🎵'
  : t === 'application/pdf' ? '📕' : /\.(docx?|pages)$/i.test(n) ? '📝' : /\.(xlsx?|csv|numbers)$/i.test(n) ? '📊' : t.startsWith('text/') ? '📄' : '📦';
const size = (b) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';

$('fileInput').onchange = async (e) => {
  for (const f of e.target.files) {
    await add('files', { name: f.name, type: f.type, size: f.size, added: Date.now(), blob: f });
  }
  e.target.value = '';
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  renderFiles();
};
$('search').oninput = () => renderFiles();

async function renderFiles() {
  const q = $('search').value.trim().toLowerCase();
  const files = (await all('files')).filter((f) => !q || f.name.toLowerCase().includes(q)).sort((a, b) => b.added - a.added);
  const ul = $('fileList'); ul.innerHTML = '';
  if (!files.length) ul.innerHTML = '<li class="hint">Файл алга. Дээрх товчоор нэмнэ үү.</li>';
  for (const f of files) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="ico">${icon(f.type, f.name)}</span><div class="meta"><div class="name"></div>
      <div class="sub">${size(f.size)} · ${new Date(f.added).toLocaleDateString()}</div></div>
      <button data-a="open">Нээх</button><button data-a="share">⬆︎</button><button data-a="del">🗑</button>`;
    li.querySelector('.name').textContent = f.name;
    li.querySelector('[data-a=open]').onclick = () => openFile(f.id);
    li.querySelector('[data-a=share]').onclick = () => shareFile(f.id);
    li.querySelector('[data-a=del]').onclick = async () => { if (confirm(`"${f.name}" устгах уу?`)) { await del('files', f.id); renderFiles(); } };
    ul.appendChild(li);
  }
  if (navigator.storage && navigator.storage.estimate) {
    const { usage, quota } = await navigator.storage.estimate();
    $('usage').textContent = `${files.length} файл · ${size(usage || 0)} ашигласан / ${size(quota || 0)} боломжтой`;
  }
}

let viewerUrl;
async function openFile(id) {
  const f = await get('files', id); if (!f) return;
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = URL.createObjectURL(f.blob);
  const body = $('viewerBody'); body.innerHTML = '';
  $('viewerName').textContent = f.name;
  let el;
  if (f.type.startsWith('image/')) { el = document.createElement('img'); el.src = viewerUrl; }
  else if (f.type.startsWith('video/') || f.type.startsWith('audio/')) { el = document.createElement(f.type.startsWith('video/') ? 'video' : 'audio'); el.src = viewerUrl; el.controls = true; el.playsInline = true; }
  else if (f.type.startsWith('text/') || /\.(txt|md|json|csv|js|html|css)$/i.test(f.name)) { el = document.createElement('pre'); el.textContent = await f.blob.text(); }
  else if (f.type === 'application/pdf') { el = document.createElement('iframe'); el.src = viewerUrl; }
  else { el = document.createElement('div'); el.className = 'hint'; el.innerHTML = 'Энэ төрлийг апп дотор харуулж чадахгүй. ⬆︎ товчоор өөр аппаар нээнэ үү.'; }
  body.appendChild(el);
  $('viewer').hidden = false;
}
$('viewerClose').onclick = () => { $('viewer').hidden = true; $('viewerBody').innerHTML = ''; };

async function shareFile(id) {
  const f = await get('files', id); if (!f) return;
  const file = new File([f.blob], f.name, { type: f.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: f.name }); } catch (_) { /* cancelled */ }
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = f.name; a.click();
  }
}

/* ---------- Chat UI ---------- */
function say(text, who = 'bot') {
  const d = document.createElement('div'); d.className = 'msg ' + who; d.textContent = text;
  $('chat').appendChild(d); $('chat').scrollTop = $('chat').scrollHeight;
  if (who === 'bot') speak(text);
}
function setStatus(t, mode = '') { $('status').textContent = t; $('orb').className = 'orb ' + mode; }

/* ---------- Text to speech (works offline with the phone's built-in voices) ---------- */
function speak(text) {
  if (!settings.speak || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[*#_`]/g, ''));
  const lang = /[а-яөүё]/i.test(text) ? (settings.lang === 'mn-MN' ? 'mn-MN' : 'ru-RU') : 'en-US';
  const voices = speechSynthesis.getVoices();
  const v = voices.find((x) => x.lang.replace('_', '-').startsWith(lang.slice(0, 2)) && x.localService) ||
            voices.find((x) => x.lang.replace('_', '-').startsWith(lang.slice(0, 2)));
  if (v) u.voice = v;
  u.lang = v ? v.lang : lang; u.rate = 1.02;
  speechSynthesis.speak(u);
}

/* ---------- Speech recognition ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec, listening = false;
$('orb').onclick = () => {
  if (listening) { rec && rec.stop(); return; }
  if (!SR) { setStatus('Энэ хөтөч дуу танихгүй байна. Доор бичнэ үү.'); $('q').focus(); return; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  rec = new SR();
  rec.lang = settings.lang; rec.interimResults = true; rec.continuous = false;
  let finalText = '';
  rec.onstart = () => { listening = true; setStatus('Сонсож байна...', 'listening'); };
  rec.onresult = (e) => {
    let t = ''; for (const r of e.results) t += r[0].transcript;
    finalText = t; setStatus(t, 'listening');
  };
  rec.onerror = (e) => {
    const m = { 'not-allowed': 'Микрофоны зөвшөөрөл өгнө үү (Settings → Safari → Microphone).',
                'network': 'Дуу таних интернэт шаардлаа. Доор бичээд асууна уу.',
                'no-speech': 'Юу ч сонссонгүй.', 'language-not-supported': 'Энэ хэлийг утас танихгүй байна. Тохиргооноос English сонгоно уу.' };
    setStatus(m[e.error] || ('Алдаа: ' + e.error));
  };
  rec.onend = () => { listening = false; if (finalText.trim()) handle(finalText.trim()); else if ($('orb').classList.contains('listening')) setStatus('Товшоод ярина уу'); };
  try { rec.start(); } catch (e) { setStatus('Дахин оролдоно уу.'); }
};
$('ask').onsubmit = (e) => { e.preventDefault(); const t = $('q').value.trim(); if (t) { $('q').value = ''; handle(t); } };

/* ---------- Brain: offline commands first, then Claude when online ---------- */
const history = [];
async function handle(text) {
  say(text, 'me');
  setStatus('Бодож байна...', 'thinking');
  try {
    const local = await offlineCommand(text);
    if (local) { say(local); }
    else if (navigator.onLine && settings.apiKey) { say(await askClaude(text)); }
    else if (!settings.apiKey) { say('Би офлайн командуудыг ойлгоно (цаг, огноо, файл, тэмдэглэл, тооцоо, таймер). Бусад асуултад хариулахын тулд Тохиргоонд API key оруулна уу.'); }
    else { say('Интернэт алга байна. Офлайн үед цаг, огноо, файл, тэмдэглэл, тооцоо, таймер ажиллана.'); }
  } catch (err) { say('Алдаа гарлаа: ' + err.message); }
  setStatus('Товшоод ярина уу');
}

const has = (t, words) => words.some((w) => t.includes(w));
async function offlineCommand(raw) {
  const t = raw.toLowerCase().trim();
  const now = new Date();

  // Phone control first (calls, SMS, apps, maps, Shortcuts)
  const phone = phoneCommand(raw, t);
  if (phone) return phone;

  if (/^(hi|hello|hey)\b|jarvis$|сайн уу|сайн байна уу|привет/.test(t))
    return 'Сайн байна уу! Би Jarvis. Юугаар туслах вэ?';

  if (has(t, ['what time', 'time is it', 'цаг хэд', 'хэдэн цаг', 'который час', 'сколько времени']))
    return `Одоо ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} болж байна.`;

  if (t.split(' ').length <= 6 && has(t, ['date', 'what day', 'today', 'өнөөдөр', 'огноо', 'хэдний өдөр', 'какое число', 'сегодня']))
    return `Өнөөдөр ${now.toLocaleDateString('mn-MN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`;

  // Remember a note
  let m = raw.match(/^(?:remember|note|тэмдэглэ|санаарай|запомни)[:,]?\s+(.+)/i);
  if (m) { await add('notes', { text: m[1], added: Date.now() }); return `Тэмдэглэлээ: "${m[1]}"`; }

  if (has(t, ['my notes', 'show notes', 'тэмдэглэл', 'заметки'])) {
    const n = await all('notes');
    return n.length ? 'Таны тэмдэглэлүүд:\n' + n.map((x, i) => `${i + 1}. ${x.text}`).join('\n') : 'Тэмдэглэл алга байна.';
  }

  // Open a file by name
  m = raw.match(/^(?:open|show me|нээ|нээгээрэй|открой)\s+(.+)/i) || raw.match(/^(.+?)\s+(?:нээ|нээгээрэй)$/i);
  if (m) {
    const q = m[1].toLowerCase().replace(/^(the|file|файл)\s+/, '');
    const f = (await all('files')).find((x) => x.name.toLowerCase().includes(q));
    if (f) { openFile(f.id); return `"${f.name}" нээж байна.`; }
    return `"${m[1]}" нэртэй файл олдсонгүй.`;
  }

  if (t.split(' ').length <= 4 && has(t, ['files', 'файлууд', 'файл', 'list files', 'файлы'])) {
    const files = await all('files');
    if (!files.length) return 'Одоогоор файл хадгалаагүй байна.';
    return `Танд ${files.length} файл байна:\n` + files.slice(0, 15).map((f) => '• ' + f.name).join('\n');
  }

  // Timer
  m = t.match(/(?:timer|таймер)\D*(\d+)\s*(sec|second|секунд|min|minute|минут|hour|цаг)?/) || t.match(/(\d+)\s*(sec|second|секунд|min|minute|минут)\S*\s*(?:timer|таймер)/);
  if (m) {
    const n = +m[1], unit = m[2] || 'min';
    const ms = n * (/sec|сек/.test(unit) ? 1000 : /hour|цаг/.test(unit) ? 3600000 : 60000);
    setTimeout(() => { say('⏰ Таймер дууслаа!'); if (navigator.vibrate) navigator.vibrate([400, 200, 400]); }, ms);
    return `${n} ${/sec|сек/.test(unit) ? 'секунд' : /hour|цаг/.test(unit) ? 'цаг' : 'минут'}ын таймер эхэллээ. (Апп нээлттэй байх ёстой.)`;
  }

  // Math
  let expr = t.replace(/^(calculate|compute|what is|what's|тооцоол|бод|сколько будет)\s*/, '')
    .replace(/plus|нэмэх|плюс/g, '+').replace(/minus|хасах|минус/g, '-')
    .replace(/times|multiplied by|x|үржих|умножить на/g, '*').replace(/divided by|хуваах|разделить на/g, '/')
    .replace(/[=?]/g, '').replace(/,/g, '.').trim();
  if (/^[\d\s+\-*/().%^]+$/.test(expr) && /\d/.test(expr) && /[+\-*/%^]/.test(expr)) {
    try {
      const v = Function('"use strict";return (' + expr.replace(/\^/g, '**') + ')')();
      if (Number.isFinite(v)) return `${expr} = ${+v.toFixed(10)}`;
    } catch (_) { /* not math */ }
  }
  return null;
}

/* ---------- Phone control ----------
   A web app cannot touch iPhone settings directly, so it hands off to iOS:
   tel:/sms:/maps links, app URL schemes, and Apple Shortcuts (shortcuts://run-shortcut),
   which can do almost anything on the phone (flashlight, alarm, Wi-Fi, music, camera...). */
function launch(url) {
  setTimeout(() => { location.href = url; }, 900); // let Jarvis start speaking first
}
function runShortcut(name, input) {
  let url = 'shortcuts://run-shortcut?name=' + encodeURIComponent(name);
  if (input) url += '&input=text&text=' + encodeURIComponent(input);
  launch(url);
}
const APPS = {
  'youtube': 'youtube://', 'instagram': 'instagram://', 'facebook': 'fb://', 'messenger': 'fb-messenger://',
  'whatsapp': 'whatsapp://', 'telegram': 'tg://', 'spotify': 'spotify://', 'tiktok': 'snssdk1233://',
  'gmail': 'googlegmail://', 'google maps': 'comgooglemaps://', 'maps': 'maps://', 'газрын зураг': 'maps://',
  'music': 'music://', 'дуу': 'music://', 'photos': 'photos-redirect://', 'зураг': 'photos-redirect://',
  'calendar': 'calshow://', 'календарь': 'calshow://', 'mail': 'message://', 'facetime': 'facetime://',
  'notes': 'mobilenotes://', 'settings': 'App-prefs:', 'тохиргоо': 'App-prefs:', 'app store': 'itms-apps://',
  'shortcuts': 'shortcuts://', 'safari': 'x-web-search://', 'chrome': 'googlechrome://', 'x': 'twitter://', 'twitter': 'twitter://',
};
// Phrases that run a named Shortcut. The user makes a Shortcut with exactly this name once.
const SHORTCUTS = [
  { re: /(flashlight|torch|гар чийдэн|гэрэл)\s*(on|асаа)|(turn on|асаа).*(flashlight|гэрэл)/, name: 'Flashlight On', say: 'Гэрэл асааж байна.' },
  { re: /(flashlight|torch|гар чийдэн|гэрэл)\s*(off|унтраа)|(turn off|унтраа).*(flashlight|гэрэл)/, name: 'Flashlight Off', say: 'Гэрэл унтрааж байна.' },
  { re: /(wi-?fi|вайфай)\s*(on|асаа)/, name: 'Wifi On', say: 'Wi-Fi асааж байна.' },
  { re: /(wi-?fi|вайфай)\s*(off|унтраа)/, name: 'Wifi Off', say: 'Wi-Fi унтрааж байна.' },
  { re: /(bluetooth|блютүүт)\s*(on|асаа)/, name: 'Bluetooth On', say: 'Bluetooth асааж байна.' },
  { re: /(bluetooth|блютүүт)\s*(off|унтраа)/, name: 'Bluetooth Off', say: 'Bluetooth унтрааж байна.' },
  { re: /(do not disturb|бүү саад|focus)/, name: 'Do Not Disturb', say: 'Do Not Disturb горим.' },
  { re: /(take (a )?photo|camera|камер|зураг ав)/, name: 'Camera', say: 'Камер нээж байна.' },
  { re: /(screenshot|дэлгэцний зураг)/, name: 'Screenshot', say: 'Дэлгэцний зураг авч байна.' },
  { re: /(brightness|гэрэлтүүлэг)\s*(\d+)/, name: 'Brightness', input: (m) => m[2], say: 'Гэрэлтүүлэг тохируулж байна.' },
  { re: /(volume|дуу)\s*(\d+)/, name: 'Volume', input: (m) => m[2], say: 'Дууны түвшин тохируулж байна.' },
  { re: /(?:alarm|wake me( up)? at|сэрүүлэг)\s*(?:at|on)?\s*([\d:.]+\s*(am|pm)?)/, name: 'Alarm', input: (m) => m[2], say: 'Сэрүүлэг тавьж байна.' },
  { re: /(battery|батерей|цэнэг)/, name: 'Battery', say: 'Батерейг шалгаж байна.' },
];

function phoneCommand(raw, t) {
  let m;
  // Call: number goes straight to the dialer, a name goes to the "Call" Shortcut (looks up contacts)
  if ((m = raw.match(/^(?:call|dial|залга(?:аарай|х)?|позвони)\s+(.+)/i)) || (m = raw.match(/^(.+?)\s+(?:руу|рүү)\s+залга/i))) {
    const who = m[1].trim(); const num = who.replace(/[^\d+]/g, '');
    if (num.length >= 4 && num.length >= who.replace(/\s/g, '').length - 1) { launch('tel:' + num); return `${num} руу залгаж байна.`; }
    runShortcut('Call', who); return `${who} руу залгаж байна.`;
  }
  // SMS: "message 99112233 hello" / "text mom hello" / "мессеж 9911 сайн уу"
  if ((m = raw.match(/^(?:message|text|sms|мессеж(?:\s+бич)?|напиши)\s+(\+?[\d\s-]{4,}|\S+)\s*(.*)$/i))) {
    const to = m[1].trim(), body = m[2].trim(), num = to.replace(/[^\d+]/g, '');
    if (num.length >= 4) { launch('sms:' + num + (body ? '&body=' + encodeURIComponent(body) : '')); return `${num} руу мессеж бэлдлээ.`; }
    runShortcut('Message', body ? `${to}|${body}` : to); return `${to} руу мессеж бэлдэж байна.`;
  }
  // Navigation
  if ((m = raw.match(/^(?:navigate to|directions to|take me to|чиглэл|хүргэ|замчил)\s+(.+)/i))) {
    launch('maps://?daddr=' + encodeURIComponent(m[1])); return `${m[1]} руу чиглэл гаргаж байна.`;
  }
  // Web search
  if ((m = raw.match(/^(?:search|google|look up|хайлт|хай(?:гаарай)?)\s+(.+)/i))) {
    launch('https://www.google.com/search?q=' + encodeURIComponent(m[1])); return `"${m[1]}" хайж байна.`;
  }
  // Play music via the "Play" Shortcut
  if ((m = raw.match(/^(?:play|тоглуул|дуу тавь)\s+(.+)/i))) { runShortcut('Play', m[1]); return `${m[1]} тоглуулж байна.`; }
  // Any Shortcut by name: "run Good Morning" / "ажиллуул Good Morning"
  if ((m = raw.match(/^(?:run|shortcut|ажиллуул)\s+(.+)/i))) { runShortcut(m[1].trim()); return `"${m[1].trim()}" shortcut ажиллуулж байна.`; }
  // Fixed phone actions via Shortcuts
  for (const s of SHORTCUTS) {
    if ((m = t.match(s.re))) { runShortcut(s.name, s.input ? s.input(m) : ''); return s.say; }
  }
  // Open an app: "open youtube" / "youtube нээ"
  if ((m = t.match(/^(?:open|launch|нээ|открой)\s+(.+)/) || t.match(/^(.+?)\s+(?:нээ|нээгээрэй)$/))) {
    const name = m[1].trim();
    const key = Object.keys(APPS).find((k) => name === k || name.startsWith(k + ' ') || name.endsWith(' ' + k));
    if (key) { launch(APPS[key]); return `${key} нээж байна.`; }
  }
  return null;
}

/* ---------- Claude (online) ---------- */
async function askClaude(text) {
  const files = (await all('files')).map((f) => f.name).slice(0, 50);
  const notes = (await all('notes')).map((n) => n.text).slice(-20);
  history.push({ role: 'user', content: text });
  while (history.length > 20) history.shift();
  if (history[0].role !== 'user') history.shift();

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': settings.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-opus-5-5',
      max_tokens: 4096,
      output_config: { effort: 'low' },
      fallbacks: 'default',
      system: 'You are Jarvis, a helpful voice assistant on the user\'s phone. Answers are read aloud, so keep them short (1-3 sentences), plain text, no markdown. ' +
        'Reply in the language the user writes in (Mongolian, English or Russian). ' +
        `User's stored files: ${files.join(', ') || 'none'}. User's notes: ${notes.join(' | ') || 'none'}. Current time: ${new Date().toString()}.`,
      messages: history,
    }),
  });
  const data = await res.json();
  if (!res.ok) { history.pop(); throw new Error(data.error ? data.error.message : res.status); }
  if (data.stop_reason === 'refusal') { history.pop(); return 'Уучлаарай, энэ асуултад хариулж чадахгүй.'; }
  const answer = data.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  history.push({ role: 'assistant', content: answer || '...' });
  return answer || '...';
}

/* ---------- Settings & notes ---------- */
$('lang').value = settings.lang;
$('lang').onchange = (e) => settings.lang = e.target.value;
$('speak').checked = settings.speak;
$('speak').onchange = (e) => settings.speak = e.target.checked;
$('apiKey').value = settings.apiKey;
$('saveKey').onclick = () => { settings.apiKey = $('apiKey').value.trim(); alert('Хадгаллаа'); };
async function renderNotes() {
  const ul = $('notes'); ul.innerHTML = '';
  const n = await all('notes');
  if (!n.length) ul.innerHTML = '<li class="hint">"Remember ..." эсвэл "тэмдэглэ ..." гэж хэлээд нэмнэ.</li>';
  for (const x of n) {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button>🗑</button>';
    li.querySelector('span').textContent = x.text;
    li.querySelector('button').onclick = async () => { await del('notes', x.id); renderNotes(); };
    ul.appendChild(li);
  }
}

/* ---------- Install tip + service worker ---------- */
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent) && !localStorage.getItem('tipDone')) $('installTip').hidden = false;
$('tipClose').onclick = () => { $('installTip').hidden = true; localStorage.setItem('tipDone', '1'); };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
if ('speechSynthesis' in window) speechSynthesis.getVoices();

say('Сайн байна уу! Би Jarvis. Дугуйг товшоод ярина уу, эсвэл доор бичнэ үү.');
