/** 浏览器自带的语音合成（Web Speech API，不花钱）。营地、雾海、幼幼模式的点读都用它。 */
import { isMuted } from "./sfx";

export function speak(text: string, tts: string) {
  try {
    if (isMuted() || !("speechSynthesis" in window) || localStorage.getItem("ks-tts") === "off") return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = tts;
    u.rate = tts.startsWith("ja") ? 0.85 : 0.9;
    const v = window.speechSynthesis.getVoices().find((x) => x.lang.replace("_", "-").startsWith(tts.slice(0, 2)));
    if (v) u.voice = v;
    window.speechSynthesis.speak(u);
  } catch {
    /* 没有语音也能玩 */
  }
}
