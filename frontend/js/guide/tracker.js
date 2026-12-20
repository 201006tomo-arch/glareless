// 今いる所（GPS）を、道の線に合わせる。1 回だけの位置の飛びで、案内が進んだり戻ったりしないようにする
//
// 使い方: const track = makeTracker(line, corners);
//         track({x, y, accuracy}) → {position: "matched" か "uncertain", s, passed: 通り過ぎた角の数}

import { distanceToSegment } from "../../calc/corners.js";

const MAX_ACCURACY = 35;  // GPS の誤差がこれより大きければ、信じない [m]
const MIN_OFF_ROUTE = 20; // 道からこれより離れたら、道の上とみなさない [m]（誤差が大きければ、その分だけ広げる）
const AHEAD = 150;        // 前回の場所から、前へこの範囲で探す [m]
const BEHIND = 40;
const TURNED_BACK = 25;   // これより戻った状態が続いたら、引き返したとみなす [m]
const CONFIRM = 2;        // 同じことが何回続いたら確定するか

export function makeTracker(line, corners) {
  let s = 0;
  let passed = 0;
  let misses = 0;
  let backs = 0;
  let passes = 0;
  let isFound = false; // 一度でも道の上と分かったか

  return function track(fix) {
    const near = fix.accuracy <= MAX_ACCURACY ? nearestOnLine(line, fix, isFound && misses < CONFIRM ? [s - BEHIND, s + AHEAD] : null) : null;
    if (!near || near.distance > Math.max(MIN_OFF_ROUTE, fix.accuracy)) {
      misses += 1;
      return answer();
    }
    misses = 0;
    isFound = true;

    backs = near.s < s - TURNED_BACK ? backs + 1 : 0;
    if (backs >= CONFIRM) { // 引き返した: 数え直す
      s = near.s;
      passed = corners.filter((corner) => corner.s < s).length;
      backs = 0;
      passes = 0;
    } else {
      s = Math.max(s, near.s);
    }

    // 角を、誤差より大きく越えた状態が 2 回続いたら、通り過ぎたと決める
    const next = corners[passed];
    const margin = Math.min(20, Math.max(5, fix.accuracy));
    passes = next && near.s > next.s + margin ? passes + 1 : 0;
    if (passes >= CONFIRM) {
      passed = corners.filter((corner) => near.s > corner.s + margin).length;
      passes = 0;
    }
    return answer();
  };

  function answer() {
    return { position: isFound && misses < CONFIRM ? "matched" : "uncertain", s, passed };
  }
}

// 線の上のいちばん近い所。range = [s の始まり, 終わり]（null なら全部）
function nearestOnLine(line, { x, y }, range) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay, aS] = line[i - 1];
    const [bx, by, bS] = line[i];
    if (range && (bS < range[0] || aS > range[1])) {
      continue;
    }
    const distance = distanceToSegment([x, y], [ax, ay], [bx, by]);
    if (!best || distance < best.distance - 0.01) {
      const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (bS - aS || 1);
      best = { distance, s: aS + Math.min(bS - aS, Math.max(0, along)) };
    }
  }
  return best;
}
