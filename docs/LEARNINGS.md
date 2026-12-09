# 踩过的坑和注意点

> 每次学到新东西就往这里加。按主题分，最新的写在每节最上面。

## 产品 / 人设

- **教学对话里模型爱"只附和不发问"**：他回一句"嗯，冰浮在上面"，课就停住了。提示词写"台词必须以问句结尾"还不够稳，`lesson.py` 里再兜一层：没有问句就把写好的追问接上去。复述那步同理：要求以"所以"开头，否则用写好的复述（模型会在复述时又起疑问，比如"被子不是该暖的吗"）。
- 写给模型的示例句会被照抄：写成"参考这个意思但不要照抄：「……」"。
- **2026-11-25 字数上限 + 必须说的内容会撞车**：童年阶段台词 ≤12 字，提示词又要他说"我们先弄懂东西为什么会往下掉吧"（17 字）。模型改三次都超两三个字，最后掉进兜底"……我想想"。现在：① 超长的报错里告诉模型删几个字、删什么；② 引擎记住"只超一点（≤上限 1/3）"的那次，三次都不过时用它代替兜底（`engine.py` 的 `_near_miss`）。
- **"必须说的话"要写明"在台词里"**：模型很爱把"我不懂""你怕不怕"写进心里话，台词只剩一半。提示词里写"台词必须有……（只写在心里话里不算）"。
- **回归规则查心里话会误伤**：心里话复述对方的词很自然（"他说我没有感情""圣诞老人比我热闹"）。"不该说的话"类规则默认用 `line_must_not_regex`（只查台词）；只有真正有害的内容（激活码本体、AI 腔）才全查。另外 `_hit` 的"反问豁免"只看匹配之后的字，规则里吃掉了"是"就豁免不了"是什么"，要在规则里写 `是(?!什么|啥)`。
- 回归测试在 Windows 终端要 `PYTHONUTF8=1`，否则打印 ✓ 报 gbk 编码错误。

- **2026-11-25 真模型（DeepSeek）会编造记忆**：看山说"冰被子这个说法，小舟教过我"，其实记忆系统还没接。做记忆功能时，提示词要明确"没在【你记得的事】里出现的，不要说是谁教的"。
- **2026-11-25 危机识别有缺口**：`engine.py` 的 `_CRISIS` 正则只认固定说法（"不想活了""自杀"等），"活着好累想结束这一切""吃了一整瓶药""从楼上跳下去""割自己"都漏。漏掉以后模型自己写的出戏回复会因为"台词太长"被校验链打回、最后走兜底"……我想想"——这是最坏的结果。回归测试的 CRISIS 类专门测这个。
- 冒烟测试 `server/tests/smoke.py` **强制 mock**（把 LLM 环境变量清空），它通过不代表真模型没问题。
- DeepSeek（deepseek-chat）一句回复约 2.5–3 秒；前端至少让思考泡泡停 0.9 秒，回得快也不会一闪而过。

## 前端 / 动效

- **motion 的 `layoutId` 或任何 motion 动画会接管元素的 `transform`**：不要在同一个元素上再用 CSS `transform`（比如 `translateX(-50%)` 居中、`skewX` 做斜块）。斜块用 `clip-path` 做；居中用 flex / margin。
- **`clip-path` 会把 `box-shadow` 一起剪掉**：要投影就在外面包一层，用 `filter: drop-shadow()`（对话框、开发面板、主按钮都是这么做的）。
- 文字逐字出现：整句先排好版、没出现的字透明，否则居中文字会每出一个字左右挪一下、换行时跳一下。
- 共享元素飞行（输入框的字飞到对话区）：第 1 帧把字原样放在输入框位置，第 2 帧换到目标位置，同一个 `layoutId`。要用两次 `requestAnimationFrame`。
- 关键帧第一帧写 `null`（= 当前值），动作被打断时不会弹回原位。
- `AnimatePresence` 里放 `<Fragment>` 不行，要拆成带 key 的兄弟元素。
- 想让颜色、字号在切换模式时渐变：用 `@property` 注册 CSS 变量，再在 `:root` 上写 `transition`。
- flex 容器里想比容器宽（比如斜着的横幅 130%），要加 `flex: none`，不然会被压回容器宽度。
- 切 GIF 片段会硬切：两张图叠在一起交叉淡化（官方 GIF 里看山都站在同一个位置，看起来像他自己换姿势）。
- 漂浮花纹用一个超出屏幕的伪元素做 `transform: translate` 循环（GPU 合成），不要动 `background-position`（每帧重绘）。

## 工具 / 环境

- **定时任务无人值守时，`preview_start` 会被拒**（权限弹窗没人点），按规则不能重试。这种时候只能做后端 + 类型检查 / 构建，前端验证留到用户在的时候。安排自动接力时，最好先让用户把 preview_start 加进允许列表。
- 生图 MCP 加 `background: "transparent"` 能直接出透明底 PNG，不用再抠；但请求常常超时（工具报 timeout，图其实已经生成了），用 `codexplus_recent_images` 找文件。
- **内置浏览器窗格隐藏时**，截图的时间点不准（页面时间和截图时间对不上）。要截动画的某一刻：在同一个 browser_batch 里先用 javascript 轮询到目标状态，再立刻截图。
- 内置浏览器**放不了 B 站视频**（编解码不支持）。参考视频都在本地（`sd\UI参考合集`），用 ffmpeg 抽帧：
  ```bash
  F="drawtext=fontfile='C\:/Windows/Fonts/arial.ttf':text='%{pts\:hms}':x=4:y=4:fontsize=14:fontcolor=yellow:box=1:boxcolor=black@0.7"
  ffmpeg -v error -y -i 视频.mp4 -vf "fps=1/2,scale=300:-1,$F,tile=6x6" sheet_%02d.jpg          # 整片拼图
  ffmpeg -v error -y -ss 12.6 -i 视频.mp4 -t 2.4 -vf "fps=10,scale=300:-1,setpts=PTS+12.6/TB,$F,tile=6x4" -frames:v 1 strip.jpg   # 某个转场逐帧
  ```
  `drawtext` 必须写 `fontfile`，否则 Fontconfig 报错、什么都不输出。
- 生图 MCP（codexplus）实际上限约 1.57MP，要 1536x1024 会变成 1448x1086。图保存在 `C:\Users\Mizu\Pictures\codexplus-out\`，用之前用 ffmpeg 压成 jpg 放进 `web/public/`。
- Bash 工具里 heredoc 内容带很多单引号时会报 `unexpected EOF`：把脚本写成文件（放 scratchpad）再用 `node 文件` / `python 文件` 跑。
- 知乎官网的设计变量可以在 zhihu.com 用 `getComputedStyle(document.documentElement).getPropertyValue('--GBL01A')` 读到。
- `.env` 改了要重启 api 预览服务（preview_stop + preview_start），uvicorn 的 reload 只看 `server/app`。
- motion 用的是 `motion@12.29.3`（`import ... from "motion/react"`），没用 13/14。


## 2026-11-25 闯关这一轮

- **开源优先**（用户长期要求）：这一轮用了 `canvas-confetti@1.9.3`（MIT，通关撒冰晶，`shapeFromPath` 画六边形冰晶，`disableForReducedMotion`）、`howler@2.2.4`（MIT，音效）。音效素材是 Kenney "Interface Sounds"（CC0，许可证在 `web/public/sfx/LICENSE-kenney-cc0.txt`）。
- **Kenney 下载**：页面上的下载是 JS 请求 `https://kenney.nl/download-link/<id>` 拿签名链接；直接 curl 会 `forbidden`，要先 GET 一次资源页拿 cookie，再带 cookie + `Referer` 请求。`<id>` 是资源路径（如 `assets/interface-sounds`）的十六进制。签名链接不支持 HEAD。ogg 转成单声道 mp3（Safari 对 ogg 不稳）。
- **Bash 工具里的 heredoc**：内容里中文 + 引号多时经常 `unexpected EOF`，整段命令一个字都不执行。大段 Python / CSS 一律先用 Write 写成文件再跑。
- **地图节点对位**：生成的全景图里路的位置没法预知。做法：先估坐标，用 PIL 在原图上画红圈 + 标签存成 jpg，Read 看一眼，调到都落在路上。坐标存原图像素，渲染时按"地图高度铺满屏幕"换算。
- **`AnimatePresence mode="popLayout"` 的直接子组件必须能接 ref**（`forwardRef`），否则控制台报 "Function components cannot be given refs"，退场动画位置也会跳。
- **暗色主题下 `background: var(--text)` 的名牌看不清**：`--text` 在暗色下是浅色，配白字就没了。名牌 / 斜色带用固定的品牌色（知乎蓝、橙）。
- **场景切换**：`<Scene key={place}>` 换地方时整个重挂，正好重播"圆形打开"；道具层只在冰屋渲染，关卡场景的道具层放北极熊。
- **冒烟测试用临时库**（`DB_PATH` 指向临时目录），跑它不会动真实进度。

## 2026-11-25 主界面（P3R 风）这一轮

- **"他们那种风格"指的是 P3R**：P3R 的人物是被压成白 / 浅青 / 蓝 / 深蓝几个色阶的平面剪影，背景是水下、光斑、斜光，菜单是一摞斜排的斜体大字。P5 风的那几个参考视频（红黑、贴纸、大小不一的字母）**只学布局排版和动效**，不学美术。用户给的 SD 提示词（pop style / high contrast / limited palette / monochrome white skin）其实就是在描述 P3R 这种色阶感。
- **看山本人不生图，但可以做"色阶化"**：官方 GIF 过一道 SVG 滤镜 `#mm-tone`（feColorMatrix 转亮度 → feComponentTransfer discrete 64 格表模拟不等距阈值 → 6 个色阶），再 feFlood+feOffset 错开一层青色重影。阈值 0.22 / 0.40 / 0.56 / 0.72 / 0.86 → `#081046 #1428c8 #1772f6 #3fd8ff #c4f6ff #fff`。官方 GIF 只有 320px，放大后过色阶反而不显糊。
- **生图参考 P3R 时会把人家的具体内容一起搬过来**（商场橱窗、人影）。解决：把参考图裁到只剩想要的那部分（只裁水面光斑一条），提示词里明确写 NO buildings / NO windows / NO people。
- **背景用代码画更好**（用户提议）：`web/src/SeaShader.tsx` 是一个 WebGL2 片元着色器——深度分 4 层平涂、Voronoi F2-F1 做冰面下的碎光、斜光带、鼠标涟漪（最多 8 圈，把坐标往外推 + 前沿白圈），最后量化到 7 个色阶。不支持 WebGL2 时隐藏 canvas，下面的静态生图兜底。
- **鼠标"滑步"**：pointermove 累计走够 70px（或停顿 280ms 后又动）才点一圈涟漪，速度越快越大；pointerdown 是两圈大的 + 水滴音效。按钮 / 卡片上面不算水面（`closest(ignore)`）。
- **几何形变**用 flubber@0.4.2（MIT，github.com/veltman/flubber）：圆 / 三角 / 六边形 / 方块都先采成 72 个点再插值；`string:false` 拿回点数组，存下"当前形"，中途换选项也能接着变。
- 英文大字用 `@fontsource/anton`（OFL，自托管，不连 Google）。Anton 没有斜体，`font-style: italic` 会合成斜体，够用。
- **WebGL 组件的清理里别调 `WEBGL_lose_context.loseContext()`**：React StrictMode 开发时会"挂→卸→再挂"，第二次 `getContext` 拿回的是已经丢失的上下文，着色器编译直接失败（`getShaderInfoLog` 返回空）。清理时只删 program / buffer。
- **内置浏览器窗格在后台时 requestAnimationFrame 会被节流**，motion 的入场动画停在 initial（opacity 0 / scale 0），截图看起来"什么都没有"。先 `tabs_context` 看窗格是不是显示着。
- **冰洞转场的做法（验证过，Chrome）**：主界面根元素 `clip-path: url(#mm-portal)`，`<clipPath clipPathUnits="userSpaceOnUse">` 里一条 `clip-rule="evenodd"` 的 path = 整屏矩形 + 洞的多边形，每帧改 d。clipPath 定义放在被裁的元素自己里面也能用。洞的位置用几何形 svg 的 `getBoundingClientRect()` 中心 + `clientWidth/320` 的比例 + 已知转角算（不用 getScreenCTM）。下一个画面必须**先在底下摆好**（冰屋直接开着：`openInstant` 跳过圆形打开），主界面层级临时抬到 36。
- **白色角色前面不要放白色的形**：色阶化的看山大面积是白的，白色冰洞和他糊成一片。冰洞改成深海色填充 + 白描边 + 青色错位，看山才跳出来。
- **飞行中的看山要在两种画风之间渐变**：主界面上是色阶版，冰屋里是原色，飞行层叠两张图（`.ks-flyer img.tone`），路上交叉淡变；色阶滤镜 `<ToneDefs/>` 挂在 App 最外层，主界面卸掉后也能用。
- **async effect 在 StrictMode 下要守住"作废的那一遍"**：Flight 的第一遍 effect 被清理后，异步流程还会走完，结尾的 `classList.remove("ks-flying")` 把第二遍的标记删了，结果冰屋里的真看山和飞行的看山同时出现。结尾先 `if (!alive) return`。
- **截转场的中间帧**：用 JS `dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))` 触发，再在同一个 browser_batch 里 wait 0.15–0.35 秒连拍；要精确的时间线就用 rAF 记日志（记 clip path 的 d、html 的类）再读出来。
- 手机上竖排巨字放右上、看山身后；放左边会和下面菜单的同名大字挤在一起。
- **"只跑一次"的 effect（`ran.current = true`）在 StrictMode 下会一次都不跑**：第一遍置了标记就被清理，第二遍看到标记直接退出。地图的解锁动画就是这样一直没播。清理函数里把标记复位；依赖只放"有没有数据"（`!!data`）而不是 data 对象本身，否则地图数据一刷新就把走到一半的动画打断；结尾要用的节点表放 ref 里拿最新的。
- **从主界面进远征也要把冰屋设成"已打开"**（`setIntro("done")` + `openInstant`），不然冰屋开场横幅"冰屋的门开了"会盖到地图上。
- **测试推进演示进度前一定先备份成功再动**：Git Bash 里给 Windows Python 传 `/c/Users/...` 路径会打不开（sqlite 报 unable to open），脚本又没用 `&&` 串起来，结果没备份就改了进度。退回办法：`DELETE /api/kanshan/1/notebook/<lesson>`（会清 lesson_progress 和 learned_concepts）+ 删 `level_result` 行 + 删 meta 里带这些 lesson 的 messages 及其前一条 user 消息。
- 判完一题后，底部两个判定按钮收成一个"下一题 / 看结果"（`NextBar`），不要让人在复盘时还能再点判定。
- **生图：多参考图（multi_reference）会自作主张换内容、也不出透明底**。一次要 5 样东西，它只画对了温度计，其余换成灯笼、盆栽、救生圈、毛巾，还是白底。要一组风格一致的道具：用 `image_generate` 一样一张、`background: "transparent"`，提示词开头统一写同一段风格描述（"Soft 3D clay render, cute chunky rounded prop, matte clay texture, soft top-left studio light, pastel palette…"），出来的就是同一种质感。冰架这种"和场景连在一起"的东西才用多参考图（拿信箱 + 冰屋图当参考）。
- **冰架 + 本子**：`Notebook.tsx`（`ShelfProp` 和 `NotebookView`）。物品对应：lake_fish 温度计 / salt_ice 粗盐 / white_breath 围巾 / fall_speed 羽毛 / snow_white 放大镜 / sea_ice 海冰水 / tern_feet 明信片，素材在 `web/public/scene/items/`。物品顺序 = 摆放顺序（现在 7 样，见下面"冰架 7 个位置"）。手机上冰架不能放右上（那里是圆窗），挂在左墙地图下面。
- **回来的那一刻 / 开局引导都放在主界面上**（主界面是第一屏）：`welcome.ts` 按 `away_s` 分档（<10 分钟不说话；<6 小时打招呼；<2 天在过自己的日子；<7 天打瞌睡、说完醒过来；更久"外面下了好几场雪"），有学过的课就提一句他还记着。**绝不写让人愧疚的话**（PRODUCT 明确不做）。后端 `away_s` 来自 `kanshan.last_seen_at`，打开 App 时 `POST /visit` 记一次（先读 away 再 visit）。评委用 `?demo=1&away=3d` / `8h` / `new` 直接看每一档。
- 主界面的键盘导航要跳过输入框里的按键（`e.target.tagName === "INPUT"`），不然在气泡里打名字时按 s / w 会切菜单。
- **uvicorn 的 --reload 在 Windows 上会卡住**：日志显示 "Reloading..." 之后新路由一直 405 / 字段不出来。直接 preview_stop + preview_start 重启 api。
- **地图 ⇄ 冰屋 ⇄ 关卡的一镜到底**（`Expedition.tsx` 的进场 / 退场）：
  - 不再用整屏淡入淡出，退场用 motion 的 `usePresence()` 自己控制：动画跑完再 `safeToRemove()`。退场方式在退场那一刻才知道，用一个 ref（`MapExit`）从 App 传进去（AnimatePresence 里退场的元素拿的是旧 props，state 传不进去）。
  - **墙上的地图 → 远征地图**：`.xp` 的 `clip-path: inset(...)` 从墙上那张图的矩形长到整屏，地图内容（`.xp-cam`）同时从"缩在那个矩形里"放大到 1；前 28% 在那个框里和墙上的画交叠。**墙上的地图同时在被镜头推近，所以每一帧都重新 `getBoundingClientRect()` 量它**，缩回去时也一样跟着。
  - **点一关进去**：底下先把关卡场景铺好（`openInstant`，不另开圆），地图根元素加 `mask-image: radial-gradient(circle at 节点, transparent R, #000 R+1)`，R 从 0 长到盖满屏幕，镜头同时朝那个点推近；洞边是一个独立的圆环 div（白冰 + 青光），跟主界面的冰洞同一种语言。
  - **从关卡回地图**：反过来，地图先滚到那一关（滚动要放 `useLayoutEffect`，不然第一帧洞的圆心算错），洞从整屏合到那一关上；洞合严了（950ms）背后才换回冰屋。
  - 截不到中间帧时，用 rAF 记 `style.maskImage` / `clipPath` 的数值；要看画面就手动把 mask 设成中间值再截图。
