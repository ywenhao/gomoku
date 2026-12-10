import {
  GAMES,
  MODE_LABELS,
  gameMeta,
  gameName,
  isComplexGame,
  type GameFamily,
} from "../lib/catalog";
import {
  TIME_CONTROLS,
  findTimeControl,
  formatClock,
  sideOf,
  timeControlSummary,
  type TimeControl,
} from "../lib/clock";
import { savedMoveCount, type SavedGame } from "../lib/save";
import { Scroll, Text, View, computed, effect, signal, windowSize } from "nsh";
import {
  C,
  ConfirmButton,
  FAMILY_COLORS,
  GameBadge,
  PressButton,
  Segmented,
} from "./ui";
import { formatDuration, formatStamp, type GameRecord } from "../lib/score";
import type { Difficulty, GameKind, Mode } from "../lib/gomoku";
import type { GoSize } from "../lib/go";
import type { CheckerPlayers } from "../lib/race";
import type { StoredRecord } from "../lib/records";
import type { SoundName } from "../lib/sound";
import { PuzzlesHub } from "./PuzzlesHub";
import { LearnHub } from "./LearnHub";
import { Vault, type VaultTab } from "./Vault";

export type LobbyTab = "play" | "puzzles" | "learn" | "vault";

const MODES: readonly { key: Mode; label: string }[] = [
  { key: "pve", label: MODE_LABELS.pve },
  { key: "pvp", label: "双人" },
  { key: "aiai", label: MODE_LABELS.aiai },
];

const CHECKER_MODES: readonly { key: Mode; label: string }[] = [
  { key: "pve", label: MODE_LABELS.pve },
  { key: "pvp", label: "多人" },
  { key: "aiai", label: MODE_LABELS.aiai },
];

const CHECKER_PLAYER_OPTIONS: readonly { key: string; label: string }[] = [
  { key: "2", label: "2 人" },
  { key: "3", label: "3 人" },
  { key: "4", label: "4 人" },
  { key: "6", label: "6 人" },
];

const LEVELS: readonly { key: Difficulty; label: string }[] = [
  { key: "easy", label: "简单" },
  { key: "normal", label: "普通" },
  { key: "hard", label: "困难" },
  { key: "hell", label: "地狱" },
];

const LIMITS: readonly { key: string; label: string }[] = [
  { key: "on", label: "开" },
  { key: "off", label: "关" },
];

const SIZES: readonly { key: string; label: string }[] = [
  { key: "9", label: "9 路" },
  { key: "13", label: "13 路" },
  { key: "19", label: "19 路" },
];

const LEVEL_NAME: Record<Difficulty, string> = {
  easy: "简单",
  normal: "普通",
  hard: "困难",
  hell: "地狱",
};

const FAMILY_FILTERS: readonly { key: "all" | GameFamily; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "stone", label: FAMILY_COLORS.stone.label },
  { key: "chess", label: FAMILY_COLORS.chess.label },
  { key: "race", label: FAMILY_COLORS.race.label },
  { key: "war", label: FAMILY_COLORS.war.label },
];

const NAV_ITEMS: readonly {
  key: LobbyTab;
  glyph: string;
  label: string;
}[] = [
  { key: "play", glyph: "弈", label: "对弈" },
  { key: "puzzles", glyph: "残", label: "残局" },
  { key: "learn", glyph: "学", label: "学棋" },
  { key: "vault", glyph: "斋", label: "棋斋" },
];

function savedLabel(saved: SavedGame): string {
  const name = gameName(saved.kind);
  const checkers = saved.kind === "checkers";
  const checkerPlayers = saved.checkerPlayers ?? 2;
  const who =
    saved.mode === "pve"
      ? `对战 AI · ${LEVEL_NAME[saved.level]}`
      : saved.mode === "aiai"
        ? "AI 观战"
        : checkers
          ? `${checkerPlayers} 人轮流`
          : "本地双人";
  const size = saved.kind === "go" ? ` · ${saved.goSize ?? 19} 路` : "";
  const people = checkers ? ` · ${checkerPlayers} 人` : "";
  const clock = saved.limitOn
    ? saved.clock
      ? ` · 剩 ${formatClock(sideOf(saved.clock, saved.clock.turn), saved.clock.control)}`
      : ` · 剩 ${formatDuration(Math.max(3, Math.ceil(saved.leftMs / 1000)))}`
    : "";
  const count = savedMoveCount(saved);
  return `${name}${size}${people} · ${who} · ${count} 手${clock}`;
}

