import { expect, open, test } from "nsh/test";
import { makeRecord } from "./lib/records";

const has = (app: Awaited<ReturnType<typeof open>>, text: string) =>
  app.texts().some((t) => t.includes(text));

test("宽屏桌面端显示左侧导航栏与双栏对弈工作区", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 1024,
    height: 768,
  });

  expect(app.shows("id:lobby-rail")).toBe(true);
  expect(app.shows("id:rail-exit")).toBe(true);
  expect(app.shows("id:lobby-bottom-nav")).toBe(false);
  expect(app.shows("id:lobby-topbar")).toBe(false);

  // 对弈双栏布局：右侧配置卡在棋类网格右侧并排展示
  const gameCard = app.layout("id:seg-game-gomoku");
  const setupCard = app.layout("id:setup-card");
  expect(gameCard).not.toBeNull();
  expect(setupCard).not.toBeNull();
  expect(setupCard!.x > gameCard!.x + gameCard!.width - 2).toBe(true);

  // 左侧导航栏自由切换四个主模块
  await app.press("id:nav-puzzles");
  await app.waitFor("id:puzzles-hub");
  await app.press("id:nav-learn");
  await app.waitFor("id:learn-hub");
  await app.press("id:nav-vault");
  await app.waitFor("id:vault-hub");
  await app.press("id:nav-play");
  await app.waitFor("id:home-screen");
});

test("棋种分类筛选与配置卡片动态同步棋种徽章", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 390,
    height: 844,
  });

  await app.press("id:filter-chess");
  expect(app.shows("id:seg-game-chess")).toBe(true);
  expect(app.shows("id:seg-game-xiangqi")).toBe(true);
  expect(app.shows("id:seg-game-gomoku")).toBe(false);
  expect(app.shows("id:seg-game-junqi")).toBe(false);

  // 选中中国象棋后，配置卡实时更新标题与徽章
  await app.press("id:seg-game-xiangqi");
  expect(has(app, "开始中国象棋")).toBe(true);
  expect(has(app, "9 × 10 · 1–2 人")).toBe(true);

  await app.press("id:filter-all");
  expect(app.shows("id:seg-game-gomoku")).toBe(true);
  expect(app.shows("id:seg-game-junqi")).toBe(true);
});

test("时间规则预设仅在复杂棋种开启棋钟且非观战时展示", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 390,
    height: 844,
  });

  // 默认五子棋不显示复杂棋钟预设
  expect(app.shows("id:clock-presets")).toBe(false);

  // 切到国际象棋：默认开启棋钟 -> 显示预设
  await app.press("id:seg-game-chess");
  expect(app.shows("id:clock-presets")).toBe(true);

  // 关闭比赛棋钟 -> 预设折叠隐藏
  await app.press("id:seg-off");
  expect(app.shows("id:clock-presets")).toBe(false);

  // 重新开启 -> 恢复显示
  await app.press("id:seg-on");
  expect(app.shows("id:clock-presets")).toBe(true);

  // 切到 AI 观战模式 -> 隐藏棋钟与预设
  await app.press("id:seg-aiai");
  expect(app.shows("id:clock-presets")).toBe(false);
  expect(app.shows("id:seg-on")).toBe(false);
});

test("快捷「AI 观战」不覆盖大厅保存的对战模式偏好", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 390,
    height: 844,
  });

  // 偏好保持默认的「对战 AI」
  await app.press("id:home-aiai");
  await app.waitFor("id:aiai-pause");
  expect(has(app, "AI 观战")).toBe(true);

  // 返回大厅后，配置卡仍是「对战 AI」，而非被改写成「AI 观战」
  await app.press("id:game-back");
  await app.waitFor("id:home-screen");
  expect(app.shows("id:home-aiai")).toBe(true);
  expect(has(app, "开始五子棋")).toBe(true);
  const meta = JSON.parse(app.storage()["gomoku.v2"]);
  expect(meta.mode).toBe("pve");
});

