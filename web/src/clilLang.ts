import { useEffect, useState } from "react";

/**
 * 用英语 / 日语上这节课（计划书 6.5）：讲课时选的语言。
 * 只是这个人自己的偏好，存在浏览器里；讲课卡片和要点牌子共用，切一个地方另一个跟着变。
 */
export type ClilLang = "zh" | "en" | "ja";

export const CLIL_TTS: Record<Exclude<ClilLang, "zh">, string> = { en: "en-GB", ja: "ja-JP" };

const KEY = "ks-clil";
const EVT = "ks-clil";

function read(): ClilLang {
  try {
    const v = localStorage.getItem(KEY);
    return v === "en" || v === "ja" ? v : "zh";
  } catch {
    return "zh";
  }
}

export function useClilLang(): [ClilLang, (l: ClilLang) => void] {
  const [lang, setLang] = useState<ClilLang>(read);
  useEffect(() => {
    const on = () => setLang(read());
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  function set(l: ClilLang) {
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* 存不住也照样切 */
    }
    setLang(l);
    window.dispatchEvent(new Event(EVT));
  }
  return [lang, set];
}
