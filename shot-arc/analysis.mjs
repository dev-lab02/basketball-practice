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
