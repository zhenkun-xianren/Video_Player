import "./motion/clips.js";

const clips = window.motionClips;
const extraSpeech = clips.speech ?? {};
const speechClips = { speak: clips.actions.speak,
  ...Object.fromEntries(Object.entries(extraSpeech).map(([id, item]) => [id, item.clip])) };
const variants = Object.keys(speechClips);
const variantByFile = new Map(Object.entries(speechClips).map(([id, clip]) => [clip.file, id]));
const displayNames = { greet: "doubleWave", nod: "nodTwice" };
const aliases = {
  doubleWave: "greet", wave: "greet", bye: "greet", nodTwice: "nod", nod: "nod",
  cheer: "nod", explain: "speak", comfort: "listen",
};
const persistent = new Set(["idle", "listen", "think", "speak"]);
const zoomByClip = { idle: 1, greet: 1, listen: 1.28, think: 1.22, speak: 1.35, shy: 1.12, laugh: 1, nod: 1 };

export const spriteActions = {
  idle: { label: "待机", group: "对话状态", loop: true },
  listen: { label: "侧耳聆听", group: "对话状态", loop: true },
  think: { label: "托腮思考", group: "对话状态", loop: true },
  speak: { label: "单手摊掌", group: "说话手势", loop: true, speech: true },
  ...Object.fromEntries(Object.entries(extraSpeech).map(([id, item]) =>
    [id, { label: item.label, group: "说话手势", loop: true, speech: true }])),
  doubleWave: { label: "打招呼", group: "表情动作", loop: false },
  nodTwice: { label: "开心点两下头", group: "表情动作", loop: false },
  shy: { label: "害羞低头", group: "表情动作", loop: false },
  laugh: { label: "笑出声", group: "表情动作", loop: false },
};

function loadAtlas(spec) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve([spec.file, image]);
    image.onerror = () => reject(new Error("无法载入 09 号立绘动作素材。"));
    image.src = new URL(spec.file.split("/").at(-1), new URL("./motion/", import.meta.url));
  });
}

function sequence(spec, reverse, skipFirst) {
  const frames = spec.delays.map((_, index) => index);
  if (reverse) frames.reverse();
  if (skipFirst && frames.length > 1) frames.shift();
  return frames;
}

