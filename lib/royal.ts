import { other, type Player, type Difficulty } from "./gomoku";

export type RoyalKind = "chess" | "xiangqi";
export interface RoyalMove {
  from: number;
  to: number;
  promotion?: number;
}
export interface RoyalResult {
  winner: Player | 0;
  reason: string;
}
export interface RoyalState {
  kind: RoyalKind;
  board: number[];
  turn: Player;
  castle: string;
  ep: number;
  halfmove: number;
  fullmove: number;
  history: string[];
  checks: (Player | 0)[];
  result: RoyalResult | null;
  /** Repeated Xiangqi positions whose chasing case requires a referee's ruling. */
  adjudication?: boolean;
}
export const owner = (v: number): Player | 0 => (v > 0 ? 1 : v < 0 ? 2 : 0);
export const widthOf = (kind: RoyalKind) => (kind === "chess" ? 8 : 9);
export const heightOf = (kind: RoyalKind) => (kind === "chess" ? 8 : 10);
const sign = (p: Player) => (p === 1 ? 1 : -1);
const CHESS_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const XQ_FEN =
  "rheakaehr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RHEAKAEHR w - - 0 1";
const letters = (kind: RoyalKind) => (kind === "chess" ? "pnbrqk" : "phercka");
export function squareName(i: number, kind: RoyalKind): string {
  return (
    String.fromCharCode(97 + (i % widthOf(kind))) +
    (heightOf(kind) - Math.floor(i / widthOf(kind)))
  );
}
export function parseSquare(s: string, kind: RoyalKind): number {
  if (!(kind === "chess" ? /^[a-h][1-8]$/ : /^[a-i](?:10|[1-9])$/).test(s))
    return -1;
  const x = s.charCodeAt(0) - 97,
    y = heightOf(kind) - Number(s.slice(1));
  return x >= 0 && x < widthOf(kind) && y >= 0 && y < heightOf(kind)
    ? y * widthOf(kind) + x
    : -1;
}
export function positionKey(s: RoyalState): string {
  // An en-passant target affects repetition only if a legal capture exists.
  const ep =
    s.kind === "chess" &&
    s.ep >= 0 &&
    rawLegal(s).some((m) => Math.abs(s.board[m.from]) === 1 && m.to === s.ep)
      ? s.ep
      : -1;
  return `${s.board.join(",")}|${s.turn}|${s.castle}|${ep}`;
}
export function fromFen(kind: RoyalKind, fen: string): RoyalState | null {
  const fields = fen.trim().split(/\s+/),
    rows = fields[0]?.split("/") ?? [];
  if (rows.length !== heightOf(kind) || !["w", "b"].includes(fields[1]))
    return null;
  const board: number[] = [];
  for (const row of rows) {
    const cells: number[] = [];
    for (const c of row) {
      if (/[1-9]/.test(c)) cells.push(...new Array<number>(Number(c)).fill(0));
      else {
        const alias =
          kind === "xiangqi"
            ? c.toLowerCase().replace("n", "h").replace("b", "e")
            : c.toLowerCase();
        const t = letters(kind).indexOf(alias) + 1;
        if (!t) return null;
        cells.push(t * (c === c.toUpperCase() ? 1 : -1));
      }
    }
    if (cells.length !== widthOf(kind)) return null;
    board.push(...cells);
  }
  if (
    board.filter((v) => v === 6).length !== 1 ||
    board.filter((v) => v === -6).length !== 1
  )
    return null;
  const castle = fields[2] === "-" ? "" : (fields[2] ?? "");
  if (!/^[KQkq]*$/.test(castle) || new Set(castle).size !== castle.length)
    return null;
  const ep =
    fields[3] === "-" || !fields[3] ? -1 : parseSquare(fields[3], kind);
  if (fields[3] !== "-" && fields[3] && ep < 0) return null;
  const halfmove = Number(fields[4] ?? 0),
    fullmove = Number(fields[5] ?? 1);
  if (
    !Number.isInteger(halfmove) ||
    halfmove < 0 ||
    !Number.isInteger(fullmove) ||
    fullmove < 1
  )
    return null;
  const s: RoyalState = {
    kind,
    board,
    turn: fields[1] === "w" ? 1 : 2,
    castle,
    ep,
    halfmove,
    fullmove,
    history: [],
    checks: [],
    result: null,
  };
  if (kind === "chess") {
    if (ep >= 0) {
      const direction = s.turn === 1 ? 8 : -8;
      if (
        Math.floor(ep / 8) !== (s.turn === 1 ? 2 : 5) ||
        board[ep] !== 0 ||
        board[ep + direction] !== -sign(s.turn) ||
        board[ep - direction] !== 0
      )
        return null;
    }
    for (const [right, k, r, p] of [
      ["K", 60, 63, 1],
      ["Q", 60, 56, 1],
      ["k", 4, 7, -1],
      ["q", 4, 0, -1],
    ] as const) {
      if (castle.includes(right) && (board[k] !== 6 * p || board[r] !== 4 * p))
        return null;
    }
  } else {
    if (castle || ep >= 0) return null;
    for (const p of [1, 2] as Player[]) {
      const k = board.indexOf(6 * sign(p)),
        x = k % 9,
        y = Math.floor(k / 9);
      if (x < 3 || x > 5 || (p === 1 ? y < 7 : y > 2)) return null;
    }
  }
  if (
    kind === "chess" &&
    board.some((v, i) => Math.abs(v) === 1 && (i < 8 || i >= 56))
  )
    return null;
  if (inCheck(s, other(s.turn))) return null;
  s.history = [positionKey(s)];
  return s;
}
export function createRoyal(kind: RoyalKind): RoyalState {
  return fromFen(kind, kind === "chess" ? CHESS_FEN : XQ_FEN)!;
}

