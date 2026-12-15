(() => {
  const rt = {
    ws: null, micStream: null, micCtx: null, micSource: null, workletNode: null, scriptNode: null,
    nextPlayTime: 0, activeSources: new Set(), setupDone: false, fallbackTried: [],
    rtcPc: null, rtcDc: null, rtcAudioEl: null,
    recognition: null, isSpeakingTts: false, currentAudioEl: null, chatHistory: [], demoStep: 0,
  };

  const ui = () => window.SantaUI;

  async function start() {
    const s = ui().state;
    rt.chatHistory = [];
    rt.demoStep = 0;
    rt.fallbackTried = [];

    if (s.provider === 'gemini' && s.geminiApiKey) {
      if (s.geminiMode === 'realtime') await startGeminiLive(s.liveModel);
      else await startStandardCall('gemini');
    } else if (s.provider === 'openai' && s.openaiApiKey) {
      if (s.openaiMode === 'realtime') await startOpenAiRealtime();
      else await startStandardCall('openai');
    } else {
      await startStandardCall('demo');
    }
  }

  function stop() {
    stopAllQueuedAudio();
    stopMicStreaming(true);
    cleanupOpenAiRtc();
    if (rt.ws) { try { rt.ws.close(); } catch (e) {} rt.ws = null; }
    if (rt.recognition) { try { rt.recognition.abort(); } catch (e) {} rt.recognition = null; }
    if (rt.currentAudioEl) { try { rt.currentAudioEl.pause(); } catch (e) {} rt.currentAudioEl = null; }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  function onMuteChanged(isMuted) {
    const s = ui().state;
    if (rt.micStream) rt.micStream.getAudioTracks().forEach(t => { t.enabled = !isMuted; });
    if (isMuted) {
      if (rt.recognition) try { rt.recognition.abort(); } catch (e) {}
      ui().setAiState('', '내 마이크가 음소거되었어요');
    } else {
      if (rt.recognition && !rt.isSpeakingTts) try { rt.recognition.start(); } catch (e) {}
      ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`);
    }
  }

  function onSpeakerChanged(isOn) {
    const vol = isOn ? 1.0 : 0.45;
    if (rt.rtcAudioEl) rt.rtcAudioEl.volume = vol;
    if (rt.currentAudioEl) rt.currentAudioEl.volume = vol;
  }

  async function sendText(text) {
    const s = ui().state;
    if (rt.ws && rt.ws.readyState === WebSocket.OPEN && rt.setupDone) {
      rt.ws.send(JSON.stringify({
        clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true }
      }));
    } else if (rt.rtcDc && rt.rtcDc.readyState === 'open') {
      rt.rtcDc.send(JSON.stringify({
        type: 'conversation.item.create',
        item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }
      }));
      rt.rtcDc.send(JSON.stringify({ type: 'response.create' }));
    } else {
      const eng = (s.provider === 'gemini' && s.geminiApiKey) ? 'gemini'
        : (s.provider === 'openai' && s.openaiApiKey) ? 'openai' : 'demo';
      await handleStandardMessage(text, eng);
    }
  }

  // ---------- Gemini Live ----------
  async function startGeminiLive(modelId) {
    const s = ui().state;
    ui().setAiState('', '북극 산타(Gemini)와 연결 중...');
    rt.setupDone = false;

    if (!rt.micStream) {
      try {
        if (!window.isSecureContext) throw new Error('HTTPS 환경이 필요합니다.');
        rt.micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
        });
      } catch (err) {
        ui().addTranscript('santa', `마이크 연결 실패 (${err.message}). 표준 모드로 전환합니다.`);
        await startStandardCall(s.geminiApiKey ? 'gemini' : 'demo');
        return;
      }
    }

    const ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(s.geminiApiKey)}`);
    rt.ws = ws;
    let outAcc = '', inAcc = '';

    ws.onopen = () => {
      const speechConfig = { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.voiceName || 'Algenib' } } };
      if (!modelId.startsWith('gemini-2.5')) speechConfig.languageCode = 'ko-KR';
      const setup = {
        model: `models/${modelId}`,
        generationConfig: { responseModalities: ['AUDIO'], speechConfig },
        systemInstruction: { parts: [{ text: ui().buildPrompt() }] },
        inputAudioTranscription: {}, outputAudioTranscription: {},
      };
      if (modelId === 'gemini-4-live') setup.generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
      ws.send(JSON.stringify({ setup }));
    };

    ws.onmessage = async (event) => {
      if (!s.callActive || rt.ws !== ws) return;
      const raw = typeof event.data === 'string' ? event.data : (event.data instanceof Blob ? await event.data.text() : '');
      if (!raw) return;
      let msg; try { msg = JSON.parse(raw); } catch (e) { return; }

      if (msg.setupComplete) {
        rt.setupDone = true;
        ui().setAiState('speaking', '산타 할아버지가 인사를 준비 중이에요');
        await startMicStreaming(ws);
        ws.send(JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text: `(전화 연결됨) 지금 ${s.childName} 어린이가 전화를 받았어요! 산타 할아버지가 먼저 ${s.childName}의 이름을 다정하게 부르며 반갑게 첫인사를 건네주세요.` }] }],
            turnComplete: true
          }
        }));
        return;
      }

      const sc = msg.serverContent;
      if (!sc) return;
      if (sc.interrupted) {
        stopAllQueuedAudio(); ui().finalizeTranscript('santa'); outAcc = '';
        ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`);
      }
      if (sc.inputTranscription?.text) { inAcc += sc.inputTranscription.text; ui().addTranscript('child', inAcc, true); }
      if (sc.outputTranscription?.text) { outAcc += sc.outputTranscription.text; ui().addTranscript('santa', outAcc, true); }
      if (sc.modelTurn?.parts) {
        for (const p of sc.modelTurn.parts) {
          if (p.inlineData?.data) {
            ui().setAiState('speaking', '산타 할아버지가 말씀 중이에요 🎅');
            if (inAcc) { ui().finalizeTranscript('child'); inAcc = ''; }
            schedulePcm24kAudio(p.inlineData.data);
          }
        }
      }
      if (sc.turnComplete) {
        ui().finalizeTranscript('santa'); outAcc = '';
        const { ctx } = ui().ensureAudioCtx();
        const waitMs = Math.max(0, (rt.nextPlayTime - ctx.currentTime) * 1000);
        setTimeout(() => {
          if (s.callActive && rt.activeSources.size === 0) ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`);
        }, waitMs + 120);
      }
    };

    ws.onclose = async (ev) => {
      if (!s.callActive || rt.ws !== ws) return;
      if (!rt.setupDone) {
        rt.fallbackTried.push(modelId);
        const next = ['gemini-4-live', 'gemini-3.8-live', 'gemini-2.5-flash-native-audio-preview-12-2025'].find(m => !rt.fallbackTried.includes(m));
        if (next) { await startGeminiLive(next); return; }
        ui().addTranscript('santa', `실시간 Live 연결이 원활하지 않아(${ev.code}) 표준 모드로 전환합니다.`);
        stopMicStreaming();
        await startStandardCall('gemini');
      }
    };
  }

  // ---------- OpenAI ChatGPT Realtime (WebRTC) ----------
  async function startOpenAiRealtime() {
    const s = ui().state;
    ui().setAiState('', '북극 산타(ChatGPT)와 연결 중...');
    try {
      if (!window.isSecureContext) throw new Error('HTTPS 환경이 필요합니다.');
      rt.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });

      const tokenRes = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${s.openaiApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expires_after: { anchor: 'created_at', seconds: 120 },
          session: {
            type: 'realtime', model: s.openaiRealtimeModel || 'gpt-realtime-2.1-mini',
            instructions: ui().buildPrompt(),
            audio: {
              input: { transcription: { model: 'gpt-4o-mini-transcribe', language: 'ko' }, turn_detection: { type: 'semantic_vad', interrupt_response: true } },
              output: { voice: s.openaiVoice || 'ash' }
            }
          }
        })
      });
      if (!tokenRes.ok) throw new Error(`인증 오류(${tokenRes.status})`);
      const td = await tokenRes.json();
      const ephKey = td.value || td.client_secret?.value;
      if (!ephKey) throw new Error('토큰 발급 실패');

      const pc = new RTCPeerConnection();
      rt.rtcPc = pc;
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true; audioEl.playsInline = true; audioEl.volume = s.isSpeakerOn ? 1.0 : 0.45;
      rt.rtcAudioEl = audioEl;
      pc.ontrack = (e) => { audioEl.srcObject = e.streams[0]; audioEl.play().catch(() => {}); };
      rt.micStream.getTracks().forEach(t => pc.addTrack(t, rt.micStream));

      const dc = pc.createDataChannel('oai-events');
      rt.rtcDc = dc;
      let santaAcc = '';

      dc.onopen = () => {
        if (!s.callActive) return;
        ui().setAiState('speaking', '산타 할아버지가 인사를 준비 중이에요');
        dc.send(JSON.stringify({
          type: 'conversation.item.create',
          item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `(전화 연결됨) 지금 ${s.childName} 어린이가 전화를 받았어요! 산타 할아버지가 먼저 ${s.childName}의 이름을 다정하게 부르며 반갑게 첫인사를 건네주세요.` }] }
        }));
        dc.send(JSON.stringify({ type: 'response.create' }));
      };

      dc.onmessage = (ev) => {
        if (!s.callActive) return;
        let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.type === 'response.created') { santaAcc = ''; ui().setAiState('speaking', '산타 할아버지가 말씀 중이에요 🎅'); }
        else if (msg.type === 'response.output_audio_transcript.delta' && msg.delta) { santaAcc += msg.delta; ui().addTranscript('santa', santaAcc, true); }
        else if (msg.type === 'response.output_audio_transcript.done' || msg.type === 'response.done') {
          ui().finalizeTranscript('santa'); santaAcc = ''; ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`);
        }
        else if (msg.type === 'input_audio_buffer.speech_started') ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`);
        else if (msg.type === 'conversation.item.input_audio_transcription.completed' && msg.transcript) ui().addTranscript('child', msg.transcript);
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const sdpRes = await fetch('https://api.openai.com/v1/realtime/calls', {
        method: 'POST', headers: { 'Authorization': `Bearer ${ephKey}`, 'Content-Type': 'application/sdp' }, body: offer.sdp
      });
      if (!sdpRes.ok) throw new Error(`WebRTC 실패(${sdpRes.status})`);
      const ans = await sdpRes.text();
      if (s.callActive) await pc.setRemoteDescription({ type: 'answer', sdp: ans });
    } catch (err) {
      ui().addTranscript('santa', `ChatGPT 실시간 연결이 어려워 표준 모드로 전환합니다. (${err.message})`);
      cleanupOpenAiRtc();
      await startStandardCall('openai');
    }
  }

  function cleanupOpenAiRtc() {
    if (rt.rtcDc) { try { if (rt.rtcDc.readyState === 'open') rt.rtcDc.send(JSON.stringify({ type: 'session.close' })); rt.rtcDc.close(); } catch (e) {} rt.rtcDc = null; }
    if (rt.rtcPc) { try { rt.rtcPc.close(); } catch (e) {} rt.rtcPc = null; }
    if (rt.rtcAudioEl) { try { rt.rtcAudioEl.pause(); rt.rtcAudioEl.srcObject = null; } catch (e) {} rt.rtcAudioEl = null; }
  }

  // ---------- 마이크 & 24kHz PCM ----------
  async function startMicStreaming(ws) {
    stopMicStreaming(false);
    const AC = window.AudioContext || window.webkitAudioContext;
    const micCtx = new AC();
    if (micCtx.state === 'suspended') await micCtx.resume();
    rt.micCtx = micCtx;
    const source = micCtx.createMediaStreamSource(rt.micStream);
    rt.micSource = source;

    const sendChunk = (f32) => {
      const s = ui().state;
      if (!s.callActive || s.isMuted || !ws || ws.readyState !== WebSocket.OPEN) return;
      const ds = resampleFloat32(f32, micCtx.sampleRate, 16000);
      const b64 = arrayBufferToBase64(floatToInt16(ds).buffer);
      ws.send(JSON.stringify({ realtimeInput: { audio: { data: b64, mimeType: 'audio/pcm;rate=16000' } } }));
    };

    if (micCtx.audioWorklet) {
      try {
        const code = `class P extends AudioWorkletProcessor{constructor(){super();this.b=[];}process(i){const c=i[0]?.[0];if(c){for(let k=0;k<c.length;k++)this.b.push(c[k]);if(this.b.length>=2048){this.port.postMessage(new Float32Array(this.b));this.b=[];}}return true;}}registerProcessor('mic-p',P);`;
        const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
        await micCtx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
        const node = new AudioWorkletNode(micCtx, 'mic-p');
        node.port.onmessage = (e) => sendChunk(e.data);
        const g = micCtx.createGain(); g.gain.value = 0;
        source.connect(node); node.connect(g); g.connect(micCtx.destination);
        rt.workletNode = node; return;
      } catch (e) {}
    }
    const proc = micCtx.createScriptProcessor(4096, 1, 1);
    proc.onaudioprocess = (e) => sendChunk(e.inputBuffer.getChannelData(0));
    const g = micCtx.createGain(); g.gain.value = 0;
    source.connect(proc); proc.connect(g); g.connect(micCtx.destination);
    rt.scriptNode = proc;
  }

  function stopMicStreaming(stopTracks = true) {
    if (rt.workletNode) { try { rt.workletNode.disconnect(); } catch (e) {} rt.workletNode = null; }
    if (rt.scriptNode) { try { rt.scriptNode.disconnect(); } catch (e) {} rt.scriptNode = null; }
    if (rt.micSource) { try { rt.micSource.disconnect(); } catch (e) {} rt.micSource = null; }
    if (rt.micCtx) { try { rt.micCtx.close(); } catch (e) {} rt.micCtx = null; }
    if (stopTracks && rt.micStream) { rt.micStream.getTracks().forEach(t => t.stop()); rt.micStream = null; }
  }

  function schedulePcm24kAudio(b64) {
    const { ctx, gain } = ui().ensureAudioCtx();
    const bytes = base64ToUint8Array(b64);
    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const f32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) f32[i] = int16[i] / 32768;
    const buf = ctx.createBuffer(1, f32.length, 24000);
    buf.copyToChannel(f32, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(gain);
    if (rt.nextPlayTime < ctx.currentTime) rt.nextPlayTime = ctx.currentTime + 0.04;
    src.start(rt.nextPlayTime); rt.nextPlayTime += buf.duration;
    rt.activeSources.add(src);
    src.onended = () => {
      rt.activeSources.delete(src);
      if (rt.activeSources.size === 0 && ui().state.callActive) ui().setAiState('listening', `${ui().state.childName}의 말을 듣고 있어요 🎤`);
    };
  }

  function stopAllQueuedAudio() {
    rt.activeSources.forEach(s => { try { s.stop(); } catch (e) {} });
    rt.activeSources.clear(); rt.nextPlayTime = 0;
  }

  // ---------- 표준 & 체험 모드 ----------
  async function startStandardCall(engineType) {
    const s = ui().state;
    ui().setAiState('speaking', '산타 할아버지가 말씀 중이에요 🎅');
    const prompt = `(전화 연결됨) 지금 ${s.childName} 어린이가 전화를 받았어요! 산타 할아버지가 먼저 이름을 부르며 다정하게 인사하고, ${s.praise}를 칭찬해 주세요.`;
    const reply = engineType === 'gemini' ? await askGeminiText(prompt)
      : engineType === 'openai' ? await askOpenAiText(prompt)
      : `허허허~ 우리 ${s.childName} 안녕! 북극에 있는 산타 할아버지란다. ${s.childName}가 ${s.childAge}살이 되어서 ${s.praise}도 아주 잘한다고 들었어, 정말 최고네!`;
    if (!s.callActive) return;
    ui().addTranscript('santa', reply);
    await speakStandardReply(reply, engineType);
    if (s.callActive) startRecognition(engineType);
  }

  function startRecognition(engineType) {
    const s = ui().state;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      ui().setAiState('listening', '하단의 글자 입력을 이용해 주세요');
      ui().openTextAssist();
      return;
    }
    if (rt.recognition) try { rt.recognition.abort(); } catch (e) {}
    const rec = new SR();
    rec.lang = 'ko-KR'; rec.interimResults = true; rec.continuous = false;
    rt.recognition = rec;
    let finalTxt = '';

    rec.onstart = () => { if (s.callActive && !rt.isSpeakingTts && !s.isMuted) ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`); };
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalTxt += t; else interim += t;
      }
      if (interim || finalTxt) ui().addTranscript('child', finalTxt || interim, true);
    };
    rec.onend = async () => {
      if (!s.callActive) return;
      const said = finalTxt.trim(); finalTxt = '';
      if (said && !s.isMuted) { ui().finalizeTranscript('child'); await handleStandardMessage(said, engineType); }
      else if (!rt.isSpeakingTts && !s.isMuted) setTimeout(() => { if (s.callActive && !rt.isSpeakingTts && !s.isMuted) try { rec.start(); } catch (e) {} }, 300);
    };
    rec.onerror = (ev) => {
      if (!s.callActive) return;
      if (ev.error === 'not-allowed') { ui().setAiState('', '마이크 권한이 거부되었어요'); ui().openTextAssist(); return; }
      if (!rt.isSpeakingTts && !s.isMuted && ev.error !== 'aborted') setTimeout(() => { if (s.callActive && !rt.isSpeakingTts && !s.isMuted) try { rec.start(); } catch (e) {} }, 600);
    };
    if (!s.isMuted && !rt.isSpeakingTts) try { rec.start(); } catch (e) {}
  }

  async function handleStandardMessage(userText, engineType) {
    const s = ui().state;
    if (!s.callActive) return;
    ui().setAiState('', '산타 할아버지가 생각 중이에요...');
    const reply = engineType === 'gemini' ? await askGeminiText(userText)
      : engineType === 'openai' ? await askOpenAiText(userText)
      : generateDemoReply(userText);
    if (!s.callActive) return;
    ui().addTranscript('santa', reply);
    await speakStandardReply(reply, engineType);
    if (s.callActive && !s.isMuted && rt.recognition) try { rt.recognition.start(); } catch (e) {}
  }

  async function askGeminiText(msg) {
    const s = ui().state;
    rt.chatHistory.push({ role: 'user', parts: [{ text: msg }] });
    for (const model of ['gemini-3.8-flash', 'gemini-2.5-flash']) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(s.geminiApiKey)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: ui().buildPrompt() }] }, contents: rt.chatHistory, generationConfig: { temperature: 0.85, maxOutputTokens: 160 } })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (reply) { rt.chatHistory.push({ role: 'model', parts: [{ text: reply }] }); return reply; }
      } catch (e) {}
    }
    return generateDemoReply(msg);
  }

  async function askOpenAiText(msg) {
    const s = ui().state;
    const msgs = [{ role: 'system', content: ui().buildPrompt() }, ...rt.chatHistory.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.parts[0].text })), { role: 'user', content: msg }];
    rt.chatHistory.push({ role: 'user', parts: [{ text: msg }] });
    for (const model of [...new Set([s.openaiChatModel || 'gpt-4o-mini', 'gpt-4o-mini'])]) {
      try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST', headers: { 'Authorization': `Bearer ${s.openaiApiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages: msgs, max_completion_tokens: 180, temperature: 0.85 })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const reply = data?.choices?.[0]?.message?.content?.trim();
        if (reply) { rt.chatHistory.push({ role: 'model', parts: [{ text: reply }] }); return reply; }
      } catch (e) {}
    }
    return generateDemoReply(msg);
  }

  function generateDemoReply(t) {
    const s = ui().state; rt.demoStep += 1;
    if (t.includes('안녕') || t.includes('여보세요')) return `허허허~ 목소리도 정말 씩씩하구나! 우리 ${s.childName}는 오늘도 ${s.praise} 잘 지켰나요?`;
    if (t.includes('선물') || t.includes(s.gift.slice(0, 2))) return `맞아! 산타 할아버지 수첩에 ${s.childName}가 갖고 싶어 하는 '${s.gift}' 딱 적혀 있단다! 허허허, 크리스마스이브에 꼭 가져다줄게!`;
    if (rt.demoStep === 1) return `와, 정말 기특하구나! 우리 ${s.childName}가 크리스마스에 '${s.gift}' 받고 싶다고 들었는데, 맞지요?`;
    if (rt.demoStep === 2) return `허허허~ ${s.praise}도 잘하는 착한 어린이라서, 크리스마스이브 밤에 루돌프 썰매 타고 '${s.gift}' 선물 주러 꼭 갈게!`;
    return `허허허~ 우리 ${s.childName} 사랑해요! 산타 할아버지가 선물 챙겨서 곧 갈 테니 오늘 밤도 일찍 코 자야 해~`;
  }

  async function speakStandardReply(text, engineType) {
    const s = ui().state;
    if (engineType === 'openai' && s.useOpenAiTts && s.openaiApiKey) await speakOpenAiTts(text);
    else await speakDeviceTts(text);
  }

  async function speakOpenAiTts(text) {
    const s = ui().state;
    rt.isSpeakingTts = true;
    if (rt.recognition) try { rt.recognition.abort(); } catch (e) {}
    ui().setAiState('speaking', '산타 할아버지가 말씀 중이에요 🎅');
    try {
      const res = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST', headers: { 'Authorization': `Bearer ${s.openaiApiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: s.openaiVoice || 'ash', input: text, instructions: '70대 인자한 한국인 산타 할아버지처럼 굵고 따뜻한 중저음으로, 아이에게 말하듯 여유 있고 다정하게 한국어 표준어로 말하세요.', response_format: 'mp3' })
      });
      if (!res.ok) throw new Error(res.status);
      const url = URL.createObjectURL(await res.blob());
      await new Promise((resolve) => {
        const a = new Audio(url); rt.currentAudioEl = a; a.volume = s.isSpeakerOn ? 1.0 : 0.45;
        a.onended = () => { URL.revokeObjectURL(url); rt.currentAudioEl = null; resolve(); };
        a.onerror = () => { URL.revokeObjectURL(url); rt.currentAudioEl = null; resolve(); };
        a.play().catch(() => resolve());
      });
    } catch (e) { await speakDeviceTts(text); return; }
    finally {
      rt.isSpeakingTts = false;
      if (s.callActive) ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`);
    }
  }

  function speakDeviceTts(text) {
    const s = ui().state;
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) { resolve(); return; }
      window.speechSynthesis.cancel();
      rt.isSpeakingTts = true;
      if (rt.recognition) try { rt.recognition.abort(); } catch (e) {}
      ui().setAiState('speaking', '산타 할아버지가 말씀 중이에요 🎅');
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR'; u.pitch = s.ttsPitch; u.rate = s.ttsRate; u.volume = s.isSpeakerOn ? 1.0 : 0.45;
      const v = ui().getBestKoreanVoice(); if (v) u.voice = v;
      u.onend = () => { rt.isSpeakingTts = false; if (s.callActive) ui().setAiState('listening', `${s.childName}의 말을 듣고 있어요 🎤`); resolve(); };
      u.onerror = () => { rt.isSpeakingTts = false; resolve(); };
      window.speechSynthesis.speak(u);
    });
  }

  function resampleFloat32(inp, fromR, toR) {
    if (fromR === toR) return inp;
    const r = fromR / toR, len = Math.round(inp.length / r), out = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const idx = i * r, i0 = Math.floor(idx), i1 = Math.min(i0 + 1, inp.length - 1);
      out[i] = inp[i0] * (1 - (idx - i0)) + inp[i1] * (idx - i0);
    }
    return out;
  }
  function floatToInt16(f) {
    const o = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) { const c = Math.max(-1, Math.min(1, f[i])); o[i] = c < 0 ? c * 0x8000 : c * 0x7FFF; }
    return o;
  }
  function arrayBufferToBase64(buf) {
    const b = new Uint8Array(buf); let bin = '';
    for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function base64ToUint8Array(b64) {
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  window.SantaVoice = { start, stop, onMuteChanged, onSpeakerChanged, sendText };
})();