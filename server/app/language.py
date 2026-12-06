"""外语：远征路上的来客（计划书第一部分第 7 章：你学会一个词，他就学会一个）。

外语不是一个单独的板块，而是远征路上住着的朋友：
- 冰湖边：从英国来的北极狐 Archie（说英语）
- 雪原上：从日本来的狐狸 Kon（说日语）
- 海边：燕鸥小姐，每年夏天从南边飞回来，两种话都会一点
看山想和他们说上话。朋友一边指着东西一边说，你记住、再帮看山想起来——
一组词是一串多邻国式的小练习：认识新词 → 看图选词 → 配对 → 找错 → 拼一句话说给朋友听 →（可选）不看卡写出来。
每一步都有提示（去掉两个错的、先放一块词、给第一个字母……），用了提示照样算学会，只是记得没那么牢。
朋友听懂了，回他一句话，再送他这一组词卡（冰屋里的词卡盒）。学会一组 = 一张 FSRS 记忆卡，会在冰窟里变成回声。

全部内容是写好的（词、读音、例句、为什么错、提示），不靠模型现编，保证准确。
"""
from __future__ import annotations

import json
import random
import re
import unicodedata

from . import db, memory

SCHEMA = """
create table if not exists lang_progress(
  kanshan_id integer not null, deck_id text not null,   -- deck_id = en.home
  status text not null,                -- learning / learned
  i integer not null default 0,        -- 练到第几步
  tries integer not null default 0,
  taught text not null default '{}',   -- word_id -> taught（一次就对）/ hinted（用了提示）/ missed（错过）
  judged text not null default '{}',
  learned_at text,
  primary key(kanshan_id, deck_id));
create table if not exists lang_run(
  kanshan_id integer not null, deck_id text not null,
  plan text not null,                  -- 这一趟的练习（含答案，只在服务端）
  i integer not null default 0,
  log text not null default '[]',      -- 每一步：对没对、用没用提示
  hints integer not null default 0,
  mistakes integer not null default 0,
  bonus integer not null default 0,    -- 不看卡写对了
  primary key(kanshan_id, deck_id));
"""

LANGS = {
    "en": {"name": "英语", "ask": "英语怎么说", "tts": "en-GB"},
    "ja": {"name": "日语", "ask": "日语怎么说", "tts": "ja-JP"},
}

