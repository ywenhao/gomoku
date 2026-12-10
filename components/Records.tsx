import { Scroll, Text, View, computed, effect, signal, untracked } from "nsh";
import { MultiBoard } from "./MultiBoard";
import { replayMatch, createMatch, type ExtraKind } from "../lib/multigame";
import { GAMES, MODE_LABELS, gameName } from "../lib/catalog";
import { Board } from "./Board";
import { C, ConfirmButton, GameBadge, PressButton } from "./ui";
import { recordMoveCount, type StoredRecord } from "../lib/records";
import { boardFromMoves, type Difficulty, type GameKind } from "../lib/gomoku";
import { createGoBoard, goStars, goStateFromMoves } from "../lib/go";
import { formatStamp } from "../lib/score";

const LEVEL_NAME: Record<Difficulty, string> = {
  easy: "简单",
  normal: "普通",
  hard: "困难",
  hell: "地狱",
};

const MODE_NAME = {
  pve: MODE_LABELS.pve,
  pvp: "本地双人",
  aiai: MODE_LABELS.aiai,
} as const;

function modeLabel(record: StoredRecord): string {
  if (record.game === "checkers") {
    const players = record.checkerPlayers ?? 2;
    if (record.mode === "pvp") return `${players} 人轮流`;
    if (players > 2) return `${MODE_NAME[record.mode]} · ${players} 人`;
  }
  return MODE_NAME[record.mode];
}

function playerLabel(record: StoredRecord, player: number): string {
  if (record.game === "chess") return player === 1 ? "白棋" : "黑棋";
  if (record.game === "xiangqi") return player === 1 ? "红方" : "黑方";
  if (record.game === "connect6" || record.game === "gomoku" || record.game === "go")
    return player === 1 ? "黑棋" : "白棋";
  return `玩家${player}`;
}

function Header(props: {
  title: string;
  sub: string;
  back: string;
  testID: string;
  onBack: () => void;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 10,
        paddingTop: 12,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontSize: 22,
            fontWeight: "700",
            color: C.ink,
            letterSpacing: 1.5,
          }}
        >
          {props.title}
        </Text>
        <Text
          style={{
            fontSize: 10.5,
            fontWeight: "600",
            color: C.muted,
            letterSpacing: 1.2,
            marginTop: 3,
          }}
        >
          {props.sub}
        </Text>
      </View>
      <PressButton
        label={props.back}
        testID={props.testID}
        size="small"
        onPress={props.onBack}
      />
    </View>
  );
}

function RecordRow(props: { record: StoredRecord; onOpen: () => void }) {
  const go = computed(() => props.record.game === "go");
  const count = computed(() => recordMoveCount(props.record));
  return (
    <View
      role="button"
      testID={`record-open-${props.record.id}`}
      accessibilityLabel={props.record.name}
      onPress={props.onOpen}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 11,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 13,
        borderWidth: 1,
        borderColor: C.line,
        backgroundColor: C.panel,
      }}
      activeStyle={{ opacity: 0.7 }}
    >
      <GameBadge kind={props.record.game} size={34} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
          {props.record.name}
        </Text>
        <Text style={{ fontSize: 10.5, color: C.muted }}>
          {modeLabel(props.record)} · {LEVEL_NAME[props.record.level]} ·{" "}
          {go() ? `${props.record.goSize ?? 19} 路 · ` : ""}
          {count()} 手 · {formatStamp(props.record.savedAt)}
        </Text>
      </View>
      <Text style={{ fontSize: 11, color: C.muted }}>回放 ›</Text>
    </View>
  );
}

