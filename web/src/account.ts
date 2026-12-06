import { useEffect, useState } from "react";
import { api, type Me } from "./api";

/**
 * 我是谁（server/app/auth.py）。启动时先拿一次（main.tsx 等它回来再渲染，这样第一次来的人
 * 只会领到一只看山，不会被一堆并发请求各发一只）。
 */
let me: Me | null = null;
const subs = new Set<(m: Me | null) => void>();

export async function loadMe(): Promise<Me | null> {
  try {
    me = await api.me();
  } catch {
    me = null;
  }
  subs.forEach((f) => f(me));
  return me;
}

/** 不用订阅、只想当下看一眼（比如引导开讲那一刻） */
export const currentMe = () => me;

export function useMe(): Me | null {
  const [m, setM] = useState(me);
  useEffect(() => {
    subs.add(setM);
    setM(me);
    return () => void subs.delete(setM);
  }, []);
  return m;
}

/** 去知乎登录；回来还是现在这一页（地址栏里的 sharecode 之类原样带回来） */
export function loginHref(): string {
  const u = new URL(location.href);
  u.searchParams.delete("login");
  return `/api/auth/zhihu/login?next=${encodeURIComponent(u.pathname + u.search)}`;
}

export function login() {
  location.href = loginHref();
}

export async function logout() {
  await api.logout().catch(() => {});
  location.reload();
}

/** 从知乎回来时地址栏带的 ?login=ok / fail / cancel / off：读一次，然后从地址栏擦掉 */
export function takeLoginFlag(): string | null {
  const u = new URL(location.href);
  const f = u.searchParams.get("login");
  if (!f) return null;
  u.searchParams.delete("login");
  history.replaceState(null, "", u.pathname + u.search + u.hash);
  return f;
}
