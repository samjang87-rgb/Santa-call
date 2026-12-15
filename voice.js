window.SantaVoice = (() => {
  let app = null;

  function bindApp(context) {
    app = context;
  }

  function isMaleKoreanVoice(v) {
    const n = (v.name + ' ' + v.voiceURI).toLowerCase();
    return n.includes('koc') || n.includes('kod') || n.includes('male') || n.includes('남') ||
           n.includes('joon') || n.includes('jinho') || n.includes('minho') || n.includes('hyun');
  }

  function friendlyVoiceLabel(v) {
    const raw = v.name || v.voiceURI;
    const low = raw.toLowerCase();
    if (low.includes('koc')) return `👨 한국어 남성 1 (${raw})`;
    if (low.includes('kod')) return `👨 한국어 남성 2 (${raw})`;
    if (low.includes('ism') || low.includes('kob') || low.includes('female') || low.includes('여')) {
      return `👩 한국어 여성 (${raw})`;
    }
    return isMaleKoreanVoice(v) ? `👨 ${raw}` : raw;
  }

  function getBestKoreanVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ko'));
    if (!voices.length) return null;
    if (app.state.ttsVoiceUri) {
      const picked = voices.find(v => v.voiceURI === app.state.ttsVoiceUri);
      if (picked) return picked;
    }
    return voices.find(isMaleKoreanVoice) || voices[0];
  }

  function populateTtsVoices() {
    if (!app || !('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ko'));
    const select = app.el.ttsVoiceSelect;
    select.innerHTML = '';
    if (!voices.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '기본 한국어 음성 (자동)';
      select.appendChild(opt);
      return;
    }
    const sorted = [...voices].sort((a, b) => (isMaleKoreanVoice(b) ? 1 : 0) - (isMaleKoreanVoice(a) ? 1 : 0));
    sorted.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = friendlyVoiceLabel(v);
      select.appendChild(opt);
    });
    const best = getBestKoreanVoice();
    if (best) select.value = best.voiceURI;
  }

  function previewTts(name, pitch, rate, voiceURI) {
    if (!('speechSynthesis' in window)) {
      alert('이 브라우저는 기기 음성 합성을 지원하지 않습니다.');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(`허허허~ 우리 ${name} 안녕! 북극 산타 할아버지란다.`);
    utter.lang = 'ko-KR';
    utter.pitch = pitch;
    utter.rate = rate;
    const chosen = window.speechSynthesis.getVoices().find(v => v.voiceURI === voiceURI);
    if (chosen) utter.voice = chosen;
    window.speechSynthesis.speak(utter);
  }

  function ensureAudioContext() {
    const s = app.state;
    if (!s.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      s.audioCtx = new AudioCtx();
    }
    if (s.audioCtx.state === 'suspended') s.audioCtx.resume();
    if (!s.playbackGain) {
      const comp = s.audioCtx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 4;
      s.playbackGain = s.audioCtx.createGain();
      s.playbackGain.gain.value = s.isSpeakerOn ? 1.25 : 0.7;
      s.playbackGain.connect(comp);
      comp.connect(s.audioCtx.destination);
    }
    return s.audioCtx;
  }

  function playBellNote(freq, startTime, duration) {
    const ctx = ensureAudioContext();
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 2, startTime);
    const g2 = ctx.createGain();
    g2.gain.value = 0.22;
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.28, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc1.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ctx.destination);
    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + duration + 0.02);
    osc2.stop(startTime + duration + 0.02);
  }

  function playJingleBellsLoop() {
    if (!app.state.ringActive) return;
    const ctx = ensureAudioContext();
    const now = ctx.currentTime + 0.05;
    const E5 = 659.25, G5 = 783.99, C5 = 523.25, D5 = 587.33;
    const notes = [
      [E5, 0.0, 0.22], [E5, 0.24, 0.22], [E5, 0.48, 0.44],
      [E5, 0.98, 0.22], [E5, 1.22, 0.22], [E5, 1.46, 0.44],
      [E5, 1.96, 0.22], [G5, 2.20, 0.22], [C5, 2.44, 0.28], [D5, 2.74, 0.18],
      [E5, 2.94, 0.72]
    ];
    notes.forEach(([f, o, d]) => playBellNote(f, now + o, d));
  }

  function startRingtone() {
    stopRingtone();
    app.state.ringActive = true;
    playJingleBellsLoop();
    app.state.ringInterval = setInterval(playJingleBellsLoop, 4200);
    if (navigator.vibrate) {
      const vib = () => navigator.vibrate([350, 200, 350, 500]);
      vib();
      app.state.vibrateInterval = setInterval(vib, 2000);
    }
  }

  function stopRingtone() {
    app.state.ringActive = false;
    if (app.state.ringInterval) { clearInterval(app.state.ringInterval); app.state.ringInterval = null; }
    if (app.state.vibrateInterval) { clearInterval(app.state.vibrateInterval); app.state.vibrateInterval = null; }
    if (navigator.vibrate) navigator.vibrate(0);
  }

  function playChimeTone(type) {
    try {
      const ctx = ensureAudioContext();
      const now = ctx.currentTime;
      if (type === 'connect') {
        playBellNote(523.25, now, 0.15);
        playBellNote(783.99, now + 0.12, 0.25);
      } else {
        playBellNote(440, now, 0.14);
        playBellNote(329.63, now + 0.13, 0.26);
      }
    } catch (e) {}
  }

  async function startGeminiLiveSession(modelId) {
    const s = app.state;
    app.setAiUiState('', '북극 산타(Gemini)와 연결 중...');
    s.setupDone = false;

    if (!s.micStream) {
      try {
        if (!window.isSecureContext) throw new Error('HTTPS 환경이 필요합니다.');
        s.micStream = await navigator.mediaDevices.getUser