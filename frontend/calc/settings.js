// 決めごと（仮の値。歩いて確かめた体感で直す）
// アプリも、手元の道具（backend/scripts/）も、ここだけを読む

export const EYE_HEIGHT = 1.5; // 目の高さ [m]

// 「まぶしい」の線（仮）: 太陽の高さが GLARE_MAX_ALTITUDE 未満で、
// 進む向きと太陽の向きのずれが GLARE_MAX_ANGLE 未満のとき
export const GLARE_MAX_ALTITUDE = 35; // [度]
export const GLARE_MAX_ANGLE = 60; // [度]

export const MAX_DETOUR = 1.2; // 最短の道の何倍まで遠回りしてよいか
export const WALK_SPEED = 80; // 歩く速さ [m/分]（不動産広告の決まりと同じ）

// デモの道の両端 [緯度, 経度]
export const STATION = [35.6717, 139.7963]; // 門前仲町駅
export const CAMPUS = [35.65993, 139.79468]; // 芝浦工業大学 豊洲キャンパス
