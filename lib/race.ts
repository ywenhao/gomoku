import type { Difficulty } from "./gomoku";

export interface RaceResult {
  winner: number;
  reason: string;
}
export interface LudoState {
  planes: number[][];
  turn: number;
  die: number;
  sixes: number;
  result: RaceResult | null;
  rolls: number;
}
export const LUDO_TRACK: readonly [number, number][] = [
  [6, 13],
  [6, 12],
  [6, 11],
  [6, 10],
  [6, 9],
  [5, 8],
  [4, 8],
  [3, 8],
  [2, 8],
  [1, 8],
  [0, 8],
  [0, 7],
  [0, 6],
  [1, 6],
  [2, 6],
  [3, 6],
  [4, 6],
  [5, 6],
  [6, 5],
  [6, 4],
  [6, 3],
  [6, 2],
  [6, 1],
  [6, 0],
  [7, 0],
  [8, 0],
  [8, 1],
  [8, 2],
  [8, 3],
  [8, 4],
  [8, 5],
  [9, 6],
  [10, 6],
  [11, 6],
  [12, 6],
  [13, 6],
  [14, 6],
  [14, 7],
  [14, 8],
  [13, 8],
  [12, 8],
  [11, 8],
  [10, 8],
  [9, 8],
  [8, 9],
  [8, 10],
  [8, 11],
  [8, 12],
  [8, 13],
  [8, 14],
  [7, 14],
  [6, 14],
];
export function createLudo(): LudoState {
  return {
    planes: Array.from({ length: 4 }, () => [-1, -1, -1, -1]),
    turn: 1,
    die: 0,
    sixes: 0,
    result: null,
    rolls: 0,
  };
}
export function rollLudo(
  s: LudoState,
  die = 1 + Math.floor(Math.random() * 6),
): LudoState | null {
  if (s.result || s.die || !Number.isInteger(die) || die < 1 || die > 6)
    return null;
  const sixes = die === 6 ? s.sixes + 1 : 0;
  if (sixes >= 3)
    return {
      ...s,
      turn: (s.turn % 4) + 1,
      die: 0,
      sixes: 0,
      rolls: s.rolls + 1,
    };
  const n = { ...s, die, sixes, rolls: s.rolls + 1 };
  return ludoLegal(n).length
    ? n
    : { ...n, die: 0, sixes: 0, turn: (s.turn % 4) + 1 };
}
export function ludoLegal(s: LudoState): number[] {
  if (!s.die || s.result) return [];
  return s.planes[s.turn - 1]
    .map((step, i) =>
      (step >= 0 && step < 57) || (step === -1 && s.die === 6) ? i : -1,
    )
    .filter((i) => i >= 0);
}
export function ludoPosition(player: number, step: number): number {
  return step >= 0 && step < 52 ? ((player - 1) * 13 + step) % 52 : -1;
}
export function moveLudo(s: LudoState, plane: number): LudoState | null {
  if (!ludoLegal(s).includes(plane)) return null;
  const planes = s.planes.map((p) => p.slice());
  let step = planes[s.turn - 1][plane];
  step = step < 0 ? 0 : step + s.die;
  if (step > 57) step = 114 - step;
  // Agreed flying-chess variant: colour jump, then a flight at square 18.
  if (step === 18) step = 30;
  else {
    if (step > 0 && step <= 46 && step % 4 === 2) step += 4;
    if (step === 18) step = 30;
  }
  planes[s.turn - 1][plane] = step;
  const pos = ludoPosition(s.turn, step);
  if (pos >= 0)
    for (let p = 1; p <= 4; p++)
      if (p !== s.turn) {
        for (let i = 0; i < 4; i++)
          if (ludoPosition(p, planes[p - 1][i]) === pos) planes[p - 1][i] = -1;
      }
  const result = planes[s.turn - 1].every((x) => x === 57)
    ? { winner: s.turn, reason: "四架飞机全部到达终点" }
    : null;
  return {
    ...s,
    planes,
    turn: result || s.die === 6 ? s.turn : (s.turn % 4) + 1,
    die: 0,
    sixes: s.die === 6 ? s.sixes : 0,
    result,
  };
}
export function ludoAi(s: LudoState, level: Difficulty): number | null {
  const choices = ludoLegal(s);
  if (!choices.length) return null;
  if (level === "easy")
    return choices[Math.floor(Math.random() * choices.length)];
  return choices.sort((a, b) => {
    const score = (i: number) => {
      const n = moveLudo(s, i)!;
      return (
        n.planes[s.turn - 1][i] +
        (n.result ? 1000 : 0) +
        n.planes.reduce(
          (v, row, p) =>
            v +
            (p === s.turn - 1
              ? 0
              : row.filter((x, j) => x < 0 && s.planes[p][j] >= 0).length * 30),
          0,
        )
      );
    };
    return score(b) - score(a);
  })[0];
}

