// 出発する場所（今いる所）を、スマホやパソコンの位置情報から 1 回だけもらう
// 位置はこのブラウザの中だけで使い、どこにも送らない

import { isInsideRing } from "../calc/rings.js";
import { lengthText } from "./text.js";

const TIMEOUT_MS = 12000;  // パソコンでは、初めの 1 回に時間がかかることがある
const MAX_ERROR = 300;     // 誤差がこれより大きければ使わない [m]（Wi-Fi のないパソコンなどは、数 km ずれる）

// 返すもの: {place: {name: "現在地", latLon}} か、使えないときは {problem: 画面に出す文}
export function findStartPlace(rings) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve({ problem: "今いる場所が分かりませんでした" });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) => {
        if (accuracy > MAX_ERROR) {
          resolve({ problem: `今いる場所が、だいたいしか分かりませんでした（誤差 約${lengthText(accuracy)}）` });
          return;
        }
        const isUsable = rings.some((ring) => isInsideRing(ring, latitude, longitude));
        resolve(isUsable
          ? { place: { name: "現在地", latLon: [latitude, longitude] } }
          : { problem: "今いる場所は、使える範囲（東京 23 区）の外です" });
      },
      (error) => resolve({
        problem: error.code === error.PERMISSION_DENIED
          ? "位置情報が許可されていません。ブラウザの設定で許可するか、場所を選んでください"
          : "今いる場所が分かりませんでした",
      }),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: TIMEOUT_MS },
    );
  });
}
