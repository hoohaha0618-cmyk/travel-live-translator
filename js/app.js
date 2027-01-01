/* Travel Live Translator — 앱 컨트롤러 v4
 * v3의 단일 대화 화면·초심플 UI 그대로 + Gemini 동시 자동 감지(BYOK · 무료 키) 추가
 * - Gemini 모드 ON(키 있음): 마이크 하나로 계속 듣고, 말을 멈추면 0.9초 뒤 자동 전송 → 언어(ko/ja/en) 자동 판별 → 좌/우 말풍선 자동 배치
 * - Gemini 모드 OFF(키 없음): v3 그대로 무료 Web Speech 자동 핑퐁 + '🔑 Gemini 무료 키 넣기' 안내 칩
 * - 모든 말풍선에 원문 + 번역 + (일본어면) 한글 발음 가이드 · ⚡ ms · Gemini · 180° · TTS · 2× PNG 요약 카드
 */
(function () {
  'use strict';

  const P = window.TLTPhrases;
  const E = window.TLTEngines;
  const jaPron = window.TLTJaPron;
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const vibe = function (ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch (e) {} };

  const PREFS_KEY = 'tlt-prefs-v3';
  const HIST_KEY = 'tlt-history-v3'; /* v3: 새 저장 키로 깨끗한 첫 화면 (v1/v2 테스트 기록과 분리) */
  const MAX_HIST = 200;

  const LANGS = {
    ko: { code: 'ko', tag: 'KO', flag: '🇰🇷', name: '한국어', bcp: 'ko-KR', prompt: '한국어로 말해 주세요…' },
    ja: { code: 'ja', tag: 'JA', flag: '🇯🇵', name: '일본어', bcp: 'ja-JP', prompt: '日本語でお話しください…' },
    en: { code: 'en', tag: 'EN', flag: '🇺🇸', name: '영어', bcp: 'en-US', prompt: 'Please speak in English…' }
  };

  const state = {
    pair: 'ja',            /* 'ja' | 'en' */
    rotated: false,
    ttsAuto: true,
    pron: true,
    listenLang: 'ko',      /* 'ko' | 'them' */
    session: false,        /* 마이크 세션 켜짐 여부 */
    phase: 'idle',         /* idle | listening | recording | translating | speaking */
    interim: '',
    engineMode: 'free',    /* 'free' | 'gemini' (Gemini 무료 키가 저장돼 있으면 gemini) */
    history: []
  };

  const els = {};
  const turnMap = new Map();
  const uid = Math.random().toString(36).slice(2, 7);
  let turnSeq = 0;
  let rec = null;
  let ttsPlaying = false;
  let ttsToken = 0;
  let turnBusy = false;
  let listener = null;      /* Gemini VAD 마이크 리스너 */
  let geminiStarting = false;
  let geminiToken = 0;      /* 세션이 바뀌면 진행 중인 Gemini 응답을 무시 */
  let demo = { active: false, id: null, step: 0, token: 0, timer: null };
  let demoInterim = null;
  let liveKey = '';
  let flatHinted = false;
  let clearArmed = 0;
  let scrollPending = false;

  /* ───────────────────────── 유틸 ───────────────────────── */
  function pairLang() { return LANGS[state.pair]; }
  function listenCode() { return state.listenLang === 'ko' ? 'ko' : state.pair; }
  function oppositeLang(l) { return l === 'ko' ? 'them' : 'ko'; }
  function langLabel(code) { return LANGS[code].flag + ' ' + LANGS[code].name; }
  function fmtTime(d) {
    const dt = d instanceof Date ? d : new Date(d);
    const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return p2(dt.getHours()) + ':' + p2(dt.getMinutes());
  }

  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 2400);
  }
  function scrollChat() {
    if (scrollPending) return;
    scrollPending = true;
    requestAnimationFrame(function () {
      scrollPending = false;
      els.chat.scrollTop = els.chat.scrollHeight;
    });
  }

  /* ───────────────────────── 저장/복원 ───────────────────────── */
  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) {
        /* v3 설정이 없으면 v2에서 고른 언어 쌍만 이어받는다 (기록은 tlt-history-v3로 새로 시작) */
        const old = JSON.parse(localStorage.getItem('tlt-prefs-v2') || 'null');
        if (old && (old.pair === 'ja' || old.pair === 'en')) state.pair = old.pair;
      } else {
        const p = JSON.parse(raw) || {};
        if (p.pair === 'ja' || p.pair === 'en') state.pair = p.pair;
        if (typeof p.rotated === 'boolean') state.rotated = p.rotated;
        if (typeof p.ttsAuto === 'boolean') state.ttsAuto = p.ttsAuto;
        if (typeof p.pron === 'boolean') state.pron = p.pron;
      }
    } catch (e) {}
    try {
      const h = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
      if (Array.isArray(h)) {
        state.history = h.filter(function (t) { return t && (t.who === 'them' || t.who === 'me'); }).map(function (t) {
          t.t = t.t ? new Date(t.t) : new Date();
          return t;
        });
      }
    } catch (e) { state.history = []; }
  }
  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        pair: state.pair, rotated: state.rotated, ttsAuto: state.ttsAuto, pron: state.pron
      }));
    } catch (e) {}
  }
  function saveHistory() {
    try {
      const arr = state.history.slice(-MAX_HIST).map(function (t) {
        return {
          who: t.who, src: t.src, tr: t.tr, pron: t.pron || '', ok: t.ok, ms: t.ms, engine: t.engine,
          cached: !!t.cached, fallback: !!t.fallback, source: t.source, pair: t.pair,
          t: t.t instanceof Date ? t.t.toISOString() : t.t
        };
      });
      localStorage.setItem(HIST_KEY, JSON.stringify(arr));
    } catch (e) {}
  }

  /* ───────────────────────── 말풍선 렌더 ───────────────────────── */
  function turnInner(t) {
    const pair = t.pair || state.pair;
    const F = LANGS[pair] || LANGS.ja;
    const isMe = t.who === 'me';
    const whoL = isMe ? LANGS.ko : F;
    const pending = !!t.pending;
    const failed = !pending && t.ok === false;
    const time = fmtTime(t.t);

    let badge;
    if (pending) {
      badge = '<span class="b-badge pending">⚡ 번역 중…</span>';
    } else if (failed) {
      badge = '<span class="b-badge err">⚠ 번역 실패</span>';
    } else if (t.source === 'suggestion') {
      badge = '<span class="b-badge preset">💡 표현 · 즉시</span>';
    } else {
      const cls = t.fallback ? 'fb' : 'ok';
      badge = '<span class="b-badge ' + cls + '">⚡ ' + (t.ms || 0) + 'ms · ' + esc(t.engine || '무료') + (t.cached ? ' · 캐시' : '') + '</span>';
    }

    let srcHtml = '';
    let trHtml = '';
    let pronHtml = '';
    if (isMe) {
      srcHtml = '<div class="b-src">' + esc(t.src) + '</div>';
      if (pending) trHtml = '<div class="b-tr pending">번역 중…</div>';
      else if (failed) trHtml = '<div class="b-tr">번역하지 못했어요</div>';
      else trHtml = '<div class="b-tr foreign" data-lang="' + F.code + '">' + esc(t.tr) + '</div>';
      if (!pending && !failed && pair === 'ja' && state.pron) {
        const p = t.pron || (jaPron ? jaPron(t.tr) : '');
        if (p) pronHtml = '<div class="b-pron">🔤 ' + esc(p) + '</div>';
      }
    } else {
      srcHtml = '<div class="b-src foreign" data-lang="' + F.code + '">' + esc(t.src) + '</div>';
      if (pending) trHtml = '<div class="b-tr pending">번역 중…</div>';
      else if (failed) trHtml = '<div class="b-tr">번역하지 못했어요 — 원문만 표시해요</div>';
      else trHtml = '<div class="b-tr">' + esc(t.tr) + '</div>';
    }

    let replay = '';
    if (!pending && !failed && t.tr) {
      const sayLang = isMe ? pair : 'ko';
      replay = '<button type="button" class="b-replay" data-replay="' + esc(t.id) + '" data-lang="' + sayLang + '" aria-label="번역 다시 듣기">🔊 다시 듣기</button>';
    }

    return '<div class="b-top"><span class="b-tag">' + whoL.flag + (isMe ? ' 내가 한 말' : ' 상대가 한 말') + '</span><span class="b-time">' + time + '</span></div>' +
      srcHtml + trHtml + pronHtml +
      '<div class="b-foot">' + badge + replay + '</div>';
  }
  function bubbleClass(t) {
    return 'bubble ' + (t.who === 'me' ? 'me' : 'them') + (!t.pending && t.ok === false ? ' fail' : '');
  }
  function createTurnEl(t) {
    const d = document.createElement('article');
    d.className = bubbleClass(t);
    d.dataset.id = t.id;
    d.innerHTML = turnInner(t);
    return d;
  }
  function updateTurnEl(t) {
    const el = els.bubbles.querySelector('[data-id="' + t.id + '"]');
    if (!el) return;
    el.className = bubbleClass(t);
    el.innerHTML = turnInner(t);
    scrollChat();
  }
  function attachBubble(t) {
    t.id = 't' + uid + '_' + (++turnSeq);
    t.t = t.t || new Date();
    turnMap.set(t.id, t);
    els.bubbles.appendChild(createTurnEl(t));
    scrollChat();
    updateEmpty();
  }
  function finishTurn(t) {
    state.history.push(t);
    if (state.history.length > MAX_HIST) state.history = state.history.slice(-MAX_HIST);
    saveHistory();
    scrollChat();
    updateEmpty();
  }
  function addNote(text) {
    const n = document.createElement('div');
    n.className = 'feed-note';
    n.textContent = text;
    els.bubbles.appendChild(n);
    scrollChat();
  }
  function updateEmpty() {
    const hasBubbles = els.bubbles.childElementCount > 0;
    els.emptyState.hidden = hasBubbles || state.session || demo.active;
  }

  /* ───────────────────────── 라이브(말하는 중) 말풍선 ───────────────────────── */
  function renderLive() {
    let code = null;
    let text = '';
    if (demo.active && demoInterim !== null) {
      code = state.pair;
      text = demoInterim;
    } else if (state.session && state.phase === 'listening' && state.engineMode !== 'gemini') {
      code = listenCode();
      text = state.interim;
    }
    if (!code || !LANGS[code]) {
      if (liveKey) { els.liveSlot.innerHTML = ''; liveKey = ''; }
      return;
    }
    const L = LANGS[code];
    const isMe = code === 'ko';
    const key = code + '|' + (isMe ? 'me' : 'them');
    if (key !== liveKey) {
      els.liveSlot.innerHTML = '<article class="bubble live ' + (isMe ? 'me' : 'them') + '">' +
        '<div class="b-top"><span class="b-tag"><span class="b-wave" aria-hidden="true"><i></i><i></i><i></i><i></i></span> ' + L.flag + ' ' + L.name + ' 듣는 중</span></div>' +
        '<div class="b-live-text" id="liveText"></div></article>';
      liveKey = key;
    }
    const el = $('liveText');
    if (el) {
      if (text) {
        el.className = 'b-live-text interim' + (isMe ? '' : ' foreign');
        el.dataset.lang = L.code;
        el.textContent = text;
      } else {
        el.className = 'b-live-text placeholder';
        el.removeAttribute('data-lang');
        el.textContent = isMe ? L.prompt : L.prompt;
      }
    }
    scrollChat();
  }

  /* ───────────────────────── UI 갱신 ───────────────────────── */
  function updateMicUI() {
    const btn = els.micBtn;
    let st = 'idle';
    let lbl = '듣기 시작';
    let aria = '듣기 시작';
    if (state.session) {
      if (state.engineMode === 'gemini') {
        if (state.phase === 'listening') { st = 'on'; lbl = '자동 감지 중'; aria = '자동 감지 멈추기'; }
        else if (state.phase === 'recording') { st = 'on'; lbl = '듣는 중…'; aria = '지금 바로 번역하기'; }
        else if (state.phase === 'translating') { st = 'busy'; lbl = '번역 중…'; aria = '자동 감지 멈추기'; }
        else { st = 'busy'; lbl = '재생 중…'; aria = '자동 감지 멈추기'; }
      } else {
        if (state.phase === 'listening') { st = 'on'; lbl = '듣는 중…'; aria = '듣기 멈추기'; }
        else if (state.phase === 'translating') { st = 'busy'; lbl = '번역 중…'; aria = '듣기 멈추기'; }
        else { st = 'busy'; lbl = '재생 중…'; aria = '듣기 멈추기'; }
      }
    } else if (state.engineMode === 'gemini') {
      aria = '자동 감지 시작';
      lbl = '자동 감지 시작';
    }
    btn.dataset.state = st;
    btn.setAttribute('aria-pressed', state.session ? 'true' : 'false');
    btn.setAttribute('aria-label', aria);
    els.micLabel.textContent = lbl;
  }
  function updateChip() {
    const chip = els.turnChip;
    if (state.engineMode === 'gemini') {
      const pn = state.pair === 'ja' ? '한·일' : '한·영';
      let html;
      let on = false;
      if (state.session && state.phase === 'recording') { html = '🎙️ 듣는 중… (멈추면 자동 번역)'; on = true; }
      else if (state.session && state.phase === 'translating') { html = '⚡ Gemini 번역 중…'; on = true; }
      else if (state.session && state.phase === 'speaking') { html = '🔊 번역 읽는 중…'; on = true; }
      else if (state.session && state.phase === 'listening') { html = '✨ ' + pn + ' 자동 감지 대기 중'; on = true; }
      else { html = '✨ ' + pn + ' 자동 감지 대기 중'; }
      els.chipText.innerHTML = html;
      chip.classList.add('ai');
      chip.classList.toggle('on', on);
      chip.setAttribute('aria-label', 'Gemini 자동 감지 상태');
      chip.title = 'Gemini가 말한 언어를 스스로 구분해요 (수동 전환 필요 없음)';
      return;
    }
    chip.classList.remove('ai');
    const c = listenCode();
    const L = LANGS[c];
    let html;
    if (state.session && state.phase === 'listening') html = '지금: <b>' + L.flag + ' ' + L.name + '</b> 듣는 중';
    else if (state.session) html = '지금: <b>' + L.flag + ' ' + L.name + '</b> 준비 중';
    else html = '지금: <b>' + L.flag + ' ' + L.name + '</b> · 탭해서 전환';
    els.chipText.innerHTML = html;
    chip.classList.toggle('on', state.session && state.phase === 'listening');
    chip.setAttribute('aria-label', '듣는 언어 바꾸기. 지금 ' + L.name);
    chip.title = '듣는 언어 바꾸기 (지금: ' + L.name + ')';
  }
  function updateAll() {
    els.pairSeg.querySelectorAll('button').forEach(function (b) {
      const on = b.dataset.pair === state.pair;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    els.rotBtn.setAttribute('aria-pressed', state.rotated ? 'true' : 'false');
    els.ttsBtn.setAttribute('aria-pressed', state.ttsAuto ? 'true' : 'false');
    els.optRotate.setAttribute('aria-pressed', state.rotated ? 'true' : 'false');
    els.optTts.setAttribute('aria-pressed', state.ttsAuto ? 'true' : 'false');
    els.optPron.setAttribute('aria-pressed', state.pron ? 'true' : 'false');
    els.chat.classList.toggle('rot180', state.rotated);
    if (els.aiBadge) els.aiBadge.hidden = state.engineMode !== 'gemini';
    if (els.keyChip) els.keyChip.hidden = state.engineMode === 'gemini';
    if (els.sideEngineTag) {
      els.sideEngineTag.textContent = state.engineMode === 'gemini' ? 'AI 자동 · Gemini 사용 중' : '무료 모드 · 0원 사용 중';
    }
    updateMicUI();
    updateChip();
    updateEmpty();
  }

  /* ───────────────────────── 음성 출력 (되울림 방지 + iOS Safari 안전) ───────────────────────── */
  async function speakSafe(text, lang, opts) {
    if (!text) return false;
    if (!E.supportsTTS()) {
      if (opts && opts.explicit) toast('이 브라우저는 음성 재생을 지원하지 않아요');
      return false;
    }
    const token = ++ttsToken;
    ttsPlaying = true;
    abortRec();
    try {
      return await E.speak(text, lang, opts);
    } finally {
      if (token === ttsToken) ttsPlaying = false;
    }
  }
  async function onReplay(btn) {
    const t = turnMap.get(btn.dataset.replay);
    if (!t || !t.tr) return;
    vibe(6);
    const gMode = state.engineMode === 'gemini';
    const wasActive = state.session && (state.phase === 'listening' || state.phase === 'recording');
    if (wasActive) {
      state.phase = 'speaking';
      if (gMode && listener) { try { listener.pause(); } catch (e) {} }
      updateAll(); renderLive();
    }
    btn.classList.add('playing');
    await speakSafe(t.tr, btn.dataset.lang, { explicit: true });
    btn.classList.remove('playing');
    if (state.session && state.phase === 'speaking') {
      state.phase = 'listening';
      state.interim = '';
      if (gMode) { if (listener) { try { listener.resume(); } catch (e) {} } updateAll(); }
      else startRecognition();
    } else {
      updateAll();
    }
  }

  /* ───────────────────────── 음성 인식 (BCP-47 고정, 한 문장씩) ───────────────────────── */
  function ensureRec(tag) {
    if (rec && rec.__tag === tag) return rec;
    if (rec) { try { rec.abort(); } catch (e) {} rec = null; }
    const r = E.createRecognizer({
      lang: tag,
      continuous: false,
      autoRestart: false,
      onInterim: onRecInterim,
      onFinal: onRecFinal,
      onError: onRecError,
      onEnd: onRecEnd
    });
    if (r) r.__tag = tag;
    rec = r;
    return r;
  }
  function abortRec() {
    if (rec && rec.abort) { try { rec.abort(); } catch (e) {} }
  }
  function startRecognition() {
    if (!state.session) return;
    if (!E.supportsRecognition()) {
      state.session = false; state.phase = 'idle'; updateAll(); renderLive();
      showGuide('unsupported');
      return;
    }
    const tag = LANGS[listenCode()].bcp;
    const r = ensureRec(tag);
    if (!r) {
      state.session = false; state.phase = 'idle'; updateAll(); renderLive();
      showGuide('unsupported');
      return;
    }
    const ok = r.start();
    if (!ok && !(r.isRunning && r.isRunning())) {
      state.session = false; state.phase = 'idle'; updateAll(); renderLive();
      toast('마이크를 시작하지 못했어요. 잠시 후 다시 눌러 주세요.');
      return;
    }
    state.phase = 'listening';
    state.interim = '';
    updateAll();
    renderLive();
  }
  function startSession() {
    hideGuide();
    if (demo.active) stopDemo();
    if (state.engineMode === 'gemini' && geminiModeOn()) { startGeminiSession(); return; }
    state.session = true;
    state.phase = 'listening';
    state.interim = '';
    updateEmpty();
    startRecognition();
  }
  function stopSession() {
    state.session = false;
    state.phase = 'idle';
    state.interim = '';
    geminiToken++;
    abortRec();
    if (listener) {
      try { listener.stop(); } catch (e) {}
      listener = null;
    }
    updateAll();
    renderLive();
  }
  function toggleListenLang() {
    if (state.engineMode === 'gemini') {
      toast('✨ 자동 감지 중이라 언어를 바꿀 필요가 없어요');
      return;
    }
    if (demo.active) { toast('데모가 끝난 뒤에 바꿀 수 있어요'); return; }
    vibe(8);
    state.listenLang = oppositeLang(state.listenLang);
    const c = listenCode();
    state.interim = '';
    if (state.session) startRecognition();
    else { updateAll(); renderLive(); }
    toast('듣는 언어: ' + langLabel(c));
  }

  /* ───────────────────────── Gemini 동시 자동 감지 (v4) ───────────────────────── */
  function geminiKeyPresent() { return !!(window.TLTGemini && window.TLTGemini.hasKey()); }
  function geminiModeOn() { return state.engineMode === 'gemini' && geminiKeyPresent(); }

  async function onGeminiMicTap() {
    if (!state.session) { startSession(); return; }
    if (state.phase === 'recording' && listener && listener.isRecording()) {
      /* 말하는 중에 한 번 더 탭 → 지금 바로 잘라서 전송 */
      const ok = listener.flush();
      if (ok) { state.phase = 'translating'; updateAll(); }
      return;
    }
    stopSession();
  }

  async function startGeminiSession() {
    if (geminiStarting) return;
    if (!geminiModeOn()) {
      /* 키가 그사이 지워졌으면 무료 모드로 바로 폴백 */
      state.engineMode = 'free';
      state.session = true;
      state.phase = 'listening';
      state.interim = '';
      updateAll();
      updateEmpty();
      startRecognition();
      return;
    }
    geminiStarting = true;
    hideGuide();
    if (listener) { try { listener.stop(); } catch (e) {} listener = null; }
    const myTok = ++geminiToken;
    state.session = true;
    state.phase = 'listening';
    state.interim = '';
    updateAll();
    updateEmpty();

    const L = E.createGeminiListener({
      onSpeechStart: function () { if (myTok !== geminiToken || !state.session) return; state.phase = 'recording'; updateAll(); },
      onClip: function (clip) { if (myTok !== geminiToken) return; handleGeminiClip(clip, myTok); },
      onSkip: function (info) {
        if (myTok !== geminiToken || !state.session) return;
        if (state.phase === 'recording' || state.phase === 'translating') state.phase = 'listening';
        updateAll();
        if (info && info.reason) toast(info.reason === 'silent' ? '무음이라 건너뛰었어요' : '너무 짧아서 건너뛰었어요');
      },
      onError: function (code) { if (myTok !== geminiToken) return; onGeminiListenerError(code); }
    });
    if (!L) { geminiStarting = false; state.session = false; state.phase = 'idle'; updateAll(); showGuide('no-gemini-audio'); return; }
    listener = L;
    let started = false;
    try { started = await L.start(); } catch (e) { started = false; }
    geminiStarting = false;
    if (myTok !== geminiToken) { /* 시작 중에 세션이 껄어지면 바로 정리 */ try { L.stop(); } catch (e) {} if (listener === L) listener = null; return; }
    if (!started) {
      state.session = false;
      state.phase = 'idle';
      try { L.stop(); } catch (e) {}
      if (listener === L) listener = null;
      updateAll();
      return;
    }
    if (state.session && state.phase === 'listening') updateAll();
  }

  function onGeminiListenerError(code) {
    state.session = false;
    state.phase = 'idle';
    geminiToken++;
    if (listener) { try { listener.stop(); } catch (e) {} listener = null; }
    updateAll();
    if (code === 'not-allowed') showGuide('not-allowed');
    else if (code === 'audio-capture') showGuide('audio-capture');
    else if (code === 'unsupported') showGuide('no-gemini-audio');
    else showGuide('generic', code);
  }

  /* Gemini 오류를 말풍선 + 토스트에 한국어로 분명하게 */
  function addErrorBubble(title, body, withSettings) {
    const d = document.createElement('article');
    d.className = 'bubble err-note';
    d.setAttribute('role', 'alert');
    d.innerHTML = '<div class="en-title">⚠ ' + esc(title) + '</div>' +
      (body ? '<div class="en-body">' + esc(body) + '</div>' : '') +
      (withSettings ? '<div class="en-act"><button type="button" class="b-replay" data-open-settings="1">⚙️ 설정에서 키 확인</button></div>' : '');
    els.bubbles.appendChild(d);
    scrollChat();
    updateEmpty();
  }

  async function handleGeminiClip(clip, myTok) {
    if (!state.session) return;
    state.phase = 'translating';
    state.interim = '';
    updateAll();
    const pair = state.pair;

    let res;
    try {
      res = await E.geminiTranslate({ blob: clip.blob, mime: clip.mime, pair: pair, t0: clip.endedAt });
    } catch (e) {
      res = { ok: false, code: 'network', title: 'Gemini에 연결하지 못했어요', body: '잠시 후 다시 말해 주세요.', ms: 0 };
    }

    /* 그사이 세션이 껄거나 언어 쌍이 바뀌었으면 결과만 보여 주고 재생은 하지 않음 */
    const stillOn = state.session && myTok === geminiToken && pair === state.pair;

    if (!res || !res.ok) {
      const code = (res && res.code) || 'network';
      const title = (res && res.title) || 'Gemini 번역에 실패했어요';
      const body = (res && res.body) || '잠시 후 다시 말해 주세요.';
      addErrorBubble(title, body, code === 'auth' || code === 'nokey' || code === 'model');
      toast(title);
      if (state.session && myTok === geminiToken) {
        if (code === 'auth' || code === 'nokey') {
          state.session = false; state.phase = 'idle'; geminiToken++;
          if (listener) { try { listener.stop(); } catch (e) {} listener = null; }
          updateAll();
        } else {
          state.phase = 'listening';
          if (listener) { try { listener.resume(); } catch (e) {} }
          updateAll();
        }
      }
      return;
    }

    const isKo = res.lang === 'ko';
    const who = isKo ? 'me' : 'them';
    const t = {
      who: who, src: res.original, tr: res.translation,
      pron: isKo ? (res.pron || '') : '',
      ok: true, pending: false, ms: res.ms || 0, engine: 'Gemini',
      cached: false, fallback: false, source: 'gemini', pair: pair, lang: res.lang, model: res.model || '', t: new Date()
    };
    attachBubble(t);
    finishTurn(t);

    const sayLang = who === 'me' ? pair : 'ko';
    if (state.ttsAuto && t.tr) {
      if (stillOn) { state.phase = 'speaking'; updateAll(); }
      await speakSafe(t.tr, sayLang);
    }
    if (state.session && myTok === geminiToken) {
      state.phase = 'listening';
      updateAll();
      if (listener) { try { listener.resume(); } catch (e) {} }
    } else if (state.phase === 'speaking' || state.phase === 'translating') {
      state.phase = state.session ? 'listening' : 'idle';
      updateAll();
    }
  }

  function onRecInterim(txt) {
    if (!state.session || state.phase !== 'listening' || ttsPlaying) return;
    state.interim = String(txt || '');
    renderLive();
  }
  function onRecFinal(txt) {
    const text = String(txt || '').trim();
    if (!text) return;
    if (!state.session) return;
    const who = state.listenLang === 'ko' ? 'me' : 'them';
    state.interim = '';
    state.phase = 'translating';
    abortRec();
    renderLive();
    updateAll();
    runTurn(who, text);
  }
  function onRecError(err) {
    if (!state.session) return;
    state.session = false;
    state.phase = 'idle';
    state.interim = '';
    renderLive();
    updateAll();
    if (err === 'service-not-allowed' || err === 'not-allowed' || err === 'audio-capture' || err === 'language-not-supported') {
      showGuide(err);
    } else if (err === 'network') {
      showGuide('network');
    } else {
      showGuide('generic', err);
    }
  }
  function onRecEnd() {
    if (!state.session || state.phase !== 'listening' || ttsPlaying) return;
    /* 무음 등으로 인식이 끝나면 같은 언어로 다시 듣기 */
    setTimeout(function () {
      if (state.session && state.phase === 'listening' && !(rec && rec.isRunning && rec.isRunning()) && !ttsPlaying) {
        startRecognition();
      }
    }, 220);
  }

  /* 한 턴 처리 → 끝나면 반대 언어로 자동 핑퐁 */
  async function runTurn(who, text) {
    if (turnBusy) return;
    turnBusy = true;
    try {
      if (who === 'me') await processMe(text, { source: 'mic', pair: state.pair });
      else await processThem(text, { source: 'mic', pair: state.pair });
    } finally {
      turnBusy = false;
    }
    if (state.session) {
      state.listenLang = oppositeLang(state.listenLang);
      state.phase = 'listening';
      state.interim = '';
      updateAll();
      startRecognition();
    } else {
      state.phase = 'idle';
      updateAll();
    }
  }

  /* ───────────────────────── 번역 + 말풍선 ───────────────────────── */
  async function processMe(ko, meta) {
    meta = meta || {};
    const src = String(ko || '').trim();
    if (!src) return null;
    const pair = meta.pair || state.pair;
    const t = {
      who: 'me', src: src, tr: '', pron: '', ok: true, pending: true, ms: 0, engine: '',
      cached: false, fallback: false, source: meta.source || 'mic', pair: pair, t: new Date()
    };
    attachBubble(t);

    let tr = '', pron = '', ms = 0, engine = '', ok = true, cached = false, fallback = false;
    if (meta.preset) {
      tr = meta.preset.text || '';
      pron = meta.preset.pron || '';
      ms = 1; engine = '내장 표현'; ok = !!tr;
    } else {
      const res = await E.translate(src, 'ko', pair, {});
      ok = res.ok;
      tr = ok ? res.text : '';
      pron = res.pron || '';
      ms = res.elapsedMs || 0;
      engine = res.engine || '무료';
      cached = !!res.cached;
      fallback = !!res.fallback;
    }
    t.pending = false;
    t.ok = ok;
    t.tr = tr;
    t.pron = pron;
    t.ms = ms;
    t.engine = engine;
    t.cached = cached;
    t.fallback = fallback;
    updateTurnEl(t);
    finishTurn(t);
    if (!ok) toast('번역 실패 — 원문만 표시해요');

    const autoSpeak = state.ttsAuto && !meta.silentSpeak && ok && tr;
    if (autoSpeak) {
      if (state.session) { state.phase = 'speaking'; updateAll(); renderLive(); }
      await speakSafe(tr, pair);
    }
    return t;
  }

  async function processThem(text, meta) {
    meta = meta || {};
    const src = String(text || '').trim();
    if (!src) return null;
    const pair = meta.pair || state.pair;
    const t = {
      who: 'them', src: src, tr: '', pron: '', ok: true, pending: true, ms: 0, engine: '',
      cached: false, fallback: false, source: meta.source || 'mic', pair: pair, t: new Date()
    };
    attachBubble(t);

    let res = await E.translate(src, pair, 'ko', { skipCache: meta.source === 'demo' });
    if (!res.ok && meta.fallbackKo) {
      res = { ok: true, text: meta.fallbackKo, pron: '', elapsedMs: res.elapsedMs || 0, engine: '내장 폴백', fallback: true };
    }
    t.pending = false;
    t.ok = !!res.ok;
    t.tr = res.ok ? res.text : '';
    t.ms = res.elapsedMs || 0;
    t.engine = res.engine || '무료';
    t.cached = !!res.cached;
    t.fallback = !!res.fallback;
    updateTurnEl(t);
    finishTurn(t);
    if (!res.ok && meta.source !== 'demo') toast('번역 실패 — 원문만 표시해요');

    const autoSpeak = state.ttsAuto && !meta.silentSpeak && res.ok && t.tr;
    if (autoSpeak) {
      if (state.session) { state.phase = 'speaking'; updateAll(); renderLive(); }
      await speakSafe(t.tr, 'ko');
    }
    return t;
  }

  /* ───────────────────────── 안내 카드 (iPhone Safari) ───────────────────────── */
  function hideGuide() {
    const g = $('guideCard');
    if (g) g.remove();
  }
  function showGuide(type, detail) {
    hideGuide();
    const g = document.createElement('div');
    g.className = 'guide';
    g.id = 'guideCard';
    g.setAttribute('role', 'alert');
    let title = '음성 인식 중 문제가 생겼어요';
    let body = '';
    let acts = '<button type="button" class="guide-btn" data-guide-act="retry">🎤 다시 시도</button>';
    if (type === 'service-not-allowed') {
      title = '아이폰 받아쓰기(음성 인식)가 꺼져 있어요';
      body = '<b>설정 → 일반 → 키보드 → 받아쓰기 ON</b><br><b>설정 → 개인정보 보호 및 보안 → 음성 인식 → Safari ON</b>';
    } else if (type === 'not-allowed') {
      title = '마이크 권한이 막혀 있어요';
      body = '주소창의 메뉴(AA/자물쇠)에서 <b>마이크 허용</b>으로 바꿔 주세요.<br><b>설정 → 개인정보 보호 및 보안 → 마이크 → Safari ON</b>';
    } else if (type === 'unsupported') {
      title = '이 브라우저에서는 음성 인식을 쓸 수 없어요';
      body = 'iPhone Safari(14.5 이상)·Chrome·Edge에서 마이크를 쓸 수 있어요. 마이크 없이도 데모로 바로 체험할 수 있어요.';
      acts = '<button type="button" class="guide-btn" data-guide-act="demo">🎬 데모 켜기</button>';
    } else if (type === 'audio-capture') {
      title = '마이크를 찾을 수 없어요';
      body = '다른 앱이 마이크를 쓰고 있거나 마이크가 연결되어 있지 않을 수 있어요.';
    } else if (type === 'language-not-supported') {
      title = '이 언어의 음성 인식을 지원하지 않아요';
      body = '잠시 후 다시 시도하거나 데모로 체험해 보세요.';
      acts = '<button type="button" class="guide-btn" data-guide-act="retry">🎤 다시 시도</button><button type="button" class="guide-btn" data-guide-act="demo">🎬 데모 켜기</button>';
    } else if (type === 'no-gemini-audio') {
      title = '이 브라우저에서는 마이크 녹음을 쓸 수 없어요';
      body = 'iPhone Safari(14.5 이상)·Chrome·Edge에서 AI 자동 감지를 쓸 수 있어요. 설정(⚙️)에서 Gemini 키를 지우면 0원 무료 모드로 돌아갑니다.';
      acts = '<button type="button" class="guide-btn" data-guide-act="settings">⚙️ 설정 열기</button><button type="button" class="guide-btn" data-guide-act="demo">🎬 데모 켜기</button>';
    } else if (type === 'network') {
      title = '음성 인식 서버에 연결하지 못했어요';
      body = '인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
    } else {
      title = '음성 인식 중 문제가 생겼어요';
      body = '다시 시도해 주세요.' + (detail ? ' (' + esc(detail) + ')' : '');
    }
    g.innerHTML = '<div class="guide-title">🎙️ ' + title + '</div><div class="guide-body">' + body + '</div><div class="guide-actions">' + acts + '</div>';
    els.guideSlot.appendChild(g);
  }

  /* ───────────────────────── 데모 시나리오 (한 창에 상대 + 내 대답이 차례로) ───────────────────────── */
  function getScenario(id) {
    return P.SCENARIOS.find(function (s) { return s.id === id; }) || null;
  }
  function chunkForStream(text) {
    const s = String(text || '');
    const cjkOnly = /[\u3040-\u30ff\u4e00-\u9fff\uff66-\uff9f]/.test(s) && !/\s/.test(s);
    const out = [];
    let cur = '';
    if (cjkOnly) {
      const arr = Array.from(s);
      for (let i = 0; i < arr.length; i++) {
        const ch = arr[i];
        cur += ch;
        const endsPunct = /[、。？！…]/.test(ch);
        if ((cur.length >= 5 && !endsPunct) || endsPunct || i === arr.length - 1) {
          out.push(cur);
          cur = '';
        }
      }
      if (cur) out.push(cur);
      return out.filter(function (c) { return c.length; });
    }
    const tokens = s.match(/\S+\s*/g) || [s];
    for (let i = 0; i < tokens.length; i++) {
      cur += tokens[i];
      if (cur.length >= 7 || i === tokens.length - 1) {
        out.push(cur);
        cur = '';
      }
    }
    if (cur) out.push(cur);
    return out;
  }
  function updateDemoButtons() {
    document.querySelectorAll('[data-demo]').forEach(function (b) {
      b.classList.toggle('on', demo.active && b.dataset.demo === demo.id);
    });
  }
  function stopDemo() {
    if (demo.timer) { clearTimeout(demo.timer); demo.timer = null; }
    if (demo.active) {
      demo.active = false;
      demo.id = null;
      demo.step = 0;
      demo.token = demo.token + 1;
    }
    demoInterim = null;
    updateDemoButtons();
    renderLive();
    updateEmpty();
  }
  function startDemo(id) {
    const sc = getScenario(id);
    if (!sc) return;
    stopSession();
    stopDemo();
    closeAllModals();
    hideGuide();
    const token = demo.token + 1;
    demo = { active: true, id: id, step: 0, token: token, timer: null };
    updateDemoButtons();
    addNote('🎬 데모 · ' + sc.emoji + ' ' + sc.name);
    runDemo(sc, token);
  }
  async function runDemo(sc, token) {
    for (let i = 0; i < sc.steps.length; i++) {
      if (!demo.active || demo.token !== token) return;
      demo.step = i;
      const step = sc.steps[i];
      const pair = state.pair;
      const text = pair === 'ja' ? step.ja : step.en;
      demoInterim = '';
      renderLive();
      const chunks = chunkForStream(text);
      for (let c = 0; c < chunks.length; c++) {
        if (!demo.active || demo.token !== token) return;
        demoInterim += chunks[c];
        renderLive();
        await sleep(65 + Math.min(55, chunks[c].length * 4));
      }
      if (!demo.active || demo.token !== token) return;
      demoInterim = null;
      renderLive();
      await processThem(text, { source: 'demo', fallbackKo: step.ko, silentSpeak: true, pair: pair });
      if (!demo.active || demo.token !== token) return;
      await sleep(620);
      if (!demo.active || demo.token !== token) return;
      const catId = P.classify(step.ko);
      const sug = P.getSuggestions(catId, pair)[0];
      if (sug) {
        await processMe(sug.ko, { source: 'suggestion', preset: { text: sug.text, pron: sug.pron }, silentSpeak: true, pair: pair });
      }
      if (!demo.active || demo.token !== token) return;
      await sleep(620);
    }
    finishDemo(sc);
  }
  function finishDemo(sc) {
    if (!demo.active) return;
    demo.active = false;
    demo.id = null;
    demo.step = 0;
    demo.token = demo.token + 1;
    updateDemoButtons();
    addNote('✅ 데모 완료 — 이제 마이크를 눌러 실제로 말해 보세요');
    toast('데모 완료 — 마이크를 눌러 바로 말해 볼 수 있어요');
    updateEmpty();
  }
  function renderDemoButtons() {
    const make = function (sc, idx) {
      const wide = P.SCENARIOS.length % 2 === 1 && idx === P.SCENARIOS.length - 1 ? ' wide' : '';
      return '<button type="button" class="demo-item' + wide + '" data-demo="' + sc.id + '" style="--accent:' + sc.accent + '">' +
        '<span class="d-emoji">' + sc.emoji + '</span>' +
        '<span class="d-txt"><span class="d-name">' + esc(sc.name) + '</span><span class="d-desc">' + esc(sc.desc) + '</span></span>' +
        '</button>';
    };
    const html = P.SCENARIOS.map(make).join('');
    [els.demoGrid, els.demoGridMobile, els.demoGridHist].forEach(function (grid) {
      if (grid) grid.innerHTML = html;
    });
    document.querySelectorAll('.demo-grid').forEach(function (grid) {
      grid.addEventListener('click', function (ev) {
        const b = ev.target.closest('[data-demo]');
        if (!b) return;
        vibe(10);
        startDemo(b.dataset.demo);
      });
    });
  }

  /* ───────────────────────── 모달 ───────────────────────── */
  function closeAllModals() {
    document.querySelectorAll('.modal').forEach(function (m) { m.hidden = true; });
  }
  function openModal(id) {
    closeAllModals();
    const m = $(id);
    if (m) m.hidden = false;
  }

  /* ───────────────────────── 설정·엔진 UI ───────────────────────── */
  function engineRows() {
    const g = E.engines.gemini;
    const f = E.engines.free;
    const on = state.engineMode === 'gemini';
    const rows = [];
    rows.push({
      name: g.name, price: g.price, summary: g.summary, note: g.note,
      active: on, soon: false, tag: on ? '사용 중' : '무료 키 필요'
    });
    rows.push({
      name: f.name, price: f.price, summary: f.summary, note: f.note,
      active: !on, soon: false, tag: on ? '자동 폴백' : '사용 중'
    });
    E.slots.forEach(function (s) {
      rows.push({ name: s.name, price: s.price, summary: s.summary, note: s.note, active: false, soon: true, tag: s.tag });
    });
    return rows;
  }
  function renderEngineUI() {
    const rows = engineRows();
    els.engineCards.innerHTML = rows.map(function (e) {
      const cls = e.active ? 'active' : (e.soon ? 'soon' : 'idle');
      return '<div class="eng-card ' + cls + '">' +
        '<div class="eng-top"><span class="eng-name">' + esc(e.name) + '</span>' +
        '<span class="eng-tag">' + esc(e.tag) + '</span>' +
        '<span class="eng-price">' + esc(e.price) + '</span></div>' +
        '<div class="eng-sum">' + esc(e.summary) + '</div>' +
        '<div class="eng-note">' + esc(e.note) + '</div>' +
      '</div>';
    }).join('');
    els.engineList.innerHTML = rows.map(function (e) {
      const rowCls = e.active ? 'active' : (e.soon ? 'soon' : 'idle');
      return '<li class="eng-row ' + rowCls + '"><i class="eng-dot"></i><span>' + esc(e.name) + '</span>' +
        '<span class="er-tag">' + esc(e.tag) + '</span></li>';
    }).join('');
  }

  /* ───────────────────────── Gemini 무료 키 설정 (⚙️ 모달) ───────────────────────── */
  function setKeyStatus(text, kind) {
    if (!els.geminiKeyStatus) return;
    els.geminiKeyStatus.textContent = text || '';
    els.geminiKeyStatus.className = 'key-status' + (kind ? ' ' + kind : '');
    els.geminiKeyStatus.hidden = !text;
  }
  function fillModelSelect() {
    const sel = els.geminiModelSelect;
    if (!sel) return;
    const models = E.geminiModels();
    sel.innerHTML = models.map(function (m) {
      return '<option value="' + esc(m.id) + '">' + esc(m.label || m.id) + '</option>';
    }).join('');
    sel.value = window.TLTGemini ? window.TLTGemini.getModel() : E.geminiDefaultModel();
  }
  function refreshGeminiCard() {
    const has = !!(window.TLTGemini && window.TLTGemini.hasKey());
    if (els.geminiStateTag) {
      els.geminiStateTag.textContent = has ? '✅ 연결됨' : '미연결';
      els.geminiStateTag.className = 'gcard-tag' + (has ? ' on' : '');
    }
  }
  function renderSettingsModal() {
    if (!window.TLTGemini) return;
    const k = window.TLTGemini.getKey();
    els.geminiKeyInput.value = k;
    els.geminiKeyInput.type = 'password';
    els.geminiKeyToggle.setAttribute('aria-pressed', 'false');
    els.geminiKeyToggle.textContent = '보기';
    fillModelSelect();
    refreshGeminiCard();
    setKeyStatus(k ? '✅ 키가 저장돼 있어요 — 지금 AI 자동 감지로 동작 중' : '', k ? 'ok' : '');
  }
  function openSettings(focusKey) {
    renderSettingsModal();
    openModal('settingsModal');
    if (focusKey) {
      setTimeout(function () {
        try { if (els.geminiCard && els.geminiCard.scrollIntoView) els.geminiCard.scrollIntoView({ block: 'start' }); els.geminiKeyInput.focus(); } catch (e) {}
      }, 70);
    }
  }
  function afterKeyChange() {
    if (state.session) stopSession();
    state.engineMode = geminiKeyPresent() ? 'gemini' : 'free';
    renderEngineUI();
    refreshGeminiCard();
    updateAll();
  }
  function validKeyShape(k) { return /^[A-Za-z0-9_\-]{16,}$/.test(k); }
  function saveGeminiKey() {
    if (!window.TLTGemini) return;
    const k = String(els.geminiKeyInput.value || '').trim().replace(/\s+/g, '');
    if (!validKeyShape(k)) {
      setKeyStatus('⚠ 키를 다시 확인해 주세요 — Google AI Studio에서 받은 AIza… 키를 붙여넣어 주세요.', 'warn');
      toast('키 형식을 다시 확인해 주세요');
      return;
    }
    els.geminiKeyInput.value = k;
    window.TLTGemini.setKey(k);
    afterKeyChange();
    setKeyStatus('✅ 저장 완료 — 닫고 마이크를 누르면 ✨ AI 자동 감지가 시작돼요!', 'ok');
    toast('Gemini 키를 저장했어요 — ✨ 동시 자동 감지 모드!');
  }
  function deleteGeminiKey() {
    if (!window.TLTGemini) return;
    window.TLTGemini.clearKey();
    els.geminiKeyInput.value = '';
    afterKeyChange();
    setKeyStatus('키를 삭제했어요 — 0원 무료 모드(자동 핑퐁)로 돌아왔어요', 'warn');
    toast('Gemini 키를 삭제했어요 — 무료 모드로 전환');
  }
  async function testGeminiKey() {
    if (!window.TLTGemini) return;
    const k = String(els.geminiKeyInput.value || '').trim().replace(/\s+/g, '');
    if (!validKeyShape(k)) {
      setKeyStatus('먼저 키를 붙여넣어 주세요.', 'warn');
      return;
    }
    const model = els.geminiModelSelect.value || window.TLTGemini.getModel();
    els.geminiTestBtn.disabled = true;
    setKeyStatus('⏳ 연결 확인 중…', 'busy');
    let r;
    try { r = await E.engines.gemini.testConnection(k, model); }
    catch (e) { r = { ok: false, code: 'network', title: '네트워크 오류', body: '인터넷 연결을 확인해 주세요.' }; }
    els.geminiTestBtn.disabled = false;
    if (r && r.ok) {
      setKeyStatus('✅ 연결 성공! (' + (r.model || model) + ' 응답 확인' + (r.fellBack ? ' · 대체 모델 연결' : '') + ')', 'ok');
      toast('✅ Gemini 연결 성공!');
    } else {
      setKeyStatus('❌ ' + ((r && r.title) || '연결 실패') + ((r && r.body) ? ' — ' + r.body : ''), 'err');
      toast('❌ ' + ((r && r.title) || '연결 실패'));
    }
  }
  function toggleKeyView() {
    const inp = els.geminiKeyInput;
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    els.geminiKeyToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    els.geminiKeyToggle.textContent = show ? '숨기기' : '보기';
  }
  function setRotated(on) {
    state.rotated = !!on;
    updateAll();
    savePrefs();
  }
  function setTtsAuto(on) {
    state.ttsAuto = !!on;
    if (!state.ttsAuto && E.supportsTTS()) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    updateAll();
    savePrefs();
  }
  function setPron(on) {
    state.pron = !!on;
    updateAll();
    savePrefs();
    els.bubbles.querySelectorAll('[data-id]').forEach(function (el) {
      const t = turnMap.get(el.dataset.id);
      if (t) el.innerHTML = turnInner(t);
    });
  }
  function setPair(pair) {
    if (pair !== 'ja' && pair !== 'en') return;
    if (state.pair === pair) return;
    stopDemo();
    stopSession();
    state.pair = pair;
    state.listenLang = 'ko';
    state.interim = '';
    if (rec) { try { rec.abort(); } catch (e) {} rec = null; }
    updateAll();
    renderLive();
    savePrefs();
    toast('언어 쌍: 한국어 ⇄ ' + LANGS[pair].name);
  }

  /* ───────────────────────── 대화 기록 모달 ───────────────────────── */
  function renderHistoryModal() {
    const h = state.history;
    const measured = h.filter(function (t) { return typeof t.ms === 'number' && t.ms > 0 && t.source !== 'suggestion'; });
    const avg = measured.length ? Math.round(measured.reduce(function (a, t) { return a + t.ms; }, 0) / measured.length) : null;
    const fast = measured.length ? Math.min.apply(null, measured.map(function (t) { return t.ms; })) : null;
    els.statTurns.textContent = String(h.length);
    els.statAvg.textContent = avg == null ? '—' : String(avg);
    els.statFast.textContent = fast == null ? '—' : String(fast);
    els.histCount.textContent = h.length ? '전체 ' + h.length + '개 (최근 순)' : '';
    if (!h.length) {
      els.histList.innerHTML = '<div class="hist-empty">아직 대화 기록이 없어요.<br>🎬 데모로 대화를 시작하면 여기에 쌓이고, <b>요약 카드 PNG</b>로 저장할 수 있어요.</div>';
    } else {
      els.histList.innerHTML = h.slice().reverse().map(function (t) {
        const pair = (t.pair || 'ja').toUpperCase();
        const isMe = t.who === 'me';
        const ms = t.source === 'suggestion' ? '💡 표현' : (t.ok === false ? '⚠ 번역 실패' : '⚡ ' + (t.ms || 0) + 'ms · ' + esc(t.engine || '무료'));
        const main = isMe ? t.tr : (t.ok === false ? t.src : t.tr);
        const sub = isMe ? t.src : t.src;
        return '<div class="hist-item ' + (isMe ? 'me' : 'them') + '">' +
          '<div class="hi-meta"><span class="hi-who">' + (isMe ? '나 · KO → ' + pair : '상대 · ' + pair) + '</span><span>' + ms + '</span><span>' + fmtTime(t.t) + '</span></div>' +
          '<div class="hi-main">' + esc(main) + '</div>' +
          '<div class="hi-sub">' + esc(sub) + '</div>' +
        '</div>';
      }).join('');
    }
    els.cardPreviewWrap.hidden = true;
    els.cardPreview.removeAttribute('src');
    clearArmed = 0;
    els.histClearBtn.textContent = '🗑 초기화';
    els.histClearBtn.dataset.armed = '0';
  }
  function historyPlainText() {
    if (!state.history.length) return '';
    return state.history.map(function (t) {
      const pair = (t.pair || 'ja').toUpperCase();
      const ms = t.source === 'suggestion' ? '표현' : (t.ms || 0) + 'ms';
      return '[' + fmtTime(t.t) + '] ' + (t.who === 'me' ? '나(KO→' + pair + ')' : '상대(' + pair + ')') + ' ' + ms + '\n  ' + t.src + '\n  ' + t.tr;
    }).join('\n');
  }
  async function copyHistory() {
    const text = historyPlainText();
    if (!text) { toast('복사할 기록이 없어요'); return; }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }
      toast('대화 기록을 복사했어요');
    } catch (e) { toast('복사하지 못했어요 — 길게 눌러 선택해 주세요'); }
  }
  function clearHistory() {
    stopDemo();
    state.history = [];
    saveHistory();
    turnMap.clear();
    els.bubbles.innerHTML = '';
    renderHistoryModal();
    updateAll();
    renderLive();
    toast('대화 기록을 지웠어요');
  }

  /* ───────────────────────── 여행 회화 요약 카드 (2× PNG) ───────────────────────── */
  function rr(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
  function wrapLines(ctx, text, maxW, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    if (!words.length) return [''];
    const isCJK = /[\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]/.test(text);
    for (let i = 0; i < words.length; i++) {
      const w = words[i] + (i < words.length - 1 ? ' ' : '');
      if (ctx.measureText(cur + w).width <= maxW) {
        cur += w;
      } else if (isCJK) {
        for (let c = 0; c < w.length; c++) {
          if (ctx.measureText(cur + w[c]).width > maxW && cur) {
            lines.push(cur.trim()); cur = '';
            if (lines.length >= maxLines - 1) { cur = ''; break; }
          }
          cur += w[c];
        }
      } else {
        lines.push(cur.trim());
        cur = w;
        if (lines.length >= maxLines) break;
      }
    }
    if (cur.trim() && lines.length < maxLines) lines.push(cur.trim());
    return lines;
  }

  async function buildSummaryCanvas() {
    try { await document.fonts.ready; } catch (e) {}
    try {
      await Promise.all([
        document.fonts.load('800 32px Pretendard'), document.fonts.load('700 18px Pretendard'),
        document.fonts.load('600 15px Pretendard'), document.fonts.load('500 14px Pretendard')
      ]);
    } catch (e) {}

    const W = 540, PAD = 34, MAXW = W - PAD * 2;
    const now = new Date();
    const pair = state.pair.toUpperCase();
    const turns = state.history.slice(-8);
    const total = state.history.length;
    const measured = state.history.filter(function (t) { return typeof t.ms === 'number' && t.ms > 0 && t.source !== 'suggestion'; });
    const avg = measured.length ? Math.round(measured.reduce(function (a, t) { return a + t.ms; }, 0) / measured.length) : null;
    const fast = measured.length ? Math.min.apply(null, measured.map(function (t) { return t.ms; })) : null;

    const measure = document.createElement('canvas').getContext('2d');
    const items = [];
    turns.forEach(function (t) {
      const isMe = t.who === 'me';
      const tp = (t.pair || state.pair).toUpperCase();
      const main = isMe ? t.tr : (t.ok === false ? t.src : t.tr);
      const sub = t.src;
      const label = isMe ? ('나 · KO→' + tp) : ('상대 · ' + tp);
      measure.font = '800 19px Pretendard';
      const mainLines = wrapLines(measure, main, MAXW - 44, 3);
      measure.font = '600 14px Pretendard';
      const subLines = wrapLines(measure, sub, MAXW - 44, 2);
      const height = 18 + mainLines.length * 26 + 4 + subLines.length * 20 + 12;
      items.push({ isMe: isMe, label: label, mainLines: mainLines, subLines: subLines, height: height, ms: t.ms, source: t.source });
    });
    const headerH = 196;
    const statsH = 74;
    const listTitleH = 40;
    const itemsH = items.reduce(function (a, it) { return a + it.height + 8; }, 0);
    const emptyH = items.length ? 0 : 64;
    const footerH = 64;
    const H = Math.ceil(headerH + statsH + 18 + listTitleH + itemsH + emptyH + footerH + PAD * 0.6);

    const canvas = document.createElement('canvas');
    canvas.width = W * 2;
    canvas.height = H * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);

    let g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0B1222'); g.addColorStop(0.5, '#090D17'); g.addColorStop(1, '#07090E');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.12, 0, 10, W * 0.12, 0, 320);
    glow.addColorStop(0, 'rgba(110,168,255,.24)'); glow.addColorStop(1, 'rgba(110,168,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, 360);

    let y = PAD + 6;
    ctx.textBaseline = 'alphabetic';
    ctx.font = '800 11px Pretendard'; ctx.fillStyle = '#7F93B5';
    ctx.fillText('T R A V E L   L I V E   T R A N S L A T O R', PAD, y + 10);
    ctx.font = '800 11px Pretendard';
    const pillTxt = '0원 무료';
    const pw = ctx.measureText(pillTxt).width + 20;
    rr(ctx, W - PAD - pw, y - 3, pw, 24, 12); ctx.fillStyle = 'rgba(69,214,160,.16)'; ctx.fill();
    ctx.strokeStyle = 'rgba(69,214,160,.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#7BEBC0'; ctx.fillText(pillTxt, W - PAD - pw + 10, y + 13);

    y += 46;
    ctx.font = '800 31px Pretendard'; ctx.fillStyle = '#F4F6FB';
    ctx.fillText('여행 회화 요약 카드', PAD, y);
    y += 26;
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    const dateStr = now.getFullYear() + '.' + (now.getMonth() + 1 < 10 ? '0' : '') + (now.getMonth() + 1) + '.' + (now.getDate() < 10 ? '0' : '') + now.getDate() + ' (' + days[now.getDay()] + ')  ' + fmtTime(now);
    ctx.font = '600 13.5px Pretendard'; ctx.fillStyle = '#8B96AA';
    const modeLabel = state.engineMode === 'gemini' ? 'Gemini 자동 감지' : '무료 모드';
    ctx.fillText('KO ⇄ ' + pair + '  ·  ' + dateStr + '  ·  ' + modeLabel, PAD, y);

    y += 20;
    const stats = [
      ['대화', total + '개'],
      ['평균 지연', avg == null ? '—' : avg + 'ms'],
      ['최소 지연', fast == null ? '—' : fast + 'ms']
    ];
    const bw = (MAXW - 16) / 3;
    stats.forEach(function (s, i) {
      const bx = PAD + i * (bw + 8);
      rr(ctx, bx, y, bw, statsH, 16); ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.font = '800 22px Pretendard'; ctx.fillStyle = i === 1 ? '#FFD08A' : (i === 2 ? '#7BEBC0' : '#F4F6FB');
      ctx.fillText(s[1], bx + 14, y + 34);
      ctx.font = '700 11px Pretendard'; ctx.fillStyle = '#8B96AA';
      ctx.fillText(s[0], bx + 14, y + 54);
    });

    y += statsH + 26;
    rr(ctx, PAD, y - 13, 4, 18, 2); ctx.fillStyle = '#FFC46B'; ctx.fill();
    ctx.font = '800 15px Pretendard'; ctx.fillStyle = '#F4F6FB';
    ctx.fillText('오늘 실제로 쓴 핵심 문장', PAD + 13, y);
    if (total > turns.length) {
      ctx.font = '700 11px Pretendard'; ctx.fillStyle = '#8B96AA';
      const more = '최근 ' + turns.length + '개 · 전체 ' + total + '개';
      ctx.fillText(more, W - PAD - ctx.measureText(more).width, y);
    }
    y += 14;

    if (!items.length) {
      rr(ctx, PAD, y, MAXW, emptyH, 16); ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.fill();
      ctx.font = '600 13.5px Pretendard'; ctx.fillStyle = '#8B96AA';
      ctx.fillText('아직 대화 기록이 없어요 — 데모로 문장을 쌓아 보세요.', PAD + 16, y + 37);
      y += emptyH;
    } else {
      items.forEach(function (it, idx) {
        const h = it.height;
        rr(ctx, PAD, y, MAXW, h, 16);
        ctx.fillStyle = it.isMe ? 'rgba(110,168,255,.12)' : 'rgba(255,255,255,.045)'; ctx.fill();
        ctx.strokeStyle = it.isMe ? 'rgba(110,168,255,.30)' : 'rgba(255,255,255,.08)'; ctx.lineWidth = 1; ctx.stroke();
        ctx.beginPath(); ctx.arc(PAD + 22, y + 22, 10, 0, Math.PI * 2);
        ctx.fillStyle = it.isMe ? '#6EA8FF' : 'rgba(255,255,255,.14)'; ctx.fill();
        ctx.font = '800 11px Pretendard'; ctx.fillStyle = it.isMe ? '#0B1020' : '#C6CEDD';
        ctx.textAlign = 'center'; ctx.fillText(String(idx + 1), PAD + 22, y + 26); ctx.textAlign = 'left';
        ctx.font = '700 11px Pretendard'; ctx.fillStyle = it.isMe ? '#BBD6FF' : '#9FC0F5';
        let label = it.label;
        if (it.source === 'suggestion') label += ' · 표현';
        ctx.fillText(label, PAD + 40, y + 19);
        let ty = y + 42;
        ctx.font = '800 19px Pretendard'; ctx.fillStyle = '#FFFFFF';
        it.mainLines.forEach(function (ln) { ctx.fillText(ln, PAD + 40, ty); ty += 26; });
        ty += 2;
        ctx.font = '600 14px Pretendard'; ctx.fillStyle = '#93A3BA';
        it.subLines.forEach(function (ln) { ctx.fillText(ln, PAD + 40, ty); ty += 20; });
        y += h + 8;
      });
    }

    y += 8;
    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
    y += 24;
    ctx.font = '700 11.5px Pretendard'; ctx.fillStyle = '#8B96AA';
    ctx.fillText('Rocket Office · 무료 실시간 여행 통역 v4', PAD, y);
    ctx.font = '600 11px Pretendard'; ctx.fillStyle = '#5E6879';
    ctx.fillText('개인정보 0건 · Gemini 동시 자동 감지 · 무료 폴백', PAD, y + 18);
    const stamp = 'tlt.app · v4';
    ctx.font = '800 11px Pretendard'; ctx.fillStyle = '#6EA8FF';
    ctx.fillText(stamp, W - PAD - ctx.measureText(stamp).width, y);

    return canvas;
  }

  async function exportSummaryCard() {
    if (!state.history.length) { toast('기록이 없어요 — 대화를 나눈 뒤 저장해 주세요'); return; }
    try {
      const canvas = await buildSummaryCanvas();
      const dataUrl = canvas.toDataURL('image/png');
      els.cardPreview.src = dataUrl;
      els.cardPreviewWrap.hidden = false;
      const now = new Date();
      const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
      const name = '여행통역-요약카드-' + now.getFullYear() + p2(now.getMonth() + 1) + p2(now.getDate()) + '-' + p2(now.getHours()) + p2(now.getMinutes()) + '.png';
      canvas.toBlob(function (blob) {
        if (!blob) { toast('PNG를 만들지 못했어요'); return; }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
        toast('요약 카드 PNG(2× · ' + canvas.width + '×' + canvas.height + ')를 저장했어요');
      }, 'image/png');
      els.cardPreviewWrap.scrollIntoView({ block: 'nearest' });
    } catch (e) {
      toast('요약 카드를 만들지 못했어요');
    }
  }

  /* ───────────────────────── 평평하게 눕힌 자동 감지 ───────────────────────── */
  function maybeShowFlatHint() {
    if (flatHinted || state.rotated) return;
    if ($('flatHint')) return;
    flatHinted = true;
    const g = document.createElement('div');
    g.className = 'guide flat-hint';
    g.id = 'flatHint';
    g.innerHTML = '<div class="guide-title">📱 폰을 눕힌 것 같아요</div>' +
      '<div class="guide-body">상대방이 똑바로 읽을 수 있게 일본어·영어를 180° 돌릴까요?</div>' +
      '<div class="guide-actions"><button type="button" class="guide-btn" data-flat-act="on">↻ 180° 켜기</button>' +
      '<button type="button" class="guide-btn" data-flat-act="no">괜찮아요</button></div>';
    g.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-flat-act]');
      if (!b) return;
      if (b.dataset.flatAct === 'on') { setRotated(true); toast('상대가 읽을 외국어를 180° 뒤집었어요'); }
      g.remove();
    });
    els.guideSlot.appendChild(g);
  }
  function initOrientationWatch() {
    if (!('DeviceOrientationEvent' in window)) return;
    let stillSince = 0;
    let flatTimer = null;
    window.addEventListener('deviceorientation', function (ev) {
      if (flatHinted || state.rotated) return;
      if (ev.beta == null || ev.gamma == null) return;
      const flat = Math.abs(ev.beta) < 16 && Math.abs(ev.gamma) < 16;
      const now = Date.now();
      if (flat) {
        if (!stillSince) stillSince = now;
        if (!flatTimer) {
          flatTimer = setTimeout(function () {
            flatTimer = null;
            if (stillSince && Date.now() - stillSince >= 600 && !state.rotated) maybeShowFlatHint();
          }, 720);
        }
      } else {
        stillSince = 0;
        if (flatTimer) { clearTimeout(flatTimer); flatTimer = null; }
      }
    });
  }

  /* ───────────────────────── 이벤트 바인딩 ───────────────────────── */
  function bind() {
    els.pairSeg.addEventListener('click', function (ev) {
      const b = ev.target.closest('button[data-pair]');
      if (!b) return;
      vibe(8);
      setPair(b.dataset.pair);
    });
    els.rotBtn.addEventListener('click', function () { vibe(8); setRotated(!state.rotated); });
    els.ttsBtn.addEventListener('click', function () { vibe(8); setTtsAuto(!state.ttsAuto); });
    els.historyBtn.addEventListener('click', function () { renderHistoryModal(); openModal('historyModal'); });
    els.settingsBtn.addEventListener('click', function () { openSettings(false); });
    if (els.keyChip) els.keyChip.addEventListener('click', function () { vibe(6); openSettings(true); });
    els.micBtn.addEventListener('click', function () {
      vibe(8);
      hideGuide();
      if (state.engineMode === 'gemini') { onGeminiMicTap(); return; }
      if (state.session) { stopSession(); return; }
      startSession();
    });
    els.turnChip.addEventListener('click', toggleListenLang);
    els.emptyDemoBtn.addEventListener('click', function () { vibe(8); openModal('demoModal'); });

    els.guideSlot.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-guide-act]');
      if (!b) return;
      const act = b.dataset.guideAct;
      hideGuide();
      if (act === 'retry') {
        startSession();
      } else if (act === 'demo') {
        openModal('demoModal');
      } else if (act === 'settings') {
        openSettings(false);
      }
    });

    els.bubbles.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-open-settings]')) { openSettings(true); return; }
      const b = ev.target.closest('[data-replay]');
      if (!b) return;
      onReplay(b);
    });

    document.querySelectorAll('.modal').forEach(function (m) {
      m.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-close]')) m.hidden = true;
      });
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeAllModals();
    });

    els.optRotate.addEventListener('click', function () { vibe(8); setRotated(!state.rotated); });
    els.optTts.addEventListener('click', function () { vibe(8); setTtsAuto(!state.ttsAuto); });
    els.optPron.addEventListener('click', function () { vibe(8); setPron(!state.pron); });

    if (els.geminiKeyToggle) els.geminiKeyToggle.addEventListener('click', toggleKeyView);
    if (els.geminiSaveBtn) els.geminiSaveBtn.addEventListener('click', saveGeminiKey);
    if (els.geminiDeleteBtn) els.geminiDeleteBtn.addEventListener('click', deleteGeminiKey);
    if (els.geminiTestBtn) els.geminiTestBtn.addEventListener('click', testGeminiKey);
    if (els.geminiModelSelect) els.geminiModelSelect.addEventListener('change', function () {
      if (!window.TLTGemini) return;
      const m = window.TLTGemini.setModel(els.geminiModelSelect.value);
      toast('Gemini 모델: ' + m);
    });

    els.histCopyBtn.addEventListener('click', copyHistory);
    els.histClearBtn.addEventListener('click', function () {
      if (els.histClearBtn.dataset.armed === '1') { clearHistory(); return; }
      els.histClearBtn.dataset.armed = '1';
      els.histClearBtn.textContent = '정말 지우기?';
      toast('한 번 더 누르면 기록을 지워요');
      clearTimeout(clearArmed);
      clearArmed = setTimeout(function () {
        els.histClearBtn.dataset.armed = '0';
        els.histClearBtn.textContent = '🗑 초기화';
      }, 3000);
    });
    els.histPngBtn.addEventListener('click', exportSummaryCard);
  }

  /* ───────────────────────── 초기화 ───────────────────────── */
  function init() {
    [
      'toast', 'topbar', 'pairSeg', 'rotBtn', 'ttsBtn', 'historyBtn', 'settingsBtn',
      'aiBadge', 'keyChip', 'sideEngineTag',
      'geminiCard', 'geminiStateTag', 'geminiKeyInput', 'geminiKeyToggle', 'geminiSaveBtn',
      'geminiTestBtn', 'geminiDeleteBtn', 'geminiKeyStatus', 'geminiModelSelect',
      'chat', 'emptyState', 'emptyDemoBtn', 'bubbles', 'liveSlot', 'guideSlot',
      'micBtn', 'micLabel', 'turnChip', 'chipText',
      'demoGrid', 'demoGridMobile', 'demoGridHist', 'engineCards', 'engineList',
      'optRotate', 'optTts', 'optPron', 'settingsModal', 'historyModal', 'demoModal',
      'histStats', 'statTurns', 'statAvg', 'statFast', 'histList', 'histCount',
      'cardPreviewWrap', 'cardPreview', 'histClearBtn', 'histCopyBtn', 'histPngBtn'
    ].forEach(function (id) { els[id] = $(id); });

    loadPrefs();
    state.engineMode = geminiKeyPresent() ? 'gemini' : 'free';
    renderDemoButtons();
    fillModelSelect();
    renderEngineUI();
    refreshGeminiCard();
    bind();

    state.listenLang = 'ko';
    state.session = false;
    state.phase = 'idle';
    state.interim = '';

    /* tlt-history-v3 복원 */
    state.history.forEach(function (t) {
      t.id = 't' + uid + '_' + (++turnSeq);
      turnMap.set(t.id, t);
      els.bubbles.appendChild(createTurnEl(t));
    });

    updateAll();
    renderLive();
    scrollChat();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { scrollChat(); }).catch(function () {});
    }
    initOrientationWatch();

    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
      /* 새 버전 서비스 워커 활성화 → 이전 버전 사용자는 한 번만 자동 새로고침 */
      const hadController = !!navigator.serviceWorker.controller;
      let swReloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || swReloaded) return;
        swReloaded = true;
        try { location.reload(); } catch (e) {}
      });
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(function (reg) {
          try { reg.update(); } catch (e) {}
        }).catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
