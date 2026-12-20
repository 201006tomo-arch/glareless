// 現地で確かめた曲がり角の手掛かり。**自分の目で見たものだけ**を書く（地図や記憶だけで書かない）
// ここにない角は「約80 m ／ この先を右へ」のように、断定しない案内になる
//
// 鍵 = "交差点の番号:近づく向き"（向きは 8 方位の N・NE・E・SE・S・SW・W・NW）
//   交差点の番号は OpenStreetMap の点の番号
//
// 書き方の例（架空）:
//   "1234567890:S": {
//     cues: [{
//       id: "post", type: "landmark",      // landmark = 建物、sign = 交差点名の標識、signal = 信号
//       lead: "郵便局の角を", symbol: "〒",
//       at: [35.6700, 139.7960],           // 建物の場所 [緯度, 経度]
//       side: "right", before: true,       // 曲がる側にあるか、角の手前か
//       atTurn: true, visible: true, unique: true, current: true,  // 4 つとも確かめたら true
//     }],
//     branchesVerified: true,              // 手前の角の数を確かめた
//     earlierCorner: 33,                   // 手前に、同じ側の似た角があるとき: 目的の角の何 m 手前か
//   },
export const CONFIRMED_CORNERS = {};
