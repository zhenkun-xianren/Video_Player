import { actions as classicActions } from "./actions.js";
import { createAvatar as createClassicAvatar } from "./avatar.js";
import { spriteActions, createSpriteAvatar } from "./sprite-avatar.js";

const classic = new URLSearchParams(location.search).get("art") === "classic";
const actions = classic ? classicActions : spriteActions;
const createAvatar = classic ? createClassicAvatar : createSpriteAvatar;
document.documentElement.classList.toggle("classic-art", classic);

const get = id => document.getElementById(id);
const log = get("chat-log"), caption = get("caption"), status = get("status");
const feedback = get("feedback"), canvas = get("avatar");
const buttons = new Map();
let avatar, lastView, turn, recording, speechContext, playback;
let demoTimers = [], demoActive = false, micPending = false;
const history = [];
const exampleSpeech = "嗨嗨，混世魔王！有什么魔法问题需要我来帮忙解决吗？";

function addLine(kind, value) {
  const text = document.createElement("p");
  text.className = "message " + kind;
  text.textContent = value;
  log.append(text);
  log.scrollTop = log.scrollHeight;
  return text;
}

const note = value => { feedback.textContent = value; };
function subtitle(text) {
  const chars = Array.from(text);
  caption.textContent = chars.length > 40 ? "…" + chars.slice(-39).join("") : text;
}

function setAction(name, manual = false) {
  avatar?.change(name, manual);
}

function speechCues(text, duration, userText = "") {
  const phrase = text.normalize("NFKC").trim();
  const cues = [];
  const add = (name, position) => {
    const seconds = duration * position / Math.max(phrase.length, 1) - .12;
    cues.push({ name, at: Math.max(0, Math.min(seconds, duration - .52)) });
  };
  if (/^(?:[嗨嘿]+|哈喽|你好|欢迎|好久不见|混世魔王[\s,!.]|混世魔王$)/.test(phrase)) {
    add("greeting", 0);
  }
  const promise = /我来|交给我|由我|包在我|看我的|我(?:能|会)帮/.exec(phrase);
  if (promise) add("promise", Math.max(0, promise.index - 2));
  if (/[?吗][\s.。!」”"]*$/.test(phrase)) {
    add("question", Math.max(0, phrase.length - Math.max(4, Math.ceil(phrase.length * .21))));
  }
  if (!cues.length && /累|难过|伤心|难受|辛苦|沮丧/.test(userText)) add("reassuring", 0);
  const beats = [];
  for (const cue of cues.sort((a, b) => a.at - b.at)) {
    if (!beats.length || cue.at - beats.at(-1).at >= .46) beats.push(cue);
  }
  return beats;
}

function beginSpeech(gesture) {
  if (avatar?.beginSpeech) avatar.beginSpeech(gesture);
  else setAction("speak", true);
}

function previewSpeech(text, duration, gesture) {
  beginSpeech(gesture);
  avatar?.phrase(speechCues(text, duration), duration);
  subtitle(text);
}

for (const [name, action] of Object.entries(actions)) {
  let grid = document.querySelector("[data-group='" + action.group + "']");
  if (!grid) {
    const group = document.createElement("section");
    group.className = "group";
    const title = document.createElement("h2");
    title.textContent = action.group;
    grid = document.createElement("div");
    grid.dataset.group = action.group;
    grid.className = "action-grid";
    group.append(title, grid);
    get("actions").append(group);
  }
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.action = name;
  button.textContent = action.label;
  button.onclick = () => {
    stopDemo();
    if (action.loop && turn) cancelTurn();
    if (!action.loop && !turn && !recording) setAction("idle");
    if (action.speech || name === "speak") previewSpeech(exampleSpeech, 4.8, name);
    else setAction(name, true);
  };
  grid.append(button);
  buttons.set(name, button);
}
get("action-count").textContent = Object.keys(actions).length;

const tabs = [get("chat-tab"), get("action-tab")];
function openTab(index) {
  for (const [position, tab] of tabs.entries()) {
    const current = index === position;
    tab.setAttribute("aria-selected", String(current));
    tab.tabIndex = current ? 0 : -1;
    get(tab.getAttribute("aria-controls")).hidden = !current;
  }
}
tabs.forEach((tab, index) => {
  tab.onclick = () => openTab(index);
  tab.onkeydown = event => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const other = (index + 1) % 2;
      openTab(other);
      tabs[other].focus();
      event.preventDefault();
    }
  };
});
for (const button of document.querySelectorAll("[data-camera]")) {
  button.onclick = () => {
    for (const camera of document.querySelectorAll("[data-camera]")) {
      camera.setAttribute("aria-pressed", String(camera === button));
    }
    avatar?.camera(button.dataset.camera);
  };
}