function TimeChoice(props: {
  control: TimeControl;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <View
      role="button"
      testID={`clock-${props.control.id}`}
      accessibilityLabel={props.control.label}
      accessibilityState={{ selected: props.selected }}
      accessibilityHint={timeControlSummary(props.control)}
      onPress={props.onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 9,
        paddingVertical: 9,
        paddingHorizontal: 11,
        borderRadius: 11,
        borderWidth: 1,
        borderColor: props.selected ? "#caa56d" : C.line,
        backgroundColor: props.selected ? C.panelActive : "#fffdfa",
      }}
      activeStyle={{ opacity: 0.72 }}
    >
      <View
        style={{
          width: 16,
          height: 16,
          borderRadius: 8,
          borderWidth: 1.5,
          borderColor: props.selected ? C.accent : C.muted,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <If when={props.selected}>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: C.accent,
            }}
          />
        </If>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: C.ink }}>
          {props.control.label}
        </Text>
        <Text style={{ fontSize: 10.5, lineHeight: 15, color: C.muted }}>
          {timeControlSummary(props.control)}
        </Text>
      </View>
      <If when={props.selected}>
        <Text style={{ color: C.accent, fontSize: 10, fontWeight: "700" }}>
          已选
        </Text>
      </If>
    </View>
  );
}

function KindCard(props: {
  kind: GameKind;
  selected: boolean;
  title: string;
  board: string;
  desc: string;
  onPress: () => void;
}) {
  return (
    <View
      role="button"
      testID={`seg-game-${props.kind}`}
      accessibilityLabel={props.title}
      accessibilityState={{ selected: props.selected }}
      onPress={props.onPress}
      style={{
        flexGrow: 1,
        flexBasis: "45%",
        minWidth: 132,
        paddingVertical: 10,
        paddingHorizontal: 11,
        borderRadius: 14,
        backgroundColor: props.selected ? C.panelActive : C.panel,
        borderWidth: props.selected ? 1.5 : 1,
        borderColor: props.selected ? C.accent : C.line,
        gap: 6,
        boxShadow: props.selected
          ? "0 3px 10px rgba(40,26,12,0.09)"
          : "0 1px 2px rgba(58,40,22,0.05)",
      }}
      activeStyle={{ opacity: 0.72 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <GameBadge kind={props.kind} size={30} selected={props.selected} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontSize: 14,
              fontWeight: "700",
              color: C.ink,
              letterSpacing: 0.5,
              numberOfLines: 1,
            }}
          >
            {props.title}
          </Text>
          <Text
            style={{
              fontSize: 9.5,
              fontWeight: "600",
              color: C.muted,
              numberOfLines: 1,
            }}
          >
            {props.board}
          </Text>
        </View>
      </View>
      <Text
        style={{
          fontSize: 10.5,
          lineHeight: 14,
          color: C.muted,
          numberOfLines: 1,
        }}
      >
        {props.desc}
      </Text>
    </View>
  );
}

