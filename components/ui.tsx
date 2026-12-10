import { Text, View, computed, effect, signal, type Accessor } from "nsh";
import { gameMeta, type GameFamily } from "../lib/catalog";
import type { GameKind } from "../lib/gomoku";

/** 全局配色：暖木色棋盘 + 纸感背景 */
export const C = {
  bg: "#f7f2e8",
  surface: "#f1e9db",
  panel: "#fffdf9",
  panelActive: "#fbf3e5",
  ink: "#2b241c",
  muted: "#827668",
  line: "#e5dac8",
  accent: "#c0442c",
  accentSoft: "#f7e4de",
  success: "#2f7a58",
  successSoft: "rgba(47,122,88,0.11)",
  white: "#ffffff",
} as const;

export const FAMILY_COLORS: Record<
  GameFamily,
  { fg: string; bg: string; label: string }
> = {
  stone: { fg: "#2b241c", bg: "#efe6d8", label: "棋子" },
  chess: { fg: "#a83824", bg: "#f8e6df", label: "象棋" },
  race: { fg: "#286588", bg: "#e4eff5", label: "竞速" },
  war: { fg: "#2d6949", bg: "#e4f0e8", label: "暗棋" },
};

/** 各棋种独立标识徽章（用棋种字徽 + 家族色区分八大棋类） */
export function GameBadge(props: {
  kind: GameKind;
  size?: number;
  selected?: boolean;
}) {
  const size = computed(() => props.size ?? 32);
  const meta = computed(() => gameMeta(props.kind));
  const pal = computed(() => FAMILY_COLORS[meta().family]);
  return (
    <View
      style={{
        width: size(),
        height: size(),
        borderRadius: Math.round(size() * 0.3),
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: props.selected ? C.ink : pal().bg,
        borderWidth: 1,
        borderColor: props.selected ? C.ink : "rgba(43,36,28,0.08)",
      }}
    >
      <Text
        style={{
          fontSize: Math.round(size() * 0.48),
          fontWeight: "700",
          color: props.selected ? "#fdfaf3" : pal().fg,
        }}
      >
        {meta().glyph}
      </Text>
    </View>
  );
}

export function PressButton(props: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "default" | "primary" | "subtle" | "danger";
  grow?: boolean;
  hint?: string;
  subLabel?: string;
  testID?: string;
  size?: "small" | "default" | "large";
}) {
  const tone = computed(() => props.tone ?? "default");
  const bg = computed(() => {
    const t = tone();
    if (t === "primary") return C.ink;
    if (t === "danger") return C.accentSoft;
    if (t === "subtle") return "rgba(58,40,22,0.055)";
    return C.panel;
  });
  const fg = computed(() => {
    const t = tone();
    if (t === "primary") return "#fdfaf3";
    if (t === "danger") return C.accent;
    return C.ink;
  });
  const border = computed(() => {
    const t = tone();
    if (t === "primary" || t === "subtle") return 0;
    return 1;
  });

  return (
    <View
      role="button"
      testID={props.testID}
      accessibilityLabel={props.label}
      accessibilityHint={props.hint}
      accessibilityState={{ disabled: !!props.disabled }}
      disabled={!!props.disabled}
      onPress={props.onPress}
      style={{
        flexGrow: props.grow ? 1 : 0,
        flexBasis: props.grow ? 0 : "auto",
        paddingVertical:
          props.size === "large" ? 14 : props.size === "small" ? 6 : 10,
        paddingHorizontal: props.size === "small" ? 10 : 16,
        borderRadius: props.size === "small" ? 10 : 12,
        backgroundColor: bg(),
        borderWidth: border(),
        borderColor: tone() === "danger" ? "rgba(192,68,44,0.28)" : C.line,
        alignItems: "center",
        justifyContent: "center",
        boxShadow:
          tone() === "primary"
            ? "0 3px 8px rgba(58,40,22,0.20)"
            : tone() === "default"
              ? "0 1px 2px rgba(58,40,22,0.06)"
              : "none",
      }}
      activeStyle={{ opacity: 0.72 }}
      disabledStyle={{ opacity: 0.36 }}
    >
      <Text
        style={{
          fontSize:
            props.size === "large" ? 16.5 : props.size === "small" ? 12 : 14,
          fontWeight: props.size === "large" ? "700" : "600",
          color: fg(),
        }}
      >
        {props.label}
      </Text>
      <If when={props.subLabel}>
        <Text
          style={{
            fontSize: 10.5,
            fontWeight: "500",
            color: tone() === "primary" ? "#e9dfd2" : C.muted,
            marginTop: 2,
            textAlign: "center",
            fontVariant: ["tabular-nums"],
          }}
        >
          {props.subLabel}
        </Text>
      </If>
    </View>
  );
}