function stopDemo() {
  for (const timer of demoTimers) clearTimeout(timer);
  demoTimers = [];
  demoActive = false;
  get("demo").textContent = "连续演示";
}
get("demo").onclick = () => {
  if (demoActive) {
    stopDemo();
    setAction("idle");
    subtitle("");
    return;
  }
  if (recording || micPending) return;
  cancelTurn();
  demoActive = true;
  get("demo").textContent = "停止演示";
  const sequence = [
    [0, "doubleWave", "嗨嗨，混世魔王！"],
    [3.65, "listen", "你：今天发现了一个有趣的谜题。"],
    [7.2, "think", "让我想想……"],
    [10.65, "speak", "那我们就从第一条线索开始吧！", 3],
    [14, "nodTwice", "嗯嗯，说得有道理！"],
    [17.5, "shy", "嘿嘿，也没有那么厉害啦。"],
    [21.1, "laugh", "哈哈，真有意思！"], [24.5, "idle", ""],
  ];
  demoTimers = sequence.map(([at, motion, text, duration]) => setTimeout(() => {
    if (motion === "speak") previewSpeech(text, duration);
    else {
      setAction(motion, true);
      subtitle(text);
    }
  }, at * 1000));
  demoTimers.push(setTimeout(stopDemo, 24800));
};

class SpeechPlayback {
  constructor(context, onStart, onIdle) {
    this.context = context;
    this.onStart = onStart;
    this.onIdle = onIdle;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.connect(context.destination);
    this.samples = new Float32Array(this.analyser.fftSize);
    this.queue = [];
    this.generation = 0;
    this.running = false;
    this.source = null;
  }

  level() {
    if (!this.source) return null;
    this.analyser.getFloatTimeDomainData(this.samples);
    let energy = 0;
    for (const value of this.samples) energy += value * value;
    return Math.min(.99, Math.sqrt(energy / this.samples.length) * 6.5);
  }

  add(encoded, text) {
    this.queue.push({ encoded, text });
    if (!this.running) void this.pump();
  }

  stop() {
    this.generation++;
    this.queue = [];
    const current = this.source;
    this.source = null;
    if (current) current.stop();
    this.running = false;
  }

  async pump() {
    const generation = this.generation;
    this.running = true;
    try {
      while (this.queue.length && generation === this.generation) {
        const { encoded, text } = this.queue.shift();
        const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
        const buffer = await this.context.decodeAudioData(bytes.buffer);
        if (generation !== this.generation) return;
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.connect(this.analyser);
        await this.onStart(text, buffer.duration);
        if (generation !== this.generation) {
          source.disconnect();
          return;
        }
        this.source = source;
        await new Promise(resolve => {
          source.onended = resolve;
          source.start();
        });
        source.disconnect();
        if (this.source === source) this.source = null;
      }
    } catch {
      if (generation === this.generation) {
        this.source = null;
        this.queue = [];
        note("浏览器没能播放这段语音。");
      }
    } finally {
      if (generation === this.generation) {
        this.running = false;
        this.onIdle();
      }
    }
  }
}

function greetingMotion(text) {
  if (!classic && /^(?:你好|您好|嗨|哈喽|七宫[，, ]*你好|早上好|晚上好)/.test(text.trim())) {
    setAction("doubleWave", true);
  }
}

function conveyEmotion(text, userText) {
  if (!classic && /哈哈|笑死|好笑/.test(text + userText)) return "laugh";
  if (!classic && /害羞|不好意思/.test(text)) return "shy";
  if (/累|难过|伤心|难受|辛苦|沮丧/.test(userText)) return "comfort";
  if (/开心|恭喜|太棒|哈哈|好消息/.test(text + userText)) return "nodTwice";
  if (/为什么|怎么做|解释/.test(userText)) return "explain";
  if (/再见|晚安|回头见/.test(userText)) return "bye";
  return "nod";
}

