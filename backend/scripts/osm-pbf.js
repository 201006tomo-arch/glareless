// OpenStreetMap の配布ファイル（.osm.pbf）を読む
//
// しくみ: ファイルは「かたまり」の並びで、1 つずつ zlib で縮めてある。中身は Protocol Buffers という形
//   （「何番の項目か・長さ・値」の並び）。形の説明: https://wiki.openstreetmap.org/wiki/PBF_Format
// 使い方:
//   readPbf(file, { onNode, onWay, onRelation });   要る種類だけ渡す（渡さない種類は読み飛ばす）
//     onNode({id, lat, lon, tags})  onWay({id, nodes: [点の番号, …], tags})
//     onRelation({id, members: [{type: 0=点 1=線 2=関係, id}, …], tags})

const fs = require("fs");
const zlib = require("zlib");

const VARINT = 0; // 値の書き方の番号: 0 = 整数、2 = 長さつきの中身
const BYTES = 2;
const FIXED_LENGTHS = { 1: 8, 5: 4 }; // 長さが決まっている数（8 バイトと 4 バイト）。中身は使わない

// ---- Protocol Buffers を読む ----

// 整数（7 ビットずつ、小さい桁から並ぶ）。position を進めながら読む
class Reader {
  constructor(buffer) {
    this.buffer = buffer;
    this.position = 0;
  }
  get isEnd() {
    return this.position >= this.buffer.length;
  }
  integer() {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = this.buffer[this.position++];
      value += (byte & 127) * scale; // ビット演算だと 32 ビットで切れるので、かけ算で足す（点の番号は 100 億を超える）
      if (byte < 128) {
        return value;
      }
      scale *= 128;
    }
  }
  // 負の数もある整数（0, -1, 1, -2, … の順に 0, 1, 2, 3, … と番号を付けたもの）
  signed() {
    const value = this.integer();
    return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
  }
  bytes() {
    const length = this.integer();
    this.position += length;
    return this.buffer.subarray(this.position - length, this.position);
  }
}

// 中身を {項目の番号: [値, …]} にする
function readFields(buffer) {
  const reader = new Reader(buffer);
  const fields = {};
  while (!reader.isEnd) {
    const key = reader.integer();
    const number = key >> 3;
    const type = key & 7;
    let value;
    if (type === VARINT) {
      value = reader.integer();
    } else if (type === BYTES) {
      value = reader.bytes();
    } else if (FIXED_LENGTHS[type]) {
      reader.position += FIXED_LENGTHS[type];
      value = null;
    } else {
      throw new Error(`読めない書き方: ${type}`);
    }
    (fields[number] = fields[number] || []).push(value);
  }
  return fields;
}

function integers(buffer) {
  const reader = new Reader(buffer || Buffer.alloc(0));
  const values = [];
  while (!reader.isEnd) {
    values.push(reader.integer());
  }
  return values;
}

// 「前の値との差」の並びを、もとの値に戻す
function deltas(buffer) {
  const reader = new Reader(buffer || Buffer.alloc(0));
  const values = [];
  let value = 0;
  while (!reader.isEnd) {
    value += reader.signed();
    values.push(value);
  }
  return values;
}

// ---- かたまりを読む ----

function* readBlocks(file) {
  const all = fs.readFileSync(file);
  let position = 0;
  while (position < all.length) {
    const headerLength = all.readUInt32BE(position);
    const header = readFields(all.subarray(position + 4, position + 4 + headerLength));
    const bodyStart = position + 4 + headerLength;
    const bodyLength = header[3][0];
    if (header[1][0].toString() === "OSMData") {
      const blob = readFields(all.subarray(bodyStart, bodyStart + bodyLength));
      yield readFields(blob[3] ? zlib.inflateSync(blob[3][0]) : blob[1][0]);
    }
    position = bodyStart + bodyLength;
  }
}

function readPbf(file, { onNode, onWay, onRelation }) {
  for (const block of readBlocks(file)) {
    const strings = (readFields(block[1][0])[1] || []).map((bytes) => bytes.toString("utf8"));
    const granularity = block[17] ? block[17][0] : 100; // 緯度・経度の 1 目もり [10 億分の 1 度]
    const toDegrees = (value) => Number((value * granularity / 1e9).toFixed(7));
    const tagsOf = (fields) => {
      const values = integers(fields[3] && fields[3][0]);
      return Object.fromEntries(integers(fields[2] && fields[2][0]).map((key, i) => [strings[key], strings[values[i]]]));
    };
    if (block[19] || block[20]) {
      throw new Error("緯度・経度のずらし（offset）があるファイルは読めません");
    }

    for (const groupBytes of block[2] || []) {
      const group = readFields(groupBytes);
      if (onNode && group[1]) {
        throw new Error("まとめていない点（Node）があるファイルは読めません");
      }
      if (onNode && group[2]) {
        readDenseNodes(readFields(group[2][0]), strings, toDegrees, onNode);
      }
      for (const bytes of (onWay && group[3]) || []) {
        const fields = readFields(bytes);
        onWay({ id: fields[1][0], nodes: deltas(fields[8] && fields[8][0]), tags: tagsOf(fields) });
      }
      for (const bytes of (onRelation && group[4]) || []) {
        const fields = readFields(bytes);
        const types = integers(fields[10] && fields[10][0]);
        const members = deltas(fields[9] && fields[9][0]).map((id, i) => ({ type: types[i], id }));
        onRelation({ id: fields[1][0], members, tags: tagsOf(fields) });
      }
    }
  }
}

// 点は、番号だけの並び・緯度だけの並び・経度だけの並びに分けて入っている
// 付いている言葉は「言葉の番号, 値の番号, …, 0（この点は終わり）」の並び
function readDenseNodes(fields, strings, toDegrees, onNode) {
  const ids = deltas(fields[1][0]);
  const lats = deltas(fields[8][0]);
  const lons = deltas(fields[9][0]);
  const words = integers(fields[10] && fields[10][0]);
  let next = 0;
  for (let i = 0; i < ids.length; i++) {
    const tags = {};
    while (next < words.length && words[next] !== 0) {
      tags[strings[words[next]]] = strings[words[next + 1]];
      next += 2;
    }
    next++;
    onNode({ id: ids[i], lat: toDegrees(lats[i]), lon: toDegrees(lons[i]), tags });
  }
}

module.exports = { readPbf, readFields, integers };
