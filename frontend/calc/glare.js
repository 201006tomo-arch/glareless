// まぶしさの部品: 「この向きに歩くと、まぶしいか」を決める（Glareless の芯）
//
// 日なたでも、太陽が背中にあればまぶしくない。だから同じ道でも、行きと帰りで答えが違う。
// 太陽 sun を渡すと「歩く向き bearing（北 = 0°、時計回り）でまぶしいか」を返す関数を作る。

import { angleDifference } from "./geo.js";

// 太陽の高さが maxAltitude 未満で、歩く向きと太陽の向きのずれが maxAngle 未満ならまぶしい
export function boxGlareRule(sun, maxAltitude, maxAngle) {
  return function isGlaring(bearing) {
    return sun.alt > 0 && sun.alt < maxAltitude && angleDifference(sun.az, bearing) < maxAngle;
  };
}
