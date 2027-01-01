/* Travel Live Translator — 번역 엔진 어댑터
 * v1 활성 엔진: 무료 모드(0원) — 브라우저 Web Speech + MyMemory 공개 번역 + 내장 여행 구문 폴백
 * 확장 슬롯: Gemini Live / OpenAI Realtime (BYOK, 준비중) — 같은 인터페이스로 교체 가능
 */
(function (global) {
  'use strict';

  const MM_ENDPOINT = 'https://api.mymemory.translated.net/get';
  const cache = new Map();
  const MAX_CACHE = 240;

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
    const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 6500);
    try {
      const res = await fetch(url, { method: 'GET', signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /* ───────── 엔진 1: 무료 모드 (0원) ───────── */
  const FreeEngine = {
    id: 'free',
    name: '무료 모드',
    price: '0원',
    tag: '사용 중',
    ready: true,
    slot: 'active',
    summary: 'Web Speech 실시간 자막 + MyMemory 공개 번역 + 내장 여행 구문',
    note: 'API 키가 필요 없고 비용이 0원입니다. 공개 번역 서버가 응답하지 않거나 하루 한도를 넘으면 내장 여행 표현으로 자동 폴백합니다.',

    supportsRecognition: function () {
      return !!(global.SpeechRecognition || global.webkitSpeechRecognition);
    },

    supportsTTS: function () {
      return !!(global.speechSynthesis && global.SpeechSynthesisUtterance);
    },

    /* text, from('en'|'ja'|'ko'), to → {ok, text, elapsedMs, engine, cached?, fallback?} */
    translate: async function (text, from, to, opts) {
      const src = String(text || '').trim();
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
        if (hit) return { ok: true, text: hit.text, elapsedMs: elapsed(), engine: hit.engine, cached: true };
      }

      let lastReason = 'failed';
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const url = MM_ENDPOINT + '?q=' + encodeURIComponent(src) + '&langpair=' + encodeURIComponent(from + '|' + to);
          const data = await fetchJSON(url, 6500);
          const tt = data && data.responseData && data.responseData.translatedText;
          const status = Number((data && data.responseStatus) || 200);
          const bad = !tt || status >= 400 || data.quotaFinished ||
            /MYMEMORY WARNING|NO QUERY SPECIFIED|INVALID LANGUAGE PAIR|IS AN INVALID/i.test(String(tt));
          if (!bad) {
            const outText = decodeEntities(String(tt)).trim();
            if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
            cache.set(key, { text: outText, engine: 'MyMemory' });
            return { ok: true, text: outText, elapsedMs: elapsed(), engine: 'MyMemory' };
          }
          lastReason = data && data.quotaFinished ? 'quota' : 'format';
          if (data && data.quotaFinished) break;
        } catch (e) {
          lastReason = (e && e.name === 'AbortError') ? 'timeout' : 'network';
        }
        if (attempt === 0) await sleep(180);
      }

      const fb = global.TLTPhrases && global.TLTPhrases.lookupDict(src, from, to);
      if (fb) {
        return { ok: true, text: fb, elapsedMs: elapsed(), engine: '내장 폴백', fallback: true };
      }
      return { ok: false, text: '', elapsedMs: elapsed(), engine: 'none', reason: lastReason };
    },

    /* 음성 합성 — 재생이 끝나면 resolve. 지원 안 하면 false 즉시 반환 */
    speak: function (text, lang, opts) {
      return new Promise(function (resolve) {
        if (!FreeEngine.supportsTTS() || !text) { resolve(false); return; }
        let done = false;
        let guard = null;
        const finish = function (ok) {
          if (done) return;
          done = true;
          if (guard) clearTimeout(guard);
          resolve(ok);
        };
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(String(text));
          u.lang = lang === 'ja' ? 'ja-JP' : lang === 'ko' ? 'ko-KR' : 'en-US';
          u.rate = (opts && opts.rate) || 0.95;
          u.pitch = 1;
          u.onend = function () { finish(true); };
          u.onerror = function () { finish(false); };
          const est = Math.min(14000, 1300 + String(text).length * 95);
          guard = setTimeout(function () { try { window.speechSynthesis.cancel(); } catch (e) {} finish(false); }, est);
          window.speechSynthesis.speak(u);
        } catch (e) { finish(false); }
      });
    },

    /* 음성 인식기 생성 — 같은 인터페이스로 다른 엔진도 교체 가능 */
    createRecognizer: function (cfg) {
      const SR = global.SpeechRecognition || global.webkitSpeechRecognition;
      if (!SR) return null;
      let rec;
      try { rec = new SR(); } catch (e) { return null; }
      rec.lang = cfg.lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let want = false;
      let running = false;
      let restartTimer = null;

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
        if (want) {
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
      function setLang(lang) { try { rec.lang = lang; } catch (e) {} }

      return { start: start, stop: stop, abort: abort, setLang: setLang, isRunning: function () { return running; }, isWanted: function () { return want; } };
    }
  };

  /* ───────── 확장 슬롯 (BYOK, 준비중) ───────── */
  const SLOTS = [
    {
      id: 'gemini-live', name: 'Gemini Live', tag: '준비중', slot: 'soon', price: '내 API 키 (BYOK)',
      summary: '구글 Gemini Live API로 1초대 양방향 음성 통역',
      note: '내 Gemini API 키를 연결하면 실시간 음성 대화를 더 빠르게 처리할 수 있는 슬롯입니다. v1에서는 비활성화되어 있습니다.'
    },
    {
      id: 'openai-realtime', name: 'OpenAI Realtime', tag: '준비중', slot: 'soon', price: '내 API 키 (BYOK)',
      summary: 'OpenAI Realtime API로 저지연 음성-음성 통역',
      note: '내 OpenAI API 키를 연결해 교체할 수 있는 슬롯입니다. v1에서는 비활성화되어 있습니다.'
    }
  ];

  /* 통역 전용 역할 고정 — 자유 대화가 아닌 '통역사' 역할만 수행하도록 프롬프트 계약을 보관 */
  const INTERPRETER_CONTRACT = {
    role: 'You are a strict travel interpreter. Translate only. Never answer, add advice, or chat.',
    constraints: ['same meaning only', 'keep names and numbers', 'no extra commentary', 'output translation only']
  };

  global.TLTEngines = {
    active: 'free',
    engines: { free: FreeEngine },
    slots: SLOTS,
    contract: INTERPRETER_CONTRACT,
    translate: function (text, from, to, opts) { return FreeEngine.translate(text, from, to, opts); },
    speak: function (text, lang, opts) { return FreeEngine.speak(text, lang, opts); },
    createRecognizer: function (cfg) { return FreeEngine.createRecognizer(cfg); },
    supportsRecognition: function () { return FreeEngine.supportsRecognition(); },
    supportsTTS: function () { return FreeEngine.supportsTTS(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
