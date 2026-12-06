"""冰屋的信箱：看山的朋友寄来的信，和你寄到知乎的问题收到的回答。

- 朋友的信（妈妈、北极熊、燕鸥小姐）是写好的游戏内容，不冒充任何真人。
- 知乎回信：你把在知乎发出的问题链接"寄出"（登记），我们用开放平台的"问题下的回答摘要"接口拉回答，
  每个新回答变成一封信。没配 ZHIHU_ACCESS_SECRET 时这条路是关着的，界面会如实说明（比赛规则：不能把 mock 写成已完成）。
"""
from __future__ import annotations

import datetime as dt
import random
import re

from . import db, zhihu

ZHIHU_BASE = "https://developer.zhihu.com"
QUESTION_URL = re.compile(r"^https://www\.zhihu\.com/question/(\d+)")
CHECK_EVERY = dt.timedelta(minutes=10)

SCHEMA = """
create table if not exists letters(
  id integer primary key autoincrement, kanshan_id integer not null,
  kind text not null,              -- friend / zhihu / kanshan（他自己留的）
  sender text not null, sender_note text, title text, body text not null, url text, ext_id text,
  created_at text not null, read_at text,
  unique(kanshan_id, ext_id));
create table if not exists zhihu_posts(
  id integer primary key autoincrement, kanshan_id integer not null, url text not null, kind text, title text,
  created_at text not null, last_checked_at text, unique(kanshan_id, url));
create table if not exists zhihu_counts(
  id integer primary key autoincrement, kanshan_id integer not null, url text not null, kind text, title text,
  comments integer not null default 0, created_at text not null, checked_at text, unique(kanshan_id, url));
create table if not exists zhihu_questions(
  id integer primary key autoincrement, kanshan_id integer not null, url text not null, title text,
  created_at text not null, last_checked_at text, unique(kanshan_id, url));
"""

FRIEND_LETTERS = [
    {
        "ext_id": "friend:mom:1",
        "sender": "妈妈",
        "sender_note": "北极大学",
        "title": "晚饭在门口的雪里",
        "body": "看山：\n这周我在大学上课，回来得晚。晚饭埋在门口的雪里，是鱼。\n{name}教你的词，记到本子上了吗？记不住也没关系，忘了就再问一次。\n别熬夜。\n——妈妈",
        "read": True,
    },
    {
        "ext_id": "friend:bear:1",
        "sender": "北极熊",
        "sender_note": "湖边",
        "title": "湖冻结实了",
        "body": "看山，\n湖面冻得很结实了，我在上面跳了三下，没裂。\n明天早上来滑冰吧。带上{name}。\n——北极熊\n（我写字很慢，这封写了一下午。）",
        "read": False,
    },
    {
        "ext_id": "friend:tern:1",
        "sender": "燕鸥小姐",
        "sender_note": "很南很南的地方",
        "title": "一张明信片",
        "body": "看山，你好呀。\n我已经飞到很南的地方了。这里的太阳整天都不落，冰比北极还多。\n这里的人见面会说 hello。\n等我飞回来，你要用新学的词跟我打招呼。\n——燕鸥",
        "read": False,
    },
]


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)
        cols = {r[1] for r in c.execute("pragma table_info(zhihu_counts)")}
        for col in ("likes", "favs"):  # 12-06：赞同、收藏也记
            if col not in cols:
                c.execute(f"alter table zhihu_counts add column {col} integer")


def _ensure_friend_letters(kid: int, user_name: str) -> None:
    with db.conn() as c:
        for i, f in enumerate(FRIEND_LETTERS):
            created = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=30 - i * 9)).isoformat(timespec="seconds")
            c.execute(
                "insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,ext_id,created_at,read_at)"
                " values(?,?,?,?,?,?,?,?,?)",
                (kid, "friend", f["sender"], f["sender_note"], f["title"], f["body"].format(name=user_name),
                 f["ext_id"], created, created if f["read"] else None),
            )


def zhihu_enabled() -> bool:
    return zhihu.available()


async def _question_answers(url: str, limit: int = 5) -> list[dict]:
    """走统一的知乎客户端（鉴权、错误码、重试都在 zhihu.py）。"""
    items, _ = await zhihu.question_answers(url, limit=limit)
    return items


