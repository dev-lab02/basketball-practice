export function relativePoint(point, rim) {
  const [left, right] = [...rim].sort((a, b) => a.x - b.x);
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const widthSquared = dx * dx + dy * dy;
  const x = point.x - (left.x + right.x) / 2;
  const y = point.y - (left.y + right.y) / 2;
  return { x: (x * dx + y * dy) / widthSquared, y: (x * dy - y * dx) / widthSquared };
}

export function entryAngle(points, maxGapMs = Infinity) {
  for (let i = 1; i < points.length; i++) {
    const before = points[i - 1];
    const after = points[i];
    if (after.time - before.time > maxGapMs) continue;
    if (before.y <= 0 || after.y > 0 || Math.abs(after.y - before.y) > 1) continue;
    const fraction = before.y / (before.y - after.y);
    const crossing = before.x + fraction * (after.x - before.x);
    if (Math.abs(crossing) > 1) continue;
    return Math.atan2(before.y - after.y, Math.abs(after.x - before.x)) * 180 / Math.PI;
  }
  return null;
}

export function judgeOutcome(points, rim, radius, error) {
  const normalized = points.map(point => ({ ...point, ...relativePoint(point, rim) }));
  const width = Math.hypot(rim[1].x - rim[0].x, rim[1].y - rim[0].y);
  const margin = Math.max(0.035, error / width);
  if (margin > 0.15) return '';
  const ball = Math.max(0.20, Math.min(0.31, radius / width));

  for (let i = 1; i < normalized.length; i++) {
    const before = normalized[i - 1];
    const after = normalized[i];
    if (before.y <= 0 || after.y > 0 || after.time - before.time > 80) continue;
    if (!normalized.slice(0, i).some(point => point.y >= ball)) continue;
    const x = before.x + before.y / (before.y - after.y) * (after.x - before.x);
    const below = normalized.slice(i).find(point => point.time - after.time <= 180 && point.y < -ball);
    if (!below) return '';
    if (Math.abs(x) + ball + margin < 0.5 && Math.abs(below.x) < 0.5 - ball / 2) return 'made';
    if (Math.abs(x) - ball - margin > 0.5 && Math.sign(x) * below.x > 0.5) return 'miss';
    return '';
  }
  return '';
}