function RecordView(props: {
  record: StoredRecord;
  onBack: () => void;
  onDelete: () => void;
}) {
  const total = computed(() => recordMoveCount(props.record));
  const step = signal(recordMoveCount(props.record));
  const playing = signal(false);
  const boardSize = signal(0);
  const go = computed(() => props.record.game === "go");
  const hasActions = computed(() => !!props.record.actions);
  const size = computed(() => (props.record.goSize ?? 19) as 9 | 13 | 19);
  const checkerPlayers = computed(() => props.record.checkerPlayers ?? 2);

  let lastId = props.record.id;
  effect(() => {
    if (props.record.id === lastId) return;
    lastId = props.record.id;
    step.set(recordMoveCount(untracked(() => props.record)));
    playing.set(false);
  });

  const goView = computed(() => {
    const at = Math.max(0, Math.min(step(), total()));
    return (props.record.goMoves ?? []).slice(0, at);
  });
  const gomokuView = computed(() => {
    const at = Math.max(0, Math.min(step(), total()));
    return props.record.moves.slice(0, at);
  });

  const board = computed(() => {
    if (go()) {
      const state = goStateFromMoves(size(), goView());
      return state?.board ?? createGoBoard(size());
    }
    return boardFromMoves(gomokuView());
  });

  const last = computed(() => {
    if (go()) {
      const list = goView();
      const m = list[list.length - 1];
      return !m || m.pass ? -1 : m.y * size() + m.x;
    }
    const list = gomokuView();
    const m = list[list.length - 1];
    return m ? m.y * 15 + m.x : -1;
  });

  const actionMatch = computed(() => {
    if (!props.record.actions) return null;
    const at = Math.max(0, Math.min(step(), total()));
    return (
      replayMatch(
        props.record.game as ExtraKind,
        props.record.actions.slice(0, at),
        props.record.initialBoard,
        checkerPlayers(),
      ) ?? createMatch(props.record.game as ExtraKind, checkerPlayers())
    );
  });

  const next = computed(() => {
    if (props.record.actions) return actionMatch()?.state.turn ?? 1;
    const list = go() ? (props.record.goMoves ?? []) : props.record.moves;
    const at = Math.max(0, Math.min(step(), total()));
    if (at === 0) return 1;
    return (list[at - 1] as { p: 1 | 2 }).p === 1 ? 2 : 1;
  });

  effect(() => {
    if (!playing()) return;
    const timer = setInterval(() => {
      const at = untracked(() => step());
      const all = untracked(() => total());
      if (at >= all) {
        playing.set(false);
        return;
      }
      step.set(at + 1);
    }, 520);
    return () => clearInterval(timer);
  });

  function togglePlay() {
    if (playing()) {
      playing.set(false);
      return;
    }
    if (step() >= total()) step.set(0);
    playing.set(true);
  }

  const canReveal = computed(
    () =>
      props.record.game !== "junqi" ||
      props.record.mode === "aiai" ||
      props.record.result !== undefined,
  );

  const boardAspect = computed(() =>
    props.record.game === "junqi"
      ? 12 / 5
      : props.record.game === "xiangqi"
        ? 10 / 9
        : 1,
  );

  return (
    <View
      testID="record-view"
      style={{
        flex: 1,
        width: "100%",
        maxWidth: 580,
        paddingHorizontal: 14,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingTop: 10,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 9,
            flex: 1,
            minWidth: 0,
          }}
        >
          <GameBadge kind={props.record.game} size={32} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={{
                fontSize: 18,
                fontWeight: "700",
                color: C.ink,
                numberOfLines: 1,
              }}
            >
              {props.record.name}
            </Text>
            <Text
              style={{
                fontSize: 10.5,
                color: C.muted,
                marginTop: 2,
                numberOfLines: 1,
              }}
            >
              {modeLabel(props.record)} · {LEVEL_NAME[props.record.level]} ·{" "}
              {go() ? `${size()} 路 · ` : props.record.game === "gomoku" ? "15 路 · " : ""}
              {total()} 手{props.record.result ? ` · ${props.record.result}` : ""}
            </Text>
          </View>
        </View>
        <PressButton
          label="返回列表"
          testID="record-back"
          size="small"
          onPress={props.onBack}
        />
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          height: 22,
          marginTop: 8,
          marginBottom: 4,
        }}
      >
        <Text
          testID="record-step"
          style={{
            fontSize: 12.5,
            fontWeight: "600",
            color: playing() ? C.success : C.ink,
          }}
        >
          {playing()
            ? `自动回放中 · 第 ${step()} / ${total()} ${hasActions() ? "步" : "手"}`
            : step() === total()
              ? hasActions()
                ? `第 ${step()} / ${total()} 步 · 终局局面`
                : "终局局面"
              : hasActions()
                ? `第 ${step()} / ${total()} 步 · ${gameName(props.record.game)}`
                : `回看第 ${step()} / ${total()} 手`}
        </Text>
        <Text style={{ fontSize: 11, color: C.muted }}>
          {step() < total()
            ? `下一手：${playerLabel(props.record, next())}`
            : formatStamp(props.record.savedAt)}
        </Text>
      </View>

      <View
        style={{
          flex: 1,
          minHeight: 0,
          alignItems: "center",
          justifyContent: "center",
          paddingVertical: 4,
        }}
        onLayout={(e) => {
          const w = e.bounds.size.width;
          const h = e.bounds.size.height;
          const s = Math.max(
            0,
            Math.floor(Math.min(w, h / boardAspect(), 540)),
          );
          if (s !== boardSize()) boardSize.set(s);
        }}
      >
        <If
          when={canReveal()}
          else={
            <View
              style={{
                padding: 20,
                borderRadius: 14,
                backgroundColor: C.panel,
                borderWidth: 1,
                borderColor: C.line,
                alignItems: "center",
              }}
            >
              <Text
                testID="record-junqi-hidden"
                style={{ color: C.muted, fontSize: 13 }}
              >
                未结束的军棋棋谱暂不公开，避免泄露暗子。
              </Text>
            </View>
          }
        >
          <If when={boardSize() > 0}>
            <If
              when={hasActions()}
              else={
                <View style={{ width: boardSize(), height: boardSize() }}>
                  <Board
                    size={boardSize}
                    n={go() ? size() : 15}
                    stars={go() ? goStars(size()) : undefined}
                    board={board}
                    last={last}
                    winLine={() => []}
                    hover={() => -1}
                    canPlay={() => false}
                    turn={() => (next() === 2 ? 2 : 1)}
                    onPlay={() => {}}
                    setHover={() => {}}
                    clearHover={() => {}}
                  />
                </View>
              }
            >
              <MultiBoard
                match={() => actionMatch()!}
                size={boardSize}
                selected={() => -1}
                targets={() => []}
                onCell={() => {}}
                disabled
                reveal
              />
            </If>
          </If>
        </If>
      </View>

      <View style={{ flexDirection: "row", gap: 6, paddingBottom: 6 }}>
        <PressButton
          label="起点"
          testID="record-first"
          size="small"
          onPress={() => {
            playing.set(false);
            step.set(0);
          }}
          disabled={step() === 0}
          grow
        />
        <PressButton
          label="上一步"
          testID="record-prev"
          size="small"
          onPress={() => {
            playing.set(false);
            step.set(Math.max(0, step() - 1));
          }}
          disabled={step() === 0}
          grow
        />
        <PressButton
          label={playing() ? "暂停" : "播放"}
          testID="record-play"
          size="small"
          onPress={togglePlay}
          tone="primary"
          grow
        />
        <PressButton
          label="下一步"
          testID="record-next"
          size="small"
          onPress={() => {
            playing.set(false);
            step.set(Math.min(total(), step() + 1));
          }}
          disabled={step() >= total()}
          grow
        />
        <PressButton
          label="终点"
          testID="record-last"
          size="small"
          onPress={() => {
            playing.set(false);
            step.set(total());
          }}
          disabled={step() >= total()}
          grow
        />
      </View>

      <View style={{ paddingBottom: 10 }}>
        <ConfirmButton
          label="删除这份棋谱"
          confirmLabel="再点一次，确认删除"
          testID="record-delete"
          size="small"
          onConfirm={props.onDelete}
        />
      </View>
    </View>
  );
}

