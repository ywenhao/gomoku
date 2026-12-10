/**
 * 围棋 AI：气、提子、打吃与位置价值启发式（零分配缓冲 + 局部战术复查）。
 *
 * 四档强度：
 * - 简单：在合法点里加权随机挑，给新手留机会。
 * - 普通：优先提子、救被打吃的棋，兼顾角边。
 * - 困难：取启发式最高分，避免自紧气与填自己的眼。
 * - 地狱：再向前看一手对手的局部+全局最佳应手，提子/打吃战术过滤且低延迟。
 *
 * 全部为纯计算，不泄露跨调用状态。
 */

import type { Difficulty, Player } from "./gomoku";
import {
  goNeighbors,
  goOther,
  goStars,
  playGo,
  type GoSize,
} from "./go";

export interface GoAiChoice {
  x: number;
  y: number;
  pass: boolean;
}

interface LevelConfig {
  width: number;
  deadlineMs: number;
  reply: number;
}

const LEVELS: Record<Difficulty, LevelConfig> = {
  easy: { width: 14, deadlineMs: 25, reply: 0 },
  normal: { width: 8, deadlineMs: 55, reply: 0 },
  hard: { width: 4, deadlineMs: 110, reply: 0 },
  hell: { width: 5, deadlineMs: 180, reply: 5 },
};

export interface GoMoveOptions {
  random?: () => number;
  deadlineMs?: number;
}

interface Candidate {
  i: number;
  x: number;
  y: number;
  value: number;
  captured: number;
}

const DIAG = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;

/* ------------------------------------------------------------------ */
/* 可复用零分配工作缓冲（单次调用内使用，绝不外泄）                      */
/* ------------------------------------------------------------------ */

const MAX_CELLS = 19 * 19;
const WORK_BOARD = new Uint8Array(MAX_CELLS);
const VIS_MARK = new Uint32Array(MAX_CELLS);
const LIB_MARK = new Uint32Array(MAX_CELLS);
const NEAR1 = new Uint8Array(MAX_CELLS);
const NEAR2 = new Uint8Array(MAX_CELLS);
const STACK = new Int16Array(MAX_CELLS);
const CAP_BUF = new Int16Array(MAX_CELLS);
let markSeq = 0;

function bumpMark(): number {
  markSeq = (markSeq + 1) >>> 0;
  if (markSeq === 0) {
    VIS_MARK.fill(0);
    LIB_MARK.fill(0);
    markSeq = 1;
  }
  return markSeq;
}

/** 统计棋块的子数、气数与最小索引（无数组分配）。 */
function measureGroup(
  board: Uint8Array,
  nbr: number[][],
  start: number,
  maxLibs = 8,
): { stones: number; libs: number; minId: number } {
  const color = board[start];
  const m = bumpMark();
  let head = 0;
  let tail = 0;
  let libs = 0;
  let minId = start;
  STACK[tail++] = start;
  VIS_MARK[start] = m;

  while (head < tail) {
    const at = STACK[head++];
    if (at < minId) minId = at;
    const adj = nbr[at];
    for (let k = 0; k < adj.length; k++) {
      const n = adj[k];
      const v = board[n];
      if (v === 0) {
        if (LIB_MARK[n] !== m) {
          LIB_MARK[n] = m;
          libs++;
        }
      } else if (v === color && VIS_MARK[n] !== m) {
        VIS_MARK[n] = m;
        STACK[tail++] = n;
      }
    }
    if (libs >= maxLibs && tail >= 12) break;
  }
  return { stones: tail, libs, minId };
}

/** 是否是自己的真眼（填进去通常等于自毁）。 */
function isEye(
  board: Uint8Array,
  nbr: number[][],
  size: number,
  i: number,
  player: Player,
): boolean {
  const adj = nbr[i];
  for (let k = 0; k < adj.length; k++) if (board[adj[k]] !== player) return false;

  const x = i % size;
  const y = (i - x) / size;
  let own = 0;
  let empty = 0;
  let edge = 0;
  for (let d = 0; d < 4; d++) {
    const nx = x + DIAG[d][0];
    const ny = y + DIAG[d][1];
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) {
      edge++;
      continue;
    }
    const v = board[ny * size + nx];
    if (v === player) own++;
    else if (v === 0) empty++;
    else return false;
  }
  if (edge >= 2) return own >= 1;
  if (edge === 1) return own >= 2;
  return own >= 2 && own + empty >= 3;
}

