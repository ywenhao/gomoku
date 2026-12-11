/**
 * 五子棋 AI：增量棋型评估 + Zobrist 置换表 + alpha-beta 搜索 + VCF（连续冲四）战术。
 * 全部为纯计算，每次调用独立，不泄露跨调用状态。
 *
 * 强度分档：
 * - 简单：在候选中随机挑点，给新手留机会。
 * - 普通：2 层搜索，能看一步攻防。
 * - 困难：迭代加深 + 置换表 + VCF，能算连续冲四与双威胁。
 * - 地狱：更深迭代加深 + VCF 攻防过滤，兼顾高强度与快速响应。
 */

import { CELL_COUNT, SIZE, type Difficulty, type Player } from "./gomoku";

const N = SIZE;
const FIVE = 10_000_000;
/** 判定“这一手直接成五”的阈值 */
const WIN_MOVE = 5_000_000;
/** 至少含有一个“四”窗口的最低分数 */
const FOUR_THRESHOLD = 110_000;

const DX = [1, 0, 1, 1] as const;
const DY = [0, 1, 1, -1] as const;

/* ------------------------------------------------------------------ */
/* 预计算表：首次需要五子棋 AI 时惰性初始化，避免阻塞应用冷启动           */
/* ------------------------------------------------------------------ */

const NEIGH1: Int16Array[] = [];
const NEIGH2: Int16Array[] = [];

/** 每个点四个方向的 9 格射线（相对偏移 -4..4），出界记 -1。 */
let RAYS!: Int16Array;

/** 固定种子的 Zobrist 随机数，保证同局面哈希可复现。 */
let ZOB_HI!: Uint32Array;
let ZOB_LO!: Uint32Array;
const ZOB_TURN_HI = 0x9e3779b9;
const ZOB_TURN_LO = 0x85ebca6b;

/* ------------------------------------------------------------------ */
/* 固定大小置换表（按调用代次隔离，无跨调用状态残留）                    */
/* ------------------------------------------------------------------ */

const TT_BITS = 14;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

let ttGenArr!: Uint32Array;
let ttKeyHi!: Uint32Array;
let ttKeyLo!: Uint32Array;
let ttDepth!: Int8Array;
let ttFlag!: Uint8Array;
let ttMove!: Int16Array;
let ttScore!: Int32Array;
let currentGen = 0;

function resetTt(): number {
  currentGen = (currentGen + 1) >>> 0;
  if (currentGen === 0) {
    ttGenArr.fill(0);
    currentGen = 1;
  }
  return currentGen;
}

/* ------------------------------------------------------------------ */
/* 单点单方向查表评分（中心格恒为己方，故仅需 4^8 = 65536 项）           */
/* ------------------------------------------------------------------ */

const WINDOW_SCORE = [0, 6, 220, 6_000, 120_000, FIVE];
let PATTERN_SCORE!: Int32Array;
let MOVE_IDX_POOL!: Int16Array[];
let MOVE_VAL_POOL!: Float64Array[];
let tablesReady = false;

const MAX_PLY = 16;

