/* Travel Live Translator — 번역 엔진 어댑터
 * v4 활성 엔진
 *   1) Gemini 동시 자동 감지 (BYOK · 무료 키): js/gemini.js — 마이크 오디오를 통째로 듣고 언어 자동 판별 + 번역 + 한글 발음
 *      · Web Speech 처럼 한 언어만 듣지 않으므로 한국어·일본어를 섞어 말해도 자동 구분
 *   2) 무료 모드(0원, 키 없을 때 자동 폴백):
 *      · Web Speech 실시간 자막 (BCP-47: ja-JP / en-US / ko-KR)
 *      · 무료 공개 번역: Google 공개 번역(빠름·일본어 정확) → MyMemory(정규화 langpair) → 내장 여행 사전 71문장(발음 포함)
 *      · speechSynthesis 음성 출력: ja-JP / ko-KR / en-US 보이스 명시 선택 + iOS Safari 대응
 * 확장 슬롯: OpenAI Realtime (BYOK, 준비중) — 같은 인터페이스로 교체 가능
 */
(function (global) {
  'use strict';

  const MM_ENDPOINT = 'https://api.mymemory.translated.net/get';
  const G_ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
  const cache = new Map();
  const MAX_CACHE = 240;

  /* 언어 코드 정규화 — 내부 표준은 2자리(ko/en/ja), 외부 호출은 항상 BCP-47(ko-KR/en-US/ja-JP) */
  const LOCALE = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP' };
  function base(code) {
    const c = String(code || '').toLowerCase().split(/[-_]/)[0];
    return LOCALE[c] ? c : 'en';
  }
  function localeOf(code) { return LOCALE[base(code)]; }
  function mmPair(from, to) { return localeOf(from) + '|' + localeOf(to); }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function decodeEntities(s) {
    return String(s || '')
      .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(+n); })
      .replace(/&#x([0-9a-f]+);/gi, function (_, n) { return String.fromCharCode(parseInt(n, 16)); })
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }

  async function fetchJSON(url, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 5000);
    try {
      const res = await fetch(url, { method: 'GET', signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) {
        const err = new Error('HTTP ' + res.status);
        err.reason = res.status === 429 ? 'quota' : 'http';
        throw err;
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  function normText(s) {
    return String(s || '').toLowerCase().replace(/[\s.,!?;:'"“”‘’()\[\]{}。、！？「」『』・~…]/g, '');
  }

  /* 번역 결과 품질 검사 — 빈 값·원문 그대로·오류 문구·대상 언어 문자 없음·이상하게 긴 응답 거르기 */
  function plausible(out, src, to) {
    const t = String(out || '').trim();
    if (!t) return false;
    if (/MYMEMORY WARNING|NO QUERY SPECIFIED|INVALID LANGUAGE PAIR|QUERY LENGTH LIMIT|IS AN INVALID/i.test(t)) return false;
    if (normText(t) === normText(src)) return false;
    const hasHangul = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/.test(t);
    const hasKana = /[\u3040-\u30FF]/.test(t);
    const hasCJK = /[\u3040-\u30FF\u4E00-\u9FFF]/.test(t);
    const hasLatin = /[A-Za-z]/.test(t);
    if (to === 'ko' && !hasHangul) return false;
    if (to === 'ja' && !(hasKana || hasCJK)) return false;
    if (to === 'en' && !hasLatin) return false;
    // 원문에 없는 영어 낱말이 번역문에 섞인 경우(사전 오염 매칭, 예: "MoutMan 은 옵션이 아닙니다")는 버림
    if (to === 'ko' && /[A-Za-z]{3,}/.test(t) && !/[A-Za-z]/.test(src)) return false;
    if (to === 'ja' && /[A-Za-z]{4,}/.test(t) && !/[A-Za-z]/.test(src)) return false;
    if (t.length > src.length * 5 + 40) return false;
    return true;
  }

  /* ───────── 무료 공개 번역 1: Google 공개 번역 (키 불필요, CORS 허용, 일본어 품질·속도 우수) ───────── */
  async function googleTranslate(src, from, to, timeoutMs) {
    const url = G_ENDPOINT + '?client=gtx&dt=t&sl=' + encodeURIComponent(base(from)) + '&tl=' + encodeURIComponent(base(to)) +
      '&q=' + encodeURIComponent(src);
    const data = await fetchJSON(url, timeoutMs || 3500);
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      const e = new Error('format'); e.reason = 'format'; throw e;
    }
    const txt = data[0].map(function (seg) { return seg && seg[0] ? seg[0] : ''; }).join('');
    return decodeEntities(txt).trim();
  }

  /* ───────── 무료 공개 번역 2: MyMemory (langpair 를 항상 BCP-47 로 정규화: ja-JP|ko-KR) ───────── */
  async function myMemoryTranslate(src, from, to, timeoutMs) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const url = MM_ENDPOINT + '?q=' + encodeURIComponent(src) + '&langpair=' + encodeURIComponent(mmPair(from, to));
        const data = await fetchJSON(url, timeoutMs || 5000);
        const tt = data && data.responseData && data.responseData.translatedText;
        const status = Number((data && data.responseStatus) || 200);
        if (data && data.quotaFinished) { const e = new Error('quota'); e.reason = 'quota'; throw e; }
        if (!tt || status >= 400 || /MYMEMORY WARNING|NO QUERY SPECIFIED|INVALID LANGUAGE PAIR|IS AN INVALID/i.test(String(tt))) {
          const e = new Error('format'); e.reason = status === 403 ? 'quota' : 'format'; throw e;
        }
        return decodeEntities(String(tt)).trim();
      } catch (e) {
        lastErr = e;
        if (e && e.reason === 'quota') break;
        if (attempt === 0) await sleep(140);
      }
    }
    throw lastErr || new Error('failed');
  }

  /* 순서: Google(빠름) → MyMemory(정규화) → 내장 사전 → 실패(숨기지 않음) */
  const PROVIDERS = [
    { id: 'Google', run: googleTranslate, timeout: 3500 },
    { id: 'MyMemory', run: myMemoryTranslate, timeout: 5000 }
  ];

  /* ───────── 엔진 1: 무료 모드 (0원) ───────── */
  const FreeEngine = {
    id: 'free',
    name: '무료 모드',
    price: '0원',
    tag: '사용 중',
    ready: true,
    slot: 'active',
    summary: 'Web Speech 실시간 자막 + 무료 공개 번역(Google·MyMemory) + 내장 여행 사전 71문장',
    note: 'API 키가 필요 없고 비용이 0원입니다. 공개 번역 서버가 응답하지 않거나 하루 한도를 넘으면 내장 여행 표현(발음 포함)으로 자동 폴백하고, 그것도 없으면 화면에 번역 실패를 그대로 표시합니다.',

    supportsRecognition: function () {
      return !!(global.SpeechRecognition || global.webkitSpeechRecognition);
    },

    supportsTTS: function () {
      return !!(global.speechSynthesis && global.SpeechSynthesisUtterance);
    },

    /* text, from('en'|'ja'|'ko'), to → {ok, text, pron?, elapsedMs, engine, cached?, fallback?, reason?} */
    translate: async function (text, from, to, opts) {
      const src = String(text || '').trim();
      from = base(from); to = base(to);
      const t0 = (global.performance && performance.now) ? performance.now() : Date.now();
      const elapsed = function () {
        const now = (global.performance && performance.now) ? performance.now() : Date.now();
        return Math.max(1, Math.round(now - t0));
      };
      if (!src) return { ok: false, text: '', elapsedMs: 0, engine: 'none', reason: 'empty' };
      if (from === to) return { ok: true, text: src, elapsedMs: 1, engine: '동일 언어', cached: true };

      const key = from + '>' + to + '|' + src.toLowerCase();
      if (!opts || !opts.skipCache) {
        const hit = cache.get(key);
        if (hit) return { ok: true, text: hit.text, pron: hit.pron || '', elapsedMs: elapsed(), engine: hit.engine, cached: true };
      }

      let lastReason = 'failed';
      for (let i = 0; i < PROVIDERS.length; i++) {
        const p = PROVIDERS[i];
        try {
          const out = await p.run(src, from, to, p.timeout);
          if (!plausible(out, src, to)) { lastReason = 'quality'; continue; }
          if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
          cache.set(key, { text: out, engine: p.id });
          return { ok: true, text: out, pron: '', elapsedMs: elapsed(), engine: p.id };
        } catch (e) {
          lastReason = (e && e.name === 'AbortError') ? 'timeout' : ((e && e.reason) || 'network');
        }
      }

      const fb = global.TLTPhrases && global.TLTPhrases.lookupDict(src, from, to);
      if (fb && fb.text) {
        return { ok: true, text: fb.text, pron: fb.pron || '', elapsedMs: elapsed(), engine: '내장 폴백', fallback: true };
      }
      return { ok: false, text: '', pron: '', elapsedMs: elapsed(), engine: 'none', reason: lastReason };
    },

    /* 음성 합성 — 재생이 끝나면 resolve. 지원 안 하면 false 즉시 반환
     * iOS Safari 대응: ① 보이스 목록 로딩 대기 ② 언어에 맞는 보이스 명시 선택
     *              ③ cancel() 직후 같은 틱의 speak() 는 무음이 되는 버그 → 짧게 쉬었다 speak
     *              ④ 시작 감지 실패 시 1회 재시도 */
    speak: function (text, lang, opts) {
      return new Promise(function (resolve) {
        if (!FreeEngine.supportsTTS() || !text) { resolve(false); return; }
        const synth = global.speechSynthesis;
        const tag = localeOf(lang);
        const baseCode = base(lang);
        let done = false;
        let guard = null;
        const finish = function (ok) {
          if (done) return;
          done = true;
          if (guard) clearTimeout(guard);
          resolve(ok);
        };
        const getVoices = function () { try { return synth.getVoices() || []; } catch (e) { return []; } };
        const pickVoice = function () {
          const voices = getVoices();
          if (!voices.length) return null;
          const norm = function (v) { return String(v.lang || '').replace('_', '-').toLowerCase(); };
          const exact = voices.filter(function (v) { return norm(v) === tag.toLowerCase(); });
          const prefix = voices.filter(function (v) { return norm(v).indexOf(baseCode) === 0; });
          const pool = exact.length ? exact : prefix;
          if (!pool.length) return null;
          return pool.filter(function (v) { return v.localService; })[0] || pool.filter(function (v) { return v['default']; })[0] || pool[0];
        };

        const speakOnce = function (attempt) {
          if (done) return;
          try {
            const u = new SpeechSynthesisUtterance(String(text));
            u.lang = tag;
            const v = pickVoice();
            if (v) u.voice = v;
            u.rate = (opts && opts.rate) || 0.95;
            u.pitch = 1;
            u.volume = 1;
            let started = false;
            u.onstart = function () { started = true; };
            u.onend = function () { finish(true); };
            u.onerror = function (ev) {
              const err = ev && ev.error;
              if (err === 'canceled' || err === 'interrupted') return;
              finish(false);
            };
            const est = Math.min(16000, 1600 + String(text).length * 115);
            guard = setTimeout(function () { try { synth.cancel(); } catch (e) {} finish(false); }, est);
            synth.speak(u);
            if (attempt === 0) {
              setTimeout(function () {
                if (done || started) return;
                // iOS 가 조용히 삼킨 경우: 한 번만 다시 시도
                try { synth.cancel(); } catch (e) {}
                setTimeout(function () { if (!done) speakOnce(1); }, 80);
              }, 900);
            }
          } catch (e) { finish(false); }
        };

        let wasBusy = false;
        try { wasBusy = !!(synth.speaking || synth.pending); } catch (e) {}
        if (wasBusy) { try { synth.cancel(); } catch (e) {} }

        const kick = function () { setTimeout(function () { speakOnce(0); }, wasBusy ? 90 : 0); };
        if (!getVoices().length) {
          // iOS 첫 호출: 보이스 목록이 늦게 도착 → 최대 450ms 기다렸다가 진행
          let moved = false;
          const go = function () { if (moved) return; moved = true; try { synth.removeEventListener('voiceschanged', go); } catch (e) {} kick(); };
          try { synth.addEventListener('voiceschanged', go); } catch (e) {}
          setTimeout(go, 450);
        } else {
          kick();
        }
      });
    },

    /* 음성 인식기 생성 — lang 은 반드시 BCP-47 (ja-JP / en-US / ko-KR) */
    createRecognizer: function (cfg) {
      const SR = global.SpeechRecognition || global.webkitSpeechRecognition;
      if (!SR) return null;
      let rec;
      try { rec = new SR(); } catch (e) { return null; }
      rec.lang = cfg.lang;
      rec.continuous = cfg.continuous !== false; /* v3: 한 문장씩 듣고 자동 핑퐁 → 기본 false 로 호출 */
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let want = false;
      let running = false;
      let restartTimer = null;
      const autoRestart = cfg.autoRestart !== false; /* v3 앱은 턴 전환을 직접 관리하므로 false */

      rec.onresult = function (ev) {
        let interim = '';
        let finalText = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          const txt = r[0] ? r[0].transcript : '';
          if (r.isFinal) finalText += txt; else interim += txt;
        }
        if (interim && cfg.onInterim) cfg.onInterim(interim);
        if (finalText && cfg.onFinal) cfg.onFinal(finalText.trim());
      };
      rec.onerror = function (ev) {
        const err = (ev && ev.error) || 'unknown';
        if (err === 'no-speech' || err === 'aborted') return;
        want = false;
        running = false;
        if (cfg.onError) cfg.onError(err, ev);
      };
      rec.onend = function () {
        running = false;
        if (cfg.onEnd) cfg.onEnd();
        if (want && autoRestart) {
          clearTimeout(restartTimer);
          restartTimer = setTimeout(function () {
            if (want && !running) start();
          }, 240);
        }
      };

      function start() {
        if (running) return true;
        try {
          rec.start();
          running = true;
          want = true;
          return true;
        } catch (e) {
          running = false;
          return false;
        }
      }
      /* v3: 한 턴이 끝난 뒤 앱이 다음 언어로 다시 시작할 때 사용 (want 초기화) */
      function reset() { want = false; clearTimeout(restartTimer); running = false; }
      function stop() {
        want = false;
        clearTimeout(restartTimer);
        try { rec.stop(); } catch (e) {}
      }
      function abort() {
        want = false;
        clearTimeout(restartTimer);
        try { rec.abort(); } catch (e) {}
        running = false;
      }
      function setLang(lang) { try { rec.lang = localeOf(lang); } catch (e) {} }

      return { start: start, stop: stop, abort: abort, setLang: setLang, reset: reset, isRunning: function () { return running; }, isWanted: function () { return want; } };
    }
  };

  /* ───────── 엔진 2: Gemini 동시 자동 감지 (BYOK · 무료 티어, v4) ─────────
   * 실제 동작(녹음·VAD·API 호출)은 js/gemini.js 의 TLTGemini 가 담당하고,
   * 여기서는 엔진 목록·UI 가 쓰는 메타데이터와 같은 인터페이스로 감싸 줍니다.
   * 키는 사용자 브라우저 localStorage(tlt-gemini-key-v4)에만 저장됩니다. */
  const GeminiEngine = {
    id: 'gemini',
    name: 'Gemini 동시 자동 감지',
    price: '내 무료 키 (BYOK)',
    summary: '마이크로 들은 말을 Gemini가 원문·언어 판별·번역·한글 발음까지 한 번에 — 한·일(한·영)을 섞어 말해도 자동 구분',
    note: '설정(⚙️)에서 Google AI Studio 무료 API 키를 넣으면 바로 켜집니다. 말을 멈추면 약 0.9초 뒤 자동 전송되고, 키는 이 브라우저(localStorage)에만 저장됩니다.',

    isReady: function () {
      return !!(global.TLTGemini && global.TLTGemini.hasKey());
    },

    /* opts: {blob, mime, pair:'ja'|'en', t0, key?, model?} → {ok, lang, original, translation, pron, ms, model, engine} */
    translateAudio: function (opts) {
      if (!global.TLTGemini) return Promise.reject(new Error('gemini.js missing'));
      return global.TLTGemini.translateAudio(opts);
    },

    testConnection: function (key, model) {
      if (!global.TLTGemini) return Promise.reject(new Error('gemini.js missing'));
      return global.TLTGemini.testConnection(key, model);
    }
  };

  /* ───────── 확장 슬롯 (BYOK, 준비중) ───────── */
  const SLOTS = [
    {
      id: 'openai-realtime', name: 'OpenAI Realtime', tag: '준비중', slot: 'soon', price: '내 API 키 (BYOK)',
      summary: 'OpenAI Realtime API로 저지연 음성-음성 통역',
      note: '내 OpenAI API 키를 연결해 교체할 수 있는 슬롯입니다. v4에서는 비활성화(준비중)입니다.'
    }
  ];

  /* 통역 전용 역할 고정 — 자유 대화가 아닌 '통역사' 역할만 수행하도록 프롬프트 계약을 보관 */
  const INTERPRETER_CONTRACT = {
    role: 'You are a strict travel interpreter. Translate only. Never answer, add advice, or chat.',
    constraints: ['same meaning only', 'keep names and numbers', 'no extra commentary', 'output translation only']
  };

  global.TLTEngines = {
    active: 'free',
    engines: { gemini: GeminiEngine, free: FreeEngine },
    slots: SLOTS,
    contract: INTERPRETER_CONTRACT,
    localeOf: localeOf,
    base: base,
    translate: function (text, from, to, opts) { return FreeEngine.translate(text, from, to, opts); },
    speak: function (text, lang, opts) { return FreeEngine.speak(text, lang, opts); },
    createRecognizer: function (cfg) { return FreeEngine.createRecognizer(cfg); },
    supportsRecognition: function () { return FreeEngine.supportsRecognition(); },
    supportsTTS: function () { return FreeEngine.supportsTTS(); },

    /* ── v4: Gemini 동시 자동 감지 ── */
    geminiReady: function () { return GeminiEngine.isReady(); },
    geminiTranslate: function (opts) { return GeminiEngine.translateAudio(opts); },
    createGeminiListener: function (handlers) {
      return (global.TLTGemini && typeof global.TLTGemini.createListener === 'function') ? global.TLTGemini.createListener(handlers) : null;
    },
    geminiModels: function () { return (global.TLTGemini && global.TLTGemini.MODELS) || []; },
    geminiDefaultModel: function () { return global.TLTGemini ? global.TLTGemini.DEFAULT_MODEL : 'gemini-3.8-flash'; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