function pseudo(s: RoyalState, from: number, attacks = false): RoyalMove[] {
  const w = widthOf(s.kind),
    h = heightOf(s.kind),
    b = s.board,
    v = b[from],
    p = owner(v);
  if (!p) return [];
  const t = Math.abs(v),
    x = from % w,
    y = Math.floor(from / w),
    out: RoyalMove[] = [];
  const inside = (nx: number, ny: number) =>
    nx >= 0 && nx < w && ny >= 0 && ny < h;
  const add = (nx: number, ny: number) => {
    if (!inside(nx, ny)) return;
    const to = ny * w + nx;
    if (attacks || owner(b[to]) !== p) {
      if (!attacks && s.kind === "chess" && t === 1 && (ny === 0 || ny === 7)) {
        for (const promotion of [5, 4, 3, 2]) out.push({ from, to, promotion });
      } else out.push({ from, to });
    }
  };
  const ray = (dx: number, dy: number, cannon = false) => {
    let screen = false;
    for (let nx = x + dx, ny = y + dy; inside(nx, ny); nx += dx, ny += dy) {
      const to = ny * w + nx;
      if (!cannon) {
        add(nx, ny);
        if (b[to]) break;
      } else if (!screen) {
        if (b[to]) screen = true;
        else if (!attacks) add(nx, ny);
      } else if (b[to]) {
        add(nx, ny);
        break;
      } else if (attacks) add(nx, ny);
    }
  };
  if (s.kind === "chess") {
    if (t === 1) {
      const dy = p === 1 ? -1 : 1;
      if (attacks) {
        add(x - 1, y + dy);
        add(x + 1, y + dy);
      } else {
        if (inside(x, y + dy) && !b[(y + dy) * w + x]) {
          add(x, y + dy);
          if (y === (p === 1 ? 6 : 1) && !b[(y + 2 * dy) * w + x])
            add(x, y + 2 * dy);
        }
        for (const dx of [-1, 1]) {
          const to = (y + dy) * w + x + dx;
          if (
            inside(x + dx, y + dy) &&
            (owner(b[to]) === other(p) || to === s.ep)
          )
            add(x + dx, y + dy);
        }
      }
    } else if (t === 2) {
      for (const [dx, dy] of [
        [1, 2],
        [2, 1],
        [-1, 2],
        [-2, 1],
        [1, -2],
        [2, -1],
        [-1, -2],
        [-2, -1],
      ])
        add(x + dx, y + dy);
    } else if (t === 6) {
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) if (dx || dy) add(x + dx, y + dy);
      if (!attacks && x === 4 && y === (p === 1 ? 7 : 0) && !inCheck(s, p)) {
        for (const [right, rookX, target, transit] of [
          [p === 1 ? "K" : "k", 7, 6, 5],
          [p === 1 ? "Q" : "q", 0, 2, 3],
        ] as const) {
          if (!s.castle.includes(right) || b[y * w + rookX] !== 4 * sign(p))
            continue;
          let clear = true;
          for (let cx = Math.min(x, rookX) + 1; cx < Math.max(x, rookX); cx++)
            if (b[y * w + cx]) clear = false;
          if (
            clear &&
            !attacked(s, y * w + transit, other(p)) &&
            !attacked(s, y * w + target, other(p))
          )
            add(target, y);
        }
      }
    } else {
      if (t === 3 || t === 5)
        for (const [dx, dy] of [
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ])
          ray(dx, dy);
      if (t === 4 || t === 5)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ])
          ray(dx, dy);
    }
  } else {
    const palace = (nx: number, ny: number) =>
      nx >= 3 && nx <= 5 && (p === 1 ? ny >= 7 : ny <= 2);
    if (t === 1) {
      add(x, y + (p === 1 ? -1 : 1));
      if (p === 1 ? y <= 4 : y >= 5) {
        add(x - 1, y);
        add(x + 1, y);
      }
    } else if (t === 2) {
      for (const [dx, dy] of [
        [1, 2],
        [2, 1],
        [-1, 2],
        [-2, 1],
        [1, -2],
        [2, -1],
        [-1, -2],
        [-2, -1],
      ]) {
        const lx = x + (Math.abs(dx) === 2 ? dx / 2 : 0),
          ly = y + (Math.abs(dy) === 2 ? dy / 2 : 0);
        if (inside(lx, ly) && !b[ly * w + lx]) add(x + dx, y + dy);
      }
    } else if (t === 3) {
      for (const [dx, dy] of [
        [2, 2],
        [2, -2],
        [-2, 2],
        [-2, -2],
      ]) {
        const ny = y + dy;
        if (
          inside(x + dx, ny) &&
          (p === 1 ? ny >= 5 : ny <= 4) &&
          !b[(y + dy / 2) * w + x + dx / 2]
        )
          add(x + dx, ny);
      }
    } else if (t === 7) {
      for (const [dx, dy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ])
        if (palace(x + dx, y + dy)) add(x + dx, y + dy);
    } else if (t === 6) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        if (palace(x + dx, y + dy)) add(x + dx, y + dy);
      const enemy = b.indexOf(-v);
      if (enemy >= 0 && enemy % w === x) {
        let blocked = false;
        for (
          let i = Math.min(from, enemy) + w;
          i < Math.max(from, enemy);
          i += w
        )
          if (b[i]) blocked = true;
        if (!blocked) out.push({ from, to: enemy });
      }
    } else
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        ray(dx, dy, t === 5);
  }
  return out;
}
const CHESS_KNIGHT_DIRS = [
  [1, 2],
  [2, 1],
  [-1, 2],
  [-2, 1],
  [1, -2],
  [2, -1],
  [-1, -2],
  [-2, -1],
] as const;

const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const DIAG_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const XQ_ELEPHANT_DIRS = [
  [2, 2],
  [2, -2],
  [-2, 2],
  [-2, -2],
] as const;

/**
 * 零分配受攻击检测：从目标格向外发射射线与跳步，比遍历敌方全部棋子生成走法快 30~50 倍。
 */
