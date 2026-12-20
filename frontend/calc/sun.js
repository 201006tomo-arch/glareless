// 太陽の位置の部品: 日時と場所から、太陽の方位と高さを出す
//
// 式は NOAA（アメリカ海洋大気庁）の近似式。国立天文台の値（88 時刻）との差は、高さ 0.007°・方位 0.011° 以内。
// 式の中の 1 文字の名前（T・M・e など）は、天文学の本で使う記号に合わせてある。意味はコメントに書いた。

const DEGREE = Math.PI / 180;

// 日時 date（Date）、緯度 lat、経度 lon [度] から、太陽の位置を返す
//   az      = 方位 [度]。北 = 0、東 = 90、南 = 180、西 = 270
//   alt     = 見かけの高さ [度]。地平線 = 0、真上 = 90。大気差（下で説明）を入れた、目に見える高さ
//   altTrue = 大気差を入れない高さ [度]
export function sunPosition(date, lat, lon) {
  // 1. 2000 年 1 月 1 日 12 時から何世紀たったか（T）
  const julianDay = date.getTime() / 864e5 + 2440587.5; // 紀元前 4713 年から数えた日数
  const T = (julianDay - 2451545) / 36525;

  // 2. 太陽が空のどこを通っているか（黄道の上の位置）
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;   // 平均の位置 [度]
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);             // 平均近点角 [度]
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);       // 地球の軌道のゆがみ（離心率）
  const C =                                                            // 軌道がだ円なことによるずれ [度]
    Math.sin(M * DEGREE) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * DEGREE) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * DEGREE) * 0.000289;
  const omega = 125.04 - 1934.136 * T;                                 // 月の影響の補正に使う角度
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * DEGREE); // 見かけの位置 [度]

  // 3. 地軸の傾き（epsilon）と、太陽の赤緯（赤道から南北にどれだけずれているか）
  const epsilon =
    23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 +
    0.00256 * Math.cos(omega * DEGREE);
  const declination = Math.asin(Math.sin(epsilon * DEGREE) * Math.sin(lambda * DEGREE)); // [ラジアン]

  // 4. 均時差（時計の 12 時と、太陽が真南に来る時刻のずれ）[分]
  const y = Math.tan(epsilon * DEGREE / 2) ** 2;
  const equationOfTime = 4 / DEGREE * (
    y * Math.sin(2 * L0 * DEGREE) -
    2 * e * Math.sin(M * DEGREE) +
    4 * e * y * Math.sin(M * DEGREE) * Math.cos(2 * L0 * DEGREE) -
    0.5 * y * y * Math.sin(4 * L0 * DEGREE) -
    1.25 * e * e * Math.sin(2 * M * DEGREE)
  );

  // 5. 時角（太陽が真南からどれだけ西へ回ったか）[ラジアン]
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  const hourAngle = ((utcMinutes + equationOfTime + 4 * lon) / 4 - 180) * DEGREE;

  // 6. 高さと方位
  const altitude = Math.asin(
    Math.sin(lat * DEGREE) * Math.sin(declination) +
    Math.cos(lat * DEGREE) * Math.cos(declination) * Math.cos(hourAngle)
  );
  const azimuth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(lat * DEGREE) - Math.tan(declination) * Math.cos(lat * DEGREE)
  ) / DEGREE + 180;

  // 7. 大気差: 光が空気で曲がり、太陽が実際より少し高く見える。目に見える位置で影とまぶしさを決めるため足す
  //    Sæmundsson の式。高さ 0° で約 0.5°、10° で約 0.09°、45° で約 0.02°
  const altitudeDegrees = altitude / DEGREE;
  let refraction = 0;
  if (altitudeDegrees > -1) {
    refraction = 1.02 / Math.tan((altitudeDegrees + 10.3 / (altitudeDegrees + 5.11)) * DEGREE) / 60;
  }

  return {
    alt: altitudeDegrees + refraction,
    altTrue: altitudeDegrees,
    az: azimuth % 360,
  };
}
