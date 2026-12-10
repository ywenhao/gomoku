import {
  Text,
  View,
  signal,
  computed,
  effect,
  untracked,
  batch,
} from "nsh";
import { C, ConfirmButton, GameHeader, PressButton } from "./ui";
import { MenuPanel } from "./Menu";
import { MultiBoard, PLAYER_COLORS } from "./MultiBoard";
import { GuideStrip } from "./Guide";
import { gameMeta, isComplexGame } from "../lib/catalog";
import {
  createMatch,
  applyAction,
  matchAi,
  replayMatch,
  completesTurn,
  clockSlotForMatch,
  type Match,
  type Action,
  type ExtraKind,
} from "../lib/multigame";
import {
  royalLegalMoves,
  inCheck,
  drawClaim,
  timeoutRoyal,
  type RoyalState,
} from "../lib/royal";
import {
  checkerMoves,
  ludoLegal,
  type CheckerPlayers,
} from "../lib/race";
import { c6LegalMoves } from "../lib/connect6";
import { junqiMoves, validDeployment } from "../lib/junqi";
import {
  createClock,
  restoreClock,
  tickClock,
  clockAfterMove,
  clockAfterUndo,
  formatClock,
  clockUrgent,
  remainingMs,
  sideOf,
  type MatchClock,
} from "../lib/clock";
import type { SavedGame } from "../lib/save";
import type { Difficulty, Mode, Player } from "../lib/gomoku";
import type { SoundName } from "../lib/sound";
import type { RecordInput } from "../lib/records";
import type { GoFinish } from "./GoGame";
import { outcomeForWinner } from "../lib/score";
import { findTimeControl } from "../lib/clock";

const LEVEL_NAME: Record<Difficulty, string> = {
  easy: "简单",
  normal: "普通",
  hard: "困难",
  hell: "地狱",
};

