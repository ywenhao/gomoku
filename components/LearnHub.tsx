import { Scroll, Text, View, computed, effect, signal } from "nsh";
import { GAMES, gameName } from "../lib/catalog";
import { GUIDES } from "../lib/guides";
import { LEARN_TRACKS } from "../lib/learn";
import type { GameKind } from "../lib/gomoku";
import { Learn } from "./Learn";
import { C, GameBadge, PressButton, Segmented } from "./ui";

const GO_MODES: readonly { key: "tracks" | "intro"; label: string }[] = [
  { key: "tracks", label: "进阶路线（21 课）" },
  { key: "intro", label: "入门与测验" },
];

const GO_LESSON_TOTAL = LEARN_TRACKS.reduce((n, t) => n + t.lessons.length, 0);

/** 统一学棋中心：覆盖全部 8 个棋种的规则与测验，以及围棋四条段位进阶路线。 */
export function LearnHub(props: {
  initial: GameKind;
  completed: readonly string[];
  onComplete: (id: string) => void;
  onDetailChange?: (reading: boolean) => void;
}) {
  const kind = signal<GameKind>(props.initial);
  const goMode = signal<"tracks" | "intro">("tracks");
  const answer = signal<number | null>(null);
  const readingLesson = signal(false);

  let lastInitial = props.initial;
  effect(() => {
    if (props.initial === lastInitial) return;
    lastInitial = props.initial;
    kind.set(props.initial);
    answer.set(null);
  });

  effect(() => {
    const busy = readingLesson();
    props.onDetailChange?.(busy);
    return () => props.onDetailChange?.(false);
  });

  const guide = computed(() => GUIDES[kind()]);
  const guideDoneCount = computed(
    () => GAMES.filter((g) => props.completed.includes(`guide-${g.kind}`)).length,
  );
  const goLessonDoneCount = computed(() => {
    const ids = new Set(props.completed);
    let count = 0;
    for (const track of LEARN_TRACKS) {
      for (const lesson of track.lessons) {
        if (ids.has(lesson.id)) count++;
      }
    }
    return count;
  });

  const showGoTracks = computed(
    () => kind() === "go" && goMode() === "tracks",
  );

  return (
    <View testID="learn-hub" style={{ flex: 1, width: "100%" }}>
      <If when={!readingLesson()}>
        <View
          style={{
            width: "100%",
            alignItems: "center",
            paddingHorizontal: 14,
            paddingTop: 10,
            paddingBottom: 9,
            borderBottomWidth: 1,
            borderBottomColor: C.line,
            backgroundColor: C.bg,
          }}
        >
          <View style={{ width: "100%", maxWidth: 620, gap: 8 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontSize: 19,
                  fontWeight: "700",
                  color: C.ink,
                  letterSpacing: 1.2,
                }}
              >
                学棋与入门
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  color: C.muted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                入门 {guideDoneCount()}/{GAMES.length} · 围棋 {goLessonDoneCount()}/
                {GO_LESSON_TOTAL} 课
              </Text>
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Each of={GAMES} key={(g) => g.kind}>
                {(g) => {
                  const selected = computed(() => kind() === g().kind);
                  const done = computed(() =>
                    props.completed.includes(`guide-${g().kind}`),
                  );
                  return (
                    <View
                      role="button"
                      testID={`academy-${g().kind}`}
                      accessibilityLabel={g().name}
                      accessibilityState={{ selected: selected() }}
                      onPress={() => {
                        kind.set(g().kind);
                        answer.set(null);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 5,
                        paddingVertical: 5,
                        paddingHorizontal: 9,
                        borderRadius: 10,
                        backgroundColor: selected() ? C.ink : C.panel,
                        borderWidth: 1,
                        borderColor: selected() ? C.ink : C.line,
                      }}
                      activeStyle={{ opacity: 0.7 }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: "600",
                          color: selected() ? "#fdfaf3" : C.ink,
                        }}
                      >
                        {g().name}
                      </Text>
                      <If when={done()}>
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: "700",
                            color: selected() ? "#a7e3c5" : C.success,
                          }}
                        >
                          ✓
                        </Text>
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>

            <If when={kind() === "go"}>
              <Segmented
                value={goMode}
                options={GO_MODES}
                onChange={(k) => {
                  goMode.set(k);
                  answer.set(null);
                }}
                idPrefix="learn-go-mode"
                compact
                grow
              />
            </If>
          </View>
        </View>
      </If>

      <View style={{ flex: 1, width: "100%", alignItems: "center" }}>
        <If
          when={showGoTracks()}
          else={
            <Scroll
              testID="academy-screen"
              style={{ flex: 1, width: "100%" }}
              contentStyle={{
                paddingHorizontal: 14,
                paddingTop: 12,
                paddingBottom: 26,
                alignItems: "center",
              }}
            >
              <View style={{ width: "100%", maxWidth: 620, gap: 11 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    padding: 13,
                    borderRadius: 15,
                    backgroundColor: C.panel,
                    borderWidth: 1,
                    borderColor: C.line,
                  }}
                >
                  <GameBadge kind={kind()} size={38} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 17,
                          fontWeight: "700",
                          color: C.ink,
                        }}
                      >
                        {gameName(kind())} · 入门
                      </Text>
                      <If when={props.completed.includes(`guide-${kind()}`)}>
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
                            ✓ 已完成
                          </Text>
                        </View>
                      </If>
                    </View>
                    <Text
                      style={{
                        fontSize: 12.5,
                        lineHeight: 19,
                        color: C.muted,
                      }}
                    >
                      {guide().intro}
                    </Text>
                  </View>
                </View>

                <View
                  style={{
                    padding: 13,
                    borderRadius: 14,
                    backgroundColor: C.panel,
                    borderWidth: 1,
                    borderColor: C.line,
                    gap: 6,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13.5,
                      fontWeight: "700",
                      color: C.ink,
                    }}
                  >
                    快速上手
                  </Text>
                  <Each of={guide().steps}>
                    {(text, i) => (
                      <View
                        style={{
                          flexDirection: "row",
                          gap: 7,
                          alignItems: "flex-start",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: "700",
                            color: C.accent,
                            width: 16,
                          }}
                        >
                          {i() + 1}.
                        </Text>
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 12.5,
                            lineHeight: 20,
                            color: C.muted,
                          }}
                        >
                          {text()}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>

                <Each of={guide().rules}>
                  {(r) => (
                    <View
                      style={{
                        padding: 13,
                        backgroundColor: C.panel,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: C.line,
                        gap: 5,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          color: C.ink,
                          fontWeight: "700",
                        }}
                      >
                        {r().title}
                      </Text>
                      <Text
                        style={{
                          fontSize: 12.5,
                          color: C.muted,
                          lineHeight: 20,
                        }}
                      >
                        {r().text}
                      </Text>
                    </View>
                  )}
                </Each>

                <View
                  style={{
                    padding: 13,
                    borderRadius: 15,
                    borderWidth: 1,
                    borderColor: C.line,
                    backgroundColor: "rgba(58,40,22,0.035)",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13.5,
                      color: C.ink,
                      fontWeight: "700",
                    }}
                  >
                    随堂练习 · {guide().question}
                  </Text>
                  <View style={{ gap: 6 }}>
                    <Each of={guide().options}>
                      {(option, i) => {
                        const picked = computed(() => answer() === i());
                        const correct = computed(
                          () =>
                            answer() !== null && i() === guide().answer,
                        );
                        return (
                          <View
                            role="button"
                            testID={`academy-option-${i()}`}
                            accessibilityLabel={option()}
                            accessibilityState={{ selected: picked() }}
                            onPress={() => {
                              answer.set(i());
                              if (i() === guide().answer)
                                props.onComplete(`guide-${kind()}`);
                            }}
                            style={{
                              paddingVertical: 9,
                              paddingHorizontal: 11,
                              borderRadius: 10,
                              borderWidth: 1,
                              borderColor: correct()
                                ? C.success
                                : picked()
                                  ? C.accent
                                  : C.line,
                              backgroundColor: correct()
                                ? C.successSoft
                                : picked()
                                  ? "rgba(192,68,44,0.07)"
                                  : C.panel,
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 8,
                            }}
                            activeStyle={{ opacity: 0.72 }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: "700",
                                color: correct()
                                  ? C.success
                                  : picked()
                                    ? C.accent
                                    : C.muted,
                                width: 14,
                              }}
                            >
                              {"ABC"[i()] ?? "?"}
                            </Text>
                            <Text
                              style={{ flex: 1, fontSize: 12.5, color: C.ink }}
                            >
                              {option()}
                            </Text>
                          </View>
                        );
                      }}
                    </Each>
                  </View>

                  <If when={answer() !== null}>
                    <View
                      style={{
                        padding: 9,
                        borderRadius: 9,
                        backgroundColor:
                          answer() === guide().answer
                            ? C.successSoft
                            : "rgba(192,68,44,0.07)",
                      }}
                    >
                      <Text
                        testID="academy-feedback"
                        style={{
                          color:
                            answer() === guide().answer ? C.success : C.accent,
                          fontSize: 12,
                          lineHeight: 19,
                        }}
                      >
                        {answer() === guide().answer
                          ? "答对了，已记录学习进度。"
                          : "再想一想。"}{" "}
                        {guide().explanation}
                      </Text>
                    </View>
                  </If>
                </View>

                <If when={kind() === "go"}>
                  <PressButton
                    label="前往围棋进阶 · 四条路线 21 课"
                    tone="primary"
                    testID="academy-go-advanced"
                    onPress={() => goMode.set("tracks")}
                  />
                </If>

                <Text style={{ fontSize: 10.5, lineHeight: 17, color: C.muted }}>
                  规则参考：{guide().source}
                </Text>
              </View>
            </Scroll>
          }
        >
          <Learn
            completed={props.completed}
            onComplete={props.onComplete}
            onBack={() => {}}
            embedded
            onActiveChange={(busy) => readingLesson.set(busy)}
          />
        </If>
      </View>
    </View>
  );
}