function prepareAudio() {
  if (!window.AudioContext) return null;
  speechContext ||= new AudioContext();
  if (!playback) {
    playback = new SpeechPlayback(speechContext, (text, duration) => {
      if (!turn) return;
      if (turn.stage !== "speak") {
        turn.stage = "speak";
        beginSpeech();
        if (classic && turn.gesture === "bye") setAction("bye");
      }
      if (text) subtitle(text);
      avatar?.phrase(text ? speechCues(text, duration, turn.userText) : [], duration);
      return avatar?.waitForSpeech?.();
    }, () => {
      if (turn?.done) completeTurn(turn);
    });
    avatar?.audio(() => playback.level());
  }
  void speechContext.resume().catch(() => {});
  return speechContext;
}

function cancelTurn() {
  if (turn) {
    turn.controller.abort();
    fetch("/api/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: turn.id }),
      keepalive: true,
    }).catch(() => {});
    turn = null;
  }
  playback?.stop();
  get("interrupt").disabled = true;
}

function completeTurn(context) {
  if (turn !== context) return;
  turn = null;
  get("interrupt").disabled = true;
  if (context.line) subtitle(context.line.textContent);
  setAction("idle");
}

async function sendTurn(value) {
  stopDemo();
  cancelTurn();
  note("");
  setAction("think");
  const context = {
    id: crypto.randomUUID(),
    controller: new AbortController(), userText: value.text || "",
    line: null, audioText: "", done: false, stage: "think", gesture: "nod",
  };
  turn = context;
  get("interrupt").disabled = false;
  if (context.userText) {
    addLine("user", context.userText);
    subtitle(context.userText);
    greetingMotion(context.userText);
  }
  const request = { ...value, id: context.id, history, voice: get("voice").checked && Boolean(speechContext) };
  try {
    const response = await fetch("/api/turn", {
      method: "POST", body: JSON.stringify(request),
      headers: { "Content-Type": "application/json" },
      signal: context.controller.signal,
    });
    if (!response.ok) throw new Error((await response.json()).error);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let partial = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done || turn !== context) break;
      partial += value;
      const lines = partial.split("\n");
      partial = lines.pop();
      for (const line of lines) {
        if (line.trim() && turn === context) onTurnEvent(context, JSON.parse(line));
      }
    }
    if (turn === context && !context.done) throw new Error("对话提早结束，请再试一次。");
  } catch (error) {
    if (turn !== context) return;
    note(error.message);
    completeTurn(context);
  }
}

function onTurnEvent(context, message) {
  const text = message.text ?? "";
  switch (message.event) {
    case "transcript":
      context.userText = text;
      addLine("user", text);
      subtitle(text);
      greetingMotion(text);
      break;
    case "text":
      context.gesture = conveyEmotion(text, context.userText);
      context.audioText = text;
      context.line ||= addLine("assistant", "");
      context.line.textContent += text;
      subtitle(context.line.textContent);
      log.scrollTop = log.scrollHeight;
      break;
    case "audio":
      playback?.add(message.data, message.text ?? context.audioText);
      context.audioText = "";
      break;
    case "voiceUnavailable":
      note(text);
      break;
    case "done":
      if (context.line) context.line.textContent = text;
      if (!playback?.running) subtitle(text);
      history.push({ role: "user", content: context.userText }, { role: "assistant", content: text });
      if (history.length > 24) history.splice(0, history.length - 24);
      context.done = true;
      if (!playback?.running) {
        setAction("idle");
        completeTurn(context);
        setAction(context.gesture);
      }
      break;
    case "unheard":
      note("刚才没有听清，可以再说一次。");
      subtitle("");
      completeTurn(context);
      break;
    case "error":
      note(text);
      completeTurn(context);
      break;
  }
}

let lastVoicePreparation = -Infinity;
function prepareVoice() {
  if (!get("voice").checked || performance.now() - lastVoicePreparation < 180000) return;
  lastVoicePreparation = performance.now();
  fetch("/api/prepare", { method: "POST" }).catch(() => {});
}
get("voice").addEventListener("change", prepareVoice);
get("chat-input").addEventListener("focus", prepareVoice);
get("chat-input").addEventListener("input", prepareVoice);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) prepareVoice();
});
prepareVoice();

