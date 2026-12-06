"""雾海的语法题（手写）。用户 11-27："能不能选课题，比如学一些语法"、"高中生也可以学到，全年龄覆盖"。

每题：(课题, 最低学段, 最高学段, 句子（空用 ___）, [正确答案, 干扰项...], 讲解)
学段：1 小学 · 2 初中 · 3 高中 · 4 四级 · 5 六级。
同一道题还会被拿去出"连词成句"（把正确的句子打乱）和"找错"（把错的选项填进去，点出错的那个词）。
"""
from __future__ import annotations

TOPICS = {
    "basic": "基础句型",
    "noun": "名词和冠词",
    "pronoun": "代词",
    "prep": "介词",
    "tense": "时态",
    "passive": "被动语态",
    "modal": "情态动词",
    "compare": "比较级",
    "nonfinite": "非谓语动词",
    "relative": "定语从句",
    "nounclause": "名词性从句",
    "advclause": "状语从句",
    "subjunctive": "虚拟语气",
    "agree": "主谓一致",
    "inversion": "倒装和强调",
}
# 每个课题从哪个学段开始有题（选课题的画面上用）
TOPIC_FROM = {"basic": 1, "noun": 1, "pronoun": 1, "prep": 1, "tense": 1, "compare": 1, "modal": 2, "passive": 2,
              "agree": 2, "advclause": 2, "nounclause": 2, "nonfinite": 2, "relative": 3, "subjunctive": 3, "inversion": 3}

