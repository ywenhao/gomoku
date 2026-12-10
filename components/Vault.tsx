import { Scroll, Text, View, computed, effect, signal } from "nsh";
import { gameName } from "../lib/catalog";
import type { Difficulty } from "../lib/gomoku";
import type { StoredRecord } from "../lib/records";
import { formatDuration, formatStamp, type GameRecord } from "../lib/score";
import { Records } from "./Records";
import { C, ConfirmButton, GameBadge, PressButton, Segmented } from "./ui";

export type VaultTab = "records" | "stats";

const LEVEL_NAME: Record<Difficulty, string> = {
  easy: "简单",
  normal: "普通",
  hard: "困难",
  hell: "地狱",
};

const OUTCOME_TEXT: Record<string, string> = {
  win: "胜",
  loss: "负",
  draw: "和",
};

const OUTCOME_COLOR: Record<string, string> = {
  win: C.success,
  loss: C.accent,
  draw: "#8d8173",
};

function StatCell(props: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text
        style={{
          fontSize: 21,
          fontWeight: "700",
          color: props.accent ? C.accent : C.ink,
          fontVariant: ["tabular-nums"],
        }}
      >
        {props.value}
      </Text>
      <Text style={{ fontSize: 10.5, color: C.muted, marginTop: 2 }}>
        {props.label}
      </Text>
    </View>
  );
}

