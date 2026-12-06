import { Howl } from "howler";
import { isMuted } from "./sfx";

/**
 * 背景音乐（12-06，ElevenLabs 生成，server/tools/gen_audio.py）：每个板块一首，循环；换板块时交叉淡入淡出。
 * - 浏览器不让没交互就出声：第一次点击 / 触摸以后才开始（unlock）。
 * - 跟着设置里的"声音"开关走（sfx.ts 的 Howler.mute 是全局的，音乐也一起静音）。
 * - 切到后台标签页就停，回来接着放（手机省电）。
 * - 流式播放（html5），不用等整首下完。
 */
export type Track = "sea" | "igloo" | "expedition" | "cave" | "fogsea" | "street";

const VOL = 0.32;
const FADE = 1200;
const bank = new Map<Track, Howl>();
let want: Track | null = null;
let playing: Track | null = null;
let unlocked = false;

function get(t: Track): Howl {
  let h = bank.get(t);
  if (!h) {
    h = new Howl({ src: [`/music/${t}.mp3`], loop: true, volume: 0, html5: true, preload: true });
    bank.set(t, h);
  }
  return h;
}

function apply() {
  if (!unlocked || isMuted() || document.hidden) {
    if (playing) {
      const h = get(playing);
      h.fade(h.volume(), 0, 400);
      const was = playing;
      setTimeout(() => get(was).pause(), 420);
      playing = null;
    }
    return;
  }
  if (want === playing) return;
  if (playing) {
    const old = get(playing);
    old.fade(old.volume(), 0, FADE);
    const was = playing;
    setTimeout(() => {
      if (playing !== was) get(was).pause();
    }, FADE + 50);
  }
  playing = want;
  if (want) {
    const h = get(want);
    if (!h.playing()) h.play();
    h.fade(h.volume(), VOL, FADE);
  }
}

/** 现在在哪个板块（null = 不放音乐） */
export function setTrack(t: Track | null) {
  want = t;
  apply();
}

/** 第一次有交互：可以出声了 */
export function unlockMusic() {
  if (unlocked) return;
  unlocked = true;
  apply();
}

/** 声音开关变了以后叫一下 */
export function refreshMusic() {
  apply();
}

if (typeof document !== "undefined") document.addEventListener("visibilitychange", apply);
