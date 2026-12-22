(() => {
'use strict';
/* ============================== helpers ============================== */
const $ = id => document.getElementById(id);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plain = s => String(s || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*#`_>~]/g, '').replace(/\s+/g, ' ').trim();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pick = a => a[Math.floor(Math.random() * a.length)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('prep_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('prep_' + k, JSON.stringify(v)); } catch (e) {} }
};
const ANDROID = /Android/i.test(navigator.userAgent);
const fmtT = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3400); }
const band = s => s >= 80 ? ['Strong', 'ok'] : s >= 65 ? ['Good', 'ok'] : s >= 50 ? ['Developing', 'warn'] : ['Needs work', 'bad'];
const cls10 = s => s >= 7 ? 'ok' : s >= 4.5 ? 'warn' : 'bad';

/* ============================== settings ============================== */
const DEF = { lang: 'Hinglish', prov: 'puter', gkey: '', gmodel: 'gemini-flash-latest', speed: 'fast', pmodel: '', voiceOut: true, voiceName: '', rate: 1, micLang: 'auto', pause: 2500, coach: true, askSpeak: true };
const ST = {}; Object.keys(DEF).forEach(k => ST[k] = store.get(k, DEF[k]));
const setCfg = (k, v) => { ST[k] = v; store.set(k, v); };
const LR = {
  Hinglish: 'Speak in natural Hinglish, the way educated Indians talk: Hindi words MUST be written in Devanagari script (e.g. "आपका experience कैसा रहा?"), while English/technical words stay in Latin letters. Never write Hindi in Roman letters, because the text-to-speech voice cannot pronounce it correctly.',
  Hindi: 'Speak in simple spoken Hindi written in Devanagari script; keep well-known technical terms in English.',
  English: 'Speak in clear, simple Indian English.'
};
const FB = {
  Hinglish: 'Write all text values in Hinglish (Hindi in Roman letters mixed with English).',
  Hindi: 'Write all text values in Hindi (Devanagari), keeping technical terms in English.',
  English: 'Write all text values in clear, simple English.'
};
const langRule = () => LR[ST.lang] || LR.Hinglish;
const fbRule = () => FB[ST.lang] || FB.Hinglish;
const ttsLang = () => ST.lang === 'English' ? 'en-IN' : 'hi-IN';
const srLang = () => ST.micLang === 'hi' ? 'hi-IN' : ST.micLang === 'en' ? 'en-IN' : (ST.lang === 'Hindi' ? 'hi-IN' : 'en-IN');