function ensureTables(): void {
  if (tablesReady) return;
  tablesReady = true;

  RAYS = new Int16Array(4 * CELL_COUNT * 9);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const a: number[] = [];
      const b: number[] = [];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
          const j = ny * N + nx;
          b.push(j);
          if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) a.push(j);
        }
      }
      NEIGH1.push(Int16Array.from(a));
      NEIGH2.push(Int16Array.from(b));

      const i = y * N + x;
      for (let d = 0; d < 4; d++) {
        const base = (d * CELL_COUNT + i) * 9;
        for (let k = 0; k < 9; k++) {
          const nx = x + DX[d] * (k - 4);
          const ny = y + DY[d] * (k - 4);
          RAYS[base + k] =
            nx < 0 || ny < 0 || nx >= N || ny >= N ? -1 : ny * N + nx;
        }
      }
    }
  }

  ZOB_HI = new Uint32Array(3 * CELL_COUNT);
  ZOB_LO = new Uint32Array(3 * CELL_COUNT);
  let s = 0x243f6a88;
  const nextU32 = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  for (let i = 0; i < 3 * CELL_COUNT; i++) {
    ZOB_HI[i] = nextU32();
    ZOB_LO[i] = nextU32();
  }

  ttGenArr = new Uint32Array(TT_SIZE);
  ttKeyHi = new Uint32Array(TT_SIZE);
  ttKeyLo = new Uint32Array(TT_SIZE);
  ttDepth = new Int8Array(TT_SIZE);
  ttFlag = new Uint8Array(TT_SIZE);
  ttMove = new Int16Array(TT_SIZE);
  ttScore = new Int32Array(TT_SIZE);

  MOVE_IDX_POOL = Array.from({ length: MAX_PLY }, () => new Int16Array(16));
  MOVE_VAL_POOL = Array.from({ length: MAX_PLY }, () => new Float64Array(16));

  // 预计算右半段 (c5,c6,c7,c8) 的窗口计数，将 65536 项初始化压缩为纯算术运算
  const r1Arr = new Int8Array(256);
  const r2Arr = new Int8Array(256);
  const r3Arr = new Int8Array(256);
  const rw4Arr = new Int32Array(256);
  for (let right = 0; right < 256; right++) {
    const c5 = (right >> 6) & 3;
    const c6 = (right >> 4) & 3;
    const c7 = (right >> 2) & 3;
    const c8 = right & 3;
    const b5 = c5 >= 2;
    const b6 = b5 || c6 >= 2;
    const b7 = b6 || c7 >= 2;
    const b8 = b7 || c8 >= 2;
    const n5 = c5 === 1 ? 1 : 0;
    const n6 = n5 + (c6 === 1 ? 1 : 0);
    const n7 = n6 + (c7 === 1 ? 1 : 0);
    const n8 = n7 + (c8 === 1 ? 1 : 0);
    r1Arr[right] = b5 ? -1 : n5;
    r2Arr[right] = b6 ? -1 : n6;
    r3Arr[right] = b7 ? -1 : n7;
    rw4Arr[right] = b8 ? 0 : WINDOW_SCORE[1 + n8];
  }

  PATTERN_SCORE = new Int32Array(1 << 16);
  for (let left = 0; left < 256; left++) {
    const c0 = (left >> 6) & 3;
    const c1 = (left >> 4) & 3;
    const c2 = (left >> 2) & 3;
    const c3 = left & 3;
    const b3 = c3 >= 2;
    const b2 = b3 || c2 >= 2;
    const b1 = b2 || c1 >= 2;
    const b0 = b1 || c0 >= 2;
    const n3 = c3 === 1 ? 1 : 0;
    const n2 = n3 + (c2 === 1 ? 1 : 0);
    const n1 = n2 + (c1 === 1 ? 1 : 0);
    const n0 = n1 + (c0 === 1 ? 1 : 0);
    const lw0 = b0 ? 0 : WINDOW_SCORE[1 + n0];
    const l1 = b1 ? -1 : n1;
    const l2 = b2 ? -1 : n2;
    const l3 = b3 ? -1 : n3;
    const base = left << 8;
    for (let right = 0; right < 256; right++) {
      let total = lw0 + rw4Arr[right];
      if (l1 >= 0 && r1Arr[right] >= 0) total += WINDOW_SCORE[1 + l1 + r1Arr[right]];
      if (l2 >= 0 && r2Arr[right] >= 0) total += WINDOW_SCORE[1 + l2 + r2Arr[right]];
      if (l3 >= 0 && r3Arr[right] >= 0) total += WINDOW_SCORE[1 + l3 + r3Arr[right]];
      PATTERN_SCORE[base | right] = total;
    }
  }
}

const MAP_ONE = Uint8Array.from([0, 1, 2]);
const MAP_TWO = Uint8Array.from([0, 2, 1]);

/* ------------------------------------------------------------------ */
/* 增量搜索棋盘状态                                                     */
/* ------------------------------------------------------------------ */

interface SearchState {
  b: Uint8Array;
  n1: Uint8Array;
  n2: Uint8Array;
  /** 每个空点在各方向上对黑方(1)/白方(2)的评分 */
  ds1: Int32Array;
  ds2: Int32Array;
  /** 每个空点四个方向总分 */
  s1: Int32Array;
  s2: Int32Array;
  hashHi: number;
  hashLo: number;
  gen: number;
}

/** 计算空点 i 在单个方向 d 上对双方(1/2)的棋型分并增量更新总分。 */
function updateDirScore(st: SearchState, i: number, d: number): void {
  const b = st.b;
  const base = (d * CELL_COUNT + i) * 9;
  let c1 = 0;
  let c2 = 0;

  for (let k = 0; k < 4; k++) {
    const j = RAYS[base + k];
    if (j < 0) {
      c1 = (c1 << 2) | 3;
      c2 = (c2 << 2) | 3;
    } else {
      const v = b[j];
      c1 = (c1 << 2) | MAP_ONE[v];
      c2 = (c2 << 2) | MAP_TWO[v];
    }
  }
  for (let k = 5; k < 9; k++) {
    const j = RAYS[base + k];
    if (j < 0) {
      c1 = (c1 << 2) | 3;
      c2 = (c2 << 2) | 3;
    } else {
      const v = b[j];
      c1 = (c1 << 2) | MAP_ONE[v];
      c2 = (c2 << 2) | MAP_TWO[v];
    }
  }

  const slot = d * CELL_COUNT + i;
  const v1 = PATTERN_SCORE[c1];
  const v2 = PATTERN_SCORE[c2];
  st.s1[i] += v1 - st.ds1[slot];
  st.s2[i] += v2 - st.ds2[slot];
  st.ds1[slot] = v1;
  st.ds2[slot] = v2;
}