export async function createSpriteAvatar(canvas, onFrame) {
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) throw new Error("浏览器无法绘制角色画面。");
  const all = [...Object.values(clips.actions), ...Object.values(clips.entries),
    ...clips.shortcuts.map(item => item.clip), ...Object.values(extraSpeech).map(item => item.clip)];
  const images = new Map(await Promise.all(all.map(loadAtlas)));
  const [left, top, width, height] = clips.crop;
  let speechVariant = "speak", lastRandomSpeech;
  const byName = name => name === "speak" ? speechClips[speechVariant]
    : clips.actions[name === "idle" ? "speak" : name];
  let base = "idle", wanted = "idle", camera = "auto";
  let zoom = 1, segment, cursor, remaining, previous, pendingSlot;
  let fps = 0, framesRendered = 0, fpsStart = 0, fpsFrames = 0;
  let actionStarted = 0;

  function start(kind, from, to, spec, reverse = false, skipFirst = false) {
    segment = { kind, from, to, spec, frames: sequence(spec, reverse, skipFirst) };
    if (kind === "action" && to === "idle") segment.frames = [0];
    cursor = 0;
    remaining = kind === "action" && to === "idle" ? 33 : spec.delays[segment.frames[0]];
    if (kind === "action") actionStarted++;
  }

  const play = id => start("action", id, id, byName(id));
  const isRest = id => id === "speak" || id === "idle";

  function enter(id) {
    if (isRest(id)) play(id);
    else start("entry", "idle", id, clips.entries[id], false, true);
  }

  function leave(id) {
    if (id === wanted) {
      play(id);
      return;
    }
    if (isRest(id)) {
      enter(wanted);
      return;
    }
    const direct = clips.shortcuts.find(route => (route.from === id && route.to === wanted)
      || (route.to === id && route.from === wanted));
    if (direct) start("direct", id, wanted, direct.clip, direct.to === id, true);
    else start("exit", id, "idle", clips.entries[id], true, true);
  }

  function complete() {
    const { kind, to } = segment;
    if (kind === "action") {
      if (!persistent.has(to) && wanted === to) wanted = base;
      leave(to);
    } else if (kind === "exit") {
      enter(wanted);
    } else if (to === wanted) {
      start("action", to, to, byName(to), false, true);
    } else {
      leave(to);
    }
  }

  function settling() {
    return segment.kind === "action" && persistent.has(segment.to) && (
      segment.to !== wanted || (wanted === "speak" && segment.spec !== byName("speak"))
    );
  }

  function advance() {
    if (cursor + 1 >= segment.frames.length) complete();
    else {
      cursor++;
      const duration = segment.spec.delays[segment.frames[cursor]];
      remaining = settling() ? Math.min(duration, 33) : duration;
    }
  }

  function view() {
    const id = segment.kind === "exit" ? segment.from : segment.to;
    return {
      base: displayNames[id] || id, overlay: null, fps, framesRendered, actionStarted,
      phase: segment.kind, frame: segment.frames[cursor] + 1, camera: zoom,
      renderer: "art-nouveau",
      speechVariant: segment.kind === "action" && id === "speak"
        ? variantByFile.get(segment.spec.file) : null,
    };
  }

  const step = 1000 / 30;
  function tick(now) {
    if (pendingSlot === undefined) pendingSlot = now;
    if (now + 0.8 < pendingSlot) {
      requestAnimationFrame(tick);
      return;
    }
    pendingSlot += step * Math.max(1, Math.floor((now - pendingSlot) / step) + 1);
    const elapsed = previous === undefined ? 0 : Math.min(now - previous, 67);
    previous = now;
    remaining -= elapsed;
    if (remaining <= 0) {
      const overshoot = remaining;
      advance();
      remaining = Math.max(1, remaining + overshoot);
    }
    const style = camera === "half" ? 2 : camera === "full" ? 1 : zoomByClip[segment.to];
    zoom += (style - zoom) * (1 - Math.exp(-elapsed / 150));
    const frame = segment.frames[cursor];
    const { spec } = segment;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 800, 480);
    ctx.setTransform(zoom, 0, 0, zoom, (1 - zoom) * 400, (1 - zoom) * 12);
    ctx.drawImage(images.get(spec.file), frame % spec.columns * width,
      Math.floor(frame / spec.columns) * height, width, height, left, top, width, height);
    framesRendered++;
    fpsFrames++;
    if (fpsStart === 0) fpsStart = now;
    if (now - fpsStart >= 900) {
      fps = fpsFrames * 1000 / (now - fpsStart);
      fpsFrames = 0;
      fpsStart = now;
    }
    onFrame(view());
    requestAnimationFrame(tick);
  }

  function change(name) {
    const id = aliases[name] || name;
    if (!(id in zoomByClip)) return;
    if (persistent.has(id)) base = id;
    wanted = id;
    if (settling()) {
      if (id === "speak" && segment.to !== "idle" && cursor < segment.frames.length / 2) {
        segment.frames = segment.frames.slice(0, cursor + 1).reverse();
        cursor = 0;
      }
      remaining = Math.min(remaining, 33);
    }
  }

  play("idle");
  requestAnimationFrame(tick);
  return {
    change,
    beginSpeech(preferred) {
      if (variants.includes(preferred)) {
        speechVariant = preferred;
      } else {
        const choices = variants.length > 1 ? variants.filter(id => id !== lastRandomSpeech) : variants;
        speechVariant = choices[Math.floor(Math.random() * choices.length)];
        lastRandomSpeech = speechVariant;
      }
      change("speak");
    },
    camera(mode) { if (["auto", "full", "half"].includes(mode)) camera = mode; },
    waitForSpeech() {
      const speaking = () => segment.kind === "action" && segment.to === "speak"
        && segment.spec === byName("speak");
      if (speaking() || wanted !== "speak") return;
      const previousSpeechIsVisible = segment.kind === "action" && segment.to === "speak";
      return new Promise(resolve => {
        let handle;
        const finish = () => {
          clearTimeout(limit);
          cancelAnimationFrame(handle);
          resolve();
        };
        const limit = setTimeout(finish, previousSpeechIsVisible ? 820 : 520);
        const check = () => {
          if (speaking() || wanted !== "speak") finish();
          else handle = requestAnimationFrame(check);
        };
        handle = requestAnimationFrame(check);
      });
    },
    phrase() {},
    audio() {},
    inspect: view,
  };
}