/* ============================== AI layer ============================== */
function aiErr(e) {
  const raw = e && (e.message || (e.error && (e.error.message || e.error)) || (typeof e === 'string' ? e : '')) || '';
  const msg = String(raw), code = e && e.code;
  if (code === 'nokey') return msg;
  if (code === 'rate' || /429|quota|rate.?limit|too many/i.test(msg)) return 'Free limit abhi poori ho gayi — thodi der baad try karo, ya Settings me doosra AI engine chuno.';
  if (code === 'key' || /api key|permission|forbidden/i.test(msg)) return 'Gemini API key galat lag rahi hai. Settings me sahi key daalo.';
  if (/insufficient|funds|credit|balance|usage.?limit/i.test(msg)) return 'Puter ki free monthly limit khatam ho gayi. Settings me Gemini key use karo, ya baad me try karo.';
  if (/auth|sign.?in|401|popup/i.test(msg)) return 'Pehle Puter se sign in karo (Settings → Sign in).';
  if (!code && /fetch|network|failed to/i.test(msg)) return 'Internet connection check karo aur dobara try karo.';
  return 'Kuch gadbad hui: ' + (msg.slice(0, 160) || 'dobara try karo');
}
const puterSigned = () => { try { return !!(window.puter && puter.auth && puter.auth.isSignedIn() === true); } catch (e) { return false; } };
const puterModel = () => ST.speed === 'fast' ? 'gemini-3.5-flash-lite' : ST.speed === 'custom' ? String(ST.pmodel || '').trim() : '';
let puterModelBad = false;
function msgText(res) {
  if (res == null) return '';
  if (typeof res === 'string') return res;
  let t = res.message && res.message.content;
  if (Array.isArray(t)) t = t.map(x => (x && x.text) || '').join('');
  if (t == null && typeof res.toString === 'function') t = res.toString();
  return String(t || '');
}
async function putStream(msgs, { onText, signal }) {
  if (!window.puter) throw { message: 'AI service (Puter) load nahi hui — internet check karke page reload karo, ya Settings me Gemini key use karo.' };
  const run = async model => {
    const o = { stream: true }; if (model) o.model = model; if (signal) o.signal = signal;
    const res = await puter.ai.chat(msgs, false, o);
    let t = '';
    if (res && res[Symbol.asyncIterator]) {
      for await (const p of res) if (p && typeof p.text === 'string' && (!p.type || p.type === 'text')) { t += p.text; onText && onText(t); }
    } else { t = msgText(res); if (t && onText) onText(t); }
    if (!t) throw { message: 'AI ne khaali jawab diya, dobara try karo.' };
    return t;
  };
  const model = puterModel();
  try { return await run(puterModelBad ? '' : model); }
  catch (e) {
    if (signal && signal.aborted) throw e;
    const m = String(e && (e.message || (e.error && (e.error.message || e.error)) || e) || '');
    if (model && !puterModelBad && !/auth|sign|limit|credit|insufficient|funds|network|abort/i.test(m)) { puterModelBad = true; return await run(''); }
    throw e;
  }
}
async function gemStream(msgs, { onText, signal, json }) {
  if (!ST.gkey) throw { code: 'nokey', message: 'Settings me apni Gemini API key daalo (aistudio.google.com se free milti hai).' };
  const sys = msgs.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const contents = msgs.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const body = { contents };
  if (sys) body.systemInstruction = { parts: [{ text: sys }] };
  if (json) body.generationConfig = { responseMimeType: 'application/json' };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(ST.gmodel || 'gemini-flash-latest') + ':streamGenerateContent?alt=sse', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ST.gkey }, body: JSON.stringify(body), signal
  });
  if (!r.ok) {
    let j = {}; try { j = await r.json(); } catch (e) {}
    throw { code: r.status === 429 ? 'rate' : (r.status === 400 || r.status === 403) ? 'key' : 'api', message: (j.error && j.error.message) || ('HTTP ' + r.status) };
  }
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', out = '';
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim(); if (!d || d === '[DONE]') continue;
      try {
        const j = JSON.parse(d), ps = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        const t = ps.map(p => p.thought ? '' : (p.text || '')).join('');
        if (t) { out += t; onText && onText(out); }
      } catch (e) {}
    }
  }
  if (!out) throw { message: 'AI ne khaali jawab diya, dobara try karo.' };
  return out;
}
const AI = {
  stream(msgs, o = {}) { return ST.prov === 'gemini' ? gemStream(msgs, o) : putStream(msgs, o); },
  async json(sys, prompt, o = {}) {
    const t = await this.stream([{ role: 'system', content: sys + ' Reply with one valid JSON object only — no markdown, no code fences, no extra text.' }, { role: 'user', content: prompt }], { ...o, json: true });
    const s = String(t).replace(/```(?:json)?/gi, ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b < a) throw { message: 'AI ka jawab samajh nahi aaya, dobara try karo.' };
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { throw { message: 'AI ka jawab adhoora aaya, dobara try karo.' }; }
  }
};
function preAuth() {
  if (ST.prov !== 'puter' || !window.puter || puterSigned()) return Promise.resolve();
  return puter.auth.signIn().then(() => { banner(); syncDown(); }, () => {});
}
function banner() {
  const b = $('banner'); let t = '';
  if (ST.prov === 'gemini' && !ST.gkey) t = 'Gemini chuna hai par API key nahi daali. <b>Settings</b> me key daalo, ya Puter chuno (bina key ke).';
  else if (ST.prov === 'puter' && window.puter && !puterSigned()) t = 'AI ke liye <b>Puter</b> use hota hai. Pehla interview shuru karte hi ek chhota sign-in popup aayega — free account bana lo.';
  else if (ST.prov === 'puter' && !window.puter && document.readyState === 'complete') t = 'AI service load nahi hui. Internet check karke reload karo, ya <b>Settings</b> me Gemini key use karo.';
  b.innerHTML = t; b.hidden = !t;
}

/* ============================== speech out ============================== */
const synth = window.speechSynthesis;
const TTS = {
  gen: 0, q: 0, waiters: [], muted: false,
  can() { return !!synth && ST.voiceOut && !this.muted; },
  voice() {
    const vs = synth ? synth.getVoices() : [];
    if (ST.voiceName) { const v = vs.find(v => v.name === ST.voiceName); if (v) return v; }
    const l = ttsLang().toLowerCase(), n = v => v.lang.replace('_', '-').toLowerCase();
    return vs.find(v => n(v) === l && /google|natural|online/i.test(v.name)) || vs.find(v => n(v) === l) || vs.find(v => n(v).startsWith(l.slice(0, 2))) || null;
  },
  say(text, { force = false } = {}) {
    text = plain(text);
    if (!synth || !text || (!force && !this.can())) return;
    const g = this.gen, u = new SpeechSynthesisUtterance(text);
    u.lang = ttsLang(); const v = this.voice(); if (v) u.voice = v; u.rate = ST.rate;
    this.q++;
    let done = false;
    const fin = () => { if (done || g !== this.gen) return; done = true; clearTimeout(w); this.q = Math.max(0, this.q - 1); if (!this.q) this._idle(); };
    const w = setTimeout(fin, Math.max(3500, text.length * 120 + 3000) / ST.rate);
    u.onend = fin; u.onerror = fin;
    try { synth.speak(u); } catch (e) { fin(); }
  },
  idle() { return new Promise(r => { if (this.q <= 0) r(); else this.waiters.push(r); }); },
  _idle() { this.waiters.splice(0).forEach(f => f()); },
  cancel() { this.gen++; this.q = 0; try { synth && synth.cancel(); } catch (e) {} this._idle(); }
};
/* split streamed text into speakable sentences */
function speakFlow(text, from, final) {
  if (!TTS.can() || (IV && IV.skipSpeech)) return text.length;
  const rest = text.slice(from), re = /[.!?।]["')\]]*(?:\s|$)|\n/g;
  let last = 0, m;
  while ((m = re.exec(rest))) {
    const chunk = rest.slice(last, m.index + m[0].length);
    if (plain(chunk).length >= 2) TTS.say(chunk);
    last = m.index + m[0].length;
  }
  if (final) { const tail = rest.slice(last); if (plain(tail).length >= 2) TTS.say(tail); return text.length; }
  return from + last;
}

/* ============================== speech in ============================== */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const Mic = {
  on: false, rec: null, cb: null, final: '', interim: '', firstAt: 0, lastAt: 0, t: null, fails: 0,
  text() { return (this.final + ' ' + this.interim).replace(/\s+/g, ' ').trim(); },
  begin(cb) { this.end(); this.cb = cb; this.final = ''; this.interim = ''; this.firstAt = 0; this.lastAt = 0; this.fails = 0; this.on = true; this._spawn(); },
  _spawn() {
    if (!this.on) return;
    let r; try { r = new SR(); } catch (e) { return this._err('unsupported'); }
    this.rec = r; r.lang = this.cb.lang; r.interimResults = true; r.continuous = !ANDROID; r.maxAlternatives = 1;
    r.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const x = e.results[i];
        if (x.isFinal) { const s = x[0].transcript.trim(); if (s) this.final += (this.final ? ' ' : '') + s; } else interim += x[0].transcript;
      }
      this.interim = interim.trim();
      const n = Date.now(); if (!this.firstAt) this.firstAt = n; this.lastAt = n;
      this.cb.update && this.cb.update(this.text());
      this._arm();
    };
    r.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this._err('denied');
      else if (e.error === 'audio-capture') this._err('nomic');
      else if (e.error === 'network' && ++this.fails > 2) this._err('network');
    };
    r.onend = () => { if (this.on) { this.interim = ''; setTimeout(() => this.on && this._spawn(), 150); } };
    try { r.start(); } catch (e) { this._err('unsupported'); }
  },
  _arm() {
    clearTimeout(this.t);
    if (!this.text()) return;
    const ms = this.cb.pauseMs || 2500;
    this.cb.arm && this.cb.arm(ms);
    this.t = setTimeout(() => { if (this.on && this.text() && this.cb.silence) this.cb.silence(); }, ms);
  },
  _err(k) { const cb = this.cb; this.end(); cb && cb.error && cb.error(k); },
  end() {
    this.on = false; clearTimeout(this.t);
    const r = this.rec; this.rec = null;
    if (r) { r.onresult = r.onend = r.onerror = null; try { r.abort(); } catch (e) {} }
  }
};
const micErrText = k => k === 'denied' ? 'Mic ki permission nahi mili — address bar me 🔒 dabakar Microphone allow karo.' : k === 'nomic' ? 'Mic nahi mila — mic connect karke dobara try karo.' : k === 'network' ? 'Mic typing ke liye internet chahiye.' : 'Is browser me voice input nahi chalta — Chrome ya Edge use karo.';

/* ============================== tabs ============================== */
let TAB = 'iv';
function showTab(t) {
  if (IV && IV.live && t !== 'iv') { toast('Pehle interview khatam karo (End dabao).'); return; }
  TAB = t;
  $$('nav.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t));
  ['iv', 'ask', 'quiz', 'prog'].forEach(x => $('v-' + x).hidden = x !== t);
  if (t === 'prog') renderProg();
  window.scrollTo(0, 0);
}
$$('nav.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.t));
function ivView(v) { ['setup', 'room', 'analysing', 'report'].forEach(x => $(x).hidden = x !== v); window.scrollTo(0, 0); }

/* ============================== setup form ============================== */
const SU = Object.assign({ style: 'professional', count: 8, mode: 'voice' }, store.get('setup', {}));
$$('.seg').forEach(seg => {
  const k = seg.dataset.k;
  const sync = () => $$('button', seg).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v) === String(k === 'lang' ? ST.lang : SU[k])));
  sync();
  seg.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (k === 'lang') setCfg('lang', b.dataset.v); else { SU[k] = k === 'count' ? +b.dataset.v : b.dataset.v; store.set('setup', SU); }
    sync(); if (k === 'mode') voiceUI();
  };
});
const last = store.get('last', {});
['role', 'company'].forEach(k => { if (last[k]) $(k).value = last[k]; });
['level', 'itype'].forEach(k => { if (last[k]) $(k).value = last[k]; });
$('roleChips').innerHTML = ['Software Engineer', 'Staff Nurse', 'Bank PO', 'UPSC Civil Services', 'Sales Executive', 'Chartered Accountant'].map(r => `<button type="button">${esc(r)}</button>`).join('');
$('roleChips').onclick = e => { const b = e.target.closest('button'); if (b) { $('role').value = b.textContent; $('role').focus(); } };
function voiceUI() {
  $('audioChk').hidden = SU.mode !== 'voice';
  if (SU.mode === 'voice' && !SR) $('ivMsg').textContent = 'Is browser me bolkar jawab dena nahi chalega (Chrome/Edge chahiye). Tab bhi interviewer bolega, aap type karoge.';
  else $('ivMsg').textContent = '';
}
voiceUI();

/* resume / JD files */
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFW = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
const MAMMOTH = 'https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js';
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load')); document.head.appendChild(s); });
async function fileText(f) {
  const n = f.name.toLowerCase();
  if (/\.(txt|md|text)$/.test(n) || (f.type || '').startsWith('text/')) return await f.text();
  if (n.endsWith('.pdf')) {
    if (!window.pdfjsLib) await loadScript(PDFJS);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFW;
    const doc = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise; let out = '';
    for (let i = 1; i <= Math.min(doc.numPages, 8); i++) { const pg = await doc.getPage(i), tc = await pg.getTextContent(); out += tc.items.map(x => x.str).join(' ') + '\n'; }
    return out;
  }
  if (n.endsWith('.docx')) { if (!window.mammoth) await loadScript(MAMMOTH); return (await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value; }
  throw new Error('unsupported');
}
$('resumeBtn').onclick = () => $('resumeFile').click();
$('resumeFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  $('resumeInfo').textContent = 'Padh raha hoon…';
  try {
    const t = (await fileText(f)).replace(/\s+\n/g, '\n').trim();
    if (!t) throw new Error('empty');
    $('resume').value = t.slice(0, 8000); $('resumeInfo').textContent = '✔ ' + f.name + ' (' + t.length + ' characters)';
  } catch (err) { $('resumeInfo').textContent = 'File padh nahi paaye — text seedha paste karo.'; }
  e.target.value = '';
};

/* audio check */
$('chkSpk').onclick = () => { TTS.cancel(); TTS.say(ST.lang !== 'English' ? 'नमस्ते, मैं आपका interviewer हूँ। क्या आप मुझे सुन पा रहे हैं?' : 'Hello, I will be your interviewer today. Can you hear me clearly?', { force: true }); if (!synth) $('chkOut').textContent = 'Is browser me awaaz support nahi hai.'; };
$('chkMic').onclick = () => {
  const btn = $('chkMic'), out = $('chkOut');
  if (!SR) { out.textContent = 'Is browser me mic typing nahi — Chrome/Edge use karo.'; return; }
  if (Mic.on) { Mic.end(); btn.textContent = '🎙 Mic test'; return; }
  btn.textContent = '■ Stop'; out.textContent = 'Kuch bolo…';
  const stop = () => { Mic.end(); btn.textContent = '🎙 Mic test'; };
  Mic.begin({ lang: srLang(), pauseMs: 99999, update: t => out.textContent = '✔ Sunai diya: “' + t + '”', error: k => { out.textContent = micErrText(k); btn.textContent = '🎙 Mic test'; } });
  setTimeout(() => { if (Mic.on && Mic.cb && Mic.cb.pauseMs === 99999) stop(); }, 9000);
};

/* ============================== interview engine ============================== */
let IV = null, RUN = 0;
const PERSONAS = ['Aarav', 'Neha', 'Rohan', 'Priya', 'Vikram', 'Ananya', 'Kabir', 'Meera'];
const STYLE = { friendly: 'warm, encouraging and conversational', professional: 'polite, neutral and businesslike', tough: 'demanding and skeptical: challenge claims, ask for numbers, trade-offs and proof, keep acknowledgements very short' };
const ACKS = { Hinglish: ['अच्छा।', 'ठीक है।', 'हम्म, समझा।', 'Okay.'], Hindi: ['अच्छा।', 'ठीक है।', 'हम्म, समझा।'], English: ['Okay.', 'I see.', 'Right.', 'Understood.'] };

function sysPrompt(iv) {
  const c = iv.cfg;
  return `You are ${iv.persona}, a senior interviewer conducting a LIVE spoken interview.
Position / field: ${c.role}${c.company ? ' at ' + c.company : ''}. Candidate level: ${c.level}. Interview type: ${c.itype}. Your manner: ${STYLE[c.style]}.
Total questions: ${iv.total}. The candidate hears you through a speaker, so write exactly what you would say aloud.
RULES
1. Every turn: one brief, specific reaction to what the candidate just said (max 12 words, no flattery, never reveal a score or a correct/incorrect verdict), then ONE question. The whole turn must stay under 45 words.
2. Never begin with filler such as "Okay", "Great", "Thanks" or "Sure" — the app already plays a short acknowledgement.
3. Adapt to the answer: if it was vague, short or had no example, probe it with a pointed follow-up instead of moving on; if it was strong, go deeper or switch to a new competency. Never repeat a question. Cover different competencies and raise the difficulty gradually to suit the level.
4. Be accurate to the domain: use the real terminology, scenarios, ethics, tools and standards of "${c.role}". Ask the way a real interviewer in this field would (for Indian exams and panels include current affairs, ethics or situational judgement where relevant).
5. Spoken style only: plain sentences, no lists, no markdown, no emojis, no stage directions, no coaching during the interview.
6. If the candidate asks you to repeat, rephrase briefly. If they ask about the role, answer in one sentence and continue. If they don't know something, acknowledge neutrally and move on.
7. ${langRule()}
${c.resume ? '\nCANDIDATE RESUME (use it to personalise questions):\n' + c.resume.slice(0, 5000) : ''}${c.jd ? '\n\nJOB DESCRIPTION / SYLLABUS:\n' + c.jd.slice(0, 3000) : ''}`;
}

async function startInterview() {
  if (IV && IV.live) return;
  const role = $('role').value.trim();
  if (!role) { toast('Pehle role ya field likho.'); $('role').focus(); return; }
  const auth = preAuth();                       // must run inside the click so the Puter popup is allowed
  const cfg = { role, company: $('company').value.trim(), level: $('level').value, itype: $('itype').value, style: SU.style, resume: $('resume').value.trim(), jd: $('jd').value.trim() };
  store.set('last', { role, company: cfg.company, level: cfg.level, itype: cfg.itype });
  const run = ++RUN;
  IV = { run, cfg, total: SU.count, mode: SU.mode, persona: pick(PERSONAS), msgs: [{ role: 'user', content: '(The interview begins.)' }], items: [], hints: 0, live: true, state: 'thinking', t0: Date.now(), muted: SU.mode === 'text', ctx: { resume: !!cfg.resume }, lastQ: '', skipSpeech: false };
  IV.sys = sysPrompt(IV);
  TTS.cancel(); TTS.muted = IV.muted;
  $('chat').innerHTML = ''; $('hintBox').hidden = true; $('live').textContent = ''; $('ans').value = '';
  $('orbName').textContent = IV.persona[0];
  $('micBtn').hidden = !(IV.mode === 'voice' && SR);
  $('muteBtn').textContent = IV.muted ? '🔇 Off' : '🔊 On';
  $('dockHelp').textContent = IV.mode === 'voice' && SR ? 'Bolo — jab ruk jaoge to jawab apne aap submit ho jayega. Type karke bhi de sakte ho.' : 'Jawab type karo aur Enter dabao (Shift+Enter se nayi line).';
  ivView('room'); updateProgress();
  $('timer').textContent = '00:00'; IV.timerInt = setInterval(() => { if (IV && IV.live) $('timer').textContent = fmtT(Math.round((Date.now() - IV.t0) / 1000)); }, 1000);
  setState('thinking');
  try { await auth; } catch (e) {}
  if (run !== RUN) return;
  askNext(undefined);
}

function setState(s) {
  if (!IV) return; IV.state = s;
  $('orb').dataset.s = s === 'user' ? 'idle' : s;
  const T = { thinking: 'Interviewer soch rahe hain…', speaking: 'Interviewer bol rahe hain…', listening: 'Aapki baari — bolna shuru karo', user: 'Aapki baari — jawab likho', done: 'Interview poora hua' };
  $('status').textContent = T[s] || '';
  const mine = s === 'listening' || s === 'user';
  $('sendBtn').disabled = !mine; $('ans').disabled = !mine;
  $('skipBtn').disabled = !mine; $('hintBtn').disabled = !mine; $('repeatBtn').disabled = !mine;
  const mb = $('micBtn');
  mb.classList.toggle('on', s === 'listening');
  mb.textContent = s === 'speaking' ? '⏭' : s === 'listening' ? '✓' : '🎙';
  mb.setAttribute('aria-label', s === 'speaking' ? 'Interviewer ko skip karo' : s === 'listening' ? 'Jawab poora hua' : 'Mic shuru karo');
  mb.disabled = s === 'thinking' || s === 'done';
}
function updateProgress() {
  const n = IV.items.length;
  $('qcount').textContent = n >= IV.total ? 'Complete' : 'Question ' + (n + 1) + ' / ' + IV.total;
  $('prog').style.width = (n / IV.total * 100) + '%';
}
function addMsg(who, text) {
  const el = document.createElement('div'); el.className = 'msg ' + who;
  el.innerHTML = `<div class="av">${who === 'ai' ? esc(IV.persona[0]) : 'Aap'}</div><div class="col"><div class="bub"></div><div class="chip" hidden></div></div>`;
  const bub = el.querySelector('.bub'), chip = el.querySelector('.chip');
  const m = {
    el, chip,
    set(t) { bub.textContent = plain(t); el.scrollIntoView({ block: 'end' }); },
    err(msg, retry) { bub.textContent = msg; if (retry) { const b = document.createElement('button'); b.className = 'sm'; b.style.marginTop = '8px'; b.textContent = '↻ Dobara try karo'; b.onclick = () => { el.remove(); retry(); }; bub.appendChild(document.createElement('br')); bub.appendChild(b); } }
  };
  if (text) bub.textContent = text; else if (who === 'ai') bub.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
  $('chat').appendChild(el); el.scrollIntoView({ block: 'end' });
  return m;
}

async function askNext(candText) {
  const run = RUN, iv = IV;
  const total = iv.total, answered = iv.items.length;
  const asked = iv.items.map((it, i) => `${i + 1}) ${it.q.slice(0, 90)}`).join(' ');
  let directive;
  if (candText === undefined) directive = `The interview is starting. In one short sentence introduce yourself as ${iv.persona}, then ask question 1 of ${total}: a natural opening question${iv.cfg.resume ? ' (you may use their resume)' : ''}.`;
  else if (answered >= total) directive = 'The candidate has just answered the final question. Give one brief reaction, thank them, and say the interview is complete and their report is ready. Do NOT ask any question.';
  else directive = `The candidate just answered question ${answered} of ${total}. React briefly, then ask question ${answered + 1} of ${total}.${answered + 1 === total ? ' Make this a strong closing question.' : ''} Already asked, never repeat: ${asked}`;
  setState('thinking'); iv.skipSpeech = false; iv.ctl = new AbortController();
  const hist = iv.msgs.slice(-9); while (hist.length && hist[0].role !== 'user') hist.shift();
  const req = [{ role: 'system', content: iv.sys }, ...hist.slice(0, -1), { role: 'user', content: hist[hist.length - 1].content + '\n\n[Interviewer note, not visible to the candidate: ' + directive + ']' }];
  const bub = addMsg('ai', '');
  let sp = 0, got = false, ack = null;
  if (candText !== undefined && iv.mode === 'voice' && answered < total) ack = setTimeout(() => { if (!got && run === RUN) TTS.say(pick(ACKS[ST.lang] || ACKS.English)); }, 900);
  let full = '';
  try {
    full = await AI.stream(req, { signal: iv.ctl.signal, onText: t => {
      if (run !== RUN) return;
      if (!got) { got = true; clearTimeout(ack); if (TTS.can()) setState('speaking'); }
      bub.set(t); sp = speakFlow(t, sp, false);
    } });
  } catch (e) {
    clearTimeout(ack); if (run !== RUN) return;
    console.warn('[PrepCoach] interviewer error', e);
    TTS.cancel(); bub.err(aiErr(e), () => askNext(candText)); setState('done'); $('status').textContent = 'Connection problem'; return;
  }
  clearTimeout(ack); if (run !== RUN) return;
  bub.set(full); speakFlow(full, sp, true);
  iv.msgs.push({ role: 'assistant', content: full }); iv.lastQ = plain(full);
  if (TTS.q > 0) setState('speaking');
  await TTS.idle(); if (run !== RUN) return;
  if (answered >= total) { finishInterview(); return; }
  await sleep(250); if (run !== RUN) return;
  beginUserTurn();
}

function beginUserTurn() {
  const iv = IV; if (!iv || !iv.live) return;
  $('ans').value = ''; $('live').textContent = '';
  if (iv.mode === 'voice' && SR) {
    setState('listening');
    Mic.begin({ lang: srLang(), pauseMs: ST.pause, update: t => { $('live').textContent = t; }, arm: armSil, silence: submitVoice, error: k => { clearSil(); $('live').textContent = micErrText(k); setState('user'); } });
  } else { setState('user'); $('ans').focus(); }
}
function armSil(ms) { const b = $('silbar'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = `sil ${ms}ms linear forwards`; }
function clearSil() { $('silbar').style.animation = 'none'; }
function submitVoice() { submit($('ans').value.trim() || Mic.text(), { first: Mic.firstAt, last: Mic.lastAt }); }

/* delivery metrics (computed on-device) */
const FILL = /(^|[\s,.;!?])(um+|uh+|er|ah|hmm+|you know|i mean|basically|actually|kind of|sort of|literally|matlab|mtlb|yaani|yani|मतलब|यानी|बेसिकली|एक्चुअली)(?=$|[\s,.;!?])/giu;
function delivery(text, first, last) {
  const words = (text.match(/\S+/g) || []).length, fillers = (text.match(FILL) || []).length;
  const wpm = first && last && last - first > 3000 ? Math.round(words / ((last - first) / 60000)) : null;
  return { words, fillers, wpm };
}
function submit(text, { skipped = false, first = 0, last = 0 } = {}) {
  const iv = IV; if (!iv || !iv.live || !['listening', 'user'].includes(iv.state)) return;
  text = (text || '').trim();
  if (!skipped && !text) { toast('Abhi tak kuch sunai nahi diya — bolo ya likho.'); return; }
  Mic.end(); TTS.cancel(); clearSil();
  $('ans').value = ''; $('live').textContent = ''; $('hintBox').hidden = true;
  const item = { q: iv.lastQ, a: skipped ? '' : text, skipped, d: skipped ? { words: 0, fillers: 0, wpm: null } : delivery(text, first, last), ev: null, evState: 'pending' };
  iv.items.push(item);
  const m = addMsg('me', skipped ? '(Skipped)' : text); item.chip = m.chip; paintChip(item);
  iv.msgs.push({ role: 'user', content: skipped ? '(The candidate skipped this question.)' : text });
  updateProgress(); queueEval(item); askNext(text);
}

/* controls */
$('micBtn').onclick = () => {
  const iv = IV; if (!iv) return;
  if (iv.state === 'speaking') { iv.skipSpeech = true; TTS.cancel(); return; }
  if (iv.state === 'listening') { submitVoice(); return; }
  if (iv.state === 'user' && iv.mode === 'voice' && SR) beginUserTurn();
};
$('sendBtn').onclick = () => { const t = $('ans').value.trim() || (Mic.on ? Mic.text() : ''); submit(t, Mic.on && !$('ans').value.trim() ? { first: Mic.firstAt, last: Mic.lastAt } : {}); };
$('ans').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('sendBtn').click(); } });
$('ans').addEventListener('input', () => {
  if (IV && IV.state === 'listening') { const heard = Mic.text(), v = $('ans').value; Mic.end(); clearSil(); $('live').textContent = ''; setState('user'); $('ans').value = (heard ? heard + ' ' : '') + v; }
});
$('skipBtn').onclick = () => submit('', { skipped: true });
$('muteBtn').onclick = () => { if (!IV) return; IV.muted = !IV.muted; TTS.muted = IV.muted; if (IV.muted) TTS.cancel(); $('muteBtn').textContent = IV.muted ? '🔇 Off' : '🔊 On'; };
$('repeatBtn').onclick = async () => {
  const iv = IV; if (!iv || !['listening', 'user'].includes(iv.state) || !iv.lastQ) return;
  const run = RUN; Mic.end(); clearSil(); setState('speaking'); TTS.say(iv.lastQ, { force: true }); await TTS.idle(); if (run !== RUN) return; beginUserTurn();
};
$('hintBtn').onclick = async () => {
  const iv = IV; if (!iv || !['listening', 'user'].includes(iv.state)) return;
  iv.hints++; const box = $('hintBox'); box.hidden = false; box.textContent = 'Hint soch raha hoon…';
  try { await AI.stream([{ role: 'system', content: `You are a discreet interview coach. Give a 1–2 sentence nudge (NOT the answer) that helps the candidate structure a reply to the question. ${fbRule()} Plain text only.` }, { role: 'user', content: `Field: ${iv.cfg.role}\nQuestion: ${iv.lastQ}` }], { onText: t => box.textContent = '💡 ' + plain(t) }); }
  catch (e) { box.textContent = aiErr(e); }
};
$('endBtn').onclick = () => {
  const b = $('endBtn');
  if (b.dataset.sure) { delete b.dataset.sure; b.textContent = '■ End interview'; finishInterview(); return; }
  b.dataset.sure = 1; b.textContent = 'Pakka end karein?'; setTimeout(() => { delete b.dataset.sure; b.textContent = '■ End interview'; }, 3500);
};
window.addEventListener('beforeunload', e => { if (IV && IV.live) { e.preventDefault(); e.returnValue = ''; } });

/* ============================== evaluation ============================== */
const EQ = { q: [], busy: false };
function queueEval(it) { EQ.q.push({ it, iv: IV }); pump(); }
async function pump() {
  if (EQ.busy) return; EQ.busy = true;
  while (EQ.q.length) { const { it, iv } = EQ.q.shift(); await evalItem(it, iv); }
  EQ.busy = false;
}
const evalSys = iv => `You are a calibrated interview evaluator for the field "${iv.cfg.role}" (candidate level: ${iv.cfg.level}). Judge the answer like an experienced interviewer: accuracy, relevance, depth, structure and clarity. Be strict and honest: 5 = average, 7 = good, 9-10 only when specific, correct, structured and backed by an example. Short or vague answers must score low. ${fbRule()}`;
function evalPrompt(it) {
  return `Question: ${JSON.stringify(it.q)}
Candidate's answer: ${it.skipped ? '(the candidate skipped this question; every score must be 0)' : JSON.stringify(it.a)}
Delivery: ${it.d.words} words${it.d.fillers ? ', ' + it.d.fillers + ' filler words' : ''}${it.d.wpm ? ', ' + it.d.wpm + ' words per minute' : ''}.
Return JSON: {"score":0-10,"relevance":0-10,"depth":0-10,"structure":0-10,"clarity":0-10,"good":["max 2 short points"],"improve":["max 3 specific fixes"],"tip":"one actionable line, max 16 words","ideal":"a strong model answer in first person, 70-110 words"}`;
}
const num = v => clamp(Math.round((+v || 0) * 10) / 10, 0, 10);
const arr = a => (Array.isArray(a) ? a : a ? [a] : []).map(x => String(x).slice(0, 220)).slice(0, 4);
function normEv(v, it) {
  const z = it.skipped;
  return { score: z ? 0 : num(v.score), content: z ? 0 : num(v.relevance), depth: z ? 0 : num(v.depth), structure: z ? 0 : num(v.structure), clarity: z ? 0 : num(v.clarity), good: arr(v.good), improve: arr(v.improve), tip: String(v.tip || '').slice(0, 160), ideal: String(v.ideal || '').slice(0, 900) };
}
async function evalItem(it, iv) {
  for (let t = 0; t < 3; t++) {
    try { it.ev = normEv(await AI.json(evalSys(iv), evalPrompt(it)), it); it.evState = 'done'; paintChip(it); return; }
    catch (e) { const m = String((e && (e.message || e.code)) || ''); await sleep(/rate|429|quota/i.test(m) ? 4000 * (t + 1) : 1200); }
  }
  it.evState = 'error'; paintChip(it);
}
function paintChip(it) {
  const c = it.chip; if (!c) return;
  if (!ST.coach) { c.hidden = true; return; }
  if (it.evState === 'done') { c.hidden = false; c.innerHTML = `<b class="${cls10(it.ev.score)}">${it.ev.score}/10</b>${esc(it.ev.tip)}`; }
  else if (it.evState === 'pending') { c.hidden = false; c.textContent = 'Scoring…'; }
  else c.hidden = true;
}

/* ============================== report ============================== */
async function finishInterview() {
  const iv = IV; if (!iv || iv.finishing) return;
  iv.finishing = true; iv.live = false; RUN++;
  Mic.end(); TTS.cancel(); TTS.muted = false; clearSil(); clearInterval(iv.timerInt); try { iv.ctl && iv.ctl.abort(); } catch (e) {}
  iv.dur = Math.round((Date.now() - iv.t0) / 1000);
  if (!iv.items.length) { IV = null; ivView('setup'); toast('Koi jawab nahi diya, isliye report nahi bani.'); return; }
  ivView('analysing');
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    const pend = iv.items.filter(i => i.evState === 'pending').length, done = iv.items.length - pend;
    $('anProg').style.width = (done / iv.items.length * 100) + '%'; $('anText').textContent = `${done} / ${iv.items.length} jawab score ho chuke hain…`;
    if (!pend) break; await sleep(250);
  }
  iv.items.forEach(i => { if (i.evState === 'pending') i.evState = 'error'; });
  const rep = buildReport(iv);
  IV = null;
  H.add(rep); renderReport(rep); getNarr(rep);
}
function buildReport(iv) {
  const its = iv.items, scored = its.map(i => i.skipped ? 0 : i.ev ? i.ev.score : null).filter(v => v != null);
  const avg = scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : 0;
  const dim = k => { const v = its.filter(i => i.ev && !i.skipped).map(i => i.ev[k]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; };
  const ans = its.filter(i => !i.skipped), words = ans.reduce((s, i) => s + i.d.words, 0), fillers = ans.reduce((s, i) => s + i.d.fillers, 0);
  const wp = ans.map(i => i.d.wpm).filter(Boolean), wpm = wp.length ? Math.round(wp.reduce((a, b) => a + b, 0) / wp.length) : null;
  const avgWords = ans.length ? Math.round(words / ans.length) : 0, rate = words ? fillers / words * 100 : 0;
  let ds = 10 - Math.min(4, rate * 0.8); if (avgWords < 25) ds -= Math.min(3, (25 - avgWords) / 8); if (wpm && (wpm < 80 || wpm > 190)) ds -= 1.5;
  const c = iv.cfg;
  return {
    id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), type: 'iv', at: Date.now(), role: c.role, company: c.company, level: c.level, itype: c.itype, style: c.style, lang: ST.lang, mode: iv.mode,
    dur: iv.dur, n: its.length, planned: iv.total, answered: ans.length, hints: iv.hints, overall: Math.round(avg * 10),
    dims: { content: dim('content'), depth: dim('depth'), structure: dim('structure'), clarity: dim('clarity'), delivery: ans.length ? clamp(ds, 0, 10) : 0 },
    del: { avgWords, fillers, rate: +rate.toFixed(1), wpm },
    items: its.map(i => ({ q: i.q.slice(0, 400), a: i.a.slice(0, 900), skipped: i.skipped, score: i.ev ? i.ev.score : (i.skipped ? 0 : null), tip: i.ev ? i.ev.tip : '', good: i.ev ? i.ev.good : [], improve: i.ev ? i.ev.improve : [], ideal: i.ev ? i.ev.ideal : '', words: i.d.words })),
    narr: null
  };
}
function radar(vals, labels) {
  const S = 300, c = 150, R = 88, n = vals.length;
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [c + Math.cos(a) * r, c + Math.sin(a) * r]; };
  const ring = f => `<polygon class="g" points="${vals.map((_, i) => pt(i, R * f).map(x => x.toFixed(1)).join(',')).join(' ')}"/>`;
  const axes = vals.map((_, i) => `<line class="g" x1="${c}" y1="${c}" x2="${pt(i, R)[0].toFixed(1)}" y2="${pt(i, R)[1].toFixed(1)}"/>`).join('');
  const shape = vals.map((v, i) => pt(i, R * clamp(v, 0, 10) / 10).map(x => x.toFixed(1)).join(',')).join(' ');
  const lab = labels.map((l, i) => { const [x, y] = pt(i, R + 20); return `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${x < c - 8 ? 'end' : x > c + 8 ? 'start' : 'middle'}">${esc(l)} ${vals[i].toFixed(1)}</text>`; }).join('');
  return `<svg viewBox="-50 0 400 ${S}" role="img" aria-label="Skill radar">${[.25, .5, .75, 1].map(ring).join('')}${axes}<polygon class="shape" points="${shape}"/>${lab}</svg>`;
}
const li = a => a && a.length ? '<ul>' + a.map(x => `<li>${esc(x)}</li>`).join('') + '</ul>' : '<p class="small mute">—</p>';
let CURREP = null;
function renderReport(rep) {
  CURREP = rep; ivView('report');
  const [lab, cl] = band(rep.overall), C = 2 * Math.PI * 52, D = rep.dims, dt = rep.del;
  const labels = ['Content', 'Depth', 'Structure', 'Clarity', 'Delivery'], vals = [D.content, D.depth, D.structure, D.clarity, D.delivery];
  $('report').innerHTML = `
  <div class="card rep-head">
   <div class="ring"><svg viewBox="0 0 120 120"><circle class="trk" cx="60" cy="60" r="52"/><circle class="val ${cl}" cx="60" cy="60" r="52" stroke-dasharray="${(rep.overall / 100 * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 60 60)"/></svg><div class="num"><div><b>${rep.overall}</b><span>/100</span></div></div></div>
   <div class="rep-main"><div class="kicker">Interview readiness · ${lab}</div><h2>${esc(rep.role)}${rep.company ? ' · ' + esc(rep.company) : ''}</h2>
    <p class="small mute">${esc(new Date(rep.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))} · ${esc(rep.level)} · ${esc(rep.itype)} · ${rep.answered}/${rep.n} answered · ${fmtT(rep.dur)}</p>
    <div class="summary" id="repSummary"></div></div>
   <div class="radar">${radar(vals, labels)}</div>
  </div>
  <div class="tiles">
   <div class="tile"><b>${dt.avgWords}</b><span>avg words per answer</span></div>
   <div class="tile"><b>${dt.fillers}</b><span>filler words (${dt.rate} per 100 words)</span></div>
   <div class="tile"><b>${dt.wpm ?? '–'}</b><span>words / min (ideal 110–160)</span></div>
   <div class="tile"><b>${rep.hints}</b><span>hints used</span></div>
  </div>
  <div class="two"><div class="card"><h3>Strengths</h3><div id="repStr"></div></div><div class="card"><h3>Improve first</h3><div id="repImp"></div></div></div>
  <div class="card"><h3>Next 7 days</h3><div id="repPlan" class="plan"></div></div>
  <h3>Question by question</h3>
  <div class="askwrap">${rep.items.map((it, i) => `
   <details class="qa"><summary><span>${i + 1}. ${esc(it.q)}</span><span class="score ${cls10(it.score ?? 0)}">${it.score ?? '–'}</span></summary>
    <div class="body">
     <div><span class="l">Aapka jawab</span><div class="ans">${it.skipped ? 'Skipped' : esc(it.a) || '—'}</div></div>
     ${it.tip ? `<div><b>Tip:</b> ${esc(it.tip)}</div>` : ''}
     <div class="two"><div><span class="l">Achha kya tha</span>${li(it.good)}</div><div><span class="l">Kya sudhaarna hai</span>${li(it.improve)}</div></div>
     ${it.ideal ? `<div><span class="l">Model answer</span><div class="ans">${esc(it.ideal)}</div><div class="row" style="margin-top:8px"><button class="sm" data-say="${i}">🔊 Suno</button></div></div>` : '<p class="small mute">Is jawab ka evaluation nahi ho paaya.</p>'}
    </div></details>`).join('')}</div>
  <div class="actions no-print"><button class="pri" id="rNew">Naya interview</button><button id="rSame">Same role, naye sawal</button><button id="rPrint">Print / Save PDF</button><button id="rCopy">Copy summary</button></div>`;
  paintNarr(rep);
  $$('[data-say]').forEach(b => b.onclick = () => { TTS.cancel(); TTS.say(rep.items[+b.dataset.say].ideal, { force: true }); });
  $('rNew').onclick = () => ivView('setup');
  $('rSame').onclick = () => { $('role').value = rep.role; $('company').value = rep.company || ''; ivView('setup'); $('ivStart').click(); };
  $('rPrint').onclick = () => window.print();
  $('rCopy').onclick = () => navigator.clipboard.writeText(repText(rep)).then(() => toast('Summary copy ho gayi.'), () => toast('Copy nahi ho paayi.'));
}
function localNarr(rep) {
  const D = rep.dims, names = { content: 'Content', depth: 'Depth', structure: 'Structure', clarity: 'Clarity', delivery: 'Delivery' };
  const s = Object.entries(D).sort((a, b) => b[1] - a[1]);
  return { summary: `Aapka overall score ${rep.overall}/100 raha (${band(rep.overall)[0]}). Sabse mazboot area ${names[s[0][0]]} raha, aur sabse zyada sudhaar ${names[s[s.length - 1][0]]} me chahiye.`, strengths: [`${names[s[0][0]]} (${s[0][1].toFixed(1)}/10)`, `${names[s[1][0]]} (${s[1][1].toFixed(1)}/10)`], improvements: [`${names[s[s.length - 1][0]]} par kaam karo (${s[s.length - 1][1].toFixed(1)}/10)`, 'Har jawab me ek concrete example aur result jodo', 'Jawab ko Situation → Action → Result structure me do'], plan: ['Din 1–7: roz 2 sawal record karke khud sunao aur upar ke tips apply karo.'], local: true };
}
async function getNarr(rep) {
  try {
    const D = rep.dims, dt = rep.del;
    const v = await AI.json(`You are an interview coach writing the final report. ${fbRule()}`, `Candidate applied for ${rep.role}${rep.company ? ' at ' + rep.company : ''} (${rep.level}, ${rep.itype}). Overall ${rep.overall}/100. Skill scores (0-10): content ${D.content.toFixed(1)}, depth ${D.depth.toFixed(1)}, structure ${D.structure.toFixed(1)}, clarity ${D.clarity.toFixed(1)}, delivery ${D.delivery.toFixed(1)}. Delivery: avg ${dt.avgWords} words per answer, ${dt.fillers} filler words, pace ${dt.wpm ?? 'n/a'} wpm.
Per question: ${JSON.stringify(rep.items.map(i => ({ q: i.q.slice(0, 120), score: i.score, tip: i.tip })))}
Return JSON: {"summary":"3 honest, specific sentences","strengths":["3 items"],"improvements":["3 actionable items"],"plan":["7 one-line daily practice tasks"]}`);
    rep.narr = { summary: String(v.summary || '').slice(0, 700), strengths: arr(v.strengths), improvements: arr(v.improvements), plan: (Array.isArray(v.plan) ? v.plan : []).map(x => String(x).slice(0, 200)).slice(0, 7) };
  } catch (e) { rep.narr = localNarr(rep); }
  H.upd(rep.id, { narr: rep.narr });
  if (CURREP && CURREP.id === rep.id) paintNarr(rep);
}
function paintNarr(rep) {
  if (!$('repSummary')) return;
  if (!rep.narr) { const sh = '<div class="shimmer"></div><div class="shimmer" style="width:80%"></div>'; $('repSummary').innerHTML = sh; $('repStr').innerHTML = sh; $('repImp').innerHTML = sh; $('repPlan').innerHTML = sh; return; }
  const n = rep.narr;
  $('repSummary').textContent = n.summary; $('repStr').innerHTML = li(n.strengths); $('repImp').innerHTML = li(n.improvements);
  $('repPlan').innerHTML = n.plan && n.plan.length ? '<ul>' + n.plan.map((x, i) => `<li><b>Day ${i + 1}:</b> ${esc(String(x).replace(/^\s*(day\s*)?\d+\s*[:.\-–]\s*/i, ''))}</li>`).join('') + '</ul>' : '';
  if (n.local) $('repSummary').innerHTML = esc(n.summary) + ' <button class="sm no-print" id="regen">↻ AI summary dobara banao</button>';
  const rg = $('regen'); if (rg) rg.onclick = () => { rep.narr = null; paintNarr(rep); getNarr(rep); };
}
function repText(r) {
  const n = r.narr || {};
  return `PrepCoach interview report\n${r.role}${r.company ? ' @ ' + r.company : ''} — ${new Date(r.at).toLocaleDateString('en-IN')}\nScore: ${r.overall}/100 (${band(r.overall)[0]})\n` +
    `Content ${r.dims.content.toFixed(1)} · Depth ${r.dims.depth.toFixed(1)} · Structure ${r.dims.structure.toFixed(1)} · Clarity ${r.dims.clarity.toFixed(1)} · Delivery ${r.dims.delivery.toFixed(1)}\n\n` +
    (n.summary ? n.summary + '\n\nStrengths:\n' + (n.strengths || []).map(x => '- ' + x).join('\n') + '\n\nImprove:\n' + (n.improvements || []).map(x => '- ' + x).join('\n') + '\n\n' : '') +
    r.items.map((i, k) => `${k + 1}. ${i.q}\n   Score: ${i.score ?? '–'}/10 ${i.tip ? '— ' + i.tip : ''}`).join('\n');
}
window.addEventListener('beforeprint', () => $$('details.qa').forEach(d => { d.dataset.was = d.open ? 1 : ''; d.open = true; }));
window.addEventListener('afterprint', () => $$('details.qa').forEach(d => { d.open = !!d.dataset.was; }));

/* ============================== history + sync ============================== */
const H = {
  d: store.get('hist2', { ts: 0, list: [], del: [] }),
  add(r) { this.d.list.unshift(r); this.d.list = this.d.list.slice(0, 30); this.commit(); },
  upd(id, p) { const r = this.d.list.find(x => x.id === id); if (r) { Object.assign(r, p); this.commit(); } },
  del(id) { this.d.list = this.d.list.filter(x => x.id !== id); this.d.del = [...new Set([...(this.d.del || []), id])].slice(-200); this.commit(); },
  commit() { this.d.ts = Date.now(); store.set('hist2', this.d); syncUp(); if (TAB === 'prog') renderProg(); }
};
if (!Array.isArray(H.d.list)) H.d = { ts: 0, list: [], del: [] };
const slim = d => ({ ts: d.ts, del: d.del || [], list: d.list.map(r => r.type === 'iv' ? { ...r, items: r.items.map(i => ({ ...i, a: (i.a || '').slice(0, 300), ideal: (i.ideal || '').slice(0, 400) })) } : r) });
let upT = null;
function syncUp() { clearTimeout(upT); upT = setTimeout(async () => { if (ST.prov !== 'puter' || !puterSigned()) return; try { await puter.kv.set('prep_hist2', JSON.stringify(slim(H.d))); } catch (e) {} }, 900); }
async function syncDown() {
  if (ST.prov !== 'puter' || !puterSigned()) return;
  try {
    let v = await puter.kv.get('prep_hist2'); if (typeof v === 'string') v = JSON.parse(v);
    if (!v || !Array.isArray(v.list)) { if (H.d.list.length) syncUp(); return; }
    const del = new Set([...(H.d.del || []), ...(v.del || [])]), map = new Map();
    [...v.list, ...H.d.list].forEach(r => { if (r && r.id && !del.has(r.id)) map.set(r.id, r); });
    const merged = [...map.values()].sort((a, b) => b.at - a.at).slice(0, 30);
    if (merged.length !== H.d.list.length || merged.some((r, i) => r.id !== H.d.list[i].id)) { H.d.list = merged; H.d.del = [...del].slice(-200); H.commit(); } else if (H.d.list.length !== v.list.length) syncUp();
  } catch (e) {}
}
const fmtD = t => { const d = new Date(t); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }); };
function renderProg() {
  const hist = H.d.list, ivs = hist.filter(h => h.type === 'iv'), qzs = hist.filter(h => h.type === 'quiz');
  $('pN').textContent = ivs.length; $('pLast').textContent = ivs[0] ? ivs[0].overall : '–'; $('pBest').textContent = ivs.length ? Math.max(...ivs.map(h => h.overall)) : '–';
  $('pQz').textContent = qzs.length ? Math.round(qzs.reduce((s, h) => s + h.pct, 0) / qzs.length) + '%' : '–';
  if (ivs.length >= 2) { const d = ivs[0].overall - ivs[Math.min(3, ivs.length - 1)].overall; $('pHead').textContent = d > 0 ? `Score ${d} point badha — practice kaam kar rahi hai` : d < 0 ? `Pichhle kuch interviews me score ${-d} point gira — kamzor skills par dhyan do` : 'Score stable hai — ab Tough style ya zyada sawal try karo'; }
  else $('pHead').textContent = ivs.length ? 'Pehla interview ho gaya — ek aur do taaki trend dikhe' : hist.length ? 'Ab ek live interview bhi do' : 'Pehla interview do — yahan aapka graph banega';
  $('pCols').innerHTML = hist.slice(0, 14).reverse().map(h => { const v = h.type === 'iv' ? h.overall : h.pct; return `<div title="${esc(h.role)}"><span>${v}</span><i class="${h.type === 'iv' ? '' : 'q'}" style="height:${Math.max(2, v) * .85}%"></i></div>`; }).join('');
  const names = { content: 'Content', depth: 'Depth', structure: 'Structure', clarity: 'Clarity', delivery: 'Delivery' };
  const wk = Object.keys(names).map(k => ({ k, v: ivs.length ? ivs.reduce((s, h) => s + (h.dims[k] || 0), 0) / ivs.length : null })).filter(x => x.v != null).sort((a, b) => a.v - b.v).slice(0, 3);
  $('pWeak').innerHTML = wk.length ? wk.map(w => `<div class="wk"><span>${names[w.k]}</span><div class="bar"><i style="width:${w.v * 10}%"></i></div><b>${w.v.toFixed(1)}</b></div>`).join('') : '<p class="small mute">Abhi data nahi hai.</p>';
  $('pList').innerHTML = hist.length ? hist.map(h => h.type === 'iv'
    ? `<div class="hrow"><div><b>${esc(h.role)}</b><div class="small mute">${esc(fmtD(h.at))} · ${esc(h.level)} · ${h.answered}/${h.n} answered</div></div><div class="row"><span class="score ${band(h.overall)[1]}">${h.overall}</span><button class="sm" data-view="${esc(h.id)}">Report</button><button class="sm" data-del="${esc(h.id)}">Delete</button></div></div>`
    : `<div class="hrow"><div><b>${esc(h.role)}</b> <span class="small mute">· quiz</span><div class="small mute">${esc(fmtD(h.at))} · ${esc(h.lvl)} · ${h.right}/${h.n} sahi</div></div><div class="row"><span class="score">${h.pct}%</span><button class="sm" data-del="${esc(h.id)}">Delete</button></div></div>`).join('')
    : '<p class="small mute">Abhi koi history nahi. Interview ya quiz poora karo, wo yahan apne aap save ho jayega.</p>';
  $$('[data-view]', $('pList')).forEach(b => b.onclick = () => { const r = H.d.list.find(x => x.id === b.dataset.view); if (r) { showTab('iv'); renderReport(r); } });
  $$('[data-del]', $('pList')).forEach(b => b.onclick = () => { if (b.dataset.sure) H.del(b.dataset.del); else { b.dataset.sure = 1; b.textContent = 'Pakka?'; } });
}