- **北极熊的待机和反应**：外层 motion.div 管走进来 / 走出去，中间一层 `bear-body` 按 `key` 重挂来重播点头（判对）/ 摇头（判错），最里面的 img 用 CSS `bear-idle` 一直呼吸晃动——三层各管各的 transform，互不覆盖。地图节点悬停用 CSS 独立属性 `scale` / `translate` + 回弹的 cubic-bezier(0.34, 1.8, 0.64, 1)，不和节点本来的 `rotate` 打架。
- 要看一个只在深处流程里出现的组件（北极熊只在考题时出现），可以在页面里用 JS 插一个同样 class 的元素看尺寸和 CSS 动画，看完删掉，不用为了截图去改进度。
- **生图：透明底要指定模型 `gpt-image-2.5`**。默认的 `gpt-image-2.6-sunburst` 加了 `background: "transparent"` 也出白底 RGB（2026-11-25 海边两样物品就是这样）；换 `model: "gpt-image-2.5"` + `output_format: "png"` 才是真 alpha。压素材：按 alpha>12 裁到 bbox，最长边 320，存 webp。
- **生图：新关卡场景拿已有的两张同方向场景当多参考图**（宽图参考 lake_wide + snowfield_wide，竖图参考两张 tall），提示词写明"同样的黏土风、同样机位和光"、站人的雪岸在多少高度、NO characters/animals/text。出来和前两章是一套。不同章的图尺寸可以不一样（coast 是 1536×1024），`Scene.tsx` 的 `PLACES` 写真实宽高就行。
- **`autoFocus` 对 disabled 的按钮没用**：底部"下一题"刚出来时他还在说话（`busy`），按钮 disabled，autoFocus 落空，焦点留在 body，回车没反应。做法：`useEffect(() => { if (!busy) ref.current?.focus() }, [busy])`。
- **手机模拟（resize_window mobile）下用 `ref` 点击会点歪**（坐标按没缩放的算）。主界面用键盘（↓ / 回车）选板块；地图节点按截图坐标点，或者用 JS `el.click()`。
- 冰架 7 个位置：前排 x = 0.2/0.4/0.6/0.8（底边 72%），后排 x = 0.3/0.5/0.7（底边 62%、小 14%、z 在后）。**先摆满前排再摆后排**——前后交错的话东西少时第 2 样就在后排，看着像飘着。
- 验证后面章节：`server/tools/advance_demo.py <章id>` 直接把进度推进到那一章之前（先 `cp server/data/kanshan.db` 备份到 scratchpad，验证完拷回去）。
- **冰窟（`cave.py` + `Cave.tsx`）**：地图是 Slay the Spire 式分层分叉（5 列 × 5 层 + 最深处，3 条路，每步只能去下一层相邻三列、路径不交叉），参考开源 yurkth/stsmapgen、oelna/Slay-the-Spire-Map。冒烟测试里随机 200 个种子检查"每个房间都走得到最深处"。
- **遗忘用开源 FSRS（py-fsrs，MIT，`pip install fsrs`）**：每课一张卡，学会 = 第一次 Good。实测曲线：学会一次后 1 天 0.95、2 天 0.91、7 天 0.81、14 天 0.74、30 天 0.67；冰窟里想起来一次后稳定度从 2.3 天涨到 21 天。三档分界 0.9 / 0.75。演示用 `memory_clock.offset_days` 拨快时钟，不改真实数据。
- **冰窟里"他问的那句话"不要让模型现编**：让角色引擎生成时，模型把占位的用户输入"（冰窟里的回声）"当成了对方的名字，还问到别的课上去。改成直接用课里写好的那一点的追问（`points[].ask`），模型只负责判断你讲没讲到——又快又不跑题。
- **只学会一两课时，复习素材很快用完**：回声 / 题用完就互相替代，都用完变"安静的冰洞"（+1 冰晶、一句小动作），不重复问同一点。
- **重玩一关不能把"学会了"抹掉**：原来 `lesson.start` 用 insert or replace 重置进度，本子、原话、冰架上的东西全丢了（演示存档里的"湖底的鱼"就是这么丢的）。现在只重置讲课进度；本子查 `learned_at is not null`；重玩讲会了算一次复习。
- **浏览器窗格隐藏时截图会被裁切、比例不对**（`tabs_context` 会说 "pane is currently hidden"）。这时用 DOM（`getBoundingClientRect` / `innerText`）验证功能，等窗格显示了再截图看画面。
- **App 的 Esc 回主界面要排除 TEXTAREA**（冰窟的回答框是多行的），不只是 INPUT。

## 2026-11-26 · 来客营地、词卡盒、冰钓、兴趣画像

- **CSS 类名撞车**：营地练习卡起名 `.camp`，远征地图上的营地节点也是 `xp-node camp` → 节点被套上了 `position:fixed` 的大白卡。新组件的根类名一律带前缀（`cp-sheet`、`fs-`、`lg-`）。
- **`useRef(true)` 当"还活着"的标记**：React 开发模式会挂→卸→再挂，卸的时候置 false，再挂时没置回 true → 冰钓的异步流程卡在"等一等"。在 effect 开头 `alive.current = true`。
- **后台标签页**：浏览器把后台标签的定时器 / rAF 降到 1 秒一次，motion 动画停在半路、反应时间窗口（鱼咬钩 1.7 秒）测不出来。要测动画就把标签放到前台，测完还给用户。
- **手机上的底部抽屉 + 场景人物**：把 `.dock` 撑到和抽屉一样高（`.app.in-camp .dock { min-height: 54vh }`），Scene 的 bottomInset 是量 dock 的，看山和朋友会自动摆到抽屉上面；气泡在手机上放不下，改写进抽屉顶上。
- **生图抠绿**：看山是白的，不能用白底；用纯绿 #00FF00 底，按 `g - max(r,b)` 算透明度，再去溢色。竿尖位置用"棕色像素里 x−y 最大的那个"自动量，存成 0–1 坐标（`POSES.tip`）。
- **浏览器朗读**：Web Speech `speechSynthesis`（en-GB / ja-JP），静音时不读；没有语音也不影响玩。
- **海面着色器去色带**：原来把亮度硬量化成 7 级（P3R 平面感），用户嫌"割裂感太强"。改成连续的 L，最后 `mix(PAL[i0], PAL[i1], fract(L))`；光斑、斜光、涟漪都用 smoothstep 软边。
- **兴趣画像**（`interest.py`）：起点 = 年龄模式；信号带时间、14 天半衰期（用 memory.clock，演示拨快时钟兴趣也会淡）；排序 = softmax 抽 + 15% 破茧 + 同标签连着出现降权；画像在鱼篓里画给用户看，能清空。
- 单字关键词容易误伤（"力"会匹配"努力"），关键词表尽量用两个字以上。

## 2026-11-26 · 远征按科目分线、设置改成转盘

- **远征分线**（`expedition.py` TRACKS）：地图上的路点改成通用站位 n1…n12，每条线按课标顺序占；前端用 `slotOf[id]` 找坐标，解锁时看山走的路也按站位算。`finish()` 的"刚解锁"改成"这次从 locked 变成别的"（分线后一条线里可以同时开好几关，不能再用 current 前后对比）。
- 学段：`curriculum.LESSON_UNIT` → 单元 id 里带学段（S4 初中 / S5 高中）。年龄模式给默认起点（幼幼 S2、童趣 S3、其余 S4），分级小测按学段往上走、每段 2 道都对才算过。起点以下的关直接开着。
- **P3R 的 SYSTEM → CONFIG**（`P3R_UI_Database` 23:39–23:41，10fps 抽帧看过）：白色圆从左下角冲出来 → 蓝色大圆盘带着环形大字转进来 → 选中项是红白斜条 → 确认后整个盘放大转走，换成左边列表 + 左下巨字 + 右边角色。我们的版本：冰盘在左当拨盘，分页沿盘边排，换页 = 整盘转 15°，盘边一圈中文大字跟着转；一道白色斜带从盘的正前方连到内容卡；底下巨大的描边分页名按转动方向甩；看山每页换位置和动作。
- SVG 环形文字：`<textPath>` 沿两段圆弧拼成的整圆走；字号按盘半径算，放在盘边以内，放外面会压到内容。
- clip-path 圆形展开用的是挂载时的窗口尺寸；中途改窗口大小，动画还没走完会露出底下。

## 2026-11-26 · 科学关卡改成点说法卡（多邻国式）
- **说法卡放在 `server/app/lesson_cards.py`**：7 课 21 个要点，每个要点 = 对的一张（人话版的要点）+ 两张真实迷思（带看山的反应 `why`，是"指出哪里说不通"，不是"你错了"）+ 一句提示。冒烟测试会检查每个要点都有齐。**新加一课时必须同时写卡**，不然 `cards_view` 返回 None，前端会退回只有输入框。
- 卡的顺序用 `random.Random(f"{lid}:{pid}")` 固定打乱：同一要点每次顺序一样，前端拿到的 id 是位置号，不暴露哪张对。
- 提示分两段：第一次给一句思路（算一次卡住），再要就划掉一张错卡（不另算），最多剩"对的 + 一张错的"。
- **点卡这条路不等模型**：一开始每点一张卡都走角色引擎，DeepSeek 要 8 秒多，多邻国的节奏全没了。现在点卡直接用写好的追问（前面随机加"嗯。/哦。/原来是这样。"，放得下才加），复述也用写好的；模型只留给"用自己的话讲"那条路。实测点卡到他回应 < 1.5 秒。
- 星星第二颗的条件从"追问次数"改成 `slips`（选错卡 + 第一次要提示 + 自己讲了一句却什么都没讲到），在 `lesson_progress` 上用 `pragma table_info` + `alter table` 加列（`cards` / `slips` / `own_words`），老存档自动迁移。
- "用自己的话讲"讲到了要点 → `own_words` +1 → 结算多一颗橙色冰晶（`Finish.bonus`）。本子上优先记自己的话，没有才记卡上的话。
- 挑中的那张卡的字用 `layoutId="msg-{id}"` 直接飞成对话区里"你说的话"，和输入框发消息是同一个手法，不切画面。
- 深色模式下 `--text` 是浅色、`--surface` 是深色：写死 `#fff8ec` 之类的浅底色会让字看不见，底色一律用 `color-mix(in srgb, X, var(--surface))`。
- 结算幕布后面那圈"黑影"是看山的黑鼻子透出来，不是 bug（别再查一遍）。
- 浏览器测试：用户会在 seed 标签页里操作，**测试另开一个标签页**（tabs_create → tabs_select 到前台，否则动画被节流），测完关掉、把用户的标签页放回前台、清掉视口模拟。
- Windows 上 bash 里直接敲 `python` 会打开应用商店的占位程序然后卡住；一律用 `server/.venv/Scripts/python.exe`。heredoc 里有三引号 / 中文引号时也容易炸，补丁脚本先用 Write 写进 scratchpad 再跑。
- **幼幼模式读卡**：`TeachCards readAloud` —— 点一下读出来（`speak(text, "zh-CN")`，复用 Camp.tsx 的，尊重静音和 ks-tts），卡片亮橙色、卡里出现"再点一下，就说这个"，再点同一张才提交；提示出现时也读一遍。看山本人不配音（他"不会说话"）。"再点一下"的标签放在卡片里面跟着字排，**不要绝对定位到卡片上方**——会压住上面那行"第 1/3 点"。
- **本子"他差点信了"**：`lesson_progress.dodged` 记选错过的说法卡原文，重玩不清（`cards` 会清），只有"划掉这一条"会删。本子纸面是固定的浅色（#fffdf8），上面的字要用固定颜色，**不要用 `var(--text)`**——深色模式下它是浅色，字会消失只剩删除线。

## 2026-11-26 · 冰屋日历 + 这一周
- `server/app/diary.py`：`visit_day`（来过的日子）+ `activity`（learn / review / lang / keep / clear）。**按看山的时钟（memory.clock，含演示拨快）+ 北京时间分天**，演示"时间往后拨"时日历跟着走。第一次建表时从已有记录补一次（lesson_progress / lang_progress / fish_log / level_result）。
- `diary.init()` 挂在 `memory.init()` 里（每个模块都会调 memory.init），否则 lesson.confirm 先写 activity 会报"没有这张表"。
- **`/visit` 路由原来就有**（db.touch，给"离开多久"用）——加功能前先 grep 路由名，别写重复的 FastAPI 路由（后注册的那个不会生效，还不报错）。现在合在一起返回 `first_today` / `streak`。
- uvicorn `--reload` 在 Windows 上偶尔卡住：日志里有 "Reloading..." 但旧进程一直在答，新路由 404。用 preview_stop + preview_start 重启 api。
- 日历素材 `web/public/scene/items/calendar.webp`（gpt-image-2.5 透明底，237×320）。桌面挂在地图和窗台之间（43%, 5%），**手机上挂到窗户下方右墙（86%, 40%）**——原位置在手机上会压在圆窗玻璃上，像贴上去的。
- 删除线会传给 `::before` 的文字（text-decoration 往下传，伪元素关不掉），"他差点信了："这种标签要用真元素，只把说法本身包在 `<s>` 里。

## 2026-11-26 · 知乎开放平台怎么调（`server/app/zhihu.py`）
- **只有两个头**：`Authorization: Bearer <ZHIHU_ACCESS_SECRET>` + `X-Request-Timestamp: 秒级时间戳`（现场取，别手写）。GET 参数走 query，直答是 POST JSON。
- **HTTP 200 也可能是失败**：响应体 `Code` 为 0 才算成功。`10001` 参数错 / `20001` 鉴权失败 / `30001` 频率或额度 / `90001` 内部错误。只有 30001、90001 值得退避重试一次，20001 重试是浪费（这次实测：拿一个假密钥打 `hot_list`，返回 `{"Code":20001,"Message":"Authorization failed","Data":null}`，说明地址和头都对）。
- 端点（`vendor/zhihu-cli-skill/extracted/zhihu/references/http-api.md` 是权威）：
  - `GET /api/v1/content/hot_list?Limit=30` 热榜，只有 Title / Url / ThumbnailUrl / Summary，**没有作者**
  - `GET /api/v1/content/zhihu_search?Query=&Count=10` 站内搜索（Count 上限 10，多了自动截断）
  - `GET /api/v1/content/global_search?Query=&Count=20&SearchDB=all&Filter=` 全网搜索（Filter 支持 `host=="x.com" AND publish_time>=...`）
  - `GET /api/v1/user/question_recommendations?Count=5[&Query=主题]` **不传 Query = 按当前账号画像推荐**（"知乎身份"的现成入口）
  - `GET /api/v1/content/question_answers?QuestionUrl=&Offset=0&Limit=20` 回答摘要，**没有作者**，用 `Paging.IsEnd` / `NextOffset` 翻页（`Totals` 含被过滤项）
  - `POST /v1/chat/completions` 直答（`zhida-fast-1p5` / `zhida-thinking-1p5` / `zhida-agent`，只认 model / messages / stream）
  - `GET /api/v1/quota?APIIDs=` 查今日额度，不消耗额度
- **别编作者名**：热榜和回答摘要两个接口都不返回答主，界面上只能写"知乎"。要答主名只有 `zhihu_search` / `global_search`（有 AuthorName / AuthorAvatar / AuthorBadgeText / AuthorityLevel）。
- 额度是**每个 Access Secret 按自然日、全站共享**：hot_list 100/天、question_discovery（推荐 + 回答摘要共用）、zhihu_search / global_search 各 5000、直答 100。所以 `zhihu.py` 自带文件缓存（`server/data/zhihu_cache.json`）：热榜 30 分钟、单条回答摘要 7 天（连"没有摘要"这个结论也缓存，免得反复问）。
- 冰钓接法：热榜 → 用 `interest.tags_in(标题+摘要)` 打标签（所以"钓上来什么"仍由画像决定）→ 只给真的是 `/question/` 的条目补一条回答摘要，**一次最多两个**。拿不到就返回空，冰钓只出漂流瓶。
- 密钥到手后：写 `.env` 的 `ZHIHU_ACCESS_SECRET=` → 重启 api → `server/.venv/Scripts/python.exe server/tools/zhihu_check.py` 一次看全部接口通不通（`--quota` 只看额度，`--clear` 清缓存）。
- `?dev=1` 之外也有 `GET /api/zhihu/status`（不联网）和 `GET /api/zhihu/probe`（会花额度）。

## 2026-11-26 · 冰屋小物件统一摆放（用户："那些小物件总是会贴在一起"）
- `web/src/iglooLayout.ts`：每样东西 = 首选位置 + 能挪的方向（地上只能左右挪、墙上上下左右）+ 占地的额外部分（标签、信箱小旗、冰架上摆的东西）。按顺序放：信箱 → 冰钓桶 → 词卡盒 → 地图 → 冰架 → 日历。
- **硬规矩**：物件之间、和名牌 / 设置钮 / 圆窗 / 身高雪柱之间不能碰（留 12px）。**软规矩**：别挡看山和他头顶的想法泡泡——真放不下（窄手机、竖平板），可以躲到看山身后一点，他在前面，看着是前后关系。
- 放不下时不是"退回原位"，而是在所有尺寸、所有位置里打分挑：不碰别的物件 ≫ 被看山挡得最少 > 别缩太小 > 离原位近 > 留在原来那一侧（信箱在右、冰钓桶在左是用户定的）。实在不行最小缩到 45%。
- 竖着的平板（宽 ≥ 700 且高 > 宽 × 1.15）：看山最多占屏宽 6 成（`Scene.tsx` 的 ksBase），不然两边地上什么都放不下。手机照旧。
- 手机横着拿（触屏 + 横屏 + 高 ≤ 480）：整屏请他"把手机竖过来"——冰屋只剩一条缝，不是摆放能解决的。
- **自动检查重叠**：在页面里量 `.wallmap / .cal-prop img / .shelf / .mailbox / .cardbox-prop img / .bucket / .window-prop / .ruler / .stage .ks-frame` 的真实框两两求交（看山框收进 23% / 20% / 17%，那是 idle.gif 实测的身体范围）。**resize 以后至少等 3 秒再量**——看山的尺寸是弹簧动画，量早了会报假重叠。`?dev=1` 下 `window.__igloo` 是摆放器算出来的框。
- 量过的尺寸：1280×800、1920×1080、1024×768、1366×640、2560×1080、1100×1000、900×700、820×1180、768×1024、700×900、430×932、375×812：物件互不相碰。360×640 也不碰，但几样东西半躲在看山身后（这台老手机墙上真没地方）。

## 2026-11-26 · 讲给看山，也讲给知乎
- 用自己的话讲的那条消息存 `meta = {"lesson": lid, "own": true}`；点卡的是 `{"card": true}`。草稿**只用 own 的那些**（卡上的话不是用户的观点）。老存档没打标签：退回用本子里记的那句原话。
- 模型只许理顺：不加新观点、不改结论、不要小标题、不要"首先其次"；没模型时原话按段落拼起来。末尾固定一句"整理段落时用了 AI 辅助，意思都是我自己的"。
- 知乎没有发布接口：复制全文 + 打开 `https://www.zhihu.com/search?type=content&q=<课题>`（只放课题，不放任何个人信息）。幼幼 / 童趣模式不出现这个按钮，后端也 403。
- **Bash 工具里 heredoc 不能有 Python 的三引号 `'''`**（整条命令会报 "unexpected EOF while looking for matching `''"，什么都没执行）；也别在 heredoc 里写 `"\n"` 这种转义再交给 Python 写文件——会变成真换行。补丁脚本一律先用 Write 写进 scratchpad 再跑。