G = [
    # ---------- 基础句型 ----------
    ("basic", 1, 2, "There ___ a cat under the table.", ["is", "are", "be", "am"], "There be 后面跟单数名词用 is。"),
    ("basic", 1, 2, "There ___ two birds in the tree.", ["are", "is", "has", "have"], "two birds 是复数，用 are。"),
    ("basic", 1, 2, "My sister ___ a teacher.", ["is", "are", "am", "be"], "主语是第三人称单数，be 用 is。"),
    ("basic", 1, 2, "___ you like apples?", ["Do", "Does", "Are", "Is"], "you 做主语的一般疑问句用 Do。"),
    ("basic", 1, 2, "___ your brother play football?", ["Does", "Do", "Is", "Are"], "your brother 是第三人称单数，助动词用 Does。"),
    ("basic", 1, 2, "Please ___ the door.", ["open", "opens", "opening", "to open"], "祈使句用动词原形开头。"),
    ("basic", 1, 2, "___ late for school again!", ["Don't be", "Not be", "Don't", "No be"], "否定祈使句：Don't + 动词原形，be 也不能省。"),
    ("basic", 2, 3, "What a nice day ___!", ["it is", "is it", "it was it", "is"], "感叹句后半部分用陈述语序：主语在前。"),
    ("basic", 2, 3, "___ careful the boy is!", ["How", "What", "What a", "So"], "形容词前面用 How 感叹。"),
    ("basic", 2, 3, "The soup smells ___.", ["good", "well", "nicely", "goodly"], "smell 是系动词，后面跟形容词。"),
    ("basic", 2, 4, "Let's go to the park, ___ we?", ["shall", "will", "do", "don't"], "Let's 开头的反意疑问句用 shall we。"),
    ("basic", 3, 4, "He hardly knows anyone here, ___ he?", ["does", "doesn't", "is", "isn't"], "hardly 表否定，反意疑问部分用肯定。"),

    # ---------- 名词和冠词 ----------
    ("noun", 1, 2, "I have two ___.", ["boxes", "box", "boxs", "boxies"], "以 x 结尾的名词加 es。"),
    ("noun", 1, 2, "Look at those ___!", ["children", "childs", "child", "childrens"], "child 的复数是 children。"),
    ("noun", 1, 2, "There are many ___ on the farm.", ["sheep", "sheeps", "sheepes", "a sheep"], "sheep 单复数同形。"),
    ("noun", 1, 2, "She brushes her ___ every morning.", ["teeth", "tooth", "tooths", "teeths"], "tooth 的复数是 teeth。"),
    ("noun", 1, 2, "I want ___ apple.", ["an", "a", "the", "/"], "apple 以元音音素开头，用 an。"),
    ("noun", 1, 3, "He is ___ honest boy.", ["an", "a", "the", "/"], "honest 的 h 不发音，以元音音素开头，用 an。"),
    ("noun", 1, 3, "She plays ___ piano very well.", ["the", "a", "an", "/"], "弹乐器，乐器前加 the。"),
    ("noun", 1, 3, "They play ___ basketball after school.", ["/", "the", "a", "an"], "球类运动前不加冠词。"),
    ("noun", 2, 3, "___ sun rises in the east.", ["The", "A", "An", "/"], "独一无二的东西前加 the。"),
    ("noun", 2, 3, "Can you give me some ___?", ["advice", "advices", "an advice", "advise"], "advice 不可数，没有复数。"),
    ("noun", 2, 4, "We need two ___ of paper.", ["pieces", "piece", "papers", "piece's"], "不可数名词计量：two pieces of paper。"),
    ("noun", 3, 4, "It is ___ useful book for ___ old man.", ["a; an", "an; a", "a; a", "an; an"], "useful 读音以辅音 /j/ 开头用 a；old 以元音开头用 an。"),
    ("noun", 3, 5, "The police ___ looking for the missing boy.", ["are", "is", "was", "has"], "police 当复数用。"),

    # ---------- 代词 ----------
    ("pronoun", 1, 2, "This is ___ book. It's mine.", ["my", "me", "I", "mine"], "名词前用形容词性物主代词 my。"),
    ("pronoun", 1, 2, "Please help ___.", ["me", "I", "my", "mine"], "动词后面做宾语用宾格 me。"),
    ("pronoun", 1, 2, "Is this bag ___? No, it's hers.", ["yours", "your", "you", "your's"], "后面没有名词，用名词性物主代词 yours。"),
    ("pronoun", 2, 3, "The boy taught ___ to swim.", ["himself", "him", "his", "he"], "自己教自己，用反身代词。"),
    ("pronoun", 2, 3, "I have two pens. One is red, and ___ is blue.", ["the other", "another", "other", "others"], "两者中的另一个用 the other。"),
    ("pronoun", 2, 3, "This cake is delicious. Can I have ___ piece?", ["another", "the other", "other", "others"], "再来一个（不限定哪个）用 another。"),
    ("pronoun", 2, 3, "There is ___ in the box. It's empty.", ["nothing", "something", "anything", "everything"], "盒子是空的：里面什么也没有。"),
    ("pronoun", 3, 4, "I find ___ hard to get up early in winter.", ["it", "this", "that", "one"], "it 做形式宾语，真正的宾语是后面的不定式。"),
    ("pronoun", 3, 4, "The weather here is warmer than ___ in Harbin.", ["that", "it", "this", "one"], "指代前面不可数的 the weather，用 that。"),
    ("pronoun", 3, 5, "___ of the two answers is right; they are both wrong.", ["Neither", "Either", "Both", "None"], "两者都不，用 neither。"),

    # ---------- 介词 ----------
    ("prep", 1, 2, "I get up ___ seven o'clock.", ["at", "in", "on", "for"], "具体钟点前用 at。"),
    ("prep", 1, 2, "My birthday is ___ May.", ["in", "on", "at", "of"], "月份前用 in。"),
    ("prep", 1, 2, "We have no school ___ Sunday.", ["on", "in", "at", "for"], "星期几前用 on。"),
    ("prep", 1, 2, "The cat is ___ the box.", ["in", "at", "of", "for"], "在盒子里面用 in。"),
    ("prep", 2, 3, "She was born ___ the morning of May 1st.", ["on", "in", "at", "of"], "具体某一天的上午、下午用 on。"),
    ("prep", 2, 3, "The bird flew ___ the window into the room.", ["through", "across", "over", "along"], "从窗户中间穿过去用 through。"),
    ("prep", 2, 3, "He swam ___ the river.", ["across", "through", "in", "on"], "从河面这边到那边用 across。"),
    ("prep", 2, 4, "She is good ___ English.", ["at", "for", "with", "to"], "be good at 擅长。"),
    ("prep", 2, 4, "Thank you ___ your help.", ["for", "to", "with", "of"], "thank sb. for sth.。"),
    ("prep", 3, 4, "The book is ___ my reach; I can't get it.", ["beyond", "within", "under", "below"], "beyond one's reach 够不着。"),
    ("prep", 3, 5, "___ his surprise, the fox spoke English.", ["To", "In", "With", "For"], "to one's surprise 让某人吃惊的是。"),
    ("prep", 4, 5, "The plan was carried out ___ the bad weather.", ["despite", "although", "because", "despite of"], "despite 是介词，后接名词，没有 despite of。"),

    # ---------- 时态 ----------
    ("tense", 1, 2, "He ___ to school every day.", ["walks", "walk", "walking", "walked"], "every day 用一般现在时，he 后面动词加 s。"),
    ("tense", 1, 2, "Look! The children ___ in the snow.", ["are playing", "play", "plays", "played"], "Look! 提示正在发生，用现在进行时。"),
    ("tense", 1, 2, "I ___ my grandma yesterday.", ["visited", "visit", "visits", "am visiting"], "yesterday 用一般过去时。"),
    ("tense", 1, 3, "We ___ a picnic tomorrow.", ["are going to have", "had", "have had", "were having"], "tomorrow 用一般将来时。"),
    ("tense", 2, 3, "I ___ this film already.", ["have seen", "saw", "see", "will see"], "already 常和现在完成时连用。"),
    ("tense", 2, 3, "She ___ here since 2020.", ["has lived", "lives", "lived", "is living"], "since + 时间点用现在完成时。"),
    ("tense", 2, 3, "When I got home, my mother ___ dinner.", ["was cooking", "cooks", "has cooked", "will cook"], "过去某一时刻正在做的事，用过去进行时。"),
    ("tense", 2, 3, "He ___ to Beijing. He will be back next week.", ["has gone", "has been", "went", "goes"], "has gone to 去了还没回来。"),
    ("tense", 2, 3, "I ___ to Beijing twice.", ["have been", "have gone", "go", "am going"], "have been to 去过（已经回来）。"),
    ("tense", 3, 4, "By the time we arrived, the film ___.", ["had started", "has started", "starts", "was starting"], "过去的过去用过去完成时。"),
    ("tense", 3, 4, "This time tomorrow, we ___ over the sea.", ["will be flying", "fly", "will fly", "have flown"], "将来某一时刻正在做，用将来进行时。"),
    ("tense", 3, 4, "I'll call you as soon as I ___ there.", ["get", "will get", "got", "am getting"], "时间状语从句主将从现。"),
    ("tense", 3, 5, "By the end of next year, she ___ here for ten years.", ["will have worked", "has worked", "works", "worked"], "到将来某时已经完成，用将来完成时。"),
    ("tense", 4, 5, "It is the first time that I ___ snow.", ["have seen", "saw", "see", "had seen"], "It is the first time that 后用现在完成时。"),
    ("tense", 4, 5, "I ___ for you for an hour. Where have you been?", ["have been waiting", "waited", "am waiting", "wait"], "一直持续到现在、还在继续，用现在完成进行时。"),

    # ---------- 被动语态 ----------
    ("passive", 2, 3, "English ___ in many countries.", ["is spoken", "speaks", "is speaking", "spoke"], "英语被说，用被动语态。"),
    ("passive", 2, 3, "The window ___ by Tom yesterday.", ["was broken", "broke", "is broken", "has broken"], "过去的被动：was / were + 过去分词。"),
    ("passive", 2, 3, "Trees should ___ every year.", ["be planted", "plant", "planted", "be plant"], "情态动词的被动：情态动词 + be + 过去分词。"),
    ("passive", 3, 4, "A new bridge ___ over the river now.", ["is being built", "is built", "builds", "has built"], "正在被建：现在进行时的被动。"),
    ("passive", 3, 4, "The letter ___ already ___.", ["has; been sent", "has; sent", "was; sent", "is; sending"], "现在完成时的被动：have / has been + 过去分词。"),
    ("passive", 3, 4, "He was made ___ for two hours.", ["to wait", "wait", "waiting", "waited"], "make sb. do 变成被动要还原 to。"),
    ("passive", 3, 5, "This kind of cloth washes ___.", ["well", "good", "is well", "being well"], "wash、sell、read 等可以用主动形式表被动，后接副词。"),
    ("passive", 4, 5, "It is said that the old man ___ in the war.", ["was wounded", "wounded", "has wounded", "wounds"], "老人被弄伤，用被动。"),

    # ---------- 情态动词 ----------
    ("modal", 2, 3, "You ___ smoke here. It's not allowed.", ["mustn't", "needn't", "don't have to", "may not to"], "禁止用 mustn't。"),
    ("modal", 2, 3, "— Must I finish it today? — No, you ___.", ["needn't", "mustn't", "can't", "shouldn't"], "Must 开头的问句，否定回答用 needn't 或 don't have to。"),
    ("modal", 2, 3, "___ I use your pen?", ["May", "Must", "Need", "Should"], "请求许可用 May / Can。"),
    ("modal", 3, 4, "He ___ be at home. I saw him in the library just now.", ["can't", "mustn't", "needn't", "shouldn't"], "否定推测用 can't。"),
    ("modal", 3, 4, "The ground is wet. It ___ last night.", ["must have rained", "must rain", "can rain", "should rain"], "对过去的肯定推测：must have done。"),
    ("modal", 3, 4, "You ___ me earlier. I could have helped you.", ["should have told", "must have told", "should tell", "can tell"], "本该做而没做：should have done。"),
    ("modal", 4, 5, "You ___ have bought the milk; we have plenty.", ["needn't", "mustn't", "can't", "couldn't"], "本来不必做却做了：needn't have done。"),
    ("modal", 4, 5, "I'd rather you ___ tomorrow than today.", ["came", "come", "will come", "coming"], "would rather 后接从句，对将来用过去式。"),

    # ---------- 比较级 ----------
    ("compare", 1, 2, "An elephant is ___ than a fox.", ["bigger", "big", "biggest", "more big"], "than 前面用比较级，big 双写 g 加 er。"),
    ("compare", 1, 2, "Kanshan is the ___ fox in the class.", ["smallest", "smaller", "small", "most small"], "三者以上用最高级。"),
    ("compare", 1, 2, "This book is ___ than that one.", ["more interesting", "interestinger", "most interesting", "much interesting"], "多音节形容词用 more。"),
    ("compare", 2, 3, "Today is ___ than yesterday.", ["much colder", "very colder", "more cold", "much cold"], "修饰比较级用 much，不能用 very。"),
    ("compare", 2, 3, "She sings as ___ as a bird.", ["well", "better", "good", "best"], "as ... as 中间用原级，修饰 sings 用副词 well。"),
    ("compare", 2, 3, "It's getting ___ and ___.", ["warmer; warmer", "warm; warm", "warmer; warm", "more; warmer"], "越来越……：比较级 and 比较级。"),
    ("compare", 3, 4, "The ___ you read, the ___ you know.", ["more; more", "much; much", "more; much", "most; most"], "越……越……：the + 比较级, the + 比较级。"),
    ("compare", 3, 4, "He is taller than ___ boy in his class.", ["any other", "any", "all the", "other"], "同一范围内比较，要用 any other 把自己排除。"),
    ("compare", 4, 5, "I couldn't agree with you ___.", ["more", "most", "less", "much"], "couldn't ... more 再同意不过了。"),

    # ---------- 非谓语动词 ----------
    ("nonfinite", 2, 3, "I enjoy ___ to music.", ["listening", "to listen", "listen", "listened"], "enjoy 后接动名词。"),
    ("nonfinite", 2, 3, "He decided ___ the piano.", ["to learn", "learning", "learn", "learned"], "decide 后接不定式。"),
    ("nonfinite", 2, 3, "Would you mind ___ the window?", ["opening", "to open", "open", "opened"], "mind 后接动名词。"),
    ("nonfinite", 2, 3, "I heard her ___ in the next room.", ["sing", "to sing", "sang", "sung"], "hear sb. do 听到某人做了某事（全过程）。"),
    ("nonfinite", 3, 4, "___ the news, she burst into tears.", ["Hearing", "Heard", "To hear", "Hear"], "她主动听到，用现在分词做状语。"),
    ("nonfinite", 3, 4, "___ from the hill, the town looks beautiful.", ["Seen", "Seeing", "To see", "See"], "小镇是被看的，用过去分词。"),
    ("nonfinite", 3, 4, "The girl ___ under the tree is my sister.", ["sitting", "sat", "sits", "to sit"], "主动、正在进行，用现在分词做定语。"),
    ("nonfinite", 3, 4, "The book ___ last year sold well.", ["published", "publishing", "to publish", "publishes"], "书是被出版的，用过去分词做定语。"),
    ("nonfinite", 3, 4, "I remember ___ the door, but now it's open.", ["locking", "to lock", "lock", "locked"], "remember doing 记得做过。"),
    ("nonfinite", 3, 4, "Remember ___ the door when you leave.", ["to lock", "locking", "lock", "locked"], "remember to do 记得要去做。"),
    ("nonfinite", 4, 5, "The meeting ___ tomorrow is very important.", ["to be held", "held", "being held", "holding"], "将要被举行：不定式被动。"),
    ("nonfinite", 4, 5, "___ his homework, he went out to play.", ["Having finished", "Finishing", "Finished", "To finish"], "做完了再出去，先后发生用完成式分词。"),
    ("nonfinite", 4, 5, "With the work ___, he went home happily.", ["done", "doing", "to do", "does"], "with + 宾语 + 过去分词：工作被做完。"),

    # ---------- 定语从句 ----------
    ("relative", 3, 4, "This is the boy ___ helped me.", ["who", "which", "whom", "whose"], "先行词是人，在从句里做主语，用 who / that。"),
    ("relative", 3, 4, "The book ___ you gave me is great.", ["that", "who", "what", "whose"], "先行词是物，在从句里做宾语，用 that / which。"),
    ("relative", 3, 4, "I know the girl ___ father is a doctor.", ["whose", "who", "which", "that"], "表示……的，用 whose。"),
    ("relative", 3, 4, "This is the house ___ I lived ten years ago.", ["where", "which", "that", "when"], "先行词是地点，在从句里做状语，用 where。"),
    ("relative", 3, 4, "I'll never forget the day ___ we met.", ["when", "which", "where", "that it"], "先行词是时间，在从句里做状语，用 when。"),
    ("relative", 3, 5, "This is the best film ___ I have ever seen.", ["that", "which", "what", "who"], "先行词被最高级修饰，只能用 that。"),
    ("relative", 3, 5, "He failed the exam, ___ made his parents sad.", ["which", "that", "what", "it"], "非限制性定语从句指代整句，用 which。"),
    ("relative", 4, 5, "This is the factory ___ we visited last year.", ["which", "where", "in which", "when"], "visit 后缺宾语，用 which / that，不用 where。"),
    ("relative", 4, 5, "The pen ___ he wrote the letter is lost.", ["with which", "which", "with that", "in that"], "用笔写：with which，介词后不用 that。"),

    # ---------- 名词性从句 ----------
    ("nounclause", 2, 3, "Can you tell me where ___?", ["he lives", "does he live", "he does live", "lives he"], "宾语从句用陈述语序。"),
    ("nounclause", 2, 3, "I don't know if he ___ tomorrow.", ["will come", "comes", "came", "coming"], "if 引导宾语从句（是否），时态按意思来。"),
    ("nounclause", 2, 3, "She asked me ___ I liked the gift.", ["whether", "that", "what", "which"], "是否，用 whether / if。"),
    ("nounclause", 3, 4, "___ he will come is still unknown.", ["Whether", "If", "That", "What"], "放在句首做主语表示是否，只能用 whether。"),
    ("nounclause", 3, 4, "___ we need is more time.", ["What", "That", "Which", "Whether"], "从句缺宾语，表示……的东西，用 what。"),
    ("nounclause", 3, 4, "The news ___ our team won made us happy.", ["that", "which", "what", "whether"], "同位语从句解释 news 的内容，用 that。"),
    ("nounclause", 4, 5, "This is ___ he got lost in the fog.", ["why", "because", "what", "which"], "表语从句说原因：This is why ...。"),
    ("nounclause", 4, 5, "Give the book to ___ needs it most.", ["whoever", "whomever", "who", "anyone"], "从句缺主语、表示无论谁，用 whoever。"),

    # ---------- 状语从句 ----------
    ("advclause", 2, 3, "If it ___ tomorrow, we will stay at home.", ["rains", "will rain", "rained", "rain"], "条件状语从句主将从现。"),
    ("advclause", 2, 3, "He didn't go to bed ___ he finished his homework.", ["until", "when", "while", "since"], "not ... until 直到……才。"),
    ("advclause", 2, 3, "___ he is young, he knows a lot.", ["Although", "Because", "If", "But"], "虽然……，表让步；注意 although 不和 but 连用。"),
    ("advclause", 2, 3, "She was so tired ___ she fell asleep at once.", ["that", "as", "so", "because"], "so ... that 如此……以至于。"),
    ("advclause", 3, 4, "You won't pass the exam ___ you work hard.", ["unless", "if", "because", "since"], "unless 除非。"),
    ("advclause", 3, 4, "___ I was walking home, it began to snow.", ["While", "Until", "Since", "Unless"], "while 在……期间，常接进行时。"),
    ("advclause", 3, 4, "It has been three years ___ we last met.", ["since", "when", "before", "after"], "It has been + 时间 + since 自从……以来。"),
    ("advclause", 3, 4, "It was not long ___ he came back.", ["before", "since", "when", "until"], "It was not long before 不久就……。"),
    ("advclause", 4, 5, "___ hard you try, you can't finish it in a day.", ["However", "Whatever", "Although", "No matter"], "however + 形容词 / 副词，无论多么……。"),
    ("advclause", 4, 5, "Leave the key ___ you can find it easily.", ["where", "which", "when", "that"], "where 引导地点状语从句。"),

    # ---------- 虚拟语气 ----------
    ("subjunctive", 3, 4, "If I ___ you, I would take the job.", ["were", "am", "was being", "will be"], "与现在事实相反，if 从句用过去式，be 用 were。"),
    ("subjunctive", 3, 4, "If he had studied harder, he ___ the exam.", ["would have passed", "would pass", "will pass", "passed"], "与过去事实相反，主句用 would have done。"),
    ("subjunctive", 3, 4, "I wish I ___ fly like a bird.", ["could", "can", "will", "am able"], "wish 后表示现在实现不了的愿望，用过去式。"),
    ("subjunctive", 3, 5, "It's time we ___ home.", ["went", "go", "will go", "have gone"], "It's time (that) 后从句用过去式。"),
    ("subjunctive", 4, 5, "He suggested that we ___ early.", ["(should) leave", "left", "will leave", "leaving"], "suggest 表示建议时，从句用 (should) + 动词原形。"),
    ("subjunctive", 4, 5, "___ it not for your help, I would fail.", ["Were", "Was", "If", "Had"], "省略 if 的倒装：Were it not for ...。"),
    ("subjunctive", 4, 5, "___ you come earlier, you would have met him.", ["Had", "Should", "Were", "Did"], "与过去相反的虚拟省略 if：Had + 主语 + 过去分词。"),
    ("subjunctive", 4, 5, "He talks as if he ___ everything.", ["knew", "knows", "had known", "will know"], "as if 后与现在事实相反用过去式。"),

    # ---------- 主谓一致 ----------
    ("agree", 2, 3, "Everyone in our class ___ here.", ["is", "are", "were", "be"], "everyone 做主语，谓语用单数。"),
    ("agree", 2, 3, "Tom and Jim ___ good friends.", ["are", "is", "was", "be"], "and 连接两个主语，谓语用复数。"),
    ("agree", 2, 3, "Ten years ___ a long time.", ["is", "are", "were", "have"], "时间、金钱、距离作为整体看，谓语用单数。"),
    ("agree", 3, 4, "Not only you but also he ___ wrong.", ["is", "are", "am", "were"], "not only ... but also 就近一致，看 he。"),
    ("agree", 3, 4, "The teacher, with his students, ___ visiting the museum.", ["is", "are", "were", "have"], "with 带出来的不算主语，看 the teacher。"),
    ("agree", 3, 4, "The number of students ___ growing.", ["is", "are", "were", "have"], "the number of 做主语，谓语用单数。"),
    ("agree", 3, 4, "A number of students ___ in the hall.", ["are", "is", "was", "has"], "a number of 许多，谓语用复数。"),
    ("agree", 4, 5, "Either you or I ___ to go.", ["am", "are", "is", "be"], "either ... or 就近一致，看 I。"),

    # ---------- 倒装和强调 ----------
    ("inversion", 3, 4, "Never ___ such a big fish.", ["have I seen", "I have seen", "I saw", "seen I have"], "否定词放句首，部分倒装。"),
    ("inversion", 3, 4, "Only then ___ the truth.", ["did he realize", "he realized", "he did realize", "realized he"], "Only + 状语放句首，部分倒装。"),
    ("inversion", 3, 4, "— I like snow. — So ___ I.", ["do", "am", "does", "like"], "So + 助动词 + 主语：……也一样。"),
    ("inversion", 3, 4, "Here ___ the bus!", ["comes", "come", "is coming", "coming"], "Here 放句首，主语是名词时全部倒装。"),
    ("inversion", 3, 5, "It was in the fog ___ we lost our way.", ["that", "where", "when", "which"], "强调句 It was ... that ...。"),
    ("inversion", 4, 5, "Not until he came back ___ the answer.", ["did I know", "I knew", "I did know", "knew I"], "Not until 放句首，主句部分倒装。"),
    ("inversion", 4, 5, "So loudly ___ that everyone woke up.", ["did he shout", "he shouted", "shouted he", "he did shout"], "So + 副词放句首，部分倒装。"),
    ("inversion", 4, 5, "Hardly had I arrived ___ it began to rain.", ["when", "than", "then", "until"], "Hardly ... when 一……就……。"),
    ("inversion", 4, 5, "It is he who ___ wrong.", ["is", "are", "am", "be"], "强调句里 who 后的谓语和被强调的 he 一致。"),
]
