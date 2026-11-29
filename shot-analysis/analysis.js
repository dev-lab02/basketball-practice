'use strict';
const ShotAnalysis = (() => {
  function candidates(data, width, height, bounds, color, tolerance = .14) {
    const {left, top, right, bottom} = bounds;
    const mask = new Uint8Array(width * height);
    const queue = new Int32Array(mask.length);
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const i = y * width + x;
        const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
        const total = r + g + b || 1;
        const tone = Math.abs(r / total - color[0]) + Math.abs(g / total - color[1]);
        mask[i] = total > 95 && tone < tolerance && (Math.max(r,g,b) - Math.min(r,g,b)) / total > .09;
      }
    }
    const found = [];
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const start = y * width + x;
      if (!mask[start]) continue;
      mask[start] = 0;
      queue[0] = start;
      let length = 1, sx = 0, sy = 0, l = x, r = x, t = y, b = y;
      for (let j = 0; j < length; j++) {
        const i = queue[j], px = i % width, py = Math.floor(i / width);
        sx += px; sy += py;
        l = Math.min(l, px); r = Math.max(r, px);
        t = Math.min(t, py); b = Math.max(b, py);
        for (const next of [px > left ? i-1 : -1, px < right ? i+1 : -1,
          py > top ? i-width : -1, py < bottom ? i+width : -1]) {
          if (next < 0 || !mask[next]) continue;
          mask[next] = 0;
          queue[length++] = next;
        }
      }
      const w = r-l+1, h = b-t+1;
      if (length >= 6 && Math.min(w,h) >= 3 && Math.max(w,h) / Math.min(w,h) < 2.4
          && length / (w*h) > .37) {
        found.push({x:sx/length, y:sy/length, radius:(w+h)/4});
      }
    }
    return found;
  }

  function motion(next, previous, width, height, point) {
    const offset = Math.max(1, Math.round(point.radius / 2));
    let delta = 0, count = 0;
    const centerX = Math.round(point.x), centerY = Math.round(point.y);
    for (let y = centerY-offset; y <= centerY+offset; y += offset) {
      for (let x = centerX-offset; x <= centerX+offset; x += offset) {
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        const i = 4*(y*width+x);
        for (let channel = 0; channel < 3; channel++) {
          delta += Math.abs(next[i+channel]-previous[i+channel]);
        }
        count += 3;
      }
    }
    return count ? delta/count : 0;
  }

  function fit(rows, values) {
    const n = rows[0].length;
    const matrix = Array.from({length:n}, (_, i) =>
      Array.from({length:n+1}, (_, j) => rows.reduce((sum, row, k) =>
        sum + row[i] * (j === n ? values[k] : row[j]), 0)));
    for (let i=0; i<n; i++) {
      let pivot = i;
      for (let j=i+1; j<n; j++) if (Math.abs(matrix[j][i]) > Math.abs(matrix[pivot][i])) pivot = j;
      [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
      const scale = matrix[i][i];
      if (Math.abs(scale) < 1e-9) return null;
      matrix[i] = matrix[i].map(value => value / scale);
      for (let j=0; j<n; j++) {
        if (j === i) continue;
        const factor = matrix[j][i];
        matrix[j] = matrix[j].map((value,k) => value - matrix[i][k] * factor);
      }
    }
    return matrix.map(row => row[n]);
  }

  function rimEndpoint(pixels, width, height, point, side) {
    const maxDistance = Math.min(width, height) * .21;
    const minLength = Math.max(7, Math.round(width * .12));
    const candidates = [];
    for (let y = Math.max(0,Math.floor(point.y-maxDistance)); y < Math.min(height,point.y+maxDistance); y++) {
      let start = -1;
      for (let x = 0; x <= width; x++) {
        const i = (y*width+x)*4;
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        const orange = x < width && r > 95 && r-g > 19 && g-b > 9 && r-b > 38;
        if (orange) {
          if (start < 0) start = x;
          continue;
        }
        if (start >= 0 && x-start >= minLength) {
          const endpoint = side === 'left' ? start : x-1;
          const distance = Math.hypot(endpoint-point.x,y-point.y);
          if (endpoint > 1 && endpoint < width-2 && distance < maxDistance) {
            candidates.push({x:endpoint,y,distance,length:x-start});
          }
        }
        start = -1;
      }
    }
    const band = candidates.filter(candidate => candidates.some(other =>
      other.y === candidate.y+1 && Math.abs(other.x-candidate.x) <= 3));
    band.sort((a,b) => a.distance-b.distance || b.length-a.length);
    const best = band[0];
    return best ? {x:best.x,y:best.y+.5} : null;
  }

  function rejectOutliers(points, tolerance) {
    if (points.length < 7) return points;
    const start = points[0].t;
    const duration = points.at(-1).t-start;
    if (duration < .12) return points;
    const times = points.map(p => (p.t-start)/duration);
    const anchors = Array.from({length:Math.min(11,points.length)}, (_,i) =>
      Math.round(i*(points.length-1)/(Math.min(11,points.length)-1)));
    let best = [], bestError = Infinity;
    for (const i of anchors) for (const j of anchors) for (const k of anchors) {
      if (i >= j || j >= k || times[j]-times[i] < .1 || times[k]-times[j] < .1) continue;
      const indices = [i,j,k];
      const x = fit(indices.map(idx => [1,times[idx]]),indices.map(idx => points[idx].x));
      const y = fit(indices.map(idx => [1,times[idx],times[idx]**2]),indices.map(idx => points[idx].y));
      if (!x || !y || y[2] <= 0) continue;
      const inliers = [];
      let error = 0;
      points.forEach((p,idx) => {
        const t = times[idx];
        const distance = Math.hypot(p.x-x[0]-x[1]*t,p.y-y[0]-y[1]*t-y[2]*t*t);
        if (distance > tolerance) return;
        inliers.push(p);
        error += distance**2;
      });
      if (inliers.length > best.length || (inliers.length === best.length && error < bestError)) {
        best = inliers;
        bestError = error;
      }
    }
    return best.length >= Math.max(5,Math.ceil(points.length*.65)) ? best : points;
  }

  function measure(points, rim, frameWidth, radius = 0) {
    if (points.length < 5 || rim.length !== 2) return null;
    const width = Math.abs(rim[1].x-rim[0].x);
    if (width < 4) return null;
    const ordered = [...points].sort((a,b) => a.t-b.t);
    const sorted = rejectOutliers(ordered,Math.max(width*.19,frameWidth*.006,3));
    const start = sorted[0].t, duration = sorted.at(-1).t-start;
    if (duration < .12) return null;
    const center = {x:(rim[0].x+rim[1].x)/2, y:(rim[0].y+rim[1].y)/2};
    const time = sorted.map(p => (p.t-start)/duration);
    const x = fit(time.map(t => [1,t]), sorted.map(p => p.x-center.x));
    const y = fit(time.map(t => [1,t,t*t]), sorted.map(p => p.y-center.y));
    if (!x || !y || y[2] <= 0 || Math.abs(x[1]) < width*.25) return null;
    const [a,b,c] = y;
    const apex = -b/(2*c);
    if (apex < .04 || apex > .95) return null;
    const error = Math.sqrt(time.reduce((sum,t,i) => sum +
      (sorted[i].x-center.x-x[0]-x[1]*t)**2 +
      (sorted[i].y-center.y-a-b*t-c*t*t)**2,0)/time.length);
    if (error > Math.max(width*.27, frameWidth*.009)) return null;
    const discriminant = b*b-4*c*a;
    const descending = discriminant > 0 ? (-b + Math.sqrt(discriminant))/(2*c) : Infinity;
    const withinRange = descending <= 1.12;
    const angle = withinRange ? Math.atan2(b+2*c*descending, Math.abs(x[1]))*180/Math.PI : null;
    let outcome = '判定保留';
    if (withinRange) {
      const crossX = Math.abs(x[0]+x[1]*descending);
      const margin = Math.max(radius, width*.12) + error;
      const before = sorted.some(p => p.t >= start + (apex+descending)/2*duration && p.y < center.y);
      const after = sorted.some(p => p.t > start+descending*duration && p.y > center.y+width*.08);
      if (before && after && crossX+margin < width/2) outcome = '成功';
      if (before && after && crossX-margin > width/2) outcome = '失敗';
    }
    const end = Math.min(1, descending);
    const curve = Array.from({length:61}, (_,i) => {
      const t = i/60*end;
      return {x:center.x+x[0]+x[1]*t,y:center.y+a+b*t+c*t*t};
    });
    return {angle,outcome,height:-(a+b*apex+c*apex*apex)/width,center,width,
      direction:Math.sign(x[1]),curve,points:sorted.length,rejected:points.length-sorted.length,error};
  }
  function observedPath(points, rim, frameWidth) {
    if (points.length < 3 || rim.length !== 2) return null;
    const curve = [...points].sort((a,b) => a.t-b.t);
    const first = curve[0], last = curve.at(-1);
    const width = Math.abs(rim[1].x-rim[0].x);
    if (width < 4 || last.t-first.t < .065) return null;
    if (!curve.some(p => Math.hypot(p.x-first.x,p.y-first.y) >= Math.max(4,frameWidth*.012))) return null;
    const center = {x:(rim[0].x+rim[1].x)/2,y:(rim[0].y+rim[1].y)/2};
    return {angle:null,height:null,outcome:'判定保留',partial:true,points:curve.length,
      width,center,direction:Math.sign(last.x-first.x) || 1,curve};
  }

  return {candidates,measure,observedPath,motion,rimEndpoint};
})();
if (typeof module !== 'undefined') module.exports = ShotAnalysis;