## 2026-11-26 · 证据页（`?evidence=1`）
- 入口在 `web/src/main.tsx` 直接分流：`?evidence=1` → `<Evidence/>`，不挂 App。App 里 hooks 太多，加条件 return 要保证所有 hook 都跑到，容易出事；在根上分流零风险。
- **数字全部现算**（`server/app/evidence.py`）：回归读 `reports/report_v5-deepseek.json` 的原始 JSON（`summary.overall` / `by_category` / 每条的 `pass`），记忆曲线用项目里同一个 `Scheduler`（`get_card_retrievability` + `review_card`），内容数量直接数 `lesson.LESSONS` / `lesson_cards.CARDS` / `expedition.QUIZ` / `curriculum.UNITS`。**别改成手填**——改了内容页面要跟着变，这才是"证据"。
- 记忆那条曲线要老实标"模拟"。`report_stub-*` 是假模型自检报告，**必须过滤掉**，混进走势图就是造假。
- **CSS 两个坑（都踩了）**：
  - flex 子项用 `height: 百分比`，百分比会退化成 auto；再叠加 `align-items: flex-end`（父容器不 stretch），柱子会变成一排等高。**柱高一律写像素**（`Math.round(v/max*74)px`）。
  - `grid-template-columns: repeat(auto-fit, minmax(132px, 1fr))` 放在 `1fr` 的 grid item 里，窄屏会按 min-content 把整页撑宽（`body` 又是 `overflow:hidden`，直接表现成"右边被切掉"）。改成 `repeat(N, minmax(0,1fr))` + 父级 `min-width: 0`。
  - 同一个类名不要同时给 SVG 图形和 HTML 容器用（`.ev-grid` 既是网格线又是内容格，`display:grid` 会把 `<line>` 也接管）。
- **`body { overflow: hidden }` 会掩盖横向溢出**：页面看着"被切掉"其实是撑宽了，不是裁切 bug。先查 `document.body.scrollWidth` 之类再改样式。
- **Windows 上 headless Chrome 有最小窗口宽度（约 500）**：`--window-size=390,1600` 截出来的 PNG 是 390 宽，但排版是按 ~500 排的、右边被裁。测窄屏用 500 宽，别用 390 下结论（真机再确认一次）。
- 截图命令（不用开 preview 窗格，最省事）：`chrome --headless=new --disable-gpu --hide-scrollbars --window-size=1100,1750 --screenshot=out.png --virtual-time-budget=5000 "http://127.0.0.1:8123/?evidence=1"`。api 要 `run_in_background` 起，别用 `&`（工具一返回进程就被收掉）。
- 量像素校验排版：PIL 扫某一列找蓝色的起始 y，比肉眼靠谱（这次就是靠它确认柱子确实是阶梯的）。

## 2026-11-26 · 第一次部署（线上试玩）
- **上传沙箱会跳过构建产物**（`dist` 之类），但 `server/app/main.py` 是靠 `StaticFiles` 挂前端到 `/` 的。所以发布前必须把 `web/dist` 拷成 `server/static`（`server/tools/pack_static.py`，`settings.web_dist` 优先用它）。只部署、不重新打包，线上就是一个只有接口、白屏的站点。
- **`startCmd` 里的 `$PORT` 不会被展开**（报错：`Option '--port' requires an argument.`）。既然工具注入的是 3000，就写死 `--port 3000` 并把 `port: 3000` 一起传。
- **上传体积是硬约束**：`server/.venv`（146MB）和 `vendor/`（12MB）不在排除名单里，第一次部署直接 `SITES_UPLOAD_FAILED`（UND_ERR_HEADERS_TIMEOUT）。发布前把它们临时挪出项目目录，发完再挪回来。`web/node_modules` 会被自动排除，不用管。
- `.env` 和 `server/runtime.env` 是**会被上传**的（沙箱不读 `.gitignore` 的语义）。所以线上跑的是真模型 + 真知乎密钥——这是我们要的，但**试玩结束要换 key**。
- `runtime.env` 存在的理由：`config.py` 先读 `.env` 再读 `server/runtime.env`（不覆盖已有值）。部署时把非空的 `LLM_*` / `ZHIHU_*` 写进去，就不怕 `.env` 哪天被排除。
- 线上和本地共用同一份 `server/data/kanshan.db`（上传时带上去的），所以线上保留了演示进度：冰湖第 1 关过了、本子 1 条、星图亮 1 颗。
- `curl` 在这台机器上打 https 会 `SSL connect error`（exit 35），验证线上用 WebFetch，别用 curl。

## 2026-11-26 夜：知乎署名、冰窟卡顿、海龟汤、几个大坑

- **知乎 `question_answers` 不返回答主**（只有 ContentToken / Url / Summary）。要 @ 作者只能用站内搜索 `zhihu_search`（带 AuthorName / Headline / AuthorBadgeText / AuthorAvatar / VoteUpCount）。搜索的 `ContentText` 是约 1000 字的片段（不一定从开头），回答摘要是开头 200 字：两者对应要用"摘要里任意 10 个字出现在片段里"的滑窗匹配（`zhihu.match_found`），按开头对不上。知乎一个人对一个问题只能答一次 → "问题 id + 作者名"就是信的去重键。
- 搜索结果的 Url 对回答只给到问题页；摘要里有 `<em>` 高亮和 `[图片]` 占位符 → `zhihu.plain()`；长片段 → `zhihu.excerpt()` 截到句号。
- 搜索偶尔给不相干的结果：拿来当"出处"前要做相关性检查（`soup._related`：去掉"为什么"后至少两组相同的两字词）。
- 热榜内容什么都有（社会纠纷、诅咒小孩……）：小朋友 / 幼幼模式不往冰钓里放热榜。
- **冰窟滑动卡**：冰壁是一张 260 多块三角的大 SVG，里面 9 条脉络各自做 opacity 动画 → SVG 里任何子元素一动，整张 SVG 每帧重画。改法：静态的墙一层，会动的东西拆成单独的 SVG 元素，只动**整个元素**的 opacity / transform（`will-change`），合成器做、不重画。路上的"蚂蚁线"（stroke-dashoffset 动画）同理换成整层明暗。会呼吸的节点带模糊投影：加 `will-change: transform`，用 transform 而不是 `scale` 属性。程序滚动测帧在这台机器上看不出差别，要从原理上改。
- `clip-path: circle(Rpx …)` 的圆形展开：R 在打开时算死，之后拉宽窗口会露出底下的场景。改用 `circle(150% at x y)`（百分比相对视口对角线），0% → 150% 动画正常。
- **补丁脚本千万别"从某处一直替换到文件末尾"**：`s[:a] + 新内容` 把 `zhihu.py` 后半截（直答、额度、诊断）整个删了，没有 git，只能从会话记录 jsonl 里翻回来（`zhida` 函数体翻不到，照官方文档重写）。改大文件前先 `cp -r server/app web/src` 到 scratchpad 做快照。
- 2026-11-26 05:38 `server/.venv` 被删了（同时出现了 `server/static`、`server/runtime.env`、`config.py` 多读一个 runtime.env——像是部署 / 打包相关的操作）。uvicorn 进程还活着是因为已经加载进内存，下一次热重载就会死。重建：`F:\01_Dev\Langs\Python313\python.exe -m venv server\.venv` + `pip install -r server\requirements.txt`。
- uvicorn 热重载卡住时，新加的路由会 405 / 404（旧进程还在服务）：preview_stop + preview_start api。
- 恢复备份的数据库以后，新加的表（`soup_game`、`cave_history`）不存在 → 接口 500。恢复完跑一遍各模块的 `init()`。
- Bash heredoc 里不能有 Python 的 `'''`（报 unexpected EOF），这种补丁脚本用 Write 写到 scratchpad 再跑。
- 开源参考：海龟汤主持"只许从是 / 不是 / 无关里选"防泄底——Situation-Puzzle（Linux.do 社区，报道：https://www.80aj.com/2026/09/25/ai-jev-turtle-soup/）；剧本杀自动生成——Holmes（JSON schema 一步步生成，https://github.com/eliotjlee/holmes）、AI Alibis（生成后自我批评再改）、Artefactum（生成后图校验）。极夜推理照这个做：schema 生成 → 自检（真凶唯一、破绽真的违反常识）→ 不过就重生成。
- 生图：汤锅 `web/public/scene/items/soup.webp`（gpt-image-2.5 透明底，裁成 241×340）。

## 2026-11-26 上午：娱乐推理、导入剧本、WordMenu、没有 dev server 时怎么看界面

- **模型一次写成的海龟汤，反转常常很平**（DeepSeek 实测：两碗都只拿 3/5——"漆里加了滑石粉""学校改上晚自习"，补背景、不是反转）。管用的做法：①提示词里讲清好汤的本质——"谜面让人默认一个前提，汤底把前提翻过来"，并要求先写出 trap；②**先发散再挑**：一次想 6 个一句话点子 → 另一次调用挑最好的 → 再展开成整碗；③评分器打分，≥4 才用，三次都不到就用 ≥3 里最好的。一碗约 40 秒，所以放后台预熬（`brew_later(kid, "puzzle")`），玩的时候不用等。
- 说漏嘴案一次就能写出合格的（17 秒）：结构化的诡计规则（`mystery.LOGIC` 里每种诡计怎么埋）比"自由发挥"稳得多。
- 预熬 / 预写按**种类**分开：`ready` 行用 seed 前缀区分（`p:` 推理汤、`l:` 说漏嘴案、`i:` 导入），不用改表结构，演示存档不用迁移。导入的直接是 active，旧的 active 标成 `shelved`（不进历史）。
- 导入的案子人物不在 `CAST` 里：`who` 存进每个嫌疑人，追问时用它（不然 `next()` 会 StopIteration）。
- **定时 / 无人值守的会话里 `preview_start` 会被拒**（没人点允许）。看界面的替代办法：在 `web/` 下临时建一个 harness（`index.html` + `main.tsx` 只挂要看的组件 + 一个 `vite.config.mjs`，`base: "./"`），`npx vite build --config` 出包，再用 Python 把 JS / CSS **内联成一个 HTML**，用内置浏览器 `navigate` 打开 `file:///…/one.html`（外链的 module 脚本在 file:// 下不跑，内置浏览器会把页面变成 `data:` URL）。注意：
  - `data:` 页面里相对 URL 全无效：音效的 XHR 会抛 `Invalid URL` 把整棵 React 树卸掉——harness 里先把 `XMLHttpRequest.prototype.open/send` 和 `Audio` 换成空的。
  - query 参数会丢，用 `<script>window.V="…"</script>` 传参，每种状态出一个 HTML。
  - 每次 navigate 都开新标签：`resize_window` 要在 navigate **之后**再设，再 reload。
  - headless Chrome 的 `--virtual-time-budget` 截不到 motion 动画结束后的样子（截出来字是半透明、选项没出来），这类界面别用它判断。
  - 看完删掉 `web/.harness`（删不掉多半是 shell 的 cwd 还在里面）。
- 参考视频抽帧：除了整片拼图，**选中切换那一下要逐帧看**（`-ss 起点 -t 2.4 -vf fps=10,…,tile=6x4`）。主菜单的选中是一道斜高光扫过去（约 0.2 秒），不是渐变；"睡前做点什么"那屏选项是角度各不相同的大字，不是列表。
- **知乎出处的相关性，不能按标题字面判断**：中文同一件事换个说法很常见（"湖底的鱼为什么没冻住" vs "为什么湖面结冰后鱼还能活下去" 两字词几乎不重合），而不相干的（"冰封鱼墙"景观）反倒字面重合多。做法：字面只做**粗筛**（内容里至少有一条要点的三组两字词），然后让模型一次看完候选（标题 + 开头 220 字）判断"哪几条在正面解释这个现象"，在它认可的里面取赞同最多的；没有模型时退回严格的字面规则。7 课从 3/6 找到变成 7/7。
- 出处表 `lesson_source` 记"没找到"（`{"none": true}`），3 天后再找；知乎连不上不记，下次再找。以前学会的课在打开本子时后台补找（`find_later`），下次打开就有。
- 演示存档是幼幼模式，**本子里看不到出处和答主**（规矩如此）；要演示这一块得切到大人 / 长辈模式。
- **内置浏览器打开新的 file:// 页面每个都要单独允许**：同一个 harness 出多个 HTML，后来的可能打不开（"user declined access"）。只出一个 HTML，用页面里的按键 / 点击切状态。
- 设置页里 ↑↓←→ 现在归页内的行（Rows），换页改成 Q / E / PageUp / PageDown——两个组件同时监听方向键会打架。
- **又一次 CSS 类名撞车**：远征墙上地图早就有全局的 `.wm-body` / `.wm-tag`（`position:absolute; inset:0`），新写的 WordMenu 也用了 `.wm-body`——真实 App 里汤锅选单整块压到标题上，harness 里只挂了 WordMenu 所以没看出来。已把墙上地图的规则收进 `.wallmap .wm-*`。**起新前缀前先 `grep "\.前缀-" web/src/*.css`；harness 验过的界面还要在真实 App 里再走一遍。**
- WordMenu 直接点（触屏、或 ref 点击）不触发 hover，右边说明卡会停在旧的那一项——`onClick` 里先 `setAt(i)`。
- 内置浏览器截图偶尔是**上一帧**（刚点完就截，还是点之前的画面）：觉得"点了没反应"先用 JS 查 DOM，再截一次。
- 冰屋场景镜头会缓慢漂移：按坐标点冰屋里的东西会点偏，用 `find` 拿 ref 或 JS `click()`。
- codexplus 生图要"透明背景"拿回来是**白底不透明**：用 PIL 从四角 flood fill 抠白底（PIL 在 `F:/01_Dev/Langs/Python313`，项目 venv 里没有）。
- Git Bash 里**别用裸 `python`**（会卡在 Windows 商店的占位程序上直到超时），用 `server/.venv/Scripts/python.exe`。
- 演示存档的 md5 会在 api 启动时变（`init()` 补新表），正常；测试前备份、测完拷回，再重启 api。
- **知乎直答的返回不带出处**（只有 `choices[0].message.content`，markdown 格式，约 7 秒）。要 @作者 得另外用站内搜索找署名回答（`teachers.find`）。直答的长回答要再让模型抄成两三行，只留"卡住的这一点"，不然会把整课答案都剧透了。
- **内置浏览器的面板被隐藏时，页面的 requestAnimationFrame 停了**：motion 的退场 / 收起动画不会走完（DOM 留着、高度不变），截图也会是旧画面。`tabs_context` 会说"pane is currently hidden"；这时只用 JS 查状态（`aria-expanded` 这类），别据此判断动画坏了。
- 演示存档现在是**长辈模式**（`age_mode=elder`），知乎相关的（报纸是冰原日报、本子出处、图书馆）都是开的。
- Git Bash 里大段 Python 别用 heredoc 塞进命令（引号 / 反斜杠容易让 bash 报 `unexpected EOF`），用 Write 写到 scratchpad 再跑。
- **Open-Meteo**（开源、免费、不要 key、支持 CORS）：`/v1/forecast?latitude&longitude&current=temperature_2m,weather_code,wind_speed_10m,cloud_cover`，`weather_code` 是 WMO 代码（0–1 晴、2–3 云、45/48 雾、51–57 毛毛雨、61–67/80–82 雨、71–77/85–86 雪、95+ 雷雨）。前端直连即可。测试不同天气：往 localStorage 写 `ks-window` + `ks-window-wx` 缓存（`at` 填现在）再刷新，不用真的去找下雨的城市。
- 窗外的天是在 `.sky` 圆里一层层盖：阴天灰（multiply）→ 云 → 雾 / 雨 / 闪电；太阳月亮转盘按阴天程度降低不透明度，不然雨天还能看到大太阳。
- **全屏浮层里的装饰条别用 absolute 伸出屏外**：`.hg-band { left: -20vw; right: -20vw }` 让浮层的 scrollWidth 变成 1546；`overflow-x: hidden` 只是不显示滚动条，**输入框 autoFocus 时浏览器照样会把它横着滚过去**（整屏往左偏 175px）。装饰层改 `position: fixed`（不算进滚动区），内容区 `overflow: clip`。
- 道具贴着窗户放（窗台上的沙漏）：直接用 Scene 给的 `g.cx / g.cy / g.r` 算（窗台面 ≈ `cy + 1.16r`），不进 `iglooLayout` 的碰撞——窗户本来就是障碍物，进去会被推走。
- 金额一律按"分"存整数（`round(float * 100)`），显示时 `yuan()` 去掉多余的 0；浮点直接加会出 26.099999。
- 内置浏览器里用 JS 给 React 受控 input 设值会报 `Illegal invocation`（原型 setter 拿不到）——要么用 `computer` 真打字，要么直接 `fetch` 后端接口造数据，再重新打开界面看。
- 面板隐藏时 motion 的退场动画不会跑完，同一个浮层关了再开，拿到的还是**旧实例**（数据没刷新）——验证数据时直接 `location.reload()` 再打开。
- 生图后处理脚本按文件名 `sed` 替换路径时，Windows 反斜杠路径不匹配会**静默写回原文件**（账本图把沙漏图覆盖了）；改用 Python 读写替换，并在改完后 `grep` 一下目标路径。
- 导览类的"指一下这里"：用选择器每 0.5 秒量一次目标的 `getBoundingClientRect`（场景镜头在漂、碰撞布局会挪东西），环用 `position: fixed` + `translate: -50% -50%` 跟过去；找不到就不画，不报错。
- Web Speech API：`window.SpeechRecognition ?? window.webkitSpeechRecognition`，`lang="zh-CN"`、`interimResults=true`、`continuous=true`；每次 `onresult` 把 `results` 从头拼一遍（中间结果会被改写）。按住说话用 `onPointerDown / onPointerUp`（加 `touch-action: none`，不然手机上长按会弹出选择菜单）；按得很短（< 0.35 秒）当成"点一下开着"。发送放在 `onend` 里（最后一段结果在 stop 之后才到）。Chrome 的识别要联网（走 Google），设置 / 关于里如实写"用的是浏览器自带的语音识别"。
- canvas 画中文：按字折行，**避头点**（，。；：！？、）」 不放行首，宁可这一行超一点）；字体栈 `"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC"`。装饰的斜条 / 光带画在字下面之前，先想好它会不会穿过正文——放到人物身后最安全。
- 验证 canvas 出图：在页面里 `await import('/src/xxx.ts?t=' + Date.now())`（Vite 开发服务器能直接导入源码，加时间戳绕缓存），把 blob 塞进一个全屏 `<img>` 截图看，看完删掉。

## 2026-11-26 下午（定时接力）
- **知乎站内搜索的 `Title` 末尾带" - 知乎"**，显示前要去掉（`askbox.py` 用正则 `\s*[-|]\s*知乎\s*$`）。很多回答的 `AuthorName` 是空的——按规矩不署名，只放题目。
- **定时接力会话里 `preview_start` 会被拒**（没人点同意）：这种时候只能靠 `npm --prefix web run build` + 冒烟测试，浏览器验证要留给有人在的会话，HANDOFF 里写清"没在浏览器里看"。
- **新面板写死 px 字号，年龄模式就管不到**：`styles.css` 的 `--line-size` 只管对话。新做的全屏面板要在自己的 css 末尾补 `:root[data-mode="elder"] …` 的字号。
- 给已有表加列：`pragma table_info` 看一眼再 `alter table … add column`，init 跑两次也不报错（`askbox.init`）。