function PlayLobby(props: {
  wide: boolean;
  saved: SavedGame | null;
  kind: GameKind;
  goSize: GoSize;
  checkerPlayers: CheckerPlayers;
  timeControl: string;
  mode: Mode;
  level: Difficulty;
  limitOn: boolean;
  onContinue: () => void;
  onNewGame: () => void;
  onAiai: () => void;
  onKind: (kind: GameKind) => void;
  onMode: (m: Mode) => void;
  onLevel: (l: Difficulty) => void;
  onLimit: (on: boolean) => void;
  onGoSize: (size: GoSize) => void;
  onCheckerPlayers: (players: CheckerPlayers) => void;
  onTimeControl: (id: string) => void;
  onHelp: () => void;
}) {
  const family = signal<"all" | GameFamily>("all");
  const filteredGames = computed(() => {
    const f = family();
    return f === "all" ? GAMES : GAMES.filter((g) => g.family === f);
  });

  const meta = computed(() => gameMeta(props.kind));
  const activeClock = computed(() =>
    findTimeControl(props.kind, props.timeControl),
  );

  const startSummary = computed(() => {
    const parts: string[] = [];
    if (props.kind === "go") parts.push(`${props.goSize} 路`);
    if (props.kind === "checkers") parts.push(`${props.checkerPlayers} 人`);
    if (props.mode === "aiai") {
      parts.push(`AI 观战 · ${LEVEL_NAME[props.level]}`);
    } else if (props.mode === "pve") {
      parts.push(`对战 AI · ${LEVEL_NAME[props.level]}`);
    } else {
      parts.push(
        props.kind === "checkers"
          ? `${props.checkerPlayers} 人轮流`
          : props.kind === "ludo"
            ? "四人轮流"
            : "本地双人",
      );
    }
    if (props.mode !== "aiai") {
      parts.push(
        props.limitOn
          ? isComplexGame(props.kind)
            ? activeClock().label
            : "每手 30 秒"
          : "不限时",
      );
    }
    return parts.join(" · ");
  });

  const gamePicker = () => (
    <View style={{ flex: 1, gap: 11, minWidth: 0 }}>
      {/* 继续未完成的对局 */}
      <If when={props.saved}>
        {(saved) => (
          <View
            testID="home-saved"
            style={{
              padding: 13,
              borderRadius: 16,
              backgroundColor: C.panelActive,
              borderWidth: 1,
              borderColor: "#d6b588",
              gap: 9,
              boxShadow: "0 4px 14px rgba(58,40,22,0.08)",
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <GameBadge kind={saved().kind} size={36} selected />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: "700",
                    color: C.accent,
                    letterSpacing: 1,
                  }}
                >
                  未完成的对局 · 保存于 {formatStamp(saved().savedAt)}
                </Text>
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: "600",
                    color: C.ink,
                    fontVariant: ["tabular-nums"],
                    numberOfLines: 2,
                  }}
                >
                  {savedLabel(saved())}
                </Text>
              </View>
            </View>
            <PressButton
              label="继续游戏"
              hint="恢复到上次离开的棋盘"
              tone="primary"
              testID="home-continue"
              onPress={props.onContinue}
            />
          </View>
        )}
      </If>

      {/* 棋种分类筛选 */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <Text
          style={{
            fontSize: 12,
            fontWeight: "700",
            color: C.muted,
            letterSpacing: 1.5,
          }}
        >
          选择棋类（{GAMES.length}）
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
          <Each of={FAMILY_FILTERS} key={(f) => f.key}>
            {(f) => (
              <View
                role="button"
                testID={`filter-${f().key}`}
                accessibilityLabel={f().label}
                accessibilityState={{ selected: family() === f().key }}
                onPress={() => family.set(f().key)}
                style={{
                  paddingVertical: 4,
                  paddingHorizontal: 9,
                  borderRadius: 9,
                  backgroundColor:
                    family() === f().key ? C.ink : "rgba(58,40,22,0.06)",
                }}
                activeStyle={{ opacity: 0.7 }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "600",
                    color: family() === f().key ? "#fdfaf3" : C.muted,
                  }}
                >
                  {f().label}
                </Text>
              </View>
            )}
          </Each>
        </View>
      </View>

      {/* 棋种卡片网格 */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 9 }}>
        <Each of={filteredGames()} key={(g) => g.kind}>
          {(g) => (
            <KindCard
              kind={g().kind}
              selected={props.kind === g().kind}
              title={g().name}
              board={g().board}
              desc={g().desc}
              onPress={() => props.onKind(g().kind)}
            />
          )}
        </Each>
      </View>
    </View>
  );

  const setupCard = () => (
    <View
      testID="setup-card"
      style={{
        width: props.wide ? 350 : "100%",
        backgroundColor: C.panel,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: C.line,
        padding: 16,
        gap: 13,
        boxShadow: "0 12px 32px rgba(40,26,12,0.10)",
      }}
    >
      {/* 当前所选棋类头 */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingBottom: 11,
          borderBottomWidth: 1,
          borderBottomColor: C.line,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            flex: 1,
            minWidth: 0,
          }}
        >
          <GameBadge kind={props.kind} size={36} selected />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={{
                fontSize: 17,
                fontWeight: "700",
                color: C.ink,
                numberOfLines: 1,
              }}
            >
              {meta().name}
            </Text>
            <Text
              style={{
                fontSize: 10.5,
                color: C.muted,
                marginTop: 1,
                numberOfLines: 1,
              }}
            >
              {meta().board} · {meta().players}
            </Text>
          </View>
        </View>
        <PressButton
          label="规则"
          testID="setup-help"
          size="small"
          tone="subtle"
          onPress={props.onHelp}
        />
      </View>

      {/* 配置区：先配置再开局 */}
      <View style={{ gap: 11 }}>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
            对战模式
          </Text>
          <Segmented
            value={() => props.mode}
            options={props.kind === "checkers" ? CHECKER_MODES : MODES}
            onChange={props.onMode}
            compact
          />
        </View>

        <If when={props.mode !== "pvp"}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
              {props.mode === "aiai" ? "AI 难度（双方）" : "AI 难度"}
            </Text>
            <Segmented
              value={() => props.level}
              options={LEVELS}
              onChange={props.onLevel}
              compact
            />
          </View>
        </If>

        <If when={props.kind === "go"}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View>
              <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
                棋盘路数
              </Text>
              <Text style={{ fontSize: 10, color: C.muted, marginTop: 1 }}>
                19 路标准盘，9 路适合入门
              </Text>
            </View>
            <Segmented
              value={() => String(props.goSize)}
              options={SIZES}
              onChange={(k) => props.onGoSize(Number(k) as GoSize)}
              compact
              idPrefix="go"
            />
          </View>
        </If>

        <If when={props.kind === "checkers"}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
              对局人数
            </Text>
            <Segmented
              value={() => String(props.checkerPlayers)}
              options={CHECKER_PLAYER_OPTIONS}
              onChange={(k) =>
                props.onCheckerPlayers(Number(k) as CheckerPlayers)
              }
              compact
              idPrefix="checker-players"
            />
          </View>
        </If>

        {/* AI 观战不计时，隐藏棋钟设置避免混淆 */}
        <If when={props.mode !== "aiai"}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
              {isComplexGame(props.kind) ? "比赛棋钟" : "每回合 30 秒"}
            </Text>
            <Segmented
              value={() => (props.limitOn ? "on" : "off")}
              options={LIMITS}
              onChange={(k) => props.onLimit(k === "on")}
              compact
            />
          </View>

          {/* 仅在复杂棋种且开启棋钟时展示时限预设 */}
          <If when={isComplexGame(props.kind) && props.limitOn}>
            <View testID="clock-presets" style={{ gap: 6 }}>
              <Text style={{ color: C.muted, fontSize: 11.5, fontWeight: "600" }}>
                时间规则
              </Text>
              <Each of={TIME_CONTROLS[props.kind]} key={(t) => t.id}>
                {(t) => (
                  <TimeChoice
                    control={t()}
                    selected={props.timeControl === t().id}
                    onPress={() => props.onTimeControl(t().id)}
                  />
                )}
              </Each>
            </View>
          </If>
        </If>
      </View>

      {/* 开始对局主操作（置于配置之后，符合自上而下阅读流） */}
      <View
        style={{
          gap: 8,
          paddingTop: 10,
          borderTopWidth: 1,
          borderTopColor: C.line,
        }}
      >
        <PressButton
          label={
            props.mode === "aiai"
              ? `开始 ${meta().name} AI 观战`
              : props.saved
                ? `开始新${meta().name}`
                : `开始${meta().name}`
          }
          subLabel={startSummary()}
          hint="按上方配置开始对局"
          tone="primary"
          size="large"
          testID="home-new"
          onPress={props.onNewGame}
        />
        <If when={props.mode !== "aiai"}>
          <PressButton
            label="AI 观战"
            subLabel="快速看 AI 对弈，不影响当前模式与存档"
            tone="subtle"
            testID="home-aiai"
            onPress={props.onAiai}
          />
        </If>
      </View>
    </View>
  );

  return (
    <Scroll
      testID="home-screen"
      style={{ flex: 1, width: "100%" }}
      contentStyle={{
        flexGrow: 1,
        alignItems: "center",
        paddingHorizontal: 14,
        paddingTop: 12,
        paddingBottom: 24,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: props.wide ? 920 : 540,
          flexDirection: props.wide ? "row" : "column",
          alignItems: props.wide ? "flex-start" : "stretch",
          gap: 14,
        }}
      >
        {gamePicker()}
        {setupCard()}
      </View>
    </Scroll>
  );
}

