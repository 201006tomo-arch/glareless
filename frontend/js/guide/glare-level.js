// まぶしさの強弱を決める。細かく行ったり来たりして画面がちらつかないように、続いたときだけ切り替える
// 値は仮（v2 仕様書）。実際に歩いて調整する

const STRONG = { from: 0.7, seconds: 2 }; // これ以上が、この秒数続いたら「強い」
const WEAK = { to: 0.5, seconds: 3 };     // これ以下が、この秒数続いたら「ふつう」
const MISSING_SECONDS = 5;                // 値がない状態が続いたら「ふつう」に戻す

// 使い方: const update = makeGlareLevel(); → update(値 0〜1 か null, 今の時刻 [秒]) → "high" か "normal"
export function makeGlareLevel() {
  let level = "normal";
  let zone = null;   // 今の値の置き場: "strong"・"weak"・"middle"・"missing"
  let since = 0;     // その置き場に入った時刻

  return function update(value, now) {
    const newZone = zoneOf(value);
    if (newZone !== zone) {
      zone = newZone;
      since = now;
    }
    const lasted = now - since;
    if (zone === "strong" && lasted >= STRONG.seconds) {
      level = "high";
    } else if ((zone === "weak" && lasted >= WEAK.seconds) || (zone === "missing" && lasted >= MISSING_SECONDS)) {
      level = "normal";
    }
    return level;
  };
}

function zoneOf(value) {
  if (!Number.isFinite(value)) {
    return "missing";
  }
  if (value >= STRONG.from) {
    return "strong";
  }
  return value <= WEAK.to ? "weak" : "middle";
}