export interface Hole {
  q: number;
  r: number;
}
const key = (q: number, r: number) => `${q},${r}`;
const rotate = (q: number, r: number): [number, number] => [-r, q + r];
const holes: Hole[] = [],
  camps: number[][] = Array.from({ length: 6 }, () => []);
for (let q = -4; q <= 4; q++)
  for (let r = -4; r <= 4; r++) if (Math.abs(q + r) <= 4) holes.push({ q, r });
for (let arm = 0; arm < 6; arm++)
  for (let r = -8; r <= -5; r++)
    for (let q = -r - 4; q <= 4; q++) {
      let a = q,
        b = r;
      for (let k = 0; k < arm; k++) [a, b] = rotate(a, b);
      camps[arm].push(holes.length);
      holes.push({ q: a, r: b });
    }
export const CHECKER_HOLES: readonly Hole[] = holes;
export const CHECKER_CAMPS: readonly number[][] = camps;
const index = new Map(holes.map((h, i) => [key(h.q, h.r), i]));
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];
export interface CheckerState {
  board: number[];
  players: CheckerPlayers;
  turn: number;
  result: RaceResult | null;
  ply: number;
}

export const CHECKER_PLAYER_COUNTS = [2, 3, 4, 6] as const;
export type CheckerPlayers = (typeof CHECKER_PLAYER_COUNTS)[number];

export function isCheckerPlayers(value: unknown): value is CheckerPlayers {
  return CHECKER_PLAYER_COUNTS.includes(value as CheckerPlayers);
}

/**
 * 玩家 1 固定坐下方，其余玩家按逆时针顺序落座。四人局与标准六人局
 * 使用相同营地，只空出一对相对营地。
 */
export function checkerCampIndices(
  players: CheckerPlayers,
): readonly number[] {
  if (players === 2) return [3, 0];
  if (players === 3) return [3, 5, 1];
  if (players === 4) return [3, 5, 0, 2];
  return [3, 4, 5, 0, 1, 2];
}

/** 营地对面对应关系：0↔3、1↔4、2↔5。 */
const OPPOSITE_CHECKER_CAMP = [3, 4, 5, 0, 1, 2] as const;
export const oppositeCheckerCamp = (camp: number): number =>
  OPPOSITE_CHECKER_CAMP[camp];

export function createCheckers(players: CheckerPlayers = 2): CheckerState {
  const board = new Array<number>(121).fill(0);
  checkerCampIndices(players).forEach((camp, player) => {
    for (const i of camps[camp]) board[i] = player + 1;
  });
  return { board, players, turn: 1, result: null, ply: 0 };
}
/** 预计算 121 孔的六方向相邻与跳跃表 + 6 营地位图，避免热循环字符串拼接与 Map 查找。 */
const CHECKER_ADJ: Int16Array[] = holes.map((h) => {
  const list: number[] = [];
  for (const [dq, dr] of DIRS) {
    const j = index.get(key(h.q + dq, h.r + dr));
    if (j !== undefined) list.push(j);
  }
  return Int16Array.from(list);
});

/** 每孔最多 6 组 [mid, dest] 扁平存进 Int16Array。 */
const CHECKER_JUMP: Int16Array[] = holes.map((h) => {
  const list: number[] = [];
  for (const [dq, dr] of DIRS) {
    const mid = index.get(key(h.q + dq, h.r + dr));
    const dest = index.get(key(h.q + 2 * dq, h.r + 2 * dr));
    if (mid !== undefined && dest !== undefined) {
      list.push(mid, dest);
    }
  }
  return Int16Array.from(list);
});

const CAMP_MASK: Uint8Array[] = camps.map((arm) => {
  const mask = new Uint8Array(121);
  for (const i of arm) mask[i] = 1;
  return mask;
});

const CAMP_CENTER: readonly [number, number][] = camps.map((arm) =>
  arm.reduce<[number, number]>(
    (sum, i) => [sum[0] + holes[i].q / arm.length, sum[1] + holes[i].r / arm.length],
    [0, 0],
  ),
);

const HOLE_CAMP_DIST: Float32Array[] = CAMP_CENTER.map(([cq, cr]) => {
  const arr = new Float32Array(121);
  for (let i = 0; i < 121; i++) {
    const dq = holes[i].q - cq;
    const dr = holes[i].r - cr;
    arr[i] = Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
  }
  return arr;
});

const BFS_SEEN = new Uint32Array(121);
const BFS_FOUND = new Uint32Array(121);
const BFS_QUEUE = new Int16Array(121);
let bfsMark = 0;

function nextBfsMark(): number {
  bfsMark = (bfsMark + 1) >>> 0;
  if (bfsMark === 0) {
    BFS_SEEN.fill(0);
    BFS_FOUND.fill(0);
    bfsMark = 1;
  }
  return bfsMark;
}