/**
 * 弈境大厅壳层：
 * - 宽屏（>=760）：左侧导航栏 + 右侧工作区（对弈双栏）
 * - 窄屏（<760）：顶部精简状态栏 + 内容区 + 底部四标签导航（对弈 / 残局 / 学棋 / 棋斋）
 * 进入残局解题、围棋单课或棋谱回放时自动收起移动端导航栏，给棋盘最大视野。
 */
export function Home(props: {
  tab: LobbyTab;
  vaultSub: VaultTab;
  onTab: (tab: LobbyTab, vaultSub?: VaultTab) => void;
  saved: SavedGame | null;
  kind: GameKind;
  goSize: GoSize;
  checkerPlayers: CheckerPlayers;
  timeControl: string;
  onTimeControl: (id: string) => void;
  mode: Mode;
  level: Difficulty;
  limitOn: boolean;
  soundOn: boolean;
  score: number;
  best: number;
  streak: number;
  win: number;
  loss: number;
  draw: number;
  history: readonly GameRecord[];
  records: readonly StoredRecord[];
  solvedPuzzles: readonly string[];
  completedLessons: readonly string[];
  onContinue: () => void;
  onNewGame: () => void;
  onAiai: () => void;
  onKind: (kind: GameKind) => void;
  onMode: (m: Mode) => void;
  onLevel: (l: Difficulty) => void;
  onLimit: (on: boolean) => void;
  onGoSize: (size: GoSize) => void;
  onCheckerPlayers: (players: CheckerPlayers) => void;
  onSound: () => void;
  onHelp: () => void;
  onExit: () => void;
  onSolvedPuzzle: (id: string) => void;
  onCompleteLesson: (id: string) => void;
  onDeleteRecord: (id: string) => void;
  onClearHistory: () => void;
  playSound: (name: SoundName) => void;
}) {
  const wide = computed(() => windowSize().width >= 760);
  const detailOpen = signal(false);

  // 切换一级标签时确保清除子页面沉浸标志
  effect(() => {
    props.tab;
    detailOpen.set(false);
  });

  function navBadge(key: LobbyTab): string | undefined {
    if (key === "vault" && props.records.length > 0)
      return `${props.records.length}`;
    if (key === "puzzles" && props.solvedPuzzles.length > 0)
      return `${props.solvedPuzzles.length}`;
    return undefined;
  }

  const content = () => (
    <View style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0 }}>
      <If when={props.tab === "play"}>
        <PlayLobby
          wide={wide()}
          saved={props.saved}
          kind={props.kind}
          goSize={props.goSize}
          checkerPlayers={props.checkerPlayers}
          timeControl={props.timeControl}
          mode={props.mode}
          level={props.level}
          limitOn={props.limitOn}
          onContinue={props.onContinue}
          onNewGame={props.onNewGame}
          onAiai={props.onAiai}
          onKind={props.onKind}
          onMode={props.onMode}
          onLevel={props.onLevel}
          onLimit={props.onLimit}
          onGoSize={props.onGoSize}
          onCheckerPlayers={props.onCheckerPlayers}
          onTimeControl={props.onTimeControl}
          onHelp={props.onHelp}
        />
      </If>

      <If when={props.tab === "puzzles"}>
        <PuzzlesHub
          initial={
            props.kind === "chess" || props.kind === "xiangqi"
              ? props.kind
              : "go"
          }
          solved={props.solvedPuzzles}
          onSolved={props.onSolvedPuzzle}
          playSound={props.playSound}
          onDetailChange={(busy) => detailOpen.set(busy)}
        />
      </If>

      <If when={props.tab === "learn"}>
        <LearnHub
          initial={props.kind}
          completed={props.completedLessons}
          onComplete={props.onCompleteLesson}
          onDetailChange={(busy) => detailOpen.set(busy)}
        />
      </If>

      <If when={props.tab === "vault"}>
        <Vault
          initialTab={props.vaultSub}
          records={props.records}
          onDeleteRecord={props.onDeleteRecord}
          score={props.score}
          best={props.best}
          streak={props.streak}
          win={props.win}
          loss={props.loss}
          draw={props.draw}
          history={props.history}
          soundOn={props.soundOn}
          onSound={props.onSound}
          onHelp={props.onHelp}
          onClearHistory={props.onClearHistory}
          onExit={props.onExit}
          onDetailChange={(busy) => detailOpen.set(busy)}
        />
      </If>
    </View>
  );

  return (
    <View testID="lobby-shell" style={{ flex: 1, width: "100%" }}>
      <If
        when={wide()}
        else={
          <View style={{ flex: 1, width: "100%" }}>
            {/* 窄屏顶部栏 */}
            <If when={!detailOpen()}>
              <View
                testID="lobby-topbar"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 14,
                  paddingVertical: 9,
                  backgroundColor: C.panel,
                  borderBottomWidth: 1,
                  borderBottomColor: C.line,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "baseline", gap: 7 }}>
                  <Text
                    style={{
                      fontSize: 20,
                      fontWeight: "700",
                      color: C.ink,
                      letterSpacing: 3,
                    }}
                  >
                    弈境
                  </Text>
                  <Text
                    style={{
                      fontSize: 9.5,
                      fontWeight: "600",
                      color: C.muted,
                      letterSpacing: 1,
                    }}
                  >
                    八种棋类
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    role="button"
                    testID="home-score-chip"
                    accessibilityLabel={`总分 ${props.score}`}
                    onPress={() => props.onTab("vault", "stats")}
                    style={{
                      paddingVertical: 5,
                      paddingHorizontal: 9,
                      borderRadius: 9,
                      backgroundColor: "rgba(58,40,22,0.06)",
                    }}
                    activeStyle={{ opacity: 0.65 }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "700",
                        color: C.ink,
                        fontVariant: ["tabular-nums"],
                      }}
                    >
                      {props.score} 分
                    </Text>
                  </View>
                  <PressButton
                    label={props.soundOn ? "音效开" : "静音"}
                    testID="home-sound"
                    size="small"
                    tone="subtle"
                    onPress={props.onSound}
                  />
                  <PressButton
                    label="帮助"
                    testID="home-help"
                    size="small"
                    tone="subtle"
                    onPress={props.onHelp}
                  />
                </View>
              </View>
            </If>

            {content()}

            {/* 窄屏底部四标签栏 */}
            <If when={!detailOpen()}>
              <View
                testID="lobby-bottom-nav"
                role="tablist"
                style={{
                  flexDirection: "row",
                  backgroundColor: C.panel,
                  borderTopWidth: 1,
                  borderTopColor: C.line,
                  paddingHorizontal: 8,
                  paddingTop: 6,
                  paddingBottom: 6,
                  gap: 4,
                }}
              >
                <Each of={NAV_ITEMS} key={(n) => n.key}>
                  {(item) => {
                    const active = computed(() => props.tab === item().key);
                    const badge = computed(() => navBadge(item().key));
                    return (
                      <View
                        role="tab"
                        testID={`nav-${item().key}`}
                        accessibilityLabel={item().label}
                        accessibilityState={{ selected: active() }}
                        onPress={() => props.onTab(item().key)}
                        style={{
                          flex: 1,
                          alignItems: "center",
                          justifyContent: "center",
                          paddingVertical: 6,
                          borderRadius: 11,
                          backgroundColor: active()
                            ? C.panelActive
                            : "transparent",
                          gap: 2,
                        }}
                        activeStyle={{ opacity: 0.7 }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13.5,
                              fontWeight: "700",
                              color: active() ? C.accent : C.muted,
                            }}
                          >
                            {item().glyph}
                          </Text>
                          <If when={badge()}>
                            <Text
                              style={{
                                fontSize: 9.5,
                                fontWeight: "700",
                                color: C.accent,
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              {badge()}
                            </Text>
                          </If>
                        </View>
                        <Text
                          style={{
                            fontSize: 10.5,
                            fontWeight: active() ? "700" : "500",
                            color: active() ? C.ink : C.muted,
                          }}
                        >
                          {item().label}
                        </Text>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </If>
          </View>
        }
      >
        {/* 宽屏左侧导航栏 + 右侧工作区 */}
        <View style={{ flex: 1, width: "100%", flexDirection: "row" }}>
          <View
            testID="lobby-rail"
            role="navigation"
            style={{
              width: 196,
              backgroundColor: C.panel,
              borderRightWidth: 1,
              borderRightColor: C.line,
              padding: 14,
              gap: 10,
            }}
          >
            <View style={{ paddingHorizontal: 4, paddingBottom: 8 }}>
              <Text
                style={{
                  fontSize: 26,
                  fontWeight: "700",
                  color: C.ink,
                  letterSpacing: 5,
                }}
              >
                弈境
              </Text>
              <Text
                style={{
                  fontSize: 9.5,
                  fontWeight: "600",
                  color: C.muted,
                  letterSpacing: 1.6,
                  marginTop: 2,
                }}
              >
                YI JING · 八种棋类
              </Text>
            </View>

            <View style={{ gap: 5 }}>
              <Each of={NAV_ITEMS} key={(n) => n.key}>
                {(item) => {
                  const active = computed(() => props.tab === item().key);
                  const badge = computed(() => navBadge(item().key));
                  return (
                    <View
                      role="tab"
                      testID={`nav-${item().key}`}
                      accessibilityLabel={item().label}
                      accessibilityState={{ selected: active() }}
                      onPress={() => props.onTab(item().key)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        paddingVertical: 10,
                        paddingHorizontal: 11,
                        borderRadius: 12,
                        backgroundColor: active() ? C.ink : "transparent",
                      }}
                      activeStyle={{ opacity: 0.72 }}
                    >
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 7,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: active()
                            ? "rgba(253,250,243,0.16)"
                            : "rgba(58,40,22,0.06)",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: "700",
                            color: active() ? "#fdfaf3" : C.ink,
                          }}
                        >
                          {item().glyph}
                        </Text>
                      </View>
                      <Text
                        style={{
                          flex: 1,
                          fontSize: 14,
                          fontWeight: active() ? "700" : "600",
                          color: active() ? "#fdfaf3" : C.ink,
                        }}
                      >
                        {item().label}
                      </Text>
                      <If when={badge()}>
                        <View
                          style={{
                            paddingHorizontal: 6,
                            paddingVertical: 1,
                            borderRadius: 8,
                            backgroundColor: active()
                              ? "rgba(253,250,243,0.2)"
                              : C.accentSoft,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: "700",
                              color: active() ? "#fdfaf3" : C.accent,
                            }}
                          >
                            {badge()}
                          </Text>
                        </View>
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>

            <View style={{ flex: 1 }} />

            <View
              role="button"
              testID="home-score-chip"
              accessibilityLabel={`总分 ${props.score}`}
              onPress={() => props.onTab("vault", "stats")}
              style={{
                padding: 10,
                borderRadius: 12,
                backgroundColor: "rgba(58,40,22,0.045)",
                gap: 2,
              }}
              activeStyle={{ opacity: 0.7 }}
            >
              <Text style={{ fontSize: 10.5, color: C.muted }}>我的战绩</Text>
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: "700",
                  color: C.accent,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {props.score} 分
              </Text>
              <Text
                style={{
                  fontSize: 10,
                  color: C.muted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {props.win} 胜 {props.loss} 负 {props.draw} 和
              </Text>
            </View>

            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", gap: 6 }}>
                <PressButton
                  label={props.soundOn ? "音效开" : "静音"}
                  testID="home-sound"
                  size="small"
                  tone="subtle"
                  grow
                  onPress={props.onSound}
                />
                <PressButton
                  label="帮助"
                  testID="home-help"
                  size="small"
                  tone="subtle"
                  grow
                  onPress={props.onHelp}
                />
              </View>
              <ConfirmButton
                label="退出游戏"
                confirmLabel="再点一次退出"
                testID="rail-exit"
                size="small"
                tone="subtle"
                onConfirm={props.onExit}
              />
            </View>
          </View>

          {content()}
        </View>
      </If>
    </View>
  );
}
