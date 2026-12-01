function netEvidence(pixels, width, height, left, right, y) {
  const span = right - left + 1;
  let supportingRows = 0;
  let supportingBands = 0;
  for (const fraction of [0.14, 0.25, 0.37, 0.5]) {
    const row = Math.round(y + span * fraction);
    if (row >= height) break;
    let threads = 0;
    let occupied = 0;
    let run = 0;
    const inset = Math.floor(span * fraction * 0.23);
    for (let x = left + inset; x <= right - inset + 1; x++) {
      const index = (row * width + x) * 4;
      const brightness = pixels[index] + pixels[index + 1] + pixels[index + 2];
      const nearby = pixels[index - 8] + pixels[index - 7] + pixels[index - 6] +
        pixels[index + 8] + pixels[index + 9] + pixels[index + 10];
      if (x <= right - inset && brightness > 225 && brightness * 2 - nearby > 45) {
        run++;
      } else if (run) {
        if (run <= Math.max(3, span * 0.1)) {
          threads++;
          occupied += run;
        }
        run = 0;
      }
    }
    if (threads >= 3 && occupied < span * 0.47) supportingRows++;
    if (threads >= 2 && occupied < span * 0.42) supportingBands++;
  }
  return supportingRows + supportingBands * 0.25;
}

export function findRimCandidates(pixels, width, height) {
  const minSpan = Math.max(10, Math.round(width * 0.021));
  const maxSpan = Math.round(width * 0.30);
  const candidates = [];
  for (let y = 2; y < height * 0.92; y++) {
    let left = 3;
    let tone = 0;
    for (let x = 3; x <= width - 4; x++) {
      const index = (y * width + x) * 4;
      const red = pixels[index], green = pixels[index + 1], blue = pixels[index + 2];
      const nextTone = x === width - 4 ? 0
        : red > 95 && red - green > 19 && green - blue > 8 && red - blue > 39 ? 1
          : Math.min(red, green, blue) > 155 && Math.max(red, green, blue) - Math.min(red, green, blue) < 43 ? 2 : 0;
      if (nextTone === tone) continue;
      const span = x - left;
      if (tone && span >= minSpan && span <= maxSpan) {
        const right = x - 1;
        const net = netEvidence(pixels, width, height, left, right, y);
        if (net >= (tone === 1 ? 1.75 : 3.0)) {
          candidates.push({ left, right, y, score: net + (tone === 1 ? 1.3 : 0) });
        }
      }
      left = x;
      tone = nextTone;
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const distinct = [];
  for (const candidate of candidates) {
    if (distinct.some(other => sameRim(other, candidate))) continue;
    distinct.push(candidate);
    if (distinct.length === 8) break;
  }
  return distinct;
}

function sameRim(a, b) {
  const tolerance = Math.max(3, (a.right - a.left) * 0.13);
  return Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.left - b.left) <= tolerance && Math.abs(a.right - b.right) <= tolerance;
}

export function selectRim(frames) {
  const grouped = [];
  for (const frame of frames) {
    const matched = new Set();
    for (const candidate of frame) {
      let group = grouped.find(group => sameRim(group[0], candidate));
      if (!group) {
        group = [];
        grouped.push(group);
      }
      if (matched.has(group)) continue;
      group.push(candidate);
      matched.add(group);
    }
  }
  const stable = grouped.filter(group => group.length >= Math.floor(frames.length / 2) + 1)
    .map(group => ({ group, score: group.reduce((sum, candidate) => sum + candidate.score, 0) / frames.length }))
    .sort((a, b) => b.score - a.score);
  if (!stable.length || (stable[1] && stable[0].score - stable[1].score < 1.15)) return null;
  const { group } = stable[0];
  const average = key => group.reduce((sum, point) => sum + point[key], 0) / group.length;
  return [{ x: average('left'), y: average('y') }, { x: average('right'), y: average('y') }];
}