# 每张卡：中文、图、英语（可接受的写法）、日语（假名 + 汉字 + 罗马字都认）
_W = {
    "scarf": ("围巾", "/scene/items/scarf.webp", ["scarf"], "マフラー", ["マフラー", "mafura", "mafuraa", "えりまき", "襟巻き"]),
    "mailbox": ("信箱", "/scene/mailbox.webp", ["mailbox", "postbox", "mail box", "post box", "letterbox"], "ポスト",
                ["ポスト", "posuto", "ゆうびんばこ", "郵便箱", "ゆうびんうけ", "郵便受け"]),
    "map": ("地图", "/scene/wallmap.webp", ["map"], "ちず", ["ちず", "地図", "chizu"]),
    "bucket": ("桶", "/scene/fishbucket.webp", ["bucket", "pail"], "バケツ", ["バケツ", "baketsu"]),
    "thermometer": ("温度计", "/scene/items/thermo.webp", ["thermometer"], "おんどけい", ["おんどけい", "温度計", "ondokei"]),
    "fox": ("狐狸", "/kanshan/idle.png", ["fox", "arctic fox"], "きつね", ["きつね", "狐", "kitsune", "ほっきょくぎつね"]),
    "bear": ("熊", "/expedition/bear.webp", ["bear", "polar bear"], "くま", ["くま", "熊", "kuma", "しろくま", "白熊", "ほっきょくぐま"]),
    "fish": ("鱼", "/words/fish.webp", ["fish"], "さかな", ["さかな", "魚", "sakana"]),
    "bird": ("鸟", "/words/tern.webp", ["bird", "tern", "arctic tern"], "とり", ["とり", "鳥", "tori"]),
    "seal": ("海豹", "/words/seal.webp", ["seal"], "あざらし", ["あざらし", "海豹", "azarashi"]),
    "snow": ("雪", "/words/snow.webp", ["snow", "snowflake"], "ゆき", ["ゆき", "雪", "yuki"]),
    "ice": ("冰", "/words/ice.webp", ["ice", "ice cube"], "こおり", ["こおり", "氷", "koori", "kori"]),
    "wind": ("风", "/words/wind.webp", ["wind"], "かぜ", ["かぜ", "風", "kaze"]),
    "sun": ("太阳", "/words/sun.webp", ["sun"], "たいよう", ["たいよう", "太陽", "taiyou", "taiyo", "おひさま"]),
    "moon": ("月亮", "/words/moon.webp", ["moon"], "つき", ["つき", "月", "tsuki", "おつきさま"]),
    "hello": ("你好", "/kanshan/greet.webp", ["hello", "hi"], "こんにちは", ["こんにちは", "konnichiwa", "konnichiha"]),
    "thanks": ("谢谢", "/kanshan/sway.webp", ["thank you", "thanks"], "ありがとう", ["ありがとう", "arigatou", "arigato", "ありがとうございます"]),
    "goodnight": ("晚安", "/kanshan/sleepy.webp", ["good night", "goodnight", "night"], "おやすみ", ["おやすみ", "おやすみなさい", "oyasumi", "oyasuminasai"]),
    # 科学词（CLIL，计划书 6.5）：都是讲课时冰屋里多出来的那几样东西
    "salt": ("盐", "/scene/items/salt.webp", ["salt"], "しお", ["しお", "塩", "shio"]),
    "feather": ("羽毛", "/scene/items/feather.webp", ["feather"], "はね", ["はね", "羽", "羽根", "hane"]),
    "magnifier": ("放大镜", "/scene/items/magnifier.webp", ["magnifying glass", "magnifier"], "むしめがね", ["むしめがね", "虫眼鏡", "mushimegane", "ルーペ"]),
    "seawater": ("海水", "/scene/items/seawater.webp", ["seawater", "sea water"], "かいすい", ["かいすい", "海水", "kaisui"]),
    "letsgo": ("我们走吧", "/kanshan/dribble.webp", ["let's go", "lets go", "let us go"], "いこう", ["いこう", "行こう", "ikou", "iko", "いきましょう"]),
    # 海边（燕鸥小姐）
    "sea": ("大海", "/words/sea.webp", ["sea", "ocean"], "うみ", ["うみ", "海", "umi"]),
    "wave": ("浪", "/words/wave.webp", ["wave"], "なみ", ["なみ", "波", "nami"]),
    "boat": ("船", "/words/boat.webp", ["boat", "ship"], "ふね", ["ふね", "船", "fune", "ボート"]),
    "star": ("星星", "/words/star.webp", ["star"], "ほし", ["ほし", "星", "hoshi"]),
    "island": ("岛", "/words/island.webp", ["island"], "しま", ["しま", "島", "shima"]),
    # 颜色（燕鸥小姐：她自己就是黑、白、红蝴蝶结、橙嘴）
    "white": ("白色", "/words/white.webp", ["white"], "しろ", ["しろ", "しろい", "白", "白い", "shiro", "shiroi"]),
    "black": ("黑色", "/words/black.webp", ["black"], "くろ", ["くろ", "くろい", "黒", "黒い", "kuro", "kuroi"]),
    "red": ("红色", "/words/red.webp", ["red"], "あか", ["あか", "あかい", "赤", "赤い", "aka", "akai"]),
    "blue": ("蓝色", "/words/blue.webp", ["blue"], "あお", ["あお", "あおい", "青", "青い", "ao", "aoi"]),
    "orange": ("橙色", "/words/orange.webp", ["orange"], "オレンジ", ["オレンジ", "オレンジいろ", "オレンジ色", "orenji", "だいだい", "橙"]),
    # 心情（Archie）
    "happy": ("开心", "/kanshan/pose/aha.webp", ["happy", "glad"], "うれしい", ["うれしい", "嬉しい", "ureshii", "ureshi"]),
    "sad": ("难过", "/kanshan/feel/sad.webp", ["sad"], "かなしい", ["かなしい", "悲しい", "kanashii", "kanashi"]),
    "cold": ("冷", "/kanshan/feel/cold.webp", ["cold"], "さむい", ["さむい", "寒い", "samui"]),
    "warm": ("暖和", "/kanshan/feel/warm.webp", ["warm"], "あたたかい", ["あたたかい", "暖かい", "温かい", "あったかい", "atatakai", "attakai"]),
    "sleepy": ("困", "/kanshan/sleepy.webp", ["sleepy", "tired"], "ねむい", ["ねむい", "眠い", "nemui"]),
    # 吃的（Kon）
    "soup": ("汤", "/scene/items/soup.webp", ["soup"], "スープ", ["スープ", "suupu", "supu", "しる", "汁"]),
    "tea": ("茶", "/words/tea.webp", ["tea", "green tea"], "おちゃ", ["おちゃ", "お茶", "ocha", "ちゃ", "茶"]),
    "bread": ("面包", "/words/bread.webp", ["bread"], "パン", ["パン", "pan"]),
    "apple": ("苹果", "/words/apple.webp", ["apple"], "りんご", ["りんご", "リンゴ", "林檎", "ringo"]),
    "onigiri": ("饭团", "/words/onigiri.webp", ["rice ball", "onigiri"], "おにぎり", ["おにぎり", "お握り", "おむすび", "onigiri", "omusubi"]),
}

DECKS = [
    {"id": "hello", "title": "打招呼", "words": ["hello", "thanks", "goodnight", "letsgo"]},
    {"id": "friends", "title": "北极的朋友", "words": ["fox", "bear", "fish", "bird", "seal"]},
    {"id": "sky", "title": "天上和地上", "words": ["snow", "ice", "wind", "sun", "moon"]},
    {"id": "home", "title": "冰屋里的东西", "words": ["scarf", "mailbox", "map", "bucket", "thermometer"]},
    {"id": "sea", "title": "海边", "words": ["sea", "wave", "boat", "star", "island"]},
    {"id": "colors", "title": "颜色", "words": ["white", "black", "red", "blue", "orange"]},
    {"id": "feel", "title": "心情", "words": ["happy", "sad", "cold", "warm", "sleepy"]},
    {"id": "food", "title": "吃的", "words": ["soup", "tea", "bread", "apple", "onigiri"]},
    # CLIL（6.5）：你教会他的道理，用外语再说一遍。要先在冰屋里教会至少一课才开（LAB_NEED）
    {"id": "lab", "title": "学过的道理", "words": ["salt", "feather", "magnifier", "seawater"]},
]
LAB = "lab"