/* ============================== ask coach ============================== */
const ASKS = ['Tell me about yourself ka best jawab kaise du?', 'Apni weakness kya batau interview me?', 'Salary expectation par kya bolu?', 'STAR method example ke saath samjhao', 'Nursing me patient safety kaise ensure karte hain?', 'Why should we hire you?'];
$('askChips').innerHTML = ASKS.map(c => `<button class="sm" type="button">${esc(c)}</button>`).join('');
$('askChips').onclick = e => { const b = e.target.closest('button'); if (b) { $('q').value = b.textContent; ask(); } };
let chat = [], askBusy = false, askCtl = null;
function renderChat() {
  const box = $('msgs'); $$('.msg', box).forEach(n => n.remove()); $('askEmpty').hidden = chat.length > 0;
  chat.forEach((m, i) => {
    const d = document.createElement('div'); d.className = 'msg ' + (m.role === 'user' ? 'me' : 'ai');
    d.innerHTML = `<div class="av">${m.role === 'user' ? 'Aap' : 'AI'}</div><div class="col"><div class="bub"></div>${m.role === 'assistant' ? `<div class="row"><button class="sm" data-i="${i}">🔊 Suno</button><button class="sm" data-c="${i}">Copy</button></div>` : ''}</div>`;
    d.querySelector('.bub').textContent = m.content.replace(/\*\*/g, ''); box.appendChild(d);
  });
  $$('[data-i]', box).forEach(b => b.onclick = () => { TTS.cancel(); TTS.say(chat[b.dataset.i].content, { force: true }); });
  $$('[data-c]', box).forEach(b => b.onclick = () => navigator.clipboard.writeText(chat[b.dataset.c].content).then(() => b.textContent = 'Copied', () => {}));
}
const askSys = () => `You are an expert interview and exam preparation coach for Indian students and professionals in any field. Answer accurately and completely but keep it easy to understand. When it suits the question use this shape: a one-line direct answer, a short explanation with an example, (for interview questions) a sample answer the person can say aloud, then 1–2 tips. Short paragraphs and "- " bullets; no tables; no code fences unless code is truly needed. ${langRule()}`;
async function ask() {
  const q = $('q').value.trim(); if (!q || askBusy) return;
  const auth = preAuth(); Mic.end(); TTS.cancel(); $('askLive').textContent = ''; $('askMic').classList.remove('on');
  askBusy = true; $('send').disabled = true; $('stopAsk').hidden = false; askCtl = new AbortController();
  chat.push({ role: 'user', content: q }, { role: 'assistant', content: 'Soch raha hoon…' }); $('q').value = ''; renderChat();
  const bub = $('msgs').lastElementChild.querySelector('.bub'); bub.scrollIntoView({ block: 'nearest' });
  const hist = chat.slice(0, -1).slice(-12).map(m => ({ role: m.role, content: m.content })); while (hist.length && hist[0].role !== 'user') hist.shift();
  let sp = 0;
  try {
    await auth;
    const t = await AI.stream([{ role: 'system', content: askSys() }, ...hist], { signal: askCtl.signal, onText: t => { chat[chat.length - 1].content = t; bub.textContent = t.replace(/\*\*/g, ''); if (ST.askSpeak) { TTS.muted = false; sp = speakFlow(t, sp, false); } } });
    chat[chat.length - 1].content = t; if (ST.askSpeak) speakFlow(t, sp, true);
  } catch (e) { if (!(askCtl.signal.aborted)) chat[chat.length - 1].content = aiErr(e); else if (chat[chat.length - 1].content === 'Soch raha hoon…') chat[chat.length - 1].content = '(Roka gaya)'; }
  renderChat(); askBusy = false; $('send').disabled = false; $('stopAsk').hidden = true;
}
$('send').onclick = ask;
$('q').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
$('clearChat').onclick = () => { TTS.cancel(); chat = []; renderChat(); };
$('stopAsk').onclick = () => { try { askCtl && askCtl.abort(); } catch (e) {} TTS.cancel(); };
$('askSpeak').checked = ST.askSpeak; $('askSpeak').onchange = e => setCfg('askSpeak', e.target.checked);
$('askMic').onclick = () => {
  if (!SR) { toast(micErrText('unsupported')); return; }
  if (Mic.on) { Mic.end(); $('askMic').classList.remove('on'); $('askLive').textContent = ''; return; }
  TTS.cancel(); $('askMic').classList.add('on'); $('askLive').textContent = 'Sun raha hoon… bolo, ruk jaoge to sawal chala jayega.';
  Mic.begin({ lang: srLang(), pauseMs: ST.pause, update: t => { $('q').value = t; $('askLive').textContent = '🎙 ' + t; }, silence: () => { Mic.end(); $('askMic').classList.remove('on'); ask(); }, error: k => { $('askMic').classList.remove('on'); $('askLive').textContent = micErrText(k); } });
};

