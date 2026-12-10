/**
 * 六子冲（民间又称六儿冲、六门儿）：4×4 棋盘，双方各六子。
 *
 * 普通回合沿横线或竖线移动一格；只剩一子时可沿无阻挡直线任意移动，
 * 称为“独飞”。走子后按二打一、单线二打二（部分地区称单线双顶吃）、
 * 夹吃与挑吃规则吃子，把对方减到一子或让对方无合法着法即获胜。规则
 * 函数均不修改入参。
 */

import {
  other,
  type Difficulty,
  type GameResult,
  type Player,
} from "./gomoku";

export const C6_SIZE = 4;
export const C6_CELLS = C6_SIZE * C6_SIZE;
export const C6_PIECES = 6;

/** 玩家 1（黑）与玩家 2（白）的初始六子位置。 */
export const C6_INITIAL_P1 = [8, 11, 12, 13, 14, 15] as const;
export const C6_INITIAL_P2 = [0, 1, 2, 3, 4, 7] as const;

export interface C6Move {
  from: number;
  to: number;
  p: Player;
  /** 本手吃掉的全部敌子，供界面与棋谱反馈。 */
  captured?: number[];
}

export interface C6Result extends GameResult {
  kind: "win";
  winner: Player;
  line: number[];
  reason: string;
}

export interface C6State {
  board: number[];
  moves: C6Move[];
  turn: Player;
  result: C6Result | null;
}

export const c6Idx = (x: number, y: number): number => y * C6_SIZE + x;

export function c6InBoard(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < C6_SIZE && y < C6_SIZE;
}

export function createConnect6(): C6State {
  const board = new Array<number>(C6_CELLS).fill(0);
  for (const i of C6_INITIAL_P1) board[i] = 1;
  for (const i of C6_INITIAL_P2) board[i] = 2;
  return { board, moves: [], turn: 1, result: null };
}

const ORTHO = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const otherPlayer = other;

function countPieces(board: readonly number[], p: Player): number {
  let n = 0;
  for (const v of board) if (v === p) n++;
  return n;
}

/** 从某一格出发的合法落点；独飞时可在整条无阻挡直线上移动。 */
export function c6LegalMoves(state: C6State, from: number): number[] {
  if (
    state.result ||
    !Number.isInteger(from) ||
    from < 0 ||
    from >= C6_CELLS ||
    state.board[from] !== state.turn
  )
    return [];
  const flying = countPieces(state.board, state.turn) === 1;
  const x = from % C6_SIZE,
    y = (from - x) / C6_SIZE,
    out: number[] = [];
  for (const [dx, dy] of ORTHO) {
    for (let step = 1; step < C6_SIZE; step++) {
      const nx = x + dx * step,
        ny = y + dy * step;
      if (!c6InBoard(nx, ny)) break;
      const i = c6Idx(nx, ny);
      if (state.board[i] !== 0) break;
      out.push(i);
      if (!flying) break;
    }
  }
  return out;
}

const C6_LINES: readonly (readonly number[])[] = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
];

function captureAfterMove(
  before: readonly number[],
  after: readonly number[],
  moved: number,
  p: Player,
): number[] {
  const enemy = otherPlayer(p);
  const flying = countPieces(before, p) === 1;
  let mask = 0;

  for (let li = 0; li < 8; li++) {
    const line = C6_LINES[li];
    const c0 = line[0],
      c1 = line[1],
      c2 = line[2],
      c3 = line[3];
    const v0 = after[c0],
      v1 = after[c1],
      v2 = after[c2],
      v3 = after[c3];

    // 单线二打二
    if (v0 === p && v1 === p && v2 === enemy && v3 === enemy && (moved === c0 || moved === c1)) {
      mask |= (1 << c2) | (1 << c3);
    } else if (v0 === enemy && v1 === enemy && v2 === p && v3 === p && (moved === c2 || moved === c3)) {
      mask |= (1 << c0) | (1 << c1);
    }

    // 长度 3 窗口（start = 0 或 1）
    for (let start = 0; start <= 1; start++) {
      const a = line[start],
        b = line[start + 1],
        c = line[start + 2];
      const va = after[a],
        vb = after[b],
        vc = after[c];
      const left = start > 0 ? after[line[0]] : null;
      const right = start === 0 ? after[line[3]] : null;
      const ctxClear = (left === null || left === 0) && (right === null || right === 0);

      // 二打一
      if (ctxClear) {
        if (va === p && vb === p && vc === enemy && (moved === a || moved === b)) {
          mask |= 1 << c;
        } else if (va === enemy && vb === p && vc === p && (moved === b || moved === c)) {
          mask |= 1 << a;
        }
      }

      // 夹吃：己-敌-己，外侧至少一处为空
      if (
        va === p &&
        vb === enemy &&
        vc === p &&
        (moved === a || moved === c) &&
        (left === 0 || right === 0)
      ) {
        mask |= 1 << b;
      }

      // 挑吃：独飞插到两敌子中间
      if (
        flying &&
        va === enemy &&
        vb === p &&
        vc === enemy &&
        moved === b &&
        (left === 0 || right === 0)
      ) {
        mask |= (1 << a) | (1 << c);
      }
    }
  }

  if (mask === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < C6_CELLS; i++) if ((mask & (1 << i)) !== 0) out.push(i);
  return out;
}

function legalMovesFor(
  board: readonly number[],
  p: Player,
  from: number,
): number[] {
  if (
    !Number.isInteger(from) ||
    from < 0 ||
    from >= C6_CELLS ||
    board[from] !== p
  )
    return [];
  const flying = countPieces(board, p) === 1;
  const x = from % C6_SIZE,
    y = (from - x) / C6_SIZE,
    out: number[] = [];
  for (const [dx, dy] of ORTHO) {
    for (let step = 1; step < C6_SIZE; step++) {
      const nx = x + dx * step,
        ny = y + dy * step;
      if (!c6InBoard(nx, ny)) break;
      const i = c6Idx(nx, ny);
      if (board[i] !== 0) break;
      out.push(i);
      if (!flying) break;
    }
  }
  return out;
}