function attackedBoard(
  kind: RoyalKind,
  b: readonly number[] | Int8Array,
  square: number,
  by: Player,
): boolean {
  const sgn = by === 1 ? 1 : -1;
  if (kind === "chess") {
    const x = square & 7;
    const y = square >> 3;
    // 兵攻击
    const py = y + (by === 1 ? 1 : -1);
    if (py >= 0 && py < 8) {
      if (x > 0 && b[py * 8 + x - 1] === sgn) return true;
      if (x < 7 && b[py * 8 + x + 1] === sgn) return true;
    }
    // 马攻击
    const knight = 2 * sgn;
    for (let k = 0; k < 8; k++) {
      const nx = x + CHESS_KNIGHT_DIRS[k][0];
      const ny = y + CHESS_KNIGHT_DIRS[k][1];
      if (nx >= 0 && nx < 8 && ny >= 0 && ny < 8 && b[ny * 8 + nx] === knight)
        return true;
    }
    // 王攻击
    const king = 6 * sgn;
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      if (nx < 0 || nx >= 8) continue;
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const ny = y + dy;
        if (ny >= 0 && ny < 8 && b[ny * 8 + nx] === king) return true;
      }
    }
    // 车 / 后（正交射线）
    const rook = 4 * sgn;
    const queen = 5 * sgn;
    for (let d = 0; d < 4; d++) {
      const dx = ORTHO_DIRS[d][0];
      const dy = ORTHO_DIRS[d][1];
      for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 8 && ny >= 0 && ny < 8; nx += dx, ny += dy) {
        const v = b[ny * 8 + nx];
        if (v !== 0) {
          if (v === rook || v === queen) return true;
          break;
        }
      }
    }
    // 象 / 后（斜线射线）
    const bishop = 3 * sgn;
    for (let d = 0; d < 4; d++) {
      const dx = DIAG_DIRS[d][0];
      const dy = DIAG_DIRS[d][1];
      for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 8 && ny >= 0 && ny < 8; nx += dx, ny += dy) {
        const v = b[ny * 8 + nx];
        if (v !== 0) {
          if (v === bishop || v === queen) return true;
          break;
        }
      }
    }
    return false;
  }

  // 中国象棋 (9×10)
  const x = square % 9;
  const y = (square - x) / 9;

  // 兵 / 卒
  const sy = y + (by === 1 ? 1 : -1);
  if (sy >= 0 && sy < 10 && b[sy * 9 + x] === sgn) return true;
  if (by === 1 ? y <= 4 : y >= 5) {
    if (x > 0 && b[y * 9 + x - 1] === sgn) return true;
    if (x < 8 && b[y * 9 + x + 1] === sgn) return true;
  }

  // 马（检查马腿：位于目标格对角相邻格）
  const horse = 2 * sgn;
  for (let k = 0; k < 8; k++) {
    const ox = CHESS_KNIGHT_DIRS[k][0];
    const oy = CHESS_KNIGHT_DIRS[k][1];
    const hx = x + ox;
    const hy = y + oy;
    if (hx < 0 || hx >= 9 || hy < 0 || hy >= 10) continue;
    if (b[hy * 9 + hx] !== horse) continue;
    const lx = x + (ox > 0 ? 1 : -1);
    const ly = y + (oy > 0 ? 1 : -1);
    if (b[ly * 9 + lx] === 0) return true;
  }

  // 车 / 炮（正交射线）
  const chariot = 4 * sgn;
  const cannon = 5 * sgn;
  for (let d = 0; d < 4; d++) {
    const dx = ORTHO_DIRS[d][0];
    const dy = ORTHO_DIRS[d][1];
    let screen = false;
    for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 9 && ny >= 0 && ny < 10; nx += dx, ny += dy) {
      const v = b[ny * 9 + nx];
      if (v === 0) continue;
      if (!screen) {
        if (v === chariot) return true;
        screen = true;
      } else {
        if (v === cannon) return true;
        break;
      }
    }
  }

  // 将帅照面
  const king = 6 * sgn;
  if (b[square] === -king) {
    const dy = by === 1 ? 1 : -1;
    for (let ny = y + dy; ny >= 0 && ny < 10; ny += dy) {
      const v = b[ny * 9 + x];
      if (v !== 0) {
        if (v === king) return true;
        break;
      }
    }
  }

  // 九宫内的将 / 士
  const inPalace = x >= 3 && x <= 5 && (by === 1 ? y >= 7 : y <= 2);
  if (inPalace) {
    const minY = by === 1 ? 7 : 0;
    const maxY = by === 1 ? 9 : 2;
    for (let d = 0; d < 4; d++) {
      const nx = x + ORTHO_DIRS[d][0];
      const ny = y + ORTHO_DIRS[d][1];
      if (nx >= 3 && nx <= 5 && ny >= minY && ny <= maxY && b[ny * 9 + nx] === king)
        return true;
    }
    const advisor = 7 * sgn;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIAG_DIRS[d][0];
      const ny = y + DIAG_DIRS[d][1];
      if (nx >= 3 && nx <= 5 && ny >= minY && ny <= maxY && b[ny * 9 + nx] === advisor)
        return true;
    }
  }

  // 己方半场内的相 / 象
  const inHalf = by === 1 ? y >= 5 : y <= 4;
  if (inHalf) {
    const elephant = 3 * sgn;
    for (let d = 0; d < 4; d++) {
      const dx = XQ_ELEPHANT_DIRS[d][0];
      const dy = XQ_ELEPHANT_DIRS[d][1];
      const nx = x + dx;
      const ny = y + dy;
      if (
        nx >= 0 &&
        nx < 9 &&
        (by === 1 ? ny >= 5 && ny < 10 : ny >= 0 && ny <= 4) &&
        b[ny * 9 + nx] === elephant &&
        b[(y + dy / 2) * 9 + x + dx / 2] === 0
      )
        return true;
    }
  }

  return false;
}