/** 需要连点两次才执行的按钮，用来防误触退出 / 清空 / 重开。 */
export function ConfirmButton(props: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  hint?: string;
  tone?: "default" | "primary" | "subtle" | "danger";
  grow?: boolean;
  testID?: string;
  confirmMs?: number;
  disabled?: boolean;
  size?: "small" | "default" | "large";
}) {
  const confirming = signal(false);

  effect(() => {
    if (!confirming()) return;
    const timer = setTimeout(
      () => confirming.set(false),
      props.confirmMs ?? 4000,
    );
    return () => clearTimeout(timer);
  });

  return (
    <PressButton
      label={confirming() ? props.confirmLabel : props.label}
      disabled={props.disabled}
      hint={confirming() ? "再点一次确认" : props.hint}
      tone={confirming() ? "danger" : props.tone}
      grow={props.grow}
      size={props.size}
      testID={props.testID}
      onPress={() => {
        if (props.disabled) return;
        if (!confirming()) {
          confirming.set(true);
          return;
        }
        confirming.set(false);
        props.onConfirm();
      }}
    />
  );
}

export function Segmented<T extends string>(props: {
  value: Accessor<T>;
  options: readonly { key: T; label: string }[];
  onChange: (key: T) => void;
  compact?: boolean;
  grow?: boolean;
  /** testID 前缀，默认 seg；同一屏放多组分段控件时用来避免重名 */
  idPrefix?: string;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        backgroundColor: "rgba(58,40,22,0.075)",
        borderRadius: 11,
        padding: 3,
        gap: 2,
        flexGrow: props.grow ? 1 : 0,
      }}
    >
      <Each of={props.options} key={(o) => o.key}>
        {(opt) => (
          <View
            role="button"
            testID={`${props.idPrefix ?? "seg"}-${opt().key}`}
            accessibilityLabel={opt().label}
            accessibilityState={{ selected: props.value() === opt().key }}
            onPress={() => props.onChange(opt().key)}
            style={{
              flexGrow: props.grow ? 1 : 0,
              flexBasis: props.grow ? 0 : "auto",
              alignItems: "center",
              justifyContent: "center",
              paddingVertical: props.compact ? 5 : 7,
              paddingHorizontal: props.compact ? 9 : 13,
              borderRadius: 9,
              backgroundColor:
                props.value() === opt().key ? C.panel : "transparent",
              boxShadow:
                props.value() === opt().key
                  ? "0 1px 3px rgba(58,40,22,0.16)"
                  : "none",
            }}
            activeStyle={{ opacity: 0.65 }}
          >
            <Text
              style={{
                fontSize: props.compact ? 12 : 13,
                fontWeight: "600",
                color: props.value() === opt().key ? C.ink : C.muted,
              }}
            >
              {opt().label}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** 统一的对局顶部栏：左侧返回大厅 + 棋种标题与状态，右侧规则与菜单。 */
export function GameHeader(props: {
  kind: GameKind;
  subtitle: string;
  onBack: () => void;
  onHelp: () => void;
  onMenu: () => void;
  backTestID?: string;
  helpTestID?: string;
  menuTestID?: string;
  compact?: boolean;
}) {
  const meta = computed(() => gameMeta(props.kind));
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        paddingTop: props.compact ? 4 : 8,
        paddingBottom: props.compact ? 2 : 4,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flex: 1,
          minWidth: 0,
        }}
      >
        <View
          role="button"
          testID={props.backTestID ?? "game-back"}
          accessibilityLabel="返回大厅"
          onPress={props.onBack}
          style={{
            height: 32,
            paddingHorizontal: 9,
            borderRadius: 10,
            backgroundColor: C.panel,
            borderWidth: 1,
            borderColor: C.line,
            alignItems: "center",
            justifyContent: "center",
          }}
          activeStyle={{ opacity: 0.68 }}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: C.ink }}>
            ‹ 大厅
          </Text>
        </View>
        <GameBadge kind={props.kind} size={props.compact ? 26 : 30} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontSize: props.compact ? 17 : 19,
              fontWeight: "700",
              color: C.ink,
              letterSpacing: 1,
              numberOfLines: 1,
            }}
          >
            {meta().name}
          </Text>
          <Text
            style={{
              fontSize: 10,
              fontWeight: "600",
              color: C.muted,
              marginTop: 1,
              numberOfLines: 1,
            }}
          >
            {props.subtitle}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <PressButton
          label="规则"
          testID={props.helpTestID ?? "game-help"}
          onPress={props.onHelp}
          size="small"
          tone="subtle"
        />
        <PressButton
          label="菜单"
          testID={props.menuTestID ?? "open-menu"}
          onPress={props.onMenu}
          size="small"
        />
      </View>
    </View>
  );
}

/** 棋子圆点（用于状态条、图例） */
export function StoneDot(props: {
  player: 1 | 2;
  size: number;
  dim?: boolean;
}) {
  return (
    <View
      style={{
        width: props.size,
        height: props.size,
        borderRadius: props.size / 2,
        backgroundColor: props.player === 1 ? "#17130f" : "#fbf9f4",
        borderWidth: props.player === 2 ? 1 : 0,
        borderColor: "#cfc6b6",
        opacity: props.dim ? 0.35 : 1,
      }}
    />
  );
}