/** 两遍数组膨胀找所有距离已有棋子 ≤ 2 步的空点（零 Set 分配）。 */
function collectNearEmpty(
  board: Uint8Array,
  nbr: number[][],
  total: number,
): number[] {
  NEAR1.fill(0, 0, total);
  NEAR2.fill(0, 0, total);
  for (let i = 0; i < total; i++) {
    if (board[i] === 0) continue;
    const adj = nbr[i];
    for (let k = 0; k < adj.length; k++) {
      const n = adj[k];
      NEAR1[n] = 1;
      NEAR2[n] = 1;
    }
  }
  for (let i = 0; i < total; i++) {
    if (!NEAR1[i]) continue;
    const adj = nbr[i];
    for (let k = 0; k < adj.length; k++) NEAR2[adj[k]] = 1;
  }
  const out: number[] = [];
  for (let i = 0; i < total; i++) {
    if (NEAR2[i] && board[i] === 0) out.push(i);
  }
  return out;
}

/**
 * 原地试下并回滚的单点评分：不拷贝整盘数组，19 路 150 个候选点仅需数毫秒。
 */
function evaluatePoint(
  work: Uint8Array,
  nbr: number[][],
  size: number,
  stars: readonly [number, number][],
  player: Player,
  i: number,
  ko: number,
  stoneCount: number,
): Candidate | null {
  if (work[i] !== 0 || i === ko) return null;

  const opp = goOther(player);
  const adj = nbr[i];

  // 落子并提掉相邻无气敌块，记录提子以便原地回滚
  work[i] = player;
  let capCount = 0;

  for (let k = 0; k < adj.length; k++) {
    const start = adj[k];
    if (work[start] !== opp) continue;

    const m = bumpMark();
    let head = 0;
    let tail = 0;
    let hasLib = false;
    STACK[tail++] = start;
    VIS_MARK[start] = m;

    while (head < tail) {
      const at = STACK[head++];
      const nbs = nbr[at];
      for (let t = 0; t < nbs.length; t++) {
        const nb = nbs[t];
        const v = work[nb];
        if (v === 0) {
          hasLib = true;
          break;
        }
        if (v === opp && VIS_MARK[nb] !== m) {
          VIS_MARK[nb] = m;
          STACK[tail++] = nb;
        }
      }
      if (hasLib) break;
    }

    if (!hasLib) {
      for (let t = 0; t < tail; t++) {
        const s = STACK[t];
        work[s] = 0;
        CAP_BUF[capCount++] = s;
      }
    }
  }

  // 检查己方棋块的气（自杀点直接撤销返回 null）
  const own = measureGroup(work, nbr, i, 8);
  if (own.libs === 0) {
    work[i] = 0;
    for (let t = 0; t < capCount; t++) work[CAP_BUF[t]] = opp;
    return null;
  }

  let value = capCount * 145;
  if (capCount > 0) value += 30;

  value += Math.min(own.libs, 7) * 4.2;
  if (own.libs === 1 && capCount === 0) value -= 62;
  else if (own.libs === 2) value -= 3;
  if (own.stones > 1) value += Math.min(own.stones, 10) * 1.6;

  // 统计相邻己块连接与打吃敌块（最多 4 个邻居，用 4 个局部变量去重，零 Set 分配）
  let ownAdj = 0;
  let seenOwn0 = -1,
    seenOwn1 = -1,
    seenOwn2 = -1;
  let seenOpp0 = -1,
    seenOpp1 = -1,
    seenOpp2 = -1;

  for (let k = 0; k < adj.length; k++) {
    const n = adj[k];
    const v = work[n];
    if (v === player) {
      ownAdj++;
      const g = measureGroup(work, nbr, n, 3);
      if (g.minId !== seenOwn0 && g.minId !== seenOwn1 && g.minId !== seenOwn2) {
        if (seenOwn0 < 0) seenOwn0 = g.minId;
        else if (seenOwn1 < 0) seenOwn1 = g.minId;
        else seenOwn2 = g.minId;
        if (g.libs === 1) value += 8;
      }
    } else if (v === opp) {
      const g = measureGroup(work, nbr, n, 3);
      if (g.minId !== seenOpp0 && g.minId !== seenOpp1 && g.minId !== seenOpp2) {
        if (seenOpp0 < 0) seenOpp0 = g.minId;
        else if (seenOpp1 < 0) seenOpp1 = g.minId;
        else seenOpp2 = g.minId;
        if (g.libs === 1) value += 23 + Math.min(g.stones, 5) * 2;
        else if (g.libs === 2) value += 4;
      }
    }
  }
  if (ownAdj >= 2) value += 7;

  // 回滚落子与提子（保持 work 与入参一致）
  work[i] = 0;
  for (let t = 0; t < capCount; t++) work[CAP_BUF[t]] = opp;

  // 不填自己的真眼
  if (capCount === 0 && isEye(work, nbr, size, i, player)) value -= 260;

  const x = i % size;
  const y = (i - x) / size;
  const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
  if (edge === 0) value -= 12;
  else if (edge === 1) value -= 2;
  else if (edge === 2 || edge === 3) value += 7;
  else value += 1;

  if (stoneCount < Math.max(10, size / 2)) {
    let corner = 99;
    for (let s = 0; s < stars.length; s++) {
      const d = Math.max(Math.abs(x - stars[s][0]), Math.abs(y - stars[s][1]));
      if (d < corner) corner = d;
    }
    value += Math.max(0, 12 - corner * 4);
  }

  return { i, x, y, value, captured: capCount };
}