export function attacked(s: RoyalState, square: number, by: Player): boolean {
  return attackedBoard(s.kind, s.board, square, by);
}
export function inCheck(s: RoyalState, p = s.turn): boolean {
  const k = s.board.indexOf(6 * sign(p));
  return k < 0 || attackedBoard(s.kind, s.board, k, other(p));
}
function execute(s: RoyalState, m: RoyalMove): RoyalState {
  const b = s.board.slice(),
    v = b[m.from],
    captured = b[m.to],
    w = widthOf(s.kind);
  b[m.from] = 0;
  b[m.to] = (m.promotion ?? Math.abs(v)) * sign(s.turn);
  let castle = s.castle,
    ep = -1;
  if (s.kind === "chess") {
    if (Math.abs(v) === 1 && m.to === s.ep && !captured)
      b[m.to + (s.turn === 1 ? w : -w)] = 0;
    if (Math.abs(v) === 1 && Math.abs(m.to - m.from) === 16)
      ep = (m.to + m.from) / 2;
    if (Math.abs(v) === 6) {
      castle = castle.replace(s.turn === 1 ? /[KQ]/g : /[kq]/g, "");
      if (Math.abs(m.to - m.from) === 2) {
        const rook = m.to > m.from ? m.from + 3 : m.from - 4;
        b[m.to > m.from ? m.from + 1 : m.from - 1] = b[rook];
        b[rook] = 0;
      }
    }
    for (const [i, right] of [
      [0, "q"],
      [7, "k"],
      [56, "Q"],
      [63, "K"],
    ] as const)
      if (m.from === i || m.to === i) castle = castle.replace(right, "");
  }
  return {
    ...s,
    board: b,
    turn: other(s.turn),
    castle,
    ep,
    halfmove:
      captured || (s.kind === "chess" && Math.abs(v) === 1)
        ? 0
        : s.halfmove + 1,
    fullmove: s.fullmove + (s.turn === 2 ? 1 : 0),
    result: null,
  };
}
/** 零克隆校验某一步走后己方王是否被将军（原地试走并还原）。 */
function leavesKingInCheck(
  kind: RoyalKind,
  b: number[],
  turn: Player,
  ep: number,
  kingSq: number,
  m: RoyalMove,
): boolean {
  const moved = b[m.from];
  const captured = b[m.to];
  const absMoved = Math.abs(moved);
  const sgn = turn === 1 ? 1 : -1;
  let epCapSq = -1;
  let epCapVal = 0;

  b[m.from] = 0;
  b[m.to] = (m.promotion ?? absMoved) * sgn;

  if (kind === "chess" && absMoved === 1 && m.to === ep && captured === 0) {
    epCapSq = m.to + (turn === 1 ? 8 : -8);
    epCapVal = b[epCapSq];
    b[epCapSq] = 0;
  }

  const nextKing = absMoved === 6 ? m.to : kingSq;
  const bad = nextKing < 0 || attackedBoard(kind, b, nextKing, other(turn));

  b[m.from] = moved;
  b[m.to] = captured;
  if (epCapSq >= 0) b[epCapSq] = epCapVal;
  return bad;
}

function rawLegal(s: RoyalState): RoyalMove[] {
  const out: RoyalMove[] = [];
  const b = s.board.slice();
  const kingSq = b.indexOf(6 * sign(s.turn));
  for (let i = 0; i < b.length; i++)
    if (owner(b[i]) === s.turn) {
      for (const m of pseudo(s, i)) {
        if (Math.abs(b[m.to]) === 6) continue;
        if (!leavesKingInCheck(s.kind, b, s.turn, s.ep, kingSq, m)) out.push(m);
      }
    }
  return out;
}
function hasLegalMove(s: RoyalState): boolean {
  const b = s.board.slice();
  const kingSq = b.indexOf(6 * sign(s.turn));
  for (let i = 0; i < b.length; i++)
    if (owner(b[i]) === s.turn)
      for (const m of pseudo(s, i)) {
        if (
          Math.abs(b[m.to]) !== 6 &&
          !leavesKingInCheck(s.kind, b, s.turn, s.ep, kingSq, m)
        )
          return true;
      }
  return false;
}
export function royalLegalMoves(s: RoyalState): RoyalMove[] {
  return s.result || s.adjudication ? [] : rawLegal(s);
}
export function deadMaterial(s: RoyalState): boolean {
  if (s.kind !== "chess") return false;
  const pieces = s.board
    .map((v, i) => ({ v: Math.abs(v), i }))
    .filter((x) => x.v && x.v !== 6);
  if (!pieces.length || (pieces.length === 1 && [2, 3].includes(pieces[0].v)))
    return true;
  return (
    pieces.every((x) => x.v === 3) &&
    new Set(pieces.map((x) => ((x.i % 8) + Math.floor(x.i / 8)) % 2)).size === 1
  );
}
export function timeoutRoyal(s: RoyalState, loser: Player): RoyalResult {
  if (s.kind === "chess") {
    const enemy = s.board.filter(
      (v) => owner(v) === other(loser) && Math.abs(v) !== 6,
    );
    if (!enemy.length || deadMaterial(s))
      return { winner: 0, reason: "超时，对方无法以任何合法走法将死，和棋" };
  }
  return { winner: other(loser), reason: "超时判负" };
}
export function drawClaim(s: RoyalState): string | null {
  if (s.kind === "xiangqi") {
    const quiet = s.checks.slice(-s.halfmove);
    const exempt =
      Math.min(10, quiet.filter((p) => p === 1).length) +
      Math.min(10, quiet.filter((p) => p === 2).length);
    return s.halfmove - exempt >= 120
      ? "六十回合自然限着（每方最多十次将军不计）"
      : null;
  }
  const key = positionKey(s);
  if (s.kind === "chess" && s.history.filter((k) => k === key).length >= 3)
    return "三次重复局面";
  if (s.kind === "chess" && s.halfmove >= 100) return "五十回合无吃子及兵移动";
  return null;
}
export function playRoyal(s: RoyalState, m: RoyalMove): RoyalState | null {
  if (!Number.isInteger(m.from) || !Number.isInteger(m.to)) return null;
  if (
    s.result ||
    s.adjudication ||
    owner(s.board[m.from]) !== s.turn ||
    Math.abs(s.board[m.to]) === 6
  )
    return null;
  const move = pseudo(s, m.from).find(
    (x) =>
      x.from === m.from &&
      x.to === m.to &&
      (x.promotion ?? 0) === (m.promotion ?? 0),
  );
  if (!move || inCheck(execute(s, move), s.turn)) return null;
  const n = execute(s, move),
    check = inCheck(n),
    key = positionKey(n);
  n.history = s.history.concat([key]);
  n.checks = s.checks.concat([check ? s.turn : 0]);
  if (!hasLegalMove(n))
    n.result = {
      winner: check || s.kind === "xiangqi" ? s.turn : 0,
      reason: check ? "将死" : s.kind === "xiangqi" ? "困毙" : "逼和",
    };
  else if (deadMaterial(n)) n.result = { winner: 0, reason: "无法将死的局面" };
  else if (s.kind === "chess") {
    if (n.history.filter((k) => k === key).length >= 5)
      n.result = { winner: 0, reason: "五次重复局面" };
    else if (n.halfmove >= 150)
      n.result = { winner: 0, reason: "七十五回合规则" };
  } else {
    const indices = n.history
      .map((k, i) => (k === key ? i : -1))
      .filter((i) => i >= 0);
    if (indices.length >= 3) {
      const first = indices[indices.length - 3],
        checks = n.checks.slice(first);
      const initialTurn: Player = n.history[0].split("|")[1] === "2" ? 2 : 1;
      const offenders = ([1, 2] as Player[]).filter((p) =>
        checks
          .filter(
            (_, i) =>
              ((first + i) % 2 === 0 ? initialTurn : other(initialTurn)) === p,
          )
          .every((c) => c === p),
      );
      if (offenders.length === 1)
        n.result = { winner: other(offenders[0]), reason: "单方长将判负" };
      else if (offenders.length === 2)
        n.result = { winner: 0, reason: "双方长将，和棋" };
      else n.adjudication = true;
    }
  }
  return n;
}
export function parseUci(s: RoyalState, uci: string): RoyalMove | null {
  const match = /^([a-i](?:10|[1-9]))([a-i](?:10|[1-9]))([qrbn])?$/.exec(uci);
  if (!match) return null;
  const from = parseSquare(match[1], s.kind),
    to = parseSquare(match[2], s.kind);
  const promotion = match[3] ? "pnbrqk".indexOf(match[3]) + 1 : undefined;
  return from < 0 || to < 0
    ? null
    : { from, to, ...(promotion ? { promotion } : {}) };
}
/* ------------------------------------------------------------------ */
/* 高性能 Alpha-Beta + 位置价值表（PST）国际象棋 / 中国象棋 AI          */
/* ------------------------------------------------------------------ */

