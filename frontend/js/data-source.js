// 地図の下に出す、データの出典（公開の条件。消さない）

const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ／ ';
const PLATEAU = '<a href="https://www.mlit.go.jp/plateau/">国土交通省 PLATEAU</a>';

// 案内の地図（建物と道を描いている）
export const GUIDE_SOURCE = `${OSM}${PLATEAU} を加工`;

// 道の全体の地図。影の計算に使った街路樹も書く
export const ROUTE_SOURCE = `${OSM}${PLATEAU}・東京都建設局（CC BY）を加工`;
