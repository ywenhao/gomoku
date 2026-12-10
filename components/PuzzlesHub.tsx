import { Text, View, computed, effect, signal } from "nsh";
import { ENDGAMES } from "../lib/endgames";
import { TSUMEGO_PROBLEMS } from "../lib/tsumego";
import type { SoundName } from "../lib/sound";
import { Endgames } from "./Endgames";
import { Tsumego } from "./Tsumego";
import { C, Segmented } from "./ui";

export type PuzzleGame = "go" | "chess" | "xiangqi";

const PUZZLE_OPTIONS: readonly { key: PuzzleGame; label: string }[] = [
  { key: "go", label: "围棋 · 420" },
  { key: "chess", label: "国象 · 600" },
  { key: "xiangqi", label: "象棋 · 900" },
];

const TOTAL_PUZZLES = TSUMEGO_PROBLEMS.length + ENDGAMES.length;

/** 统一残局与题库中心：围棋死活（420）、国际象棋（600）、中国象棋（900）一键切换。 */
export function PuzzlesHub(props: {
  initial: PuzzleGame;
  solved: readonly string[];
  onSolved: (id: string) => void;
  playSound?: (name: SoundName) => void;
  onDetailChange?: (solving: boolean) => void;
}) {
  const active = signal<PuzzleGame>(props.initial);
  const solving = signal(false);

  let lastInitial = props.initial;
  effect(() => {
    if (props.initial === lastInitial) return;
    lastInitial = props.initial;
    active.set(props.initial);
  });

  effect(() => {
    const busy = solving();
    props.onDetailChange?.(busy);
    return () => props.onDetailChange?.(false);
  });

  const totalSolved = computed(() => props.solved.length);

  return (
    <View testID="puzzles-hub" style={{ flex: 1, width: "100%" }}>
      <If when={!solving()}>
        <View
          style={{
            width: "100%",
            alignItems: "center",
            paddingHorizontal: 14,
            paddingTop: 10,
            paddingBottom: 8,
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
                残局挑战
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  color: C.muted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                总进度 {totalSolved()} / {TOTAL_PUZZLES} 题
              </Text>
            </View>
            <Segmented
              value={active}
              options={PUZZLE_OPTIONS}
              onChange={(k) => active.set(k)}
              idPrefix="puzzles-tab"
              compact
              grow
            />
          </View>
        </View>
      </If>

      <View style={{ flex: 1, width: "100%", alignItems: "center" }}>
        <If
          when={active() === "go"}
          else={
            <Endgames
              initial={active() === "xiangqi" ? "xiangqi" : "chess"}
              solved={props.solved}
              onSolved={props.onSolved}
              onBack={() => {}}
              playSound={props.playSound}
              embedded
              onActiveChange={(busy) => solving.set(busy)}
            />
          }
        >
          <Tsumego
            solved={props.solved}
            onSolved={props.onSolved}
            onBack={() => {}}
            embedded
            onActiveChange={(busy) => solving.set(busy)}
          />
        </If>
      </View>
    </View>
  );
}