# ---------- 来客 ----------
VISITORS = [
    {"id": "archie", "name": "Archie", "ta": "他", "who": "从苏格兰来的赤狐", "chapter": "lake", "img": "/visitors/archie.webp", "quiz": "/visitors/archie_quiz.webp",
     "decks": ["en.hello", "en.friends", "en.home", "en.feel", "en.lab"],
     "camp": "冰湖边扎着一顶红帐篷。",
     "first": ("Hello! I'm Archie.", "你好！我是 Archie。"),
     "intro": "他说的话我一句都听不懂……你能帮我记吗？"},
    {"id": "kon", "name": "Kon", "ta": "她", "who": "从北海道来的北狐", "chapter": "snowfield", "img": "/visitors/kon.webp", "quiz": "/visitors/kon_quiz.webp",
     "decks": ["ja.hello", "ja.sky", "ja.home", "ja.food", "ja.lab"],
     "camp": "雪原上有一顶小小的帐篷，门口挂着风铃。",
     "first": ("こんにちは！コンです。", "你好！我是 Kon。"),
     "intro": "她好像在跟我打招呼。我也想回她一句。"},
    {"id": "tern", "name": "燕鸥小姐", "ta": "她", "who": "夏天从南边飞回来", "chapter": "coast", "img": "/words/tern.webp", "quiz": "/visitors/tern_quiz.webp",
     "decks": ["en.sky", "ja.friends", "en.sea", "ja.colors"],
     "camp": "礁石上，燕鸥小姐在整理一路带回来的明信片。",
     "first": ("Hello, little fox!", "你好呀，小狐狸！"),
     "intro": "燕鸥小姐飞过好多地方，两种话都会一点。"},
]
VISITOR_OF = {d: v for v in VISITORS for d in v["decks"]}

# 朋友指着东西说这个词的时候（认识新词那一步）
_SHOW = {"fox": "（指着看山）", "hello": "（挥挥手）", "thanks": "（点点头）", "goodnight": "（打个哈欠）", "letsgo": "（往前一指）",
         "happy": "（蹦了一下）", "sad": "（垂下脑袋）", "cold": "（抱着胳膊直哆嗦）", "warm": "（捧着手哈了口气）", "sleepy": "（揉揉眼睛）"}

# 他想对朋友说的话（拼词块）+ 朋友的回答
SAY = {
    "en.hello": {"zh": "你好！我们走吧。", "tokens": ["Hello", "let's", "go"], "extra": ["night", "thank"],
                 "show": "Hello! Let's go!", "reply": ("Yes! Let's go!", "好呀！走吧！")},
    "en.friends": {"zh": "我是一只狐狸。", "tokens": ["I", "am", "a", "fox"], "extra": ["is", "bear"],
                   "show": "I am a fox.", "reply": ("Me too! We are both foxes.", "我也是！我们都是狐狸。")},
    "en.home": {"zh": "这是一条围巾。", "tokens": ["This", "is", "a", "scarf"], "extra": ["are", "map"],
                "show": "This is a scarf.", "reply": ("What a warm scarf!", "好暖和的围巾！")},
    "en.sky": {"zh": "雪是白的。", "tokens": ["The", "snow", "is", "white"], "extra": ["wind", "are"],
               "show": "The snow is white.", "reply": ("And the sea is blue.", "海是蓝的。")},
    "ja.hello": {"zh": "你好！我们走吧。", "tokens": ["こんにちは", "いこう"], "extra": ["おやすみ"],
                 "show": "こんにちは！いこう！", "reply": ("うん、いこう！", "嗯，走吧！")},
    "ja.sky": {"zh": "雪是白的。", "tokens": ["ゆき", "は", "しろい", "です"], "extra": ["かぜ", "だ"],
               "show": "ゆきはしろいです。", "reply": ("そうですね。きれい！", "是啊。真好看！")},
    "ja.home": {"zh": "这是围巾。", "tokens": ["これ", "は", "マフラー", "です"], "extra": ["ちず", "を"],
                "show": "これはマフラーです。", "reply": ("あったかそう！", "看起来好暖和！")},
    "en.lab": {"zh": "冰比水轻。", "tokens": ["Ice", "is", "lighter", "than", "water"], "extra": ["heavy", "are"],
               "show": "Ice is lighter than water.", "reply": ("That's why fish can live under the ice!", "所以鱼能住在冰下面！")},
    "ja.lab": {"zh": "冰比水轻。", "tokens": ["こおり", "は", "みず", "より", "かるい"], "extra": ["おもい", "を"],
               "show": "こおりはみずよりかるい。", "reply": ("だから、さかなはこおりのしたでくらせるね！", "所以鱼能在冰下面生活呢！")},
    "ja.friends": {"zh": "我是狐狸。", "tokens": ["わたし", "は", "きつね", "です"], "extra": ["くま", "が"],
                   "show": "わたしはきつねです。", "reply": ("わたしはとりです。", "我是鸟。")},
    "en.sea": {"zh": "我看到一只船。", "tokens": ["I", "can", "see", "a", "boat"], "extra": ["sees", "an"],
               "show": "I can see a boat.", "reply": ("I flew over that boat yesterday!", "我昨天从那只船上面飞过！")},
    "ja.colors": {"zh": "我是一只白色的狐狸。", "tokens": ["わたし", "は", "しろい", "きつね", "です"], "extra": ["くろい", "を"],
                  "show": "わたしはしろいきつねです。", "reply": ("わたしはくろとしろ。リボンはあか！", "我是黑和白。蝴蝶结是红的！")},
    "en.feel": {"zh": "我今天很开心。", "tokens": ["I", "am", "happy", "today"], "extra": ["is", "sad"],
                "show": "I am happy today.", "reply": ("Me too! Because you are here.", "我也是！因为你在这儿。")},
    "ja.food": {"zh": "这个很好吃。", "tokens": ["これ", "は", "おいしい", "です"], "extra": ["を", "だ"],
                "show": "これはおいしいです。", "reply": ("よかった！もっとたべて！", "太好了！多吃点！")},
}