async def check_zhihu(kid: int, force: bool = False) -> int:
    """把登记过的问题的新回答变成信。返回新信数量。"""
    if not zhihu_enabled():
        return 0
    now = dt.datetime.now(dt.timezone.utc)
    with db.conn() as c:
        qs = [dict(r) for r in c.execute("select * from zhihu_questions where kanshan_id=?", (kid,)).fetchall()]
    new = 0
    for q in qs:
        last = dt.datetime.fromisoformat(q["last_checked_at"]) if q["last_checked_at"] else None
        if not force and last and now - last < CHECK_EVERY:
            continue
        # 规矩（用户 2026-11-26）：知乎上谁的话就 @ 谁。回答摘要接口不带答主，
        # 所以信以站内搜索的结果为准（带署名）；摘要接口只用来给它补上那条回答自己的链接。
        # 搜索还没收录、认不出是谁写的回答先不寄，下次检查再看。
        if not q["title"]:
            continue
        try:
            found = await zhihu.answers_by_search(q["url"], q["title"])
        except Exception:  # noqa: BLE001 — 拉不到就下次再试，不影响看信
            continue
        if not found:
            continue
        try:
            items = await _question_answers(q["url"], limit=20)
        except Exception:  # noqa: BLE001
            items = []
        links = {}
        for it in items:
            hit = zhihu.match_found(zhihu.plain(it.get("Summary")), found)
            if hit is not None and it.get("Url"):
                links[hit] = it["Url"]
        qid = zhihu.question_id(q["url"])
        with db.conn() as c:
            for i, f in enumerate(found):
                who = f["author"]
                cur = c.execute(
                    "insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,url,ext_id,created_at)"
                    " values(?,?,?,?,?,?,?,?,?)",
                    (kid, "zhihu", f"@{who['name']}", (who["badge"] or who["headline"] or "知乎答主")[:40],
                     q["title"], zhihu.excerpt(f["text"]), links.get(i, f["url"]),
                     f"zhihu:{qid}:{who['name']}", now.isoformat(timespec="seconds")),
                )
                new += cur.rowcount
            c.execute("update zhihu_questions set last_checked_at=? where id=?", (now.isoformat(timespec="seconds"), q["id"]))
    return new + await check_comments(kid, force)


async def check_comments(kid: int, force: bool = False) -> int:
    """你在知乎发的回答 / 文章 / 想法下面的新评论，一条一封信。
    评论接口不给昵称（只有 AuthorToken），所以信上写"知乎上的人"，链接回那一条，去知乎看是谁。"""
    if not zhihu_enabled():
        return 0
    now = dt.datetime.now(dt.timezone.utc)
    with db.conn() as c:
        ps = [dict(r) for r in c.execute("select * from zhihu_posts where kanshan_id=?", (kid,)).fetchall()]
    new = 0
    for p in ps:
        last = dt.datetime.fromisoformat(p["last_checked_at"]) if p["last_checked_at"] else None
        if not force and last and now - last < CHECK_EVERY:
            continue
        try:
            got = await zhihu.content_comments(p["url"], limit=20)
        except zhihu.ZhihuError as e:
            if e.code == 10001:  # 那条在知乎上删了：不再去问，已经寄到的信留着
                with db.conn() as c:
                    c.execute("delete from zhihu_posts where id=?", (p["id"],))
            continue
        except Exception:  # noqa: BLE001 — 拉不到就下次再试
            continue
        kind = p["kind"] or "帖子"
        with db.conn() as c:
            for cm in got:
                at = dt.datetime.fromtimestamp(cm["at"], dt.timezone.utc) if cm["at"] else now
                cur = c.execute(
                    "insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,url,ext_id,created_at)"
                    " values(?,?,?,?,?,?,?,?,?)",
                    (kid, "zhihu", "知乎上的人", f"{'回复了你' + kind + '下的评论' if cm['reply'] else '评论了你的' + kind}"
                     + (f" · {cm['likes']} 赞" if cm["likes"] else ""),
                     p["title"] or f"你的{kind}", zhihu.excerpt(cm["text"]), p["url"],
                     f"zc:{cm['id']}", at.isoformat(timespec="seconds")),
                )
                new += cur.rowcount
            c.execute("update zhihu_posts set last_checked_at=? where id=?", (now.isoformat(timespec="seconds"), p["id"]))
    return new


