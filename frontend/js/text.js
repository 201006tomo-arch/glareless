// 数字を、画面に出す言葉にする

// 分 → 短い言葉。5 秒より短ければ 0 分とみなす
export function minutesText(minutes) {
  if (minutes < 5 / 60) {
    return "0分";
  }
  return minutes < 1 ? "1分未満" : `${Math.round(minutes)}分`;
}

// 長さ [m] → 「480 m」「1.2 km」
export function lengthText(meters) {
  const rounded = Math.round(meters / 10) * 10;
  return rounded < 1000 ? `${Math.max(10, rounded)} m` : `${(rounded / 1000).toFixed(1)} km`;
}

// 時刻 [ミリ秒] → 「14:03」（日本の時刻。秒は四捨五入）
export function clockText(time) {
  return new Date(Math.round(time / 60000) * 60000)
    .toLocaleTimeString("ja-JP", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Tokyo" });
}

// 場所の一覧にある区の名前に、都を付ける（使える範囲は東京 23 区だけ）
export function addressText(ward) {
  return ward ? `東京都${ward}` : "";
}

// まぶしい時間の 1 文: {lead, strong: 朱で書く部分, rest}
export function glareText({ sun, short, calm }) {
  if (sun.alt <= 0) {
    return { lead: "太陽は沈んでいます", strong: "", rest: "" };
  }
  const [now, before] = [minutesText(calm.glareMinutes), minutesText(short.glareMinutes)];
  const rest = now === before ? "" : `（最短の道だと${before}）`;
  return now === "0分"
    ? { lead: "晴れても、まぶしい所はありません", strong: "", rest }
    : { lead: "晴れなら、", strong: `まぶしいのは${now}`, rest };
}