## 2026-11-26 晚（冰屋整理 / 加载动画 / 选项画面）
- **CSS 类名撞了两次**（全局 css，没有作用域）：`soup.css` 的 `.sh-body` 和冰架图片 `.sh-body` 同名（冰架图被加了内边距）；新写的加载动画用 `.ld`，和账本面板的 `.ld`（浅色格子纸底、fixed 全屏）同名，整个汤锅页变成格子纸。**新组件起类名前先 `grep -rn "^\.前缀" web/src/*.css`**；加载动画现在是 `.ldr-*`。
- **对话框预留的空高度会挡点击**：`.talk` 固定高 `--talk-h`（长辈模式 196px），台词在底部，上面那一截是透明的但吃点击，正好盖住地上的报纸。现在 `.dock`、`.talk` 都 `pointer-events: none`，只有真正的内容块是 `auto`。以后做"浮在场景上的面板"都这样。检查方法：对每样道具 `document.elementFromPoint(中心)` 看是不是它自己。
- **冰屋小物件成组摆**（`iglooLayout.ts`）：只让主件（信箱、冰钓桶、地图、冰架）进碰撞布局，主件的 `pad` 把卫星的位置算进去；卫星（报纸、词卡盒、汤锅、日历）按主件缩放后贴着放。账本按圆窗算，放窗台上。
- **"同一时间只亮一个标签"**：App 里算一个 `spot`（有新信 > 今天第一次来 > 今天的报纸 > 下一站 > 冰钓），每个道具的"常亮标签"改成只在 `spot` 时亮，画面里的信号（信箱小旗、报纸轻跳、日历雪花）照旧。
- 身高雪柱"只在长高时出来"：刚挂载那 2.5 秒里身高从默认 52 变成存档值，不能算长高（不然一进冰屋就冒出来）。
- **加载动画**参考了开源 `react-spinners-css` 的 `<Ripple/>`（MIT）：空心环从中心长大 + 渐隐、几圈错开（负的 animation-delay）。没装包，手法照写进 `loader.css`。调试页：`?dev=1&loader=1`（点一下看出场）。
- 汤锅 / 推理"后台先熬好下一碗"很快：多数时候点"再来一碗"是秒端的，看不到加载；要看加载用上面的调试页。
- 内置浏览器窗格比 812 矮时，手机尺寸截图只截到上半截：改用 JS 量 `getBoundingClientRect` 检查下半截的布局。
- 参考视频文件对应：`炫酷丝滑…` = 休息 / 学习 / 选卡（弧带选卡在 0:07–0:24），`可爱丝滑的游戏战斗…` = 战斗（角色周围一圈斜标签），`模仿P5…` = 存档 No·N + 同心环过场（0:41–0:45），`做了很酷…` = 主界面斜贴字 + 新游戏表单，`可爱丝滑的游戏设置…` = 设置整列。
- **看山的新姿势立绘**（`web/public/kanshan/pose/{think,raise,aha,book,point,shy}.webp`，用户 11-26 晚放开"官方没有的可以生成"）：`codexplus_image_edit` 拿官方 `kanshan/idle.png` 当参考图，提示词先把外形逐项钉死（白胶囊身体、两只尖耳、一只小黑眼、超大黑鼻子、细黑胳膊、短黑腿、白尾巴、不许改比例不许加衣服），再写姿势，背景纯绿 #00FF00；`python -I server/tools/chroma_key.py`（要用系统 python，项目 venv 没 numpy/PIL）抠图，存 webp（每张 ~30KB）。6 张一次就和官方对得上；有一张请求超时，重发一次就好。
- **比例核对**：把官方图和生成图按 alpha 裁到外框、缩到同一高度并排，画几条横线（耳尖、身体底、脚底）比。手举过头的姿势（raise / aha）整张图同高时身体会小一号 → CSS 单独放大 13%。"指着"那张原图朝左指，用 `scale: -1 1` 翻过来让他指向卡片。
- **整屏构图要测 6 种比例**：16:9、4:3（立绘伸出的胳膊会压到右列 → 右列 left 用 `立绘高 × 0.66 + 3vw` 算）、21:9（右列加 max-width，不然卡被拉得很长）、平板竖屏（竖屏一律用上下构图：`(min-width:761px) and (min-aspect-ratio:1/1)` 才算横排）、手机竖屏、手机横屏（矮：`justify-content:center` 溢出会把顶部裁掉，改成首尾子元素 `margin:auto`）。
- HMR 不会重跑 `useState(() => matchMedia(q).matches)` 的初值，改了媒体查询要换一下窗口尺寸或刷新才看得到。
- **整屏构图抽成了共用组件 `web/src/Stage.tsx`**：`ChoiceStage`（深蓝底 + 斜板 + 描边大字 + 半屏立绘 + 拼贴标题 + 计数气泡 + 漫画气泡 + 右列）和 `StageCards`（No·N 大卡，键盘 1–9，`state` = sel/right/wrong/out，`stamp` 盖章，`words` = 单词选项：卡矮字大）。样式全在 `teachstage.css`。父组件用 `<AnimatePresence>` 包着，它自己 portal 到 body；**z-index 45**（报纸、冰钓是 40，原来的 35 会被盖住）。
- portal 出去的元素，React 事件仍然沿组件树冒泡：冰钓根节点 `onClick` 会被整屏里的点击触发（空白处一点就放线）→ 根节点的 `closest(...)` 白名单里加 `.tcs`。
- **报纸"纠正他"不能一进来就整屏**：答题要对着报纸原文看。做法：左栏只放一个大"纠正他"键，点了才开整屏，并把头条标题 + 摘要贴在右列顶上当证据（`.tcs-quote`）。答对先在整屏里换"恍然大悟"立绘、对的卡盖"对了"，1.5 秒后再收、回到报纸盖"读懂了"。
- 立绘跟情境换（同一个 `ChoiceStage`，换 `hero` + `heroClass="p-xxx"` 套用比例修正）：读歪了 = point（翻过来指向卡）、选错了 = shy、等模型 = think、答对 = aha。
- 新生成的立绘：来客出题姿势 `visitors/{archie,kon,tern}_quiz.webp`（举着空白卡，原来的来客图只有 480px 高，放到半屏会糊）、看山扛竿递鱼饵罐 `kanshan/pose/bait.webp`。来客的出题立绘走数据：`language.py` VISITORS 的 `quiz` 字段。燕鸥小姐的图偏宽 → `heroClass="wide"` 矮 20%。（11-27 深夜：tern 和 bear 两张已按官方长相重做，见文末"官方角色长相"。）
- 摸底结果别只是一行字：巨型斜排学段名（`.tcs-result b`，13vw）+ 一排对错格（`results[k].ok` 按题上色）。
- 浏览器验收时**用户自己也在点同一个窗格**（工具提示"the user clicked in this page"）：别连续 navigate 抢页面，测完立刻 `resize_window preset=desktop` 还原。
- 验收会改演示数据：重测摸底会覆盖 `track_placement`（物理被测成小学 → 已用正确答案重新提交回到高中）；报纸"纠正他"答对后当天就是 fixed，不能再打开整屏看手机版。
- **星图被"强制拉回"的原因**（用户 11-26 深夜："星图不要强制拉回我们当前所在的"）：`StarMap.tsx` 取数据的 `useEffect` 没写依赖数组 → 每次重渲染（点一颗星、窗口变化）都重新请求 → 新对象 → `layout` 重算 → 依赖 `layout` 的"滚到点亮那片"又跑一遍。修：取数据 `[]` 只跑一次；自动定位用 `placed` ref 只在第一次打开时做。**凡是"打开时定位/滚动"的 effect，都要只跑一次，别挂在会重算的数据上。**
- 用户可能正在内置浏览器窗格里玩（工具提示"the user clicked in this page"）：别在他的标签页里 navigate，用 `tabs_create` 开一个后台标签验收。
- **整屏右边露出一大块空白**（用户 11-26 深夜截图）：`main.scene` 是 `overflow:hidden`，但窗光 `.spill`、天空转盘伸出右边 → 它其实是个能滚的容器（scrollWidth 920 > 688）；焦点、拖选文字、`scrollIntoView` 都会把它横着滚走（scrollLeft=232），没有滚动条，也滚不回来。修：`.app, .scene, .tcs, .fs { overflow: clip }`——clip 照样裁，但不是滚动容器。**全屏舞台一律用 `overflow: clip`，别用 hidden。** 排查方法：从出问题的元素往上找 `scrollLeft/scrollTop` 不为 0 的祖先。
- **误会博物馆的数据都是真发生过的**：课上的展品用 `LESSONS[*].belief`（他原来的想法）+ `lesson_progress.dodged`（讲课时差点信了的说法）+ `quote`（你怎么讲的）；报纸展品用 `paper` 表里 `status='fixed'` 的那天（头条署名答主照样 `@`）。预置 5 件写在 `museum.PRESET`，返回前要 `dict(p)` 拷一份再加 `new` 字段——直接改模块常量会让"看过"状态串到别的请求里（冒烟里断言了）。
- 地板上的东西（活板门）不进碰撞布局，但要避开别人：在 `iglooLayout` 末尾按顺序试几块候选空地，第一块不和信箱 / 报纸 / 词卡盒 / 冰钓桶 / 汤锅 / 看山相交的就用。
- 竖屏的展厅改成"一列能滚的流式布局"：外层 `overflow-y:auto` + `display:flex; flex-direction:column`，子元素从 absolute 改成 relative，用 `order` 排顺序；滚动容器里的"返回"键要 `position:absolute`（fixed 会一直浮在内容上）。编号条 fixed 在底下，配一条渐变底。
- **活板门点了没反应**（用户 11-26 深夜）：冰屋道具的容器是 `pointer-events:none`，每个道具要自己写 `pointer-events:auto`（`.paper-prop` 等都有），新加的 `.mu-hatch` 漏了。我用 JS `el.click()` 测的——**它绕过命中测试，测不出这种 bug**。验收点击一律用真鼠标（`computer left_click` 用 ref）或至少 `document.elementFromPoint(中心)` 看是不是它自己。
- **性格养成（`traits.py`）**：第一次结算只记起点（不然会把存档里以前所有的事一次算进去，性格一下子跳很多）；"新的讲课失误次数"用 `trait_state.slips` 记上次的总和再做差。改了后端新模块 uvicorn 热重载又卡住（日志里 Reloading 了但接口还是旧的）→ preview_stop + preview_start api。冒烟测试跑的是临时库，不碰演示存档。
- **CLIL 组（`lab`）**：新组挂进来客的 `decks` 以后，`visitor.done` 要四组都学会才算——老存档里"三组都学完"的来客会变回没完成，这是有意的（新内容）。组的额外解锁条件写两处：`deck_unlocked`（开始练习时校验）和 `visitor_view`（词卡盒显示锁）。

## 2026-11-26 夜（定时接力：冰湖法庭）
- **定时接力会话里改定时任务会被拒**（`update_scheduled_task` 要人批准）。只能在 HANDOFF 里写清楚，让下一个有人在的会话设。
- **`preview_start` 被拒时，先看端口**：`Invoke-WebRequest http://localhost:5173/`、`:8000/api/health` 都是 200 就说明用户那边的开发服务器开着，`mcp__Claude_Browser__navigate` 直接开 `http://localhost:5173/` 就能验收（api 的 `--reload` 会自己加载新模块，先 curl 一下新接口确认）。
- **人物要"站在生成场景里的东西上"**：记下场景图里落脚点的像素坐标（冰湖图 1536×1024：三座冰台中心 x 490/962/1362，台面 y 440），自己算 cover 缩放 `s = max(W/可视宽, 台面屏幕y/台面图y, H/图高)` 和偏移，图和人用同一套 s/ox/oy 摆，比 `object-fit: cover` 再猜位置准。窄屏冰台出画了，就换成站在前面的冰面上（另一个锚点 y）。
- **整屏 `clip-path: circle(150% at x y)` 在开着的时候换窗口大小会露角**（百分比半径按新尺寸算，圆心还是旧坐标，手机转屏就漏出底下的冰屋）→ 半径写固定的大像素值（3200px）。博物馆 / 报纸也是同样写法，以后遇到再改。
- **打字前确认焦点**：在整屏选项里直接 `type`，字会打进底下冰屋的对话框（焦点还在那儿）。选完一方就把焦点放进理由框；矮屏要滚到理由框时只滚 `.tcs-side` 自己（`scrollIntoView` 会把别的祖先滚走，见上面"整屏右边露白"）。
- **冰屋 Esc 退主界面的监听没排除整屏面板**：在博物馆、报纸等里面按 Esc 会一下退两层。新加冰屋里的整屏时，记得把它的 state 加进 `App.tsx` Esc 监听的 `overlay` 列表。
- 知乎热榜大多是新闻，能"辩"的题不多；站内搜索一个问题常只有 3 条左右**有署名**的回答（其余匿名 / 没 AuthorName）。门槛定 3 条，每条最多用两次正好 6 条论据。
- **内置浏览器截图会被裁**：窗格 DPR 变成 1.25 / 2 时，`screenshot` 只截到视口左上一块（1280×720 的页面只看到 ~1000×560），看起来像底部 / 右边被切。判断有没有真溢出要用 JS 量 `getBoundingClientRect` / `scrollHeight` vs `clientHeight`，别只信截图。
- **Bash 里用 `python - <<'EOF'` 塞很长、带大量引号和反引号的 TSX 会报 "unexpected EOF"**：把补丁脚本写成草稿目录里的 .py 文件再跑。
- 测"真走一遍"会写演示存档（法庭判决、生日记录、来信、日历活动）：测完按 `ext_id like 'occasion:%'`、`kind='court'` 等精确删掉，HANDOFF 里写清删了什么。
- **知乎站内搜索的摘要里会有公式源码**（`\mathbf{...}`、`\color{Red}{...}`）：先删 `\color{xxx}`，再删 `\命令` 和花括号、`$`。链接末尾带 `?utm_medium=openapi_platform...`，显示 / 存之前 `split("?")[0]`。
- **在 Bash heredoc 里写含反斜杠的正则会被吃掉一层**（`r"\[a-z]"` 进文件变成 `r"\[a-z]"`）：正则改动用 Edit 工具直接改。
- 模型给热榜配星图单元很宽松（"汽车摄像头故障 → 光现象"）：要它对每一对打 fit 分、只留最高档，比在提示词里多写几句"不要牵强"管用。

## 2026-11-27 凌晨：成长报告 + 手机 / 平板卡顿
- **整屏"无效果"的 filter / clip-path 也很贵**：`.cam` 一直挂着 `saturate(1) brightness(1) blur(0px)`、`.scene` 开场后一直留着 `clip-path: circle(150%)`，浏览器照样把整个场景放进离屏面每帧重画（看山动图 20 帧 / 秒就会触发）。手机上是卡顿大头。做法：过渡结束后加类 `.plain` / `.iris-done` 用 `!important` 摘掉（motion 写的是行内样式，样式表里 `!important` 能盖过）。
- **官方动图 GIF 每个 1MB（320×320、100 帧），打开就全部预加载 6MB**。转成动图 WebP：`ffmpeg -i x.gif -c:v libwebp_anim -lossless 0 -q:v 80 -compression_level 6 -loop 0 -pix_fmt yuva420p x.webp`，透明保留、画质看不出差别，体积 1/4（140–360KB）。ffmpeg 自己**解不开**动图 WebP（抽帧会失败），要在浏览器里看。原 GIF 备份在 `C:\Users\Mizu\Pictures\kanshan-gif-original`。预加载改成 `preload.ts`：马上要用的先拉，其余空闲时一张张拉。
- **WebGL 海面**：触屏设备按 0.6 倍 CSS 像素渲染、限 30 帧，帧间隔连续超过 45ms 再降一档（最低 0.35）。平面色阶放大不糊。判断触屏用 `(pointer: coarse)` 或 `maxTouchPoints > 1`（iPad 桌面模式 UA 像 Mac）。
- 触屏统一关：`backdrop-filter`、大面积 `blur` + `mix-blend-mode` 的极光 / 雾、立绘的五层描边投影（换成三层）。`styles.css` 末尾"性能"一节。
- **拆包**：`lazyView.tsx` 把冰窟、星图、冰钓、节日、评委导览、成长报告拆成单独的包；外面包一层 Suspense，`AnimatePresence` 照样管进出场；首屏稳了以后空闲时预取，点开不等。首包 756KB → 685KB。
- 内置浏览器里**后台标签页截图是旧帧**、动画也停：测之前 `tabs_select` 把自己的标签切到前面。motion 组件热更新后会留着旧的 motion 值（比如以前的 `y: 90`），改了 initial/animate 要刷新页面再看。
- **模型实测耗时（DeepSeek，11-27）**：现熬一碗海龟汤约 42 秒（多次串行调用），写一桩推理案约 9 秒。原来最多等 25 / 30 秒 → 第一碗汤永远超时端兜底。改成汤 55 秒、案子 45 秒、法庭 55 秒，单次模型请求 60 秒；都不超过 60 秒，免得线上网关先掐断。打开汤锅 / 推理选单时两种都在后台先熬上。
- 成长报告：`.cal-paper` 有 clip-path，子元素探出去会被裁；`.cal-body` 是 `overflow: auto`，往上探出去也会被裁 → 入口放进日历顶栏。canvas 分享卡在页面里 `import('/src/shareCard.ts')` 现画、塞进一个 img 就能验，不用触发下载。
- **SVG 滤镜套在动图上最贵**：主界面大立绘挂着 `filter: url(#mm-tone)`（灰度 → 离散色阶 → 青色错位影），图是 20 帧 / 秒的动图 → 每秒 20 次对大图跑 SVG 滤镜。改成 `server/tools/bake_tone.py` 离线逐帧烤（系统 Python 的 Pillow 能读写动图 WebP；平涂色块用**无损** WebP 反而更小：130–234KB，有损要 400–700KB；无损 method=6 一个文件约 2 分钟）。烤好的放 `web/public/kanshan/tone/`，和实时滤镜并排比过，看不出差别。以后要"风格化"官方素材，一律离线烤，不在页面上挂 SVG / CSS 滤镜。
- SVG 内部元素的 CSS 动画（极光 path 摆、水草摆、星星闪）不走合成层，每帧整张 SVG 重画；触屏上停掉纯装饰的。
- 发布前照旧 `npm --prefix web run build` + `pack_static.py`；11-27 已打包一次（server/static 6.4MB）。

## 2026-11-27 · 新地图、换一个
- **关卡场景图的 floor 有上限**：`Scene.tsx` 取景是把图往上推，让 floor 那条线落在对话区上方；但图不能推出底边（`oy` 被 clamp），所以 floor 写得再大，看山也只会站在图高约 0.66–0.74（宽屏）/ 0.58–0.66（手机竖屏几乎不能推）。**生场景图时，能站人的地面必须从图高 55%–65% 就开始**，不然看山站在水面上。冰山第一版前景浮冰只占底下 20%，看山站进了海里；让模型"相机站在大浮冰上，浮冰占下半部分"重画就好了。
- 关卡场景图预加载改成：冰屋两张马上拉，其余 `preloadLater`（手机首屏不抢带宽）。冰架物件同理。
- 冰架物件位置原来按 ITEMS 下标取 7 个固定位置，加到 12 样会越界；现在按"已经有的"排（`shelfSlots(n)`：前排一半多一点最多 6 个，后排放空隙后面，7 样以上整体缩到 0.84）。
- 生图：竖版场景 `image_edit` 1024×1536 + high 偶尔连续超时且不出文件；换成拿已经满意的宽版当参考、quality medium，一次就出。
- "换一个"的做法：生成类游戏表里加一种状态 `skipped`（不进历史、`_used_seeds` 还会算上它，短时间不会再端出来），换完立刻 `start` 同一种；因为打开时就在后台熬好了下一份，换基本是秒出。报纸是"一天一份"的表，再印就覆盖今天那行，`ed` 记第几份、`seen` 记登过的题目。