async def mailbox(kid: int, user_name: str) -> dict:
    _ensure_friend_letters(kid, user_name)
    await check_zhihu(kid)
    with db.conn() as c:
        letters = [dict(r) for r in c.execute(
            "select id,kind,sender,sender_note,title,body,url,created_at,read_at from letters"
            " where kanshan_id=? order by created_at desc, id desc", (kid,)).fetchall()]
        questions = [dict(r) for r in c.execute(
            "select url,title,created_at from zhihu_questions where kanshan_id=? order by id desc", (kid,)).fetchall()]
        posts = [dict(r) for r in c.execute(
            "select url,kind,title,created_at from zhihu_posts where kanshan_id=? order by id desc", (kid,)).fetchall()]
        seen = {p["url"] for p in posts}
        posts += [dict(r) for r in c.execute(
            "select url,kind,title,created_at,comments,likes,favs from zhihu_counts where kanshan_id=? order by id desc", (kid,)).fetchall()
            if r["url"] not in seen]
        # 登录同步来的帖子：评论 / 赞同 / 收藏的数（知乎给的真数，贴链接挂的那种没有）
        stats = {r["url"]: dict(r) for r in c.execute(
            "select url,comments,likes,favs from zhihu_counts where kanshan_id=?", (kid,)).fetchall()}
        for p in posts:
            s = stats.get(p["url"])
            if s:
                p.update(comments=s["comments"], likes=s["likes"], favs=s["favs"])
    return {
        "letters": letters,
        "unread": sum(1 for x in letters if not x["read_at"]),
        "zhihu": {"enabled": zhihu_enabled(), "questions": questions, "posts": posts},
    }


def mark_read(kid: int, lid: int) -> None:
    with db.conn() as c:
        c.execute("update letters set read_at=coalesce(read_at, ?) where id=? and kanshan_id=?", (db.now(), lid, kid))


def add_post(kid: int, url: str, kind: str, title: str | None) -> None:
    with db.conn() as c:
        c.execute("insert or ignore into zhihu_posts(kanshan_id,url,kind,title,created_at) values(?,?,?,?,?)",
                  (kid, url, kind, (title or "").strip()[:60] or None, db.now()))


def track_count(kid: int, url: str, kind: str, title: str | None, comments: int,
                likes: int | None = None, favs: int | None = None) -> int:
    """登录账号同步来的回答 / 文章 / 想法：评论、赞同、收藏涨了就寄一封（列表接口只给数，不给内容）。
    一条帖子一次同步最多一封，把几样变化写在一起。第一次见到只记下数，不寄。返回寄了几封（0 / 1）"""
    with db.conn() as c:
        r = c.execute("select comments, likes, favs from zhihu_counts where kanshan_id=? and url=?", (kid, url)).fetchone()
        if not r:
            c.execute("insert into zhihu_counts(kanshan_id,url,kind,title,comments,likes,favs,created_at,checked_at)"
                      " values(?,?,?,?,?,?,?,?,?)", (kid, url, kind, title, comments, likes, favs, db.now(), db.now()))
            return 0
        c.execute("update zhihu_counts set comments=?, likes=coalesce(?, likes), favs=coalesce(?, favs), title=coalesce(?, title),"
                  " checked_at=? where kanshan_id=? and url=?", (comments, likes, favs, title, db.now(), kid, url))
        parts = []
        if likes is not None and r[1] is not None and likes > r[1]:
            parts.append(f"{likes - r[1]} 个赞同")
        if comments > r[0]:
            parts.append(f"{comments - r[0]} 条评论")
        if favs is not None and r[2] is not None and favs > r[2]:
            parts.append(f"{favs - r[2]} 个收藏")
        if not parts:
            return 0
        name = title or f"你的{kind}"
        what = "、".join(parts)
        lines = [f"「{name}」有人来过了。", f"多了 {what}。"]
        tot = [f"赞同 {likes}" if likes is not None else "", f"评论 {comments}", f"收藏 {favs}" if favs is not None else ""]
        lines.append("现在：" + " · ".join(t for t in tot if t) + "。")
        cur = c.execute(
            "insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,url,ext_id,created_at)"
            " values(?,?,?,?,?,?,?,?,?)",
            (kid, "zhihu", "知乎", f"你的{kind}多了 {what}", name, "\n".join(lines), url,
             f"zcc:{url}:{comments}:{likes}:{favs}", db.now()),
        )
        return cur.rowcount