/* ============================== quiz ============================== */
let QZ = null;
$('qzGo').onclick = async () => {
  const t = $('qzTopic').value.trim(); if (!t) { $('qzMsg').textContent = 'Pehle topic likho.'; $('qzTopic').focus(); return; }
  const auth = preAuth(); $('qzGo').disabled = true; $('qzMsg').textContent = 'Quiz ban raha hai…';
  try {
    await auth;
    const v = await AI.json('You write accurate multiple-choice questions for interview and competitive-exam preparation in India.', `Create ${$('qzN').value} ${$('qzLvl').value.toLowerCase()} multiple-choice questions on "${t}". Each has exactly 4 options and exactly one correct answer (answer = index 0-3); facts must be correct. ${fbRule()} Return JSON: {"questions":[{"q":"...","options":["a","b","c","d"],"answer":0,"why":"one-line explanation"}]}`);
    const qs = (v && v.questions || []).filter(x => x && x.q && Array.isArray(x.options) && x.options.length >= 2);
    if (!qs.length) throw { message: 'Quiz nahi ban paaya, dobara try karo.' };
    QZ = { t, qs, pick: {}, lvl: $('qzLvl').value }; $('qzMsg').textContent = ''; renderQuiz();
  } catch (e) { $('qzMsg').textContent = aiErr(e); }
  $('qzGo').disabled = false;
};
function renderQuiz() {
  const z = QZ; if (!z) return;
  $('qzList').innerHTML = z.qs.map((q, i) => { const p = z.pick[i]; return `<div class="card qq"><h3>${i + 1}. ${esc(q.q)}</h3>${q.options.map((o, j) => `<button class="opt${p != null && j === +q.answer ? ' right' : ''}${p === j && j !== +q.answer ? ' wrong' : ''}" data-q="${i}" data-o="${j}" ${p != null ? 'disabled' : ''}>${'ABCD'[j] || ''}. ${esc(o)}</button>`).join('')}${p != null ? `<div class="why">${p === +q.answer ? '✔ Sahi! ' : '✘ Galat. '}${esc(q.why)}</div>` : ''}</div>`; }).join('');
  $$('.opt', $('qzList')).forEach(b => b.onclick = () => { z.pick[b.dataset.q] = +b.dataset.o; renderQuiz(); });
  const done = Object.keys(z.pick).length, right = Object.entries(z.pick).filter(([i, o]) => o === +z.qs[i].answer).length;
  $('qzTop').hidden = false; $('qzScore').textContent = `${right} / ${z.qs.length} sahi`;
  $('qzSub').textContent = done < z.qs.length ? `${z.t} · ${z.qs.length - done} sawal baaki` : `${z.t} · poora hua (${Math.round(right / z.qs.length * 100)}%) · progress me save ho gaya`;
  if (done === z.qs.length && !z.saved) { z.saved = true; H.add({ id: 'q' + Date.now().toString(36), type: 'quiz', at: Date.now(), role: String(z.t).slice(0, 120), lvl: z.lvl, pct: Math.round(right / z.qs.length * 100), right, n: z.qs.length }); }
}