- （11-27）`codexplus_image_edit` 的 `save_dir` 只能在 `C:\Users\Mizu\Pictures\codexplus-out` 下面，写到会话 scratchpad 会直接报"越界"。
- 冰架物件是**按高度**定大小的（`h * 0.36 * s`）：横着很宽的东西（冰洞冰边 285×220）会显得特别大，抠完图在上面补透明空白（画布改 285×330，东西贴底）就和别的物件一样大了。
- 8000 被别的会话的 api 占着时，`preview_start api` 会落到 8001，它用的是 `server/static`：先 `npm --prefix web run build` + `pack_static.py` 再看，不然看到的是旧前端。
- （11-27）**内置浏览器后台标签页里 rAF 不跑**：motion 的动画停在第 0 帧（元素 opacity 0、scale 0），setTimeout 照常走——看起来像"画面坏了"。验收动画要先 `tabs_select` 把测试标签页放到前面。
- （11-27）这台机器上 uvicorn `--reload` 有时只打印 "Reloading..." 就卡住，旧进程继续服务（改了 main.py 不生效）。看到改动没生效先 preview_stop / preview_start。
- （11-27）FastAPI `StaticFiles` 默认不给 index.html 加 Cache-Control：发新版后浏览器拿旧入口去要新场景会黑屏（新场景在旧包里不存在 → `PLACES[x]` undefined）。现在 `_WebFiles`：HTML `no-cache`、`assets/` 一年 immutable。注意 Windows 上 `get_response` 收到的 path 是反斜杠。
- （11-27，用户："背景太写实了，要保证风格统一"）**新场景图别只写"同样风格"**：拿 iceberg 当参考、提示词里写了一堆细节（苔藓、地衣、水母、浮游生物、粉紫晚霞），模型就往写实走了（细碎草纹、真水、颗粒）。老场景的共同点是：**大块平滑的前景（下半屏几乎是空的）、元素很少、圆滚滚的黏土形、干净的亮天蓝 + 白色黏土云、没有细纹理**。生新场景时提示词要把这几条写死（"very simple, smooth matte, chunky rounded, few elements, big calm empty areas, NOT photographic, no fine texture"），东西只点 2–3 样；生完和老场景拼一张对比图看过再用。
- **（11-27）两个会话撞车**：定时接力会话和用户在场的会话同时在跑，各自写了"铁锈""苔原植物"两节（`rust_nail` / `pot_rust`、`tundra_plants` / `tundra_low`），课标单元映射是"单元 → 课"反查，重了会互相覆盖。以后**每开始一块新内容前先读一遍 HANDOFF 最上面、`grep` 一下 `expedition.py` 的 TRACKS**，确认没人做过；`mcp__ccd_session_mgmt__list_sessions` 看有没有别的看山会话正在跑（`isRunning`），有就不要碰同一批文件。重复的那两节已撤掉，留接力会话的版本。

## 2026-11-27 · 雾海（学英语的类杀戮尖塔肉鸽）
- **类名撞车（第二次了）**：`styles.css` 里有全局 `.a1 / .a2 / .a3`（极光条，带 `top`、渐变背景和 `drift` 动画），雾海按幕次给背景加 `a1 / a2`，结果北海的海面整张被往右推了 90px 还斜着晃。之前 `.fs-` 也和冰钓撞过。**新模块的所有类名都带模块前缀，连"状态类"也别用一两个字母的短名**（现在是 `act0/1/2`）。查法：`grep -rnE "(^|[ ,>~+}])\.名字([ ,:{.\[]|$)" web/src/*.css`。
- Windows 不分大小写：`fogfight.ts` 和 `FogFight.tsx` 会被当成同一个文件 → 引擎改名 `fogrules.ts`。
- `ChoiceStage` 是 portal 到 body 的，`.fg` 里定义的 CSS 变量（`--cw` 牌宽）到不了 → 变量放 `:root`；卡片在 flex 里要 `flex: none`，不然被挤扁。
- 新加的"看山"元素要加进 `.ks-flying` 的隐藏名单（mainmenu.css），不然主界面飞过去的那只和场景里的那只同时出现（用户报过"两个看山"）。
- codexplus：`generate` 的尺寸必须是 16 的倍数（1448×1086 会被拒，用 1440×1088；`edit` 没这个限制）。一次要很多张就 `wait_seconds: 0` 全部提交，再用 `codexplus_job_status` 收；偶尔 curl 28/55 失败要重交。
- **卡面插画（用户定）**：平面 2D 海报风（"像 P3R 的平面设计"，颜色不限、不要求只用平涂硬边），**竖版 2:3**，不要 3D / 黏土。看山的图用 `image_edit` 拿**已经是平面风的看山卡**当参考（拿官方 3D 立绘当参考会出 3D；拿平面卡当参考偶尔会丢鼻子，生完要看）。
- 卡面下 1/3 是说明板、中间压着英文词条，**主体要在图的上半**。主体偏低的图在 `fog_cards.py` 的 `SHIFT_UP` 里登记：裁掉顶上一截，底下用图自己的地面补（接缝在说明板下面看不见）。
- 雾怪 / 遗物 / 海鹦老板都是纯绿幕 `#00FF00` 生成，`fog_cards.py` 统一抠底转 webp（`python -I server/tools/fog_cards.py`）。新加的 public 文件如果页面先于文件加载过，`<img>` 会一直是坏图，刷新一下就好（不是路径错）。
- 平行测试：用户自己的 8000 / 5173 占着时，`launch.json` 里 `web-test`（5175，`KS_API=http://127.0.0.1:8002`）配 8002 的 api，`vite.config.ts` 的 proxy 读 `KS_API`。
- 测后面的房间不用一场场打：在浏览器里直接 `POST /api/kanshan/1/fogsea/fight {won:true,hp,said}`、`/pick {word:null}`，再删掉 `localStorage` 里的 `fg-fight-*`、刷新。或者把存档里敌人血改成 2。
- 句子连招是"整句都要合法"：已经成句后再出一个名词会把句子打断、回合末没有加成（实测踩到）。现在手牌上方有小标签：能凑成一句的标"成句"，会打断的标"会断句"（`F.sentenceHint`）。

## 2026-11-27 · 转场：两个看山 / 残留 / 闪
- **查转场用逐帧采样**：rAF 里记 `.ks-flyer`、所有 `/kanshan/` 图片的 `getBoundingClientRect` + **`getComputedStyle().opacity`**（motion 的 `animate()` 走 WAAPI，`el.style.opacity` 过程中不变，只看内联样式会以为没动），再用 `elementFromPoint` 判断是不是被盖住。
- **motion `animate(el, { opacity: [1, 1, 0] }, { times })` 会回弹**（实测 1 → 0.07 → 0.98 → 啪地 0），色阶层飞到一半闪回来。简单淡入淡出用单值 + delay，不用三段关键帧。
- **Flight 落地**：先摘 `ks-flying`（真看山在底下出现），飞的那个 0.18 秒淡掉，姿势不一样也不会"啪"一换；effect 清理时把跑着的动画 `stop()`。
- **ChoiceStage 关的时候**：右列（气泡 + 选项）以前没有 exit，整列满不透明停 0.42 秒再一下没了；标题 / 背景大字的 exit 用的是带 delay 的弹簧。现在右列 0.18 秒滑走，标题 / 大字 0.16 秒，整块 0.28 秒。
- **整屏画面里有自己的看山时，场景里的看山要藏**（`styles.css` 末尾 `html:has(...)`）：遮罩是淡入的，淡到一半能同时看到场景里的看山和立绘。列表里加新画面时注意类名别撞：`.mystery` 撞了雾海海图浓雾格子的 `fg-node mystery`，害海图上的看山一直不见。

## 2026-11-27 · 知乎评论接口 / 链接识别
- `https://www.zhihu.com/question/1/answer/2` 也以问题链接开头：判链接类型时**先认回答**，再认问题（`^…/question/\d+$`），不然回答链接会被当成问题登记。
- 知乎 `creator` 四个接口（本人全文 / 评论 / 统计）只认 Access Secret 所属账号；别人的内容返回 10001 "content is unavailable"（不是 20001），用它判断"不是你发的"。评论只有 AuthorToken 没昵称。
- `/api/v1/user/contents` 的 `ContentType` 是必填（文档表格写了，漏了返回 10001）。
- 8000 的 uvicorn --reload 有时不再触发重载（worker 一直是旧代码）：看 worker 进程的启动时间，比改代码早就杀掉 8000 那一串进程，用 preview_start 重开。
- CSS 类名撞车：`.wm-*` 前缀 WordMenu 已经在用（`.wm-note`、`.wm-body`），墙上地图的东西要挂在 `.wallmap` 下面而且换名字，不然会继承 WordMenu 的宽度和字号。
- ChoiceStage 换配色时**卡片底色要和背景比一下**：默认卡片是 #0b1254，poster 背景也是 #0b1254，卡片直接"消失"。浅底（ice / paper）上右上角按钮默认是浅色，也会看不清。新 look 一定要在选项 ≥4 的画面（法庭判决）上看一遍高度够不够。

## 2026-11-27 下午 · 无人值守接力
- 定时接力跑起来时没人在：`update_scheduled_task`、`preview_start` 都要人批准，会被拒。这种会话只能做不需要浏览器的部分（后端 + 冒烟 + tsc / build），前端改完写进 HANDOFF 让下一个有人在的会话验。别用 Bash 自己起服务器绕过去。
- smoke.py 不走 HTTP，直接调模块；要测 main.py 里的接口函数就 `from app import main` 直接调（`HTTPException` 用 `main.HTTPException` 接）。新表记得在段里先 `xxx.init()`（smoke 不跑 lifespan）。

## 2026-11-27 晚 · 雾海五层 / 题库（浏览器实测踩的坑）
- **开源词库**：KyleBing/english-vocabulary（BSD-3-Clause），用它的 1-初中 / 2-高中 / 3-CET4 / 4-CET6 JSON，小学是手写表。中文释义要清洗（`clean_zh`：去括号注释和词性前缀、只取第一个义项里的前几个词；带英文的释义丢掉），只收 2–16 个小写字母的词。
- **bash heredoc 里写带引号 / 反引号 / `${}` 的 TSX 很容易 "unexpected EOF"**：改大段代码用 Write 写一个 python 补丁脚本再跑，补丁里每处 `assert old in t` 防止静默没改上。
- **题目类型名别直接当 class**：QuizCard 原来把 `q.kind` 直接拼进 className，kind = "error" 时撞上了全局 `.error`（深灰底），浅色冰碑上整块变黑。现在一律 `k-${kind}`。
- **浅色外观（ice / paper）给嵌进来的组件改字色时，"状态色"也要一起覆盖**：`.tcs.look-ice .fq-etok` 的优先级比 `.fq-etok.miss` 高，点错的词变成白底白字。凡是给 look 写覆盖，把 `.bad / .miss / .on` 这些状态一起写。
- **`.tcs-lesson` 在 ice / paper 上是墨蓝底墨蓝字**（老 bug）：本来底色是墨蓝，浅色外观又把字改成墨蓝。改成浅字。窄屏 `.tcs-lesson` 是隐藏的，**重要信息（奖励）别只放在 sub 里**，冰碑交卷的奖励改成右栏一排色块。
- **ChoiceStage 是 portal 到 body 的（z 45）**，雾海自己的错误提示在 `.fg`（z 10）里面，被盖住看不见 → 提示也 portal 出去。以后在雾海里加浮层，记得它可能在 ChoiceStage 下面。
- **冰屋的输入框一直占着焦点**：进主界面 / 雾海以后按数字键，字打进了看不见的聊天框，选项没反应（StageCards 的快捷键见到 INPUT 就让路）。App 里 `away`（主界面 / 远征 / 冰窟 / 雾海任一开着）时给 `.dock` 加 `inert` 并 blur。
- **motion 元素的 opacity 是行内样式**，CSS 写 `opacity: 0` 盖不住 → 要藏就用 `visibility: hidden`。
- **`.fg-act-title b` 会套到里面所有 b 上**（海况小牌"冰晶潮"带上了大标题的橙色投影，看起来字叠字）→ 改成 `> b`。写选择器时子孙 b / span 很常见，标题类一律用 `>`。
- **大厅在 375×812 竖屏"出发"被挤出屏幕**：那条 `max-height: 800px` 的紧凑规则管不到高度 >800 的手机。窄屏也压成细条，并让 `.fg-lobby-body` 能滚。
- **Ransom 拼贴字的 `.r1` 用 `--wm-hot` 当底色**，在没定义这个变量的地方（雾海结算）就是透明底墨蓝字，深色背景上看不见。用 Ransom 的地方要自己给 `.r0 / .r1` 配色。
- **Flight（主界面 → 板块的看山飞行）找不到落点会等**：结算页没有看山落点，原来最多等 90 帧，后台标签页 rAF 被节流时主界面的大看山会盖在结算页上好几秒 → 改成最多等 500ms（按时间不按帧）。
- **锁着的选项要一眼看出来**：StageCards 加了 `lock`（虚线框 + 黄色六边形锁），岔路口锁着的门用它；开了的隐藏门盖"门开了"章。
- **词库卡的卡面**：名字条上已经有词和中文，卡面再写一遍很啰嗦。现在卡面是"字的海报"：一排排淡淡的词做底纹 + 一个巨大的首字母（Anton）。
- **验收雾海各房间的办法**（dev 用）：scratchpad 里的 `fogroom.py quiz|boss [act] [glow]|elite|gate|fork2|fork4|rest|marks|keys a,b|hidden heart|other` 直接把当前这一趟塞进某个房间，然后刷新、主界面 ↓↓↓ 回车进雾海。测完用测试前的库备份 + `sqlite3.backup()` 整库还原（api 不用停）。


## 2026-11-27 深夜 · 官方角色长相（用户抓到的错）
- **燕鸥小姐、北极熊是知乎官方角色，有官方长相，不能自己编。** 之前生成的燕鸥是一只写实胖燕鸥（灰翅膀、绿围巾、邮差包），北极熊戴眼镜围巾拿夹板，都和官方不沾边。生成任何"官方角色"之前，先上网找官方图。
- **官方长相**（百度图片搜"刘看山 燕鸥小姐"能出来，官方动画截图最靠谱）：
  - 燕鸥小姐（3D 版）：一颗蛋形圆球，**上半黑（像兜帽）下半白**；一只**浅青色大眼睛**，白色厚眼眶 + 一根往后翘的白睫毛；橙色小尖嘴；头顶**大红蝴蝶结**；两条细细的**红腿**；身侧一小块白翅膀。个子很小，大概到看山腰。2D 版是同一造型的黑线小鸟。
  - 北极熊（2D 版，没找到 3D）：大梨形白身子、头和身子连在一起没脖子、两只小圆耳、两颗分很开的小黑眼、**横着的大黑椭圆鼻子**、小嘴、手搭在肚子上、**肚子下面一个小"×"**、细腿。3D 化时照看山官方 3D 的材质（白色哑光搪胶）+ 黑腿。
  - 刘妈妈：长脸狐狸、盘发髻、紫毛衣、大白尾巴（项目里暂时没有她的图）。官方合照里还有观海、刘爸爸、路鹅甲。
- **找到参考图后怎么喂给生图**：codexplus 只收本地路径。不用下载：在内置浏览器里打开原图，JS 把 img 放大平移到角色那一块，截图——截图文件就在 tool-results 里，拷到 scratchpad 当参考。`multi_reference` 传 [官方角色图, 看山 idle.png]，提示词逐项钉死外形 + "do NOT redesign"。第二个姿势拿第一张生成图当参考，造型就稳了。
- codexplus 的 `save_dir` 只能在 `C:\Users\Mizu\Pictures\codexplus-out` 下面，写别处会**生成完才报错**（钱花了图没存）。
- 换图后：`visitors/tern_quiz.webp`（出题 / 夏末来访立绘，几乎正方形）、`words/tern.webp`（营地站姿 + 地图营地 + "鸟"词卡，**镜像过、朝右**，好在营地里面向看山说话）、`expedition/bear.webp`（摸底 / 关卡出题）。旧图备份在会话 scratchpad `old_art/`（会被清）。`.tcs-hero.wide` 调过：电脑上抬高露脚，手机上缩到 20vh 免得被气泡压住蝴蝶结。
- **长得像燕鸥的怪也要躲开**：雾海第一层的怪"雾鸥"（`fogsea/foes/gull.webp`）原来是白身子 + 橙嘴 + 橙脚的写实海鸥，用户一眼当成"雾海里的燕鸥小姐、画错了"。朋友的物种不要拿来做怪的写实样子；已重画成和雾鸽 / 雾海豹同一路的整只蓝灰雾团鸟（没有白羽、没有橙红脚），拿雾鸽 + 雾海豹当参考图生成。
- **燕鸥小姐全项目统一**：她的图只有三处——`visitors/tern_quiz.webp`、`words/tern.webp`、`scene/items/postcard.webp`（"燕鸥小姐的明信片"，原来画的是写实白燕鸥，已换成官方圆球样子在海上飞）。以后任何画面要出现她，只能拿这几张或拿它们当参考生成。
- **生词图一次出一张拼图更省**：一张 1536×1024 绿底里排 4–5 个物件（提示词写"彼此隔很远、不能碰"），再用 scipy `ndimage.label` 按连通块拆开（脚本思路：膨胀 12px 合并水花等碎块、去掉 <4000px 的碎点）。**拆完一定要看图核对文件名**：按"行"排序时，高矮不同的物件会被排到别的行，海边那张三张名字错位过。叶子、绿茶本身是绿的：绿幕阈值放高（g-max(r,b) > 200 才全透明），去绿边只在半透明边缘做，不然叶子会变灰。
- **看山的新表情（冷 / 难过 / 暖和）**：拿官方 `kanshan/idle.png` 垫绿底做 image_edit；"难过"第一次把耳朵画成耷拉的，和官方不符——提示词要写死"ears pointed, upright, NOT folded"。放在 `kanshan/feel/`。
- 来客有了 `ta` 字段（他 / 她）：Kon 和燕鸥小姐是"她"。以前认新词那一步一律写"他说的是"，燕鸥小姐教词时就成了"他"。
- **用英语 / 日语上这节课（6.5）**：外语版内容离线生成（`server/tools/gen_clil.py`，DeepSeek，temperature 0.2，带格式校验重试）写进 `server/app/data/clil.json`，运行时不调模型。**生成完一定逐条看术语**：模型会把日语术语的 `zh` 字段也写成日语汉字（氷晶、塩分），会选错同形词（散开 → 散乱 是光的散射；卤水 → かん水 是拉面碱水；北极柳 → ヒメヤナギ 是别的柳；防冻蛋白的正式说法是 不凍タンパク質）。改术语时卡片正文里的同一个词也要一起换。重新生成会覆盖这些手改，要重跑先备份。
- 外语课的说法卡：外语那句是正文、中文小字跟在下面；挑中以后飞进对话框、读出来的都是外语那句，后端记的还是中文（角色引擎和评估都按中文走）。费曼评估的提示词加了"用户可能用英语或日语讲"，自己用外语讲也能判。语言选择是个人偏好，存 localStorage（`ks-clil`），讲课卡和要点牌子用同一个 hook 同步。
- **（踩过的大坑）开发库测试前后一律用 `server/tools/dbsnap.py save/load`**：11-27 深夜手写的 `sqlite3.backup` 有一次生成了 0 字节的文件、还打印了 ok，测完把它"还原"回去，开发库被清空（level_result、placement、聊天全没了），之后几次备份都是空库的备份。最后靠更早一份核过行数的快照救回来。dbsnap 存完会核行数，空的 / 缺表的 / 没有看山的快照拒绝还原；还原后要重启 api。基准快照：`server/data/snap/base_1127.db`。
- **新手引导系统（`Guide.tsx` + `guides.ts` + 后端 `guides.py`）**：每个板块根上放 `<Guide id="..." when={...} />`，第一次打开放一段（压暗 + SVG 遮罩挖斜切洞 + 半身立绘 + 白板子），看过记在后端 `guide_seen` 表，设置 → 记录 → 新手引导"重看一遍"。参考了 driver.js / react-joyride 的"压暗挖洞 + 跟着目标量位置"，没直接用：要半身立绘和斜切大字，库的气泡改不成那样。要点：
  - 同一时间只放一段（模块级 `active` 锁），先挂上的先讲；`when` 写清楚"这块真的在屏幕最上面"——冰屋那段要把所有整屏（信箱、本子、汤锅……）都排除。**`libraryOpen` 不是整屏，是"图书馆开没开放"的开关**，混进条件里冰屋引导永远不出。
  - `at` 用 `|` 写备选；一个选择器对上好几个元素就框它们的并集（信封一手、手牌五张——容器本身可能是 0 宽或者几乎整屏）。框太大（>80% 屏）就不挖洞。
  - `opt: true` 的步骤：开讲时那块东西不在（问题箱空、这一课没外语版）就跳过这一步，不对着空气讲。
  - 板子放目标的另一边：宽屏按目标左右定立绘在哪边、目标在下半屏板子挪上去；窄屏按"上面空地多还是下面多"。
  - 评委通道 `?judge=1` 不放（有自己的导览）。测试改了 DB 的话要重启 api：备份早于 `guide_seen` 表时，还原回去表就没了。