function hasAnyMove(board: readonly number[], p: Player): boolean {
  for (let from = 0; from < C6_CELLS; from++)
    if (board[from] === p && legalMovesFor(board, p, from).length) return true;
  return false;
}

/** 执行一步；非法走法、占用落点或已结束对局返回 null。 */
export function moveConnect6(
  state: C6State,
  from: number,
  to: number,
): C6State | null {
  if (
    state.result ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    !legalMovesFor(state.board, state.turn, from).includes(to)
  )
    return null;

  const p = state.turn,
    board = state.board.slice();
  board[from] = 0;
  board[to] = p;
  const captured = captureAfterMove(state.board, board, to, p);
  for (const i of captured) board[i] = 0;

  const opponent = otherPlayer(p),
    opponentCount = countPieces(board, opponent),
    won = opponentCount <= 1 || !hasAnyMove(board, opponent),
    moves = state.moves.concat([{ from, to, p, captured }]);
  if (won)
    return {
      board,
      moves,
      turn: p,
      result: {
        kind: "win",
        winner: p,
        line: captured.slice(),
        reason: opponentCount <= 1 ? "对方仅剩一子" : "对方无棋可走",
      },
    };
  return { board, moves, turn: opponent, result: null };
}

/** 当前行棋方的全部合法着法，供 AI 与测试使用。 */
export function c6AllMoves(state: C6State): { from: number; to: number }[] {
  if (state.result) return [];
  const out: { from: number; to: number }[] = [];
  for (let from = 0; from < C6_CELLS; from++)
    if (state.board[from] === state.turn)
      for (const to of c6LegalMoves(state, from)) out.push({ from, to });
  return out;
}

const C6_CENTER = [
  0, 1, 1, 0,
  1, 3, 3, 1,
  1, 3, 3, 1,
  0, 1, 1, 0,
] as const;

function evalC6Board(board: readonly number[], p: Player): number {
  const enemy = otherPlayer(p);
  let myCount = 0;
  let enCount = 0;
  let pos = 0;
  for (let i = 0; i < C6_CELLS; i++) {
    const v = board[i];
    if (v === p) {
      myCount++;
      pos += C6_CENTER[i];
    } else if (v === enemy) {
      enCount++;
      pos -= C6_CENTER[i];
    }
  }
  return (myCount - enCount) * 1000 + pos * 8;
}

/** 分档六子冲 AI：简单随机、普通 1 层、困难 2 层、地狱 4 层 alpha-beta（低延迟）。 */
export function connect6Ai(
  state: C6State,
  level: Difficulty,
): { from: number; to: number } | null {
  const choices = c6AllMoves(state);
  if (!choices.length) return null;
  if (level === "easy")
    return choices[Math.floor(Math.random() * choices.length)];
  if (choices.length === 1) return choices[0];

  const maxDepth = level === "hell" ? 4 : level === "hard" ? 2 : 1;
  const deadline = Date.now() + (level === "hell" ? 70 : level === "hard" ? 35 : 15);
  let nodes = 0;
  let aborted = false;

  const negamax = (
    cur: C6State,
    depth: number,
    alpha: number,
    beta: number,
  ): number => {
    nodes++;
    if ((nodes & 31) === 0 && Date.now() > deadline) {
      aborted = true;
      return 0;
    }
    if (cur.result) {
      return cur.result.winner === cur.turn ? 1_000_000 + depth * 100 : -(1_000_000 + depth * 100);
    }
    if (depth <= 0) return evalC6Board(cur.board, cur.turn);
    const list = c6AllMoves(cur);
    if (!list.length) return -(1_000_000 + depth * 100);

    let best = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const next = moveConnect6(cur, list[i].from, list[i].to)!;
      const sc = next.result
        ? 1_000_000 + depth * 100
        : -negamax(next, depth - 1, -beta, -alpha);
      if (aborted) return best === -Infinity ? 0 : best;
      if (sc > best) best = sc;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  };

  // 先按立即胜负与吃子排序，加速剪枝
  const rootOrdered = choices
    .map((choice) => {
      const next = moveConnect6(state, choice.from, choice.to)!;
      const cap = next.moves[next.moves.length - 1].captured?.length ?? 0;
      const immWin = next.result?.winner === state.turn ? 1 : 0;
      return { choice, next, key: immWin * 10000 + cap * 100 + C6_CENTER[choice.to] };
    })
    .sort((a, b) => b.key - a.key);

  if (rootOrdered[0].next.result?.winner === state.turn) {
    return rootOrdered[0].choice;
  }

  let bestMove = rootOrdered[0].choice;
  for (let depth = 1; depth <= maxDepth; depth++) {
    let layerBest = rootOrdered[0].choice;
    let layerScore = -Infinity;
    let alpha = -Infinity;
    for (let i = 0; i < rootOrdered.length; i++) {
      const item = rootOrdered[i];
      const sc =
        depth === 1
          ? evalC6Board(item.next.board, state.turn) +
            (item.next.moves[item.next.moves.length - 1].captured?.length ?? 0) * 120
          : -negamax(item.next, depth - 1, -Infinity, -alpha);
      if (aborted) break;
      if (sc > layerScore) {
        layerScore = sc;
        layerBest = item.choice;
      }
      if (sc > alpha) alpha = sc;
    }
    if (aborted) break;
    bestMove = layerBest;
    if (layerScore >= 900_000) break;
  }
  return bestMove;
}
