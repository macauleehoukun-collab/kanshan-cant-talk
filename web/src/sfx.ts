import { Howl, Howler } from "howler";

/**
 * 音效：Kenney "Interface Sounds"（CC0），用 howler.js（MIT）播放。12-06 试过 ElevenLabs 生成的一套（备份在 public/sfx_elevenlabs/），
 * 用户觉得主界面滑动、点击的声音别扭，回退成 Kenney；page / mail / chirp 借 select / chime / tap，splash（冰钓落水）留 ElevenLabs 的。
 * 原版 Kenney 备份在 public/sfx_kenney/。
 * 开关记在浏览器里（只是这台设备的偏好），默认开。
 */
const NAMES = ["tap", "select", "open", "close", "freeze", "chime", "bear", "right", "wrong", "clear", "unlock", "drop", "page", "mail", "splash", "chirp"] as const;
export type Sfx = (typeof NAMES)[number];

const VOLUME: Partial<Record<Sfx, number>> = { tap: 0.5, select: 0.45, freeze: 0.7, chime: 0.6, clear: 0.8 };

const bank = new Map<Sfx, Howl>();
function get(name: Sfx): Howl {
  let h = bank.get(name);
  if (!h) {
    h = new Howl({ src: [`/sfx/${name}.mp3`], volume: VOLUME[name] ?? 0.6, preload: true });
    bank.set(name, h);
  }
  return h;
}

function readMuted(): boolean {
  try {
    return localStorage.getItem("ks-mute") === "1";
  } catch {
    return false;
  }
}
let muted = readMuted();
Howler.mute(muted);

export function play(name: Sfx, opts?: { rate?: number; delay?: number }) {
  if (muted) return;
  const go = () => {
    const h = get(name);
    const id = h.play();
    if (opts?.rate) h.rate(opts.rate, id);
  };
  if (opts?.delay) setTimeout(go, opts.delay);
  else go();
}

export function isMuted() {
  return muted;
}
export function setMuted(m: boolean) {
  muted = m;
  Howler.mute(m);
  try {
    localStorage.setItem("ks-mute", m ? "1" : "0");
  } catch {
    /* 存不了就只在这次有效 */
  }
}

/** 第一次有交互时把常用的几个先载进来，第一次播放不卡 */
export function warmUp() {
  for (const n of ["tap", "select", "open", "freeze"] as Sfx[]) get(n);
}