function scorePoints(
  work: Uint8Array,
  size: GoSize,
  player: Player,
  ko: number,
  points: readonly number[],
  stoneCount: number,
  width: number,
  deadline: number,
): Candidate[] {
  const nbr = goNeighbors(size);
  const stars = goStars(size);
  const list: Candidate[] = [];
  for (let k = 0; k < points.length; k++) {
    if ((k & 15) === 15 && Date.now() > deadline && list.length > 0) break;
    const c = evaluatePoint(work, nbr, size, stars, player, points[k], ko, stoneCount);
    if (c) list.push(c);
  }
  list.sort((a, b) => b.value - a.value);
  if (list.length > width) list.length = width;
  return list;
}

function pickWeighted(
  list: readonly Candidate[],
  random: () => number,
): Candidate {
  const top = list.slice(0, Math.min(6, list.length));
  if (top.length === 1) return top[0];
  let total = 0;
  for (let i = 0; i < top.length; i++) total += Math.max(1, 7 - i * 1.4);
  let r = random() * total;
  for (let i = 0; i < top.length; i++) {
    r -= Math.max(1, 7 - i * 1.4);
    if (r <= 0) return top[i];
  }
  return top[0];
}

/**
 * 选择一手。棋盘上没有合法点或只剩自己的眼时返回 pass。
 */
