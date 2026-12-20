// 点が輪（多角形）の中にあるかを調べる
// しくみ: その点から東へまっすぐ線を引き、輪と何回交わるかを数える。奇数回なら中、偶数回なら外

// ring: [[緯度, 経度], …]
export function isInsideRing(ring, lat, lon) {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const [latA, lonA] = ring[i];
    const [latB, lonB] = ring[(i + 1) % ring.length];
    const crossesLat = (latA > lat) !== (latB > lat);
    if (!crossesLat) {
      continue;
    }
    const lonOnEdge = lonA + (lat - latA) / (latB - latA) * (lonB - lonA);
    if (lon < lonOnEdge) {
      inside = !inside;
    }
  }
  return inside;
}