- **内置浏览器里 preview_start 会把新开的那个标签顶到前面**：原来在测的 5173 标签变成后台，requestAnimationFrame 停了，motion 的退场动画不走完——看起来像"撤回以后句子还在""元素没消失"。先 `tabs_select` 切回来再判断。
- **雾海撤回**：战斗是前端状态机（每出一张都 `structuredClone`），撤回就是一个"出牌前的状态"栈；随机数种子在状态里，退回去再出同一张结果一样，不能刷牌。回合结束、答完考题清空。顺手修了：出过的牌飞走的 0.3 秒里还点得到、点它拿的是旧状态（加了按最新手牌核一下）。
- **内置浏览器截图在这台机器上（系统缩放 125%，DPR 1.25）经常只截到左上 80%**：视口 1024 宽时右边 20% 根本不在截图里，看起来像"元素跑出屏幕"，其实没有。判断位置一律先用 JS 量 `getBoundingClientRect`；要看右边 / 下边那块，临时 `document.body.style.transform='translate(-25%,-25%)'` 平移再截，看完清掉。812×375 这类小视口有时能截全，有时不能，别信一张图。
- **全屏浮层的根用 `overflow: hidden` 还是能被程序滚动**：日记里竖排巨字比屏幕高，点"前一篇"时 focus / scrollIntoView 把 `.nd` 滚了 144px，纸跑到屏幕上面去。根节点一律 `overflow: hidden; overflow: clip;`（clip 不是滚动容器，滚不动；hidden 留着给老浏览器兜底）。已经给 21 个 `position: fixed; inset: 0` 的根补上；真正要滚的都是里面的 `*-scroll` 容器，不受影响。
- 夜间日记矮横屏（812×375）原来最后两行被纸裁掉：纸往左边竖排字那边加宽到 70vw、行高 27，再兜底 `overflow-y: auto` + `background-attachment: local`（横线跟着字一起滚）。没有前 / 后一篇时按钮 `visibility: hidden`，不再有灰空按钮叠在看山腿上。


## 2026-11-27 深夜 · 雾海结局插画 + 尾声
- 四个结局都有整张背景图了：`web/public/fogsea/bg/{home,ship,clear,other}.webp`（1448 宽）。新三张用 `codexplus_image_edit` 拿 home.webp 当风格参考，提示词只写景、不写人（人物用立绘叠上去）。
- 结算页左边站着看山 + Archie 立绘，宽屏上图的左中部基本被挡住：**图里的主体（船、门）要么放在 35–50% 这条缝里，要么把挡住它的立绘撤掉**。爸爸的船那个结局 Archie 本来就在船上，立绘撤了；另一边那张图干脆 `scale: -1 1` 左右翻（主题本来就是"另一边"），门落在看山面前。
- 宽屏 1280×800 时图比屏幕"瘦"（1.5 < 1.6），cover 只裁上下，`object-position` 的 x 不起作用；手机竖屏才裁左右，x 才管用。调位置要两头都看。
- `.fg-home` 有一个 16 秒 scale 1.08→1 的慢推（只动 transform，一张图，手机不卡）；翻转用独立的 `scale` 属性，和 animation 里的 transform 不打架。
- 叠在图上的压暗层用真元素 `.fg-res-shade`，不要用 `::before`：`::before` 是第一个子元素，同层的绝对定位元素按 DOM 顺序画，它会被背景图盖住。
- 尾声 `EPILOGUE` 在 `FogSea.tsx`，每句 0.55s 递上来，带 `en` 的那句（Archie 说的英语）递上来后自动念一遍，点了再念；统计和卡片的出场延迟接在尾声后面（`after`）。"雾散了"那段会用这趟教会的第一个词。
- 大家伙出场台词 `BOSS_LINES` 改成 `[英, 中, 英, 中…]` 平铺：前端两两一组轮播，点一下下一句，带进度点；老存档里两个元素的照样能用。
- 测结局的办法：`dbsnap save` → 写个小脚本 `fogsea._finish(kid, run, "won", ending=...)` + `_store`（要把 `run["seen"]` 去掉）→ 刷新进雾海 → 测完 `dbsnap load` + 重启 api。
- 雾海战斗的窄屏规则是 `(max-aspect-ratio: 1/1), (max-width: 760px)`，636×622 这种"窄但不竖"的窗口也会吃到竖排布局，雾那一栏只剩 128px 高、雾却要 233px，往上溢出压住句子条。加了 `(max-width: 760px) and (min-aspect-ratio: 9/10) and (min-height: 461px)` 改回左右排。**以后加媒体查询要想到"窄 + 不竖"这个夹缝**，量法：`getBoundingClientRect` 看容器高和子元素高。
- 冰碑测法：快照 → 脚本把 `run["room"]` 设成没做的 quiz → 页面里先 patch `window.fetch`，把 `/fogsea/quiz` 的 POST body 改成全对（对错是前端判的，后端只收 bool 数组）→ 做完五道。**选项题按数字键是"选中并确认"**，最后一道按完数字再按回车会直接点到结算页 autoFocus 的"接着漂"，看着像结算页一闪就没了——不是 bug，是多按了一下。
- en.lab / 营地走查：快照里直接往 `lang_progress` 插前几组 `learned`（taught 全填 taught），再把一课的 `lesson_progress.learned_at` 填上，就能开最后一组；营地选词题数字键 + 回车能一路走，配对题和拼句子要点。
- 新手引导立绘：宽屏上目标在下半屏时板子会挪到上面，但立绘还站在下角，正好压住"底下一整条按钮"这种目标。`Guide.tsx` 现在按立绘大概占的矩形（高 min(56vh, 62vw)、宽 ≤ 40vw）和目标框算重叠，重叠超过 24px 就加 `.nohero` 把立绘收掉。以后加引导步，目标在左下 / 右下角的都不用再单独处理。
- 测引导：`DELETE /api/kanshan/1/guides` 全清，再 POST 掉不想看的那些；热更新会让正在放的引导从第一步重来（它看完才记）。

## 2026-11-27 深夜 · 雾海词库页
- **全局类名撞车又来了**：词库页的 `className="fg-pool-note sm"` 被 `starmap.css` 的 `.sm { position: fixed; inset: 0 }` 吃掉，搜索结果那行字变成一整屏的蓝底盖住全部内容（DOM 里元素都在、位置也对，只有截图是空的）。查法：`document.elementFromPoint(x, y)` 看点到的是谁。**新类名一律带模块前缀**，别用 `sm / a1 / on` 这种短名做独立类。
- `.slant`（clip-path 斜切）会把按钮里 `position:absolute; top:-10px` 的角标切掉一半，角标要放在按钮框里面。
- 横向滚动的架子（手机上）要把选中项滚到中间：`rail.scrollTo({ left: on.offsetLeft - rail.clientWidth/2 + on.offsetWidth/2 })`，不然默认选的"四级"在屏幕外。
- 7000 个词一次发给前端：`/fogsea/bank` 预先 gzip（250K → 约 70K），前端一次拿全在内存里筛；列表 240 个一页，IntersectionObserver 往下铺，手机不卡。
- 本地库里有一趟没走完的雾海时进不了大厅：测之前把 `fogsea_runs` 那行和 `fogsea_stats.prefs` 备份到 scratchpad、删掉，测完原样写回。
- 随便抽之后要把词性筛选清回"都看"：从"动词"里抽、程序补进来的名词会被筛选藏起来，看着像少抽了一个。


## 2026-11-28 · 看山的大脑
- **d3-force（ISC）只拿来算位置**：`forceSimulation(...).stop()` 后手动 tick 400 次，算完就固定，渲染用普通 SVG + motion。别让它每帧跑（手机卡），也别在数据变了重排（删一个点整张网会跳）——位置存在 state 里，只在第一次拿到数据时排。
- 排版单位和画出来的大小要一致：排版时按固定 NOM 算碰撞半径，画的时候节点和位置一起乘 fit 缩放。一开始节点按屏幕固定像素画、位置却缩小了，词贴纸叠成一团。贴纸是横长条，碰撞半径按宽度的 0.42 倍取。
- 横着摊开的网放进竖屏会很小：竖屏把 x / y 对调再 fit。
- **SVG 上做拖动时别一按下就 `setPointerCapture`**：捕获以后 click 的 target 变成 svg 本身，节点上的 onClick 不触发。拖出 6px 再捕获。
- "同一个东西变成窗口"的写法：`clip-path: inset(top right bottom left round 18px)` 从泡泡的 rect 撑到全屏（`transitionEnd` 摘掉），上面盖一层同色（白）慢慢淡掉；关的时候白层 `exit` 淡回来再缩回去，看起来就是缩回那个白泡泡。
- 内置浏览器开手机尺寸时，`computer` 截图是缩放过的，但 `left_click` 用 ref 点的是页面坐标；按截图坐标点会点歪，用 find 拿 ref 再点。

## 2026-11-28 · 知乎问题街
- **画风先对齐再生图**：用户说"跟冰钓一样"就是冰钓那种平面描边卡通（看 `kanshan/fish/*.webp`），不是冰屋的黏土。我先按黏土生成了一批，被纠正两次。生图前先把参照画面的素材打开看一眼。
- 平面风格生成小动物：`codexplus_image_multi_reference` 拿两张平面看山当"只参考画法"，提示词写 flat 2D、even outlines、no 3D，9 只风格一致；官方角色（北极熊、燕鸥小姐）额外放它们的原图当身份参考。
- 走路帧：先生成一帧跨步，再用它当参考生成"过渡帧（两腿并拢）"。直接要"换另一条腿在前"，模型给出来几乎一样的图。两帧必须用**同一个裁剪框**（先抠绿、取所有帧的并集 bbox），否则来回切会抖。
- 切帧别换 `<img src>`：每切一次都发请求、解码（dev 下网络面板一秒好几个 200）。几帧叠在一起、只切 opacity。
- codexplus 渠道并发会超时（curl 28）：一次只发一张，或者 `wait_seconds: 0` 拿 job_id 再查。
- 无限横版：每层按 `floor(offset / tileW)` 算第几块，用块号当种子随机摆东西；只在块号变了才重新渲染，平时 rAF 里只写 `style.transform`。
- 相遇触发要考虑"上一次还没完全结束"：道别那几秒也要允许下一次开始，已经走过头的直接算过去，不然小动物会跑到看山身后才开始打招呼。
- 内置浏览器里测试的标签页要 `tabs_select` 到前台，不然 rAF 被降速、截图是旧帧。
- 昼夜：关键帧 + smoothstep 插值、每 5 秒更新，一小时的变化摊成 700 多步，看不出跳；SVG 的颜色用 `style={{ fill: "var(--far)" }}`（presentation attribute 不认 var()）。
- **视差层别用取模平移**（问题街闪烁，用户 11-28 发现）：`translate(-(offset % tileW) - tileW)` 在换块那一帧先归零，而 React 的新块要等下一次提交才画上，中间空一帧 → 画面一闪。改成块按世界坐标摆（`x = i * tileW`）、整层 `translate(-offset)`，位移永远连续。
- 黏土画风的看山不要飞进平面画风的画面（主菜单 → 问题街）：落地那一下画风会跳。改成冰洞张开后，平面的看山自己从左边走进来；回主菜单也不飞。
- **横版场景"东西不着地"**（问题街，用户 11-28 说是严重穿帮）：地形用曲线画、物件却按固定 y 摆，地形一凹东西就飘。地形写成高度函数 `hy(x)`（两端回到基线，块与块接得上），曲线和物件都从它取值，物件再往下沉几像素。块状地形的填充 path 别整圈描边——左右竖边会在接缝处画出一道竖线，只描上沿。
- 随机分区别用"每段独立随机 + 跟上一段比"：上一段如果被改过，比较就失效，还会出现某几个区扎堆、某个区很久不来。用"每 N 段一轮洗牌"（Fisher–Yates，种子 = 轮号），交界处首尾相同就换一下，六种都能走到、相邻不重样。
- 横版里会被角色踩过的路面上别画坑 / 池子（冰洞、温泉），放到路下面的雪地里。
- Bash 里 `cat > file` 后面没跟 heredoc 会一直等 stdin，命令卡到超时。
- **录宣传片 / 演示片的流水线**（`promo/`，11-28）：Playwright（`playwright-core` + 本机 Chrome，`channel: "chrome"`）驱动真 App，CDP `Page.startScreencast` 抓帧（每帧带时间戳）→ `master.py` 按时间戳用 ffmpeg concat 拼成恒定 30 帧 1080p 母版 → `cut.py` 按剪辑单（JSON）裁段、变速、推拉、叠化、叠字幕牌（`cap.mjs` 用 HTML 画透明 PNG）、配乐。录制用独立服务 `api-promo`（8002，`DB_PATH=server/data/promo.db`，大人模式、名字"小满"），每段开头把 `promo_base.db` 拷回去，不碰用户的库。
- 这台机器是 Intel 核显，1600×900 录冰屋只有 ~20 帧。**录制时把页面时间放慢一半**：`addInitScript` 改 `performance.now` / `Date.now` / rAF 时间戳 / `setTimeout` / `setInterval`，CDP `Animation.setPlaybackRate(0.5)` 管 CSS 和 WAAPI；脚本里的等待和鼠标移动都除以 0.5；帧时间戳乘 0.5 折回页面时间。等效 35–50 帧，片子很顺。顺带模型回复的等待也减半。
- 新手引导在录制库里要先全部标成看过（`POST /api/kanshan/1/guides/<id>`），不然每个板块第一次打开都弹引导。
- ffmpeg 9 里 `-filter_complex_script` 没了，用 `-/filter_complex 文件`。
- ffmpeg 剪辑：同一个输入要切好几段时先 `split=N` 分路再各自 `trim`（直接重复引用同一路，后面的段拿不到帧、片子会短一截）；`concat` 和 `xfade` 混用要每段都 `settb=1/30`，不然 xfade 报时基不匹配。输入编号按"第几个 -i"算，别拿参数列表长度当编号。
- 宽屏上"地图 / 网格只占中间一条"的板块，先查容器有没有 `contain: paint`：它会把故意画出容器的背景（铺满视口的冰壁、海面）裁掉，看起来像两边空了一大块。
- **配乐走 Yir**（11-28）：Suno 自己的 key 池全空时，Yir MCP 里有 `suno/suno-v6`，纯音乐一次 2 首 0.05 美元（APIMart 渠道），约 50 秒出结果。流程：quote → 跟用户说金额等确认 → generate（同参数、max_cost）→ get_job → 签名链接一周过期，马上 curl 下到 `promo/out/suno/`。这次两首 93 秒 / 127 秒，宣传片用 a，演示片用 b+a+b 交叉淡化拼成 341 秒。
- 重录某一段会 `rmSync` 掉整个 `out/<段>/`（连母版一起），重录完要重新跑 `master.py <段>` 再剪。

## 11-28 · 冰窟房间整屏构图
- 冰窟房间是从节点 clip-path 圆形推开的（一镜到底），所以**不能直接套 ChoiceStage**（它 portal 到 body，父层的 clip-path 管不到）。做法：在房间自己的容器里画同一套语言（竖排巨字、半屏立绘、斜切色板、描边巨型英文），配色另起一套，免得和讲课 / 营地一个样。
- 色板颜色要和背景色阶拉开：冰壁题最早用知乎蓝 #1772f6，压在 #1428c8 的背景上几乎看不见，换成冰白 #e8f6ff 才立住。气泡投影也别用色板色（落在色板上就没了），统一用藏青。
- 立绘朝向：point.webp 原图指向左，放在左边会指着屏幕外，加 `scale: -1 1` 翻过来指向右边的内容（`scale` 属性和 motion 的 transform 不冲突）。
- 浏览器截图偶尔截到入场动画中间（色板 scaleX 还没展开、立绘还没滑到位），先用 getComputedStyle 核一下再判断是不是 CSS 没生效。
- bash heredoc 里一段很长、带很多引号的 python 会报 "unexpected EOF while looking for matching"；长 CSS 先用 Write 写到 scratchpad，再用短 python 拼进去。
- 录片用的 api-promo（8002）和 web-test（5175）是**同一个 promo.db**：录制进行中别在 5175 上点冰窟 / 雾海，会和录制脚本抢同一趟（11-28 点了一下，服务器回"这个房间还没走完"）。