export function findGoMove(
  board: readonly number[],
  size: GoSize,
  player: Player,
  level: Difficulty,
  ko = -1,
  options?: GoMoveOptions,
): GoAiChoice {
  const config = LEVELS[level] ?? LEVELS.normal;
  const random = options?.random ?? Math.random;
  const deadline = Date.now() + (options?.deadlineMs ?? config.deadlineMs);
  const total = size * size;
  const nbr = goNeighbors(size);

  let stoneCount = 0;
  for (let i = 0; i < total; i++) {
    const v = board[i];
    WORK_BOARD[i] = v;
    if (v !== 0) stoneCount++;
  }

  let points: number[];
  if (stoneCount === 0) {
    const stars = goStars(size);
    points = stars.map(([x, y]) => y * size + x);
    const center = Math.floor((size - 1) / 2);
    const mid = center * size + center;
    if (!points.includes(mid)) points.push(mid);
  } else {
    points = collectNearEmpty(WORK_BOARD, nbr, total);
  }

  const list = scorePoints(
    WORK_BOARD,
    size,
    player,
    ko,
    points,
    stoneCount,
    Math.max(config.width, 8),
    deadline,
  );
  if (list.length === 0) return { x: -1, y: -1, pass: true };

  if (level === "easy") {
    const pick = pickWeighted(list, random);
    return { x: pick.x, y: pick.y, pass: false };
  }
  if (level === "normal") {
    const pick = pickWeighted(list.slice(0, config.width), random);
    return { x: pick.x, y: pick.y, pass: false };
  }

  if (level === "hell") {
    // 预筛对手全局前 6 强点，复查时只看「局部 2 步邻域 + 对手全局强点」，避免 19 路重复全盘扫描
    const opp = goOther(player);
    const globalOpp = scorePoints(
      WORK_BOARD,
      size,
      opp,
      -1,
      points,
      stoneCount,
      6,
      deadline,
    );
    const replyScratch = new Uint8Array(total);
    const replyWork = new Uint8Array(total);
    const stars = goStars(size);

    let best = list[0];
    let bestScore = -Infinity;
    const width = Math.min(list.length, config.reply);

    for (let n = 0; n < width; n++) {
      if (Date.now() > deadline) break;
      const c = list[n];
      const played = playGo(board, size, c.x, c.y, player, ko);
      if (!played.ok) continue;

      for (let idx = 0; idx < total; idx++) replyWork[idx] = played.board[idx];
      replyScratch.fill(0);

      // 收集对手候选：落点附近 2 步 + 被提子点 + 全局强点
      const replyPoints: number[] = [];
      const addPt = (pt: number) => {
        if (replyWork[pt] === 0 && !replyScratch[pt]) {
          replyScratch[pt] = 1;
          replyPoints.push(pt);
        }
      };
      for (let g = 0; g < globalOpp.length; g++) addPt(globalOpp[g].i);
      for (let cap = 0; cap < played.captured.length; cap++) addPt(played.captured[cap]);
      const adj1 = nbr[c.i];
      for (let a = 0; a < adj1.length; a++) {
        const p1 = adj1[a];
        addPt(p1);
        const adj2 = nbr[p1];
        for (let b = 0; b < adj2.length; b++) addPt(adj2[b]);
      }

      let threat = 0;
      for (let r = 0; r < replyPoints.length; r++) {
        if ((r & 7) === 7 && Date.now() > deadline) break;
        const evalReply = evaluatePoint(
          replyWork,
          nbr,
          size,
          stars,
          opp,
          replyPoints[r],
          played.ko,
          stoneCount + 1,
        );
        if (evalReply && evalReply.value > threat) threat = evalReply.value;
      }

      const safety = threat > 100 ? threat * 0.9 : 0;
      const score = c.value - safety + (n === 0 ? 2 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best.value < -180 && list.length <= 2) {
      return { x: -1, y: -1, pass: true };
    }
    return { x: best.x, y: best.y, pass: false };
  }

  // hard：在最高分附近做一次提子确认，避免漏掉立刻能提的大块
  const best = list[0];
  const capture = list.find((c) => c.captured >= 2);
  if (capture && capture.value >= best.value - 8) {
    return { x: capture.x, y: capture.y, pass: false };
  }
  if (best.value < -180 && list.length <= 2) {
    return { x: -1, y: -1, pass: true };
  }
  return { x: best.x, y: best.y, pass: false };
}

/** 兜底：任意合法点；没有则虚手。 */
export function fallbackGoMove(
  board: readonly number[],
  size: number,
  player: Player,
  ko = -1,
): GoAiChoice {
  for (let i = 0; i < board.length; i++) {
    if (board[i] !== 0) continue;
    const x = i % size;
    const y = (i - x) / size;
    if (playGo(board, size, x, y, player, ko).ok) {
      return { x, y, pass: false };
    }
  }
  return { x: -1, y: -1, pass: true };
}
