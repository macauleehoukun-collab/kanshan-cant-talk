import type { ReactNode } from "react";

/**
 * 东西多起来的地方都能找（用户 2026-11-26："那些可能会累积非常多信息的全部加搜索"）。
 * 鱼篓、信箱、本子、冰窟的卡……都用这一套：一个斜切的搜索条 + 命中的字高亮。
 */

/** 把 text 里命中 q 的地方包上高亮（不区分大小写） */
export function mark(text: string | null | undefined, q: string): ReactNode {
  const t = text ?? "";
  const k = q.trim();
  if (!k) return t;
  const low = t.toLowerCase();
  const kl = k.toLowerCase();
  const out: ReactNode[] = [];
  let i = 0;
  let n = 0;
  for (;;) {
    const j = low.indexOf(kl, i);
    if (j < 0) break;
    if (j > i) out.push(t.slice(i, j));
    out.push(
      <mark key={n++} className="find-hit">
        {t.slice(j, j + k.length)}
      </mark>,
    );
    i = j + k.length;
  }
  if (!out.length) return t;
  out.push(t.slice(i));
  return out;
}

/** 有没有命中：任意一个字段包含 q */
export function hits(q: string, ...fields: (string | null | undefined)[]): boolean {
  const k = q.trim().toLowerCase();
  if (!k) return true;
  return fields.some((f) => !!f && f.toLowerCase().includes(k));
}

/** 斜切的搜索条 */
export function FindBox({
  value,
  onChange,
  placeholder,
  label,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  return (
    <label className={`find-box ${className}`}>
      <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden>
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2.2" />
        <path d="m13 13 4.5 4.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // 搜索框里打字不触发场景快捷键（空格放线、数字选卡……），Esc 先清空
          e.stopPropagation();
          if (e.key === "Escape" && value) {
            e.preventDefault();
            onChange("");
          }
        }}
        placeholder={placeholder}
        aria-label={label}
      />
      {value && (
        <button type="button" className="find-x" onClick={() => onChange("")} aria-label="清空">
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
            <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </label>
  );
}