test("统一对局菜单与顶部栏：围棋显示比赛棋钟，象棋菜单支持即时切难度与静音", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 390,
    height: 844,
  });

  // 围棋菜单：准确显示「比赛棋钟」而不是「限时落子 30 秒」
  await app.press("id:seg-game-go");
  await app.press("id:go-9");
  await app.press("id:home-new");
  await app.waitFor("id:go-pass");
  await app.press("id:open-menu");
  await app.waitFor("id:menu-panel");
  expect(has(app, "比赛棋钟")).toBe(true);
  expect(has(app, "限时落子 30 秒")).toBe(false);
  await app.press("id:menu-home");
  await app.waitFor("id:home-screen");

  // 国际象棋菜单：共用统一 MenuPanel，可即时切地狱难度、静音、打开帮助并重开
  await app.press("id:seg-game-chess");
  await app.press("id:home-new");
  await app.waitFor("id:chess-screen");
  await app.press("id:extra-menu");
  await app.waitFor("id:menu-panel");
  await app.press("id:seg-hell");
  await app.press("id:menu-sound");
  expect(app.shows("id:menu-help")).toBe(true);
  expect(app.shows("id:menu-exit")).toBe(true);
  await app.press("id:menu-resume");
  await app.waitUntil(() => !app.shows("id:menu-panel"));
  expect(has(app, "对战 AI · 地狱")).toBe(true);

  // 验证静音同步落盘
  const meta = JSON.parse(app.storage()["gomoku.v2"]);
  expect(meta.level).toBe("hell");
  expect(meta.soundOn).toBe(false);
});

test("帮助弹窗固定顶部八棋种标签，滚动后仍可直接切换棋种", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 390,
    height: 844,
  });

  await app.press("id:home-help");
  await app.waitFor("id:help-panel");
  await app.scroll("id:help-scroll", 600);
  expect(app.shows("id:help-tab-xiangqi")).toBe(true);
  await app.press("id:help-tab-xiangqi");
  await app.waitUntil(() => has(app, "中国象棋 · 规则与教学"));
  await app.press("id:help-close");
  await app.waitUntil(() => !app.shows("id:help-panel"));
});

test("学棋中心整合八棋种与围棋路线，进入单课自动收起底部导航", async () => {
  const app = await open("./App.tsx", {
    storage: {},
    clock: {},
    width: 390,
    height: 844,
  });

  await app.press("id:nav-learn");
  await app.waitFor("id:learn-hub");
  await app.press("id:academy-go");
  await app.waitFor("id:learn-screen");
  // 围棋支持在进阶路线与入门测验间切换
  await app.press("id:learn-go-mode-intro");
  await app.waitFor("id:academy-screen");
  await app.press("id:learn-go-mode-tracks");
  await app.waitFor("id:learn-screen");

  await app.press("id:learn-lesson-b1");
  await app.waitFor("id:learn-lesson-view");
  expect(app.shows("id:lobby-bottom-nav")).toBe(false);
  await app.press("id:learn-lesson-back");
  await app.waitFor("id:learn-screen");
  expect(app.shows("id:lobby-bottom-nav")).toBe(true);
});

test("棋斋整合战绩统计与多棋种棋谱筛选，点积分徽章直达战绩页", async () => {
  const goRec = makeRecord({
    game: "go",
    mode: "pvp",
    level: "normal",
    goSize: 9,
    goMoves: [{ x: 4, y: 4, p: 1, pass: false }],
    savedAt: 1000,
  });
  const chessRec = makeRecord({
    game: "chess",
    mode: "pvp",
    level: "normal",
    actions: [{ from: 52, to: 36 }],
    savedAt: 2000,
  });

  const app = await open("./App.tsx", {
    storage: { "gomoku.records.v1": JSON.stringify([chessRec, goRec]) },
    clock: {},
    width: 390,
    height: 844,
  });

  // 顶部积分徽章直接跳转到棋斋的战绩与设置页
  await app.press("id:home-score-chip");
  await app.waitFor("id:vault-stats-screen");
  expect(app.shows("id:clear-history")).toBe(true);
  expect(app.shows("id:home-exit")).toBe(true);

  // 切到棋谱库并使用棋种筛选
  await app.press("id:vault-tab-records");
  await app.waitFor("id:records-screen");
  expect(app.shows(`id:record-open-${goRec.id}`)).toBe(true);
  expect(app.shows(`id:record-open-${chessRec.id}`)).toBe(true);

  await app.press("id:records-filter-go");
  expect(app.shows(`id:record-open-${goRec.id}`)).toBe(true);
  expect(app.shows(`id:record-open-${chessRec.id}`)).toBe(false);

  await app.press("id:records-filter-all");
  expect(app.shows(`id:record-open-${chessRec.id}`)).toBe(true);
});