/** 棋斋：棋谱库与历史战绩、积分统计、偏好设置的统一入口。 */
export function Vault(props: {
  initialTab?: VaultTab;
  records: readonly StoredRecord[];
  onDeleteRecord: (id: string) => void;
  score: number;
  best: number;
  streak: number;
  win: number;
  loss: number;
  draw: number;
  history: readonly GameRecord[];
  soundOn: boolean;
  onSound: () => void;
  onHelp: () => void;
  onClearHistory: () => void;
  onExit: () => void;
  onDetailChange?: (viewing: boolean) => void;
}) {
  const tab = signal<VaultTab>(props.initialTab ?? "records");
  const viewingRecord = signal(false);

  let lastInitial = props.initialTab;
  effect(() => {
    if (!props.initialTab || props.initialTab === lastInitial) return;
    lastInitial = props.initialTab;
    tab.set(props.initialTab);
  });

  effect(() => {
    const busy = tab() === "records" && viewingRecord();
    props.onDetailChange?.(busy);
    return () => props.onDetailChange?.(false);
  });

  const tabs = computed(() => [
    { key: "records" as const, label: `棋谱库 (${props.records.length})` },
    { key: "stats" as const, label: "战绩与设置" },
  ]);

  const totalGames = computed(() => props.win + props.loss + props.draw);

  return (
    <View testID="vault-hub" style={{ flex: 1, width: "100%" }}>
      <If when={!(tab() === "records" && viewingRecord())}>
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
                棋斋
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  color: C.muted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                总分 {props.score} · {props.win} 胜 {props.loss} 负{" "}
                {props.draw} 和
              </Text>
            </View>
            <Segmented
              value={tab}
              options={tabs()}
              onChange={(k) => tab.set(k)}
              idPrefix="vault-tab"
              compact
              grow
            />
          </View>
        </View>
      </If>

      <View style={{ flex: 1, width: "100%", alignItems: "center" }}>
        <If
          when={tab() === "records"}
          else={
            <Scroll
              testID="vault-stats-screen"
              style={{ flex: 1, width: "100%" }}
              contentStyle={{
                alignItems: "center",
                paddingHorizontal: 14,
                paddingTop: 12,
                paddingBottom: 26,
              }}
            >
              <View style={{ width: "100%", maxWidth: 620, gap: 12 }}>
                {/* 战绩概览 */}
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: C.line,
                    backgroundColor: C.panel,
                    padding: 15,
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      paddingVertical: 10,
                      borderRadius: 12,
                      backgroundColor: "rgba(58,40,22,0.04)",
                    }}
                  >
                    <StatCell label="总分" value={`${props.score}`} accent />
                    <StatCell label="单局最高" value={`${props.best}`} />
                    <StatCell label="连胜" value={`${props.streak}`} />
                  </View>
                  <Text
                    style={{
                      fontSize: 11.5,
                      color: C.muted,
                      textAlign: "center",
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    共 {totalGames()} 局 · {props.win} 胜 {props.loss} 负{" "}
                    {props.draw} 和
                  </Text>
                </View>

                {/* 历史战绩 */}
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: C.line,
                    backgroundColor: C.panel,
                    padding: 14,
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={{ fontSize: 14, fontWeight: "700", color: C.ink }}
                    >
                      历史战绩（{props.history.length} 局）
                    </Text>
                    <Text style={{ fontSize: 10.5, color: C.muted }}>
                      最近 40 局
                    </Text>
                  </View>

                  <If
                    when={props.history.length > 0}
                    else={
                      <View style={{ paddingVertical: 22, alignItems: "center" }}>
                        <Text style={{ fontSize: 12.5, color: C.muted }}>
                          还没有对局记录，先下几局吧
                        </Text>
                      </View>
                    }
                  >
                    <View style={{ gap: 5 }}>
                      <Each of={props.history} key={(r, i) => `${r.at}-${i}`}>
                        {(item, index) => (
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 9,
                              paddingVertical: 7,
                              paddingHorizontal: 8,
                              borderRadius: 10,
                              backgroundColor:
                                index() % 2 === 0
                                  ? "rgba(58,40,22,0.035)"
                                  : "transparent",
                            }}
                          >
                            <GameBadge
                              kind={item().game ?? "gomoku"}
                              size={26}
                            />
                            <View
                              style={{
                                width: 22,
                                height: 22,
                                borderRadius: 11,
                                alignItems: "center",
                                justifyContent: "center",
                                backgroundColor: `${OUTCOME_COLOR[item().outcome]}1f`,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: "700",
                                  color: OUTCOME_COLOR[item().outcome],
                                }}
                              >
                                {item().game !== "gomoku" && item().result
                                  ? item().result!.slice(0, 1)
                                  : OUTCOME_TEXT[item().outcome]}
                              </Text>
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: C.ink,
                                  numberOfLines: 1,
                                }}
                              >
                                {gameName(item().game ?? "gomoku")} ·{" "}
                                {LEVEL_NAME[item().level]} · {item().moves} 手 ·{" "}
                                {formatDuration(item().seconds)}
                                {item().mode === "pvp"
                                  ? " · 双人"
                                  : item().mode === "aiai"
                                    ? " · AI 观战"
                                    : ""}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 10,
                                  color: C.muted,
                                  marginTop: 1,
                                  numberOfLines: 1,
                                }}
                              >
                                {formatStamp(item().at)}
                                {item().result ? ` · ${item().result}` : ""}
                                {item().stars > 0
                                  ? ` · ${"★".repeat(item().stars)}`
                                  : ""}
                              </Text>
                            </View>
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "700",
                                color:
                                  item().delta > 0
                                    ? C.success
                                    : item().delta < 0
                                      ? C.accent
                                      : C.muted,
                                fontVariant: ["tabular-nums"],
                              }}
                            >
                              {item().delta > 0
                                ? `+${item().delta}`
                                : item().delta === 0
                                  ? "—"
                                  : `${item().delta}`}
                            </Text>
                          </View>
                        )}
                      </Each>
                    </View>
                  </If>

                  <ConfirmButton
                    label="清空全部记录"
                    confirmLabel="再点一次，确认清空"
                    hint="同时重置总分、最高分与连胜"
                    testID="clear-history"
                    size="small"
                    onConfirm={props.onClearHistory}
                  />
                </View>

                {/* 应用偏好与退出 */}
                <View
                  style={{
                    borderRadius: 16,
                    borderWidth: 1,
                    borderColor: C.line,
                    backgroundColor: C.panel,
                    padding: 14,
                    gap: 11,
                  }}
                >
                  <Text
                    style={{ fontSize: 14, fontWeight: "700", color: C.ink }}
                  >
                    偏好与帮助
                  </Text>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <View>
                      <Text style={{ fontSize: 13, color: C.ink }}>音效</Text>
                      <Text style={{ fontSize: 10, color: C.muted }}>
                        落子、倒计时与结算提示音
                      </Text>
                    </View>
                    <PressButton
                      label={props.soundOn ? "已开启" : "已静音"}
                      testID="vault-sound"
                      size="small"
                      tone={props.soundOn ? "default" : "subtle"}
                      onPress={props.onSound}
                    />
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <View>
                      <Text style={{ fontSize: 13, color: C.ink }}>
                        规则与计分说明
                      </Text>
                      <Text style={{ fontSize: 10, color: C.muted }}>
                        八种棋类走法、时限与积分细则
                      </Text>
                    </View>
                    <PressButton
                      label="查看帮助"
                      testID="vault-help"
                      size="small"
                      onPress={props.onHelp}
                    />
                  </View>
                  <View
                    style={{
                      height: 1,
                      backgroundColor: C.line,
                      marginVertical: 2,
                    }}
                  />
                  <ConfirmButton
                    label="退出游戏"
                    confirmLabel="再点一次，确认退出"
                    hint="保存当前对局并关闭应用"
                    testID="home-exit"
                    onConfirm={props.onExit}
                  />
                </View>

                <Text
                  style={{
                    fontSize: 10.5,
                    color: C.muted,
                    lineHeight: 17,
                    paddingHorizontal: 2,
                  }}
                >
                  计分说明：对战 AI 胜利基础分随难度提升（100 / 180 / 300 /
                  500），另加速度、效率与连胜奖励；悔棋 −15、超时 −10。清空记录会同时重置总分、最高分与连胜。
                </Text>
              </View>
            </Scroll>
          }
        >
          <Records
            records={props.records}
            onDelete={props.onDeleteRecord}
            onBack={() => {}}
            embedded
            onActiveChange={(viewing) => viewingRecord.set(viewing)}
          />
        </If>
      </View>
    </View>
  );
}