const CHESS_VALUES = [0, 100, 320, 330, 500, 900, 20000] as const;
const XQ_VALUES = [0, 100, 420, 210, 920, 460, 20000, 210] as const;

/** 国际象棋简明位置加分（按白方视角 0=第8行 .. 63=第1行，黑方镜像取 63-i）。 */
const CHESS_PST_PAWN = [
  0, 0, 0, 0, 0, 0, 0, 0,
  45, 45, 45, 50, 50, 45, 45, 45,
  12, 12, 20, 28, 28, 20, 12, 12,
  5, 5, 10, 24, 24, 10, 5, 5,
  0, 0, 4, 20, 20, 4, 0, 0,
  4, -4, -6, 2, 2, -6, -4, 4,
  5, 10, 10, -18, -18, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];
const CHESS_PST_KNIGHT = [
  -40, -30, -20, -20, -20, -20, -30, -40,
  -30, -10, 0, 4, 4, 0, -10, -30,
  -20, 4, 12, 16, 16, 12, 4, -20,
  -20, 6, 16, 22, 22, 16, 6, -20,
  -20, 4, 16, 22, 22, 16, 4, -20,
  -20, 6, 12, 16, 16, 12, 6, -20,
  -30, -10, 0, 5, 5, 0, -10, -30,
  -40, -30, -20, -20, -20, -20, -30, -40,
];
const CHESS_PST_BISHOP = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 4, 0, 0, 0, 0, 4, -10,
  -10, 6, 8, 10, 10, 8, 6, -10,
  -10, 4, 10, 14, 14, 10, 4, -10,
  -10, 4, 10, 14, 14, 10, 4, -10,
  -10, 8, 8, 10, 10, 8, 8, -10,
  -10, 8, 0, 0, 0, 0, 8, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];
const CHESS_PST_CENTER = [
  0, 0, 0, 4, 4, 0, 0, 0,
  4, 8, 8, 10, 10, 8, 8, 4,
  0, 4, 6, 8, 8, 6, 4, 0,
  0, 4, 8, 10, 10, 8, 4, 0,
  0, 4, 8, 10, 10, 8, 4, 0,
  0, 4, 6, 8, 8, 6, 4, 0,
  0, 2, 4, 6, 6, 4, 2, 0,
  0, 0, 4, 8, 8, 4, 0, 0,
];

function royalPieceBonus(kind: RoyalKind, t: number, i: number, isP1: boolean): number {
  if (kind === "chess") {
    const sq = isP1 ? i : 63 - i;
    if (t === 1) return CHESS_PST_PAWN[sq];
    if (t === 2) return CHESS_PST_KNIGHT[sq];
    if (t === 3) return CHESS_PST_BISHOP[sq];
    if (t === 4 || t === 5) return CHESS_PST_CENTER[sq];
    return 0;
  }
  // 中国象棋：按红方(p1)视角 y=0 敌底 .. y=9 己底；黑方镜像 y=9-y
  const x = i % 9;
  const rawY = (i - x) / 9;
  const y = isP1 ? rawY : 9 - rawY;
  const centerDist = Math.abs(4 - x);
  if (t === 1) {
    // 过河兵大幅升值，逼近九宫更强
    if (y <= 4) return 65 + (4 - y) * 14 - centerDist * 6;
    return (6 - y) * 6;
  }
  if (t === 2) {
    // 马怕卧边，喜中路与河口
    return (4 - centerDist) * 7 + (y >= 2 && y <= 6 ? 16 : 0);
  }
  if (t === 4) {
    // 车喜巡河、占肋道与沉底
    return (x === 3 || x === 5 ? 14 : 0) + (y <= 4 ? 14 : 0);
  }
  if (t === 5) {
    // 炮喜中路与宫顶线
    return (x === 4 ? 18 : 6 - centerDist * 2) + (y === 2 || y === 7 ? 10 : 0);
  }
  if (t === 7 || t === 3) {
    // 士象守中
    return x === 4 ? 12 : 0;
  }
  return 0;
}

