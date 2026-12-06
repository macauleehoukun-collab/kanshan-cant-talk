import { useEffect, useState } from "react";

/**
 * 窗外的天（IDEAS 第五节"窗外真实天气"）。
 * 默认窗外是北极：一直在下小雪。设置里选"跟我这里一样"，才去要一次位置（浏览器自己问），
 * 然后用 Open-Meteo（免费、开源、不要 key、支持跨域）拿你那里现在的天，窗外照着画：晴、云、雾、毛毛雨、雨、雪、雷雨。
 * 位置只存在你自己的浏览器里（localStorage），不发给我们的后端。20 分钟更新一次。
 */

export type Sky = "clear" | "cloudy" | "fog" | "drizzle" | "rain" | "snow" | "storm";
export type Weather = { sky: Sky; temp: number; wind: number; cloud: number; at: number; arctic?: boolean };
export type WeatherPref = { mode: "arctic" | "here"; lat?: number; lon?: number };

const PREF = "ks-window";
const CACHE = "ks-window-wx";
const TTL = 20 * 60 * 1000;

/** 北极的默认：小雪、零下、微风 */
export const ARCTIC: Weather = { sky: "snow", temp: -18, wind: 12, cloud: 60, at: 0, arctic: true };

/** WMO 天气代码 → 窗外画哪一种（https://open-meteo.com/en/docs 的 weather_code 表） */
export function skyOf(code: number): Sky {
  if (code <= 1) return "clear";
  if (code <= 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  return "cloudy";
}

function read<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
function write(k: string, v: unknown) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 存不了：这一次有效 */
  }
}

export function getPref(): WeatherPref {
  return read<WeatherPref>(PREF) ?? { mode: "arctic" };
}

const subs = new Set<() => void>();
function emit() {
  subs.forEach((f) => f());
}

export function setPref(p: WeatherPref) {
  write(PREF, p);
  emit();
}

/** 用户在设置里点"跟我这里一样"：要一次位置。拒绝 / 不支持时 reject，界面说人话 */
export function askHere(): Promise<WeatherPref> {
  return new Promise((ok, no) => {
    if (!("geolocation" in navigator)) return no(new Error("这台设备给不了位置。"));
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // 只留两位小数（约 1 公里），够看天了
        const p: WeatherPref = { mode: "here", lat: Math.round(pos.coords.latitude * 100) / 100, lon: Math.round(pos.coords.longitude * 100) / 100 };
        setPref(p);
        ok(p);
      },
      () => no(new Error("没拿到位置。窗外先还是北极。")),
      { timeout: 12000, maximumAge: 6 * 3600 * 1000 },
    );
  });
}

async function fetchHere(lat: number, lon: number): Promise<Weather> {
  const key = `${lat},${lon}`;
  const c = read<{ key: string; w: Weather }>(CACHE);
  if (c && c.key === key && Date.now() - c.w.at < TTL) return c.w;
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,wind_speed_10m,cloud_cover&timezone=auto`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(`open-meteo ${r.status}`);
  const d = await r.json();
  const cur = d.current ?? {};
  const w: Weather = {
    sky: skyOf(Number(cur.weather_code ?? 3)),
    temp: Math.round(Number(cur.temperature_2m ?? 0)),
    wind: Math.round(Number(cur.wind_speed_10m ?? 0)),
    cloud: Number(cur.cloud_cover ?? 50),
    at: Date.now(),
  };
  write(CACHE, { key, w });
  return w;
}

/** 窗外现在的天：北极，或者你那里（拿不到就退回北极，不报错） */
export function useWeather(): Weather {
  const [w, setW] = useState<Weather>(() => {
    const p = getPref();
    const c = read<{ key: string; w: Weather }>(CACHE);
    return p.mode === "here" && c && c.key === `${p.lat},${p.lon}` ? c.w : ARCTIC;
  });
  useEffect(() => {
    let live = true;
    const load = () => {
      const p = getPref();
      if (p.mode !== "here" || p.lat == null || p.lon == null) {
        setW(ARCTIC);
        return;
      }
      fetchHere(p.lat, p.lon)
        .then((x) => live && setW(x))
        .catch(() => live && setW(ARCTIC));
    };
    load();
    subs.add(load);
    const iv = setInterval(load, TTL);
    return () => {
      live = false;
      subs.delete(load);
      clearInterval(iv);
    };
  }, []);
  return w;
}

/** 点窗户，看山说一句：你那里的天 + 一点冰原常识（人写的，不走模型） */
export function windowLine(w: Weather): { line: string; inner: string } {
  if (w.arctic)
    return { line: "外面在下小雪。北极一年里大半年都是这样。", inner: "你那里也下雪吗。在设置里能让窗户看到你那边。" };
  const t = `${w.temp} 度`;
  switch (w.sky) {
    case "clear":
      return { line: `你那里是晴天，${t}。`, inner: w.temp <= 0 ? "晴天反而更冷。没有云盖着，热都跑到天上去了。" : "太阳晒着的地方，雪会先化。" };
    case "cloudy":
      return { line: `你那里阴阴的，${t}。`, inner: "云像一床被子。阴天的晚上，反而没那么冷。" };
    case "fog":
      return { line: `你那里起雾了。${t}。`, inner: "雾就是飘在地面上的云。冷空气碰到湿的地面，水汽就变成小水珠了。" };
    case "drizzle":
      return { line: `你那里在下毛毛雨，${t}。`, inner: "雨点小得像雾。要是再冷一点，就会变成雪了。" };
    case "rain":
      return { line: `你那里在下雨，${t}。`, inner: "北极很少下雨。太冷了，水还没落地就冻成雪了。带伞了吗。" };
    case "snow":
      return { line: `你那里也在下雪。${t}。`, inner: "我们在下同一种雪。每一片都是六个角的。" };
    case "storm":
      return { line: `你那里在打雷。`, inner: "先看到闪电，再听到雷——光比声音跑得快。数一数中间隔了几秒。" };
  }
}
