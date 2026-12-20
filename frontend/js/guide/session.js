// 案内を進める: 今いる所を受け取るたびに、道に合わせ、案内を決めて、画面に書く
//
// 流れ（位置が 1 回届くごと）:
//   位置（GPS か、再生） → tracker.js（道の上のどこか） → situation.js（何と言うか） → guide-screen.js（書く）
//                                                        → glare-level.js（まぶしいか）
//
// 使い方: const session = startGuide({ box, plan, guide, speed, isFixedTime, onOverview, onProblem });
//         session.here() → 今いる所 [x, y] か null　　session.stop()

import { toXY } from "../../calc/geo.js";
import { pointAt } from "../../calc/corners.js";
import { WALK_SPEED } from "../../calc/settings.js";
import { GUIDE_SOURCE } from "../data-source.js";
import { clockText } from "../text.js";
import { createGuideScreen } from "./guide-screen.js";
import { makeGlareLevel } from "./glare-level.js";
import { instructionAt } from "./situation.js";
import { makeTracker } from "./tracker.js";

const REPLAY_INTERVAL = 200; // 再生のとき、位置を作る間かく [ミリ秒]

// ---- 位置をもらう。どちらも「やめる関数」を返す ----

// スマホの位置情報
function watchGps(onFix, onProblem) {
  if (!navigator.geolocation) {
    onProblem("このブラウザでは、今いる場所が分かりません");
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    ({ coords }) => {
      const [x, y] = toXY(coords.latitude, coords.longitude);
      onFix({ x, y, accuracy: coords.accuracy });
    },
    (error) => {
      if (error.code === error.PERMISSION_DENIED) {
        onProblem("案内には位置情報が要ります。ブラウザの設定で許可してください");
      } else {
        onFix({ x: 0, y: 0, accuracy: Infinity }); // 今は分からない（建物の中など）
      }
    },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

// 動画・確認用の再生: 道の上を、歩く速さの speed 倍で進んだことにする（本当の位置ではない）
function replayWalk(line, speed, onFix) {
  const total = line.at(-1)[2];
  const start = Date.now();
  const id = setInterval(() => {
    // 回数ではなく時間で進める（窓が隠れてタイマーが遅れても、着く時刻がずれないように）
    const s = Math.min(total, WALK_SPEED / 60 * speed * (Date.now() - start) / 1000);
    const [x, y] = pointAt(line, s);
    onFix({ x, y, accuracy: 5 });
  }, REPLAY_INTERVAL);
  return () => clearInterval(id);
}

// ---- 案内 ----

// speed: 再生の速さ（null なら GPS を使う）　isFixedTime: 時刻を決めて計算した道か
export function startGuide({ box, plan, guide, speed, isFixedTime, onOverview, onProblem }) {
  const screen = createGuideScreen(box, guide, { destination: plan.to.name, source: GUIDE_SOURCE, onOverview });
  const track = makeTracker(guide.line, guide.corners);
  const updateGlare = makeGlareLevel();
  const total = guide.line.at(-1)[2];

  // 案内の中の時計。再生では speed 倍で進み、時刻を決めた道ではその時刻から始まる
  const realStart = Date.now();
  const start = isFixedTime ? new Date(plan.time).getTime() : realStart;
  const now = () => start + (Date.now() - realStart) * (speed ?? 1);

  let where = { position: "uncertain", s: 0, passed: 0, accuracy: null };
  let hasFix = false;
  let arrivedAt = null; // 着いた時刻（着いた後は、時計を進めない）

  // 道を計算したときの「まぶしい所」（calc/）をそのまま使う。0 か 1。場所が分からなければ null
  function glareValue() {
    if (where.position !== "matched") {
      return null;
    }
    return guide.glare.some(([from, to]) => where.s >= from && where.s < to) ? 1 : 0;
  }

  function draw() {
    const instruction = instructionAt(guide, where);
    if (instruction.cue.kind === "arrived") {
      arrivedAt ??= now();
    } else {
      arrivedAt = null;
    }
    screen.show({
      instruction,
      where,
      arrival: clockText(arrivedAt ?? now() + (total - where.s) / WALK_SPEED * 60 * 1000),
      glare: updateGlare(glareValue(), now() / 1000),
    });
  }

  function onFix(fix) {
    hasFix = true;
    where = { ...track(fix), accuracy: Math.min(60, fix.accuracy) };
    draw();
  }

  draw();
  const stop = speed ? replayWalk(guide.line, speed, onFix) : watchGps(onFix, onProblem);
  return { stop, here: () => (hasFix && where.position === "matched" ? pointAt(guide.line, where.s) : null) };
}