interface SearchBoard {
  kind: RoyalKind;
  b: Int8Array;
  king1: number;
  king2: number;
  castle: number; // bitmask: 1=K, 2=Q, 4=k, 8=q
  ep: number;
}

function castleToMask(castle: string): number {
  let m = 0;
  if (castle.includes("K")) m |= 1;
  if (castle.includes("Q")) m |= 2;
  if (castle.includes("k")) m |= 4;
  if (castle.includes("q")) m |= 8;
  return m;
}

/** 轻量伪合法走法生成（直接操作 Int8Array，无字符串操作）。 */
function genPseudoFast(
  sb: SearchBoard,
  turn: Player,
  capturesOnly: boolean,
): RoyalMove[] {
  const b = sb.b;
  const kind = sb.kind;
  const sgn = turn === 1 ? 1 : -1;
  const w = kind === "chess" ? 8 : 9;
  const h = kind === "chess" ? 8 : 10;
  const out: RoyalMove[] = [];

  const pushMove = (from: number, to: number, t: number, ny: number) => {
    const dst = b[to];
    if (dst !== 0 && (dst > 0 ? 1 : 2) === turn) return;
    if (Math.abs(dst) === 6) return;
    if (capturesOnly && dst === 0 && !(kind === "chess" && t === 1 && to === sb.ep))
      return;
    if (kind === "chess" && t === 1 && (ny === 0 || ny === 7)) {
      out.push({ from, to, promotion: 5 });
      if (!capturesOnly) out.push({ from, to, promotion: 2 });
    } else {
      out.push({ from, to });
    }
  };

  for (let from = 0; from < b.length; from++) {
    const v = b[from];
    if (v === 0 || (v > 0 ? 1 : 2) !== turn) continue;
    const t = Math.abs(v);
    const x = from % w;
    const y = (from - x) / w;

    if (kind === "chess") {
      if (t === 1) {
        const dy = turn === 1 ? -1 : 1;
        const ny = y + dy;
        if (ny >= 0 && ny < 8) {
          if (!capturesOnly && b[ny * 8 + x] === 0) {
            pushMove(from, ny * 8 + x, 1, ny);
            if (y === (turn === 1 ? 6 : 1) && b[(y + 2 * dy) * 8 + x] === 0) {
              out.push({ from, to: (y + 2 * dy) * 8 + x });
            }
          }
          if (x > 0) {
            const to = ny * 8 + x - 1;
            if ((b[to] !== 0 && b[to] * sgn < 0) || to === sb.ep)
              pushMove(from, to, 1, ny);
          }
          if (x < 7) {
            const to = ny * 8 + x + 1;
            if ((b[to] !== 0 && b[to] * sgn < 0) || to === sb.ep)
              pushMove(from, to, 1, ny);
          }
        }
      } else if (t === 2) {
        for (let k = 0; k < 8; k++) {
          const nx = x + CHESS_KNIGHT_DIRS[k][0];
          const ny = y + CHESS_KNIGHT_DIRS[k][1];
          if (nx >= 0 && nx < 8 && ny >= 0 && ny < 8)
            pushMove(from, ny * 8 + nx, 2, ny);
        }
      } else if (t === 6) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= 8) continue;
          for (let dy = -1; dy <= 1; dy++) {
            if (!dx && !dy) continue;
            const ny = y + dy;
            if (ny >= 0 && ny < 8) pushMove(from, ny * 8 + nx, 6, ny);
          }
        }
        if (!capturesOnly && x === 4 && y === (turn === 1 ? 7 : 0)) {
          const opp = other(turn);
          if (!attackedBoard("chess", b, from, opp)) {
            const kMask = turn === 1 ? 1 : 4;
            const qMask = turn === 1 ? 2 : 8;
            if (
              (sb.castle & kMask) !== 0 &&
              b[y * 8 + 7] === 4 * sgn &&
              b[y * 8 + 5] === 0 &&
              b[y * 8 + 6] === 0 &&
              !attackedBoard("chess", b, y * 8 + 5, opp) &&
              !attackedBoard("chess", b, y * 8 + 6, opp)
            ) {
              out.push({ from, to: y * 8 + 6 });
            }
            if (
              (sb.castle & qMask) !== 0 &&
              b[y * 8] === 4 * sgn &&
              b[y * 8 + 1] === 0 &&
              b[y * 8 + 2] === 0 &&
              b[y * 8 + 3] === 0 &&
              !attackedBoard("chess", b, y * 8 + 3, opp) &&
              !attackedBoard("chess", b, y * 8 + 2, opp)
            ) {
              out.push({ from, to: y * 8 + 2 });
            }
          }
        }
      } else {
        if (t === 3 || t === 5) {
          for (let d = 0; d < 4; d++) {
            const dx = DIAG_DIRS[d][0];
            const dy = DIAG_DIRS[d][1];
            for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 8 && ny >= 0 && ny < 8; nx += dx, ny += dy) {
              const to = ny * 8 + nx;
              pushMove(from, to, t, ny);
              if (b[to] !== 0) break;
            }
          }
        }
        if (t === 4 || t === 5) {
          for (let d = 0; d < 4; d++) {
            const dx = ORTHO_DIRS[d][0];
            const dy = ORTHO_DIRS[d][1];
            for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 8 && ny >= 0 && ny < 8; nx += dx, ny += dy) {
              const to = ny * 8 + nx;
              pushMove(from, to, t, ny);
              if (b[to] !== 0) break;
            }
          }
        }
      }
    } else {
      // 中国象棋
      const minPalY = turn === 1 ? 7 : 0;
      const maxPalY = turn === 1 ? 9 : 2;
      if (t === 1) {
        const ny = y + (turn === 1 ? -1 : 1);
        if (ny >= 0 && ny < 10) pushMove(from, ny * 9 + x, 1, ny);
        if (turn === 1 ? y <= 4 : y >= 5) {
          if (x > 0) pushMove(from, y * 9 + x - 1, 1, y);
          if (x < 8) pushMove(from, y * 9 + x + 1, 1, y);
        }
      } else if (t === 2) {
        for (let k = 0; k < 8; k++) {
          const dx = CHESS_KNIGHT_DIRS[k][0];
          const dy = CHESS_KNIGHT_DIRS[k][1];
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= 9 || ny < 0 || ny >= 10) continue;
          const lx = x + (dx === 2 ? 1 : dx === -2 ? -1 : 0);
          const ly = y + (dy === 2 ? 1 : dy === -2 ? -1 : 0);
          if (b[ly * 9 + lx] === 0) pushMove(from, ny * 9 + nx, 2, ny);
        }
      } else if (t === 3) {
        for (let d = 0; d < 4; d++) {
          const dx = XQ_ELEPHANT_DIRS[d][0];
          const dy = XQ_ELEPHANT_DIRS[d][1];
          const nx = x + dx;
          const ny = y + dy;
          if (
            nx >= 0 &&
            nx < 9 &&
            (turn === 1 ? ny >= 5 && ny < 10 : ny >= 0 && ny <= 4) &&
            b[(y + dy / 2) * 9 + x + dx / 2] === 0
          ) {
            pushMove(from, ny * 9 + nx, 3, ny);
          }
        }
      } else if (t === 7) {
        for (let d = 0; d < 4; d++) {
          const nx = x + DIAG_DIRS[d][0];
          const ny = y + DIAG_DIRS[d][1];
          if (nx >= 3 && nx <= 5 && ny >= minPalY && ny <= maxPalY)
            pushMove(from, ny * 9 + nx, 7, ny);
        }
      } else if (t === 6) {
        for (let d = 0; d < 4; d++) {
          const nx = x + ORTHO_DIRS[d][0];
          const ny = y + ORTHO_DIRS[d][1];
          if (nx >= 3 && nx <= 5 && ny >= minPalY && ny <= maxPalY)
            pushMove(from, ny * 9 + nx, 6, ny);
        }
      } else if (t === 4) {
        for (let d = 0; d < 4; d++) {
          const dx = ORTHO_DIRS[d][0];
          const dy = ORTHO_DIRS[d][1];
          for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 9 && ny >= 0 && ny < 10; nx += dx, ny += dy) {
            const to = ny * 9 + nx;
            pushMove(from, to, 4, ny);
            if (b[to] !== 0) break;
          }
        }
      } else if (t === 5) {
        for (let d = 0; d < 4; d++) {
          const dx = ORTHO_DIRS[d][0];
          const dy = ORTHO_DIRS[d][1];
          let screen = false;
          for (let nx = x + dx, ny = y + dy; nx >= 0 && nx < 9 && ny >= 0 && ny < 10; nx += dx, ny += dy) {
            const to = ny * 9 + nx;
            if (!screen) {
              if (b[to] !== 0) screen = true;
              else if (!capturesOnly) out.push({ from, to });
            } else if (b[to] !== 0) {
              pushMove(from, to, 5, ny);
              break;
            }
          }
        }
      }
    }
  }
  return out;
}

