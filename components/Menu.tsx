import {
  MODE_LABELS,
  gameMeta,
  gameName,
  isComplexGame,
} from "../lib/catalog";
import { Scroll, Text, View, computed, windowSize } from "nsh";
import { C, ConfirmButton, GameBadge, PressButton, Segmented } from "./ui";
import type { Difficulty, GameKind, Mode } from "../lib/gomoku";
import type { GoSize } from "../lib/go";

const MODES: readonly { key: Mode; label: string }[] = [
  { key: "pve", label: MODE_LABELS.pve },
  { key: "pvp", label: "双人" },
  { key: "aiai", label: MODE_LABELS.aiai },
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

function SectionTitle(props: { text: string }) {
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: "700",
        color: C.muted,
        letterSpacing: 1.8,
        marginTop: 14,
        marginBottom: 7,
      }}
    >
      {props.text}
    </Text>
  );
}

/**
 * 统一对局暂停菜单（八种棋类共用）：
 * 聚焦本局高频操作与即时设置；完整战绩历史与棋谱库统一归于「大厅 › 棋斋」。
 */
export function MenuPanel(props: {
  kind: GameKind;
  mode: Mode;
  level: Difficulty;
  limitOn: boolean;
  soundOn: boolean;
  goSize?: GoSize;
  canSaveRecord?: boolean;
  score: number;
  best: number;
  win: number;
  loss: number;
  draw: number;
  settingsNote?: string;
  onMode?: (m: Mode) => void;
  onLevel?: (l: Difficulty) => void;
  onLimit?: (on: boolean) => void;
  onSound: () => void;
  onGoSize?: (size: GoSize) => void;
  onRestart?: () => void;
  onSaveRecord?: () => void;
  onHome: () => void;
  onHelp: () => void;
  onExit: () => void;
  onClose: () => void;
}) {
  const maxHeight = computed(() =>
    Math.max(280, Math.min(620, windowSize().height - 56)),
  );
  const meta = computed(() => gameMeta(props.kind));
  const go = computed(() => props.kind === "go");
  const aiai = computed(() => props.mode === "aiai");
  const spec = computed(() =>
    go() ? `${props.goSize ?? 19} 路` : meta().board,
  );
  const clockLabel = computed(() =>
    isComplexGame(props.kind) ? "比赛棋钟" : "每手 30 秒",
  );

  return (
    <View
      testID="menu-overlay"
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 20,
      }}
    >
      <View
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          backgroundColor: "rgba(38,28,18,0.40)",
        }}
        onPress={props.onClose}
      />

      <Scroll
        testID="menu-panel"
        style={{
          width: "100%",
          maxWidth: 400,
          maxHeight: maxHeight(),
          backgroundColor: C.panel,
          borderRadius: 22,
          borderWidth: 1,
          borderColor: C.line,
          boxShadow: "0 24px 60px rgba(40,26,12,0.34)",
        }}
        contentStyle={{
          paddingHorizontal: 18,
          paddingTop: 16,
          paddingBottom: 18,
        }}
      >
        {/* 头部 */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            paddingBottom: 12,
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
            <GameBadge kind={props.kind} size={34} selected />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 18, fontWeight: "700", color: C.ink }}>
                对局菜单
              </Text>
              <Text
                style={{
                  fontSize: 10.5,
                  fontWeight: "600",
                  color: C.muted,
                  marginTop: 2,
                  numberOfLines: 1,
                }}
              >
                {gameName(props.kind)} · {spec()} · 棋钟已暂停
              </Text>
            </View>
          </View>
          <View
            role="button"
            testID="menu-close"
            accessibilityLabel="关闭菜单"
            onPress={props.onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "rgba(58,40,22,0.06)",
            }}
            activeStyle={{ opacity: 0.6 }}
          >
            <Text style={{ fontSize: 20, color: C.muted, lineHeight: 22 }}>
              ×
            </Text>
          </View>
        </View>

        {/* 本局快捷操作 */}
        <SectionTitle text="本局操作" />
        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <PressButton
              label="继续对局"
              testID="menu-resume"
              tone="primary"
              onPress={props.onClose}
              grow
            />
            <PressButton
              label="保存棋谱"
              hint="将当前对局保存到棋斋棋谱库"
              testID="menu-save-record"
              onPress={() => props.onSaveRecord?.()}
              disabled={!props.canSaveRecord}
              grow
            />
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <If when={!!props.onRestart}>
              <ConfirmButton
                label="重新开始"
                confirmLabel="确认重开"
                testID="menu-restart"
                onConfirm={() => props.onRestart?.()}
                grow
              />
            </If>
            <PressButton
              label="玩法与帮助"
              testID="menu-help"
              onPress={props.onHelp}
              grow
            />
          </View>
        </View>

        {/* 即时设置 */}
        <SectionTitle text="对局设置" />
        <View style={{ gap: 11 }}>
          <If when={!!props.onMode}>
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
                options={MODES}
                onChange={(m) => props.onMode?.(m)}
                compact
              />
            </View>
          </If>

          <If when={props.mode !== "pvp" && !!props.onLevel}>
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
                {aiai() ? "AI 难度（双方）" : "AI 难度"}
              </Text>
              <Segmented
                value={() => props.level}
                options={LEVELS}
                onChange={(l) => props.onLevel?.(l)}
                compact
              />
            </View>
          </If>

          <If when={go() && !!props.onGoSize}>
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
                棋盘路数
              </Text>
              <Segmented
                value={() => String(props.goSize ?? 19)}
                options={SIZES}
                onChange={(k) => props.onGoSize?.(Number(k) as GoSize)}
                compact
                idPrefix="menu-go"
              />
            </View>
          </If>

          <If when={!aiai() && !!props.onLimit}>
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
                {clockLabel()}
              </Text>
              <Segmented
                value={() => (props.limitOn ? "on" : "off")}
                options={LIMITS}
                onChange={(k) => props.onLimit?.(k === "on")}
                compact
              />
            </View>
          </If>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>
              声音
            </Text>
            <PressButton
              label={props.soundOn ? "开" : "关"}
              hint={props.soundOn ? "关闭声音" : "打开声音"}
              testID="menu-sound"
              size="small"
              onPress={props.onSound}
            />
          </View>

          <If when={props.settingsNote}>
            <Text style={{ fontSize: 10.5, color: C.muted, lineHeight: 16 }}>
              {props.settingsNote}
            </Text>
          </If>
        </View>

        {/* 精简战绩条 + 离开对局 */}
        <View
          style={{
            marginTop: 15,
            paddingVertical: 9,
            paddingHorizontal: 11,
            borderRadius: 11,
            backgroundColor: "rgba(58,40,22,0.045)",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              color: C.muted,
              fontVariant: ["tabular-nums"],
            }}
          >
            总分{" "}
            <Text style={{ color: C.accent, fontWeight: "700" }}>
              {props.score}
            </Text>{" "}
            · 最高 {props.best}
          </Text>
          <Text
            style={{
              fontSize: 11,
              color: C.muted,
              fontVariant: ["tabular-nums"],
            }}
          >
            {props.win} 胜 {props.loss} 负 {props.draw} 和
          </Text>
        </View>

        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <PressButton
            label="返回大厅"
            hint="保存当前对局并返回大厅"
            testID="menu-home"
            onPress={props.onHome}
            grow
          />
          <ConfirmButton
            label="退出游戏"
            confirmLabel="确认退出"
            hint="保存当前对局并关闭应用"
            testID="menu-exit"
            onConfirm={props.onExit}
            grow
          />
        </View>

        <Text
          style={{
            fontSize: 10,
            color: C.muted,
            textAlign: "center",
            marginTop: 10,
          }}
        >
          完整历史战绩与棋谱回放在「大厅 › 棋斋」查看
        </Text>
      </Scroll>
    </View>
  );
}