function initState(board: readonly number[]): SearchState {
  ensureTables();
  const b = Uint8Array.from(board);
  const n1 = new Uint8Array(CELL_COUNT);
  const n2 = new Uint8Array(CELL_COUNT);
  const ds1 = new Int32Array(4 * CELL_COUNT);
  const ds2 = new Int32Array(4 * CELL_COUNT);
  const s1 = new Int32Array(CELL_COUNT);
  const s2 = new Int32Array(CELL_COUNT);
  let hashHi = 0;
  let hashLo = 0;

  for (let i = 0; i < CELL_COUNT; i++) {
    const p = b[i];
    if (p === 0) continue;
    hashHi = (hashHi ^ ZOB_HI[p * CELL_COUNT + i]) >>> 0;
    hashLo = (hashLo ^ ZOB_LO[p * CELL_COUNT + i]) >>> 0;
    const a = NEIGH1[i];
    for (let k = 0; k < a.length; k++) n1[a[k]]++;
    const c = NEIGH2[i];
    for (let k = 0; k < c.length; k++) n2[c[k]]++;
  }

  const st: SearchState = {
    b,
    n1,
    n2,
    ds1,
    ds2,
    s1,
    s2,
    hashHi,
    hashLo,
    gen: resetTt(),
  };

  for (let i = 0; i < CELL_COUNT; i++) {
    if (b[i] !== 0) continue;
    for (let d = 0; d < 4; d++) updateDirScore(st, i, d);
  }
  return st;
}

function place(st: SearchState, i: number, p: number): void {
  const b = st.b;
  b[i] = p;
  st.s1[i] = 0;
  st.s2[i] = 0;
  for (let d = 0; d < 4; d++) {
    const slot = d * CELL_COUNT + i;
    st.ds1[slot] = 0;
    st.ds2[slot] = 0;
  }

  st.hashHi = (st.hashHi ^ ZOB_HI[p * CELL_COUNT + i]) >>> 0;
  st.hashLo = (st.hashLo ^ ZOB_LO[p * CELL_COUNT + i]) >>> 0;

  const a = NEIGH1[i];
  const n1 = st.n1;
  for (let k = 0; k < a.length; k++) n1[a[k]]++;
  const c = NEIGH2[i];
  const n2 = st.n2;
  for (let k = 0; k < c.length; k++) n2[c[k]]++;

  // 只刷新 i 四个方向射线上的空点（每方向最多 8 格，且只算对应的单方向）
  for (let d = 0; d < 4; d++) {
    const base = (d * CELL_COUNT + i) * 9;
    for (let k = 0; k < 4; k++) {
      const j = RAYS[base + k];
      if (j >= 0 && b[j] === 0) updateDirScore(st, j, d);
    }
    for (let k = 5; k < 9; k++) {
      const j = RAYS[base + k];
      if (j >= 0 && b[j] === 0) updateDirScore(st, j, d);
    }
  }
}

