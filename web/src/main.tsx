import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { loadMe } from "./account";
import Evidence from "./Evidence";
import LoaderPreview from "./LoaderPreview";
import "./styles.css";
import "./elder.css";
import { initLite } from "./lite";

// 证据页单独一条入口（?evidence=1）：不加载游戏那一整套状态和动效，
// 打开就是一张能整页截图的数据页，给评委和计划书用。
const page = new URLSearchParams(location.search);
initLite();

// 页面开着（看得见）的时候，每 3 分钟轻轻碰一下服务器：线上沙箱闲一会儿就睡，
// 睡着以后的第一个请求会被网关回 502（演示到一半去拆信、去授权，正好撞上）
setInterval(() => {
  if (document.visibilityState === "visible") fetch("/api/health", { cache: "no-store" }).catch(() => {});
}, 180_000);

// 先认人（领到自己的看山、Cookie 落下），再渲染：不然第一次来的人会被十几个并发请求各发一只看山
const ready = page.get("evidence") ? Promise.resolve() : loadMe();
ready.finally(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>{page.get("evidence") ? <Evidence /> : page.get("dev") && page.get("loader") ? <LoaderPreview /> : <App />}</StrictMode>,
  ),
);
