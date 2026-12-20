// 優先度つきの待ち行列（二分ヒープ）
// 入れたものの中から「費用がいちばん小さいもの」を速く取り出す。道探し（route.js）で使う。
//
// 中身は [費用, もの] の組の配列で、木の形に並べてある:
//   i 番目の親は (i - 1) / 2 番目、子は 2i + 1 番目と 2i + 2 番目。
//   いつも「親の費用 ≦ 子の費用」になるように並べ直すので、いちばん上（0 番目）が最小になる。

export class MinHeap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  // [費用, もの] を入れる: いちばん後ろに置き、親より小さいあいだ親と入れ替えて上へ
  push(item) {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1; // >> 1 は 2 で割って小数を切り捨てる
      if (items[parent][0] <= items[i][0]) {
        break;
      }
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  // 費用がいちばん小さい [費用, もの] を取り出す: いちばん後ろを先頭に移し、子より大きいあいだ小さい方の子と入れ替えて下へ
  pop() {
    const items = this.items;
    const smallest = items[0];
    const last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let min = i;
        if (left < items.length && items[left][0] < items[min][0]) {
          min = left;
        }
        if (right < items.length && items[right][0] < items[min][0]) {
          min = right;
        }
        if (min === i) {
          break;
        }
        [items[min], items[i]] = [items[i], items[min]];
        i = min;
      }
    }
    return smallest;
  }
}
