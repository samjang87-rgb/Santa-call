(() => {
  const V = window.SantaVoice;
  const STORAGE_KEY = 'santa_call_settings_v3';
  const state = {
    childName: '민준이', childAge: 4, praise: '밥 잘 먹기, 양치 잘하기', gift: '변신 로봇',
    delaySec: 5, stealthWait: true, provider: 'demo',
    geminiMode: 'realtime', geminiApiKey: '', liveModel: 'gemini-4-live', voiceName: 'Algenib',
    openaiMode: 'standard', openaiApiKey: '', openaiRealtimeModel: 'gpt-realtime-2.1-mini',
    openaiChatModel: 'gpt-4o-mini', openaiVoice: 'ash', useOpenAiTts: true,
    ttsVoiceUri: '', ttsPitch: 0.62, ttsRate: 0.86,
    isMuted: false, isSpeakerOn: true, showCaptions: true, callActive: false,
    callStartTs: 0, timerInterval: null, isWaiting: false, waitTargetTs: 0,
    waitInterval: null, lockClockInterval: null, wakeLock: null,
  };

  const $ = (id) => document.getElementById(id);
  const el = {
    setupScreen: $('setupScreen'), incomingScreen: $('incomingScreen'), activeCallScreen: $('activeCallScreen'),
    waitingOverlay: $('waitingOverlay'), waitingCountText: $('waitingCountText'),
    stealthLockOverlay: $('stealthLockOverlay'), lockDateText: $('lockDateText'), lockTimeText: $('lockTimeText'),
    stealthCancelBtn: $('stealthCancelBtn'), stealthWaitCheckbox: $('stealthWaitCheckbox'),
    childNameInput: $('childNameInput'), praiseInput: $('praiseInput'), giftInput: $('giftInput'),
    ageSelector: $('ageSelector'), delaySelector: $('delaySelector'),
    reserveCallBtn: $('reserveCallBtn'), cancelWaitBtn: $('cancelWaitBtn'),
    apiStatusBanner: $('apiStatusBanner'), apiBannerMsg: $('apiBannerMsg'), bannerConfigBtn: $('bannerConfigBtn'), modeBadgeText: $('modeBadgeText'),
    acceptCallBtn: $('acceptCallBtn'), declineCallBtn: $('declineCallBtn'),
    callTimer: $('callTimer'), aiStatePill: $('aiStatePill'), aiStateText: $('aiStateText'),
    voiceAvatarWrap: $('voiceAvatarWrap'), transcriptBox: $('transcriptBox'),
    muteBtn: $('muteBtn'), muteIconOn: $('muteIconOn'), muteIconOff: $('muteIconOff'), muteLabel: $('muteLabel'),
    speakerBtn: $('speakerBtn'), captionToggleBtn: $('captionToggleBtn'), endCallBtn: $('endCallBtn'),
    toggleAssistBtn: $('toggleAssistBtn'), textAssistBar: $('textAssistBar'), assistTextInput: $('assistTextInput'), assistSendBtn: $('assistSendBtn'),
    settingsModal: $('settingsModal'), openSettingsBtn: $('openSettingsBtn'), closeSettingsBtn: $('closeSettingsBtn'),
    providerTabs: $('providerTabs'), geminiPanel: $('geminiPanel'), openaiPanel: $('openaiPanel'),
    geminiModeOptions: $('geminiModeOptions'), openaiModeOptions: $('openaiModeOptions'),
    geminiKeyInput: $('geminiKeyInput'), testGeminiBtn: $('testGeminiBtn'), geminiTestMsg: $('geminiTestMsg'),
    liveModelSelect: $('liveModelSelect'), voiceSelect: $('voiceSelect'), geminiLiveOptions: $('geminiLiveOptions'),
    openaiKeyInput: $('openaiKeyInput'), testOpenaiBtn: $('testOpenaiBtn'), openaiTestMsg: $('openaiTestMsg'),
    openaiRealtimeModelSelect: $('openaiRealtimeModelSelect'), openaiChatModelSelect: $('openaiChatModelSelect'),
    openaiRealtimeModelWrap: $('openaiRealtimeModelWrap'), openaiStandardModelWrap: $('openaiStandardModelWrap'),
    openaiVoiceSelect: $('openaiVoiceSelect'), useOpenAiTtsRow: $('useOpenAiTtsRow'), useOpenAiTtsCheckbox: $('useOpenAiTtsCheckbox'),
    ttsTuneBox: $('ttsTuneBox'), ttsVoiceSelect: $('ttsVoiceSelect'), ttsPitchInput: $('ttsPitchInput'), ttsRateInput: $('ttsRateInput'),
    pitchValLabel: $('pitchValLabel'), rateValLabel: $('rateValLabel'), previewTtsBtn: $('previewTtsBtn'), saveSettingsBtn: $('saveSettingsBtn'),
  };

  function esc(s) { return s.replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m])); }
  function setActive(box, attr, val) { box.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset[attr] === val)); }
  function showScreen(id) { [el.setupScreen, el.incomingScreen, el.activeCallScreen].forEach(s => s.classList.toggle('active', s.id === id)); }

  function populateVoices() {
    if (!('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ko'));
    el.ttsVoiceSelect.innerHTML = '';
    if (!voices.length) { el.ttsVoiceSelect.innerHTML = '<option value="">기본 한국어 음성 (자동)</option>'; return; }
    const sorted = [...voices].sort((a, b) => (V.isMaleKoreanVoice(b) ? 1 : 0) - (V.isMaleKoreanVoice(a) ? 1 : 0));
    sorted.forEach(v => {
      const opt = document.createElement('option');
      const low = (v.name + v.voiceURI).toLowerCase();
      opt.value = v.voiceURI;
      opt.textContent = low.includes('koc') ? `👨 한국어 남성 1 (${v.name})`
        : low.includes('kod') ? `👨 한국어 남성 2 (${v.name})`
        : (low.includes('ism') || low.includes('kob') || low.includes('female') || low.includes('여')) ? `👩 한국어 여성 (${v.name})`
        : (V.isMaleKoreanVoice(v) ? `👨 ${v.name}` : v.name);
      el.ttsVoiceSelect.appendChild(opt);
    });
    const best = V.getBestKoreanVoice(state.ttsVoiceUri);
    if (best) el.ttsVoiceSelect.value = best.voiceURI;
  }

  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem('santa_call_settings_v2') || localStorage.getItem('santa_call_settings_v1') || '{}');
      Object.assign(state, s);
      if (s.apiKey && !state.geminiApiKey) state.geminiApiKey = s.apiKey;
      if (s.childName) el.childNameInput.value = s.childName;
      if (s.praise) el.praiseInput.value = s.praise;
      if (s.gift) el.giftInput.value = s.gift;
      setActive(el.ageSelector, 'age', String(state.childAge));
      setActive(el.delaySelector, 'delay', String(state.delaySec));
    } catch (e) {}
    el.stealthWaitCheckbox.checked = state.stealthWait;
    populateVoices(); syncUI();
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        provider: state.provider, geminiMode: state.geminiMode, geminiApiKey: state.geminiApiKey, liveModel: state.liveModel, voiceName: state.voiceName,
        openaiMode: state.openaiMode, openaiApiKey: state.openaiApiKey, openaiRealtimeModel: state.openaiRealtimeModel, openaiChatModel: state.openaiChatModel,
        openaiVoice: state.openaiVoice, useOpenAiTts: state.useOpenAiTts, stealthWait: state.stealthWait,
        ttsVoiceUri: state.ttsVoiceUri, ttsPitch: state.ttsPitch, ttsRate: state.ttsRate,
        childName: el.childNameInput.value.trim(), childAge: state.childAge, praise: el.praiseInput.value.trim(), gift: el.giftInput.value.trim(), delaySec: state.delaySec
      }));
    } catch (e) {}
  }

  function syncModal(p, gm, om, uo) {
    el.providerTabs.querySelectorAll('.provider-tab').forEach(t => t.classList.toggle('active', t.dataset.provider === p));
    el.geminiPanel.style.display = p === 'gemini' ? 'block' : 'none';
    el.openaiPanel.style.display = p === 'openai' ? 'block' : 'none';
    el.geminiModeOptions.querySelectorAll('.mode-option').forEach(o => o.classList.toggle('selected', o.dataset.mode === gm));
    el.geminiLiveOptions.style.display = gm === 'realtime' ? 'grid' : 'none';
    el.openaiModeOptions.querySelectorAll('.mode-option').forEach(o => o.classList.toggle('selected', o.dataset.mode === om));
    el.openaiRealtimeModelWrap.style.display = om === 'realtime' ? 'block' : 'none';
    el.openaiStandardModelWrap.style.display = om === 'standard' ? 'block' : 'none';
    el.useOpenAiTtsRow.style.display = om === 'standard' ? 'flex' : 'none';
    el.ttsTuneBox.style.display = (p === 'demo' || (p === 'gemini' && gm === 'standard') || (p === 'openai' && om === 'standard' && !uo)) ? 'block' : 'none';
  }

  function syncUI() {
    el.geminiKeyInput.value = state.geminiApiKey; el.liveModelSelect.value = state.liveModel; el.voiceSelect.value = state.voiceName;
    el.openaiKeyInput.value = state.openaiApiKey; el.openaiRealtimeModelSelect.value = state.openaiRealtimeModel;
    el.openaiChatModelSelect.value = state.openaiChatModel; el.openaiVoiceSelect.value = state.openaiVoice;
    el.useOpenAiTtsCheckbox.checked = state.useOpenAiTts;
    el.ttsPitchInput.value = state.ttsPitch; el.ttsRateInput.value = state.ttsRate;
    el.pitchValLabel.textContent = Number(state.ttsPitch).toFixed(2); el.rateValLabel.textContent = Number(state.ttsRate).toFixed(2);
    syncModal(state.provider, state.geminiMode, state.openaiMode, state.useOpenAiTts);

    if (state.provider === 'gemini' && state.geminiApiKey) {
      el.modeBadgeText.textContent = state.geminiMode === 'realtime' ? 'Gemini Live' : 'Gemini AI';
      el.apiStatusBanner.style.cssText = 'background:#e7f6ee;border-color:#a7dfc0;color:#145335;';
      el.apiBannerMsg.innerHTML = state.geminiMode === 'realtime' ? `<b>Gemini Live 실시간 음성</b> 연결됨 (${esc(state.voiceName)})` : '<b>Gemini 표준 음성대화</b> 활성화됨';
      el.bannerConfigBtn.textContent = '변경'; el.bannerConfigBtn.style.background = '#1b4d3e';
    } else if (state.provider === 'openai' && state.openaiApiKey) {
      el.modeBadgeText.textContent = state.openaiMode === 'realtime' ? 'ChatGPT Live' : 'ChatGPT';
      el.apiStatusBanner.style.cssText = 'background:#e8f3ff;border-color:#a9cdf5;color:#123e73;';
      el.apiBannerMsg.innerHTML = state.openaiMode === 'realtime' ? `<b>ChatGPT 실시간 음성</b> 활성화됨 (${esc(state.openaiVoice)})` : `<b>ChatGPT 표준 음성대화</b> 활성화됨 (${esc(state.openaiChatModel)})`;
      el.bannerConfigBtn.textContent = '변경'; el.bannerConfigBtn.style.background = '#1a5fb4';
    } else {
      el.modeBadgeText.textContent = '체험 모드';
      el.apiStatusBanner.style.cssText = 'background:#fff3d1;border-color:#f2d488;color:#6b4c00;';
      el.apiBannerMsg.innerHTML = '현재 <b>체험 모드</b>예요. <b>⚙️ AI 설정</b>에서 ChatGPT나 Gemini를 선택할 수 있어요!';
      el.bannerConfigBtn.textContent = 'AI 설정'; el.bannerConfigBtn.style.background = '#e6a817';
    }
  }

  let draft = { p: 'demo', gm: 'realtime', om: 'standard', uo: true };
  el.ageSelector.onclick = (e) => { const b = e.target.closest('.age-btn'); if (b) { state.childAge = Number(b.dataset.age); setActive(el.ageSelector, 'age', b.dataset.age); } };
  el.delaySelector.onclick = (e) => { const b = e.target.closest('.delay-btn'); if (b) { state.delaySec = Number(b.dataset.delay); setActive(el.delaySelector, 'delay', b.dataset.delay); } };
  el.stealthWaitCheckbox.onchange = () => { state.stealthWait = el.stealthWaitCheckbox.checked; saveSettings(); };
  $('praiseChips').onclick = (e) => { const b = e.target.closest('.chip-btn'); if (!b) return; const c = el.praiseInput.value.trim(); el.praiseInput.value = !c ? b.dataset.text : (c.includes(b.dataset.text) ? c : `${c}, ${b.dataset.text}`); };
  $('giftChips').onclick = (e) => { const b = e.target.closest('.chip-btn'); if (b) el.giftInput.value = b.dataset.text; };

  const openModal = () => {
    populateVoices(); syncUI();
    el.geminiTestMsg.textContent = ''; el.openaiTestMsg.textContent = '';
    draft = { p: state.provider, gm: state.geminiMode, om: state.openaiMode, uo: state.useOpenAiTts };
    el.settingsModal.classList.add('open');
  };
  el.openSettingsBtn.onclick = openModal; el.bannerConfigBtn.onclick = openModal;
  el.closeSettingsBtn.onclick = () => { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); el.settingsModal.classList.remove('open'); };
  el.settingsModal.onclick = (e) => { if (e.target === el.settingsModal) el.closeSettingsBtn.click(); };

  el.providerTabs.onclick = (e) => { const t = e.target.closest('.provider-tab'); if (t) { draft.p = t.dataset.provider; syncModal(draft.p, draft.gm, draft.om, draft.uo); } };
  el.geminiModeOptions.onclick = (e) => { const o = e.target.closest('.mode-option'); if (o) { draft.gm = o.dataset.mode; syncModal(draft.p, draft.gm, draft.om, draft.uo); } };
  el.openaiModeOptions.onclick = (e) => { const o = e.target.closest('.mode-option'); if (o) { draft.om = o.dataset.mode; syncModal(draft.p, draft.gm, draft.om, draft.uo); } };
  el.useOpenAiTtsCheckbox.onchange = () => { draft.uo = el.useOpenAiTtsCheckbox.checked; syncModal(draft.p, draft.gm, draft.om, draft.uo); };
  el.ttsPitchInput.oninput = () => { el.pitchValLabel.textContent = Number(el.ttsPitchInput.value).toFixed(2); };
  el.ttsRateInput.oninput = () => { el.rateValLabel.textContent = Number(el.ttsRateInput.value).toFixed(2); };

  el.testGeminiBtn.onclick = async () => {
    const k = el.geminiKeyInput.value.trim();
    if (!k) { el.geminiTestMsg.style.color = '#c92a2a'; el.geminiTestMsg.textContent = '먼저 Gemini 키를 입력해 주세요.'; return; }
    el.geminiTestMsg.style.color = '#74645e'; el.geminiTestMsg.textContent = '확인 중...';
    const r = await V.testApiKey('gemini', k);
    el.geminiTestMsg.style.color = r.ok ? '#1b4d3e' : '#c92a2a'; el.geminiTestMsg.textContent = r.msg;
  };
  el.testOpenaiBtn.onclick = async () => {
    const k = el.openaiKeyInput.value.trim();
    if (!k) { el.openaiTestMsg.style.color = '#c92a2a'; el.openaiTestMsg.textContent = '먼저 OpenAI 키를 입력해 주세요.'; return; }
    el.openaiTestMsg.style.color = '#74645e'; el.openaiTestMsg.textContent = '확인 중...';
    const r = await V.testApiKey('openai', k);
    el.openaiTestMsg.style.color = r.ok ? '#1b4d3e' : '#c92a2a'; el.openaiTestMsg.textContent = r.msg;
  };

  el.previewTtsBtn.onclick = () => {
    if (!('speechSynthesis' in window)) return alert('기기 음성 합성을 지원하지 않습니다.');
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(`허허허~ 우리 ${el.childNameInput.value.trim() || '민준이'} 안녕! 북극 산타 할아버지란다.`);
    u.lang = 'ko-KR'; u.pitch = Number(el.ttsPitchInput.value); u.rate = Number(el.ttsRateInput.value);
    const ch = window.speechSynthesis.getVoices().find(v => v.voiceURI === el.ttsVoiceSelect.value);
    if (ch) u.voice = ch;
    window.speechSynthesis.speak(u);
  };

  el.saveSettingsBtn.onclick = () => {
    const gk = el.geminiKeyInput.value.trim(), ok = el.openaiKeyInput.value.trim();
    if (draft.p === 'gemini' && !gk) { alert('Gemini API 키를 입력하거나 "체험 모드"를 선택해 주세요.'); return el.geminiKeyInput.focus(); }
    if (draft.p === 'openai' && !ok) { alert('OpenAI(ChatGPT) API 키를 입력하거나 "체험 모드"를 선택해 주세요.'); return el.openaiKeyInput.focus(); }
    state.provider = draft.p; state.geminiMode = draft.gm; state.geminiApiKey = gk;
    state.liveModel = el.liveModelSelect.value; state.voiceName = el.voiceSelect.value;
    state.openaiMode = draft.om; state.openaiApiKey = ok;
    state.openaiRealtimeModel = el.openaiRealtimeModelSelect.value; state.openaiChatModel = el.openaiChatModelSelect.value;
    state.openaiVoice = el.openaiVoiceSelect.value; state.useOpenAiTts = el.useOpenAiTtsCheckbox.checked;
    state.ttsVoiceUri = el.ttsVoiceSelect.value; state.ttsPitch = Number(el.ttsPitchInput.value); state.ttsRate = Number(el.ttsRateInput.value);
    saveSettings(); syncUI();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    el.settingsModal.classList.remove('open');
  };

  function updateClock() {
    const d = new Date(), days = ['일','월','화','수','목','금','토'];
    el.lockDateText.textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`;
    el.lockTimeText.textContent = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  }
  function stopWaiting() {
    state.isWaiting = false; clearInterval(state.waitInterval); clearInterval(state.lockClockInterval);
    el.waitingOverlay.classList.remove('active'); el.stealthLockOverlay.classList.remove('active');
  }
  function checkWait() {
    if (!state.isWaiting) return;
    const diff = state.waitTargetTs - Date.now();
    if (diff <= 0) { stopWaiting(); showScreen('incomingScreen'); V.startRingtone(); }
    else el.waitingCountText.textContent = Math.ceil(diff / 1000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state.isWaiting) checkWait(); });

  el.reserveCallBtn.onclick = async () => {
    state.childName = el.childNameInput.value.trim() || '민준이';
    state.praise = el.praiseInput.value.trim() || '밥 잘 먹기, 양치 잘하기';
    state.gift = el.giftInput.value.trim() || '변신 로봇';
    state.stealthWait = el.stealthWaitCheckbox.checked;
    saveSettings(); V.ensureAudioContext(state.isSpeakerOn);
    try { if (navigator.wakeLock) state.wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
    if (state.delaySec === 0) { showScreen('incomingScreen'); V.startRingtone(); return; }
    state.isWaiting = true; state.waitTargetTs = Date.now() + state.delaySec * 1000;
    if (state.stealthWait) { updateClock(); el.stealthLockOverlay.classList.add('active'); state.lockClockInterval = setInterval(updateClock, 1000); }
    else { el.waitingCountText.textContent = state.delaySec; el.waitingOverlay.classList.add('active'); }
    clearInterval(state.waitInterval); state.waitInterval = setInterval(checkWait, 250);
  };
  el.cancelWaitBtn.onclick = stopWaiting;
  let lastTap = 0;
  el.stealthCancelBtn.onclick = () => { const n = Date.now(); if (n - lastTap < 450) stopWaiting(); lastTap = n; };

  el.declineCallBtn.onclick = () => { V.stopRingtone(); V.playChimeTone('end'); showScreen('setupScreen'); };

  const uiHooks = {
    setStatus(mode, text) {
      el.aiStatePill.className = 'ai-state-pill ' + mode; el.aiStateText.textContent = text;
      el.voiceAvatarWrap.classList.remove('santa-talking', 'child-listening');
      if (mode === 'speaking') el.voiceAvatarWrap.classList.add('santa-talking');
      if (mode === 'listening') el.voiceAvatarWrap.classList.add('child-listening');
    },
    addTranscript(speaker, text, stream = false) {
      if (!text || !text.trim()) return;
      const box = el.transcriptBox, last = box.lastElementChild;
      if (stream && last && last.dataset.speaker === speaker && last.dataset.streaming === '1') {
        last.querySelector('.msg-body').textContent = text.trim(); box.scrollTop = box.scrollHeight; return;
      }
      const div = document.createElement('div'); div.className = `bubble ${speaker}`;
      div.dataset.speaker = speaker; div.dataset.streaming = stream ? '1' : '0';
      div.innerHTML = `<span class="speaker-tag">${speaker === 'santa' ? '🎅 산타 할아버지' : '🧒 ' + esc(state.childName)}</span><span class="msg-body"></span>`;
      div.querySelector('.msg-body').textContent = text.trim();
      box.appendChild(div); box.scrollTop = box.scrollHeight;
    },
    finalize(speaker) { const l = el.transcriptBox.lastElementChild; if (l && l.dataset.speaker === speaker) l.dataset.streaming = '0'; },
    openAssist() { el.textAssistBar.classList.add('open'); }
  };

  function updateMuteUI() {
    el.muteBtn.classList.toggle('active', state.isMuted);
    el.muteIconOn.style.display = state.isMuted ? 'none' : 'block';
    el.muteIconOff.style.display = state.isMuted ? 'block' : 'none';
    el.muteLabel.textContent = state.isMuted ? '음소거 해제' : '음소거';
  }

  el.acceptCallBtn.onclick = async () => {
    V.stopRingtone(); V.ensureAudioContext(state.isSpeakerOn); V.playChimeTone('connect');
    state.callActive = true; state.isMuted = false; el.transcriptBox.innerHTML = ''; updateMuteUI();
    showScreen('activeCallScreen');
    state.callStartTs = Date.now(); el.callTimer.textContent = '00:00'; clearInterval(state.timerInterval);
    state.timerInterval = setInterval(() => {
      const s = Math.floor((Date.now() - state.callStartTs) / 1000);
      el.callTimer.textContent = `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
    }, 1000);
    await V.startCallSession(state, uiHooks);
  };

  el.muteBtn.onclick = () => { state.isMuted = !state.isMuted; updateMuteUI(); V.toggleMute(state, uiHooks); };
  el.speakerBtn.onclick = () => { state.isSpeakerOn = !state.isSpeakerOn; el.speakerBtn.classList.toggle('active', state.isSpeakerOn); V.setSpeaker(state.isSpeakerOn); };
  el.captionToggleBtn.onclick = () => { state.showCaptions = !state.showCaptions; el.captionToggleBtn.classList.toggle('active', state.showCaptions); el.transcriptBox.classList.toggle('hidden', !state.showCaptions); };
  el.toggleAssistBtn.onclick = () => { const o = el.textAssistBar.classList.toggle('open'); el.toggleAssistBtn.textContent = o ? '직접 글자로 말 걸기 닫기' : '직접 글자로 말 걸기 열기'; };
  const sendAssist = async () => { const t = el.assistTextInput.value.trim(); if (!t || !state.callActive) return; el.assistTextInput.value = ''; uiHooks.addTranscript('child', t); await V.sendAssist(t, state, uiHooks); };
  el.assistSendBtn.onclick = sendAssist; el.assistTextInput.onkeydown = (e) => { if (e.key === 'Enter') sendAssist(); };

  el.endCallBtn.onclick = () => {
    state.callActive = false; stopWaiting(); clearInterval(state.timerInterval); V.stopAll();
    if (state.wakeLock) { try { state.wakeLock.release(); } catch (e) {} state.wakeLock = null; }
    V.playChimeTone('end'); showScreen('setupScreen');
  };

  function initSnow() {
    const c = $('snowCanvas'), ctx = c.getContext('2d'); let w, h; const f = [];
    const r = () => { w = c.width = c.offsetWidth; h = c.height = c.offsetHeight; };
    r(); window.addEventListener('resize', r);
    for (let i = 0; i < 34; i++) f.push({ x: Math.random()*w, y: Math.random()*h, r: Math.random()*2.4+1.1, s: Math.random()*0.7+0.35, d: Math.random()*0.6-0.3, a: Math.random()*0.5+0.25 });
    (function draw() {
      ctx.clearRect(0, 0, w, h);
      for (const k of f) {
        ctx.beginPath(); ctx.arc(k.x, k.y, k.r, 0, Math.PI*2); ctx.fillStyle = `rgba(255,255,255,${k.a})`; ctx.fill();
        k.y += k.s; k.x += k.d; if (k.y > h) { k.y = -4; k.x = Math.random()*w; } if (k.x > w) k.x = 0; if (k.x < 0) k.x = w;
      }
      requestAnimationFrame(draw);
    })();
  }

  if ('speechSynthesis' in window) { window.speechSynthesis.getVoices(); window.speechSynthesis.onvoiceschanged = populateVoices; }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  try {
    const c = document.createElement('canvas'); c.width = 180; c.height = 180; const x = c.getContext('2d');
    const g = x.createLinearGradient(0,0,180,180); g.addColorStop(0,'#d62828'); g.addColorStop(1,'#9c1a1a');
    x.fillStyle = g; x.fillRect(0,0,180,180);
    x.fillStyle = '#ffd1b3'; x.beginPath(); x.arc(90,98,44,0,Math.PI*2); x.fill();
    x.fillStyle = '#fff'; x.beginPath(); x.arc(90,118,46,0,Math.PI); x.fill();
    x.fillStyle = '#e63946'; x.beginPath(); x.moveTo(42,74); x.quadraticCurveTo(90,18,138,74); x.closePath(); x.fill();
    x.fillStyle = '#fff'; x.fillRect(40,68,100,18); x.beginPath(); x.arc(136,48,12,0,Math.PI*2); x.fill();
    x.fillStyle = '#3b2820'; x.beginPath(); x.arc(74,94,4,0,Math.PI*2); x.arc(106,94,4,0,Math.PI*2); x.fill();
    x.fillStyle = '#f28482'; x.beginPath(); x.arc(90,104,7,0,Math.PI*2); x.fill();
    $('appleTouchIcon').href = c.toDataURL('image/png');
  } catch (e) {}

  loadSettings(); initSnow();
})();