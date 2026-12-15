(() => {
  const STORAGE_KEY = 'santa_call_settings_v3';
  const state = {
    childName: '민준이', childAge: 4, praise: '밥 잘 먹기, 양치 잘하기', gift: '변신 로봇',
    delaySec: 5, stealthWait: true,
    provider: 'demo', geminiMode: 'realtime', geminiApiKey: '', liveModel: 'gemini-4-live', voiceName: 'Algenib',
    openaiMode: 'standard', openaiApiKey: '', openaiRealtimeModel: 'gpt-realtime-2.1-mini', openaiChatModel: 'gpt-4o-mini',
    openaiVoice: 'ash', useOpenAiTts: true,
    ttsVoiceUri: '', ttsPitch: 0.62, ttsRate: 0.86,
    isMuted: false, isSpeakerOn: true, showCaptions: true, callActive: false, callStartTs: 0,
    timerInterval: null, isWaiting: false, waitTargetTs: 0, waitInterval: null, lockClockInterval: null, wakeLock: null,
    audioCtx: null, playbackGain: null, ringInterval: null, ringActive: false, vibrateInterval: null,
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    setupScreen: $('setupScreen'), incomingScreen: $('incomingScreen'), activeCallScreen: $('activeCallScreen'),
    waitingOverlay: $('waitingOverlay'), waitingCountText: $('waitingCountText'),
    stealthLockOverlay: $('stealthLockOverlay'), lockDateText: $('lockDateText'), lockTimeText: $('lockTimeText'),
    stealthCancelBtn: $('stealthCancelBtn'), stealthWaitCheckbox: $('stealthWaitCheckbox'),
    childNameInput: $('childNameInput'), praiseInput: $('praiseInput'), giftInput: $('giftInput'),
    ageSelector: $('ageSelector'), delaySelector: $('delaySelector'), reserveCallBtn: $('reserveCallBtn'), cancelWaitBtn: $('cancelWaitBtn'),
    apiStatusBanner: $('apiStatusBanner'), apiBannerMsg: $('apiBannerMsg'), bannerConfigBtn: $('bannerConfigBtn'), modeBadgeText: $('modeBadgeText'),
    acceptCallBtn: $('acceptCallBtn'), declineCallBtn: $('declineCallBtn'),
    callTimer: $('callTimer'), aiStatePill: $('aiStatePill'), aiStateText: $('aiStateText'), voiceAvatarWrap: $('voiceAvatarWrap'),
    transcriptBox: $('transcriptBox'), muteBtn: $('muteBtn'), muteIconOn: $('muteIconOn'), muteIconOff: $('muteIconOff'), muteLabel: $('muteLabel'),
    speakerBtn: $('speakerBtn'), captionToggleBtn: $('captionToggleBtn'), endCallBtn: $('endCallBtn'),
    toggleAssistBtn: $('toggleAssistBtn'), textAssistBar: $('textAssistBar'), assistTextInput: $('assistTextInput'), assistSendBtn: $('assistSendBtn'),
    settingsModal: $('settingsModal'), openSettingsBtn: $('openSettingsBtn'), closeSettingsBtn: $('closeSettingsBtn'),
    providerTabs: $('providerTabs'), geminiPanel: $('geminiPanel'), openaiPanel: $('openaiPanel'),
    geminiModeOptions: $('geminiModeOptions'), openaiModeOptions: $('openaiModeOptions'),
    geminiKeyInput: $('geminiKeyInput'), liveModelSelect: $('liveModelSelect'), voiceSelect: $('voiceSelect'), geminiLiveOptions: $('geminiLiveOptions'),
    openaiKeyInput: $('openaiKeyInput'), openaiRealtimeModelSelect: $('openaiRealtimeModelSelect'), openaiChatModelSelect: $('openaiChatModelSelect'),
    openaiRealtimeModelWrap: $('openaiRealtimeModelWrap'), openaiStandardModelWrap: $('openaiStandardModelWrap'),
    openaiVoiceSelect: $('openaiVoiceSelect'), useOpenAiTtsRow: $('useOpenAiTtsRow'), useOpenAiTtsCheckbox: $('useOpenAiTtsCheckbox'),
    ttsTuneBox: $('ttsTuneBox'), ttsVoiceSelect: $('ttsVoiceSelect'), ttsPitchInput: $('ttsPitchInput'), ttsRateInput: $('ttsRateInput'),
    pitchValLabel: $('pitchValLabel'), rateValLabel: $('rateValLabel'), previewTtsBtn: $('previewTtsBtn'), saveSettingsBtn: $('saveSettingsBtn'),
  };

  function isMaleKoreanVoice(v) {
    const n = (v.name + ' ' + v.voiceURI).toLowerCase();
    return n.includes('koc') || n.includes('kod') || n.includes('male') || n.includes('남') || n.includes('joon') || n.includes('jinho') || n.includes('hyun');
  }
  function friendlyVoiceLabel(v) {
    const raw = v.name || v.voiceURI, low = raw.toLowerCase();
    if (low.includes('koc')) return `👨 한국어 남성 1 (${raw})`;
    if (low.includes('kod')) return `👨 한국어 남성 2 (${raw})`;
    if (low.includes('ism') || low.includes('kob') || low.includes('female') || low.includes('여')) return `👩 한국어 여성 (${raw})`;
    return isMaleKoreanVoice(v) ? `👨 ${raw}` : raw;
  }
  function getBestKoreanVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ko'));
    if (!voices.length) return null;
    if (state.ttsVoiceUri) { const p = voices.find(v => v.voiceURI === state.ttsVoiceUri); if (p) return p; }
    return voices.find(isMaleKoreanVoice) || voices[0];
  }
  function populateTtsVoices() {
    if (!('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ko'));
    el.ttsVoiceSelect.innerHTML = '';
    if (!voices.length) { el.ttsVoiceSelect.innerHTML = '<option value="">기본 한국어 음성 (자동)</option>'; return; }
    [...voices].sort((a, b) => (isMaleKoreanVoice(b) ? 1 : 0) - (isMaleKoreanVoice(a) ? 1 : 0)).forEach(v => {
      const o = document.createElement('option'); o.value = v.voiceURI; o.textContent = friendlyVoiceLabel(v); el.ttsVoiceSelect.appendChild(o);
    });
    const best = getBestKoreanVoice(); if (best) el.ttsVoiceSelect.value = best.voiceURI;
  }

  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem('santa_call_settings_v2') || localStorage.getItem('santa_call_settings_v1') || '{}');
      if (s.provider) state.provider = s.provider;
      else if (s.engine === 'live') { state.provider = 'gemini'; state.geminiMode = 'realtime'; }
      else if (s.engine === 'cascade') { state.provider = 'gemini'; state.geminiMode = 'standard'; }
      Object.assign(state, {
        geminiMode: s.geminiMode || state.geminiMode, geminiApiKey: s.geminiApiKey || s.apiKey || '',
        liveModel: s.liveModel || state.liveModel, voiceName: s.voiceName || state.voiceName,
        openaiMode: s.openaiMode || state.openaiMode, openaiApiKey: s.openaiApiKey || '',
        openaiRealtimeModel: s.openaiRealtimeModel || state.openaiRealtimeModel, openaiChatModel: s.openaiChatModel || state.openaiChatModel,
        openaiVoice: s.openaiVoice || state.openaiVoice, useOpenAiTts: s.useOpenAiTts ?? true, stealthWait: s.stealthWait ?? true,
        ttsVoiceUri: s.ttsVoiceUri || '', ttsPitch: Number(s.ttsPitch ?? 0.62), ttsRate: Number(s.ttsRate ?? 0.86),
      });
      if (s.childName) el.childNameInput.value = s.childName;
      if (s.praise) el.praiseInput.value = s.praise;
      if (s.gift) el.giftInput.value = s.gift;
      if (s.childAge) { state.childAge = Number(s.childAge); setActiveBtn(el.ageSelector, 'age', String(state.childAge)); }
      if (s.delaySec !== undefined) { state.delaySec = Number(s.delaySec); setActiveBtn(el.delaySelector, 'delay', String(state.delaySec)); }
    } catch (e) {}
    el.stealthWaitCheckbox.checked = state.stealthWait;
    populateTtsVoices(); syncSettingsUI();
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        provider: state.provider, geminiMode: state.geminiMode, geminiApiKey: state.geminiApiKey, liveModel: state.liveModel, voiceName: state.voiceName,
        openaiMode: state.openaiMode, openaiApiKey: state.openaiApiKey, openaiRealtimeModel: state.openaiRealtimeModel, openaiChatModel: state.openaiChatModel,
        openaiVoice: state.openaiVoice, useOpenAiTts: state.useOpenAiTts, stealthWait: state.stealthWait,
        ttsVoiceUri: state.ttsVoiceUri, ttsPitch: state.ttsPitch, ttsRate: state.ttsRate,
        childName: el.childNameInput.value.trim(), childAge: state.childAge, praise: el.praiseInput.value.trim(), gift: el.giftInput.value.trim(), delaySec: state.delaySec,
      }));
    } catch (e) {}
  }

  function syncModalPanels(p, gm, om, uot) {
    el.providerTabs.querySelectorAll('.provider-tab').forEach(t => t.classList.toggle('active', t.dataset.provider === p));
    el.geminiPanel.style.display = p === 'gemini' ? 'block' : 'none';
    el.openaiPanel.style.display = p === 'openai' ? 'block' : 'none';
    el.geminiModeOptions.querySelectorAll('.mode-option').forEach(o => o.classList.toggle('selected', o.dataset.mode === gm));
    el.geminiLiveOptions.style.display = gm === 'realtime' ? 'grid' : 'none';
    el.openaiModeOptions.querySelectorAll('.mode-option').forEach(o => o.classList.toggle('selected', o.dataset.mode === om));
    el.openaiRealtimeModelWrap.style.display = om === 'realtime' ? 'block' : 'none';
    el.openaiStandardModelWrap.style.display = om === 'standard' ? 'block' : 'none';
    el.useOpenAiTtsRow.style.display = om === 'standard' ? 'flex' : 'none';
    el.ttsTuneBox.style.display = (p === 'demo' || (p === 'gemini' && gm === 'standard') || (p === 'openai' && om === 'standard' && !uot)) ? 'block' : 'none';
  }

  function syncSettingsUI() {
    el.geminiKeyInput.value = state.geminiApiKey; el.liveModelSelect.value = state.liveModel; el.voiceSelect.value = state.voiceName;
    el.openaiKeyInput.value = state.openaiApiKey; el.openaiRealtimeModelSelect.value = state.openaiRealtimeModel;
    el.openaiChatModelSelect.value = state.openaiChatModel; el.openaiVoiceSelect.value = state.openaiVoice; el.useOpenAiTtsCheckbox.checked = state.useOpenAiTts;
    el.ttsPitchInput.value = state.ttsPitch; el.ttsRateInput.value = state.ttsRate;
    el.pitchValLabel.textContent = state.ttsPitch.toFixed(2); el.rateValLabel.textContent = state.ttsRate.toFixed(2);
    syncModalPanels(state.provider, state.geminiMode, state.openaiMode, state.useOpenAiTts);

    if (state.provider === 'gemini' && state.geminiApiKey) {
      el.modeBadgeText.textContent = state.geminiMode === 'realtime' ? 'Gemini Live' : 'Gemini AI';
      el.apiStatusBanner.style.cssText = 'background:#e7f6ee;border-color:#a7dfc0;color:#145335;';
      el.apiBannerMsg.innerHTML = state.geminiMode === 'realtime' ? `<b>Gemini Live 실시간 음성</b> 연결됨!` : '<b>Gemini 표준 음성대화</b> 활성화됨!';
      el.bannerConfigBtn.textContent = '변경'; el.bannerConfigBtn.style.background = '#1b4d3e';
    } else if (state.provider === 'openai' && state.openaiApiKey) {
      el.modeBadgeText.textContent = state.openaiMode === 'realtime' ? 'ChatGPT Live' : 'ChatGPT';
      el.apiStatusBanner.style.cssText = 'background:#e8f3ff;border-color:#a9cdf5;color:#123e73;';
      el.apiBannerMsg.innerHTML = state.openaiMode === 'realtime' ? `<b>ChatGPT 실시간 음성</b> 활성화됨!` : `<b>ChatGPT 표준 음성대화</b> (${escapeHtml(state.openaiChatModel)})`;
      el.bannerConfigBtn.textContent = '변경'; el.bannerConfigBtn.style.background = '#1a5fb4';
    } else {
      el.modeBadgeText.textContent = '체험 모드';
      el.apiStatusBanner.style.cssText = 'background:#fff3d1;border-color:#f2d488;color:#6b4c00;';
      el.apiBannerMsg.innerHTML = '현재 <b>체험 모드</b>예요. <b>⚙️ AI 설정</b>에서 ChatGPT/Gemini나 목소리를 변경할 수 있어요!';
      el.bannerConfigBtn.textContent = 'AI 설정'; el.bannerConfigBtn.style.background = '#e6a817';
    }
  }

  function setActiveBtn(c, attr, val) { c.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset[attr] === val)); }

  let draft = { provider: 'demo', geminiMode: 'realtime', openaiMode: 'standard', useOpenAiTts: true };
  el.ageSelector.onclick = (e) => { const b = e.target.closest('.age-btn'); if (b) { state.childAge = Number(b.dataset.age); setActiveBtn(el.ageSelector, 'age', b.dataset.age); } };
  el.delaySelector.onclick = (e) => { const b = e.target.closest('.delay-btn'); if (b) { state.delaySec = Number(b.dataset.delay); setActiveBtn(el.delaySelector, 'delay', b.dataset.delay); } };
  el.stealthWaitCheckbox.onchange = () => { state.stealthWait = el.stealthWaitCheckbox.checked; saveSettings(); };
  $('praiseChips').onclick = (e) => { const b = e.target.closest('.chip-btn'); if (!b) return; const cur = el.praiseInput.value.trim(); el.praiseInput.value = !cur ? b.dataset.text : (cur.includes(b.dataset.text) ? cur : `${cur}, ${b.dataset.text}`); };
  $('giftChips').onclick = (e) => { const b = e.target.closest('.chip-btn'); if (b) el.giftInput.value = b.dataset.text; };

  const openModal = () => { populateTtsVoices(); syncSettingsUI(); draft = { provider: state.provider, geminiMode: state.geminiMode, openaiMode: state.openaiMode, useOpenAiTts: state.useOpenAiTts }; el.settingsModal.classList.add('open'); };
  el.openSettingsBtn.onclick = openModal; el.bannerConfigBtn.onclick = openModal;
  el.closeSettingsBtn.onclick = () => { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); el.settingsModal.classList.remove('open'); };
  el.settingsModal.onclick = (e) => { if (e.target === el.settingsModal) el.closeSettingsBtn.onclick(); };
  el.providerTabs.onclick = (e) => { const t = e.target.closest('.provider-tab'); if (t) { draft.provider = t.dataset.provider; syncModalPanels(draft.provider, draft.geminiMode, draft.openaiMode, draft.useOpenAiTts); } };
  el.geminiModeOptions.onclick = (e) => { const o = e.target.closest('.mode-option'); if (o) { draft.geminiMode = o.dataset.mode; syncModalPanels(draft.provider, draft.geminiMode, draft.openaiMode, draft.useOpenAiTts); } };
  el.openaiModeOptions.onclick = (e) => { const o = e.target.closest('.mode-option'); if (o) { draft.openaiMode = o.dataset.mode; syncModalPanels(draft.provider, draft.geminiMode, draft.openaiMode, draft.useOpenAiTts); } };
  el.useOpenAiTtsCheckbox.onchange = () => { draft.useOpenAiTts = el.useOpenAiTtsCheckbox.checked; syncModalPanels(draft.provider, draft.geminiMode, draft.openaiMode, draft.useOpenAiTts); };
  el.ttsPitchInput.oninput = () => { el.pitchValLabel.textContent = Number(el.ttsPitchInput.value).toFixed(2); };
  el.ttsRateInput.oninput = () => { el.rateValLabel.textContent = Number(el.ttsRateInput.value).toFixed(2); };

  el.previewTtsBtn.onclick = () => {
    if (!('speechSynthesis' in window)) return alert('이 브라우저는 기기 음성을 지원하지 않습니다.');
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(`허허허~ 우리 ${el.childNameInput.value.trim() || '민준이'} 안녕! 북극 산타 할아버지란다.`);
    u.lang = 'ko-KR'; u.pitch = Number(el.ttsPitchInput.value); u.rate = Number(el.ttsRateInput.value);
    const v = window.speechSynthesis.getVoices().find(x => x.voiceURI === el.ttsVoiceSelect.value); if (v) u.voice = v;
    window.speechSynthesis.speak(u);
  };

  el.saveSettingsBtn.onclick = () => {
    const gKey = el.geminiKeyInput.value.trim(), oKey = el.openaiKeyInput.value.trim();
    if (draft.provider === 'gemini' && !gKey) return alert('Gemini API 키를 입력하거나 체험 모드를 선택해 주세요.');
    if (draft.provider === 'openai' && !oKey) return alert('OpenAI(ChatGPT) API 키를 입력하거나 체험 모드를 선택해 주세요.');
    Object.assign(state, {
      provider: draft.provider, geminiMode: draft.geminiMode, geminiApiKey: gKey, liveModel: el.liveModelSelect.value, voiceName: el.voiceSelect.value,
      openaiMode: draft.openaiMode, openaiApiKey: oKey, openaiRealtimeModel: el.openaiRealtimeModelSelect.value, openaiChatModel: el.openaiChatModelSelect.value,
      openaiVoice: el.openaiVoiceSelect.value, useOpenAiTts: el.useOpenAiTtsCheckbox.checked,
      ttsVoiceUri: el.ttsVoiceSelect.value, ttsPitch: Number(el.ttsPitchInput.value), ttsRate: Number(el.ttsRateInput.value),
    });
    saveSettings(); syncSettingsUI();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    el.settingsModal.classList.remove('open');
  };

  function showScreen(id) { [el.setupScreen, el.incomingScreen, el.activeCallScreen].forEach(s => s.classList.toggle('active', s.id === id)); }
  function ensureAudioCtx() {
    if (!state.audioCtx) state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
    if (!state.playbackGain) {
      const comp = state.audioCtx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
      state.playbackGain = state.audioCtx.createGain(); state.playbackGain.gain.value = state.isSpeakerOn ? 1.25 : 0.7;
      state.playbackGain.connect(comp); comp.connect(state.audioCtx.destination);
    }
    return { ctx: state.audioCtx, gain: state.playbackGain };
  }
  function playBellNote(freq, t, dur) {
    const { ctx } = ensureAudioCtx();
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o1.type = 'sine'; o1.frequency.setValueAtTime(freq, t);
    o2.type = 'triangle'; o2.frequency.setValueAtTime(freq * 2, t); g2.gain.value = 0.22;
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(ctx.destination);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
  }
  function playJingle() {
    if (!state.ringActive) return;
    const { ctx } = ensureAudioCtx(), n = ctx.currentTime + 0.05;
    const E = 659.25, G = 783.99, C = 523.25, D = 587.33;
    [[E,0,.22],[E,.24,.22],[E,.48,.44],[E,.98,.22],[E,1.22,.22],[E,1.46,.44],[E,1.96,.22],[G,2.2,.22],[C,2.44,.28],[D,2.74,.18],[E,2.94,.72]]
      .forEach(([f, o, d]) => playBellNote(f, n + o, d));
  }
  function startRingtone() {
    stopRingtone(); state.ringActive = true; playJingle(); state.ringInterval = setInterval(playJingle, 4200);
    if (navigator.vibrate) { const v = () => navigator.vibrate([350, 200, 350, 500]); v(); state.vibrateInterval = setInterval(v, 2000); }
  }
  function stopRingtone() {
    state.ringActive = false; clearInterval(state.ringInterval); clearInterval(state.vibrateInterval);
    state.ringInterval = state.vibrateInterval = null; if (navigator.vibrate) navigator.vibrate(0);
  }
  function playChime(type) {
    try { const { ctx } = ensureAudioCtx(), n = ctx.currentTime; if (type === 'connect') { playBellNote(523.25, n, 0.15); playBellNote(783.99, n + 0.12, 0.25); } else { playBellNote(440, n, 0.14); playBellNote(329.63, n + 0.13, 0.26); } } catch (e) {}
  }

  function updateLockClock() {
    const now = new Date(), days = ['일', '월', '화', '수', '목', '금', '토'];
    el.lockDateText.textContent = `${now.getMonth() + 1}월 ${now.getDate()}일 ${days[now.getDay()]}요일`;
    el.lockTimeText.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  function stopWaitingOverlays() {
    state.isWaiting = false; clearInterval(state.waitInterval); clearInterval(state.lockClockInterval);
    el.waitingOverlay.classList.remove('active'); el.stealthLockOverlay.classList.remove('active');
  }
  function checkWaitTimer() {
    if (!state.isWaiting) return;
    const diff = state.waitTargetTs - Date.now();
    if (diff <= 0) { stopWaitingOverlays(); showScreen('incomingScreen'); startRingtone(); }
    else el.waitingCountText.textContent = Math.ceil(diff / 1000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.isWaiting) checkWaitTimer(); });

  el.reserveCallBtn.onclick = async () => {
    state.childName = el.childNameInput.value.trim() || '민준이';
    state.praise = el.praiseInput.value.trim() || '밥 잘 먹기, 양치 잘하기';
    state.gift = el.giftInput.value.trim() || '변신 로봇';
    state.stealthWait = el.stealthWaitCheckbox.checked;
    saveSettings(); ensureAudioCtx();
    try { if (navigator.wakeLock) state.wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    if (state.delaySec === 0) { showScreen('incomingScreen'); startRingtone(); return; }

    state.isWaiting = true; state.waitTargetTs = Date.now() + state.delaySec * 1000;
    if (state.stealthWait) {
      updateLockClock(); el.stealthLockOverlay.classList.add('active');
      clearInterval(state.lockClockInterval); state.lockClockInterval = setInterval(updateLockClock, 1000);
    } else {
      el.waitingCountText.textContent = state.delaySec; el.waitingOverlay.classList.add('active');
    }
    clearInterval(state.waitInterval); state.waitInterval = setInterval(checkWaitTimer, 250);
  };
  el.cancelWaitBtn.onclick = stopWaitingOverlays;
  let lastTap = 0;
  el.stealthCancelBtn.onclick = () => { const now = Date.now(); if (now - lastTap < 400) stopWaitingOverlays(); lastTap = now; };

  el.declineCallBtn.onclick = () => { stopRingtone(); playChime('end'); showScreen('setupScreen'); };
  el.acceptCallBtn.onclick = () => {
    stopRingtone(); ensureAudioCtx(); playChime('connect');
    state.callActive = true; state.isMuted = false; el.transcriptBox.innerHTML = ''; updateMuteUI();
    showScreen('activeCallScreen');
    state.callStartTs = Date.now(); el.callTimer.textContent = '00:00';
    clearInterval(state.timerInterval);
    state.timerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - state.callStartTs) / 1000);
      el.callTimer.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    }, 1000);
    window.SantaVoice.start();
  };

  function escapeHtml(s) { return s.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
  function addTranscript(speaker, text, streaming = false) {
    if (!text || !text.trim()) return;
    const clean = text.trim(), box = el.transcriptBox, last = box.lastElementChild;
    if (streaming && last && last.dataset.speaker === speaker && last.dataset.streaming === '1') {
      last.querySelector('.msg-body').textContent = clean; box.scrollTop = box.scrollHeight; return;
    }
    const div = document.createElement('div');
    div.className = `bubble ${speaker}`; div.dataset.speaker = speaker; div.dataset.streaming = streaming ? '1' : '0';
    div.innerHTML = `<span class="speaker-tag">${speaker === 'santa' ? '🎅 산타 할아버지' : '🧒 ' + escapeHtml(state.childName)}</span><span class="msg-body"></span>`;
    div.querySelector('.msg-body').textContent = clean; box.appendChild(div); box.scrollTop = box.scrollHeight;
  }
  function finalizeTranscript(speaker) { const l = el.transcriptBox.lastElementChild; if (l && l.dataset.speaker === speaker) l.dataset.streaming = '0'; }
  function setAiState(mode, text) {
    el.aiStatePill.className = 'ai-state-pill ' + mode; el.aiStateText.textContent = text;
    el.voiceAvatarWrap.classList.remove('santa-talking', 'child-listening');
    if (mode === 'speaking') el.voiceAvatarWrap.classList.add('santa-talking');
    if (mode === 'listening') el.voiceAvatarWrap.classList.add('child-listening');
  }
  function buildPrompt() {
    return [
      '당신은 북극 산타 마을에 사는 70대의 인자하고 푸근한 산타 할아버지입니다.',
      '음성 연기 지시: 나이가 지긋한 할아버지처럼 굵고 따뜻한 중저음 목소리로, 급하지 않게 여유 있고 다정한 속도로 말씀하세요.',
      '반드시 자연스러운 한국어 표준어 억양으로 말하세요.',
      '말투 규칙: "허허허~" 하는 따뜻한 웃음소리를 가끔 섞고, 아이 눈높이에 맞춰 아주 쉽고 따뜻한 한국어 존댓말과 반말이 섞인 할아버지 말투를 사용하세요.',
      `지금 통화하는 아이 정보: 이름 "${state.childName}", 나이 ${state.childAge}살. 잘한 일: "${state.praise}". 받고 싶은 선물: "${state.gift}".`,
      `대화 규칙: 1. 먼저 아이 이름을 부르며 인사하세요. 2. [잘한 일]을 구체적으로 폭풍 칭찬하세요. 3. [원하는 선물]을 언급하며 크리스마스이브에 주러 가겠다고 약속하세요. 4. ${state.childAge}살 아이 눈높이에 맞춰 1~2문장으로 짧게 말하고 짧은 질문을 해주세요.`
    ].join('\n');
  }

  function updateMuteUI() {
    el.muteBtn.classList.toggle('active', state.isMuted);
    el.muteIconOn.style.display = state.isMuted ? 'none' : 'block';
    el.muteIconOff.style.display = state.isMuted ? 'block' : 'none';
    el.muteLabel.textContent = state.isMuted ? '음소거 해제' : '음소거';
  }
  el.muteBtn.onclick = () => { state.isMuted = !state.isMuted; updateMuteUI(); window.SantaVoice.onMuteChanged(state.isMuted); };
  el.speakerBtn.onclick = () => {
    state.isSpeakerOn = !state.isSpeakerOn; el.speakerBtn.classList.toggle('active', state.isSpeakerOn);
    if (state.playbackGain) state.playbackGain.gain.value = state.isSpeakerOn ? 1.25 : 0.65;
    window.SantaVoice.onSpeakerChanged(state.isSpeakerOn);
  };
  el.captionToggleBtn.onclick = () => {
    state.showCaptions = !state.showCaptions; el.captionToggleBtn.classList.toggle('active', state.showCaptions);
    el.transcriptBox.classList.toggle('hidden', !state.showCaptions);
  };
  el.toggleAssistBtn.onclick = () => {
    const open = el.textAssistBar.classList.toggle('open');
    el.toggleAssistBtn.textContent = open ? '직접 글자로 말 걸기 닫기' : '직접 글자로 말 걸기 열기';
  };
  const sendAssist = async () => {
    const t = el.assistTextInput.value.trim(); if (!t || !state.callActive) return;
    el.assistTextInput.value = ''; addTranscript('child', t); await window.SantaVoice.sendText(t);
  };
  el.assistSendBtn.onclick = sendAssist;
  el.assistTextInput.onkeydown = (e) => { if (e.key === 'Enter') sendAssist(); };
  el.endCallBtn.onclick = () => {
    state.callActive = false; stopWaitingOverlays(); clearInterval(state.timerInterval); stopRingtone();
    window.SantaVoice.stop();
    if (state.wakeLock) { try { state.wakeLock.release(); } catch (e) {} state.wakeLock = null; }
    playChime('end'); showScreen('setupScreen');
  };

  function initSnow() {
    const c = $('snowCanvas'), ctx = c.getContext('2d');
    let w, h; const fl = [];
    const resize = () => { w = c.width = c.offsetWidth; h = c.height = c.offsetHeight; };
    resize(); window.addEventListener('resize', resize);
    for (let i = 0; i < 32; i++) fl.push({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 2.4 + 1.1, s: Math.random() * 0.7 + 0.35, d: Math.random() * 0.6 - 0.3, a: Math.random() * 0.5 + 0.25 });
    (function draw() {
      ctx.clearRect(0, 0, w, h);
      for (const f of fl) {
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fillStyle = `rgba(255,255,255,${f.a})`; ctx.fill();
        f.y += f.s; f.x += f.d; if (f.y > h) { f.y = -4; f.x = Math.random() * w; } if (f.x > w) f.x = 0; if (f.x < 0) f.x = w;
      }
      requestAnimationFrame(draw);
    })();
  }

  window.SantaUI = {
    state, ensureAudioCtx, getBestKoreanVoice, buildPrompt, setAiState, addTranscript, finalizeTranscript,
    openTextAssist: () => el.textAssistBar.classList.add('open'),
  };

  if ('speechSynthesis' in window) { window.speechSynthesis.getVoices(); window.speechSynthesis.onvoiceschanged = populateTtsVoices; }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  try {
    const c = document.createElement('canvas'); c.width = 180; c.height = 180; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 180, 180); g.addColorStop(0, '#d62828'); g.addColorStop(1, '#9c1a1a');
    x.fillStyle = g; x.fillRect(0, 0, 180, 180); x.fillStyle = '#ffd1b3'; x.beginPath(); x.arc(90, 98, 44, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.beginPath(); x.arc(90, 118, 46, 0, Math.PI); x.fill();
    x.fillStyle = '#e63946'; x.beginPath(); x.moveTo(42, 74); x.quadraticCurveTo(90, 18, 138, 74); x.fill();
    x.fillStyle = '#fff'; x.fillRect(40, 68, 100, 18); x.beginPath(); x.arc(136, 48, 12, 0, 7); x.fill();
    x.fillStyle = '#3b2820'; x.beginPath(); x.arc(74, 94, 4, 0, 7); x.arc(106, 94, 4, 0, 7); x.fill();
    x.fillStyle = '#f28482'; x.beginPath(); x.arc(90, 104, 7, 0, 7); x.fill();
    $('appleTouchIcon').href = c.toDataURL('image/png');
  } catch (e) {}

  loadSettings(); initSnow();
})();