/* ============================== settings dialog ============================== */
const dlg = $('settings');
function fillVoices() {
  const vs = synth ? synth.getVoices() : [], sel = $('voiceName');
  sel.innerHTML = '<option value="">Auto</option>' + vs.filter(v => /^(en|hi)/i.test(v.lang)).map(v => `<option value="${esc(v.name)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
  sel.value = ST.voiceName;
}
function provUI() { const p = ST.prov; $('gemBox').hidden = p !== 'gemini'; $('putBox').hidden = p !== 'puter'; $('pmWrap').hidden = ST.speed !== 'custom'; puterStat(); }
function puterStat() { $('pStat').textContent = !window.puter ? 'Puter load nahi hua.' : puterSigned() ? 'Sign in ✔' : 'Sign in nahi hain.'; $('pSign').textContent = puterSigned() ? 'Switch account' : 'Sign in'; }
function openSettings() {
  $$('[name=prov]').forEach(r => r.checked = r.value === ST.prov);
  $('gkey').value = ST.gkey; $('gmodel').value = ST.gmodel; $('speed').value = ST.speed; $('pmodel').value = ST.pmodel;
  $('voiceOut').checked = ST.voiceOut; $('coach').checked = ST.coach; $('rate').value = ST.rate; $('rateV').textContent = ST.rate + '×'; $('micLang').value = ST.micLang; $('pause').value = String(ST.pause);
  fillVoices(); provUI(); dlg.showModal();
}
$('setBtn').onclick = openSettings;
$$('[name=prov]').forEach(r => r.onchange = () => { setCfg('prov', r.value); provUI(); banner(); if (r.value === 'puter') syncDown(); });
[['gkey', 'gkey'], ['gmodel', 'gmodel'], ['pmodel', 'pmodel']].forEach(([id, k]) => $(id).oninput = e => { setCfg(k, e.target.value.trim()); banner(); });
$('speed').onchange = e => { setCfg('speed', e.target.value); puterModelBad = false; provUI(); };
$('voiceOut').onchange = e => setCfg('voiceOut', e.target.checked);
$('coach').onchange = e => { setCfg('coach', e.target.checked); if (IV) IV.items.forEach(paintChip); };
$('voiceName').onchange = e => setCfg('voiceName', e.target.value);
$('rate').oninput = e => { setCfg('rate', +e.target.value); $('rateV').textContent = e.target.value + '×'; };
$('micLang').onchange = e => setCfg('micLang', e.target.value);
$('pause').onchange = e => setCfg('pause', +e.target.value);
$('pSign').onclick = () => { if (!window.puter) return puterStat(); puter.auth.signIn(puterSigned() ? { request_auth: true } : undefined).then(() => { puterStat(); banner(); syncDown(); }, e => { $('pStat').textContent = (e && e.error === 'popup_blocked') || e === 'popup_blocked' ? 'Popup block hua — browser me popups allow karo.' : 'Sign in nahi hua.'; }); };
$('aiTest').onclick = async () => {
  const out = $('aiTestOut'); const auth = preAuth(); out.textContent = 'Test ho raha hai…';
  const t0 = performance.now(); let first = 0;
  try { await auth; await AI.stream([{ role: 'user', content: 'Reply with the single word: ready' }], { onText: () => { if (!first) first = performance.now() - t0; } }); out.textContent = `✔ Pehla shabd ${(first / 1000).toFixed(1)} s me, poora jawab ${((performance.now() - t0) / 1000).toFixed(1)} s me.`; }
  catch (e) { out.textContent = aiErr(e); }
};
$('expHist').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(H.d, null, 1)], { type: 'application/json' })); a.download = 'prepcoach-history.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
$('clrHist').onclick = e => { const b = e.target; if (b.dataset.sure) { H.d = { ts: Date.now(), list: [], del: [...new Set([...(H.d.del || []), ...H.d.list.map(r => r.id)])].slice(-200) }; H.commit(); b.textContent = 'History delete'; delete b.dataset.sure; toast('History delete ho gayi.'); } else { b.dataset.sure = 1; b.textContent = 'Pakka delete karein?'; } };
if (synth) synth.onvoiceschanged = fillVoices;


/* ============================== self-check ============================== */
$('diagBtn').onclick = async () => {
  const out = $('diagOut'); out.hidden = false; const L = [];
  const show = () => out.textContent = L.join('\n');
  const ok = (b, t) => L.push((b ? '✔ ' : '✘ ') + t);
  const ua = navigator.userAgent, br = /Brave/i.test(ua) || navigator.brave ? 'Brave' : /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /Edg\//.test(ua) ? 'Edge' : /Firefox/i.test(ua) ? 'Firefox' : /Chrome\/(\d+)/.test(ua) ? 'Chrome ' + RegExp.$1 : 'Other';
  L.push('Browser: ' + br + (navigator.userAgent.includes('Mobile') ? ' (mobile)' : '')); 
  ok(window.isSecureContext, 'Secure page (https)');
  ok(CSS.supports('color', 'light-dark(#000,#fff)'), 'Browser version naya hai (light-dark colours)');
  let st = false; try { localStorage.setItem('prep_t', '1'); localStorage.removeItem('prep_t'); st = true; } catch (e) {} ok(st, 'Storage allowed (private/incognito me band ho sakta hai)');
  ok(!!window.puter, 'Puter script load hua' + (window.puter ? '' : ' — ad-blocker/shield js.puter.com block kar raha ho sakta hai'));
  if (window.puter) ok(puterSigned(), 'Puter sign-in' + (puterSigned() ? '' : ' — abhi sign in nahi'));
  ok(!!SR, 'Voice input (mic typing) support' + (SR ? '' : ' — Chrome/Edge chahiye'));
  { const hv = synth ? synth.getVoices().filter(v => /^hi/i.test(v.lang)).length : 0; ok(hv > 0, 'Hindi awaaz (hi-IN) ' + (hv ? 'mili' : 'nahi mili — phone Settings > Text-to-speech me Google Hindi voice install karo')); }
  ok(!!synth, 'Voice output support' + (synth ? ' (' + synth.getVoices().length + ' voices)' : ''));
  L.push('AI engine: ' + (ST.prov === 'gemini' ? 'Gemini (' + (ST.gkey ? 'key hai' : 'key nahi') + ')' : 'Puter, model: ' + (puterModel() || 'default')));
  L.push('AI test chal raha hai…'); show();
  const t0 = performance.now();
  try { await preAuth(); let first = 0; await AI.stream([{ role: 'user', content: 'Reply with the single word: ready' }], { onText: () => { if (!first) first = performance.now() - t0; } }); L.pop(); L.push('✔ AI jawab diya: pehla shabd ' + (first / 1000).toFixed(1) + ' s, poora ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s'); }
  catch (e) { L.pop(); let raw = ''; try { raw = typeof e === 'string' ? e : JSON.stringify(e, Object.getOwnPropertyNames(Object(e))); } catch (x) { raw = String(e); } L.push('✘ AI error: ' + aiErr(e)); L.push('   detail: ' + raw.slice(0, 300)); }
  show();
};
window.addEventListener('error', e => { if (e && e.message && !/ResizeObserver/.test(e.message)) toast('Error: ' + String(e.message).slice(0, 120)); });
window.addEventListener('unhandledrejection', e => { const m = e && e.reason && (e.reason.message || e.reason.error || e.reason); if (m && !/abort/i.test(String(m))) console.warn('[PrepCoach] unhandled', e.reason); });

/* ============================== install + start ============================== */
let deferred = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('install').hidden = false; });
$('install').onclick = async () => { if (!deferred) return; deferred.prompt(); try { await deferred.userChoice; } catch (e) {} deferred = null; $('install').hidden = true; };
if ('serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname))) navigator.serviceWorker.register('sw.js').catch(() => {});
$('ivStart').onclick = startInterview;
renderChat(); renderProg(); banner();
let tries = 0; const wait = setInterval(() => { tries++; if (window.puter && puter.auth) { clearInterval(wait); banner(); syncDown(); } else if (tries > 40) { clearInterval(wait); banner(); } }, 250);
if (location.protocol === 'file:') { $('banner').hidden = false; $('banner').innerHTML = 'File ko seedha double-click se kholne par AI sign-in kaam nahi karega. Ise Netlify ya GitHub Pages par upload karke kholo (README dekho).'; }
})();