# 他想这么说，你判对不对：错的都是中文母语者常犯的（典型错误库）。hint = 提示
SENTENCES = {
    "en.home": [
        {"s": "This is a scarf.", "truth": True, "why": "对。一个东西用 a：a scarf。", "hint": "一条围巾，前面放 a，没毛病吧？"},
        {"s": "I have two map.", "truth": False, "why": "不对。两个以上要加 s：two maps。中文没有单复数，最容易忘。",
         "hint": "两张地图……map 后面是不是少了点什么？"},
        {"s": "The thermometer is cold.", "truth": True, "why": "对。The thermometer is cold. 温度计是冷的。", "hint": "温度计是冷的——这句的意思就是这样。"},
    ],
    "en.friends": [
        {"s": "I am a fox.", "truth": True, "why": "对。I am a fox. 他说的是自己。", "hint": "I 后面跟的是 am。"},
        {"s": "The bear like fish.", "truth": False, "why": "不对。说别人（he / she / it / the bear）时动词要加 s：The bear likes fish。",
         "hint": "说的是别人（那只熊），like 要不要变一下？"},
        {"s": "A seal is swimming.", "truth": True, "why": "对。is swimming 是\"正在游\"。", "hint": "is + 动词ing = 正在做。"},
    ],
    "en.sky": [
        {"s": "The snow is white.", "truth": True, "why": "对。The snow is white.", "hint": "雪是白的。"},
        {"s": "Today is very wind.", "truth": False, "why": "不对。wind 是\"风\"（名词），说\"有风的\"要用 windy：It is very windy today。",
         "hint": "wind 是\"风\"这个东西。\"今天很风\"听起来对吗？"},
        {"s": "I can see the moon.", "truth": True, "why": "对。the moon：月亮只有一个，前面用 the。", "hint": "月亮只有一个，用 the。"},
    ],
    "en.hello": [
        {"s": "Good night, see you tomorrow.", "truth": True, "why": "对。睡前说 Good night。", "hint": "晚上要分开的时候说的。"},
        {"s": "Good night! (早上见面时说)", "truth": False, "why": "不对。Good night 只在晚上分开、睡觉前说。早上见面说 Good morning。",
         "hint": "注意括号里——是什么时候说的？"},
        {"s": "Thank you for the fish.", "truth": True, "why": "对。Thank you for……：为了……谢谢你。", "hint": "Thank you for + 东西。"},
    ],
    "en.lab": [
        {"s": "Salt makes ice melt.", "truth": True, "why": "对。Salt makes ice melt：盐让冰化开（盐水更难结冰，冰就化了）。make + 东西 + 动词原形。",
         "hint": "make + 东西 + 动词原形，这句没毛病吧？"},
        {"s": "A feather fall slowly.", "truth": False, "why": "不对。说一样东西（a feather）动词要加 s：A feather falls slowly。它慢是因为空气托着它，不是因为它轻。",
         "hint": "a feather 是\"它\"，fall 要不要变一下？"},
        {"s": "Snow looks white.", "truth": True, "why": "对。looks white：看起来是白的——雪其实是透明的小冰晶，光乱跳才显得白。", "hint": "look + 颜色 = 看起来……"},
    ],
    "ja.lab": [
        {"s": "しおでこおりがとけます。", "truth": True, "why": "对。……で：用……。用盐，冰就化了。", "hint": "で = 用。"},
        {"s": "はねはゆっくりおちるです。", "truth": False, "why": "不对。动词后面不加 です：はねはゆっくりおちます。慢是因为空气托着羽毛。",
         "hint": "おちる 后面跟着 です，对吗？"},
        {"s": "ゆきはしろくみえます。", "truth": True, "why": "对。しろくみえます：看起来是白的。雪其实是透明的冰晶。", "hint": "みえます = 看起来。"},
    ],
    "ja.home": [
        {"s": "これはマフラーです。", "truth": True, "why": "对。これは……です：这是……。", "hint": "これは……です = 这是……。"},
        {"s": "ちずはここにです。", "truth": False, "why": "不对。说\"在这里\"要用 あります：ちずはここにあります。",
         "hint": "\"在\"这里……东西\"在\"日语要用一个专门的词。"},
        {"s": "バケツはどこですか。", "truth": True, "why": "对。……はどこですか：……在哪里？", "hint": "どこ = 哪里。"},
    ],
    "ja.friends": [
        {"s": "わたしはきつねです。", "truth": True, "why": "对。わたしは……です：我是……。", "hint": "わたし = 我。"},
        {"s": "くまはさかなをすきです。", "truth": False, "why": "不对。\"喜欢\"前面用 が：くまはさかながすきです。中文母语者常用成 を。",
         "hint": "すき（喜欢）前面那个小字，是 を 还是 が？"},
        {"s": "あざらしがいます。", "truth": True, "why": "对。动物、人\"在\"用 います；东西\"在\"用 あります。", "hint": "海豹是动物。"},
    ],
    "ja.sky": [
        {"s": "ゆきはしろいです。", "truth": True, "why": "对。しろい：白的。", "hint": "しろい = 白的。"},
        {"s": "きょうはかぜがつよいだです。", "truth": False, "why": "不对。い形容词后面直接加 です，不加 だ：かぜがつよいです。",
         "hint": "つよい 后面跟了两个小尾巴——都要吗？"},
        {"s": "つきがきれいですね。", "truth": True, "why": "对。きれい：好看。", "hint": "きれい = 好看。"},
    ],
    "ja.hello": [
        {"s": "おやすみなさい。", "truth": True, "why": "对。睡前说的。", "hint": "晚安。"},
        {"s": "こんにちわ。", "truth": False, "why": "不对。读音是 wa，但写成 は：こんにちは。", "hint": "最后那个字，读 wa，写的时候……"},
        {"s": "ありがとうございます。", "truth": True, "why": "对。比 ありがとう 更客气一点。", "hint": "ありがとう 的客气说法。"},
    ],
    "en.sea": [
        {"s": "The waves are big.", "truth": True, "why": "对。好几道浪，用 are：The waves are big。", "hint": "waves 是好几道，后面跟 are。"},
        {"s": "I see a island.", "truth": False, "why": "不对。island 开头是元音的音，前面用 an：an island。",
         "hint": "island 读起来开头是\"爱\"……前面那个小词要不要换？"},
        {"s": "There are many stars tonight.", "truth": True, "why": "对。There are + 好几个东西：今晚有好多星星。", "hint": "There are = 有（好几个）。"},
    ],
    "ja.colors": [
        {"s": "リボンはあかいです。", "truth": True, "why": "对。あかい：红的。蝴蝶结是红的。", "hint": "あかい = 红的。"},
        {"s": "しろいのきつねです。", "truth": False, "why": "不对。い形容词直接放在名词前面，不加 の：しろいきつね。中文的\"的\"最容易让人多加一个 の。",
         "hint": "しろい 和 きつね 中间那个 の，要吗？"},
        {"s": "オレンジのくちばし。", "truth": True, "why": "对。オレンジ 是名词，放在名词前面要加 の：オレンジのくちばし（橙色的嘴）。", "hint": "オレンジ 不是 い 结尾的词。"},
    ],
    "en.feel": [
        {"s": "I am cold.", "truth": True, "why": "对。I am cold. 我冷。", "hint": "I am + 感觉。"},
        {"s": "I very happy.", "truth": False, "why": "不对。少了 am：I am very happy。中文\"我很开心\"没有\"是\"，英语要有。",
         "hint": "I 和 very 中间，是不是少了一个小词？"},
        {"s": "The soup is warm.", "truth": True, "why": "对。The soup is warm. 汤是暖的。", "hint": "汤是暖的——就是这个意思。"},
    ],
    "ja.food": [
        {"s": "いただきます。", "truth": True, "why": "对。吃饭前说的。", "hint": "开饭前说的一句。"},
        {"s": "おちゃをたべます。", "truth": False, "why": "不对。喝东西用 のみます：おちゃをのみます。たべます 是\"吃\"。",
         "hint": "茶是吃的还是喝的？"},
        {"s": "りんごがすきです。", "truth": True, "why": "对。\"喜欢\"前面用 が：りんごがすきです。", "hint": "すき 前面用 が。"},
    ],
}