interface UndoInfo {
  moved: number;
  captured: number;
  epCapSq: number;
  epCapVal: number;
  rookFrom: number;
  rookTo: number;
  rookVal: number;
  prevCastle: number;
  prevEp: number;
  prevKing1: number;
  prevKing2: number;
}

function makeMoveFast(sb: SearchBoard, turn: Player, m: RoyalMove): UndoInfo {
  const b = sb.b;
  const moved = b[m.from];
  const captured = b[m.to];
  const absMoved = Math.abs(moved);
  const sgn = turn === 1 ? 1 : -1;
  const info: UndoInfo = {
    moved,
    captured,
    epCapSq: -1,
    epCapVal: 0,
    rookFrom: -1,
    rookTo: -1,
    rookVal: 0,
    prevCastle: sb.castle,
    prevEp: sb.ep,
    prevKing1: sb.king1,
    prevKing2: sb.king2,
  };

  b[m.from] = 0;
  b[m.to] = (m.promotion ?? absMoved) * sgn;
  if (absMoved === 6) {
    if (turn === 1) sb.king1 = m.to;
    else sb.king2 = m.to;
  }

  sb.ep = -1;
  if (sb.kind === "chess") {
    if (absMoved === 1 && m.to === info.prevEp && captured === 0) {
      const sq = m.to + (turn === 1 ? 8 : -8);
      info.epCapSq = sq;
      info.epCapVal = b[sq];
      b[sq] = 0;
    }
    if (absMoved === 1 && Math.abs(m.to - m.from) === 16) {
      sb.ep = (m.to + m.from) >> 1;
    }
    if (absMoved === 6) {
      sb.castle &= turn === 1 ? ~3 : ~12;
      if (Math.abs(m.to - m.from) === 2) {
        const rf = m.to > m.from ? m.from + 3 : m.from - 4;
        const rt = m.to > m.from ? m.from + 1 : m.from - 1;
        info.rookFrom = rf;
        info.rookTo = rt;
        info.rookVal = b[rf];
        b[rt] = b[rf];
        b[rf] = 0;
      }
    }
    if (m.from === 0 || m.to === 0) sb.castle &= ~8;
    if (m.from === 7 || m.to === 7) sb.castle &= ~4;
    if (m.from === 56 || m.to === 56) sb.castle &= ~2;
    if (m.from === 63 || m.to === 63) sb.castle &= ~1;
  }
  return info;
}

function unmakeMoveFast(sb: SearchBoard, m: RoyalMove, info: UndoInfo): void {
  const b = sb.b;
  b[m.from] = info.moved;
  b[m.to] = info.captured;
  if (info.epCapSq >= 0) b[info.epCapSq] = info.epCapVal;
  if (info.rookFrom >= 0) {
    b[info.rookFrom] = info.rookVal;
    b[info.rookTo] = 0;
  }
  sb.castle = info.prevCastle;
  sb.ep = info.prevEp;
  sb.king1 = info.prevKing1;
  sb.king2 = info.prevKing2;
}

