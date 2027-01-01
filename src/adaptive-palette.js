/** 色の分け方を調べるときに、一度に扱う色数の上限。これより多い絵では、近い色を先にまとめる */
const MAX_POINTS = 32768;

/** 分けたあとに、色の割り当てを直す回数 */
const REFINEMENTS = 8;

/**
 * 絵の色。key は 0xrrggbb、count はその色の画素数。
 * @typedef {{key: number, rgb: [number, number, number], count: number}} Point
 */

const toPoint = (key, count) => ({ key, rgb: [key >> 16, (key >> 8) & 255, key & 255], count });

/** 透明でない画素の色を、key の順に並べて数える。 */
function countColors(data, mask) {
  const keys = new Uint32Array(data.length / 4);
  let length = 0;
  for (let i = 0; i < keys.length; i++) {
    if ((mask && !mask[i]) || data[i * 4 + 3] === 0) continue;
    keys[length++] = (data[i * 4] << 16) | (data[i * 4 + 1] << 8) | data[i * 4 + 2];
  }
  const sorted = keys.subarray(0, length).sort();
  const points = [];
  for (let start = 0, end = 0; start < length; start = end) {
    while (end < length && sorted[end] === sorted[start]) end++;
    points.push(toPoint(sorted[start], end - start));
  }
  return points;
}

/** 近い色を、そのうちいちばん多い色にまとめて、MAX_POINTS 色以下にする。 */
function mergeSimilar(points) {
  let merged = points;
  for (let bits = 7; merged.length > MAX_POINTS; bits--) {
    const keep = (0xff << (8 - bits)) & 0xff;
    const groups = new Map();
    for (const { key, count } of points) {
      const group = key & (keep * 0x10101);
      const found = groups.get(group);
      if (!found) {
        groups.set(group, { key, most: count, count });
        continue;
      }
      found.count += count;
      if (count > found.most) Object.assign(found, { key, most: count });
    }
    merged = [...groups.values()].map(({ key, count }) => toPoint(key, count));
  }
  return merged;
}

/** 色の集まりの平均と、そのばらつき (平均との差の 2 乗の和)。axis はいちばんばらつく成分 */
function measure(points) {
  let total = 0;
  const sums = [0, 0, 0];
  for (const { rgb, count } of points) {
    total += count;
    for (let c = 0; c < 3; c++) sums[c] += rgb[c] * count;
  }
  const mean = sums.map((sum) => sum / total);
  const spreads = [0, 0, 0];
  for (const { rgb, count } of points) {
    for (let c = 0; c < 3; c++) spreads[c] += (rgb[c] - mean[c]) ** 2 * count;
  }
  return {
    points,
    mean,
    spread: points.length === 1 ? 0 : spreads[0] + spreads[1] + spreads[2],
    axis: spreads.indexOf(Math.max(...spreads)),
  };
}

/** いちばんばらつく成分の順に並べ、2 つの平均がいちばん離れて、ばらつきがいちばん減る所で分ける。 */
function split({ points, mean, axis }) {
  const sorted = points.toSorted((a, b) => a.rgb[axis] - b.rgb[axis] || a.key - b.key);
  const total = sorted.reduce((sum, { count }) => sum + count, 0);
  let [best, cut, count, sum] = [-1, 1, 0, 0];
  for (let i = 1; i < sorted.length; i++) {
    const point = sorted[i - 1];
    count += point.count;
    sum += (point.rgb[axis] - mean[axis]) * point.count;
    const gain = (sum * sum) / count + (sum * sum) / (total - count);
    if (gain > best) [best, cut] = [gain, i];
  }
  return [measure(sorted.slice(0, cut)), measure(sorted.slice(cut))];
}

const distance = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** それぞれの色を、いちばん近い平均の集まりに入れ直す。 */
function regroup(points, groups) {
  const members = groups.map(() => []);
  for (const point of points) {
    let [nearest, least] = [0, Infinity];
    for (let i = 0; i < groups.length; i++) {
      const d = distance(point.rgb, groups[i].mean);
      if (d < least) [nearest, least] = [i, d];
    }
    members[nearest].push(point);
  }
  return members.filter(({ length }) => length > 0).map(measure);
}

/**
 * 絵に合わせて、max 色以下の色を選ぶ。選ぶのは、どれも絵の中にある色。
 * 絵の色がもともと max 色以下なら、その全部を返す。同じ絵からは、いつも同じ色を選ぶ。
 * @param {Uint8ClampedArray} data RGBA の画素。不透明度は見ず、透明な所は数えない
 * @param {Uint8Array | null} mask 1 の所だけを調べる。null なら全体
 * @returns {{r: number, g: number, b: number}[]}
 */
export function choosePalette(data, mask, max) {
  let points = countColors(data, mask);
  if (points.length > max) {
    const candidates = mergeSimilar(points);
    let groups = [measure(candidates)];
    while (groups.length < max) {
      // いちばんばらつく集まりから分けるので、少ししか使っていない色も、周りと大きく違えば残りやすい
      const widest = groups.reduce((a, b) => (b.spread > a.spread ? b : a));
      groups.splice(groups.indexOf(widest), 1, ...split(widest));
    }
    for (let i = 0; i < REFINEMENTS; i++) groups = regroup(candidates, groups);
    // 平均の色は絵にないことがあるので、集まりの中でいちばん近い色にする
    points = groups.map(({ points: members, mean }) =>
      members.reduce((a, b) => (distance(b.rgb, mean) < distance(a.rgb, mean) ? b : a)));
  }
  return points.map(({ rgb: [r, g, b] }) => ({ r, g, b }));
}
