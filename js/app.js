/* Travel Live Translator — 앱 컨트롤러
 * 무료 모드(0원): Web Speech 실시간 자막 → MyMemory 번역 → 지연시간(ms) → 하단 '바로 말해보기' 추천 갱신
 */
(function () {
  'use strict';

  const P = window.TLTPhrases;
  const E = window.TLTEngines;
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  };
  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  const vibe = function (ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 8); } catch (e) {} };

  const PREFS_KEY = 'tlt-prefs-v1';
  const HIST_KEY = 'tlt-history-v1';
  const MAX_HIST = 200;

  const LANGS = {
    en: { code: 'en', tag: 'EN', name: '영어', tts: 'en-US', idleBig: 'Say something!', idleSub: '말을 걸어 주세요 — 🎬 데모로 바로 체험' },
    ja: { code: 'ja', tag: 'JA', name: '일본어', tts: 'ja-JP', idleBig: 'どうぞ、お話しください。', idleSub: '말을 걸어 주세요 — 🎬 데모로 바로 체험' }
  };

  const state = {
    pair: 'en',
    mode: 'talk',          // talk | listen | text
    rotated: false,
    ttsAuto: true,
    pron: true,
    speaker: 'them',       // them | me
    micOn: false,
    category: 'general',
    currentSuggestions: [],
    cardIndex: 0,
    partner: { mode: 'idle' },
    lastFinal: null,
    lastFinalRes: null,
    history: []
  };

  const els = {};
  const recs = { them: null, me: null };

  let ttsPlaying = false;
  let ttsToken = 0;
  let demo = { active: false, id: null, step: 0, token: 0, timer: null };
  let flatHinted = false;
  let clearArmed = 0;

  /* ───────────────────────── 저장/복원 ───────────────────────── */
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      if (p.pair === 'en' || p.pair === 'ja') state.pair = p.pair;
      if (p.mode === 'talk' || p.mode === 'listen' || p.mode === 'text') state.mode = p.mode;
      if (typeof p.rotated === 'boolean') state.rotated = p.rotated;
      if (typeof p.ttsAuto === 'boolean') state.ttsAuto = p.ttsAuto;
      if (typeof p.pron === 'boolean') state.pron = p.pron;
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
        pair: state.pair, mode: state.mode, rotated: state.rotated, ttsAuto: state.ttsAuto, pron: state.pron
      }));
    } catch (e) {}
  }
  function saveHistory() {
    try {
      const arr = state.history.slice(-MAX_HIST).map(function (t) {
        return { who: t.who, src: t.src, tr: t.tr, ok: t.ok, ms: t.ms, engine: t.engine, cached: t.cached, fallback: t.fallback, source: t.source, pair: t.pair, t: t.t instanceof Date ? t.t.toISOString() : t.t };
      });
      localStorage.setItem(HIST_KEY, JSON.stringify(arr));
    } catch (e) {}
  }

  /* ───────────────────────── 유틸 UI ───────────────────────── */
  let toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 2400);
  }
  function fmtTime(d) {
    const dt = d instanceof Date ? d : new Date(d);
    const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    return p2(dt.getHours()) + ':' + p2(dt.getMinutes()) + ':' + p2(dt.getSeconds());
  }
  function addFeedNote(text) {
    const n = document.createElement('div');
    n.className = 'feed-note';
    n.textContent = text;
    els.feed.appendChild(n);
    scrollFeed();
  }
  function scrollFeed() {
    requestAnimationFrame(function () { els.feed.scrollTop = els.feed.scrollHeight; });
  }

  /* ───────────────────────── 상대방 화면 렌더 ───────────────────────── */
  function sizeClass(text) {
    const n = String(text || '').length;
    if (n <= 34) return 'p-s';
    if (n <= 64) return 'p-m';
    if (n <= 96) return 'p-l';
    return 'p-xl';
  }

  function renderPartner() {
    const p = state.partner || { mode: 'idle' };
    const L = LANGS[state.pair];
    let kicker = '', mainHtml = '', subHtml = '', footL = '', footR = 'KO ⇄ ' + L.tag;
    let listening = false;

    if (p.mode === 'listening') {
      listening = true;
      if (p.listeningSpeaker === 'them') {
        kicker = '<span class="p-wave"><i></i><i></i><i></i><i></i></span> 듣는 중 · ' + L.tag;
        if (p.interim) {
          mainHtml = '<div class="p-main ' + sizeClass(p.interim) + ' p-interim">' + esc(p.interim) + '</div>';
          subHtml = '<div class="p-sub">말하는 대로 자막이 흐릅니다</div>';
        } else if (state.lastFinal) {
          mainHtml = '<div class="p-main ' + sizeClass(state.lastFinal.langText) + '">' + esc(state.lastFinal.langText) + '</div>';
          subHtml = '<div class="p-sub">' + esc(state.lastFinal.koText) + '</div>';
        } else {
          mainHtml = '<div class="p-main p-s p-ghost">…</div>';
          subHtml = '<div class="p-sub">말하는 대로 자막이 흐릅니다</div>';
        }
        footL = '실시간 자막 · 무료 모드';
      } else {
        kicker = '<span class="p-wave"><i></i><i></i><i></i><i></i></span> 내 말 듣는 중 · KO';
        const prev = state.lastFinal;
        if (prev) {
          mainHtml = '<div class="p-main ' + sizeClass(prev.langText) + '">' + esc(prev.langText) + '</div>';
          subHtml = '<div class="p-sub">' + esc(prev.koText) + '</div>';
        } else {
          mainHtml = '<div class="p-main p-s p-ghost">…</div>';
          subHtml = '<div class="p-sub">한국어로 말하면 상대 언어로 번역됩니다</div>';
        }
        footL = '한국어 → ' + L.name + ' 번역 중';
      }
    } else if (p.mode === 'pending') {
      kicker = '<span class="p-wave"><i></i><i></i><i></i><i></i></span> 번역 중…';
      mainHtml = '<div class="p-main ' + sizeClass(p.langText) + '">' + esc(p.langText) + '</div>';
      subHtml = '<div class="p-sub">한국어로 바꾸는 중…</div>';
      footL = '무료 번역 · MyMemory';
    } else if (p.mode === 'final') {
      const res = p.res || {};
      kicker = p.kind === 'them' ? ('상대가 한 말 · ' + L.tag) : ('내 대답 · 번역 · ' + L.tag);
      mainHtml = '<div class="p-main ' + sizeClass(p.langText) + '">' + esc(p.langText) + '</div>';
      subHtml = '<div class="p-sub">' + esc(p.koText) + '</div>';
      footL = res.ok === false ? '번역 응답 없음' : ('⚡ ' + (res.ms != null ? res.ms : (res.elapsedMs || 0)) + 'ms · ' + (res.engine || '무료') + (res.cached ? ' · 캐시' : ''));
    } else {
      kicker = '상대방에게 보여 줄 문장이 여기에 크게 나와요';
      mainHtml = '<div class="p-main p-s p-idle-big">' + esc(L.idleBig) + '</div>';
      subHtml = '<div class="p-sub">' + esc(L.idleSub) + '</div>';
      footL = '말을 걸거나 🎬 데모를 눌러 보세요';
    }

    els.partnerBody.innerHTML = '<div class="p-kicker">' + kicker + '</div>' + mainHtml + subHtml;
    els.partnerFoot.innerHTML = '<span>' + esc(footL) + '</span><span>' + esc(footR) + '</span>';
    els.partnerStage.classList.toggle('listening', listening);
    els.rotBadge.hidden = !state.rotated;
    els.partnerSrcBadge.hidden = !(p.mode === 'final' && p.kind === 'me');
    els.partnerLangPill.textContent = L.tag;
  }

  function setPartnerFinal(kind, langText, koText, res) {
    state.lastFinal = { kind: kind, langText: langText, koText: koText };
    state.lastFinalRes = res || {};
    state.partner = { mode: 'final', kind: kind, langText: langText, koText: koText, res: res || {} };
    renderPartner();
  }

  /* ───────────────────────── 지연시간 배지 ───────────────────────── */
  function setLatency(stateName, ms) {
    els.latencyBadge.dataset.state = stateName;
    if (stateName === 'live') {
      els.latencyVal.textContent = '···';
      els.latencyBadge.title = '무료 번역 응답을 기다리는 중';
    } else if (typeof ms === 'number') {
      els.latencyVal.textContent = String(ms);
      els.latencyBadge.title = '마지막 번역 지연시간 ' + ms + 'ms';
    } else {
      els.latencyVal.textContent = '—';
    }
  }
  function updateLatencyFromRes(res) {
    if (!res) return;
    if (res.ok === false) {
      setLatency('error', res.elapsedMs);
    } else if (res.fallback) {
      setLatency('fallback', res.elapsedMs);
    } else {
      setLatency('ok', res.elapsedMs);
    }
  }

  /* ───────────────────────── 음성 출력 (되울림 방지) ───────────────────────── */
  function pauseMicForTTS() {
    ['them', 'me'].forEach(function (k) {
      if (recs[k] && recs[k].isRunning && recs[k].isRunning()) { try { recs[k].abort(); } catch (e) {} }
    });
    if (state.partner.mode === 'listening') {
      if (state.lastFinal) {
        state.partner = { mode: 'final', kind: state.lastFinal.kind, langText: state.lastFinal.langText, koText: state.lastFinal.koText, res: state.lastFinalRes || {} };
        renderPartner();
      } else {
        state.partner = { mode: 'idle' };
        renderPartner();
      }
    }
  }
  function resumeMicAfterTTS() {
    if (state.micOn && state.mode !== 'text' && !ttsPlaying) startRec(state.speaker, true);
  }
  async function speakSafe(text, lang, opts) {
    if (!text) return false;
    if (!E.supportsTTS()) {
      if (opts && opts.explicit) toast('이 브라우저는 음성 재생을 지원하지 않아요');
      return false;
    }
    const token = ++ttsToken;
    ttsPlaying = true;
    pauseMicForTTS();
    try {
      const ok = await E.speak(text, lang, opts);
      return ok;
    } finally {
      if (token === ttsToken) {
        ttsPlaying = false;
        resumeMicAfterTTS();
      }
    }
  }

  /* ───────────────────────── 음성 인식 ───────────────────────── */
  function ensureRec(spk) {
    const lang = spk === 'them' ? state.pair : 'ko';
    if (recs[spk] && recs[spk].__lang === lang) return recs[spk];
    const old = recs[spk];
    if (old) { try { old.abort(); } catch (e) {} recs[spk] = null; }
    const r = E.createRecognizer({
      lang: lang,
      onInterim: function (txt) { onRecInterim(spk, txt); },
      onFinal: function (txt) { onRecFinal(spk, txt); },
      onError: function (err) { onRecError(spk, err); },
      onEnd: function () { updateMicUI(); }
    });
    if (r) { r.__lang = lang; r.__spk = spk; }
    recs[spk] = r;
    return r;
  }
  function abortRec(spk) {
    if (recs[spk] && recs[spk].isRunning && recs[spk].isRunning()) { try { recs[spk].abort(); } catch (e) {} }
  }
  function startRec(spk, keepSilent) {
    if (!E.supportsRecognition()) { showGuide('unsupported'); return; }
    const r = ensureRec(spk);
    if (!r) { showGuide('unsupported'); return; }
    const other = spk === 'them' ? 'me' : 'them';
    abortRec(other);
    const ok = r.start();
    if (!ok && !keepSilent) toast('마이크를 시작하지 못했어요. 잠시 후 다시 눌러 주세요.');
    if (ok && spk === 'them') {
      state.partner = { mode: 'listening', listeningSpeaker: 'them', interim: '' };
      renderPartner();
    } else if (ok && spk === 'me') {
      state.partner = { mode: 'listening', listeningSpeaker: 'me', interim: '' };
      renderPartner();
    }
    updateMicUI();
  }
  function stopMic() {
    state.micOn = false;
    abortRec('them'); abortRec('me');
    if (state.partner.mode === 'listening') {
      if (state.lastFinal) {
        state.partner = { mode: 'final', kind: state.lastFinal.kind, langText: state.lastFinal.langText, koText: state.lastFinal.koText, res: state.lastFinalRes || {} };
      } else {
        state.partner = { mode: 'idle' };
      }
      renderPartner();
    }
    updateMicUI();
  }
  function onRecInterim(spk, txt) {
    if (ttsPlaying) return;
    if (spk === 'them') {
      state.partner = { mode: 'listening', listeningSpeaker: 'them', interim: txt };
      renderPartner();
    } else {
      state.partner = { mode: 'listening', listeningSpeaker: 'me', interim: txt };
      renderPartner();
    }
  }
  function onRecFinal(spk, txt) {
    if (!txt) return;
    if (spk === 'them') handleThem(txt, { source: 'mic' });
    else handleMe(txt, { source: 'mic' });
  }
  function onRecError(spk, err) {
    state.micOn = false;
    if (state.partner.mode === 'listening') {
      if (state.lastFinal) {
        state.partner = { mode: 'final', kind: state.lastFinal.kind, langText: state.lastFinal.langText, koText: state.lastFinal.koText, res: state.lastFinalRes || {} };
      } else {
        state.partner = { mode: 'idle' };
      }
      renderPartner();
    }
    updateMicUI();
    if (err === 'service-not-allowed' || err === 'not-allowed' || err === 'audio-capture' || err === 'language-not-supported') {
      showGuide(err);
    } else if (err === 'network') {
      showGuide('network');
    } else {
      showGuide('generic', err);
    }
  }
  function updateMicUI() {
    const L = LANGS[state.pair];
    const btn = els.micBtn;
    if (state.mode === 'text') {
      btn.dataset.state = 'disabled';
      btn.setAttribute('aria-pressed', 'false');
      els.micLabel.textContent = '🎤 텍스트만 모드';
      return;
    }
    const on = state.micOn;
    btn.dataset.state = on ? 'on' : 'idle';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) {
      els.micLabel.textContent = '듣는 중… ' + (state.speaker === 'them' ? L.tag : 'KO') + ' · 탭해서 멈춤';
    } else {
      els.micLabel.textContent = state.speaker === 'them' ? ('🎤 ' + L.tag + ' 듣기 시작') : '🎤 내 말(KO) 듣기';
    }
  }
  function updatePlaceholder() {
    const L = LANGS[state.pair];
    if (state.mode === 'listen' || state.speaker === 'them') {
      els.textInput.placeholder = '상대(' + L.tag + ') 말 직접 입력 · 키보드 받아쓰기 가능';
    } else {
      els.textInput.placeholder = '내가 할 말(한국어) 직접 입력 · 키보드 받아쓰기 가능';
    }
  }
  function updateSpkSeg() {
    els.spkSeg.querySelectorAll('button').forEach(function (b) {
      const spk = b.dataset.spk;
      const on = spk === state.speaker;
      b.classList.toggle('on', on);
      const lock = state.mode === 'listen' && spk === 'me';
      b.disabled = lock;
      b.style.opacity = lock ? '.4' : '';
    });
    els.spkThemLang.textContent = LANGS[state.pair].tag;
  }
  function setSpeaker(spk, silent) {
    if (state.mode === 'listen') spk = 'them';
    const changed = state.speaker !== spk;
    state.speaker = spk;
    updateSpkSeg();
    updateMicUI();
    updatePlaceholder();
    if (changed && state.micOn && state.mode !== 'text' && !ttsPlaying) {
      abortRec(spk === 'them' ? 'me' : 'them');
      startRec(spk, silent);
      if (spk === 'them') { state.partner = { mode: 'listening', listeningSpeaker: 'them', interim: '' }; renderPartner(); }
      else { state.partner = { mode: 'listening', listeningSpeaker: 'me', interim: '' }; renderPartner(); }
    }
  }

  /* ───────────────────────── 안내 카드 (iPhone Safari 대응) ───────────────────────── */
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
    let title = '음성 인식을 사용할 수 없어요';
    let body = '';
    let acts = '<button type="button" class="guide-btn" data-guide-act="focus">⌨️ 직접 입력으로 계속</button><button type="button" class="guide-btn" data-guide-act="retry">🎤 다시 시도</button>';

    if (type === 'service-not-allowed') {
      title = 'iPhone 받아쓰기(음성 인식)가 꺼져 있어요';
      body = '<b>iPhone 설정 → 일반 → 키보드 → 받아쓰기 활성화 ON</b><br><b>설정 → 개인정보 보호 및 보안 → 음성 인식 → Safari ON</b><br>마이크 권한도 허용되어 있는지 확인해 주세요. 아래 입력창에 직접 입력하거나 키보드 받아쓰기로 바로 이어서 사용할 수 있어요.';
    } else if (type === 'not-allowed') {
      title = '마이크 권한이 막혀 있어요';
      body = '주소창의 메뉴(AA/자물쇠)에서 <b>마이크 허용</b>으로 바꿔 주세요.<br><b>iPhone 설정 → 개인정보 보호 및 보안 → 마이크 → Safari ON</b><br>권한을 켠 뒤 다시 시도하거나 직접 입력으로 계속하세요.';
    } else if (type === 'unsupported') {
      title = '이 브라우저에서는 음성 인식이 지원되지 않아요';
      body = 'iPhone Safari(iOS 14.5 이상)나 Chrome·Edge에서 음성 인식을 쓸 수 있어요. 아래 <b>직접 입력(키보드 받아쓰기)</b> 또는 🎬 데모로 바로 체험할 수 있어요.';
      acts = '<button type="button" class="guide-btn" data-guide-act="focus">⌨️ 직접 입력으로 계속</button><button type="button" class="guide-btn" data-guide-act="demo">🎬 데모 켜기</button>';
    } else if (type === 'audio-capture') {
      title = '마이크를 찾을 수 없어요';
      body = '다른 앱이 마이크를 쓰고 있거나 마이크가 연결되어 있지 않을 수 있어요. 잠시 후 다시 시도하거나 직접 입력하세요.';
    } else if (type === 'language-not-supported') {
      title = '이 언어의 음성 인식을 지원하지 않아요';
      body = 'KO ↔ EN으로 바꿔 보거나 직접 입력으로 계속해 주세요.';
      acts = '<button type="button" class="guide-btn" data-guide-act="focus">⌨️ 직접 입력으로 계속</button>';
    } else if (type === 'network') {
      title = '음성 인식 서버에 연결하지 못했어요';
      body = '인터넷 연결을 확인한 뒤 다시 시도해 주세요. 직접 입력으로도 이어서 사용할 수 있어요.';
    } else {
      title = '음성 인식 중 문제가 생겼어요';
      body = '다시 시도하거나 직접 입력으로 계속해 주세요.' + (detail ? ' (' + esc(detail) + ')' : '');
    }
    g.innerHTML = '<div class="guide-title">🎙️ ' + title + '</div><div class="guide-body">' + body + '</div><div class="guide-actions">' + acts + '</div>';
    els.guideSlot.appendChild(g);
  }

  /* ───────────────────────── 말풍선 / 기록 ───────────────────────── */
  function buildTurnEl(t, animate) {
    const d = document.createElement('div');
    d.className = 'turn ' + (t.who === 'me' ? 'me' : 'them') + (t.ok === false ? ' fail' : '');
    if (!animate) d.style.animation = 'none';
    const pair = (t.pair || state.pair).toUpperCase();
    let msHtml;
    if (t.who === 'me' && t.source === 'suggestion') {
      msHtml = '<span class="turn-ms">💡 제안 문장</span>';
    } else {
      const cls = t.ok === false ? 'err' : (t.fallback ? 'fb' : 'ok');
      msHtml = '<span class="turn-ms ' + cls + '">⚡ ' + (t.ms || 0) + 'ms · ' + esc(t.engine || '무료') + (t.cached ? ' · 캐시' : '') + '</span>';
    }
    if (t.who === 'them') {
      const koLine = t.ok === false ? '번역 서버 응답이 없어 원문만 표시했어요' : t.tr;
      d.innerHTML =
        '<div class="turn-meta"><span class="turn-who">상대 · ' + pair + '</span>' + msHtml + '<span class="turn-time">' + fmtTime(t.t) + '</span></div>' +
        '<div class="turn-ko">' + esc(koLine) + '</div>' +
        '<div class="turn-src">' + esc(t.src) + '</div>';
    } else {
      const trLine = t.ok === false ? '번역 실패 — 원문 표시' : t.tr;
      d.innerHTML =
        '<div class="turn-meta"><span class="turn-who">나 · KO → ' + pair + '</span>' + msHtml + '<span class="turn-time">' + fmtTime(t.t) + '</span></div>' +
        '<div class="turn-orig">' + esc(t.src) + '</div>' +
        '<div class="turn-tr">' + esc(trLine) + '</div>';
    }
    return d;
  }
  function addTurn(t) {
    state.history.push(t);
    if (state.history.length > MAX_HIST) state.history = state.history.slice(-MAX_HIST);
    saveHistory();
    els.feed.appendChild(buildTurnEl(t, true));
    scrollFeed();
  }

  /* ───────────────────────── 상대 발화 처리 ───────────────────────── */
  async function handleThem(text, meta) {
    const src = String(text || '').trim();
    if (!src) return;
    meta = meta || {};
    if (meta.source !== 'demo') stopDemo();
    state.partner = { mode: 'pending', langText: src };
    renderPartner();
    setLatency('live');
    const from = state.pair;
    let res = await E.translate(src, from, 'ko', { skipCache: meta.source === 'demo' });
    if (!res.ok && meta.fallbackKo) {
      res = { ok: true, text: meta.fallbackKo, elapsedMs: res.elapsedMs, engine: '내장 폴백', fallback: true };
    }
    updateLatencyFromRes(res);
    res.ms = res.elapsedMs;
    const ok = res.ok;
    const koText = ok ? res.text : '';
    setPartnerFinal('them', src, ok ? koText : src, res);
    addTurn({
      who: 'them', src: src, tr: koText, ok: ok, ms: res.elapsedMs, engine: res.engine,
      cached: !!res.cached, fallback: !!res.fallback, source: meta.source || 'text', pair: from, t: new Date()
    });
    const cat = P.classify(src + ' ' + (koText || ''));
    renderSuggestions(cat, true);
    if (state.ttsAuto && ok) speakSafe(koText, 'ko');

    if (meta.source === 'demo' && demo.active && demo.token === meta.demoToken) {
      const sc = meta.scenario;
      if (meta.demoIndex < meta.total - 1) {
        demo.step = meta.demoIndex;
        clearTimeout(demo.timer);
        demo.timer = setTimeout(function () { runDemoStep(sc, meta.demoIndex + 1, meta.demoToken); }, 1500);
      } else {
        demo.step = meta.demoIndex;
        clearTimeout(demo.timer);
        demo.timer = setTimeout(function () { finishDemo(sc); }, 1400);
      }
    }
  }

  /* ───────────────────────── 내 발화 처리 ───────────────────────── */
  async function handleMe(text, meta) {
    const ko = String(text || '').trim();
    if (!ko) return;
    meta = meta || {};
    if (!(meta.source === 'suggestion' && demo.active)) stopDemo();
    let tr, ms = 0, engine = '제안 문장', ok = true, cached = false, fallback = false;
    if (meta.preset) {
      tr = meta.preset.text;
    } else {
      setLatency('live');
      const res = await E.translate(ko, 'ko', state.pair, {});
      ms = res.elapsedMs; engine = res.engine; ok = res.ok; cached = !!res.cached; fallback = !!res.fallback;
      updateLatencyFromRes(res);
      tr = ok ? res.text : ko;
    }
    setPartnerFinal('me', tr, ko, { ok: ok, ms: ms, engine: engine, cached: cached, fallback: fallback });
    addTurn({
      who: 'me', src: ko, tr: tr, ok: ok, ms: ms, engine: engine, cached: cached, fallback: fallback,
      source: meta.source || (meta.preset ? 'suggestion' : 'text'), pair: state.pair, t: new Date()
    });
    if (ok && state.ttsAuto) speakSafe(tr, state.pair);
    if (state.mode === 'talk') {
      setSpeaker('them', true);
    }
    if (meta.source === 'suggestion' && demo.active) advanceDemo();
  }

  function handleTyped(v) {
    const text = String(v || '').trim();
    if (!text) return;
    hideGuide();
    if (state.mode === 'listen') state.speaker = 'them';
    if (state.speaker === 'them') handleThem(text, { source: 'text' });
    else handleMe(text, { source: 'text' });
  }

  /* ───────────────────────── 하단 💡 바로 말해보기 ───────────────────────── */
  function renderSuggestions(catId, animate) {
    const cat = P.getCategory(catId);
    state.category = cat.id;
    const list = P.getSuggestions(cat.id, state.pair);
    state.currentSuggestions = list;
    state.cardIndex = 0;
    els.catChip.textContent = cat.emoji + ' ' + cat.label;
    els.cards.innerHTML = list.map(function (s, i) {
      return '<article class="s-card" data-idx="' + i + '">' +
        '<span class="s-num">' + (i + 1) + '</span>' +
        '<div class="s-text">' + esc(s.text) + '</div>' +
        '<div class="s-meaning">' + esc(s.ko) + '</div>' +
        '<div class="s-pron">🔤 ' + esc(s.pron) + '</div>' +
        '<div class="s-spacer"></div>' +
        '<div class="s-actions">' +
          '<button type="button" class="s-btn s-say" data-act="say" data-idx="' + i + '">🔊 미리 듣기</button>' +
          '<button type="button" class="s-btn s-send" data-act="send" data-idx="' + i + '">📤 크게 띄우기</button>' +
        '</div>' +
      '</article>';
    }).join('');
    els.cards.querySelectorAll('.s-card').forEach(function (c, i) {
      if (!animate) { c.style.animation = 'none'; }
    });
    els.dots.innerHTML = list.map(function (_, i) { return '<i' + (i === 0 ? ' class="on"' : '') + '></i>'; }).join('');
    els.cardCount.textContent = '1 / ' + list.length;
    els.cards.scrollLeft = 0;
    requestAnimationFrame(fitCards);
  }
  function fitCards() {
    els.cards.querySelectorAll('.s-card').forEach(function (card) {
      const t = card.querySelector('.s-text');
      const m = card.querySelector('.s-meaning');
      const p = card.querySelector('.s-pron');
      if (!t) return;
      t.style.fontSize = ''; m.style.fontSize = ''; p.style.fontSize = '';
      let fs = parseFloat(getComputedStyle(t).fontSize);
      let ms = parseFloat(getComputedStyle(m).fontSize);
      let ps = parseFloat(getComputedStyle(p).fontSize);
      let guard = 0;
      while (card.scrollHeight > card.clientHeight + 1 && guard < 16 && fs > 11.5) {
        fs = Math.max(11.5, fs - 0.7);
        ms = Math.max(9.5, ms - 0.35);
        ps = Math.max(9, ps - 0.3);
        t.style.fontSize = fs + 'px';
        m.style.fontSize = ms + 'px';
        p.style.fontSize = ps + 'px';
        guard++;
      }
    });
  }
  function onCardsScroll() {
    const card = els.cards.querySelector('.s-card');
    if (!card) return;
    const step = card.offsetWidth + 8;
    const idx = Math.max(0, Math.min(state.currentSuggestions.length - 1, Math.round(els.cards.scrollLeft / step)));
    if (idx !== state.cardIndex) {
      state.cardIndex = idx;
      els.cardCount.textContent = (idx + 1) + ' / ' + state.currentSuggestions.length;
      els.dots.querySelectorAll('i').forEach(function (d, i) { d.classList.toggle('on', i === idx); });
    }
  }
  async function onCardsClick(ev) {
    const btn = ev.target.closest('button[data-act]');
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const s = state.currentSuggestions[idx];
    if (!s) return;
    const act = btn.dataset.act;
    vibe(8);
    if (act === 'say') {
      btn.classList.add('speaking');
      const original = btn.innerHTML;
      btn.textContent = '🔊 재생 중…';
      await speakSafe(s.text, state.pair, { explicit: true });
      btn.classList.remove('speaking');
      btn.innerHTML = original;
      return;
    }
    if (act === 'send') {
      hideGuide();
      const card = els.cards.querySelector('.s-card[data-idx="' + idx + '"]');
      if (card) card.classList.add('use');
      toast('상대 화면에 크게 띄웠어요');
      handleMe(s.ko, { preset: { text: s.text, ko: s.ko }, source: 'suggestion' });
    }
  }

  /* ───────────────────────── 데모 시나리오 ───────────────────────── */
  function getScenario(id) {
    return P.SCENARIOS.find(function (s) { return s.id === id; }) || null;
  }
  function chunkForStream(text) {
    const tokens = String(text).match(/\S+\s*/g) || [text];
    const out = [];
    let cur = '';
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
    demo.active = false;
    demo.id = null;
    demo.step = 0;
    demo.token = demo.token + 1;
    updateDemoButtons();
  }
  function startDemo(id) {
    const sc = getScenario(id);
    if (!sc) return;
    stopDemo();
    stopMic();
    closeAllModals();
    hideGuide();
    const token = demo.token + 1;
    demo = { active: true, id: id, step: 0, token: token, timer: null };
    updateDemoButtons();
    addFeedNote('🎬 데모 시작 · ' + sc.emoji + ' ' + sc.name + ' — 상대방 대사가 자동으로 흘러옵니다');
    demo.timer = setTimeout(function () { runDemoStep(sc, 0, token); }, 420);
  }
  async function runDemoStep(sc, i, token) {
    if (!demo.active || demo.token !== token) return;
    if (i >= sc.steps.length) { finishDemo(sc); return; }
    demo.step = i;
    const step = sc.steps[i];
    const text = state.pair === 'ja' ? step.ja : step.en;
    state.partner = { mode: 'listening', listeningSpeaker: 'them', interim: '' };
    renderPartner();
    const chunks = chunkForStream(text);
    for (let c = 0; c < chunks.length; c++) {
      if (!demo.active || demo.token !== token) return;
      state.partner.interim += chunks[c];
      renderPartner();
      await sleep(80 + Math.min(70, chunks[c].length * 4));
    }
    if (!demo.active || demo.token !== token) return;
    await handleThem(text, { source: 'demo', fallbackKo: step.ko, demoToken: token, demoIndex: i, scenario: sc, total: sc.steps.length });
  }
  function advanceDemo() {
    if (!demo.active) return;
    if (demo.timer) { clearTimeout(demo.timer); demo.timer = null; }
    const sc = getScenario(demo.id);
    if (!sc) { stopDemo(); return; }
    const next = demo.step + 1;
    const token = demo.token;
    if (next >= sc.steps.length) { finishDemo(sc); return; }
    demo.timer = setTimeout(function () { runDemoStep(sc, next, token); }, 560);
  }
  function finishDemo(sc) {
    if (demo.timer) { clearTimeout(demo.timer); demo.timer = null; }
    if (!demo.active) return;
    demo.active = false;
    demo.token = demo.token + 1;
    updateDemoButtons();
    addFeedNote('✅ 데모 완료 · ' + sc.emoji + ' ' + sc.name + ' — 아래 💡 추천 문장을 눌러 바로 이어서 말해보세요');
    toast('데모 완료 — 추천 문장으로 바로 말해볼 수 있어요');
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
  function renderEngineUI() {
    const free = E.engines.free;
    const all = [free].concat(E.slots);
    els.engineCards.innerHTML = all.map(function (e) {
      const active = e.slot === 'active';
      return '<div class="eng-card ' + (active ? 'active' : 'soon') + '">' +
        '<div class="eng-top"><span class="eng-name">' + esc(e.name) + '</span>' +
        '<span class="eng-tag">' + esc(e.tag) + '</span>' +
        '<span class="eng-price">' + esc(e.price) + '</span></div>' +
        '<div class="eng-sum">' + esc(e.summary) + '</div>' +
        '<div class="eng-note">' + esc(e.note) + '</div>' +
      '</div>';
    }).join('');
    els.engineList.innerHTML = all.map(function (e) {
      const rowCls = e.slot === 'active' ? 'active' : 'soon';
      return '<li class="eng-row ' + rowCls + '"><i class="eng-dot"></i><span>' + esc(e.name) + '</span>' +
        '<span class="er-tag">' + esc(e.tag) + '</span></li>';
    }).join('');
  }
  function setToggleUI() {
    els.rotBtn.setAttribute('aria-pressed', state.rotated ? 'true' : 'false');
    els.ttsBtn.setAttribute('aria-pressed', state.ttsAuto ? 'true' : 'false');
    els.ttsBtn.textContent = state.ttsAuto ? '🔊 자동' : '🔇 끔';
    els.optRotate.setAttribute('aria-pressed', state.rotated ? 'true' : 'false');
    els.optTts.setAttribute('aria-pressed', state.ttsAuto ? 'true' : 'false');
    els.optPron.setAttribute('aria-pressed', state.pron ? 'true' : 'false');
    els.pronBtn.setAttribute('aria-pressed', state.pron ? 'true' : 'false');
    els.pronBtn.textContent = state.pron ? '발음 ON' : '발음 OFF';
    els.tray.classList.toggle('no-pron', !state.pron);
  }
  function setRotated(on) {
    state.rotated = !!on;
    els.partnerStage.dataset.rot = state.rotated ? 'on' : 'off';
    els.rotBadge.hidden = !state.rotated;
    setToggleUI();
    savePrefs();
  }
  function setTtsAuto(on) {
    state.ttsAuto = !!on;
    if (!state.ttsAuto && E.supportsTTS()) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    setToggleUI();
    savePrefs();
  }
  function setPron(on) {
    state.pron = !!on;
    setToggleUI();
    savePrefs();
    requestAnimationFrame(fitCards);
  }
  function setMode(mode) {
    state.mode = mode;
    els.modeSeg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === mode); });
    if (mode === 'text') stopMic();
    if (mode === 'listen' && state.speaker !== 'them') setSpeaker('them');
    updateSpkSeg();
    updateMicUI();
    updatePlaceholder();
    savePrefs();
  }
  function setPair(pair) {
    if (pair !== 'en' && pair !== 'ja') return;
    if (state.pair === pair) return;
    stopDemo();
    stopMic();
    recs.them = null; recs.me = null;
    state.pair = pair;
    const L = LANGS[pair];
    els.pairLang.textContent = L.tag;
    els.spkThemLang.textContent = L.tag;
    els.partnerLangPill.textContent = L.tag;
    setSpeaker(state.mode === 'listen' ? 'them' : state.speaker);
    renderPartner();
    renderSuggestions(state.category, false);
    updateMicUI();
    updatePlaceholder();
    savePrefs();
    toast('언어 쌍: 한국어 ⇄ ' + L.name);
  }

  /* ───────────────────────── 대화 기록 모달 ───────────────────────── */
  function renderHistoryModal() {
    const h = state.history;
    const measured = h.filter(function (t) { return typeof t.ms === 'number' && t.ms > 0 && !(t.who === 'me' && t.source === 'suggestion'); });
    const avg = measured.length ? Math.round(measured.reduce(function (a, t) { return a + t.ms; }, 0) / measured.length) : null;
    const fast = measured.length ? Math.min.apply(null, measured.map(function (t) { return t.ms; })) : null;
    els.statTurns.textContent = String(h.length);
    els.statAvg.textContent = avg == null ? '—' : String(avg);
    els.statFast.textContent = fast == null ? '—' : String(fast);
    if (!h.length) {
      els.histList.innerHTML = '<div class="hist-empty">아직 대화 기록이 없어요.<br>🎬 데모나 직접 입력으로 대화를 시작하면 여기에 쌓이고, <b>요약 카드 PNG</b>로 저장할 수 있어요.</div>';
    } else {
      els.histList.innerHTML = h.slice().reverse().map(function (t) {
        const pair = (t.pair || 'en').toUpperCase();
        const isMe = t.who === 'me';
        const ms = isMe && t.source === 'suggestion' ? '💡 제안 문장' : '⚡ ' + (t.ms || 0) + 'ms · ' + esc(t.engine || '무료');
        const main = isMe ? t.src : (t.ok === false ? t.src : t.tr);
        const sub = isMe ? t.tr : t.src;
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
      const pair = (t.pair || 'en').toUpperCase();
      const ms = (t.who === 'me' && t.source === 'suggestion') ? '제안' : (t.ms || 0) + 'ms';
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
    state.history = [];
    saveHistory();
    els.feed.innerHTML = '';
    renderHistoryModal();
    renderSuggestions(state.category, false);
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
    const pushChar = function (chunk) {
      if (ctx.measureText(cur + chunk).width <= maxW || !cur) { cur += chunk; return true; }
      lines.push(cur.trim()); cur = chunk.trimStart(); return lines.length < maxLines;
    };
    for (let i = 0; i < words.length; i++) {
      const w = words[i] + (i < words.length - 1 ? ' ' : '');
      if (ctx.measureText(cur + w).width <= maxW) {
        cur += w;
      } else if (isCJK) {
        // 한글/일본어는 글자 단위로 줄바꿈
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
    if (lines.length === maxLines) {
      // 마지막 줄에 남은 단어가 있으면 말줄임 대신 잘라서 다음 항목은 생략 표시
    }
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
    const measured = state.history.filter(function (t) { return typeof t.ms === 'number' && t.ms > 0 && !(t.who === 'me' && t.source === 'suggestion'); });
    const avg = measured.length ? Math.round(measured.reduce(function (a, t) { return a + t.ms; }, 0) / measured.length) : null;
    const fast = measured.length ? Math.min.apply(null, measured.map(function (t) { return t.ms; })) : null;

    const measure = document.createElement('canvas').getContext('2d');
    const items = [];
    turns.forEach(function (t) {
      const isMe = t.who === 'me';
      const main = isMe ? t.tr : (t.ok === false ? t.src : t.tr);
      const sub = isMe ? t.src : t.src;
      const label = isMe ? ('나 · KO→' + pair) : ('상대 · ' + pair);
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

    // 배경
    let g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0B1222'); g.addColorStop(0.5, '#090D17'); g.addColorStop(1, '#07090E');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const glow = ctx.createRadialGradient(W * 0.12, 0, 10, W * 0.12, 0, 320);
    glow.addColorStop(0, 'rgba(110,168,255,.24)'); glow.addColorStop(1, 'rgba(110,168,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, 360);

    // 헤더
    let y = PAD + 6;
    ctx.textBaseline = 'alphabetic';
    ctx.font = '800 11px Pretendard'; ctx.fillStyle = '#7F93B5';
    ctx.fillText('T R A V E L   L I V E   T R A N S L A T O R', PAD, y + 10);
    // 무료 pill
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
    const dateStr = now.getFullYear() + '.' + (now.getMonth() + 1 < 10 ? '0' : '') + (now.getMonth() + 1) + '.' + (now.getDate() < 10 ? '0' : '') + now.getDate() + ' (' + days[now.getDay()] + ')  ' + fmtTime(now).slice(0, 5);
    ctx.font = '600 13.5px Pretendard'; ctx.fillStyle = '#8B96AA';
    ctx.fillText('KO ⇄ ' + pair + '  ·  ' + dateStr + '  ·  무료 모드', PAD, y);

    // 통계 박스 3개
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

    // 목록 제목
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
      ctx.fillText('아직 대화 기록이 없어요 — 데모나 직접 입력으로 문장을 쌓아 보세요.', PAD + 16, y + 37);
      y += emptyH;
    } else {
      items.forEach(function (it, idx) {
        const h = it.height;
        rr(ctx, PAD, y, MAXW, h, 16);
        ctx.fillStyle = it.isMe ? 'rgba(110,168,255,.12)' : 'rgba(255,255,255,.045)'; ctx.fill();
        ctx.strokeStyle = it.isMe ? 'rgba(110,168,255,.30)' : 'rgba(255,255,255,.08)'; ctx.lineWidth = 1; ctx.stroke();
        // 번호 원
        ctx.beginPath(); ctx.arc(PAD + 22, y + 22, 10, 0, Math.PI * 2);
        ctx.fillStyle = it.isMe ? '#6EA8FF' : 'rgba(255,255,255,.14)'; ctx.fill();
        ctx.font = '800 11px Pretendard'; ctx.fillStyle = it.isMe ? '#0B1020' : '#C6CEDD';
        ctx.textAlign = 'center'; ctx.fillText(String(idx + 1), PAD + 22, y + 26); ctx.textAlign = 'left';
        // 라벨
        ctx.font = '700 11px Pretendard'; ctx.fillStyle = it.isMe ? '#BBD6FF' : '#9FC0F5';
        let label = it.label;
        if (it.isMe && it.source === 'suggestion') label += ' · 제안 문장 사용';
        ctx.fillText(label, PAD + 40, y + 19);
        // 본문
        let ty = y + 42;
        ctx.font = '800 19px Pretendard'; ctx.fillStyle = '#FFFFFF';
        it.mainLines.forEach(function (ln) { ctx.fillText(ln, PAD + 40, ty); ty += 26; });
        ty += 2;
        ctx.font = '600 14px Pretendard'; ctx.fillStyle = '#93A3BA';
        it.subLines.forEach(function (ln) { ctx.fillText(ln, PAD + 40, ty); ty += 20; });
        y += h + 8;
      });
    }

    // 푸터
    y += 8;
    ctx.strokeStyle = 'rgba(255,255,255,.09)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
    y += 24;
    ctx.font = '700 11.5px Pretendard'; ctx.fillStyle = '#8B96AA';
    ctx.fillText('Rocket Office · 무료 실시간 여행 통역 v1', PAD, y);
    ctx.font = '600 11px Pretendard'; ctx.fillStyle = '#5E6879';
    ctx.fillText('개인정보 0건 · Web Speech + MyMemory + 내장 폴백', PAD, y + 18);
    const stamp = 'tlt.app · v1';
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

  /* ───────────────────────── 평평하게 눕힌 자동 감지 (버튼 최소) ───────────────────────── */
  function maybeShowFlatHint() {
    if (flatHinted || state.rotated) return;
    if ($('flatHint')) return;
    flatHinted = true;
    const g = document.createElement('div');
    g.className = 'guide flat-hint';
    g.id = 'flatHint';
    g.innerHTML = '<div class="guide-title">📱 폰을 눕힌 것 같아요</div>' +
      '<div class="guide-body">상대방이 똑바로 읽을 수 있게 상대 화면을 180° 돌릴까요?</div>' +
      '<div class="guide-actions"><button type="button" class="guide-btn" data-flat-act="on">↻ 180° 회전 켜기</button>' +
      '<button type="button" class="guide-btn" data-flat-act="no">괜찮아요</button></div>';
    g.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-flat-act]');
      if (!b) return;
      if (b.dataset.flatAct === 'on') { setRotated(true); toast('상대 화면을 180° 회전했어요'); }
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

  /* ───────────────────────── 데모 버튼 렌더 ───────────────────────── */
  function renderDemoButtons() {
    const make = function (sc, idx) {
      const wide = P.SCENARIOS.length % 2 === 1 && idx === P.SCENARIOS.length - 1 ? ' wide' : '';
      return '<button type="button" class="demo-item' + wide + '" data-demo="' + sc.id + '" style="--accent:' + sc.accent + '">' +
        '<span class="d-emoji">' + sc.emoji + '</span>' +
        '<span class="d-txt"><span class="d-name">' + esc(sc.name) + '</span><span class="d-desc">' + esc(sc.desc) + '</span></span>' +
      '</button>';
    };
    els.demoGrid.innerHTML = P.SCENARIOS.map(make).join('');
    els.demoGridMobile.innerHTML = P.SCENARIOS.map(make).join('');
    document.querySelectorAll('.demo-grid').forEach(function (grid) {
      grid.addEventListener('click', function (ev) {
        const b = ev.target.closest('[data-demo]');
        if (!b) return;
        vibe(10);
        startDemo(b.dataset.demo);
      });
    });
  }

  /* ───────────────────────── 이벤트 바인딩 ───────────────────────── */
  function bind() {
    // 독
    els.pairBtn.addEventListener('click', function () { vibe(8); setPair(state.pair === 'en' ? 'ja' : 'en'); });
    els.rotBtn.addEventListener('click', function () { vibe(8); setRotated(!state.rotated); });
    els.ttsBtn.addEventListener('click', function () { vibe(8); setTtsAuto(!state.ttsAuto); });
    els.modeSeg.addEventListener('click', function (ev) {
      const b = ev.target.closest('button[data-mode]');
      if (!b) return;
      vibe(8);
      setMode(b.dataset.mode);
    });
    els.demoBtn.addEventListener('click', function () { vibe(8); openModal('demoModal'); });
    els.settingsBtn.addEventListener('click', function () { openModal('settingsModal'); });
    els.historyBtn.addEventListener('click', function () { renderHistoryModal(); openModal('historyModal'); });

    // 마이크 / 화자
    els.spkSeg.addEventListener('click', function (ev) {
      const b = ev.target.closest('button[data-spk]');
      if (!b || b.disabled) return;
      vibe(8);
      setSpeaker(b.dataset.spk);
    });
    els.micBtn.addEventListener('click', function () {
      vibe(8);
      if (state.mode === 'text') { toast('텍스트만 모드예요 — 대화 모드로 바꾸면 마이크를 쓸 수 있어요'); return; }
      if (state.micOn) { stopMic(); return; }
      stopDemo();
      hideGuide();
      state.micOn = true;
      startRec(state.speaker);
    });

    // 직접 입력
    els.inputForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      const v = els.textInput.value;
      if (!v.trim()) return;
      els.textInput.value = '';
      handleTyped(v);
    });
    els.textInput.addEventListener('focus', function () { els.textInput.scrollIntoView({ block: 'nearest' }); });

    // 안내 카드 액션
    els.guideSlot.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-guide-act]');
      if (!b) return;
      const act = b.dataset.guideAct;
      hideGuide();
      if (act === 'focus') { els.textInput.focus(); }
      else if (act === 'retry') {
        if (state.mode === 'text') setMode('talk');
        if (!E.supportsRecognition()) { showGuide('unsupported'); return; }
        state.micOn = true; startRec(state.speaker);
      } else if (act === 'demo') { openModal('demoModal'); }
    });

    // 추천 카드
    els.cards.addEventListener('click', onCardsClick);
    els.cards.addEventListener('scroll', onCardsScroll, { passive: true });
    els.pronBtn.addEventListener('click', function () { vibe(6); setPron(!state.pron); });

    // 모달 닫기
    document.querySelectorAll('.modal').forEach(function (m) {
      m.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-close]')) m.hidden = true;
      });
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeAllModals();
    });

    // 설정 옵션
    els.optRotate.addEventListener('click', function () { vibe(8); setRotated(!state.rotated); });
    els.optTts.addEventListener('click', function () { vibe(8); setTtsAuto(!state.ttsAuto); });
    els.optPron.addEventListener('click', function () { vibe(8); setPron(!state.pron); });

    // 기록 모달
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

    window.addEventListener('resize', function () { requestAnimationFrame(fitCards); });
    window.addEventListener('orientationchange', function () { setTimeout(fitCards, 250); });
  }

  /* ───────────────────────── 초기화 ───────────────────────── */
  function init() {
    [
      'toast', 'partnerStage', 'partnerInner', 'partnerBody', 'partnerFoot', 'partnerLangPill', 'partnerSrcBadge', 'rotBadge',
      'latencyBadge', 'latencyVal', 'pairBtn', 'pairLang', 'rotBtn', 'ttsBtn', 'modeSeg', 'demoBtn', 'settingsBtn', 'historyBtn',
      'spkSeg', 'spkThemLang', 'micBtn', 'micLabel', 'guideSlot', 'feed', 'inputForm', 'textInput', 'sendBtn', 'tray', 'catChip', 'pronBtn', 'cards', 'cardCount', 'dots',
      'demoGrid', 'demoGridMobile', 'engineCards', 'engineList', 'optRotate', 'optTts', 'optPron',
      'settingsModal', 'historyModal', 'demoModal', 'histStats', 'statTurns', 'statAvg', 'statFast', 'histList',
      'cardPreviewWrap', 'cardPreview', 'histClearBtn', 'histCopyBtn', 'histPngBtn'
    ].forEach(function (id) { els[id] = $(id); });

    loadPrefs();

    renderDemoButtons();
    renderEngineUI();
    bind();

    els.pairLang.textContent = LANGS[state.pair].tag;
    els.spkThemLang.textContent = LANGS[state.pair].tag;
    els.partnerStage.dataset.rot = state.rotated ? 'on' : 'off';
    els.modeSeg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === state.mode); });
    state.speaker = 'them';
    state.micOn = false;
    state.partner = { mode: 'idle' };
    setToggleUI();
    updateSpkSeg();
    updateMicUI();
    updatePlaceholder();
    renderPartner();
    renderSuggestions(state.category, false);

    // 복원된 기록을 피드에 표시 (최근 12개)
    state.history.slice(-12).forEach(function (t) {
      els.feed.appendChild(buildTurnEl(t, false));
    });
    if (!state.history.length) {
      addFeedNote('👋 🎤 마이크로 말을 걸거나 🎬 데모 시나리오를 눌러 보세요 — 상대방 말에 맞춰 하단에 다음 대답 문장이 제안됩니다.');
    }
    scrollFeed();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { requestAnimationFrame(fitCards); }).catch(function () {});
    }
    initOrientationWatch();

    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