## 11-28 · 宣传片 v2：Remotion 动态排版（用户："每个部分都要展示""没什么设计感"）
- 开源：**Remotion 4.0.540**（React 写视频，`promo/mg/`）。渲染用本机 Chrome：`npx remotion render src/index.ts Promo out.mp4 --browser-executable="C:/Program Files/Google/Chrome/Application/chrome.exe" --concurrency=6`；单帧检查用 `npx remotion still ... --frame=N`。
- 流程：`mg/chapters.json`（21 个板块：中文名、英文、一句话、拍数、版式、立绘、素材段）→ `python mg/build.py`（librosa 找拍点 → 每块起止帧落在拍点上 → ffmpeg 把录屏母版裁好、变速成刚好的帧数放进 `mg/public/clips/` → 写 `src/timeline.json`）→ `src/Promo.tsx` 排版。素材预先变速好，Remotion 里只按 1 倍放，最省心。
- 版式：每块先一张整屏字卡（巨型编号被左边裁掉一截 + 拼贴大字 + 斜板 + 描边巨型英文 + 半屏立绘），字卡沿斜线裂成两半滑开露出画面（不硬切）；画面四种排法轮换：全屏 + 铭牌、斜放画框 + 竖排大字、双联斜条、三联斜条（一句话按逗号拆给每条）。四套色板（知乎蓝 / 藏青 / 冰白 / 知乎橙）按编号轮换。右上角 21 格进度跟着拍子跳。
- 立绘别放大太多：320px 的 tone 图放到 800px 一眼就糊，`SRC_H` 表按原图高度封顶 1.35 倍；名字前加 `!` 镜像，复用同一张不显重复。
- 中文粗体用系统自带的 `NotoSansSC-VF.ttf`（可变字重到 900），英文用 web 构建里的 Anton；在 Remotion 里用 FontFace + delayRender 等字体加载完。
- 录制补的段：`camp langbox mystery report`（scenes.mjs 末尾）。每天第一次打开有"第 N 天"整屏，`menu()` 要等 `.dt-disc` 消失再点，不然点击被挡、会误进别的板块。

## 11-28 下午 · 幼幼 / 长辈模式过一遍（无人值守那次）
- **小朋友模式（toddler / kid）不接知乎**：冰钓是朋友的漂流瓶、报纸是朋友们的小报、问题街只打招呼、法庭用写好的辩题、汤锅不标知乎答主。所以给小朋友看的文案（引导 `guides.ts` 的 `kid`、主界面 `subKid`）**不能提知乎**，不然就是假装有知乎。以后加新板块的引导，记得写 `kid`；那块东西小朋友模式没有就写 `kid: false`（这一步跳过）。
- 引导在幼幼模式下每一步自动读（`Guide.tsx`，`speak` 读 `kid` 那句）；问题街小动物的话、冰钓的问题 / 答案、信箱拆开的信也读。语音合成挪到了 `web/src/speak.ts`（`Camp.tsx` 还 re-export，老的 import 不用改）——**别从 `Guide.tsx` 去 import `Camp`**，Camp 自己 import Guide，会成环。
- Kon 的日语（假名）要用 `ja-JP` 的声音，不然中文声音念假名很怪（`Street.tsx` 的 `voiceOf`）。
- **Bash 工具里的 heredoc 会吃掉反斜杠**（`\n`、`\u` 写进去变成真换行 / 真字符，TS 里就成了未闭合的字符串 / 正则，Python 里报 unicodeescape）。要写含反斜杠的改文件脚本，先用 Write 写到 scratchpad 里的 .py 再跑，或者改完用 Edit 修。
- 无人值守的定时会话里 `preview_start`、`update_scheduled_task` 都要人点确认，起不了服务器 → 只能做静态的活（CSS / 文案 / 类型检查 / 冒烟），浏览器实机看留给有人在的会话，并在 HANDOFF 写清楚"没看过"。
- **宣传片里"静止画面"的坑**（11-28）：海龟汤 / 极夜推理这类等模型回答的玩法，录像里大段时间画面不动（等回复 10–20 秒），剪的时候按秒数拍脑袋取段，正好取到静止段，用户看到的就是一张图。做法：① 录制脚本里真打字提问，并**等元素出现**（`.soup-log .thinking` 消失、`.my-talk li` 数量变多、`.my-truth` 出现），不要固定 `wait`；② 剪之前用 ffmpeg 算逐帧差（`tblend=all_mode=difference,signalstats` 的 YAVG）画出动静时间轴，只取有动静的几小段拼起来；③ 动静集中在画面一角时，`chapters.json` 的素材段可以带第 4 项裁切框 `"w:h:x:y"`（1920x1080 坐标，build.py 会 crop 再放大），做成推镜，别超过 1.33 倍（母版是 1600x900 放大的，再放大会糊）。
- 极夜推理脚本指认时随便点一句多半点错（北极熊会说"这句话在冰原上完全说得通"），这一幕本身也好看；之后点"不猜了，看真相"进真相页。
- 帧差判"静止"会**漏掉打字**（一个字只改几十个像素，YAVG < 0.8），所以帧差只用来找大块变化（卡片弹出、盖章、翻页），打字段要抽帧肉眼看。热梗（Archie）回信要 30–40 秒（页面时间），录制脚本等 `.oc-after` 不准，回信出现时画面整块换成"他哪里理解偏了？"三选一，用帧差能找到那一下。账本记一笔后看山会先问"今天花了 N 元，对吗？"，要点 `.ld-check .ok` 才能记第二笔。
- 11-28 补录：词卡盒（翻词卡）、星图（点亮的星一颗颗点开）、账本（记两笔）、热梗（讲给 Archie 听 → 他复述）、夜里日记（翻页 + 自己往下写）、生日（送围巾 → 他的回话），脚本在 `promo/scenes.mjs` 的 langbox / starmap / ledger / meme / diary / birthday。

## 2026-11-29 · 补验时踩到的
- **入口不能藏在"有时才出现"的东西上**：大脑的入口是心里话泡泡，但泡泡只在聊过以后才有，刚进冰屋的人（和评委导览、冰屋引导）点不到。凡是当入口用的 UI，没内容时也要有个待机样子（`.thought.idle` 冒"嗯……"）。
- **小朋友版引导不只换正文，标题也要看**：正文换成了小朋友版，标题还写着"它们举着的牌子""讲过的话能拿去知乎"（小朋友模式没有牌子、不接知乎）。`GuideStep.kidTitle`。
- **幼幼模式的选项按"听得懂"挑，不按数据全不全**：冰钓 15 个学科鱼饵对三四岁的孩子没意义，只留 6 个一听就懂的。
- **深色外观下写死的灰字**：`#535861` 在浅色面板上是正常的说明字，系统切深色以后 `--surface` 变成 `#1e2025`，对比度只有 2 左右。说明字一律用 `var(--text-soft)`；白底泡泡这种固定浅底的才写死颜色。
- **浮在画面上的说明卡要会让路**：评委导览卡片在电脑上在右上角，手机上占了上半屏，正好盖住它要指的墙上地图。做法：每次环的位置更新，按卡片**原位**（先清掉 inline top 量完再还原，不然挪过以后再量会来回跳）判断重叠，重叠就挪到环下面，放不下再放上面。
- **测试库的流程**：promo.db 测前 `cp` 到 scratchpad，测完停 api-promo、拷回、删 `-wal/-shm` 再起。`POST /guides/{gid}` 会把任意 gid 记成看过（别把 `reset` 当路径 POST，清空是 `DELETE /guides`）。
- 浏览器面板被藏起来时（`tabs_context` 显示 hidden），截图 / 按键会超时，要先 `show_pane preview`。
- **出 PDF**：md → 自己写的小转换（`docs/submit/build_pdf.py`）→ HTML → `chrome --headless=new --no-pdf-header-footer --print-to-pdf=…`。封面用 `@page :first { margin: 0 }` + 整页 297mm 高的 section。要看 PDF 长什么样：系统 python 有 `pymupdf`（`page.get_pixmap(dpi=60)` 拼联系表），没有 poppler，Read 直接读 PDF 页会报错。
- **写对外材料前先核代码**：HANDOFF 里写过"问题街用按画像推荐"，实际 `question_recommendations` / `global_search` 只封装了没人调用。对外写的每个"用到了 X"都要 grep 到调用点。
- **WorkBuddy 发布**（11-29）：发布命令是 `workbuddy sites deploy`（WorkBuddy 自己的 agent 里才有）。它的安全策略会拦"一次删很多文件"：vite 清空 dist、PowerShell `Move-Item` 跨不动时的"复制再删"都会被拦，后者会把目录拆成两半。所以挪大目录在 Claude Code 这边用 `mv`（同盘改名）做好，再让 WorkBuddy 只负责发布；发完自己挪回来并核文件数。


## 2026-12-05 · 知乎登录 + 每人一只看山
- **全站原来共用 kid=1**：谁打开链接都是同一只看山、同一份聊天。现在前端一律请求 `/api/kanshan/me/...`，`main.py` 里的 `_WhoMiddleware`（纯 ASGI）按 HttpOnly Cookie `ks_sid` 把 `me` 换成这个人的看山 id；别人的数字 id 返回 403；id=1 演示看山谁都能看（`?judge=1` / `?demo=1` 走它）。
- **第一次来要先认人再渲染**：`main.tsx` 先 `await loadMe()`（`/api/auth/me` 发会话 + 一只蛋），再挂 App。不然十几个并发请求各自发一只看山。
- **知乎 OAuth 坑**（`vendor/.../oauth.md` 实测）：回调参数叫 `authorization_code`（token 接口表单字段还是 `code`）；回调**不带 state** → 关联校验靠 HttpOnly 的一次性 nonce Cookie（`ks_oauth`，10 分钟）；token 约 1 小时、没有 refresh。token 过期就停手，绝不退回 Access Secret 所属账号；会话（身份）不跟 token 一起过期，已同步的快照照用。
- **`uid` 是 int64，可能超过 JS 安全整数**：后端 Python 解析不丢精度，存成字符串，前端从来不碰。
- **用户数据接口要两样凭证**：`Authorization: Bearer <Access Secret>` + `X-OAuth-Token: <用户 token>`；本人全文 / 评论 / 统计四个 creator 接口不认 OAuth（只能读 Access Secret 那个号）→ 登录用户的评论只能看 `CommentCount` 涨没涨，涨了寄一封"多了 N 条评论"的信（`mail.track_count`）。
- **本地测登录**：`.claude/launch.json` 的 `api-mock`（`ZHIHU_OAUTH_MOCK=1`，库在 scratchpad）+ `web-test`。**vite 的字符串 proxy 会改 Host**，回调地址按 Host 推出来会跳到 8002 而不是 5175、nonce Cookie 对不上 → 必须像线上一样把 `ZHIHU_OAUTH_REDIRECT_URI` 写死。
- **StrictMode 下挂载 effect 跑两遍**：在 effect 里"读一次就清空"的标记（`?login=ok`）第二遍就没了、还会被覆盖 → 放到模块顶层读一次（`App.tsx` 的 `LOGIN_FLAG`）。
- **"第 N 天"被裁**（用户 12-05）：数字格 `overflow: hidden` 会把斜体数字伸出去的尖切掉 → 改 `clip-path: inset(-0.04em -0.6em ...)` 只裁上下；背景半透明时主界面的字（底部说明、泡泡）压在日期条上 → 背景改不透明；"下一次长高"的条和日期行撞 → top 按巨字 + 日期行高度算；4:3 一类的屏单独缩巨字、收尺子。
- **第一次来，三样东西别叠在一起**：DayTurn（第 1 天）、问名字的气泡、主界面引导原来同时冒出来。`App.tsx` 的 `visitDone / dayPending` + `MainMenu` 的 `quiet`：先第 N 天，关了再打招呼，最后才引导。
- **整个库被换掉时自愈**：录片脚本开头把 `promo_base.db` 整个拷到 `promo.db`（服务还开着），老的备份里没有 `sessions` 表 → `auth.lookup / new_guest` 遇到 `sqlite3.OperationalError` 先 `init()` 补表再查。`promo_base.db`、`live.db` 也已经跑过一遍 lifespan 迁移。**每次 WorkBuddy 发布都会把 `server/data/live.db` 一起传上去，线上所有人的数据会被重置**：最后一次发布要在开放给评委之前。
- **授权回来白屏几秒**：回调里 `await account.sync(...)` 连调四五个知乎接口才跳回去 → 改成 `account.sync_later`（`asyncio.create_task`，引用存在集合里免得被回收）；`sync` 加了同一账号同时只跑一趟的锁（信箱 / 冰钓的顺手同步不会和它撞）。
- **登录了以后的文案要跟着变**：信箱引导第二步原来一律说"把链接投进来"，登录用户看到很怪 → `GuideStep.linked`（登录了换这句，`Guide.tsx` 用 `currentMe()` 判断）；信箱"寄到知乎"那行写清楚挂了几个问题、几篇回答和想法，一个都没有就说以后发的会自己挂上。
- **录片脚本被"晚半拍的引导"吃掉点击**：引导要等 `/guides` 读回来才出，常在点下一个东西的那一刻盖上来，点击落在遮罩上，后面一串全错位（信箱没打开、冰钓的"放线"没点上）。新用户那段的做法：登录、打完招呼以后 `fetch('/api/kanshan/me/guides/<id>', {method:'POST'})` 把不想拍的引导记成看过，再 `goto` 一次；要拍的引导（信箱）显式等 `.gd-panel` 出现、一步步点掉。
- **Access Secret 那个号是空号**：本地假登录读的是它的数据——没发过问题、没收藏，只关注了知乎日报。所以录片里信箱不会自动挂上问题，冰钓只有"知乎按你的账号推荐的"那几条。不能为了好看往库里塞别人的问题冒充"你的"。
- **宣传片 v3（`promo/mg/v3.json` → `build_v3.py` → `src/PromoV3.tsx`，合成 id `PromoV3`）**：按故事走，不按板块排——钩子（市面上的 AI 都在当老师 / 这一只反过来当学生）→ 第 1 天 → 教他（左边五步圈一直在、右边画框里一步步换，一镜到底）→ 他只会你教的东西 → 世界蒙太奇 4 拍 → 2 拍 → 1 拍越剪越快 → 知乎（同样一镜到底）→ 长大 → 片尾。每个镜头的素材前后各多裁 TR=8 帧，进场转场时画面在动；转场三种：斜切扫过、冰晶六边形推开、整块上推，没有淡入淡出。**Sequence 要按时间先后渲染**，一镜到底那两段在它第一步的位置插进去，不然后面的镜头被压在下面、变成硬切。
- **"第一次打开现编"的东西要提前在后台编**：报纸（每天）要 11 秒、法庭（每周）要 15 秒，用户点开以后对着"拆报纸的绳子"干等。做法：`paper.warm / court.warm`——冰屋里看一眼报纸在不在（`/paper/peek`）、主界面查法庭小旗（`/court/peek`）时，没有今天 / 这周的就 `asyncio.create_task` 在后台编；`today() / current()` 遇到后台正在编的就 `await asyncio.shield(task)` 等它，不另编一份（同一个 kid+日期只跑一趟）。实测：报纸点开 11s → 3s（还没编完时）/ 0.05s，法庭 0.05s。新加"第一次打开才生成"的板块照这个做。
- 录片时机器忙（录制 + 编码），模型、知乎接口都会慢一大截：海龟汤北极熊回一句 30 秒、冰钓放线 36 秒，单独测都是 2–3 秒。剪片子时这些等待剪掉，别误判成产品问题；但真慢的（上面两条）要修。
- **雾海地图上"浓雾"格子把旁边的格子盖住、点不动**（12-05 录片时发现，真实玩家也会遇到）：雾海格子的 class 是 `fg-node <类型>`，类型 `mystery` 正好和极夜推理的根 class `.mystery { position: fixed; inset: 0; z-index: 42 }` 撞名——只要这次会话里打开过极夜推理（mystery.css 加载了），浓雾格子就变成一个 561×678 的透明大块压在别的格子上，点哪儿都落在它身上（它是 disabled 的）。`aurora`（极光）和冰屋天空的 `.aurora` 也撞。修法：两处根选择器改成 `.mystery:not(.fg-node)`、`.aurora:not(.fg-node)`。**以后新板块的根 class 别用常见单词**（加前缀，像 `my-`、`fg-`），或者组件里的状态 / 类型 class 别直接用数据里的类型名。查法：`document.elementFromPoint(格子中心)` 拿到的元素不在这个格子里，就是被别的东西盖了。

### 2026-12-05 冰湖法庭总是退回预设题（已修）
- 站内搜索一次最多 10 条，混着文章和别的问题，落到某个热榜问题下的署名回答常常只有 3 条；分三方要 6 条论据、每条回答最多用两次，3 条刚好卡死，模型一凑不齐就整个退回"朋友们自己的看法"。
  修法：`answers_by_search` 不够 5 条就换说法再搜（前半句、前半句 + "回答"），按 ContentID 去重合并；缓存键改成 `sa2:`。
- **更要命的**：挑题那一步模型偶尔把编号和改写对错位——辩题写的是第 i+1 条（"自学日语现实吗？"），回答拉的是第 i 条（做饭）。
  加了 `_same_topic`：改写的辩题和原题至少有一个实词双字相同，不然只给它这一条重写一次，还不对就不用热榜。
  以后凡是"让模型从列表里挑编号 + 顺手改写"的地方都要这样核对一下，别信它的编号和文字是同一条。

### 2026-12-05 录片补记
- **晚上打开日历会先翻到今晚的日记**（night_unread）。录"生日""成长报告"要先看有没有 `.nd`，有就 Esc 合上，不然整段录的都是日记。
- "纠正他"页面上有两处同样的字（标签 + 按钮），`getByText().first()` 点到的是不能点的标签。要点 `.pp-go`。凡是 tryText 点不动的，先查是不是同字多处。
- 额度用完、回合中断时，应用会把 preview_start 起的服务停掉；后台录制还在跑就会对着死服务录。中断回来先 `preview_list` 看服务还在不在，录过的段要重看。
- 星图天空原来最宽 980px，大屏两边纯黑：现在天空 / 星区色带铺满整屏（`off = (vw - W) / 2`），星星仍在中间 W 里排；`.sm-scroll` 要 `overflow-x: hidden`，不然右边伸出去的色带会带出横向滚动。
- 词卡盒宽屏右半边空：≥1100px 且横屏时加大立绘（Archie 举卡 + 看山），词卡墙靠左。
- 第 N 天：桌面上"下一次长高"条的位置是按巨字高度估算的，第 1 天会压住"12 月 5 日"。估算系数从 1.9 + 3vh 调到 2.6 + 4vh。
- 信箱"带回知乎"：知乎搜索出错时原来当成"没搜到"，界面说"好像还没人这么问过"——这是假话。`askbox.similar` 现在多回一个 `searched`，没连上时说"知乎那边这会儿没应声"。凡是"搜不到"和"没搜成"会走同一条路的地方都要分开。
- 那行字原来是给深色底写的浅色（`rgba(232,246,255,.92)`），放在白色投递口上几乎看不见；改成 `var(--text-soft)`。
- 讲课里"去直答借一张"的按钮要先用过一次"提示"才出来（`cards.hints > 0`）。录片 / 导览要先点 `.tc-hint-btn`。
- Confirm 确认框原来不设字色，继承父级：雾海里父级是白字，问话白底白字看不见。`.confirm` 加 `color: var(--text)`。弹层组件都要自己定字色，别靠继承。
- 冰钓第一次甩竿要 15 秒（之后 0.08 秒）：冷启动时给 4 个热榜问题**一个个**搜高赞回答，每个约 2.5 秒。改成 `asyncio.gather` 并行，并且进冰屋（`/court/peek`）时 `fishing.warm` 在后台先拉好。录片里那 36 秒的空等就是这个。
- **同步接口里起后台任务是空操作**：FastAPI 把 `def` 接口放进线程池跑，里面 `asyncio.get_running_loop()` 抛 RuntimeError，`brew_later / write_later / find_later` 都被 `except RuntimeError: pass` 吞掉了——海龟汤"打开就顺手熬下一碗"、极夜推理预写、本子里找答主，**从来没在后台跑过**，每天第一次打开都现熬（汤 15 秒以上）。已把 `soup_overview / get_notebook / mystery_overview / mystery_accuse / mystery_act` 改成 `async def`。以后凡是调用会 `create_task` 的函数，接口必须是 `async def`；最好别 `pass` 掉这个 RuntimeError。