/** 棋谱库：手动保存的全部棋类整局棋，支持按棋种筛选、逐步或自动回放。 */
export function Records(props: {
  records: readonly StoredRecord[];
  onDelete: (id: string) => void;
  onBack: () => void;
  embedded?: boolean;
  onActiveChange?: (viewing: boolean) => void;
}) {
  const selectedId = signal<string | null>(null);
  const filter = signal<"all" | GameKind>("all");
  const selected = computed(
    () => props.records.find((r) => r.id === selectedId()) ?? null,
  );

  effect(() => {
    const viewing = selected() !== null;
    props.onActiveChange?.(viewing);
    return () => props.onActiveChange?.(false);
  });

  const presentKinds = computed(() => {
    const seen = new Set<GameKind>();
    for (const r of props.records) seen.add(r.game);
    return GAMES.filter((g) => seen.has(g.kind));
  });

  const filtered = computed(() => {
    const f = filter();
    if (f === "all") return props.records;
    return props.records.filter((r) => r.game === f);
  });

  return (
    <If
      when={selected()}
      else={
        <Scroll
          testID="records-screen"
          style={{ flex: 1, width: "100%" }}
          contentStyle={{
            flexGrow: 1,
            alignItems: "center",
            paddingHorizontal: 14,
            paddingTop: props.embedded ? 10 : 0,
            paddingBottom: 26,
          }}
        >
          <View style={{ width: "100%", maxWidth: 620, gap: 10 }}>
            <If when={!props.embedded}>
              <Header
                title="棋谱库"
                sub={`手动保存的整局棋 · ${props.records.length} 份`}
                back="返回"
                testID="records-back"
                onBack={props.onBack}
              />
            </If>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text style={{ fontSize: 12, color: C.muted }}>
                共 {props.records.length} 份手动保存的整局棋谱
              </Text>
              <Text style={{ fontSize: 10.5, color: C.muted }}>
                最多保留 60 份
              </Text>
            </View>

            <If when={presentKinds().length > 1}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <PressButton
                  label="全部"
                  testID="records-filter-all"
                  size="small"
                  tone={filter() === "all" ? "primary" : "subtle"}
                  onPress={() => filter.set("all")}
                />
                <Each of={presentKinds()} key={(g) => g.kind}>
                  {(g) => (
                    <PressButton
                      label={g().name}
                      testID={`records-filter-${g().kind}`}
                      size="small"
                      tone={filter() === g().kind ? "primary" : "subtle"}
                      onPress={() => filter.set(g().kind)}
                    />
                  )}
                </Each>
              </View>
            </If>

            <If
              when={filtered().length > 0}
              else={
                <View
                  style={{
                    paddingVertical: 40,
                    paddingHorizontal: 16,
                    alignItems: "center",
                    borderRadius: 15,
                    borderWidth: 1,
                    borderColor: C.line,
                    backgroundColor: C.panel,
                    gap: 6,
                  }}
                >
                  <Text
                    style={{ fontSize: 13.5, fontWeight: "600", color: C.ink }}
                  >
                    还没有保存的棋谱
                  </Text>
                  <Text
                    style={{
                      fontSize: 11.5,
                      color: C.muted,
                      textAlign: "center",
                      lineHeight: 18,
                    }}
                  >
                    对局中打开「菜单」或结算时点击「保存棋谱」，即可在这里随时逐步回放。
                  </Text>
                </View>
              }
            >
              <View style={{ gap: 7 }}>
                <Each of={filtered()} key={(r) => r.id}>
                  {(item) => (
                    <RecordRow
                      record={item()}
                      onOpen={() => selectedId.set(item().id)}
                    />
                  )}
                </Each>
              </View>
            </If>
          </View>
        </Scroll>
      }
    >
      {(current) => (
        <RecordView
          record={current()}
          onBack={() => selectedId.set(null)}
          onDelete={() => {
            props.onDelete(current().id);
            selectedId.set(null);
          }}
        />
      )}
    </If>
  );
}
