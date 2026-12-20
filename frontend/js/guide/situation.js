// 道の材料（calc/corners.js）と今いる所から、今出す案内を決める
//
// 答え（instruction）: {cue: 案内の言葉（calc/cue.js）, meters: 次までの残り, corner, earlier: 手前の似た角の s か null, mark: 使った目印か null,
//                          s: 地図に「今いる所」を置く所}

import { chooseCue, STRAIGHT, ARRIVED, TURN_BACK } from "../../calc/cue.js";
import { CONFIRMED_CORNERS } from "./confirmed-corners.js";

const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const ARRIVAL_DISTANCE = 12; // 目的地までこれより近ければ、着いたとする [m]
const VIEW_DISTANCE = 120;   // 手前の角と目的の角が、両方とも画面に入る距離 [m]

// 現地で確かめた角の表（confirmed-corners.js）を引く鍵
export function cornerKey({ nodeId, inBearing }) {
  return `${nodeId}:${DIRECTIONS[Math.round(inBearing / 45) % 8]}`;
}

// where: {position, s, passed, accuracy}（tracker.js の答え）
export function instructionAt(guide, where, confirmedCorners = CONFIRMED_CORNERS) {
  const total = guide.line.at(-1)[2];
  const corner = guide.corners[where.passed] ?? null;
  const isLost = where.position !== "matched";
  if (!isLost && !corner) {
    const meters = total - where.s;
    return { cue: meters <= ARRIVAL_DISTANCE ? ARRIVED : STRAIGHT, meters, corner: null, earlier: null, mark: null, s: where.s };
  }
  if (!corner) {
    return { cue: chooseCue({ position: "uncertain" }), meters: null, corner: null, earlier: null, mark: null, s: where.s };
  }

  const confirmed = confirmedCorners[cornerKey(corner)] ?? {};
  // 角を少し越えても、通過が確定するまでは同じ案内のまま、角の上で待つ（文と地図が食い違わないように）
  const s = Math.min(where.s, corner.s);
  const meters = Math.max(1, corner.s - s);
  const earlier = confirmed.earlierCorner ? corner.s - confirmed.earlierCorner : null;
  const accuracy = where.accuracy ?? 0;
  const isBeforeEarlier = earlier !== null && where.s < earlier + accuracy;
  // 手前の角と目的の角のどちらにいるか、誤差のせいで決められない
  const isAmbiguous = earlier !== null && accuracy > confirmed.earlierCorner / 2 && Math.abs(where.s - earlier) < accuracy;

  const cue = corner.isTurnBack && !isLost ? TURN_BACK : chooseCue({
    position: isLost || isAmbiguous ? "uncertain" : "matched",
    turn: corner.turn,
    meters,
    cues: confirmed.cues,
    complex: corner.complex,
    branchConfirmed: confirmed.branchConfirmed,
    branchText: confirmed.branchText,
    deadEndConfirmed: confirmed.deadEnd ?? corner.deadEnd,
    branchesVerified: confirmed.branchesVerified,
    cornersRemaining: isBeforeEarlier ? 2 : 1,
    onlyTurnSide: true,
    bothInView: meters <= VIEW_DISTANCE,
  });
  const mark = confirmed.cues?.find(({ id }) => id === cue.mark) ?? null;
  return { cue, meters, corner, earlier: cue.showNumbers ? earlier : null, mark, s };
}