function unplace(st: SearchState, i: number): void {
  const b = st.b;
  const p = b[i];
  b[i] = 0;

  st.hashHi = (st.hashHi ^ ZOB_HI[p * CELL_COUNT + i]) >>> 0;
  st.hashLo = (st.hashLo ^ ZOB_LO[p * CELL_COUNT + i]) >>> 0;

  const a = NEIGH1[i];
  const n1 = st.n1;
  for (let k = 0; k < a.length; k++) n1[a[k]]--;
  const c = NEIGH2[i];
  const n2 = st.n2;
  for (let k = 0; k < c.length; k++) n2[c[k]]--;

  for (let d = 0; d < 4; d++) updateDirScore(st, i, d);
  for (let d = 0; d < 4; d++) {
    const base = (d * CELL_COUNT + i) * 9;
    for (let k = 0; k < 4; k++) {
      const j = RAYS[base + k];
      if (j >= 0 && b[j] === 0) updateDirScore(st, j, d);
    }
    for (let k = 5; k < 9; k++) {
      const j = RAYS[base + k];
      if (j >= 0 && b[j] === 0) updateDirScore(st, j, d);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 零分配棋型与威胁检测                                                 */
/* ------------------------------------------------------------------ */

function winsAt(b: Uint8Array, i: number, p: number): boolean {
  const x = i % N;
  const y = (i - x) / N;
  for (let d = 0; d < 4; d++) {
    const dx = DX[d];
    const dy = DY[d];
    let run = 1;
    for (let sign = 1; sign >= -1; sign -= 2) {
      for (let k = 1; k <= 5; k++) {
        const nx = x + dx * k * sign;
        const ny = y + dy * k * sign;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) break;
        if (b[ny * N + nx] !== p) break;
        run++;
      }
    }
    if (run >= 5) return true;
  }
  return false;
}

/** 落子在 i 后（b[i] 已经是 p），计算新形成的冲四点数量，写入 outFours。返回 -1 表示已直接成五。 */
function countFoursAt(
  b: Uint8Array,
  i: number,
  p: number,
  outFours: Int16Array,
): number {
  if (winsAt(b, i, p)) return -1;
  let count = 0;

  for (let d = 0; d < 4; d++) {
    const base = (d * CELL_COUNT + i) * 9;
    for (let s = 0; s <= 4; s++) {
      let own = 0;
      let empty = 0;
      let emptyAt = -1;
      let blocked = false;

      for (let k = s; k < s + 5; k++) {
        const j = RAYS[base + k];
        if (j < 0) {
          blocked = true;
          break;
        }
        const v = b[j];
        if (v === 0) {
          empty++;
          emptyAt = j;
        } else if (v !== p) {
          blocked = true;
          break;
        } else {
          own++;
        }
      }

      if (!blocked && own === 4 && empty === 1) {
        let dup = false;
        for (let t = 0; t < count; t++) {
          if (outFours[t] === emptyAt) {
            dup = true;
            break;
          }
        }
        if (!dup && count < outFours.length) {
          outFours[count++] = emptyAt;
        }
      }
    }
  }
  return count;
}

/** 测试 p 落在空点 i 能否形成活四/双四（两个及以上不同成五点）。 */
const SCRATCH_FOURS = new Int16Array(8);

function makesOpenFour(st: SearchState, i: number, p: number): boolean {
  const b = st.b;
  b[i] = p;
  const cnt = countFoursAt(b, i, p, SCRATCH_FOURS);
  b[i] = 0;
  return cnt < 0 || cnt >= 2;
}

/* ------------------------------------------------------------------ */
/* 轻量候选收集与叶子静态评估                                           */
/* ------------------------------------------------------------------ */

const DEFENSE = 0.94;

interface EvalSummary {
  my0: number;
  my1: number;
  my2: number;
  th0: number;
  th1: number;
  th2: number;
  hasAny: boolean;
}

const EVAL_SCRATCH: EvalSummary = {
  my0: 0,
  my1: 0,
  my2: 0,
  th0: 0,
  th1: 0,
  th2: 0,
  hasAny: false,
};

function scanTopScores(st: SearchState, p: number): EvalSummary {
  const b = st.b;
  const n2 = st.n2;
  const myS = p === 1 ? st.s1 : st.s2;
  const thS = p === 1 ? st.s2 : st.s1;
  let my0 = 0,
    my1 = 0,
    my2 = 0;
  let th0 = 0,
    th1 = 0,
    th2 = 0;
  let hasAny = false;

  for (let i = 0; i < CELL_COUNT; i++) {
    if (b[i] !== 0 || n2[i] === 0) continue;
    hasAny = true;
    const my = myS[i];
    if (my > my2) {
      if (my > my0) {
        my2 = my1;
        my1 = my0;
        my0 = my;
      } else if (my > my1) {
        my2 = my1;
        my1 = my;
      } else {
        my2 = my;
      }
    }
    const th = thS[i];
    if (th > th2) {
      if (th > th0) {
        th2 = th1;
        th1 = th0;
        th0 = th;
      } else if (th > th1) {
        th2 = th1;
        th1 = th;
      } else {
        th2 = th;
      }
    }
  }

  EVAL_SCRATCH.my0 = my0;
  EVAL_SCRATCH.my1 = my1;
  EVAL_SCRATCH.my2 = my2;
  EVAL_SCRATCH.th0 = th0;
  EVAL_SCRATCH.th1 = th1;
  EVAL_SCRATCH.th2 = th2;
  EVAL_SCRATCH.hasAny = hasAny;
  return EVAL_SCRATCH;
}

function evalSummary(s: EvalSummary): number {
  const my = s.my0 + s.my1 * 0.34 + s.my2 * 0.14;
  const th = s.th0 + s.th1 * 0.42 + s.th2 * 0.18;
  return my - th * 1.1;
}

/** 收集前 limit 个最高分候选点（直接用插入排序维护小顶集合，避免全量对象分配与 sort）。 */
function collectTopMoves(
  st: SearchState,
  p: number,
  limit: number,
  hashMove: number,
  outIdx: Int16Array,
  outVal: Float64Array,
): number {
  const b = st.b;
  const n2 = st.n2;
  const myS = p === 1 ? st.s1 : st.s2;
  const thS = p === 1 ? st.s2 : st.s1;
  let len = 0;

  for (let i = 0; i < CELL_COUNT; i++) {
    if (b[i] !== 0 || n2[i] === 0) continue;
    const score =
      i === hashMove ? 1e12 : myS[i] + thS[i] * DEFENSE;
    if (len < limit) {
      let pos = len++;
      while (pos > 0 && outVal[pos - 1] < score) {
        outVal[pos] = outVal[pos - 1];
        outIdx[pos] = outIdx[pos - 1];
        pos--;
      }
      outVal[pos] = score;
      outIdx[pos] = i;
    } else if (score > outVal[len - 1]) {
      let pos = len - 1;
      while (pos > 0 && outVal[pos - 1] < score) {
        outVal[pos] = outVal[pos - 1];
        outIdx[pos] = outIdx[pos - 1];
        pos--;
      }
      outVal[pos] = score;
      outIdx[pos] = i;
    }
  }
  return len;
}

/* ------------------------------------------------------------------ */
/* VCF：连续冲四取胜（基于增量缓存点分，零 Set 分配）                    */
/* ------------------------------------------------------------------ */

interface VcfCtx {
  nodes: number;
  maxNodes: number;
  deadline: number;
  aborted: boolean;
}

function outOfVcfBudget(ctx: VcfCtx): boolean {
  if (ctx.aborted) return true;
  if (ctx.nodes > ctx.maxNodes) {
    ctx.aborted = true;
    return true;
  }
  if ((ctx.nodes & 15) === 0 && Date.now() > ctx.deadline) {
    ctx.aborted = true;
    return true;
  }
  return false;
}

function vcfSearch(
  st: SearchState,
  attacker: number,
  depth: number,
  ctx: VcfCtx,
): AiChoice[] | null {
  ctx.nodes++;
  if (outOfVcfBudget(ctx)) return null;

  const b = st.b;
  const n1 = st.n1;
  const opp = 3 - attacker;
  const myS = attacker === 1 ? st.s1 : st.s2;
  const oppS = attacker === 1 ? st.s2 : st.s1;

  // 1) 自己能直接成五（利用缓存分数过滤，几乎零开销）
  let oppWin1 = -1;
  let oppWinCount = 0;
  for (let i = 0; i < CELL_COUNT; i++) {
    if (b[i] !== 0 || n1[i] === 0) continue;
    if (myS[i] >= WIN_MOVE) return [point(i)];
    if (oppS[i] >= WIN_MOVE) {
      oppWin1 = i;
      oppWinCount++;
    }
  }

  if (depth <= 0) return null;
  if (oppWinCount >= 2) return null;
  const forcedBlock = oppWinCount === 1 ? oppWin1 : -1;

  // 2) 只检查缓存分 >= FOUR_THRESHOLD 的冲四候选点（通常仅 0~4 个）
  const foursBuf = new Int16Array(8);
  const candidates: number[] = [];
  if (forcedBlock >= 0) {
    if (myS[forcedBlock] >= FOUR_THRESHOLD) candidates.push(forcedBlock);
  } else {
    for (let i = 0; i < CELL_COUNT; i++) {
      if (b[i] !== 0 || n1[i] === 0) continue;
      if (myS[i] >= FOUR_THRESHOLD) candidates.push(i);
    }
  }

  for (let c = 0; c < candidates.length; c++) {
    const i = candidates[c];
    place(st, i, attacker);
    const cnt = countFoursAt(b, i, attacker, foursBuf);

    if (cnt < 0) {
      unplace(st, i);
      return [point(i)];
    }
    if (cnt === 0) {
      unplace(st, i);
      continue;
    }

    // 检查对手是否已有立即成五点
    let oppCanWin = false;
    for (let j = 0; j < CELL_COUNT; j++) {
      if (b[j] === 0 && n1[j] > 0 && oppS[j] >= WIN_MOVE) {
        oppCanWin = true;
        break;
      }
    }
    if (oppCanWin) {
      unplace(st, i);
      continue;
    }

    // 活四/双四：两个及以上成五点，必胜
    if (cnt >= 2) {
      unplace(st, i);
      return [point(i)];
    }

    const block = foursBuf[0];
    place(st, block, opp);
    const rest = vcfSearch(st, attacker, depth - 1, ctx);
    unplace(st, block);
    unplace(st, i);

    if (rest) return [point(i), ...rest];
    if (ctx.aborted) return null;
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Alpha-Beta Negamax + 置换表                                         */
/* ------------------------------------------------------------------ */

interface Ctx {
  nodes: number;
  maxNodes: number;
  deadline: number;
  aborted: boolean;
}

function outOfBudget(ctx: Ctx): boolean {
  if (ctx.aborted) return true;
  if (ctx.nodes > ctx.maxNodes) {
    ctx.aborted = true;
    return true;
  }
  if ((ctx.nodes & 31) === 0 && Date.now() > ctx.deadline) {
    ctx.aborted = true;
    return true;
  }
  return false;
}

function negamax(
  st: SearchState,
  p: number,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  ctx: Ctx,
): number {
  ctx.nodes++;
  if (outOfBudget(ctx)) return 0;

  const origAlpha = alpha;
  const keyHi = p === 1 ? st.hashHi : (st.hashHi ^ ZOB_TURN_HI) >>> 0;
  const keyLo = p === 1 ? st.hashLo : (st.hashLo ^ ZOB_TURN_LO) >>> 0;
  const ttIdx = keyLo & TT_MASK;
  let hashMove = -1;

  if (
    ttGenArr[ttIdx] === st.gen &&
    ttKeyHi[ttIdx] === keyHi &&
    ttKeyLo[ttIdx] === keyLo
  ) {
    hashMove = ttMove[ttIdx];
    if (ttDepth[ttIdx] >= depth) {
      const f = ttFlag[ttIdx];
      const sc = ttScore[ttIdx];
      if (f === TT_EXACT) return sc;
      if (f === TT_LOWER) {
        if (sc > alpha) alpha = sc;
      } else if (f === TT_UPPER) {
        if (sc < beta) beta = sc;
      }
      if (alpha >= beta) return sc;
    }
  }

  const opp = 3 - p;
  const top = scanTopScores(st, p);
  if (!top.hasAny) return 0;

  // 自己能直接成五
  if (top.my0 >= WIN_MOVE) return FIVE + depth * 10_000;

  const b = st.b;
  const n2 = st.n2;
  const myS = p === 1 ? st.s1 : st.s2;
  const thS = p === 1 ? st.s2 : st.s1;

  // 对手有成五点：必须堵
  if (top.th0 >= WIN_MOVE) {
    let block1 = -1;
    let blockCount = 0;
    for (let i = 0; i < CELL_COUNT; i++) {
      if (b[i] === 0 && n2[i] > 0 && thS[i] >= WIN_MOVE) {
        block1 = i;
        blockCount++;
        if (blockCount >= 2) return -(FIVE + depth * 10_000);
      }
    }
    if (block1 >= 0) {
      place(st, block1, p);
      let v: number;
      if (depth === 0 || outOfBudget(ctx)) {
        v = -evalSummary(scanTopScores(st, opp));
      } else {
        v = -negamax(st, opp, depth - 1, ply + 1, -beta, -alpha, ctx);
      }
      unplace(st, block1);
      return v;
    }
  }

  // 自己能做活四/双四：等价必胜
  if (top.my0 >= FOUR_THRESHOLD) {
    for (let i = 0; i < CELL_COUNT; i++) {
      if (b[i] === 0 && n2[i] > 0 && myS[i] >= FOUR_THRESHOLD) {
        if (makesOpenFour(st, i, p)) return FIVE + depth * 10_000;
      }
    }
  }

  // 对手下一步能做活四：必须占住危险点
  let forcedCount = 0;
  const idxBuf = MOVE_IDX_POOL[ply < MAX_PLY ? ply : MAX_PLY - 1];
  const valBuf = MOVE_VAL_POOL[ply < MAX_PLY ? ply : MAX_PLY - 1];

  if (top.th0 >= FOUR_THRESHOLD) {
    for (let i = 0; i < CELL_COUNT; i++) {
      if (b[i] === 0 && n2[i] > 0 && thS[i] >= FOUR_THRESHOLD) {
        if (makesOpenFour(st, i, opp)) {
          if (forcedCount < idxBuf.length) idxBuf[forcedCount++] = i;
        }
      }
    }
    if (forcedCount > 0 && (depth === 0 || outOfBudget(ctx))) {
      let best = -Infinity;
      for (let k = 0; k < forcedCount; k++) {
        const m = idxBuf[k];
        place(st, m, p);
        const v = -evalSummary(scanTopScores(st, opp));
        unplace(st, m);
        if (v > best) best = v;
      }
      return best;
    }
  }

  // 叶子节点零分配快速返回
  if (depth === 0 || outOfBudget(ctx)) {
    return evalSummary(top);
  }

  let count = forcedCount;
  if (count === 0) {
    const width = depth >= 3 ? 10 : 8;
    count = collectTopMoves(st, p, width, hashMove, idxBuf, valBuf);
  }
  if (count === 0) return 0;

  let best = -Infinity;
  let bestIdx = idxBuf[0];

  for (let k = 0; k < count; k++) {
    const m = idxBuf[k];
    place(st, m, p);
    const v = -negamax(st, opp, depth - 1, ply + 1, -beta, -alpha, ctx);
    unplace(st, m);
    if (ctx.aborted) return best === -Infinity ? 0 : best;
    if (v > best) {
      best = v;
      bestIdx = m;
    }
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }

  if (!ctx.aborted) {
    ttGenArr[ttIdx] = st.gen;
    ttKeyHi[ttIdx] = keyHi;
    ttKeyLo[ttIdx] = keyLo;
    ttDepth[ttIdx] = depth;
    ttMove[ttIdx] = bestIdx;
    ttScore[ttIdx] = Math.round(best);
    ttFlag[ttIdx] =
      best <= origAlpha ? TT_UPPER : best >= beta ? TT_LOWER : TT_EXACT;
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* 对外入口                                                            */
/* ------------------------------------------------------------------ */

export interface AiChoice {
  x: number;
  y: number;
}

function point(i: number): AiChoice {
  const x = i % N;
  return { x, y: (i - x) / N };
}

export interface MoveOptions {
  /** 搜索节点上限 */
  maxNodes?: number;
  /** 单步时间上限（毫秒） */
  deadlineMs?: number;
  /** 随机源，简单档挑点用 */
  random?: () => number;
}

interface LevelConfig {
  depth: number;
  maxNodes: number;
  deadlineMs: number;
  vcfDepth: number;
  rootWidth: number;
  vcfDefense: number;
}

const LEVELS: Record<Difficulty, LevelConfig> = {
  easy: {
    depth: 0,
    maxNodes: 0,
    deadlineMs: 0,
    vcfDepth: 0,
    rootWidth: 8,
    vcfDefense: 0,
  },
  normal: {
    depth: 2,
    maxNodes: 6_000,
    deadlineMs: 70,
    vcfDepth: 0,
    rootWidth: 8,
    vcfDefense: 0,
  },
  hard: {
    depth: 5,
    maxNodes: 16_000,
    deadlineMs: 160,
    vcfDepth: 12,
    rootWidth: 10,
    vcfDefense: 0,
  },
  hell: {
    depth: 6,
    maxNodes: 28_000,
    deadlineMs: 280,
    vcfDepth: 16,
    rootWidth: 12,
    vcfDefense: 10,
  },
};

function pickEasy(pool: readonly number[], random: () => number): AiChoice {
  const r = random();
  const pick = r < 0.55 ? 0 : r < 0.85 ? 1 : 2;
  return point(pool[Math.min(pick, pool.length - 1)]);
}

/**
 * 计算最佳落子。棋盘为满盘或无可下点时返回 null。
 * 增量评分 + Zobrist 置换表使困难/地狱档在保证强度的同时显著缩短耗时。
 */
export function findBestMove(
  board: readonly number[],
  player: Player,
  level: Difficulty,
  options?: MoveOptions,
): AiChoice | null {
  let stones = 0;
  for (let i = 0; i < CELL_COUNT; i++) if (board[i] !== 0) stones++;
  if (stones === 0) return { x: 7, y: 7 };
  if (stones === CELL_COUNT) return null;

  const st = initState(board);
  const config = LEVELS[level] ?? LEVELS.normal;
  const myS = player === 1 ? st.s1 : st.s2;
  const thS = player === 1 ? st.s2 : st.s1;

  const rootIdx = new Int16Array(config.rootWidth);
  const rootVal = new Float64Array(config.rootWidth);
  const rootLen = collectTopMoves(st, player, config.rootWidth, -1, rootIdx, rootVal);
  if (rootLen === 0) {
    for (let i = 0; i < CELL_COUNT; i++) if (st.b[i] === 0) return point(i);
    return null;
  }

  // 1) 能赢就赢
  for (let k = 0; k < rootLen; k++) {
    if (myS[rootIdx[k]] >= WIN_MOVE) return point(rootIdx[k]);
  }
  // 2) 对手能赢必须堵
  const blocks: number[] = [];
  for (let k = 0; k < rootLen; k++) {
    if (thS[rootIdx[k]] >= WIN_MOVE) blocks.push(rootIdx[k]);
  }

  let pool: number[] =
    blocks.length > 0 ? blocks : Array.from(rootIdx.subarray(0, rootLen));

  // 2.5) 自己能做出活四/双四就直接赢；对手下一步能做出活四则必须堵住那个点
  if (blocks.length === 0) {
    for (let k = 0; k < rootLen; k++) {
      const m = rootIdx[k];
      if (myS[m] >= FOUR_THRESHOLD && makesOpenFour(st, m, player)) {
        return point(m);
      }
    }
  }

  if (level !== "normal" && blocks.length === 0) {
    const danger: number[] = [];
    for (let k = 0; k < rootLen; k++) {
      const m = rootIdx[k];
      if (thS[m] >= FOUR_THRESHOLD && makesOpenFour(st, m, 3 - player)) {
        danger.push(m);
      }
    }
    if (danger.length > 0) pool = danger;
  }

  if (level === "easy") {
    return pickEasy(pool, options?.random ?? Math.random);
  }
  if (pool.length === 1) return point(pool[0]);

  const deadlineMs = options?.deadlineMs ?? config.deadlineMs;
  const maxNodes = options?.maxNodes ?? config.maxNodes;
  const deadline = Date.now() + deadlineMs;

  // 3) VCF：先看看自己能不能连续冲四取胜
  if (config.vcfDepth > 0) {
    const vcfCtx: VcfCtx = {
      nodes: 0,
      maxNodes: Math.min(1_800, Math.max(200, Math.floor(maxNodes * 0.1))),
      deadline: Math.min(
        deadline,
        Date.now() + Math.min(90, Math.max(30, deadlineMs * 0.25)),
      ),
      aborted: false,
    };
    const win = vcfSearch(st, player, config.vcfDepth, vcfCtx);
    if (win && win.length > 0) return win[0];
  }

  // 4) 地狱档：如果对手有 VCF，先筛掉挡不住连续冲四的候选
  if (config.vcfDefense > 0 && blocks.length === 0) {
    const probeCtx: VcfCtx = {
      nodes: 0,
      maxNodes: Math.min(1_200, Math.max(160, Math.floor(maxNodes * 0.06))),
      deadline: Math.min(
        deadline,
        Date.now() + Math.min(70, Math.max(25, deadlineMs * 0.2)),
      ),
      aborted: false,
    };
    const oppVcf = vcfSearch(st, 3 - player, config.vcfDepth, probeCtx);

    if (oppVcf) {
      const key = new Set<number>();
      for (const c of oppVcf) key.add(c.y * N + c.x);

      const safe: number[] = [];
      const limit = Math.min(pool.length, config.vcfDefense);
      for (let k = 0; k < limit; k++) {
        if (Date.now() > deadline) break;
        const m = pool[k];
        if (!key.has(m)) continue;
        place(st, m, player);
        const ctx: VcfCtx = {
          nodes: 0,
          maxNodes: 260,
          deadline: Math.min(deadline, Date.now() + 35),
          aborted: false,
        };
        const still = vcfSearch(st, 3 - player, config.vcfDepth, ctx);
        unplace(st, m);
        if (!still) safe.push(m);
      }
      if (safe.length > 0) pool = safe;
    }
  }

  // 5) 逐层迭代加深 + PV 招法排序：每层先搜上一层最佳着以最大化剪枝
  const searched = pool.slice(0, config.rootWidth);
  if (searched.length === 1 || Date.now() >= deadline) {
    return point(searched[0]);
  }

  const ctx: Ctx = { nodes: 0, maxNodes, deadline, aborted: false };
  let bestMove = searched[0];
  let bestScore = -Infinity;

  for (let depth = 2; depth <= config.depth; depth++) {
    let layerBest = searched[0];
    let layerScore = -Infinity;
    let alpha = -Infinity;

    for (let k = 0; k < searched.length; k++) {
      const m = searched[k];
      place(st, m, player);
      const v = -negamax(st, 3 - player, depth - 1, 1, -Infinity, -alpha, ctx);
      unplace(st, m);
      if (ctx.aborted) break;
      if (v > layerScore) {
        layerScore = v;
        layerBest = m;
      }
      if (v > alpha) alpha = v;
    }

    if (ctx.aborted) break;

    bestMove = layerBest;
    bestScore = layerScore;

    // PV 排序：把本层最优移到第一位，下一层能第一时间触发大幅剪枝
    const at = searched.indexOf(bestMove);
    if (at > 0) {
      searched.splice(at, 1);
      searched.unshift(bestMove);
    }

    if (bestScore >= FIVE || bestScore <= -FIVE) break;
  }

  return point(bestMove);
}

/**
 * 兜底落子：AI 计算异常或超时预算时使用，保证轮次永远能继续。
 */
export function fallbackMove(board: readonly number[]): AiChoice | null {
  for (let i = 0; i < CELL_COUNT; i++) {
    if (board[i] !== 0) continue;
    const x = i % N;
    const y = (i - x) / N;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        if (board[ny * N + nx] !== 0) return { x, y };
      }
    }
  }
  for (let i = 0; i < CELL_COUNT; i++) {
    if (board[i] === 0) return point(i);
  }
  return null;
}
