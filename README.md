# 看山不会说话

> 一只什么都不会的刘看山，只懂你教给他的东西。

知乎黑客松 S3 参赛作品 · 赛道：**AI × 陪伴与交互**

- **体验**：https://kanshan-igloo-67932.app.workbuddy.host/?sharecode=47GJFLRVSQ 
- **评委通道**（养大了的看山 + 3 分钟导览）：https://kanshan-igloo-67932.app.workbuddy.host/?sharecode=47GJFLRVSQ&judge=1
- **视频**：https://kanshan-igloo-67932.app.workbuddy.host/video/?sharecode=47GJFLRVSQ （宣传片 93 秒 + 全功能演示 12 分 38 秒）
- **产品说明计划书**：[`docs/submit/产品说明计划书.md`](docs/submit/产品说明计划书.md)

## 是什么

市面上的 AI 都在当老师，看山反过来当学生：

1. 他先讲一个错的说法，而且真心相信（"湖底最冷，鱼应该冻住了"）。
2. 你讲给他听。讲到要点他才懂，没讲到的他接着问，讲错了他就照着学错。
3. 学会以后他会记住；过几周按遗忘曲线（FSRS）开始忘，再来问你——你又复习了一次。

冰屋养成、四门课的远征、冰窟复习、学英语的肉鸽牌战（雾海）、知乎问题街，他只会你教的东西。热榜是他的课本，直答和知识库是他的图书馆，他答不上来的问题会带回知乎问真人；登录知乎以后，你在知乎问的、写的有了回音，会变成信寄到冰屋。

## 用到的知乎开放能力

热榜 · 知乎搜索 · 问题下的回答 · 直答 · 知识库（上传 / 列表 / 检索）· PPT 生成 · 知乎 OAuth 登录 · 用户数据（创作、收藏、收藏夹、关注）· 推荐问题。每一处怎么用的，见计划书第四节。

## 本地跑起来

需要 Python 3.11+、Node 20+。

```bash
# 后端
cd server
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt      # macOS / Linux：.venv/bin/pip
cp ../.env.example ../.env                          # 填模型 key、知乎 Access Secret（没有也能跑：模型走兜底、知乎相关的板块如实显示"没连上"）
.venv/Scripts/python -m uvicorn app.main:app --port 8000

# 前端（开发）
cd ../web
npm install
npm run dev                                         # http://localhost:5173 ，接口代理到 8000
```

生产：`npm --prefix web run build` → `python server/tools/pack_static.py`（产物拷到 `server/static`），后端直接出页面。

## 目录

| 路径 | 内容 |
|---|---|
| `server/app/` | FastAPI 后端：角色引擎（安全预检 → 生成 → 规则校验 → 重写 → 兜底）、费曼评估、FSRS 记忆、知乎网关（`zhihu.py`）、各板块 |
| `server/tests/` | 冒烟测试 + 120 条人设回归（真模型） |
| `server/tools/` | 巡检、打包、音频生成等脚本 |
| `web/src/` | React 18 + Vite + Motion 前端；主界面的海是 WebGL 着色器 |
| `docs/` | 设计文档、调研、开发日志（`HANDOFF.md`、`LEARNINGS.md`）——保留作为创作佐证 |

## 版权

- 刘看山形象来自比赛提供的官方素材，只在比赛期间使用，赛后不商用。
- 开源依赖：FSRS、d3-force、Motion、Howler、KyleBing/english-vocabulary（BSD-3）等。
- 游戏配乐和音效由 ElevenLabs 生成；宣传片配乐由 Suno 生成。

团队：三人遊