export function MultiGame(props: {
  kind: ExtraKind;
  initial: SavedGame | null;
  mode: Mode;
  level: Difficulty;
  limitOn: boolean;
  timeControl: string;
  checkerPlayers: CheckerPlayers;
  soundOn: boolean;
  helpOpen: boolean;
  score: number;
  best: number;
  win: number;
  loss: number;
  draw: number;
  onLevel: (l: Difficulty) => void;
  onSound: () => void;
  onHome: () => void;
  onHelp: () => void;
  onExit: () => void;
  onSnapshot: (s: SavedGame | null) => void;
  onFinish: (s: GoFinish) => void;
  onRecord: (s: RecordInput) => void;
  playSound: (name: SoundName) => void;
}) {
  const initial = props.initial?.kind === props.kind ? props.initial : null;
  const players: CheckerPlayers =
    initial?.checkerPlayers ?? props.checkerPlayers;
  const restored = initial?.actions
    ? replayMatch(props.kind, initial.actions, initial.initialBoard, players)
    : null;
  const initialBoard = signal(restored ? initial?.initialBoard : undefined);
  const match = signal<Match>(restored ?? createMatch(props.kind, players));
  const level = signal<Difficulty>(initial?.level ?? props.level);
  const thinking = signal(false);
  const actions = signal<Action[]>(
      restored && initial?.actions ? initial.actions : [],
    ),
    selected = signal(-1),
    notice = signal("");
  const paused = signal(false),
    menu = signal(false),
    review = signal<number | null>(null),
    replaying = signal(false),
    size = signal(0);
  const setup = signal(
      props.kind === "junqi" && props.mode !== "aiai" && !restored ? 1 : 0,
    ),
    handoff = signal(
      !!restored && props.kind === "junqi" && props.mode === "pvp",
    ),
    drawOffer = signal(false);
  const started = signal(initial?.startedAt ?? Date.now()),
    undos = signal(initial?.undos ?? 0),
    timeouts = signal(initial?.timeouts ?? 0);
  const control = findTimeControl(
    props.kind,
    initial?.timeControl ?? props.timeControl,
  );
  const clock = signal(
    restoreClock(
      props.kind,
      initial?.clock,
      clockSlotForMatch(match()),
    ) ?? createClock(control, clockSlotForMatch(match())),
  );
  const view = computed(() =>
    review() === null
      ? match()
      : (replayMatch(
          props.kind,
          actions().slice(0, review()!),
          initialBoard(),
          players,
        ) ?? match()),
  );
  const turn = computed(() => match().state.turn),
    blocked = computed(
      () =>
        !!match().state.result ||
        setup() > 0 ||
        handoff() ||
        paused() ||
        menu() ||
        props.helpOpen ||
        review() !== null ||
        (match().state as RoyalState).adjudication === true,
    );
  const human = computed(
    () =>
      !blocked() &&
      (props.mode === "pvp" || (props.mode === "pve" && turn() === 1)),
  );
  const targets = computed(() => {
    const m = view(),
      from = selected();
    if (from < 0) return [];
    if (m.kind === "chess" || m.kind === "xiangqi")
      return royalLegalMoves(m.state)
        .filter((x) => x.from === from)
        .map((x) => x.to);
    if (m.kind === "checkers") return checkerMoves(m.state, from);
    if (m.kind === "junqi") return junqiMoves(m.state, from);
    if (m.kind === "connect6") return c6LegalMoves(m.state, from);
    return [];
  });
  const promotion = signal<{ from: number; to: number } | null>(null);
  function snapshot(): SavedGame | null {
    if (props.mode === "aiai" || match().state.result || setup()) return null;
    return {
      kind: props.kind,
      moves: [],
      actions: actions(),
      initialBoard: initialBoard(),
      checkerPlayers: props.kind === "checkers" ? players : undefined,
      mode: props.mode,
      level: level(),
      limitOn: props.limitOn,
      leftMs: remainingMs(sideOf(clock(), clock().turn)),
      clock: clock(),
      timeControl: control.id,
      undos: undos(),
      timeouts: timeouts(),
      startedAt: started(),
      savedAt: Date.now(),
    };
  }
  function finish(winner: number, reason: string) {
    if (match().state.result) return;
    const m = match();
    match.set({
      ...m,
      state: { ...m.state, result: { winner, reason } },
    } as Match);
  }
  function followingPlayer(player = turn()): number {
    if (props.kind === "checkers")
      return player === players ? 1 : player + 1;
    if (props.kind === "ludo") return (player % 4) + 1;
    return player === 1 ? 2 : 1;
  }
  function actionSound(before: Match, next: Match, a: Action): SoundName {
    if (a.roll) return "roll";
    if (next.kind === "connect6") {
      const captured =
        next.state.moves[next.state.moves.length - 1]?.captured?.length ?? 0;
      return captured ? "capture" : "place";
    }
    if (next.kind === "junqi") {
      const to = a.to ?? -1;
      return before.kind === "junqi" && before.state.board[to]
        ? "capture"
        : "place";
    }
    if (
      (next.kind === "chess" && before.kind === "chess") ||
      (next.kind === "xiangqi" && before.kind === "xiangqi")
    ) {
      const beforeCount = before.state.board.filter(Boolean).length;
      const afterCount = next.state.board.filter(Boolean).length;
      return afterCount < beforeCount ? "capture" : "place";
    }
    if (next.kind === "ludo" && before.kind === "ludo") {
      const enemies = (m: Extract<Match, { kind: "ludo" }>, mover: number) =>
        m.state.planes.reduce(
          (n, row, p) =>
            n + (p + 1 === mover ? 0 : row.filter((step) => step >= 0).length),
          0,
        );
      return enemies(next, before.state.turn) < enemies(before, before.state.turn)
        ? "capture"
        : "place";
    }
    if (next.kind === "checkers" && before.kind === "checkers") {
      const beforeCount = before.state.board.filter(Boolean).length;
      const afterCount = next.state.board.filter(Boolean).length;
      return afterCount < beforeCount ? "capture" : "place";
    }
    return "place";
  }
  function syncTime(now = Date.now()): boolean {
    if (!props.limitOn || props.mode === "aiai") return true;
    const r = tickClock(clock(), now);
    clock.set(r.clock);
    if (r.timeout !== null && isComplexGame(props.kind)) {
      const m = match(),
        loss = turn() as Player;
      const res =
        m.kind === "chess" || m.kind === "xiangqi"
          ? timeoutRoyal(m.state, loss)
          : { winner: followingPlayer(loss), reason: "超时判负" };
      props.playSound("timeout");
      timeouts.update((n) => n + 1);
      finish(res.winner, res.reason);
      return false;
    }
    return true;
  }
  function commit(a: Action) {
    const now = Date.now();
    if (match().state.result || !syncTime(now)) return;
    const before = match(),
      next = applyAction(before, a);
    if (!next) return;
    const endedTurn = completesTurn(before, next, a);
    let nextClock = clock();
    if (props.limitOn && props.mode !== "aiai") {
      if (control.kind === "per-move" && endedTurn)
        nextClock = {
          ...createClock(control, clockSlotForMatch(next), now),
          moveNo: nextClock.moveNo + 1,
        };
      else if (endedTurn)
        nextClock = clockAfterMove(
          nextClock,
          clockSlotForMatch(before),
          now,
        ).clock;
    } else {
      nextClock = {
        ...nextClock,
        turn: clockSlotForMatch(next),
        moveNo: nextClock.moveNo + (endedTurn ? 1 : 0),
        lastAt: now,
      };
    }
    batch(() => {
      clock.set(nextClock);
      match.set(next);
      actions.update((xs) => xs.concat([a]));
      selected.set(-1);
      promotion.set(null);
      drawOffer.set(false);
      if (
        next.kind === "junqi" &&
        before.kind === "junqi" &&
        a.from !== undefined &&
        a.to !== undefined &&
        before.state.board[a.to]
      )
        notice.set(
          !next.state.board[a.to]
            ? "战斗：双方同归于尽"
            : next.state.board[a.to] === before.state.board[a.from]
              ? "战斗：进攻方获胜"
              : "战斗：防守方获胜",
        );
      if (props.kind === "junqi" && props.mode === "pvp" && !next.state.result)
        handoff.set(true);
    });
    props.playSound(actionSound(before, next, a));
    if (
      (next.kind === "xiangqi" || next.kind === "chess") &&
      !next.state.result &&
      inCheck(next.state)
    ) {
      notice.set(
        next.kind === "xiangqi" ? "将军！请应将" : "将军 · 国王正在受攻击",
      );
      if (next.kind === "xiangqi") props.playSound("check");
    }
  }
  function onCell(i: number) {
    if (props.helpOpen || menu() || handoff()) return;
    if (setup()) {
      const m = match();
      if (m.kind !== "junqi") return;
      const p = setup(),
        v = m.state.board[i];
      if (!v || (v > 0 ? 1 : 2) !== p) return;
      if (selected() < 0) {
        selected.set(i);
        props.playSound("select");
        return;
      }
      const board = m.state.board.slice();
      [board[i], board[selected()]] = [board[selected()], board[i]];
      if (validDeployment(board, p as Player)) {
        match.set({ ...m, state: { ...m.state, board } });
        notice.set("布阵已调整");
        props.playSound("select");
      } else
        notice.set("非法布阵：军旗须在大本营，地雷在后两排，炸弹不得在前排");
      selected.set(-1);
      return;
    }
    if (!human()) return;
    const m = match();
    if (m.kind === "ludo") return;
    const v = m.state.board[i],
      p =
        m.kind === "checkers" || m.kind === "connect6"
          ? v
          : v > 0
            ? 1
            : v < 0
              ? 2
              : 0;
    if (p === turn()) {
      selected.set(selected() === i ? -1 : i);
      props.playSound("select");
      return;
    }
    if (!targets().includes(i)) {
      notice.set("请选择高亮的合法落点");
      return;
    }
    if (
      m.kind === "chess" &&
      royalLegalMoves(m.state).some(
        (x) => x.from === selected() && x.to === i && x.promotion,
      )
    )
      promotion.set({ from: selected(), to: i });
    else commit({ from: selected(), to: i });
  }
  function undo() {
    if (
      match().state.result ||
      !actions().length ||
      setup() ||
      props.kind === "junqi" ||
      props.mode === "aiai"
    )
      return;
    const now = Date.now();
    if (props.limitOn && !blocked() && !syncTime(now)) return;
    if (
      props.limitOn &&
      control.kind === "per-move" &&
      remainingMs(sideOf(clock(), clock().turn)) <= 0
    )
      return;
    let n = actions().length - 1;
    if (props.mode === "pve")
      while (
        n > 0 &&
        replayMatch(
          props.kind,
          actions().slice(0, n),
          initialBoard(),
          players,
        )?.state.turn !== 1
      )
        n--;
    const a = actions().slice(0, n),
      m = replayMatch(props.kind, a, initialBoard(), players);
    if (!m) return;
    const movers: Player[] = [];
    let cursor = m;
    for (const action of actions().slice(n)) {
      const next = applyAction(cursor, action);
      if (!next) return;
      if (completesTurn(cursor, next, action))
        movers.push(clockSlotForMatch(cursor));
      cursor = next;
    }
    const rewound = props.limitOn
      ? clockAfterUndo(
          clock(),
          movers,
          clockSlotForMatch(m),
          now,
          !blocked(),
        )
      : {
          clock: {
            ...clock(),
            turn: clockSlotForMatch(m),
            moveNo: Math.max(0, clock().moveNo - movers.length),
            lastAt: now,
          },
          timeout: null,
        };
    batch(() => {
      match.set(m);
      actions.set(a);
      selected.set(-1);
      undos.update((v) => v + 1);
      clock.set(rewound.clock);
    });
    props.playSound("undo");
    if (rewound.timeout !== null) {
      const result =
        m.kind === "chess" || m.kind === "xiangqi"
          ? timeoutRoyal(m.state, rewound.timeout)
          : {
              winner: followingPlayer(m.state.turn),
              reason: "超时判负",
            };
      finish(result.winner, result.reason);
    } else notice.set("已悔棋，撤回加秒与阶段加时，不返还已用时间");
  }
  function record() {
    const r = match().state.result;
    if (props.kind === "junqi" && props.mode !== "aiai" && !r) {
      notice.set("暗棋对局结束后才能保存公开棋谱");
      return;
    }
    props.onRecord({
      game: props.kind,
      mode: props.mode,
      level: level(),
      actions: actions(),
      initialBoard: initialBoard(),
      checkerPlayers: props.kind === "checkers" ? players : undefined,
      result: r
        ? `${r.winner ? `玩家${r.winner}胜` : "和棋"} · ${r.reason}`
        : undefined,
    });
    notice.set("棋谱已保存");
  }
  let settled = false;
  effect(() => {
    const r = match().state.result;
    if (!r || settled) return;
    settled = true;
    const reason = r.reason;
    props.onSnapshot(null);
    props.playSound(
      r.winner === 0
        ? "draw"
        : props.mode === "pve" && r.winner !== 1
          ? "loss"
          : "win",
    );
    props.onFinish({
      result: `${r.winner ? `玩家${r.winner}胜` : "和棋"} · ${reason}`,
      outcome: outcomeForWinner(r.winner),
      moves: actions().length,
      undos: undos(),
      timeouts: timeouts(),
      seconds: Math.max(1, Math.round((Date.now() - started()) / 1000)),
    });
  });
  effect(() => {
    actions();
    setup();
    initialBoard();
    match();
    if (props.mode !== "aiai") untracked(() => props.onSnapshot(snapshot()));
  });
  function changeLevel(next: Difficulty) {
    if (level() === next) return;
    level.set(next);
    props.onLevel(next);
    notice.set(`难度：${LEVEL_NAME[next]}`);
  }
  function restartMatch() {
    settled = false;
    batch(() => {
      const nextMatch = createMatch(props.kind, players);
      match.set(nextMatch);
      actions.set([]);
      initialBoard.set(undefined);
      clock.set(createClock(control, clockSlotForMatch(nextMatch)));
      review.set(null);
      replaying.set(false);
      setup.set(props.kind === "junqi" && props.mode !== "aiai" ? 1 : 0);
      handoff.set(false);
      selected.set(-1);
      menu.set(false);
      paused.set(false);
      thinking.set(false);
      promotion.set(null);
      notice.set("");
      drawOffer.set(false);
      undos.set(0);
      timeouts.set(0);
      started.set(Date.now());
    });
  }
  effect(() => {
    if (!blocked() && props.mode !== "pvp") {
      if (props.mode === "pve" && turn() === 1) {
        thinking.set(false);
        return;
      }
      thinking.set(true);
      const captured = match();
      const lv = level();
      const timer = setTimeout(
        () => {
          if (untracked(() => match()) !== captured || untracked(blocked)) {
            thinking.set(false);
            return;
          }
          let a: Action | null = null;
          try {
            a = matchAi(captured, lv);
          } catch {
            a = matchAi(captured, "easy");
          }
          thinking.set(false);
          if (a) untracked(() => commit(a));
          else notice.set("当前无合法着");
        },
        props.mode === "aiai" ? 850 : 120,
      );
      return () => {
        clearTimeout(timer);
        thinking.set(false);
      };
    }
    thinking.set(false);
  });
  effect(() => {
    const stop = blocked() || !props.limitOn || props.mode === "aiai";
    untracked(() => clock.update((c) => ({ ...c, lastAt: Date.now() })));
    if (stop) return;
    let timer: number | undefined;
    const step = () => {
      let keepGoing = true;
      let wait = 1000;
      untracked(() => {
        if (!syncTime()) {
          keepGoing = false;
          return;
        }
        const cur = clock();
        const tick = tickClock(cur, Date.now());
        if (tick.timeout !== null && !isComplexGame(props.kind)) {
          timeouts.update((n) => n + 1);
          props.playSound("timeout");
          notice.set("回合超时，系统代走合法着");
          const m = match();
          let a = matchAi(m, "easy");
          if (a) commit(a);
          if (
            m.kind === "ludo" &&
            "die" in match().state &&
            (match().state as { die: number }).die
          ) {
            a = matchAi(match(), "easy");
            if (a) commit(a);
          }
          keepGoing = !match().state.result;
        }
        if (keepGoing) {
          const rem = remainingMs(sideOf(clock(), clock().turn));
          const nextSecMs = Math.floor((Math.max(1, rem) - 1) / 1000) * 1000;
          wait = Math.max(50, Math.min(1000, rem - nextSecMs));
        }
      });
      if (keepGoing) timer = setTimeout(step, wait);
    };
    const initRem = untracked(() => {
      const c = clock();
      return remainingMs(sideOf(c, c.turn));
    });
    const initNext = Math.floor((Math.max(1, initRem) - 1) / 1000) * 1000;
    timer = setTimeout(step, Math.max(50, Math.min(1000, initRem - initNext)));
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      untracked(() => {
        if (!match().state.result) syncTime();
        props.onSnapshot(snapshot());
      });
    };
  });
  effect(() => {
    if (!replaying()) return;
    const timer = setInterval(() => {
      const n = untracked(() => review()) ?? 0;
      if (n >= untracked(() => actions().length)) {
        replaying.set(false);
        return;
      }
      review.set(n + 1);
    }, 550);
    return () => clearInterval(timer);
  });
  effect(() => {
    const timer = setInterval(
      () => untracked(() => props.onSnapshot(snapshot())),
      5000,
    );
    return () => clearInterval(timer);
  });
  let lastTick = "";
  effect(() => {
    const c = clock(),
      seconds = Math.ceil(remainingMs(sideOf(c, c.turn)) / 1000);
    if (
      blocked() ||
      !props.limitOn ||
      props.mode === "aiai" ||
      seconds > 5 ||
      seconds <= 0
    )
      return;
    const key = `${turn()}-${seconds}`;
    if (key !== lastTick) {
      lastTick = key;
      props.playSound("tick");
    }
  });
  const boardAspect =
    props.kind === "junqi"
      ? 12 / 5
      : props.kind === "xiangqi"
        ? 10 / 9
        : 1;
  const headerSubtitle = computed(() => {
    const modeText =
      props.mode === "pvp"
        ? props.kind === "ludo"
          ? "四人轮流"
          : props.kind === "checkers"
            ? `${players} 人轮流`
            : "本地双人"
        : props.mode === "aiai"
          ? `AI 观战 · ${LEVEL_NAME[level()]}`
          : `对战 AI · ${LEVEL_NAME[level()]}`;
    const timeText =
      props.mode === "aiai"
        ? ""
        : ` · ${props.limitOn ? control.label : "不限时"}`;
    return `${gameMeta(props.kind).board} · ${modeText}${timeText}`;
  });
  const claimReason = computed(() =>
    props.kind === "chess" || props.kind === "xiangqi"
      ? drawClaim(match().state as RoyalState)
      : null,
  );
  const canSave = computed(
    () =>
      !(
        props.kind === "junqi" &&
        props.mode !== "aiai" &&
        !match().state.result
      ),
  );
  return (
    <View
      style={{
        flex: 1,
        width: "100%",
        alignItems: "center",
        overflow: "hidden",
      }}
    >
      <View
        testID={`${props.kind}-screen`}
        style={{
          flex: 1,
          width: "100%",
          maxWidth: 640,
          paddingHorizontal: 10,
          paddingBottom: 6,
          gap: 4,
        }}
      >
        <GameHeader
          kind={props.kind}
          subtitle={headerSubtitle()}
          onBack={() => {
            props.onSnapshot(snapshot());
            props.onHome();
          }}
          onHelp={props.onHelp}
          onMenu={() => menu.update((v) => !v)}
          backTestID="extra-back"
          helpTestID="extra-help"
          menuTestID="extra-menu"
          compact
        />
        <GuideStrip kind={props.kind} defaultOpen={false} compact />
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
          }}
        >
          <Text
            testID="extra-status"
            style={{
              fontSize: 13,
              color: PLAYER_COLORS[turn() - 1],
              fontWeight: "600",
            }}
          >
            {match().state.result
              ? `对局结束 · ${match().state.result!.winner ? `玩家${match().state.result!.winner}获胜` : "和棋"}`
              : setup()
                ? `玩家${setup()}布阵`
                : handoff()
                  ? "请交给下一位玩家"
                  : thinking()
                    ? `玩家${turn()} · AI 思考中…`
                    : `轮到玩家${turn()}${paused() ? " · 暂停" : ""}`}
          </Text>
          <If when={props.limitOn && props.mode !== "aiai" && !setup()}>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <If
                when={control.kind === "per-move"}
                else={
                  <>
                    <Text
                      testID="extra-clock-1"
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                        color: clockUrgent(clock().p1, control)
                          ? C.accent
                          : C.ink,
                      }}
                    >
                      玩家1 {formatClock(clock().p1, control)}
                    </Text>
                    <Text
                      testID="extra-clock-2"
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        fontVariant: ["tabular-nums"],
                        color: clockUrgent(clock().p2, control)
                          ? C.accent
                          : C.ink,
                      }}
                    >
                      玩家2 {formatClock(clock().p2, control)}
                    </Text>
                  </>
                }
              >
                <Text
                  testID="extra-clock-current"
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    fontVariant: ["tabular-nums"],
                    color: clockUrgent(sideOf(clock(), clock().turn), control)
                      ? C.accent
                      : C.ink,
                  }}
                >
                  当前回合 {formatClock(sideOf(clock(), clock().turn), control)}
                </Text>
              </If>
            </View>
          </If>
        </View>
        <If when={notice()}>
          <Text
            testID="extra-notice"
            style={{ fontSize: 11, color: C.accent, lineHeight: 16 }}
          >
            {notice()}
          </Text>
        </If>
        <View
          testID={`${props.kind}-board-area`}
          style={{
            flex: 1,
            width: "100%",
            minHeight: 0,
            alignItems: "center",
            justifyContent: "center",
          }}
          onLayout={(e) =>
            size.set(
              Math.max(
                0,
                Math.floor(
                  Math.min(
                    520,
                    e.bounds.size.width,
                    e.bounds.size.height / boardAspect,
                  ),
                ),
              ),
            )
          }
        >
          <If
            when={handoff()}
            else={
              <MultiBoard
                match={view}
                size={size}
                selected={selected}
                targets={targets}
                viewer={() => setup() || turn()}
                disabled={(!human() && !setup()) || handoff()}
                onCell={onCell}
                onPlane={(i) => {
                  if (human()) commit({ plane: i });
                }}
                reveal={props.mode === "aiai" || !!match().state.result}
              />
            }
          >
            <View
              style={{
                flex: 1,
                width: "100%",
                minHeight: 0,
                backgroundColor: C.ink,
                borderRadius: 16,
                alignItems: "center",
                justifyContent: "center",
                padding: 12,
                gap: 10,
              }}
            >
              <Text style={{ color: "#fff", fontSize: 15 }}>
                棋盘已遮盖 · 交接设备
              </Text>
              <PressButton
                label="我已接手，显示我的棋子"
                testID="junqi-handoff"
                size="small"
                onPress={() => {
                  handoff.set(false);
                  props.playSound("select");
                  clock.update((c) => ({ ...c, lastAt: Date.now() }));
                }}
              />
            </View>
          </If>
        </View>
        <If when={setup() > 0 && !handoff()}>
          <PressButton
            label="确认布阵"
            testID="junqi-ready"
            size="small"
            onPress={() => {
              const m = match();
              if (
                m.kind !== "junqi" ||
                !validDeployment(m.state.board, setup() as Player)
              )
                return;
              props.playSound("select");
              selected.set(-1);
              if (props.mode === "pvp" && setup() === 1) {
                setup.set(2);
                handoff.set(true);
              } else {
                initialBoard.set(m.state.board.slice());
                setup.set(0);
                clock.set(createClock(control));
                if (props.mode === "pvp") handoff.set(true);
              }
            }}
          />
        </If>
        <If when={props.kind === "ludo"}>
          <View style={{ flexDirection: "row", gap: 5 }}>
            <PressButton
              label={
                "die" in match().state && (match().state as { die: number }).die
                  ? `骰子 ${(match().state as { die: number }).die}`
                  : "掷骰"
              }
              testID="ludo-roll"
              size="small"
              grow
              disabled={
                !human() ||
                ("die" in match().state &&
                  (match().state as { die: number }).die > 0)
              }
              onPress={() =>
                commit({ roll: true, die: 1 + Math.floor(Math.random() * 6) })
              }
            />
            <Each of={[0, 1, 2, 3]}>
              {(i) => (
                <PressButton
                  label={`飞机${i() + 1}`}
                  testID={`ludo-move-${i()}`}
                  size="small"
                  grow
                  disabled={
                    !human() ||
                    match().kind !== "ludo" ||
                    !ludoLegal(
                      (match() as Extract<Match, { kind: "ludo" }>).state,
                    ).includes(i())
                  }
                  onPress={() => commit({ plane: i() })}
                />
              )}
            </Each>
          </View>
        </If>
        <If
          when={
            props.kind === "xiangqi" &&
            (match().state as RoyalState).adjudication
          }
        >
          <View
            testID="xiangqi-adjudication"
            style={{
              backgroundColor: C.panel,
              padding: 10,
              borderRadius: 12,
              gap: 6,
            }}
          >
            <Text style={{ color: C.ink, fontSize: 12, lineHeight: 18 }}>
              局面三次重复。长将已自动判负；长捉、兑、献、拦等复杂棋例请按赛事棋例裁定。
            </Text>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <PressButton
                label="双方不变和棋"
                testID="xq-rule-draw"
                size="small"
                grow
                onPress={() => finish(0, "重复局面，双方允许不变")}
              />
              <PressButton
                label="红方违规判负"
                testID="xq-rule-red-loss"
                size="small"
                grow
                onPress={() => finish(2, "裁判裁定：红方禁着不变判负")}
              />
              <PressButton
                label="黑方违规判负"
                testID="xq-rule-black-loss"
                size="small"
                grow
                onPress={() => finish(1, "裁判裁定：黑方禁着不变判负")}
              />
            </View>
            <Text style={{ color: C.muted, fontSize: 10, lineHeight: 15 }}>
              {actions()
                .slice(-12)
                .filter((a) => a.from !== undefined)
                .map(
                  (a) =>
                    `${(a.from! % 9) + 1}列${Math.floor(a.from! / 9) + 1}行 → ${(a.to! % 9) + 1}列${Math.floor(a.to! / 9) + 1}行`,
                )
                .join("；")}
            </Text>
          </View>
        </If>
        <If when={promotion()}>
          <Text style={{ color: C.ink, fontSize: 12 }}>
            兵到达末排，请选择升变棋子：
          </Text>
          <View style={{ flexDirection: "row", gap: 5 }}>
            <Each
              of={[
                { t: 5, label: "后" },
                { t: 4, label: "车" },
                { t: 3, label: "象" },
                { t: 2, label: "马" },
              ]}
            >
              {(p) => (
                <PressButton
                  label={p().label}
                  testID={`promote-${p().t}`}
                  size="small"
                  grow
                  onPress={() => {
                    const a = promotion();
                    if (a) commit({ ...a, promotion: p().t });
                  }}
                />
              )}
            </Each>
          </View>
        </If>
        {/* 进行中核心操作栏（单行紧凑布局；保存棋谱与设置归于顶部菜单） */}
        <If when={!match().state.result && !setup() && props.mode !== "aiai"}>
          <View style={{ gap: 5 }}>
            <If when={!!claimReason() && human()}>
              <PressButton
                label={`申请规则和棋（${claimReason()}）`}
                testID={
                  props.kind === "chess" ? "chess-claim" : "xiangqi-claim"
                }
                size="small"
                tone="primary"
                onPress={() => {
                  const reason = claimReason();
                  if (reason) finish(0, reason);
                }}
              />
            </If>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <PressButton
                label="悔棋"
                testID="extra-undo"
                size="small"
                grow
                disabled={!actions().length || props.kind === "junqi"}
                onPress={undo}
              />
              <PressButton
                label={paused() ? "继续" : "暂停"}
                testID="extra-pause"
                size="small"
                grow
                onPress={() => paused.update((v) => !v)}
              />
              <If when={props.kind !== "ludo"}>
                <PressButton
                  label="和棋"
                  disabled={!human()}
                  testID="extra-draw"
                  size="small"
                  grow
                  onPress={() => drawOffer.set(true)}
                />
                <ConfirmButton
                  label="认输"
                  confirmLabel="确认认输"
                  disabled={!human()}
                  testID="extra-resign"
                  size="small"
                  grow
                  onConfirm={() => {
                    if (human()) finish(followingPlayer(), "认输");
                  }}
                />
              </If>
            </View>
          </View>
        </If>

        <If when={drawOffer()}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              padding: 7,
              borderRadius: 10,
              backgroundColor: C.panel,
              borderWidth: 1,
              borderColor: C.line,
            }}
          >
            <Text style={{ color: C.ink, fontSize: 11, flex: 1 }}>
              双方同意才能协议和棋。
            </Text>
            <PressButton
              label={props.mode === "pve" ? "AI 判断" : "接受和棋"}
              testID="extra-draw-accept"
              size="small"
              tone="primary"
              onPress={() => {
                if (props.mode === "pve") {
                  notice.set("AI 暂不接受，继续对局");
                  drawOffer.set(false);
                } else finish(0, "双方协议和棋");
              }}
            />
            <PressButton
              label="取消"
              size="small"
              tone="subtle"
              onPress={() => drawOffer.set(false)}
            />
          </View>
        </If>

        {/* AI 观战控制栏 */}
        <If when={props.mode === "aiai" && !match().state.result}>
          <View style={{ gap: 5 }}>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <PressButton
                label={paused() ? "继续" : "暂停"}
                testID="extra-pause"
                size="small"
                tone="primary"
                grow
                onPress={() => paused.update((v) => !v)}
              />
              <PressButton
                label="上一步"
                testID="extra-prev"
                size="small"
                grow
                disabled={(review() ?? actions().length) === 0}
                onPress={() =>
                  review.set(Math.max(0, (review() ?? actions().length) - 1))
                }
              />
              <PressButton
                label="下一步"
                testID="extra-next"
                size="small"
                grow
                disabled={review() === null || review()! >= actions().length}
                onPress={() =>
                  review.update((n) => Math.min(actions().length, (n ?? 0) + 1))
                }
              />
              <PressButton
                label={replaying() ? "停播" : "回放"}
                testID="extra-replay"
                size="small"
                grow
                disabled={actions().length < 2}
                onPress={() => {
                  if (replaying()) replaying.set(false);
                  else {
                    review.set(0);
                    replaying.set(true);
                  }
                }}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <PressButton
                label="保存棋谱"
                testID="extra-record"
                size="small"
                grow
                disabled={actions().length === 0}
                onPress={record}
              />
              <PressButton
                label="回到现场"
                testID="extra-current"
                size="small"
                grow
                disabled={review() === null && !replaying()}
                onPress={() => {
                  review.set(null);
                  replaying.set(false);
                }}
              />
            </View>
          </View>
        </If>

        {/* 终局复盘与再开 */}
        <If when={!!match().state.result}>
          <View style={{ gap: 5 }}>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <PressButton
                label="上一步"
                testID="extra-prev"
                size="small"
                grow
                disabled={(review() ?? actions().length) === 0}
                onPress={() =>
                  review.set(Math.max(0, (review() ?? actions().length) - 1))
                }
              />
              <PressButton
                label="下一步"
                testID="extra-next"
                size="small"
                grow
                disabled={review() === null || review()! >= actions().length}
                onPress={() =>
                  review.update((n) => Math.min(actions().length, (n ?? 0) + 1))
                }
              />
              <PressButton
                label={replaying() ? "停止回放" : "整局回放"}
                testID="extra-replay"
                size="small"
                grow
                disabled={actions().length < 2}
                onPress={() => {
                  if (replaying()) replaying.set(false);
                  else {
                    review.set(0);
                    replaying.set(true);
                  }
                }}
              />
              <PressButton
                label="回到终局"
                testID="extra-current"
                size="small"
                grow
                disabled={review() === null && !replaying()}
                onPress={() => {
                  review.set(null);
                  replaying.set(false);
                }}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <PressButton
                label="保存棋谱"
                testID="extra-record"
                size="small"
                grow
                disabled={!canSave()}
                onPress={record}
              />
              <PressButton
                label="再来一局"
                testID="extra-restart"
                size="small"
                tone="primary"
                grow
                onPress={restartMatch}
              />
            </View>
          </View>
        </If>
      </View>

      {/* 统一对局菜单 */}
      <If when={menu()}>
        <MenuPanel
          kind={props.kind}
          mode={props.mode}
          level={level()}
          limitOn={props.limitOn}
          soundOn={props.soundOn}
          canSaveRecord={canSave()}
          score={props.score}
          best={props.best}
          win={props.win}
          loss={props.loss}
          draw={props.draw}
          settingsNote="对战模式与时间规则可在大厅开启新局时调整。"
          onLevel={changeLevel}
          onSound={props.onSound}
          onRestart={restartMatch}
          onSaveRecord={record}
          onHome={() => {
            props.onSnapshot(snapshot());
            props.onHome();
          }}
          onHelp={props.onHelp}
          onExit={props.onExit}
          onClose={() => menu.set(false)}
        />
      </If>
    </View>
  );
}