def init() -> None:
    with db.conn() as c:
        c.executescript(SCHEMA)


# ---------- 比对你写的写法 ----------
def _kana(s: str) -> str:
    """片假名 → 平假名"""
    return "".join(chr(ord(ch) - 0x60) if "ァ" <= ch <= "ヶ" else ch for ch in s)


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).strip().lower()
    s = s.replace("’", "'")
    s = re.sub(r"[\s。、，,.!！?？~～「」\"']", "", s)
    return _kana(s)


def _accept(lang: str, wid: str) -> list[str]:
    w = _W[wid]
    return w[2] if lang == "en" else w[4]


def _answer(lang: str, wid: str) -> str:
    w = _W[wid]
    return w[2][0] if lang == "en" else w[3]


def _romaji(lang: str, wid: str) -> str:
    return next((a for a in _W[wid][4] if a.isascii()), "") if lang == "ja" else ""


def _close(a: str, b: str) -> bool:
    """差一个字母 / 一个假名"""
    if abs(len(a) - len(b)) > 1 or not a or not b:
        return False
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1] == 1


def check(lang: str, wid: str, text: str) -> str:
    """right / close / wrong"""
    t = norm(text)
    acc = [norm(a) for a in _accept(lang, wid)]
    if t in acc:
        return "right"
    if any(_close(t, a) for a in acc):
        return "close"
    return "wrong"


# ---------- 状态 ----------
def _deck(deck_id: str) -> tuple[str, dict]:
    lang, d = deck_id.split(".", 1)
    if lang not in LANGS:
        raise KeyError(deck_id)
    return lang, next(x for x in DECKS if x["id"] == d)


def known_deck(deck_id: str) -> bool:
    return deck_id in VISITOR_OF


