/**
 * 每个板块第一次打开时讲的话（Guide.tsx 放）。大多是看山自己讲——他的家、他的课；汤锅是北极熊的，雾海是 Archie 带你出海。
 * at：要亮出来的那块（CSS 选择器，| 隔开几个备选，找不到就不挖洞、直接讲）。
 * 写法：一步一件事，两三句话，像他在跟你说，不写说明书。
 * kid：小朋友模式的那句，一句话、常用字，幼幼模式会读出来。小朋友模式不接知乎（冰钓是漂流瓶、报纸是朋友们的小报、问题街只打招呼），这几处的 kid 不能提知乎。
 */
export type GuideStep = { at?: string; title: string; text: string; img?: string; who?: string; /** 要讲的东西不一定在（比如问题箱是空的）：不在就跳过这一步 */ opt?: boolean;
  /** 幼幼 / 童趣模式换成这句（短、能读出来）；false = 小朋友模式不讲这一步（那块东西小朋友模式没有） */ kid?: string | false;
  /** 小朋友模式的标题（原标题提到小朋友模式没有的东西时才写） */ kidTitle?: string;
  /** 用知乎账号登录了以后换成这句（不用再贴链接的那几处） */ linked?: string };
export type GuideDef = { title: string; en: string; who: string; img: string; steps: GuideStep[] };

const KS = "看山";
const pose = (p: string) => `/kanshan/pose/${p}.webp`;

