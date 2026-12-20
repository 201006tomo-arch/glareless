# Glareless

**正面の太陽がまぶしい道を避けて、歩く道を案内する Web アプリ。**

太陽の位置と建物の影を計算し、「日なたか日陰か」だけでなく「歩く向きに太陽があるか」まで調べて、遠回りが少なくまぶしくない道を選びます。行き先を検索すると、今の時刻に合った道が出ます。案内中は、まぶしい場所で画面の街並みが白くなります。

例（門前仲町駅 → 芝浦工業大学 豊洲キャンパス、2026-12-08 9:30、計算値）

| | 歩く時間 | まぶしい時間 |
|---|---|---|
| 最短の道 | 24.0 分 | 5.3 分 |
| Glareless の道 | 27.7 分 | 0.3 分 |

技育キャンプ 2026 のハッカソンで作りました（2026-12-08〜12-20）。

## しくみ
1. **影**: 建物の形と高さを 1m のマス目に塗り、道の上の点から太陽の方へたどって、建物に当たるかを調べる（4m ごと）
2. **まぶしさ**: 日なたで、太陽の高さが 35° 未満、歩く向きと太陽の向きのずれが 60° 未満なら「まぶしい」とする（仮の線。`frontend/calc/settings.js` で変えられる）
3. **道選び**: まぶしい道を、実際より長い道として数えて、ダイクストラ法で短い道を探す。たとえば、まぶしい 1m を 5m と数えると、100m のうち 60m がまぶしい道は 340m 扱いになり、115m のまぶしくない道が選ばれる。数え方の強さを 8 通り試し、最短の 1.2 倍以内の道から選ぶ

計算は全部ブラウザの中で動きます。サーバーはファイルを渡すだけで、選んだ場所をサーバーに送りません。

## 使った技術
- 画面: HTML / CSS / JavaScript（フレームワークなし）、Canvas、SVG、Web Worker、Geolocation API
- データの準備と、手元での配信: Node.js（外のライブラリなし）
- デザイン: Figma
- 開発: Claude Code を使用

## 動かす
地図のデータは大きい（東京 23 区で約 580MB）ので、このリポジトリには入っていません。先にデータを作ります。Node.js 24 で確かめています。

1. 元のデータを `data/` に置く
   - `data/osm-tokyo/Tokyo.osm.pbf`: [BBBike](https://data.bbbike.org/osm/bbbike/Tokyo/) の OpenStreetMap（約 93MB）
   - `data/trees/tokyo_gairoju.csv`: 東京都「[都道の街路樹](https://catalog.data.metro.tokyo.lg.jp/dataset/t000014d2000000029)」
2. 区画ごとのファイルにする（建物は国の配信から取るので、時間がかかる）
   ```
   node backend/scripts/prepare-buildings.js
   node backend/scripts/prepare-osm.js
   node backend/scripts/prepare-trees.js
   node backend/scripts/list-tiles.js
   ```
3. `node backend/server.js` を動かして http://localhost:8765 を開く

時刻を決めて見る: http://localhost:8765/?time=2026-12-20T14:00
歩かずに案内を見る（4 倍の速さで進む）: http://localhost:8765/?time=2026-12-20T09:30&walk=4

## フォルダ
| フォルダ | 中身 |
|---|---|
| `frontend/calc/` | 計算の部品。太陽（`sun.js`）→ 影（`shade.js`）→ まぶしさ（`glare.js`）→ 道のグラフ（`graph.js`）→ 道探し（`route.js`）→ まとめ（`plan.js`） |
| `frontend/js/` | 画面。入口は `main.js`。計算は `worker.js`（画面とは別に動く）に頼む |
| `frontend/js/guide/` | 歩きながら見る案内 |
| `backend/server.js` | 手元で見るために、画面とデータのファイルを渡す |
| `backend/scripts/` | データを用意する道具。使い方は各ファイルの頭にある |

## 使える範囲と、できていないこと
- 東京 23 区のうち、緯度 35.56〜35.78・経度 139.62〜139.95 の中だけ（端の一部は使えない）
- 「まぶしい」の線は仮の値。歩く人が実際にまぶしいと感じるかは、まだ十分に確かめていない
- 坂・歩道橋の高さ・天気は考えていない。街路樹は都道の分だけ

## データの出典
- 建物: 国土交通省 [PLATEAU](https://www.mlit.go.jp/plateau/)
- 道・場所の名前: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- 街路樹: 東京都建設局（CC BY）
