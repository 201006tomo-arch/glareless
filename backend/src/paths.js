// ファイルの場所の決まり。ほかのファイルは、場所をここから受け取る
const path = require("path");

const ROOT = path.join(__dirname, "../.."); // このリポジトリのいちばん上

module.exports = {
  DATA: path.join(ROOT, "data"),                 // 取ってきたデータ（git に入れない）
  TILES: path.join(ROOT, "data", "tiles-tokyo"), // 区画ごとに分けた建物・道・木
  FRONTEND: path.join(ROOT, "frontend"),         // 画面と計算（HTML・CSS・JS）
};