def add_question(kid: int, url: str, title: str | None) -> None:
    with db.conn() as c:
        c.execute("insert or ignore into zhihu_questions(kanshan_id,url,title,created_at) values(?,?,?,?)",
                  (kid, url, (title or "").strip()[:60] or None, db.now()))


# ---------- 看山留给你的信（AUDIT 10）：你隔了两天以上没来，他在信箱里留一封 ----------
# 写好的句子拼，不调模型；信的落款时间是你走后的第二天（他是那时候写的）
_AWAY_OPEN = [
    (7, "{name}：\n你走了好久。门口的雪我扫了{n}次，每次扫完都往路上看一眼。"),
    (4, "{name}：\n你好几天没来了。我数了，{n}天。"),
    (2, "{name}：\n你两天没来了。我以为你今天会来，就一直坐在门口。"),
]
_AWAY_KID_OPEN = [
    (4, "{name}：\n你好几天没来啦。我数了，{n}天。"),
    (2, "{name}：\n你两天没来啦。我在门口等你。"),
]
_AWAY_DAY = [
    "北极熊来借过一次锅，还回来的时候锅里有半条鱼。",
    "有一天晚上天上有极光，绿的，飘来飘去。我想叫你看，可是你不在。",
    "我自己去冰湖边看了看，冰底下的鱼还在游。",
    "燕鸥小姐路过，问你去哪儿了。我说你在忙。",
    "风很大的那天，我把窗户堵上了，冰屋里一点都不冷。",
    "我把冰架上的东西一样一样擦了一遍。",
]
_AWAY_LEARNED = "上次你教我的「{title}」，我还记得。{item}还在冰架上。"
_AWAY_CLOSE = "你回来了就好。\n\n——看山"


def away_letter(kid: int, away_s: int | None, name: str | None, age_mode: str) -> bool:
    """离开两天以上：留一封。同一次离开只留一封（ext_id 按你上次走的那天）"""
    if away_s is None or away_s < 2 * 86400:
        return False
    from . import lesson
    n = away_s // 86400
    name = name or "你"
    opens = _AWAY_KID_OPEN if age_mode in ("toddler", "kid") else _AWAY_OPEN
    head = next(t for d, t in opens if n >= d).format(name=name, n=_cn_num(n))
    rng = random.Random(f"{kid}:{n}:{dt.date.today().isoformat()}")
    lines = [head]
    learned = lesson.notebook(kid)
    if learned:
        last = learned[0]
        lines.append(_AWAY_LEARNED.format(title=last["title"], item=last["item"]))
    lines.append(rng.choice(_AWAY_DAY))
    lines.append(_AWAY_CLOSE)
    left = dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=away_s)
    written = left + dt.timedelta(days=1)
    with db.conn() as c:
        cur = c.execute(
            "insert or ignore into letters(kanshan_id,kind,sender,sender_note,title,body,ext_id,created_at)"
            " values(?,?,?,?,?,?,?,?)",
            (kid, "kanshan", "看山", "冰屋里", "你不在的时候", "\n\n".join(lines),
             f"ks-away-{left.date().isoformat()}", written.isoformat(timespec="seconds")),
        )
    return cur.rowcount > 0


def _cn_num(n: int) -> str:
    d = "零一二三四五六七八九"
    if n < 10:
        return "两" if n == 2 else d[n]
    if n < 20:
        return "十" + (d[n % 10] if n % 10 else "")
    if n < 100:
        return d[n // 10] + "十" + (d[n % 10] if n % 10 else "")
    return str(n)