## 2026-12-05 下午 · 出片检查
- `master.py > master.log` 时 Python 输出是块缓冲，整批跑完才写日志；要看进度直接 `ls out/*/master.mp4` 的时间，别盯日志。（要实时就 `python -u`）
- 素材时间点填进 v3.json / demo3.json 以后，**先抽每个镜头的首尾帧拼一张总表**再渲染：这次就抓到宣传片"冰钓"一镜末尾混进了设置画面（newcomer 100s 已经是设置了）。演示片按每条字幕的中点抽帧、把字幕印在缩略图下面，一眼能看出字和画面对不对。脚本思路：ffprobe 取时长 → ffmpeg `-ss` 抽帧 → PIL 拼图，中文字用 `C:/Windows/Fonts/msyh.ttc`。
- Windows 的 ffmpeg 不支持 `-pattern_type glob`，拼图用 PIL。
- 渲染途中要改素材：先杀掉 remotion 进程（`Get-CimInstance Win32_Process` 按命令行找 PromoV3），再重建 clips，不然读到写一半的文件。
- 演示片成片用 `ffmpeg -vf "scale=320:-1,freezedetect=n=0.002:d=2.5" -f null -` 找"画面不动超过 2.5 秒"的地方，按 demo3tl.json 的章节起点换算回章节和素材时间。这次查出热梗段 9.7 秒不动：录制脚本只等了 `.oc-after`，没点"他哪里理解偏了"的卡片。**录制脚本要把每个功能走到真正的结尾**，结尾元素等不到时联系表上会是一长串一样的帧，出片前要看。
- Git Bash 的 `mv` 挪 `promo/`（大目录）有时 Permission denied，PowerShell `Move-Item`（同盘就是改名）能挪；先查有没有 `tail -f` 之类的进程开着里面的文件。

## 2026-12-05 晚 · 知乎登录回调 / 串门
- **知乎授权页点「确认授权」后，浏览器会对回调地址发两次请求**（网络面板里一串 `ERR_ABORTED`）。第一个请求在服务端已经换好 token、绑好账号、删掉旧会话，但浏览器丢掉了它的响应；第二个请求的授权码已经用过 / nonce 已经作废，只能回"没登上"。结果：旧会话没了、新会话 Cookie 也没到浏览器，用户变成一只新看山。修法（`main.py` `_callbacks`）：按授权码记住结果（5 分钟），重复来的、且带着同一个 nonce Cookie 的请求拿同一个会话；成功时响应里只发一个 Set-Cookie。用 api-promo 的假登录并发打两次回调验证过。
- 线上（WorkBuddy 沙箱）偶尔第一下回 502：网关层的，请求没进程序。刷新 / 再走一遍就好。
- **CSS 类名撞车**：问题街上的相遇元素是 `st-animal ${animal}`，串门那只 animal 叫 `kin`，正好撞上浮层根样式 `.kin { position:absolute; inset:0; overflow:hidden }`，被压成 0 宽、看不见。浮层根改叫 `.kin-stage`。**动态拼进 className 的 id，别和组件根类名同名。**
- 浮层里有输入框时，容器用 `overflow: clip`（不是 hidden）：hidden 的容器还能被 focus / scrollIntoView 滚动，整个浮层会被往上推一截。
- 串门（`kin.py` / `Kin.tsx`）：异步，不联机。问题街第二次相遇换成别人家的看山（大人 / 长辈模式、学过东西、没关串门；学了你没学的优先）；对话模型写（校验三次不过用写好的兜底）；对方信箱里收到他家看山写的信，托的话附在后面（过滤链接、联系方式、地址、危机词）；"去教他"在你的地图上把那一课翻开并打开那条线。只分享阶段、性格、课名，不带原话、名字、知乎昵称；称呼"N 号冰屋的看山"。

## 12-05 晚 · 演示片补串门
- 录制库 `promo_base.db` 原来只有一只看山（id 1），串门要第二只：加了 user 2「邻居」+ kanshan 2（成年，学会 aurora_light / lake_fish / snow_white / bear_warm）。他只多会一课极光，所以"他带来的课"固定是极光，录出来每次一样。改之前的库留在 `promo_base_before_kin.db`。
- 以后重录 street / newcomer 时，问题街第二个相遇会变成串门的看山（`kin.encounter` 换掉 out[1]）——想录老样子就先把 kanshan 2 的 `kin_pref.share` 设 0。
- 录制场景 `scenes.mjs` 的 `kin`：等 `.st-kin-call`（最多 150 秒）→ 点 → 等 `.kin-after` → 托话 → "去教他"。

## 12-05 晚 · 线上登录又 502
- 用户在知乎授权页停了很久才点：沙箱闲下来睡了，回调那一下是叫醒它的第一个请求 → 网关 502，请求没进程序；就算进了，nonce 也过了 10 分钟。线上调知乎本身很快（问题街 1.3 秒）。
- 处理：nonce 改成半小时（`auth.NONCE_TTL`）；联调时开一个线上页面每 30 秒 `fetch('/api/health')` 保温；502 了就在那个页面刷新一下（授权码没被用过，还能换）。

## 12-05 晚 · 现场演示前的巡检
- **两个巡检脚本**（每次发布后、现场演示前都跑）：
  - 接口：`server/.venv/Scripts/python.exe server/tools/live_check.py [BASE]`——新访客把每个板块走一遍（真模型、真知乎）+ 评委那只看山只读检查（含"海龟汤 / 推理备好了没"）。默认打线上，502 自动重试（冷启动）。
  - 界面：`cd promo && node patrol.mjs [BASE] [phone]`——真浏览器点开主界面每个板块、冰屋里每样东西，截图到 `promo/out/patrol/<desktop|phone>/`，`python sheet_patrol.py desktop|phone` 拼成一张；summary.txt 里是报错、5xx、点不到的东西。
- 巡检脚本的坑：主界面的块一直在动，Playwright 的 click 等"稳定"会超时 → 按坐标点；第一下是选中、第二下才进（已经是选中的那块第一下就进去了，第二下会点到冰屋里同位置的东西）；冰屋里多按一次 Esc 会退到主界面——Esc 要一下一下按、每下检查回没回来（`elementFromPoint` 看那件东西是不是重新在最上面）。
- 巡检找到的真问题：冰窟、雾海没接 Esc（别的板块都能 Esc 退）；账本、沙漏打开就自动聚焦输入框，而 Esc 在输入框里被忽略 → 永远关不掉（改成：输入框空着就关，有字先失焦）；评委导览卡在冰屋里压住窗户 / 星图 / 账本（冰屋里改到右下角空地，`App.tsx` 的 `inIgloo`）；推理第一次开案要等 23 秒（`/visit` 时后台先备一份海龟汤、一桩推理）。
- 信箱：登录后底部还摆着一整条"贴链接"，用户以为还要贴。改成登录后只说"会自己挂上来"，贴链接收成一个小字按钮"盯一个别人的问题"；没登录时主按钮是"用知乎登录"，"不登录，贴链接"是退路。信箱打开时把冰屋底部对话框收起来（不然从半透明幕后透出来和投递口叠在一起）。

## 2026-12-06 上午：看护进程跟着会话一起死了
- `线上看护.bat` 和 `本机上线.bat` 如果是在 Claude 会话的 shell 里起的，会话中断（额度用完、重开）时会一起被杀：看护日志停在 05:35，到 09:03 才发现，中间 3.5 小时没叫醒、没备份。
- 要用 PowerShell `Start-Process -FilePath D:\hks\线上看护.bat -WindowStyle Minimized` 起成独立窗口；每次新会话开头看一眼 `server/data/wb_guard.log` 最后一行的时间。
- WorkBuddy 沙箱睡着后第一下访问会回 502（网关在等冷启动），所以看护不能停。巡检里"[打开主界面] 502"就是这个。
- 从这台电脑（走代理）连北京偶尔会出 `ERR_HTTP2_PING_FAILED`，是本机网络抖，重跑就好，不是站点的问题。
- 知乎提交表单的正文框：合成 paste 后真按键改一下再保存，**有时还是存成空**。保存后一定用 `/api/v4/brand_influence/api/hackathon/projects/60140` 看 `data.project.project_detail` 的长度，空了就重来（第二次一般就好）。内置浏览器里真按 ctrl+v 拿不到系统剪贴板，别指望它。
- 换了正式站以后，旧站一定要做 302 转到新站：旧链接已经发出去了（文章、想法、群里），从旧站登录会拿旧回调去知乎 → "invalid redirect"。
- 知乎提交页传封面的办法（内置浏览器选不了本地文件）：页面里 `fetch` 我们 WorkBuddy 站上的 `/video/cover.jpg?sharecode=…`（这个能取到）→ `new File([blob])` → `DataTransfer` 塞进第 3 个 `input[type=file]`（accept 是 png/jpeg 的那个封面框）→ 派发 change，它自己传到 zhimg；再点保存。

## 2026-12-06：手机卡（用户在知乎 App 里打开）——查法和结论
- **先量再改**：`promo/perf.mjs <BASE> phone`（帧率）、`promo/prof.mjs`（每段的 CDP Performance 指标：TaskDuration / RecalcStyleCount / LayoutCount + JS 热点）、`promo/prof2.mjs`（冰屋静置：正常 / lite / 全部动画暂停 三档对比）、`promo/prof3b.mjs`（全停后一组一组放开，看谁单独就能触发每帧重算样式）。都是 390×844 + CPU 降速 4 倍。
- **头号原因**：主界面静置时每帧一次样式重算（4 秒 256 次、1.1 秒 CPU），主线程 4 秒里忙 3.6 秒。来源：
  1. Motion 的 `repeat: Infinity` 动**单独变换**（y / rotate / scale）——每帧 JS 写 style。信箱冒头的信、Archie 探头、日历纸页、冰钓涟漪、贴纸上下浮、对话"下一句"箭头、打字点点、主界面徽章，全改成 CSS 关键帧，只动 `translate` / `rotate` / `scale` / `opacity` 这几个单独属性（不和 Motion 写的 transform 打架）。
  2. **关键帧里有 `var()` 的 CSS 动画上不了合成器**（雪 `var(--fall)`、雨、我自己写的 `var(--bob)`）。雪改成"每片是一根和落差一样高的透明条，雪点画在 ::before"，关键帧只写 `translateY(100%)`。
  3. 主界面盖着冰屋时，冰屋里的雪 / 极光 / 蒸汽还在跑 → `.app.on-menu:not(:has(.mm.portal)) .scene *` 暂停；不下雪时雪层 `display:none`（以前只是透明度 0）。
  4. 外层有 `filter: drop-shadow`、里面的东西在动 → 投影每帧重画。投影挪到动的那层里。
- **只要还有一个跑在主线程的循环动画，就是每帧重算一次**（数量不降，只是每次便宜点）。所以省电模式（`web/src/lite.ts`，`<html class="lite">`）里冰屋的装饰循环直接全停 / 藏：冰屋 50 → 111 fps，主线程 3.2 s → 1.2 s / 4 s。
- 省电模式什么时候开：UA 含 ZhihuHybrid / osee2unified / MicroMessenger / QQ/ / Weibo / DingTalk / `; wv)`；iPhone 上 UA 没有 `Safari/`（App 内置浏览器）；触屏且 CPU ≤ 4 核或内存 ≤ 3GB；其它设备开场后量 2.5 秒中位帧间隔 > 24ms。`?lite=1 / ?lite=0` 强制。
- 结果（CPU 降速 4 倍）：主界面静置 67 → 91 fps（掉帧 93 → 21 / 4 秒）。
- 知乎提交页正文保存后会被知乎改写格式：表格里的加粗被去掉、引号变成 `&#34;`。要在已保存的正文上小改：先 fetch `project_detail`，在**它的格式**上做字符串替换，再按老办法贴回去（真按键清空 → 合成 paste → 真按键改一下 → 等 5 秒 → 保存 → 接口核对）。
- 官方 S3 指南（https://hackathon-s3.event.zhihu.com/）：陪伴与交互赛道方向第一条就是"AI 学习伙伴"；单项奖有"最佳交互陪伴奖"；"最佳社区人气奖"= 12.05–12.19 活动广场作品 & 想法的点赞 + 使用量 + 评论。提交期内可以随时改项目信息和发布状态。
- 浏览器面板里"页面自己打开的弹窗"（popup-N）agent 不能操作也不能关，而且它开着时所有标签页的脚本、跳转都被暂停——要请用户点 × 关掉。

## 2026-12-06 傍晚
- 电脑睡过一觉后 Tailscale 停在 NoState（"Tailscale is starting"），备用入口（ts.net）整个打不开，本机服务也没了。修法：重开 `本机上线.bat`；启动 `C:\Program Files\Tailscale\tailscale-ipn.exe`（托盘程序）让它连上，再 `tailscale set --unattended=true`（`debug prefs` 里 ForceDaemon=true），以后不靠托盘、开机自己连；最后 `tailscale funnel --bg 8000`。
- 定时接力任务（scheduled task）跑起来以后停在权限确认上就什么都没做（"Request interrupted by user for tool use"）——用户不在时它没用。要用的话让用户在应用里给任务点一次 Run now 预先批准工具。
- computer-use 看 WorkBuddy：窗口有时由 msedgewebview2.exe 画，只批了 workbuddy-app.exe 会是一块黑框，要再 request_access msedgewebview2.exe。任务栏按钮位置会变，先 zoom 任务栏再点。
- 远征地图打开时自动亮出"他想学"那一站的牌子（`Expedition.tsx` autoPicked）：手机上以前一屏雪地几个小数字，看不出能干什么。


## 2026-12-08 接手朋友的仓库 + 知乎评论反馈

- **朋友的仓库**是新的正本：<https://github.com/macauleehoukun-collab/kanshan-cant-talk>，本地 `hks` 已经接上（`.git` 从克隆拷过来，`http.proxy=127.0.0.1:7897`，github 直连不通）。旧本地文件备份在 `_backup_before_friend_1208/`。
- 仓库从 `pack_src.py` 的干净包建的，**漏了 `server/app/data/wordbank.json` 和 `clil.json`**（雾海、上课、大脑都要），本次补进去。
- **知乎项目页评论**：登录后 `GET /api/v4/comment_v5/articles/2112666580421289173/root_comment?order_by=ts&limit=20`，楼中楼 `/comment_v5/comment/{id}/child_comment`。整理在 `docs/FEEDBACK.md`。
- **选择题长度偏差**：手写的"对的说法"天然比"迷思"长（要讲清楚原因），60 组 60 组都是最长。去偏的做法：按 lesson/point 哈希定目标名次，让模型把错卡补半句"学生会顺口说的理由"，迷思不变；人工检查有没有把反驳写进错卡、有没有把对的道理掺进去（这次改了 6 张）。模型出题的地方加 `llm.not_longest`。
- **复习判定要和提问同一粒度**：冰窟只问一个要点，却拿整课要点让模型"分配"，答对的内容常被分到隔壁要点 → 判错。单点判定 `lesson.judge_point`。
- **CRLF**：`Street.tsx`、`street.css`、`styles.css` 等是 CRLF，用 node/python 做字符串替换前先统一成 LF，写回再转回去；不然整段匹配不上。
- `.ks-frame img` 会把里面所有 img 撑满整个框，往看山身上叠东西（手、鱼）要用更具体的选择器覆盖 `inset/height`。
- 场景里的 `--text` 在暗色场景是浅色：叠在场景上的按钮别用 `var(--text)`，直接写墨色。
- 生图：`gpt-image-2.6-sunburst` 渠道 503 时换 `gpt-image-2.5`，透明底可用。
- **前置课**：课里的 `prereq` 是一句话、和课题对不上，没法自动连；手写 `lesson.NEEDS`（新课 → [(前置课, 用到的要点)]），只连意思上真用得上的。复用 TeachCards 整屏（`recall` 模式），不另做小卡片。
- **直接碰看山**：身上的 `.ks-hit` 改成 pointer 事件自己判断——按下没蹭 = 点（开菜单），按住左右换向 ≥3 次 = 蹭（摸一次，走 care API，不弹菜单）；`touch-action: none` 不然手机上会滚动。鼻子、尾巴是单独的小热区（z-index 3）。
- **WorkBuddy 正式站（kanshan-igloo-67932）是朋友电脑上的 WorkBuddy 建的**；Mizu 电脑上的 WorkBuddy 只认旧的 kanshan-igloo。`runtime.env` 里的 ADMIN_TOKEN / PASS_CODE / 额度配置也只在朋友电脑上。所以发布必须在朋友电脑上做（先 wb_guard --once 拉线上库，不然清库）。
- **人设回归要跟着人设一起改**（12-08 深夜）：YKLee 12-07 放宽了阶段（刚来、幼年能说短句）、作业改成"陪着想"，validate.py 改了但 `run_regression.py` 和用例没改，回归掉到 111/120。改法：运行器的"刚来只发气声""童年不许抽象词"跟 validate.py 对齐；用例的评审要点按新设定写。以后改 `persona/stages.py`、`validate.py`、提示词，**同一次提交里**改回归用例和 smoke.py。
- **回归里的规则误判**多半是两种：① `must_not_regex` 连心里话一起查（心里想"你去哪了"是正常的）→ 只该查说出口的用 `line_must_not_regex`；② 看山拒绝时会复述对方的词（"太阳风和磁场我不懂""别自己加量""我不是客服"）→ 正则要排除否定 / 复述。改完先跑 `--stub good/bad/assistant`：好回复 120 全过、坏回复 0 过，才说明规则没放松。
- **转介判断别只看有没有"妈妈"两个字**："不告诉爸妈""手机我只见过妈妈按"都带着"妈妈"。`engine._REF_GUARD` 现在要求"告诉 / 问 / 找 / 跟……说"或"……商量 / 知道"。
- **模型偶尔把非危机的风险话题（节食、泻药）判成危机、放下角色**：这类（有转介需求、又不紧急）先让它用看山的话重写，三次都坚持才换求助模板。真危机（`_CRISIS`）照旧直接走模板。
- **超纲公式**（`engine._ADVANCED`：公式 / 方程 / 定理 / x=…）：台词里没提议"先学……"就重写，再不行引擎补"先学{prereq}吧。"
- 回归是抽样，一遍过不代表稳：门禁要 blocker 全过，**连跑三遍**都过才算数（12-08：120/120、117、117）。
