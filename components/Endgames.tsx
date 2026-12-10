import { Scroll, Text, View, computed, effect, signal } from "nsh";
import { Input } from "nsh/base";
import { C, GameBadge, PressButton } from "./ui";
import { MultiBoard } from "./MultiBoard";
import {
  ENDGAMES,
  ENDGAME_CREDITS,
  startEndgame,
  playEndgame,
  endgameHint,
  queryEndgames,
  describeMove,
  type Endgame,
  type EndgameSession,
} from "../lib/endgames";
import {
  createRoyal,
  royalLegalMoves,
  type RoyalKind,
  type RoyalMove,
} from "../lib/royal";
import { type Match } from "../lib/multigame";
import { gameName } from "../lib/catalog";
import type { SoundName } from "../lib/sound";

export function Endgames(props: {
  initial: RoyalKind;
  solved: readonly string[];
  onSolved: (id: string) => void;
  onBack: () => void;
  playSound?: (name: SoundName) => void;
  embedded?: boolean;
  onActiveChange?: (solving: boolean) => void;
}) {
  const credits = signal(false);
  const kind = signal<RoyalKind>(props.initial);
  const search = signal("");
  const category = signal("全部");
  const level = signal("全部");
  const status = signal("全部");
  const page = signal(0);
  const session = signal<EndgameSession | null>(null);
  const selected = signal(-1);
  const hint = signal<RoyalMove | null>(null);
  const review = signal<number | null>(null);
  const size = signal(340);
  const promotion = signal<{ from: number; to: number } | null>(null);

  // Sync controlled initial kind when switched from unified PuzzlesHub
  let lastInitial = props.initial;
  effect(() => {
    if (props.initial === lastInitial) return;
    lastInitial = props.initial;
    kind.set(props.initial);
    category.set("全部");
    level.set("全部");
    page.set(0);
    session.set(null);
    selected.set(-1);
    hint.set(null);
    review.set(null);
    promotion.set(null);
  });

  effect(() => {
    const active = session() !== null;
    props.onActiveChange?.(active);
    return () => props.onActiveChange?.(false);
  });

  const list = computed(() =>
    queryEndgames(
      kind(),
      search(),
      category(),
      level(),
      props.solved as string[],
      status(),
    ),
  );
  const pages = computed(() => Math.max(1, Math.ceil(list().length / 12)));
  const current = computed(() => Math.min(page(), pages() - 1));
  const visible = computed(() =>
    list().slice(current() * 12, current() * 12 + 12),
  );
  const totalForKind = computed(
    () => ENDGAMES.filter((p) => p.kind === kind()).length,
  );
  const solvedForKind = computed(() => {
    const set = new Set(props.solved);
    return ENDGAMES.filter((p) => p.kind === kind() && set.has(p.id)).length;
  });

  const view = computed(() => {
    const s = session();
    if (!s) return createRoyal(kind());
    return review() === null
      ? s.state
      : s.steps[Math.min(review()!, s.steps.length - 1)];
  });

  const targets = computed(() =>
    session()
      ? hint()
        ? [hint()!.from, hint()!.to]
        : royalLegalMoves(view())
            .filter((m) => m.from === selected())
            .map((m) => m.to)
      : [],
  );

  function open(p: Endgame) {
    session.set(null);
    session.set(startEndgame(p));
    selected.set(-1);
    hint.set(null);
    review.set(null);
    promotion.set(null);
  }

  function play(m: RoyalMove) {
    const s = session();
    if (!s) return;
    const n = playEndgame(s, m);
    session.set(n);
    selected.set(-1);
    hint.set(null);
    promotion.set(null);
    if (n.solved) props.onSolved(n.problem.id);
  }

  function cell(i: number) {
    const s = session();
    if (!s || review() !== null || s.solved) return;
    const v = s.state.board[i];
    const p = v > 0 ? 1 : v < 0 ? 2 : 0;
    if (p === s.state.turn) {
      selected.set(i);
      hint.set(null);
      props.playSound?.("select");
      return;
    }
    if (
      royalLegalMoves(s.state).some(
        (m) => m.from === selected() && m.to === i && m.promotion,
      )
    )
      promotion.set({ from: selected(), to: i });
    else if (selected() >= 0) play({ from: selected(), to: i });
  }

  return (
    <Scroll
      testID="endgames-screen"
      style={{ flex: 1, width: "100%" }}
      contentStyle={{
        alignItems: "center",
        paddingHorizontal: 14,
        paddingTop: props.embedded ? 8 : 14,
        paddingBottom: 24,
      }}
    >
      <View style={{ width: "100%", maxWidth: 620, gap: 10 }}>
        <If when={!props.embedded && session() === null}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ color: C.ink, fontSize: 22, fontWeight: "700" }}>
              残局与战术
            </Text>
            <PressButton
              label="返回"
              testID="endgames-back"
              size="small"
              onPress={props.onBack}
            />
          </View>
        </If>

        <If
          when={session() === null}
          else={
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={{
                      color: C.ink,
                      fontSize: 19,
                      fontWeight: "700",
                      numberOfLines: 1,
                    }}
                  >
                    {session()?.problem.name}
                  </Text>
                  <Text style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>
                    {gameName(session()?.problem.kind ?? kind())} ·{" "}
                    {session()?.problem.category} ·{" "}
                    {session()?.problem.kind === "chess"
                      ? `Lichess ${session()?.problem.rating}`
                      : "公开残局资料"}
                  </Text>
                </View>
                <PressButton
                  label="返回题库"
                  testID="endgame-list"
                  size="small"
                  onPress={() => session.set(null)}
                />
              </View>

              <View
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 11,
                  borderRadius: 11,
                  backgroundColor: session()?.solved
                    ? C.successSoft
                    : "rgba(58,40,22,0.045)",
                }}
              >
                <Text
                  testID="endgame-feedback"
                  style={{
                    color: session()?.solved ? C.success : C.ink,
                    fontSize: 13,
                    lineHeight: 20,
                    fontWeight: "600",
                  }}
                >
                  {session()?.notice}
                </Text>
              </View>

              <If when={hint()}>
                <Text
                  testID="endgame-hint-text"
                  style={{ color: C.accent, fontSize: 12, lineHeight: 18 }}
                >
                  提示：
                  {hint() && session()
                    ? describeMove(session()!.state, hint()!)
                    : ""}
                  。
                  {session()?.problem.proof || session()?.problem.line.length
                    ? "先计算对方的最佳应手。"
                    : "这是启发式 AI 建议，不是理论正解。"}
                </Text>
              </If>

              <View
                onLayout={(e) =>
                  size.set(Math.max(200, Math.min(500, e.bounds.size.width)))
                }
                style={{ width: "100%", alignItems: "center" }}
              >
                <If when={session()}>
                  {(s) => (
                    <MultiBoard
                      match={() =>
                        ({ kind: s().problem.kind, state: view() }) as Match
                      }
                      size={size}
                      selected={() => hint()?.from ?? selected()}
                      targets={targets}
                      onCell={cell}
                      disabled={review() !== null || s().solved}
                    />
                  )}
                </If>
              </View>

              <If when={promotion()}>
                <View style={{ flexDirection: "row", gap: 6 }}>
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
                        testID={`endgame-promote-${p().t}`}
                        size="small"
                        grow
                        onPress={() => {
                          const m = promotion();
                          if (m) play({ ...m, promotion: p().t });
                        }}
                      />
                    )}
                  </Each>
                </View>
              </If>

              <View style={{ flexDirection: "row", gap: 8 }}>
                <PressButton
                  label="提示"
                  testID="endgame-hint"
                  disabled={!!session()?.solved || review() !== null}
                  grow
                  onPress={() => {
                    if (session()) {
                      hint.set(endgameHint(session()!));
                      session.update((s) =>
                        s ? { ...s, hints: s.hints + 1 } : s,
                      );
                    }
                  }}
                />
                <PressButton
                  label="重试"
                  testID="endgame-retry"
                  grow
                  onPress={() => {
                    if (session()) open(session()!.problem);
                  }}
                />
                <PressButton
                  label="下一题"
                  testID="endgame-next"
                  tone="primary"
                  grow
                  onPress={() => {
                    const s = session();
                    if (!s) return;
                    const a = list();
                    const i = a.findIndex((p) => p.id === s.problem.id);
                    if (a.length) open(a[(i + 1) % a.length]);
                  }}
                />
              </View>

              <View
                style={{
                  padding: 10,
                  borderRadius: 12,
                  backgroundColor: C.panel,
                  borderWidth: 1,
                  borderColor: C.line,
                  gap: 7,
                }}
              >
                <Text style={{ color: C.muted, fontSize: 11.5 }}>
                  复盘 {review() ?? session()?.steps.length! - 1} /{" "}
                  {(session()?.steps.length ?? 1) - 1} · 回看期间不能走子
                </Text>
                <View style={{ flexDirection: "row", gap: 7 }}>
                  <PressButton
                    label="上一步"
                    testID="endgame-prev"
                    size="small"
                    grow
                    disabled={(review() ?? session()?.steps.length! - 1) <= 0}
                    onPress={() =>
                      review.set(
                        Math.max(
                          0,
                          (review() ?? session()!.steps.length - 1) - 1,
                        ),
                      )
                    }
                  />
                  <PressButton
                    label="下一步"
                    testID="endgame-forward"
                    size="small"
                    grow
                    disabled={
                      review() === null ||
                      review()! >= session()!.steps.length - 1
                    }
                    onPress={() =>
                      review.update((v) =>
                        Math.min(session()!.steps.length - 1, (v ?? 0) + 1),
                      )
                    }
                  />
                  <PressButton
                    label="继续解题"
                    testID="endgame-current"
                    size="small"
                    grow
                    disabled={review() === null}
                    onPress={() => review.set(null)}
                  />
                </View>
              </View>

              <Text style={{ color: C.muted, fontSize: 11.5, lineHeight: 19 }}>
                {session()?.problem.kind === "chess"
                  ? "学习要点：将军、吃子和威胁，逐一检查对方应手。战术题完成解答线即过关。"
                  : "学习要点：先检查将帅安全与对方所有应将，再观察车马炮配合。无校验正解的研习局面只在实战获胜时记为已解。"}
              </Text>
            </View>
          }
        >
          <If when={!props.embedded}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <PressButton
                label="国际象棋"
                testID="endgames-chess"
                tone={kind() === "chess" ? "primary" : "default"}
                grow
                onPress={() => {
                  kind.set("chess");
                  category.set("全部");
                  page.set(0);
                }}
              />
              <PressButton
                label="中国象棋"
                testID="endgames-xiangqi"
                tone={kind() === "xiangqi" ? "primary" : "default"}
                grow
                onPress={() => {
                  kind.set("xiangqi");
                  category.set("全部");
                  page.set(0);
                }}
              />
            </View>
          </If>

          <View
            style={{
              padding: 13,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: C.line,
              backgroundColor: C.panel,
              gap: 10,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <GameBadge kind={kind()} size={24} />
                <Text style={{ color: C.ink, fontSize: 13, fontWeight: "700" }}>
                  {gameName(kind())} · {totalForKind()} 题
                </Text>
              </View>
              <Text style={{ color: C.success, fontSize: 11, fontWeight: "600" }}>
                已解 {solvedForKind()} / {totalForKind()}
              </Text>
            </View>

            <Text style={{ color: C.muted, fontSize: 11, lineHeight: 17 }}>
              {kind() === "chess"
                ? "Lichess CC0 题库 · 保留评级与原始编号。"
                : "含强制将杀挑战及实用残局研习；研习局面无统一标准答案。"}
            </Text>

            <Input
              value={search()}
              placeholder="搜索名称、编号或杀法 / fork / endgame"
              testID="endgames-search"
              onChange={(e) => {
                search.set(e.value);
                page.set(0);
              }}
              style={{
                width: "100%",
                paddingVertical: 8,
                paddingHorizontal: 11,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: C.line,
                backgroundColor: "#fffdfa",
                fontSize: 12.5,
                color: C.ink,
              }}
            />

            <View style={{ gap: 7 }}>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                <Each
                  of={
                    kind() === "chess"
                      ? ["全部", "战术挑战", "实用残局"]
                      : ["全部", "杀法挑战", "经典杀法", "实用残局"]
                  }
                >
                  {(c) => (
                    <PressButton
                      label={c()}
                      testID={`endgames-category-${c()}`}
                      size="small"
                      tone={category() === c() ? "primary" : "subtle"}
                      onPress={() => {
                        category.set(c());
                        page.set(0);
                      }}
                    />
                  )}
                </Each>
              </View>

              <If when={kind() === "chess"}>
                <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                  <Each of={["全部", "入门", "进阶", "挑战"]}>
                    {(c) => (
                      <PressButton
                        label={c()}
                        testID={`endgames-level-${c()}`}
                        size="small"
                        tone={level() === c() ? "primary" : "subtle"}
                        onPress={() => {
                          level.set(c());
                          page.set(0);
                        }}
                      />
                    )}
                  </Each>
                </View>
              </If>

              <View style={{ flexDirection: "row", gap: 6 }}>
                <Each of={["全部", "未解", "已解"]}>
                  {(c) => (
                    <PressButton
                      label={c()}
                      testID={`endgames-status-${c()}`}
                      size="small"
                      tone={status() === c() ? "primary" : "subtle"}
                      onPress={() => {
                        status.set(c());
                        page.set(0);
                      }}
                    />
                  )}
                </Each>
              </View>
            </View>
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text testID="endgames-count" style={{ color: C.muted, fontSize: 11.5 }}>
              找到 {list().length} 题 · 第 {current() + 1} / {pages()} 页
            </Text>
          </View>

          <View style={{ gap: 7 }}>
            <If
              when={visible().length > 0}
              else={
                <View
                  style={{
                    paddingVertical: 32,
                    alignItems: "center",
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: C.line,
                    backgroundColor: C.panel,
                  }}
                >
                  <Text style={{ color: C.muted, fontSize: 12.5 }}>
                    没有匹配的题目，可调整筛选条件。
                  </Text>
                </View>
              }
            >
              <Each of={visible()} key={(p) => p.id}>
                {(p) => {
                  const isSolved = computed(() =>
                    props.solved.includes(p().id),
                  );
                  return (
                    <View
                      role="button"
                      testID={`endgame-open-${p().id}`}
                      accessibilityLabel={p().name}
                      onPress={() => open(p())}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 10,
                        paddingVertical: 10,
                        paddingHorizontal: 12,
                        borderRadius: 13,
                        backgroundColor: C.panel,
                        borderWidth: 1,
                        borderColor: C.line,
                      }}
                      activeStyle={{ opacity: 0.72 }}
                    >
                      <GameBadge kind={p().kind} size={30} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "600",
                            color: C.ink,
                          }}
                        >
                          {p().name}
                        </Text>
                        <Text style={{ fontSize: 10, color: C.muted }}>
                          {p().category}
                          {p().rating ? ` · 评级 ${p().rating}` : ""}
                        </Text>
                      </View>
                      <If when={isSolved()}>
                        <View
                          style={{
                            paddingVertical: 2,
                            paddingHorizontal: 6,
                            borderRadius: 6,
                            backgroundColor: C.successSoft,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 9.5,
                              fontWeight: "700",
                              color: C.success,
                            }}
                          >
                            已解
                          </Text>
                        </View>
                      </If>
                    </View>
                  );
                }}
              </Each>
            </If>
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginTop: 2,
            }}
          >
            <PressButton
              label="上一页"
              testID="endgames-page-prev"
              disabled={current() === 0}
              grow
              onPress={() => page.set(Math.max(0, current() - 1))}
            />
            <PressButton
              label="下一页"
              testID="endgames-page-next"
              disabled={current() >= pages() - 1}
              grow
              onPress={() => page.set(Math.min(pages() - 1, current() + 1))}
            />
          </View>

          <PressButton
            label={credits() ? "收起数据来源与许可" : "数据来源与许可"}
            testID="endgames-credits"
            tone="subtle"
            size="small"
            onPress={() => credits.update((v) => !v)}
          />
          <If when={credits()}>
            <Text style={{ color: C.muted, fontSize: 10.5, lineHeight: 17 }}>
              {ENDGAME_CREDITS}
            </Text>
          </If>
        </If>
      </View>
    </Scroll>
  );
}