export function checkerMoves(s: CheckerState, from: number): number[] {
  if (s.result || s.board[from] !== s.turn || !holes[from]) return [];
  const b = s.board;
  const targetCamp = oppositeCheckerCamp(
    checkerCampIndices(s.players)[s.turn - 1],
  );
  const inTarget = CAMP_MASK[targetCamp];
  const fromInTarget = inTarget[from] === 1;
  const mark = nextBfsMark();
  const out: number[] = [];

  // 单步移动
  const adj = CHECKER_ADJ[from];
  for (let k = 0; k < adj.length; k++) {
    const j = adj[k];
    if (b[j] === 0 && (!fromInTarget || inTarget[j] === 1)) {
      BFS_FOUND[j] = mark;
      out.push(j);
    }
  }

  // 短跳 / 连跳 BFS
  let head = 0;
  let tail = 0;
  BFS_SEEN[from] = mark;
  BFS_QUEUE[tail++] = from;

  while (head < tail) {
    const cur = BFS_QUEUE[head++];
    const curInTarget = inTarget[cur] === 1;
    const jumps = CHECKER_JUMP[cur];
    for (let k = 0; k < jumps.length; k += 2) {
      const mid = jumps[k];
      const dest = jumps[k + 1];
      if (curInTarget && inTarget[dest] === 0) continue;
      if (
        mid !== from &&
        b[mid] !== 0 &&
        (dest === from || b[dest] === 0) &&
        BFS_SEEN[dest] !== mark
      ) {
        BFS_SEEN[dest] = mark;
        if (dest !== from) {
          BFS_QUEUE[tail++] = dest;
          if (BFS_FOUND[dest] !== mark && (!fromInTarget || inTarget[dest] === 1)) {
            BFS_FOUND[dest] = mark;
            out.push(dest);
          }
        }
      }
    }
  }
  return out;
}
export function moveCheckers(
  s: CheckerState,
  from: number,
  to: number,
): CheckerState | null {
  if (!checkerMoves(s, from).includes(to)) return null;
  const board = s.board.slice();
  board[from] = 0;
  board[to] = s.turn;
  const startCamp = checkerCampIndices(s.players)[s.turn - 1],
    target = camps[oppositeCheckerCamp(startCamp)];
  const filled = target.every((i) => board[i] !== 0),
    allMine = target.every((i) => board[i] === s.turn),
    // 双人局保留“对营已满但被对方棋子堵住”的旧约定；多人局必须全部到达。
    won =
      allMine ||
      (s.players === 2 && filled && target.some((i) => board[i] === s.turn));
  return {
    board,
    players: s.players,
    turn: s.turn === s.players ? 1 : s.turn + 1,
    ply: s.ply + 1,
    result: won ? { winner: s.turn, reason: "占满对营（含防堵塞判定）" } : null,
  };
}
export function checkersAi(
  s: CheckerState,
  level: Difficulty,
): { from: number; to: number } | null {
  const targetCamp = oppositeCheckerCamp(
    checkerCampIndices(s.players)[s.turn - 1],
  );
  const inTarget = CAMP_MASK[targetCamp];
  const dist = HOLE_CAMP_DIST[targetCamp];
  const all: { from: number; to: number; score: number }[] = [];

  for (let from = 0; from < 121; from++) {
    if (s.board[from] !== s.turn) continue;
    const df = dist[from];
    const moves = checkerMoves(s, from);
    for (let k = 0; k < moves.length; k++) {
      const to = moves[k];
      const gain = (df - dist[to]) * 10;
      // 困难与地狱档会优先拉起落后的子并更早占领对营深处，减少收官拖尾
      const straggler = level === "hard" || level === "hell" ? df * 0.45 : 0;
      const enterBonus = inTarget[to] && !inTarget[from] ? 6 : inTarget[to] ? 3 : 0;
      all.push({ from, to, score: gain + straggler + enterBonus });
    }
  }
  if (!all.length) return null;
  if (level === "easy") return all[Math.floor(Math.random() * all.length)];

  all.sort((a, b) => b.score - a.score);
  if (level !== "hell" || all.length === 1) return all[0];

  // 地狱档：对前 8 个候选做一次快速的搭桥前瞻（看下一步能否跳得更远，耗时 < 10ms）
  const topN = Math.min(8, all.length);
  const workBoard = s.board.slice();
  const fake: CheckerState = { ...s, board: workBoard };
  let best = all[0];
  let bestVal = -Infinity;

  for (let i = 0; i < topN; i++) {
    const m = all[i];
    workBoard[m.from] = 0;
    workBoard[m.to] = s.turn;
    let followBest = 0;
    for (let p = 0; p < 121; p++) {
      if (workBoard[p] !== s.turn) continue;
      const dp = dist[p];
      const nexts = checkerMoves(fake, p);
      for (let k = 0; k < nexts.length; k++) {
        const g = (dp - dist[nexts[k]]) * 10;
        if (g > followBest) followBest = g;
      }
    }
    workBoard[m.to] = 0;
    workBoard[m.from] = s.turn;

    const total = m.score + followBest * 0.35;
    if (total > bestVal) {
      bestVal = total;
      best = m;
    }
  }
  return best;
}
