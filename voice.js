window.SantaVoice = (() => {
  let audioCtx = null, playbackGain = null, ringInterval = null, vibrateInterval = null, ringActive = false;
  let ws = null, micStream = null, micCtx = null, micSource = null, micWorklet = null, micScript = null;
  let nextPlayTime = 0, activeSources = new Set(), setupDone = false, modelFallbackTried = [];
  let rtcPc = null, rtcDc = null, rtcAudioEl = null;
  let recognition = null, isSpeakingTts = false, currentAudioEl = null, chatHistory = [], demoStep = 0;

  function ensureAudioContext(isSpeakerOn) {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    if (!playbackGain) {
      const comp = audioCtx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4;
      playbackGain = audioCtx.createGain();
      playbackGain.gain.value = isSpeakerOn ? 1.25 : 0.7;
      playbackGain.connect(comp); comp.connect(audioCtx.destination);
    }
    return audioCtx;
  }

  function playBellNote(freq, start, dur) {
    const ctx = ensureAudioContext(true);
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o1.type = 'sine'; o1.frequency.setValueAtTime(freq, start);
    o2.type = 'triangle'; o2.frequency.setValueAtTime(freq * 2, start);
    g2.gain.value = 0.22;
    g.gain.setValueAtTime(0.001, start);
    g.gain.exponentialRampToValueAtTime(0.28, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(ctx.destination);
    o1.start(start); o2.start(start); o1.stop(start + dur + 0.02); o2.stop(start + dur + 0.02);
  }

  function playJingleBellsLoop() {
    if (!ringActive) return;
    const now = ensureAudioContext(true).currentTime + 0.05;
    const E5 = 659.25, G5 = 783.99, C5 = 523.25, D5 = 587.33;
    [[E5,0,0.22],[E5,0.24,0.22],[E5,0.48,0.44],[E5,0.98,0.22],[E5,1.22,0.22],[E5,1.46,0.44],
     [E5,1.96,0.22],[G5,2.2,0.22],[C5,2.44,0.28],[D5,2.74,0.18],[E5,2.94,0.72]]
     .forEach(([f, o, d]) => playBellNote(f, now + o, d));
  }

  function startRingtone() {
    stopRingtone(); ringActive = true; playJingleBellsLoop();
    ringInterval = setInterval(playJingleBellsLoop, 4200);
    if (navigator.vibrate) {
      const vib = () => navigator.vibrate([350, 200, 350, 500]);
      vib(); vibrateInterval = setInterval(vib, 2000);
    }
  }

  function stopRingtone() {
    ringActive = false;
    if (ringInterval) { clearInterval(ringInterval); ringInterval = null; }
    if (vibrateInterval) { clearInterval(vibrateInterval); vibrateInterval = null; }
    if (navigator.vibrate) navigator.vibrate(0);
  }

  function playChimeTone(type) {
    try {
      const now = ensureAudioContext(true).currentTime;
      if (type === 'connect') { playBellNote(523.25, now, 0.15); playBellNote(783.99, now + 0.12, 0.25); }
      else { playBellNote(440, now, 0.14); playBellNote(329.63, now + 0.13, 0.26); }
    } catch (e) {}
  }

  function isMaleKoreanVoice(v) {
    const n = (v.name + ' ' + v.voiceURI).toLowerCase();
    return n.includes('koc') || n.includes('kod') || n.includes('male') || n.includes('남') ||
           n.includes('joon') || n.includes('jinho') || n.includes('minho') || n.includes('hyun');
  }

  function getBestKoreanVoice(ttsVoiceUri) {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ko'));
    if (!voices.length) return null;
    if (ttsVoiceUri) { const p = voices.find(v => v.voiceURI === ttsVoiceUri); if (p) return p; }
    return voices.find(isMaleKoreanVoice) || voices[0];
  }

  async function testApiKey(provider, apiKey) {
    try {
      if (provider === 'gemini') {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
        const d = await r.json();
        return r.ok ? { ok: true, msg: '✅ Gemini API 키 확인 완료!' } : { ok: false, msg: '❌ 오류: ' + (d.error?.message || r.status) };
      }
      const r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${apiKey}` } });
      const d = await r.json();
      return r.ok ? { ok: true, msg: '✅ ChatGPT(OpenAI) API 키 확인 완료!' } : { ok: false, msg: '❌ 오류: ' + (d.error?.message || r.status) };
    } catch (e) {
      return { ok: false, msg: '❌ 네트워크 오류: 인터넷 연결을 확인하세요.' };
    }
  }

  function buildPrompt(st) {
    return [
      '당신은 북극 산타 마을에 사는 70대의 인자하고 푸근한 산타 할아버지입니다.',
      '음성 연기 지시: 나이가 지긋한 할아버지처럼 굵고 따뜻한 중저음 목소리로, 급하지 않게 여유 있고 다정하게 말하세요.',
      '반드시 자연스러운 한국어 표준어로만 말하세요. "허허허~" 웃음소리를 가끔 섞고, 존댓말과 반말이 섞인 따뜻한 할아버지 말투를 쓰세요.',
      `아이 이름: "${st.childName}", 나이: ${st.childAge}살, 올해 잘한 일: "${st.praise}", 원하는 선물: "${st.gift}".`,
      '1. 연결되면 먼저 아이 이름을 부르며 인사하세요. 2. 잘한 일을 폭풍 칭찬하세요. 3. 크리스마스이브 밤에 루돌프 썰매 타고 원하는 선물을 주러 가겠다고 약속하세요.',
      `4. ${st.childAge}살 눈높이에 맞춰 한 번에 1~2문장으로 짧고 명확하게 말하고 짧은 질문을 해주세요.`
    ].join('\n');
  }

  async function startCallSession(st, ui) {
    chatHistory = []; demoStep = 0; modelFallbackTried = [];
    if (st.provider === 'gemini' && st.geminiApiKey) {
      if (st.geminiMode === 'realtime') await startGeminiLive(st.liveModel, st, ui);
      else await startStandardCall('gemini', st, ui);
    } else if (st.provider === 'openai' && st.openaiApiKey) {
      if (st.openaiMode === 'realtime') await startOpenAiRealtime(st, ui);
      else await startStandardCall('openai', st, ui);
    } else {
      await startStandardCall('demo', st, ui);
    }
  }

  async function startGeminiLive(modelId, st, ui) {
    ui.setStatus('', '북극 산타(Gemini)와 연결 중...');
    setupDone = false;
    if (!micStream) {
      try {
        if (!window.isSecureContext) throw new Error('HTTPS 환경이 필요합니다.');
        micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      } catch (err) {
        ui.addTranscript('santa', `마이크 연결 실패(${err.message}). 표준 모드로 전환합니다.`);
        await startStandardCall(st.geminiApiKey ? 'gemini' : 'demo', st, ui); return;
      }
    }
    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(st.geminiApiKey)}`;
    const sock = new WebSocket(url); ws = sock;
    let outAcc = '', inAcc = '';

    sock.onopen = () => {
      const speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName: st.voiceName || 'Algenib' } } };
      if (!modelId.startsWith('gemini-2.5')) speechConfig.languageCode = 'ko-KR';
      const payload = {
        setup: {
          model: `models/${modelId}`,
          generationConfig: { responseModalities: ['AUDIO'], speechConfig },
          systemInstruction: { parts: [{ text: buildPrompt(st) }] },
          inputAudioTranscription: {}, outputAudioTranscription: {},
        }
      };
      if (modelId === 'gemini-4-live') payload.setup.generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
      sock.send(JSON.stringify(payload));
    };

    sock.onmessage = async (ev) => {
      if (!st.callActive || ws !== sock) return;
      const raw = typeof ev.data === 'string' ? ev.data : (ev.data instanceof Blob ? await ev.data.text() : '');
      if (!raw) return;
      let msg; try { msg = JSON.parse(raw); } catch (e) { return; }

      if (msg.setupComplete) {
        setupDone = true; ui.setStatus('speaking', '산타 할아버지가 인사를 준비 중이에요');
        await startMicStream(sock, st);
        sock.send(JSON.stringify({
          clientContent: { turns: [{ role: 'user', parts: [{ text: `(전화 연결됨) 지금 ${st.childName} 어린이가 전화를 받았어요! 산타 할아버지가 먼저 이름을 다정하게 부르며 첫인사를 건네주세요.` }] }], turnComplete: true }
        }));
        return;
      }
      if (msg.serverContent) {
        const sc = msg.serverContent;
        if (sc.interrupted) { stopQueuedAudio(); ui.finalize('santa'); outAcc = ''; ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); }
        if (sc.inputTranscription?.text) { inAcc += sc.inputTranscription.text; ui.addTranscript('child', inAcc, true); }
        if (sc.outputTranscription?.text) { outAcc += sc.outputTranscription.text; ui.addTranscript('santa', outAcc, true); }
        if (sc.modelTurn?.parts) {
          for (const p of sc.modelTurn.parts) {
            if (p.inlineData?.data) {
              ui.setStatus('speaking', '산타 할아버지가 말씀 중이에요 🎅');
              if (inAcc) { ui.finalize('child'); inAcc = ''; }
              playPcm24k(p.inlineData.data, st, ui);
            }
          }
        }
        if (sc.turnComplete) {
          ui.finalize('santa'); outAcc = '';
          const wait = Math.max(0, (nextPlayTime - ensureAudioContext(st.isSpeakerOn).currentTime) * 1000);
          setTimeout(() => { if (st.callActive && activeSources.size === 0) ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); }, wait + 120);
        }
      }
    };

    sock.onclose = async (ev) => {
      if (!st.callActive || ws !== sock) return;
      if (!setupDone) {
        modelFallbackTried.push(modelId);
        const next = ['gemini-4-live', 'gemini-3.8-live', 'gemini-2.5-flash-native-audio-preview-12-2025'].find(m => !modelFallbackTried.includes(m));
        if (next) { await startGeminiLive(next, st, ui); return; }
        ui.addTranscript('santa', `Gemini Live 연결이 원활하지 않아(${ev.code}) 표준 모드로 전환합니다.`);
        stopMicStream(false); await startStandardCall('gemini', st, ui);
      } else ui.setStatus('', '통화가 종료되었습니다');
    };
  }

  async function startOpenAiRealtime(st, ui) {
    ui.setStatus('', '북극 산타(ChatGPT)와 연결 중...');
    try {
      if (!window.isSecureContext) throw new Error('HTTPS 환경이 필요합니다.');
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const tRes = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${st.openaiApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expires_after: { anchor: 'created_at', seconds: 120 },
          session: {
            type: 'realtime', model: st.openaiRealtimeModel || 'gpt-realtime-2.1-mini', instructions: buildPrompt(st),
            audio: { input: { transcription: { model: 'gpt-4o-mini-transcribe', language: 'ko' }, turn_detection: { type: 'semantic_vad', interrupt_response: true } }, output: { voice: st.openaiVoice || 'ash' } }
          }
        })
      });
      if (!tRes.ok) throw new Error(`인증 오류(${tRes.status})`);
      const tData = await tRes.json();
      const eKey = tData.value || tData.client_secret?.value;
      if (!eKey) throw new Error('세션 토큰 발급 실패');

      const pc = new RTCPeerConnection(); rtcPc = pc;
      const aEl = document.createElement('audio'); aEl.autoplay = true; aEl.playsInline = true;
      aEl.volume = st.isSpeakerOn ? 1.0 : 0.45; rtcAudioEl = aEl;
      pc.ontrack = (e) => { aEl.srcObject = e.streams[0]; aEl.play().catch(() => {}); };
      micStream.getTracks().forEach(t => pc.addTrack(t, micStream));
      const dc = pc.createDataChannel('oai-events'); rtcDc = dc;
      let santaAcc = '';

      dc.onopen = () => {
        if (!st.callActive) return;
        ui.setStatus('speaking', '산타 할아버지가 인사를 준비 중이에요');
        dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `(전화 연결됨) 지금 ${st.childName} 어린이가 전화를 받았어요! 산타 할아버지가 먼저 이름을 다정하게 부르며 첫인사를 건네주세요.` }] } }));
        dc.send(JSON.stringify({ type: 'response.create' }));
      };
      dc.onmessage = (ev) => {
        if (!st.callActive) return;
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.type === 'response.created') { santaAcc = ''; ui.setStatus('speaking', '산타 할아버지가 말씀 중이에요 🎅'); }
        else if (m.type === 'response.output_audio_transcript.delta' && m.delta) { santaAcc += m.delta; ui.addTranscript('santa', santaAcc, true); }
        else if (m.type === 'response.output_audio_transcript.done' || m.type === 'response.done') { ui.finalize('santa'); santaAcc = ''; ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); }
        else if (m.type === 'input_audio_buffer.speech_started') ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`);
        else if (m.type === 'conversation.item.input_audio_transcription.completed' && m.transcript) ui.addTranscript('child', m.transcript);
      };

      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      const sdpRes = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST', headers: { Authorization: `Bearer ${eKey}`, 'Content-Type': 'application/sdp' }, body: offer.sdp
      });
      if (!sdpRes.ok) throw new Error(`WebRTC 오류(${sdpRes.status})`);
      const ans = await sdpRes.text();
      if (st.callActive) await pc.setRemoteDescription({ type: 'answer', sdp: ans });
    } catch (err) {
      ui.addTranscript('santa', `ChatGPT 실시간 연결 오류(${err.message}). 표준 모드로 전환합니다.`);
      cleanupRtc(); await startStandardCall('openai', st, ui);
    }
  }

  function cleanupRtc() {
    if (rtcDc) { try { if (rtcDc.readyState === 'open') rtcDc.send(JSON.stringify({ type: 'session.close' })); rtcDc.close(); } catch (e) {} rtcDc = null; }
    if (rtcPc) { try { rtcPc.close(); } catch (e) {} rtcPc = null; }
    if (rtcAudioEl) { try { rtcAudioEl.pause(); rtcAudioEl.srcObject = null; } catch (e) {} rtcAudioEl = null; }
  }

  async function startMicStream(sock, st) {
    stopMicStream(false);
    const AC = window.AudioContext || window.webkitAudioContext;
    micCtx = new AC(); if (micCtx.state === 'suspended') await micCtx.resume();
    micSource = micCtx.createMediaStreamSource(micStream);
    const send = (f32) => {
      if (!st.callActive || st.isMuted || !sock || sock.readyState !== 1) return;
      const ds = resample(f32, micCtx.sampleRate, 16000), i16 = toInt16(ds);
      sock.send(JSON.stringify({ realtimeInput: { audio: { data: bufToB64(i16.buffer), mimeType: 'audio/pcm;rate=16000' } } }));
    };
    if (micCtx.audioWorklet) {
      try {
        const code = `class P extends AudioWorkletProcessor{constructor(){super();this.b=[];}process(i){const c=i[0]?.[0];if(c){for(let k=0;k<c.length;k++)this.b.push(c[k]);if(this.b.length>=2048){this.port.postMessage(new Float32Array(this.b));this.b=[];}}return true;}}registerProcessor('mic-pcm',P);`;
        const u = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
        await micCtx.audioWorklet.addModule(u); URL.revokeObjectURL(u);
        micWorklet = new AudioWorkletNode(micCtx, 'mic-pcm'); micWorklet.port.onmessage = e => send(e.data);
        const sg = micCtx.createGain(); sg.gain.value = 0; micSource.connect(micWorklet); micWorklet.connect(sg); sg.connect(micCtx.destination);
        return;
      } catch (e) {}
    }
    micScript = micCtx.createScriptProcessor(4096, 1, 1);
    micScript.onaudioprocess = e => send(e.inputBuffer.getChannelData(0));
    const sg = micCtx.createGain(); sg.gain.value = 0; micSource.connect(micScript); micScript.connect(sg); sg.connect(micCtx.destination);
  }

  function stopMicStream(stopTracks) {
    if (micWorklet) { try { micWorklet.disconnect(); } catch (e) {} micWorklet = null; }
    if (micScript) { try { micScript.disconnect(); } catch (e) {} micScript = null; }
    if (micSource) { try { micSource.disconnect(); } catch (e) {} micSource = null; }
    if (micCtx) { try { micCtx.close(); } catch (e) {} micCtx = null; }
    if (stopTracks && micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
  }

  function playPcm24k(b64, st, ui) {
    const ctx = ensureAudioContext(st.isSpeakerOn);
    const bytes = b64ToBytes(b64), i16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const f32 = new Float32Array(i16.length); for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
    const ab = ctx.createBuffer(1, f32.length, 24000); ab.copyToChannel(f32, 0);
    const src = ctx.createBufferSource(); src.buffer = ab; src.connect(playbackGain);
    const now = ctx.currentTime; if (nextPlayTime < now) nextPlayTime = now + 0.04;
    src.start(nextPlayTime); nextPlayTime += ab.duration; activeSources.add(src);
    src.onended = () => { activeSources.delete(src); if (activeSources.size === 0 && st.callActive) ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); };
  }

  function stopQueuedAudio() { activeSources.forEach(s => { try { s.stop(); } catch (e) {} }); activeSources.clear(); nextPlayTime = 0; }

  async function startStandardCall(eng, st, ui) {
    ui.setStatus('speaking', '산타 할아버지가 말씀 중이에요 🎅');
    const op = `(전화 연결됨) 지금 ${st.childName} 어린이가 전화를 받았어요! 산타 할아버지가 먼저 이름을 부르며 인사하고, ${st.praise}를 칭찬해 주세요.`;
    const reply = eng === 'gemini' ? await askGemini(op, st) : eng === 'openai' ? await askOpenAi(op, st)
      : `허허허~ 우리 ${st.childName} 안녕! 북극 산타 할아버지란다. ${st.childName}가 ${st.childAge}살이 되어서 ${st.praise}도 아주 잘한다고 들었어, 정말 최고네!`;
    if (!st.callActive) return;
    ui.addTranscript('santa', reply);
    await speakReply(reply, eng, st, ui);
    if (st.callActive) startRecognition(eng, st, ui);
  }

  function startRecognition(eng, st, ui) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { ui.setStatus('listening', '음성인식 미지원 브라우저 · 하단 입력 이용'); ui.openAssist(); return; }
    if (recognition) { try { recognition.abort(); } catch (e) {} }
    const rec = new SR(); rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false; recognition = rec;
    let finalTxt = '';
    rec.onstart = () => { if (st.callActive && !isSpeakingTts && !st.isMuted) ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalTxt += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
      }
      if (interim || finalTxt) ui.addTranscript('child', finalTxt || interim, true);
    };
    rec.onend = async () => {
      if (!st.callActive) return;
      const said = finalTxt.trim(); finalTxt = '';
      if (said && !st.isMuted) { ui.finalize('child'); await handleTextTurn(said, eng, st, ui); }
      else if (!isSpeakingTts && !st.isMuted) setTimeout(() => { if (st.callActive && !isSpeakingTts && !st.isMuted) try { rec.start(); } catch (e) {} }, 300);
    };
    rec.onerror = (e) => {
      if (!st.callActive) return;
      if (e.error === 'not-allowed') { ui.setStatus('', '마이크 권한이 거부되었어요'); ui.openAssist(); return; }
      if (!isSpeakingTts && !st.isMuted && e.error !== 'aborted') setTimeout(() => { if (st.callActive && !isSpeakingTts && !st.isMuted) try { rec.start(); } catch (err) {} }, 600);
    };
    if (!st.isMuted && !isSpeakingTts) try { rec.start(); } catch (e) {}
  }

  async function handleTextTurn(txt, eng, st, ui) {
    if (!st.callActive) return;
    ui.setStatus('', '산타 할아버지가 생각 중이에요...');
    const reply = eng === 'gemini' ? await askGemini(txt, st) : eng === 'openai' ? await askOpenAi(txt, st) : demoReply(txt, st);
    if (!st.callActive) return;
    ui.addTranscript('santa', reply);
    await speakReply(reply, eng, st, ui);
    if (st.callActive && !st.isMuted && recognition) try { recognition.start(); } catch (e) {}
  }

  async function askGemini(msg, st) {
    chatHistory.push({ role: 'user', parts: [{ text: msg }] });
    for (const m of ['gemini-3.8-flash', 'gemini-2.5-flash']) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(st.geminiApiKey)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: buildPrompt(st) }] }, contents: chatHistory, generationConfig: { temperature: 0.85, maxOutputTokens: 160 } })
        });
        if (!r.ok) continue;
        const t = (await r.json())?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (t) { chatHistory.push({ role: 'model', parts: [{ text: t }] }); return t; }
      } catch (e) {}
    }
    return demoReply(msg, st);
  }

  async function askOpenAi(msg, st) {
    const msgs = [{ role: 'system', content: buildPrompt(st) }, ...chatHistory.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.parts[0].text })), { role: 'user', content: msg }];
    chatHistory.push({ role: 'user', parts: [{ text: msg }] });
    for (const m of [...new Set([st.openaiChatModel || 'gpt-4o-mini', 'gpt-4o-mini'])]) {
      try {
        const r = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST', headers: { Authorization: `Bearer ${st.openaiApiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: m, messages: msgs, max_completion_tokens: 180, temperature: 0.85 })
        });
        if (!r.ok) continue;
        const t = (await r.json())?.choices?.[0]?.message?.content?.trim();
        if (t) { chatHistory.push({ role: 'model', parts: [{ text: t }] }); return t; }
      } catch (e) {}
    }
    return demoReply(msg, st);
  }

  function demoReply(t, st) {
    demoStep += 1;
    if (t.includes('안녕') || t.includes('여보세요')) return `허허허~ 목소리도 씩씩하구나! 우리 ${st.childName}는 오늘도 ${st.praise} 잘 지켰나요?`;
    if (t.includes('선물') || t.includes(st.gift.slice(0, 2))) return `맞아! 수첩에 ${st.childName}가 갖고 싶어 하는 '${st.gift}' 적혀 있단다! 허허허, 크리스마스이브에 꼭 가져다줄게!`;
    if (demoStep === 1) return `와, 기특하구나! 우리 ${st.childName}가 크리스마스에 '${st.gift}' 받고 싶다고 들었는데 맞지요?`;
    if (demoStep === 2) return `허허허~ ${st.praise}도 잘하는 착한 어린이라서 루돌프 썰매 타고 '${st.gift}' 선물 주러 꼭 갈게!`;
    return `허허허~ 우리 ${st.childName} 사랑해요! 선물 챙겨서 곧 갈 테니 오늘 밤도 일찍 코 자야 해~`;
  }

  async function speakReply(text, eng, st, ui) {
    if (eng === 'openai' && st.useOpenAiTts && st.openaiApiKey) {
      isSpeakingTts = true; if (recognition) try { recognition.abort(); } catch (e) {}
      ui.setStatus('speaking', '산타 할아버지가 말씀 중이에요 🎅');
      try {
        const r = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST', headers: { Authorization: `Bearer ${st.openaiApiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: st.openaiVoice || 'ash', input: text, instructions: '70대 인자한 한국인 할아버지처럼 굵고 따뜻한 중저음으로 여유 있게 한국어 표준어로 말하세요.', response_format: 'mp3' })
        });
        if (!r.ok) throw new Error();
        const url = URL.createObjectURL(await r.blob());
        await new Promise((res) => {
          const a = new Audio(url); currentAudioEl = a; a.volume = st.isSpeakerOn ? 1.0 : 0.45;
          a.onended = a.onerror = () => { URL.revokeObjectURL(url); currentAudioEl = null; res(); };
          a.play().catch(() => res());
        });
        isSpeakingTts = false;
        if (st.callActive) ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`);
        return;
      } catch (e) { isSpeakingTts = false; }
    }
    await new Promise((res) => {
      if (!('speechSynthesis' in window)) { res(); return; }
      window.speechSynthesis.cancel(); isSpeakingTts = true;
      if (recognition) try { recognition.abort(); } catch (e) {}
      ui.setStatus('speaking', '산타 할아버지가 말씀 중이에요 🎅');
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR'; u.pitch = st.ttsPitch; u.rate = st.ttsRate; u.volume = st.isSpeakerOn ? 1.0 : 0.45;
      const v = getBestKoreanVoice(st.ttsVoiceUri); if (v) u.voice = v;
      u.onend = u.onerror = () => { isSpeakingTts = false; if (st.callActive) ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); res(); };
      window.speechSynthesis.speak(u);
    });
  }

  async function sendAssist(text, st, ui) {
    if (ws && ws.readyState === 1 && setupDone) {
      ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }));
    } else if (rtcDc && rtcDc.readyState === 'open') {
      rtcDc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }));
      rtcDc.send(JSON.stringify({ type: 'response.create' }));
    } else {
      const eng = (st.provider === 'gemini' && st.geminiApiKey) ? 'gemini' : (st.provider === 'openai' && st.openaiApiKey) ? 'openai' : 'demo';
      await handleTextTurn(text, eng, st, ui);
    }
  }

  function toggleMute(st, ui) {
    if (micStream) micStream.getAudioTracks().forEach(t => { t.enabled = !st.isMuted; });
    if (st.isMuted) { if (recognition) try { recognition.abort(); } catch (e) {} ui.setStatus('', '내 마이크가 음소거되었어요'); }
    else { if (recognition && !isSpeakingTts) try { recognition.start(); } catch (e) {} ui.setStatus('listening', `${st.childName}의 말을 듣고 있어요 🎤`); }
  }

  function setSpeaker(on) {
    const v = on ? 1.0 : 0.45;
    if (playbackGain) playbackGain.gain.value = on ? 1.25 : 0.65;
    if (rtcAudioEl) rtcAudioEl.volume = v;
    if (currentAudioEl) currentAudioEl.volume = v;
  }

  function stopAll() {
    stopRingtone(); stopQueuedAudio(); stopMicStream(true); cleanupRtc();
    if (ws) { try { ws.close(); } catch (e) {} ws = null; }
    if (recognition) { try { recognition.abort(); } catch (e) {} recognition = null; }
    if (currentAudioEl) { try { currentAudioEl.pause(); } catch (e) {} currentAudioEl = null; }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  function resample(inp, from, to) {
    if (from === to) return inp;
    const ratio = from / to, out = new Float32Array(Math.round(inp.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const s = i * ratio, a = Math.floor(s), b = Math.min(a + 1, inp.length - 1), f = s - a;
      out[i] = inp[a] * (1 - f) + inp[b] * f;
    }
    return out;
  }
  function toInt16(f32) { const o = new Int16Array(f32.length); for (let i = 0; i < f32.length; i++) { const s = Math.max(-1, Math.min(1, f32[i])); o[i] = s < 0 ? s * 0x8000 : s * 0x7FFF; } return o; }
  function bufToB64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToBytes(b64) { const bin = atob(b64), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

  return {
    ensureAudioContext, startRingtone, stopRingtone, playChimeTone,
    isMaleKoreanVoice, getBestKoreanVoice, testApiKey,
    startCallSession, sendAssist, toggleMute, setSpeaker, stopAll
  };
})();