def _prog(kid: int, deck_id: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from lang_progress where kanshan_id=? and deck_id=?", (kid, deck_id)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["taught"] = json.loads(d["taught"])
    return d


def _run(kid: int, deck_id: str) -> dict | None:
    with db.conn() as c:
        r = c.execute("select * from lang_run where kanshan_id=? and deck_id=?", (kid, deck_id)).fetchone()
    if not r:
        return None
    d = dict(r)
    d["plan"] = json.loads(d["plan"])
    d["log"] = json.loads(d["log"])
    return d


def _save_run(kid: int, deck_id: str, run: dict) -> None:
    with db.conn() as c:
        c.execute("update lang_run set plan=?, i=?, log=?, hints=?, mistakes=?, bonus=? where kanshan_id=? and deck_id=?",
                  (json.dumps(run["plan"], ensure_ascii=False), run["i"], json.dumps(run["log"], ensure_ascii=False),
                   run["hints"], run["mistakes"], run["bonus"], kid, deck_id))


def _card(lang: str, wid: str, reveal: bool = True) -> dict:
    w = _W[wid]
    out = {"id": wid, "zh": w[0], "img": w[1]}
    if reveal:
        out["word"] = _answer(lang, wid)
        out["romaji"] = _romaji(lang, wid)
    return out


def vocab(kid: int) -> dict[str, list[dict]]:
    """他会说的外语词（白名单）：只有学会了的那几组"""
    out: dict[str, list[dict]] = {"en": [], "ja": []}
    with db.conn() as c:
        rows = c.execute("select * from lang_progress where kanshan_id=? and learned_at is not null", (kid,)).fetchall()
    for r in rows:
        if not known_deck(r["deck_id"]):
            continue
        lang, d = _deck(r["deck_id"])
        taught = json.loads(r["taught"])
        for wid in d["words"]:
            if wid in taught:
                out[lang].append({"id": wid, "zh": _W[wid][0], "img": _W[wid][1], "word": _answer(lang, wid),
                                  "romaji": _romaji(lang, wid), "how": taught[wid], "deck": r["deck_id"]})
    return out


def learned_decks(kid: int) -> list[dict]:
    """学会了的词组（给冰窟、星图、记忆卡用）：id = lang.en.home"""
    with db.conn() as c:
        rows = c.execute("select * from lang_progress where kanshan_id=? and learned_at is not null", (kid,)).fetchall()
    out = []
    for r in rows:
        if not known_deck(r["deck_id"]):
            continue
        lang, d = _deck(r["deck_id"])
        out.append({"id": f"lang.{r['deck_id']}", "deck": r["deck_id"], "lang": lang,
                    "title": f"{LANGS[lang]['name']} · {d['title']}", "item": None, "learned_at": r["learned_at"]})
    return out


def _deck_view(kid: int, deck_id: str, mem: dict, unlocked: bool) -> dict:
    lang, d = _deck(deck_id)
    p = _prog(kid, deck_id)
    m = mem.get(f"lang.{deck_id}")
    learned = bool(p and p["learned_at"])
    return {
        "id": deck_id, "lang": lang, "lang_name": LANGS[lang]["name"], "title": d["title"], "n": len(d["words"]),
        "status": "learned" if learned else ("learning" if _run(kid, deck_id) else ("new" if unlocked else "locked")),
        "cover": _W[d["words"][0]][1],
        "words": [_card(lang, w) | {"how": (p or {}).get("taught", {}).get(w)} for w in d["words"]] if learned else [],
        "memory": m["level"] if m else None, "memory_name": m["level_name"] if m else None,
    }


def visitor_view(kid: int, v: dict, open_: bool, mem: dict | None = None) -> dict:
    if mem is None:
        mem = {m["id"]: m for m in memory.status(kid, learned_decks(kid))}
    decks, prev = [], True
    taught_any = lessons_learned(kid) > 0
    for did in v["decks"]:
        lab = did.endswith("." + LAB)
        dv = _deck_view(kid, did, mem, open_ and prev and (taught_any or not lab))
        if lab and dv["status"] == "locked" and not taught_any:
            dv["need"] = "先在冰屋里教会看山一课"
        decks.append(dv)
        prev = dv["status"] == "learned"
    met = any(d["status"] != "new" and d["status"] != "locked" for d in decks)
    return {"id": v["id"], "name": v["name"], "who": v["who"], "chapter": v["chapter"], "img": v["img"], "quiz": v.get("quiz"),
            "camp": v["camp"], "first": v["first"], "intro": v["intro"],
            "open": open_, "met": met, "done": all(d["status"] == "learned" for d in decks), "decks": decks}


def overview(kid: int, opened: set[str]) -> dict:
    """词卡盒：每位来客、他们的词组；opened = 营地已经开了的章（过了那一章的第一关）"""
    mem = {m["id"]: m for m in memory.status(kid, learned_decks(kid))}
    return {"visitors": [visitor_view(kid, v, v["chapter"] in opened, mem) for v in VISITORS],
            "vocab": vocab(kid), "langs": {k: {"name": x["name"], "tts": x["tts"]} for k, x in LANGS.items()}}


def lessons_learned(kid: int) -> int:
    with db.conn() as c:
        if not c.execute("select 1 from sqlite_master where type='table' and name='lesson_progress'").fetchone():
            return 0
        return c.execute("select count(*) from lesson_progress where kanshan_id=? and learned_at is not null", (kid,)).fetchone()[0]


def deck_unlocked(kid: int, deck_id: str, opened: set[str]) -> bool:
    v = VISITOR_OF[deck_id]
    if v["chapter"] not in opened:
        return False
    if deck_id.endswith("." + LAB) and lessons_learned(kid) == 0:
        return False  # CLIL：先在冰屋里教会他一课
    for did in v["decks"]:
        if did == deck_id:
            return True
        p = _prog(kid, did)
        if not (p and p["learned_at"]):
            return False
    return False


# ---------- 一趟练习 ----------
def _plan(deck_id: str, rng: random.Random) -> list[dict]:
    lang, d = _deck(deck_id)
    words = d["words"]
    others = [w for x in DECKS for w in x["words"] if w not in words]
    plan: list[dict] = []

    def pick(w: str) -> dict:
        pool = [x for x in words if x != w]
        rng.shuffle(pool)
        wrong = pool[:2] + rng.sample(others, 1)
        opts = [w] + wrong
        rng.shuffle(opts)
        return {"kind": "pick", "w": w, "options": opts}

    chunks = [words[i:i + 2] for i in range(0, len(words), 2)]
    for n, ch in enumerate(chunks):
        for w in ch:
            plan.append({"kind": "intro", "w": w})
        for w in ch:
            plan.append(pick(w))
        if n == 1:
            ms = words[:4]
            right = ms[:]
            rng.shuffle(right)
            plan.append({"kind": "match", "left": ms, "right": right})
    for k in range(len(SENTENCES[deck_id])):
        plan.append({"kind": "judge", "k": k})
    say = SAY[deck_id]
    tiles = say["tokens"] + say["extra"]
    rng.shuffle(tiles)
    plan.append({"kind": "build", "tiles": tiles})
    plan.append({"kind": "type", "w": rng.choice(words), "optional": True})
    return plan


def _public(lang: str, deck_id: str, it: dict, run: dict) -> dict:
    """给前端看的这一步（不带答案）"""
    k = it["kind"]
    out: dict = {"kind": k, "hinted": it.get("hinted", 0), "again": it.get("again", False)}
    v = VISITOR_OF[deck_id]
    if k == "intro":
        w = it["w"]
        out |= {"card": _card(lang, w), "say": _answer(lang, w), "gesture": _SHOW.get(w, "（指着它）"),
                "line": f"{v['ta']}说的是「{_W[w][0]}」。"}
    elif k == "pick":
        w = it["w"]
        out |= {"card": _card(lang, w, False),
                "options": [{"id": o, "word": _answer(lang, o), "romaji": _romaji(lang, o)} for o in it["options"]],
                "line": f"「{_W[w][0]}」……{v['name']}刚才怎么说的来着？"}
    elif k == "match":
        out |= {"left": [{"id": w, "zh": _W[w][0], "img": _W[w][1]} for w in it["left"]],
                "right": [{"id": w, "word": _answer(lang, w), "romaji": _romaji(lang, w)} for w in it["right"]],
                "line": "我把它们记混了，你帮我一对一对理清楚？"}
    elif k == "judge":
        s = SENTENCES[deck_id][it["k"]]
        out |= {"s": s["s"], "line": f"我想这么跟{v['name']}说，对吗？"}
    elif k == "build":
        say = SAY[deck_id]
        out |= {"zh": say["zh"], "tiles": it["tiles"], "line": f"我想跟{v['name']}说：「{say['zh']}」可是……怎么拼？"}
    elif k == "type":
        w = it["w"]
        out |= {"card": _card(lang, w, False), "optional": True,
                "line": f"考考我们俩：不看卡，「{_W[w][0]}」写得出来吗？（可以跳过）"}
    return out


def _state(kid: int, deck_id: str, extra: dict | None = None) -> dict:
    lang, d = _deck(deck_id)
    run = _run(kid, deck_id)
    v = VISITOR_OF[deck_id]
    out = {"deck": deck_id, "lang": lang, "lang_name": LANGS[lang]["name"], "tts": LANGS[lang]["tts"],
           "title": d["title"], "visitor": {"id": v["id"], "name": v["name"], "who": v["who"], "img": v["img"]}}
    if run:
        out |= {"i": run["i"], "total": len(run["plan"]), "hints": run["hints"], "mistakes": run["mistakes"],
                "step": _public(lang, deck_id, run["plan"][run["i"]], run) if run["i"] < len(run["plan"]) else None}
    if extra:
        out |= extra
    return out


def start(kid: int, deck_id: str) -> dict:
    """开始（或接着）练一组。学会了的再练一遍算复习"""
    run = _run(kid, deck_id)
    if not run:
        rng = random.Random(f"{kid}:{deck_id}:{db.now()}")
        with db.conn() as c:
            c.execute("insert into lang_run(kanshan_id, deck_id, plan) values(?,?,?)",
                      (kid, deck_id, json.dumps(_plan(deck_id, rng), ensure_ascii=False)))
            c.execute("insert into lang_progress(kanshan_id, deck_id, status) values(?,?,?) "
                      "on conflict(kanshan_id, deck_id) do nothing", (kid, deck_id, "learning"))
    return _state(kid, deck_id)


def _cur(kid: int, deck_id: str) -> tuple[dict, dict]:
    run = _run(kid, deck_id)
    if not run or run["i"] >= len(run["plan"]):
        raise ValueError("这一组还没开始")
    return run, run["plan"][run["i"]]


def hint(kid: int, deck_id: str) -> dict:
    """提示：一步一步给，越给越多"""
    lang, _d = _deck(deck_id)
    run, it = _cur(kid, deck_id)
    k = it["kind"]
    n = it.get("hinted", 0) + 1
    out: dict
    if k == "pick":
        wrong = [o for o in it["options"] if o != it["w"]]
        out = {"remove": wrong[:2], "line": "我记得……不是这两个。"}
    elif k == "match":
        out = {"line": "先找你最有把握的那一对。图上画的是什么？"}
    elif k == "judge":
        out = {"line": SENTENCES[deck_id][it["k"]]["hint"]}
    elif k == "build":
        toks = SAY[deck_id]["tokens"]
        out = {"prefix": toks[:min(n, len(toks) - 1) or 1], "line": "开头好像是这样……"}
    elif k == "type":
        word = _answer(lang, it["w"])
        out = {"text": word[:min(n, max(1, len(word) - 1))] + "……", "line": "第一个字我记得。"}
    else:
        return _state(kid, deck_id, {"hint": None})
    it["hinted"] = n
    run["hints"] += 1
    _save_run(kid, deck_id, run)
    return _state(kid, deck_id, {"hint": out})


def answer(kid: int, deck_id: str, ans) -> dict:
    """回答这一步。ans：intro → None；pick → 选项 id；match → 配错的次数；judge → bool；build → 词块列表；type → 文字或 None（跳过）"""
    lang, d = _deck(deck_id)
    run, it = _cur(kid, deck_id)
    k = it["kind"]
    ok, fb = True, {}
    if k == "pick":
        ok = ans == it["w"]
        fb = {"correct": it["w"], "word": _answer(lang, it["w"]), "romaji": _romaji(lang, it["w"])}
    elif k == "match":
        miss = int(ans or 0)
        ok = miss == 0
        if miss:
            run["mistakes"] += min(miss, 3)
    elif k == "judge":
        s = SENTENCES[deck_id][it["k"]]
        ok = bool(ans) == s["truth"]
        fb = {"truth": s["truth"], "why": s["why"]}
    elif k == "build":
        say = SAY[deck_id]
        got = [norm(x) for x in (ans or [])]
        ok = got == [norm(x) for x in say["tokens"]]
        fb = {"show": say["show"], "tokens": say["tokens"]}
        if ok:
            v = VISITOR_OF[deck_id]
            fb["reply"] = {"name": v["name"], "say": say["reply"][0], "zh": say["reply"][1]}
    elif k == "type":
        word = _answer(lang, it["w"])
        if ans:
            res = check(lang, it["w"], str(ans))
            ok = res == "right"
            fb = {"got": res, "word": word, "romaji": _romaji(lang, it["w"])}
            if ok and not it.get("hinted"):
                run["bonus"] = 1
        else:
            fb = {"got": "skip", "word": word, "romaji": _romaji(lang, it["w"])}
    run["log"].append({"kind": k, "w": it.get("w"), "ok": ok, "hinted": it.get("hinted", 0)})
    if not ok and k in ("pick", "judge"):
        run["mistakes"] += 1
    if not ok and k in ("pick", "build") and not it.get("again"):
        # 错了的，过一会儿再来一次（多邻国的做法）：插到拼句子前面
        again = dict(it, again=True, hinted=0)
        at = next((j for j in range(run["i"] + 1, len(run["plan"])) if run["plan"][j]["kind"] in ("build", "type")),
                  len(run["plan"]))
        if k == "build":
            at = run["i"] + 1
        run["plan"].insert(at, again)
    run["i"] += 1
    extra: dict = {"result": {"ok": ok, **fb}}
    if run["i"] >= len(run["plan"]):
        extra["finished"] = _finish(kid, deck_id, run)
    else:
        _save_run(kid, deck_id, run)
    return _state(kid, deck_id, extra)


def _finish(kid: int, deck_id: str, run: dict) -> dict:
    lang, d = _deck(deck_id)
    taught: dict[str, str] = {}
    for w in d["words"]:
        logs = [x for x in run["log"] if x.get("w") == w and x["kind"] in ("pick", "type")]
        if any(not x["ok"] and x["kind"] == "pick" for x in logs):
            taught[w] = "missed"
        elif any(x["hinted"] for x in logs):
            taught[w] = "hinted"
        else:
            taught[w] = "taught"
    p = _prog(kid, deck_id)
    first = not (p and p["learned_at"])
    with db.conn() as c:
        c.execute("update lang_progress set status='learned', taught=?, learned_at=coalesce(learned_at, ?) "
                  "where kanshan_id=? and deck_id=?", (json.dumps(taught), db.now(), kid, deck_id))
        c.execute("delete from lang_run where kanshan_id=? and deck_id=?", (kid, deck_id))
    clean = run["hints"] == 0 and run["mistakes"] == 0
    if first:
        memory.learn(kid, f"lang.{deck_id}")
        from . import diary
        diary.log(kid, "lang", deck_id)
    else:
        memory.review(kid, f"lang.{deck_id}", "good" if clean else "hard")
    v = VISITOR_OF[deck_id]
    return {"first": first, "hints": run["hints"], "mistakes": run["mistakes"], "bonus": bool(run["bonus"]),
            "cards": [_card(lang, w) | {"how": taught[w]} for w in d["words"]],
            "line": f"{v['name']}送了我一组词卡：「{d['title']}」。" if first else f"「{d['title']}」又练了一遍。"}


# ---------- 冰窟里的回声：他忘了一个词 ----------
def echo_pick(deck_id: str, used: list[str]) -> tuple[str, dict] | None:
    lang, d = _deck(deck_id)
    left = [w for w in d["words"] if f"{deck_id}:{w}" not in used]
    if not left:
        return None
    wid = random.choice(left)
    return wid, {"lang": lang, "zh": _W[wid][0], "img": _W[wid][1], "word": _answer(lang, wid),
                 "ask": f"那个……「{_W[wid][0]}」，{LANGS[lang]['ask']}来着？"}
