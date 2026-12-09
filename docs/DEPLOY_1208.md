# 12-08 这批改动怎么上线（在 D:/hks 那台电脑上做）

这批改的东西见 `docs/FEEDBACK.md`。代码在分支 `feedback-1208`（或者补丁文件 `feedback-1208.patch`）。

1. 拿到代码（二选一）
   - 推上 GitHub 了：`git fetch origin && git merge origin/feedback-1208`
   - 拿到的是补丁文件：`git am feedback-1208.patch`
2. 装新依赖（加了 cryptography，给用户自己的 key 加密用）：
   `server/.venv/Scripts/pip install -r server/requirements.txt`
3. 先把线上库拉回来，不然一发布线上数据就没了：
   `server/.venv/Scripts/python.exe server/tools/wb_guard.py "https://kanshan-igloo-67932.app.workbuddy.host/?sharecode=47GJFLRVSQ" --once`
4. 打包：
   ```
   npm --prefix web run build
   server/.venv/Scripts/python.exe server/tools/pack_static.py
   server/.venv/Scripts/python.exe server/tools/make_deploy.py https://kanshan-igloo-67932.app.workbuddy.host --db <第 3 步拉回来的最新那份>
   ```
   第一次跑会在 `server/runtime.env` 里生成一行 `KEYS_SECRET=`，**以后别删别改**（改了，用户存的 key 就解不开了）。
5. 用 WorkBuddy 发布 `hks_deploy` 这个目录（和 12-06 一样）。
6. 发完：`server/.venv/Scripts/python.exe server/tools/live_check.py` 应该全过。
