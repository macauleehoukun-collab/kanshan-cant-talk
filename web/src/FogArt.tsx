/**
 * 雾海里用代码画的小东西：地图节点图标。
 * 词卡插画、雾怪、遗物、海鹦老板是生图（web/public/fogsea/…），由 server/tools/fog_cards.py 转换。
 */
const L = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

// ---------- 地图节点 ----------
export function NodeIcon({ type, size = 26 }: { type: string; size?: number }) {
  const p = { ...L, strokeWidth: 2.4 };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      {type === "fight" && <path {...p} d="M4 14c0-4 3-7 7-7 2-3 7-2 8 1 2 1 2 5-1 6zM9 12h.01M14 12h.01M8 18c2 1 6 1 8 0" />}
      {type === "elite" && <path {...p} d="M3 15c0-5 4-8 9-8s9 3 9 8zM5 8 3 4l5 2M19 8l2-4-5 2M9 12h.01M15 12h.01M8 19l2-2 2 2 2-2 2 2" />}
      {type === "event" && <path {...p} d="M9 8a3 3 0 1 1 4 3c-1 .6-1 1.4-1 2.5M12 18h.01" />}
      {type === "rest" && <path {...p} d="M12 3c3 3 4 5 4 8a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-7zM4 21l16-3M4 18l16 3" />}
      {type === "shop" && <path {...p} d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0M9 13h6" />}
      {type === "chest" && <path {...p} d="M3 10h18v10H3zM3 10l2-5h14l2 5M10 13h4v3h-4z" />}
      {type === "boss" && <path {...p} d="M2 12c3-6 17-6 20 0-3 6-17 6-20 0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v2M5 5l1.5 1.5M19 5l-1.5 1.5" />}
      {type === "spell" && <path {...p} d="M3 6h6v6H3zM15 12h6v6h-6zM6 9h.01M18 15h.01M9 9c3 0 4 1 5 4M12 4l2 2-2 2" />}
      {type === "listen" && <path {...p} d="M4 10v4h3l5 4V6L7 10zM15.5 9a4 4 0 0 1 0 6M18.5 6a8 8 0 0 1 0 12" />}
      {type === "wreck" && <path {...p} d="M3 15h15l3-4M5 15l2 4h11l1-4M10 15V4l6 7h-6M2 21c2-1 4-1 6 0s4 1 6 0 4-1 6 0" />}
      {type === "mystery" && <path {...p} d="M3 9c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M3 15c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M10 11.5a2 2 0 1 1 2.6 1.9c-.5.2-.6.6-.6 1.1M12 19h.01" />}
      {type === "bottle" && <path {...p} d="M10 3h4M10.5 3v4L7 11v9h10v-9l-3.5-4V3M9 14h6M9 17h4" />}
      {type === "shells" && <path {...p} d="M3 17c0-4 2-7 4.5-7S12 13 12 17zM12 17c0-4 2-7 4.5-7S21 13 21 17zM5 17v-3M7.5 17v-5M10 17v-3M14 17v-3M16.5 17v-5M19 17v-3M2 20h20" />}
      {type === "aurora" && <path {...p} d="M3 15c3-8 6-9 9-5s6 3 9-5M3 19c3-6 6-7 9-3s6 2 9-3M7 4l.6 1.4L9 6l-1.4.6L7 8l-.6-1.4L5 6l1.4-.6z" />}
      {type === "whale" && <path {...p} d="M2 14c2 4 8 6 13 4 4-1.6 5-5 5-7 1-1 2-1 2-3-2 0-3 1-3.5 2-1-2-4-3-7-2-4 1-6 4-9.5 6M8 13h.01M17 5c0-1 .5-2 1.5-2M19 5c0-1-.5-2-1.5-2" />}
      {type === "gate" && <path {...p} d="M4 21V9l8-6 8 6v12M8 21v-8a4 4 0 0 1 8 0v8M2 21h20M6 9h.01M18 9h.01" />}
      {type === "quiz" && <path {...p} d="M6 21V8l6-5 6 5v13zM9 11h6M9 14h6M9 17h3M2 21h20" />}
      {type === "start" && <path {...p} d="M12 4v15M6 13l6 6 6-6" />}
    </svg>
  );
}

/** 海鹦小铺的老板：平面风立绘（生图抠底） */
export function Puffin() {
  return <img className="fg-puffin" src="/fogsea/npc/puffin.webp" alt="" draggable={false} decoding="async" />;
}

/** 遗物：平面风的物件立绘（生图抠底，web/public/fogsea/relics） */
export function RelicIcon({ id, size = 22 }: { id: string; size?: number }) {
  return <img className="fg-relic-img" src={`/fogsea/relics/${id}.webp`} width={size} height={size} alt="" draggable={false} decoding="async" />;
}