get("chat-form").onsubmit = event => {
  event.preventDefault();
  const input = get("chat-input");
  if (!input.value.trim() || recording || micPending) return;
  const text = input.value.trim();
  input.value = "";
  if (get("voice").checked) prepareAudio();
  void sendTurn({ text });
};
get("interrupt").onclick = () => {
  stopDemo();
  cancelTurn();
  setAction("idle");
  note("已打断，可以接着说。");
};

function makePcm(chunks, sourceRate) {
  const count = chunks.reduce((current, chunk) => current + chunk.length, 0);
  const merged = new Float32Array(count);
  let position = 0;
  for (const chunk of chunks) {
    merged.set(chunk, position);
    position += chunk.length;
  }
  const scale = sourceRate / 16000;
  const countPcm = Math.min(320000, Math.floor(merged.length / scale));
  const bytes = new Uint8Array(countPcm * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < countPcm; index++) {
    const a = Math.floor(index * scale);
    const b = Math.max(a + 1, Math.min(merged.length, Math.floor((index + 1) * scale)));
    let sum = 0;
    for (let sample = a; sample < b; sample++) sum += merged[sample];
    view.setInt16(index * 2, Math.round(Math.max(-1, Math.min(1, sum / (b - a))) * 32767), true);
  }
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function finishRecording() {
  const current = recording;
  if (!current) return;
  recording = null;
  clearTimeout(current.timer);
  current.source.disconnect();
  current.monitor.disconnect();
  current.silent.disconnect();
  for (const track of current.stream.getTracks()) track.stop();
  get("mic").textContent = "开始录音";
  const length = current.chunks.reduce((n, chunk) => n + chunk.length, 0);
  if (length < current.rate / 4) {
    setAction("idle");
    note("录音太短，可以再说一次。");
    return;
  }
  void sendTurn({ pcm: makePcm(current.chunks, current.rate) });
}

let captureModule;
async function startRecording() {
  if (micPending) return;
  if (recording) {
    finishRecording();
    return;
  }
  prepareVoice();
  cancelTurn();
  stopDemo();
  note("");
  micPending = true;
  get("mic").disabled = true;
  let stream;
  try {
    const context = prepareAudio();
    if (!context || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("当前浏览器无法使用麦克风，可以改用文字。");
    }
    captureModule ||= context.audioWorklet.addModule("/capture.js");
    await captureModule;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const source = context.createMediaStreamSource(stream);
    const monitor = new AudioWorkletNode(context, "voice-capture");
    const silent = context.createGain();
    silent.gain.value = 0;
    source.connect(monitor).connect(silent).connect(context.destination);
    const current = { stream, source, monitor, silent, rate: context.sampleRate, chunks: [] };
    recording = current;
    monitor.port.onmessage = event => {
      if (recording === current) current.chunks.push(event.data);
    };
    current.timer = setTimeout(finishRecording, 20000);
    get("mic").textContent = "结束录音";
    setAction("listen");
    subtitle("我在听");
  } catch {
    for (const track of stream?.getTracks() ?? []) track.stop();
    setAction("idle");
    note("麦克风没有打开。请检查权限，或改用文字输入。");
  } finally {
    micPending = false;
    get("mic").disabled = false;
  }
}
get("mic").onclick = () => void startRecording();

let lastFrameDisplay = 0;
try {
  avatar = await createAvatar(canvas, next => {
    const active = next.overlay || next.speechVariant || next.base;
    if (active !== lastView) {
      if (!lastView) canvas.parentElement.classList.add("stage-live");
      status.textContent = actions[active].label;
      if (buttons.has(lastView)) buttons.get(lastView).classList.remove("active");
      buttons.get(active)?.classList.add("active");
      lastView = active;
    }
    if (performance.now() - lastFrameDisplay > 400 && next.fps > 0) {
      get("fps").textContent = Math.round(next.fps) + " fps";
      lastFrameDisplay = performance.now();
    }
  });
  if (playback) avatar.audio(() => playback.level());
  window.qigongPreview = {
    snapshot: () => ({ ...avatar.inspect(), actions: Object.keys(actions).length, messages: history.length }),
  };
} catch (error) {
  if (classic) canvas.style.visibility = "hidden";
  status.textContent = "立绘预览";
  note(error.message);
}

