import { AnimatePresence } from "motion/react";
import { useState } from "react";
import Loader from "./Loader";

/** 调试用（?dev=1&loader=1）：把加载动画的几种尺寸、深浅底摆在一起看，点一下看出场 */
export default function LoaderPreview() {
  const [on, setOn] = useState(true);
  return (
    <div style={{ position: "relative", zIndex: 50, minHeight: "100vh", display: "grid", gridTemplateColumns: "1fr 1fr", background: "#0e1a6e" }} onClick={() => setOn((v) => !v)}>
      <div style={{ display: "grid", placeItems: "center", gap: 24, padding: 24 }}>
        <AnimatePresence>{on && <Loader key="a" size="lg" say="北极熊在熬推理汤" sub="想几个反转、挑最好的一个、再请人尝一口。最多半分钟。" />}</AnimatePresence>
        <AnimatePresence>{on && <Loader key="b" size="sm" say="回声传过来了……" />}</AnimatePresence>
      </div>
      <div style={{ display: "grid", placeItems: "center", gap: 24, padding: 24, background: "#fffdf8" }}>
        <AnimatePresence>{on && <Loader key="c" size="md" tone="light" say="看山在拆报纸的绳子" sub="今天的热榜，他要先挑三条读一读" />}</AnimatePresence>
        <AnimatePresence>{on && <Loader key="d" size="sm" tone="light" say="北极熊在想题……" />}</AnimatePresence>
      </div>
    </div>
  );
}