export const GUIDES = {
  menu: {
    title: "主界面",
    en: "HELLO",
    who: KS,
    img: "/kanshan/greet.webp",
    steps: [
      { title: "我住在冰层底下", text: "从这儿去哪儿都行。选一块，点一下就进去。", kid: "从这儿去哪儿都行，点一下就进去。" },
      {
        at: ".mm-list",
        title: "五个地方",
        text: "冰屋是我家，你在那儿教我、陪我长大。\n远征是一站一站往外走，每站都有一件我想不通的事。\n冰窟是复习，我快忘的课会变成回声。\n雾海是拿英语单词当牌打的冒险。\n问题街是我出门散步，路上的小动物会举着知乎上的帖子。",
        kid: "冰屋是我家。远征去上课，冰窟帮我想起来，雾海玩单词牌，问题街出门散步。",
      },
    ],
  },
  igloo: {
    title: "冰屋",
    en: "HOME",
    who: KS,
    img: pose("point"),
    steps: [
      { at: ".ks-frame", title: "这是我", text: "我叫看山，很多东西还不懂。想跟我说什么，就在下面打字，或者按住麦克风说。点我一下，我说刚才在想什么；再点我头上那个泡泡，能看到我脑子里。", kid: "我叫看山，好多东西还不懂。跟我说说话吧。点我头上的泡泡，能看到我在想什么。" },
      { at: ".wallmap", title: "墙上的远征地图", text: "点它出门上课。每一站我都会先讲错一件事，你挑一张说法讲给我听。", kid: "点地图，我们出门上课。我会说错，你来教我。" },
      { at: ".mailbox", title: "信箱", text: "朋友们的信、你在知乎上问的问题有了回答，都会寄到这里。旗子竖起来就是有新信。", kid: "朋友们给我写信，都放在这里。" },
      { at: ".shelf", title: "冰架", text: "学会一课，冰架上就多一样我带回来的东西。点开是我的本子，记着你是怎么教我的。", kid: "学会一样，架子上就多一样东西。" },
      { title: "屋里别的东西也能点", text: "日历、沙漏、报纸、汤锅、钓鱼桶……第一次点开的时候，我再跟你说那是干什么的。", kid: "屋里的东西都能点一点，看看是什么。" },
    ],
  },
  street: {
    title: "问题街",
    en: "ZHIHU STREET",
    who: KS,
    img: pose("point"),
    steps: [
      { at: ".st-me", title: "我出门走走", text: "这条路一直往前，没有尽头。路上会碰到好多小动物，有的打个招呼就过去了。", kid: "我出门走走，路上会碰到好多小动物。" },
      { title: "它们举着的牌子", kidTitle: "打个招呼", text: "是知乎上真的帖子，写着是谁说的。我感兴趣的会停下来想一想。点牌子能细看，也能去知乎看原文。", kid: "它们会跟我打招呼，聊两句。" },
      { opt: true, at: ".st-pocket-btn", title: "口袋", text: "觉得有意思的放进口袋，以后还能翻出来。", kid: false },
    ],
  },
  brain: {
    title: "他脑子里",
    en: "MEMORY",
    who: KS,
    img: pose("think"),
    steps: [
      { at: ".br-node.self", title: "中间这个是我", text: "你教会我的课、会说的词、认识的人，都连在我身上。冰晶越白，我记得越牢；发灰了就是快忘了。", kid: "中间是我。你教我的东西，都连在我身上。" },
      { at: ".br-time", title: "从第一天看", text: "拖这条线，能看到我是怎么一天天记住这些的。第一天我只会一个字。", kid: "拖这条线，看我一天天记住了什么。" },
      { title: "点开一个看看", text: "每个点都能点开。不想让我记着的，可以让我忘掉。", kid: "点一个，看看是谁教我的。" },
    ],
  },
  teach: {
    title: "讲给他听",
    en: "TEACH",
    who: KS,
    img: pose("raise"),
    steps: [
      { at: ".tcs-bubble", title: "我先讲错", text: "我会先说我是怎么想的——一般是错的。你要做的，是让我听懂真正的原因。", kid: "我先说说我怎么想的，可能不对哦。" },
      { at: ".tcs-cards", title: "挑一张说法", text: "三张里只有一张讲得通。挑错了，我会说哪里说不通，那张就划掉。", kid: "挑一张卡，讲给我听。" },
      { opt: true, at: ".tc-hint-btn", title: "卡住了就要提示", text: "提示给你一个想的方向；再要一次，会帮你划掉一张错的。", kid: "不知道就点提示。" },
      { at: ".tc-own", title: "也可以用自己的话讲", text: "讲到点子上，我会记住你的原话，还多一颗冰晶。", kid: "也可以说你自己的话。" },
      { opt: true, at: ".tcs-lang", title: "换成英语或日语上", text: "右上角切到 EN 或「日」，说法卡和这一课的词就换成外语，点词能听发音。", kid: false },
    ],
  },
  expedition: {
    title: "远征",
    en: "MAP",
    who: KS,
    img: pose("point"),
    steps: [
      { at: ".xp-world", title: "远征地图", text: "从冰屋出发，冰湖、雪原、海边……一站一站往外走。拖着能看整条路。", kid: "我们一站一站往前走。" },
      { at: ".xp-node.current|.xp-node.active", title: "亮着的那一站", text: "点它，看这一站学什么，再出发。过了一站，下一站才会亮。", kid: "点亮着的那一站，出发！" },
      { at: ".xp-tracks", title: "四门课四条路", text: "物理、化学、生物、地理各走各的，在上面换。", kid: "这里换别的课。" },
      { opt: true, at: ".xp-node.camp", title: "路边的营地", text: "远方来的朋友住在这儿。去找他们，跟着学几句英语、日语。", kid: "远方来的朋友住在这儿，去找他们学说话。" },
    ],
  },
  camp: {
    title: "营地",
    en: "CAMP",
    who: KS,
    img: pose("think"),
    steps: [
      { title: "朋友的营地", text: "他们说的话我听不懂。你陪我一组一组学：先认词、再选、再拼一句话，每一步都能要提示。", kid: "朋友说的话我听不懂，你陪我一起学。" },
      { at: ".cp-decks", title: "一组一组来", text: "学会一组，词卡就收进冰屋的词卡盒。过几天我可能会忘，冰窟里会有回声。", kid: "学会了，词卡就收进冰屋。" },
    ],
  },
  cave: {
    title: "冰窟",
    en: "CAVE",
    who: KS,
    img: pose("think"),
    steps: [
      { title: "冰窟", text: "这里的回声，全是你教过我的东西。我快忘了的那一课，会先冒出来。", kid: "这里是我快忘了的东西，你帮我想起来。" },
      { at: ".cv-map", title: "每次进来路都不一样", text: "沿着路往下走，一格一个房间：有的要你帮我想起来，有的能歇一歇、捡到东西。", kid: "一格一格往下走。" },
      { at: ".cv-warm", title: "体温", text: "走起来以后上面有一排小火苗，是我的体温。想错了会掉，掉光就得回去。帮我想起来一次，就是复习了一次。", kid: "小火苗是我的体温，想错了会少一个。" },
    ],
  },
  fogsea: {
    title: "雾海",
    en: "FOG SEA",
    who: "Archie",
    img: "/visitors/archie_quiz.webp",
    steps: [
      { title: "雾海", text: "这里拿英语单词当牌打。一团一团的雾挡在海上，用词把它们打散，往深处开船。", kid: "这里拿英语单词当牌，把雾打散。" },
      { at: ".fg-study-btn", title: "先挑学什么", text: "学段和课题都能挑：初中、高中、四级、六级的词，或者某个语法点。出的牌、考的题都跟着变。", kid: "这里挑学哪些词。" },
      { at: ".fg-go", title: "出发", text: "一趟要过五片海。体温掉光就回来，学过的词还在。", kid: "准备好了就出发。" },
    ],
  },
  fogfight: {
    title: "雾海里打一架",
    en: "FIGHT",
    who: "Archie",
    img: "/visitors/archie_quiz.webp",
    steps: [
      { at: ".fg-hand .fg-card|.fg-hand", title: "手里的牌就是单词", text: "名词打雾；动词、形容词给下一个名词加效果。点一张就出，要选目标的再点一团雾。", kid: "点一张单词牌，打雾。" },
      { at: ".fg-energy", title: "热气", text: "每张牌左上角是要花的热气，一回合就这么多，用完就出不了了。", kid: "左上角的数字，是这张牌要花的热气。" },
      { at: ".fg-sent", title: "拼成一句话", text: "这回合出的词会排成一句。拼成完整的英语句子，回合结束时全场再挨一下。", kid: "出的词会排成一句话。" },
      { at: ".fg-foes", title: "看雾头上的牌子", text: "那是它下一回合要干什么。要咬你，就先出一张能挡的。", kid: "雾头上写着它下次要干什么。" },
      { at: ".fg-undo", title: "点错了能撤回", text: "这一回合出过的牌可以一张张撤回来。回合结束就不能撤了。", kid: "点错了，这里能拿回来。" },
      { at: ".fg-end", title: "结束回合", text: "出完了点这里，轮到雾。", kid: "出完了点这里。" },
    ],
  },
  mailbox: {
    title: "信箱",
    en: "MAIL",
    who: KS,
    img: "/kanshan/greet.webp",
    steps: [
      { at: ".mv-fan .envelope|.mv-fan", title: "信", text: "妈妈、北极熊、燕鸥小姐写来的信，还有知乎上的新回答，都在这儿。点一封拆开。", kid: "朋友们写来的信，点一封拆开。" },
      { opt: true, at: ".mv-asks", title: "沙漏边上记下的问题", text: "点一条，我先去知乎找找有没有人问过；没有的话，帮你理成一个提问，你去知乎问。", kid: false },
      { at: ".mv-send", title: "寄到知乎", text: "用知乎账号登录，你在知乎问的、写的会自己挂上来；有人回答、有人评论，就寄回这个信箱。", linked: "你在知乎问的、写的，我都挂在信箱上了。有人回答、有人评论，就寄回来。", kid: false },
    ],
  },
  notebook: {
    title: "本子",
    en: "NOTES",
    who: KS,
    img: pose("write"),
    steps: [
      { at: ".nb-book", title: "我的本子", text: "一页一课：你是怎么教我的，我记住了什么。", kid: "一页一课，记着你是怎么教我的。" },
      { title: "讲过的话能拿去知乎", kidTitle: "最后一页", text: "你用自己的话讲过的课，能理成一篇知乎回答的草稿，也能做成一张分享卡。最后一页是教过我的人，第一个永远是你。", kid: "最后一页是教过我的人，第一个是你。" },
    ],
  },
  lang: {
    title: "词卡盒",
    en: "CARDS",
    who: KS,
    img: pose("book"),
    steps: [{ at: ".lg-decks", title: "词卡盒", text: "朋友们教我的词都收在这儿，按谁教的排。点一张卡，翻过来念给你听。", kid: "朋友们教我的词都在这儿，点一张听一听。" }],
  },
  starmap: {
    title: "星图",
    en: "STARS",
    who: KS,
    img: pose("think"),
    steps: [
      { at: ".sm-sky", title: "每颗星是一个单元", text: "越往上学段越深，最上面是北极星。亮着的是学过的。", kid: "亮着的星星，是我们学过的。" },
      { at: ".sm-legend", title: "彩色的线", kidTitle: "点一颗星", text: "同一个道理在不同学段又学一遍，就用彩线串起来。点一颗星，看它讲什么。", kid: "点一颗星，看看它讲什么。" },
    ],
  },
  fishing: {
    title: "冰钓",
    en: "FISHING",
    who: KS,
    img: pose("bait"),
    steps: [
      { title: "冰钓", text: "放线，等鱼漂一沉，赶紧收。钓上来的是知乎上的真问题，照你喜欢的东西挑。", kid: "放线，鱼漂一沉就收！钓上来的是朋友们的漂流瓶。" },
      { at: ".fs-basket-btn", title: "鱼篓", text: "钓上来的都收在这儿，想看哪个回答就点进去。", kid: "钓上来的都在这儿。" },
    ],
  },
  soup: {
    title: "汤锅",
    en: "SOUP",
    who: "北极熊",
    img: "/expedition/bear.webp",
    steps: [
      { title: "北极熊的汤锅", text: "我讲一个怪故事，你只能问我「是」或「不是」，猜出到底发生了什么。", kid: "我讲一个怪故事，你问我「是」还是「不是」，猜猜发生了什么。" },
      { title: "汤底是真的", kidTitle: "一起猜", text: "每碗汤底都是一个真的科学现象，揭晓的时候告诉你出自知乎哪位答主。看山也会在旁边问，问得很笨。", kid: "猜不出来也没关系，看山也在一起猜。" },
    ],
  },
  mystery: {
    title: "极夜推理",
    en: "CASE",
    who: "北极熊",
    img: "/expedition/bear.webp",
    steps: [
      { at: ".my-story|.my-clues", title: "我的东西不见了", text: "经过和线索都写在这儿，先看一遍。", kid: "我的东西不见了，先看看发生了什么。" },
      { at: ".my-cast", title: "三个嫌疑人", text: "三位各说一段。拿走的那位，话里有一句违反科学常识。点「问 TA」能追问，句数有限。", kid: "三个朋友各说一段，有一个说的不对。" },
      { at: ".mystery .soup-acts", title: "想好了就指认", text: "点「我知道是谁了」，再点那句不对劲的话。卡住了可以听听看山怎么想。", kid: "知道是谁了，就点出来。" },
    ],
  },
  court: {
    title: "冰湖法庭",
    en: "COURT",
    who: KS,
    img: pose("raise"),
    steps: [
      { at: ".ct-cols", title: "冰湖法庭", text: "每周开一庭。Archie 和 Kon 各站一边，脚下是他们的论据，每条都写了出处。", kid: "Archie 和 Kon 吵起来了，各说各的道理。" },
      { at: ".ct-judge", title: "你来判", text: "选一方，写一句理由。木槌落下，我也说说我怎么想。", kid: "你觉得谁对？选一边。" },
    ],
  },
  museum: {
    title: "误会博物馆",
    en: "MUSEUM",
    who: KS,
    img: pose("shy"),
    steps: [
      { at: ".mu-plaque", title: "我弄错过的事", text: "这里摆的都是我以前的误会：我以为是什么，其实是什么。", kid: "这里是我以前弄错的事。" },
      { at: ".mu-rail", title: "一件一件看", text: "下面的编号条换展品，左右键也行。你帮我纠正过的，也会摆进来。", kid: "点下面的数字，换一件看。" },
    ],
  },
  hourglass: {
    title: "冰沙漏",
    en: "FOCUS",
    who: KS,
    img: pose("book"),
    steps: [
      { title: "冰沙漏", text: "想专心做点事的时候，就把它翻过来。漏的时候你回冰屋干别的也行，它照样漏。", kid: "要专心做事的时候，把沙漏翻过来。" },
      { at: ".hg-side", title: "选多长时间", text: "漏完了，我会问你这段时间想到什么问题，记下来以后能拿去知乎问。半路停下也没关系。", kid: "选多长时间，漏完了我叫你。" },
    ],
  },
  ledger: {
    title: "账本",
    en: "LEDGER",
    who: KS,
    img: pose("write"),
    steps: [
      { at: ".ld-add", title: "记一笔", text: "今天花了什么记在这儿，我来算一共多少——我可能会算错。", kid: "今天花了什么记在这儿，我来算。" },
      { at: ".ld-page", title: "抓我的错", text: "我算错了，你就点出来；没抓到，我过一会儿也会自己回头改。", kid: "我算错了，你就点出来。" },
    ],
  },
  paper: {
    title: "报纸",
    en: "NEWS",
    who: KS,
    img: pose("book"),
    steps: [
      { at: ".pp-stories", title: "今天的报纸", text: "三条都是知乎热榜上的真问题，下面是答主的回答节选，点进去看原文。", kid: "这是朋友们的小报，今天有三条。" },
      { at: ".pp-ks|.pp-bubble", title: "我把第一条读歪了", text: "从三个说法里挑出它真正在说什么，帮我读对。", kid: "我读错了一条，帮我读对。" },
    ],
  },
  calendar: {
    title: "日历",
    en: "DAYS",
    who: KS,
    img: "/kanshan/greet.webp",
    steps: [
      { at: ".cal-grid", title: "你来过的日子", text: "你来的那天，日历上就落一片雪花。", kid: "你来的那天，就落一片雪花。" },
      { at: ".cal-week", title: "这一周", text: "这周我学了什么、卡在哪儿、喜欢什么，都写在这一页，给大人看的。", kid: "这页是给爸爸妈妈看的。" },
    ],
  },
} satisfies Record<string, GuideDef>;

export type GuideId = keyof typeof GUIDES;
