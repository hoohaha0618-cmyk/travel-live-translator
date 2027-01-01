/* Travel Live Translator — Gemini 동시 자동 감지 엔진 (v4 · BYOK · 무료 티어)
 *
 * - API 키는 이 브라우저 localStorage(tlt-gemini-key-v4)에만 저장합니다. 코드·저장소·서버로 절대 전송하지 않습니다.
 * - 녹음: MediaRecorder 로 마이크 오디오를 캡처 (audio/mp4 [iPhone Safari] → audio/webm;codecs=opus → audio/webm 자동 선택)
 * - 스마트 자동 전송(VAD): Web Audio AnalyserNode RMS 로 무음 감지 — 말하기 시작한 뒤 약 0.9초 침묵이 이어지면
 *   클립을 잘라 즉시 전송합니다. 마이크 버튼을 한 번 더 탭해도 즉시 전송(flush)합니다.
 * - 짧은 오디오(0.35초 미만 또는 무음)는 API 낭비 없이 스킵합니다.
 * - 단일 generateContent 호출(JSON 응답): { lang, original, translation, pron }
 * - 모델 오류(404/400) 시 다음 후보 모델로 1회 자동 폴백. 401/403·429·네트워크 오류는 한국어 안내로 변환합니다.
 */
(function (global) {
  'use strict';

  const KEY_STORE = 'tlt-gemini-key-v4';
  const MODEL_STORE = 'tlt-gemini-model-v4';
  const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

  const MODELS = [
    { id: 'gemini-3.8-flash', label: 'gemini-3.8-flash · 기본 (무료 티어)' },
    { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite · 초고속' },
    { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash · 호환' }
  ];
  const DEFAULT_MODEL = MODELS[0].id;
  const MIME_CANDIDATES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];

  /* 스마트 자동 전송(VAD) 설정 */
  const VAD = {
    silenceMs: 900,     /* 말하기 시작한 뒤 이만큼 조용하면 자동 전송 */
    minClipMs: 350,     /* 이보다 짧은 클립은 API 낭비 없이 스킵 */
    minSpeechMs: 180,   /* 실제 소리가 난 시간이 이보다 짧으면 무음으로 간주 */
    threshold: 0.012,   /* RMS 무음 문턱 */
    pollMs: 50,
    maxClipMs: 15000    /* 너무 길게 이어지면 안전하게 자동 전송 */
  };

  const ERRORS = {
    auth:    ['Gemini API 키가 올바르지 않아요', '설정(⚙️)에서 키를 다시 확인하거나 새 무료 키를 넣어 주세요.'],
    quota:   ['Gemini 무료 한도를 넘었어요', '잠시 후 다시 말해 주세요. 설정에서 다른 모델을 골라도 좋아요.'],
    network: ['인터넷 연결이 불안정해요', '5G·Wi‑Fi 연결을 확인하고 다시 말해 주세요.'],
    timeout: ['Gemini 응답이 늦어지고 있어요', '잠시 후 다시 말해 주세요.'],
    server:  ['Gemini 서버가 잠시 응답하지 않아요', '잠시 후 다시 시도해 주세요.'],
    model:   ['지금 고른 Gemini 모델을 쓸 수 없어요', '설정(⚙️)에서 다른 모델을 골라 주세요.'],
    bad:     ['요청을 처리하지 못했어요', '잠시 후 다시 말해 주세요.'],
    parse:   ['번역 결과를 읽지 못했어요', '다시 한 번 말해 주세요.'],
    empty:   ['무슨 말인지 못 들었어요', '조금 더 가까이에서 다시 말해 주세요.'],
    read:    ['녹음 파일을 읽지 못했어요', '다시 한 번 말해 주세요.'],
    nokey:   ['Gemini 키가 없어요', '설정(⚙️)에서 무료 키를 먼저 넣어 주세요.']
  };

  function nowMs() {
    return (global.performance && typeof performance.now === 'function') ? performance.now() : Date.now();
  }
  function elapsed(since) {
    return Math.max(1, Math.round(nowMs() - since));
  }
  function errText(code) {
    const e = ERRORS[code] || ERRORS.bad;
    return { title: e[0], body: e[1] };
  }

  /* ───────────────────────── BYOK 저장 (localStorage 전용) ───────────────────────── */
  function getKey() {
    try { return String(global.localStorage.getItem(KEY_STORE) || '').trim(); } catch (e) { return ''; }
  }
  function setKey(k) {
    const v = String(k || '').trim();
    try { global.localStorage.setItem(KEY_STORE, v); return true; } catch (e) { return false; }
  }
  function clearKey() {
    try { global.localStorage.removeItem(KEY_STORE); } catch (e) {}
  }
  function hasKey() {
    return getKey().length >= 16;
  }
  function getModel() {
    try {
      const m = String(global.localStorage.getItem(MODEL_STORE) || '');
      return MODELS.some(function (x) { return x.id === m; }) ? m : DEFAULT_MODEL;
    } catch (e) { return DEFAULT_MODEL; }
  }
  function setModel(m) {
    let v = String(m || '');
    if (!MODELS.some(function (x) { return x.id === v; })) v = DEFAULT_MODEL;
    try { global.localStorage.setItem(MODEL_STORE, v); } catch (e) {}
    return v;
  }
  /* 선택 모델 → (모델 오류 시) 다음 후보 1개 */
  function fallbackOrder(sel) {
    const ids = MODELS.map(function (m) { return m.id; });
    const i = ids.indexOf(sel);
    if (i < 0) return [sel, ids[0]];
    return [ids[i], ids[(i + 1) % ids.length]];
  }

  /* ───────────────────────── 프롬프트 · 요청 본문 ───────────────────────── */
  function foreignOf(pair) { return pair === 'en' ? 'en' : 'ja'; }

  function buildPrompt(pair) {
    const f = foreignOf(pair);
    const fName = f === 'en' ? '영어' : '일본어';
    const pronLine = f === 'ja'
      ? '4. pron: translation이 일본어일 때만, 그 일본어를 한국어 한글로 읽는 발음(예: "요야쿠 시마시타")을 짧고 정확하게 적어. translation이 한국어면 pron은 빈 문자열 ""이야.'
      : '4. pron: 항상 빈 문자열 ""로 둬.';
    return [
      '너는 여행 현장 전용 실시간 통역사다. 첨부한 오디오를 듣고 아래 JSON 하나만 출력해.',
      '[규칙]',
      '1. 이 오디오를 듣고 실제로 말한 언어를 자동 판별해: "ko" 또는 "' + f + '". 한국어와 ' + fName + '가 섞여 있으면 핵심 의도에 맞는 주 언어 하나를 골라.',
      '2. original: 들린 말을 들린 그대로 정확히 적어.',
      '3. translation: 반대 언어로 번역해. lang이 "ko"면 자연스러운 여행 ' + fName + ' 회화로, lang이 "' + f + '"면 자연스러운 한국어로. 여행 현장에서 바로 쓰는 자연스러운 말투로.',
      pronLine,
      '5. 통역만 해. 질문에 답하거나 설명·부연을 붙이지 말고, JSON 외의 글자는 출력하지 마.',
      '출력 형식: {"lang":"ko" 또는 "' + f + '","original":"...","translation":"...","pron":"..."}'
    ].join('\n');
  }

  function buildBody(audioB64, mime, pair) {
    const f = foreignOf(pair);
    return {
      contents: [{
        role: 'user',
        parts: [
          { text: buildPrompt(pair) },
          { inlineData: { mimeType: mime || 'audio/webm', data: audioB64 } }
        ]
      }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            lang: { type: 'STRING', enum: ['ko', f] },
            original: { type: 'STRING' },
            translation: { type: 'STRING' },
            pron: { type: 'STRING' }
          },
          required: ['lang', 'original', 'translation']
        }
      }
    };
  }

  /* ───────────────────────── Blob → base64 ───────────────────────── */
  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      try {
        const fr = new FileReader();
        fr.onload = function () {
          const s = String(fr.result || '');
          const i = s.indexOf(',');
          resolve(i >= 0 ? s.slice(i + 1) : s);
        };
        fr.onerror = function () { reject(new Error('read')); };
        fr.readAsDataURL(blob);
      } catch (e) { reject(e); }
    });
  }

  /* ───────────────────────── generateContent 호출 ───────────────────────── */
  function classifyError(status, errStatus, msg) {
    const m = String(msg || '');
    const st = String(errStatus || '');
    if (/API key not valid|API_KEY_INVALID|API key expired|API key not found/i.test(m)) return 'auth';
    if (status === 401) return 'auth';
    if (status === 403) return (st === 'RESOURCE_EXHAUSTED' || /quota|exceeded/i.test(m)) ? 'quota' : 'auth';
    if (status === 429) return 'quota';
    if (status === 404) return 'model';
    if (status === 400) {
      if (/model/i.test(m) && /not found|not supported|invalid|unknown|unsupported/i.test(m)) return 'model';
      if (st === 'FAILED_PRECONDITION' && /model/i.test(m)) return 'model';
      return 'bad';
    }
    if (status >= 500) return 'server';
    return 'server';
  }

  async function callGenerate(model, body, key, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 30000);
    let res;
    try {
      res = await fetch(API_BASE + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
        cache: 'no-store'
      });
    } catch (e) {
      clearTimeout(timer);
      const aborted = e && (e.name === 'AbortError' || /abort/i.test(String(e.message || '')));
      return { ok: false, status: 0, code: aborted ? 'timeout' : 'network' };
    }
    clearTimeout(timer);
    let text = '';
    try { text = await res.text(); } catch (e) {}
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) {}
    if (res.ok) return { ok: true, status: res.status, data: data };
    const errObj = (data && data.error) || {};
    const msg = String(errObj.message || text || ('HTTP ' + res.status));
    const code = classifyError(res.status, errObj.status, msg);
    return { ok: false, status: res.status, code: code, message: msg };
  }

  /* ───────────────────────── 응답 파싱 ───────────────────────── */
  function extractText(data) {
    try {
      const cand = data && data.candidates && data.candidates[0];
      const parts = cand && cand.content && cand.content.parts;
      if (Array.isArray(parts)) {
        return parts.map(function (p) { return p && typeof p.text === 'string' ? p.text : ''; }).join('').trim();
      }
    } catch (e) {}
    return '';
  }

  function parseResult(data, pair) {
    const f = foreignOf(pair);
    const text = extractText(data);
    if (!text) return { ok: false, code: 'parse' };
    let obj = null;
    try { obj = JSON.parse(text); } catch (e) {
      const m = text.match(/\{[\s\S]*\}/);
      if (m) { try { obj = JSON.parse(m[0]); } catch (e2) {} }
    }
    if (!obj || typeof obj !== 'object') return { ok: false, code: 'parse' };

    let lang = String(obj.lang || '').trim().toLowerCase();
    let original = String(obj.original || '').trim();
    let translation = String(obj.translation || '').trim();
    let pron = String(obj.pron || '').trim();

    if (!original && !translation) return { ok: false, code: 'empty' };
    if (lang !== 'ko' && lang !== f) {
      /* 모델이 언어 코드를 빠뜨리면 원문 문자로 추론 */
      lang = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/.test(original) ? 'ko' : f;
    }
    if (!original) original = lang === 'ko' ? translation : '';
    if (!translation) translation = original;
    if (lang !== 'ko' || f !== 'ja') pron = '';
    if (lang === 'ko' && f === 'ja' && pron) pron = pron.replace(/\[|\]|\(|\)/g, '').trim();

    return { ok: true, lang: lang, original: original, translation: translation, pron: pron };
  }

  /* ───────────────────────── 오디오 → 번역 (단일 호출) ───────────────────────── */
  async function translateAudio(opts) {
    opts = opts || {};
    const key = String(opts.key || getKey() || '').trim();
    const pair = opts.pair === 'en' ? 'en' : 'ja';
    const startedAt = (typeof opts.t0 === 'number') ? opts.t0 : nowMs();
    const model0 = opts.model || getModel();

    function fail(code, model) {
      const e = errText(code);
      return { ok: false, code: code, title: e.title, body: e.body, ms: elapsed(startedAt), model: model || model0, engine: 'Gemini' };
    }

    if (!key) return fail('nokey', model0);
    const blob = opts.blob;
    if (!blob || !blob.size) return fail('empty', model0);

    let b64;
    try { b64 = await blobToBase64(blob); } catch (e) { return fail('read', model0); }

    const mime = opts.mime || blob.type || 'audio/webm';
    const body = buildBody(b64, mime, pair);
    const order = fallbackOrder(model0);

    let r = await callGenerate(order[0], body, key, opts.timeoutMs);
    let used = order[0];
    if (!r.ok && r.code === 'model' && order[1] && order[1] !== order[0]) {
      /* 모델 오류(404/400) → 다음 후보 모델로 1회 자동 폴백 */
      const r2 = await callGenerate(order[1], body, key, opts.timeoutMs);
      if (r2.ok) { r = r2; used = order[1]; }
      else if (r2.code !== 'model') { r = r2; used = order[1]; }
      else { r = r2; used = order[1]; }
    }
    if (!r.ok) return fail(r.code, used);

    const parsed = parseResult(r.data, pair);
    if (!parsed.ok) return fail(parsed.code || 'parse', used);
    return {
      ok: true, lang: parsed.lang, original: parsed.original, translation: parsed.translation, pron: parsed.pron,
      ms: elapsed(startedAt), model: used, engine: 'Gemini'
    };
  }

  /* ───────────────────────── 연결 테스트 (가벼운 텍스트 호출) ───────────────────────── */
  async function testConnection(key, model) {
    const k = String(key || '').trim();
    if (k.length < 16) {
      const e = errText('nokey');
      return { ok: false, code: 'nokey', title: e.title, body: e.body };
    }
    const m0 = (model && MODELS.some(function (x) { return x.id === model; })) ? model : getModel();
    const order = fallbackOrder(m0);
    const body = {
      contents: [{ role: 'user', parts: [{ text: '연결 확인이야. "OK" 한 단어만 답해.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 16 }
    };
    let r = await callGenerate(order[0], body, k, 20000);
    let used = order[0];
    let fellBack = false;
    if (!r.ok && r.code === 'model' && order[1] && order[1] !== order[0]) {
      r = await callGenerate(order[1], body, k, 20000);
      used = order[1];
      fellBack = true;
    }
    if (r.ok) return { ok: true, model: used, fellBack: fellBack };
    const e = errText(r.code);
    return { ok: false, code: r.code, title: e.title, body: e.body, status: r.status || 0, message: r.message || '' };
  }

  /* ───────────────────────── 마이크 캡처 + VAD 리스너 ───────────────────────── */
  function pickMime() {
    const MR = global.MediaRecorder;
    if (!MR) return '';
    if (typeof MR.isTypeSupported === 'function') {
      for (let i = 0; i < MIME_CANDIDATES.length; i++) {
        try { if (MR.isTypeSupported(MIME_CANDIDATES[i])) return MIME_CANDIDATES[i]; } catch (e) {}
      }
    }
    return '';
  }

  /* handlers: onSpeechStart(), onClip({blob, mime, durationMs, speechMs, endedAt}), onSkip({reason,...}), onError(code), onLevel(0..1) */
  function createListener(handlers) {
    const h = handlers || {};
    let stream = null, ctx = null, source = null, analyser = null, buf = null;
    let timer = null;
    let recorder = null, chunks = [], clip = null, mime = '';
    let state = 'idle'; /* idle | listening | speech | paused */
    let destroyed = false;

    function emit(name, arg) {
      if (destroyed && name !== 'onError') return;
      try { if (typeof h[name] === 'function') h[name](arg); } catch (e) {}
    }
    function setState(s) { state = s; }

    function rmsNow() {
      try {
        if (analyser && typeof analyser.getFloatTimeDomainData === 'function') {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) { const v = buf[i]; sum += v * v; }
          return Math.sqrt(sum / buf.length);
        }
        if (analyser && typeof analyser.getByteTimeDomainData === 'function') {
          const b = new Uint8Array(buf.length);
          analyser.getByteTimeDomainData(b);
          let sum = 0;
          for (let i = 0; i < b.length; i++) { const v = (b[i] - 128) / 128; sum += v * v; }
          return Math.sqrt(sum / b.length);
        }
      } catch (e) {}
      return 0;
    }

    function onRecorderStop() {
      const now = nowMs();
      const c = clip;
      const rec = recorder;
      const parts = chunks;
      clip = null; recorder = null; chunks = [];
      if (!c) return;

      const durationMs = Math.max(0, Math.round(now - c.t0));
      const endedAt = (typeof c.endedAt === 'number') ? c.endedAt : now;
      const type = (rec && rec.mimeType) || mime || (parts[0] && parts[0].type) || 'audio/webm';
      let blob = null;
      try { blob = new Blob(parts, { type: type }); } catch (e) { blob = null; }
      const size = (blob && blob.size) || 0;

      if (destroyed) return;

      if (durationMs < VAD.minClipMs || c.speechMs < VAD.minSpeechMs || !size) {
        /* 짧은 오디오·무음 → API 낭비 없이 스킵하고 다시 듣기 */
        if (state === 'paused') setState('listening');
        emit('onSkip', { reason: c.speechMs < VAD.minSpeechMs ? 'silent' : 'too-short', durationMs: durationMs, speechMs: c.speechMs });
        return;
      }
      /* 클립 완성 → 앱이 처리할 때까지 일시정지 (앱이 resume 호출) */
      emit('onClip', { blob: blob, mime: type, durationMs: durationMs, speechMs: c.speechMs, endedAt: endedAt });
    }

    function beginClip(now) {
      chunks = [];
      clip = { t0: now, speechMs: VAD.pollMs, endedAt: 0 };
      setState('speech');
      try {
        const MR = global.MediaRecorder;
        if (mime) {
          try { recorder = new MR(stream, { mimeType: mime }); } catch (e1) { recorder = new MR(stream); }
        } else {
          recorder = new MR(stream);
        }
        recorder.ondataavailable = function (ev) {
          if (ev && ev.data && (ev.data.size === undefined || ev.data.size > 0)) chunks.push(ev.data);
        };
        recorder.onerror = function () { emit('onError', 'recorder'); };
        recorder.onstop = onRecorderStop;
        try { recorder.start(250); } catch (e2) { recorder.start(); }
      } catch (e) {
        recorder = null; clip = null; chunks = [];
        setState('listening');
        emit('onError', 'recorder');
        return;
      }
      emit('onSpeechStart');
    }

    function endClip(now, reason) {
      if (state !== 'speech' || !clip) return false;
      clip.endedAt = now;
      setState('paused');
      const rec = recorder;
      try {
        if (rec && rec.state !== 'inactive') {
          rec.stop();
        } else {
          onRecorderStop();
        }
      } catch (e) {
        onRecorderStop();
      }
      return true;
    }

    function tick() {
      if (destroyed || (state !== 'listening' && state !== 'speech')) return;
      const now = nowMs();
      const rms = rmsNow();
      const loud = rms >= VAD.threshold;
      if (typeof h.onLevel === 'function') emit('onLevel', Math.min(1, rms * 6));
      if (state === 'listening') {
        if (loud) beginClip(now);
      } else if (state === 'speech' && clip) {
        if (loud) { clip.speechMs += VAD.pollMs; clip.lastLoud = now; }
        const lastLoud = clip.lastLoud || clip.t0;
        if (!loud && (now - lastLoud) >= VAD.silenceMs) {
          endClip(now, 'vad');
        } else if (now - clip.t0 >= VAD.maxClipMs) {
          endClip(now, 'max');
        }
      }
    }

    function release() {
      if (timer) { clearInterval(timer); timer = null; }
      try { if (source && typeof source.disconnect === 'function') source.disconnect(); } catch (e) {}
      try { if (ctx && typeof ctx.close === 'function' && ctx.state !== 'closed') ctx.close(); } catch (e) {}
      try {
        if (stream) {
          const tracks = (stream.getTracks ? stream.getTracks() : (stream.getAudioTracks ? stream.getAudioTracks() : []));
          tracks.forEach(function (t) { try { t.stop(); } catch (e) {} });
        }
      } catch (e) {}
      stream = null; ctx = null; source = null; analyser = null; buf = null;
    }

    async function start() {
      if (destroyed) return false;
      if (state !== 'idle') return true;
      const nav = global.navigator || {};
      if (!nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== 'function' || typeof global.MediaRecorder === 'undefined') {
        emit('onError', 'unsupported');
        return false;
      }
      try {
        stream = await nav.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });
      } catch (e) {
        const n = (e && e.name) || '';
        if (destroyed) return false;
        if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') emit('onError', 'not-allowed');
        else if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') emit('onError', 'audio-capture');
        else emit('onError', 'mic');
        return false;
      }
      if (destroyed) {
        /* 마이크를 얻는 사이에 세션이 꺼졌으면 바로 정리 */
        release();
        return false;
      }
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) throw new Error('no-audiocontext');
        ctx = new AC();
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          try { await ctx.resume(); } catch (e) {}
        }
        if (destroyed) { release(); return false; }
        source = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser();
        try { analyser.fftSize = 1024; } catch (e) {}
        try { if ('smoothingTimeConstant' in analyser) analyser.smoothingTimeConstant = 0.2; } catch (e) {}
        source.connect(analyser);
        buf = new Float32Array(analyser.fftSize || 1024);
        mime = pickMime();
      } catch (e) {
        release();
        emit('onError', 'audio');
        return false;
      }
      if (destroyed) { release(); return false; }
      setState('listening');
      timer = setInterval(tick, VAD.pollMs);
      return true;
    }

    /* 사용자가 마이크 버튼을 한 번 더 탭 → 말하는 중이면 지금 바로 잘라서 전송 */
    function flush() {
      if (state !== 'speech') return false;
      return endClip(nowMs(), 'manual');
    }
    /* TTS 재생·번역 처리 중에는 마이크를 잠시 멈춤 (되울림 방지) */
    function pause() {
      if (state === 'paused' || state === 'idle') return;
      setState('paused');
      const rec = recorder;
      recorder = null; clip = null; chunks = [];
      if (rec) {
        try { rec.onstop = null; rec.ondataavailable = null; } catch (e) {}
        try { if (rec.state !== 'inactive') rec.stop(); } catch (e) {}
      }
    }
    function resume() {
      if (destroyed) return;
      if (state === 'paused') setState('listening');
    }
    function stop() {
      destroyed = true;
      setState('idle');
      const rec = recorder;
      recorder = null; clip = null; chunks = [];
      if (rec) {
        try { rec.onstop = null; rec.ondataavailable = null; } catch (e) {}
        try { if (rec.state !== 'inactive') rec.stop(); } catch (e) {}
      }
      release();
    }

    return {
      start: start,
      flush: flush,
      pause: pause,
      resume: resume,
      stop: stop,
      isRecording: function () { return state === 'speech'; },
      isPaused: function () { return state === 'paused'; },
      getState: function () { return state; }
    };
  }

  global.TLTGemini = {
    KEY_STORE: KEY_STORE,
    MODEL_STORE: MODEL_STORE,
    MODELS: MODELS,
    DEFAULT_MODEL: DEFAULT_MODEL,
    VAD: VAD,
    ERRORS: ERRORS,
    getKey: getKey,
    setKey: setKey,
    clearKey: clearKey,
    hasKey: hasKey,
    getModel: getModel,
    setModel: setModel,
    buildPrompt: buildPrompt,
    buildBody: buildBody,
    translateAudio: translateAudio,
    testConnection: testConnection,
    createListener: createListener,
    pickMime: pickMime,
    parseResult: parseResult
  };
})(typeof window !== 'undefined' ? window : globalThis);