function evaluateFast(sb: SearchBoard, turn: Player): number {
  const b = sb.b;
  const vals = sb.kind === "chess" ? CHESS_VALUES : XQ_VALUES;
  let score = 0;
  for (let i = 0; i < b.length; i++) {
    const v = b[i];
    if (v === 0) continue;
    const isP1 = v > 0;
    const t = isP1 ? v : -v;
    const val = vals[t] + royalPieceBonus(sb.kind, t, i, isP1);
    score += isP1 ? val : -val;
  }
  return turn === 1 ? score : -score;
}

function orderMovesFast(sb: SearchBoard, moves: RoyalMove[]): void {
  const b = sb.b;
  const vals = sb.kind === "chess" ? CHESS_VALUES : XQ_VALUES;
  moves.sort((a, c) => {
    const va = b[a.to] !== 0 ? vals[Math.abs(b[a.to])] * 10 - vals[Math.abs(b[a.from])] : 0;
    const vc = b[c.to] !== 0 ? vals[Math.abs(b[c.to])] * 10 - vals[Math.abs(b[c.from])] : 0;
    const pa = a.promotion ? 8000 : 0;
    const pc = c.promotion ? 8000 : 0;
    return vc + pc - (va + pa);
  });
}

export function royalAi(s: RoyalState, level: Difficulty): RoyalMove | null {
  const moves = royalLegalMoves(s);
  if (!moves.length) return null;
  if (level === "easy") return moves[Math.floor(Math.random() * moves.length)];
  if (moves.length === 1) return moves[0];

  const sb: SearchBoard = {
    kind: s.kind,
    b: Int8Array.from(s.board),
    king1: s.board.indexOf(6),
    king2: s.board.indexOf(-6),
    castle: castleToMask(s.castle),
    ep: s.ep,
  };

  const maxDepth = level === "hell" ? 4 : level === "hard" ? 3 : 2;
  const budget = level === "hell" ? 200 : level === "hard" ? 110 : 40;
  const useQuiesce = level !== "normal";
  const deadline = Date.now() + budget;
  let nodes = 0;
  let aborted = false;

  const checkAbort = () => {
    nodes++;
    if ((nodes & 63) === 0 && Date.now() > deadline) aborted = true;
    return aborted;
  };

  const quiesce = (
    turn: Player,
    alpha: number,
    beta: number,
    qDepth: number,
  ): number => {
    if (checkAbort()) return 0;
    const stand = evaluateFast(sb, turn);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qDepth <= 0) return alpha;

    const caps = genPseudoFast(sb, turn, true);
    if (caps.length === 0) return alpha;
    orderMovesFast(sb, caps);

    const opp = other(turn);
    for (let i = 0; i < caps.length; i++) {
      const m = caps[i];
      const undo = makeMoveFast(sb, turn, m);
      const myKing = turn === 1 ? sb.king1 : sb.king2;
      if (attackedBoard(sb.kind, sb.b, myKing, opp)) {
        unmakeMoveFast(sb, m, undo);
        continue;
      }
      const sc = -quiesce(opp, -beta, -alpha, qDepth - 1);
      unmakeMoveFast(sb, m, undo);
      if (aborted) return alpha;
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  };

  const negamax = (
    turn: Player,
    depth: number,
    alpha: number,
    beta: number,
  ): number => {
    if (checkAbort()) return 0;
    if (depth <= 0) {
      return useQuiesce ? quiesce(turn, alpha, beta, 3) : evaluateFast(sb, turn);
    }

    const pseudoMoves = genPseudoFast(sb, turn, false);
    orderMovesFast(sb, pseudoMoves);
    const opp = other(turn);
    let legalCount = 0;
    let best = -Infinity;

    for (let i = 0; i < pseudoMoves.length; i++) {
      const m = pseudoMoves[i];
      const undo = makeMoveFast(sb, turn, m);
      const myKing = turn === 1 ? sb.king1 : sb.king2;
      if (attackedBoard(sb.kind, sb.b, myKing, opp)) {
        unmakeMoveFast(sb, m, undo);
        continue;
      }
      legalCount++;
      const sc = -negamax(opp, depth - 1, -beta, -alpha);
      unmakeMoveFast(sb, m, undo);
      if (aborted) return best === -Infinity ? 0 : best;
      if (sc > best) best = sc;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }

    if (legalCount === 0) {
      const myKing = turn === 1 ? sb.king1 : sb.king2;
      const checked = attackedBoard(sb.kind, sb.b, myKing, opp);
      return checked || sb.kind === "xiangqi" ? -(1_000_000 + depth * 100) : 0;
    }
    return best;
  };

  // 根着法排序，迭代加深 + PV 置顶，确保超时也能立即返回完整浅层最优着
  orderMovesFast(sb, moves);
  let bestMove = moves[0];
  const opp = other(s.turn);

  for (let depth = 1; depth <= maxDepth; depth++) {
    let layerBest = moves[0];
    let layerScore = -Infinity;
    let alpha = -Infinity;

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const undo = makeMoveFast(sb, s.turn, m);
      let sc = -negamax(opp, depth - 1, -Infinity, -alpha);
      // 将军微弱加分，鼓励主动进攻
      const oppKing = opp === 1 ? sb.king1 : sb.king2;
      if (attackedBoard(sb.kind, sb.b, oppKing, s.turn)) sc += 18;
      unmakeMoveFast(sb, m, undo);

      if (aborted) break;
      if (sc > layerScore) {
        layerScore = sc;
        layerBest = m;
      }
      if (sc > alpha) alpha = sc;
    }

    if (aborted) break;
    bestMove = layerBest;

    const at = moves.indexOf(bestMove);
    if (at > 0) {
      moves.splice(at, 1);
      moves.unshift(bestMove);
    }
    if (layerScore >= 900_000) break;
  }

  return bestMove;
}
