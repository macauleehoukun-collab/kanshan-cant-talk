"""从这台电脑调线上（WorkBuddy）的额度和大众模型，不用重新部署（12-06）。口令是 runtime.env 的 ADMIN_TOKEN。

用法（server/.venv/Scripts/python.exe server/tools/wb_admin.py ...）：
  show                              看现在的额度、今天还剩多少、大众用的模型
  limit llm site 330                全站每天调模型的上限（person = 每人每天）；数字写 default 就回到默认
  public glm <key> [glm-4-flash]    让大众先用这个模型（免费的那种），保存前会真连一次
  public off                        大众回到用服务器主力
加 --base <网址> 可以对别的站（例如本地 http://127.0.0.1:8000）。
"""
from __future__ import annotations

import json
import sys

sys.path.insert(0, __file__.rsplit("tools", 1)[0] + "tools")
from wb_guard import client, token  # noqa: E402

ENTRY = "https://kanshan-igloo-67932.app.workbuddy.host/?sharecode=47GJFLRVSQ"


def main() -> None:
    args = sys.argv[1:]
    entry = ENTRY
    if "--base" in args:
        i = args.index("--base")
        entry = args[i + 1]
        args = args[:i] + args[i + 2:]
    if not args:
        raise SystemExit(__doc__)
    c, base = client(entry)
    h = {"x-admin-token": token()}
    if args[0] == "show":
        r = c.get(f"{base}/api/admin/config", headers=h)
    elif args[0] == "limit" and len(args) == 4:
        v = None if args[3] == "default" else int(args[3])
        r = c.put(f"{base}/api/admin/config", headers=h, json={"limits": {args[1]: {args[2]: v}}})
    elif args[0] == "public" and args[1:] == ["off"]:
        r = c.put(f"{base}/api/admin/config", headers=h, json={"public_llm": None})
    elif args[0] == "public" and len(args) >= 3:
        r = c.put(f"{base}/api/admin/config", headers=h,
                  json={"public_llm": {"provider": args[1], "key": args[2], "model": args[3] if len(args) > 3 else None}})
    else:
        raise SystemExit(__doc__)
    print(r.status_code, json.dumps(r.json(), ensure_ascii=False, indent=1) if r.headers.get("content-type", "").startswith("application/json") else r.text[:300])


if __name__ == "__main__":
    main()
