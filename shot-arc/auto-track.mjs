import { judgeOutcome } from './analysis.mjs';
import { findRimCandidates, selectRim } from './rim-detection.mjs';

const sampleMs = 20;
const maxGapMs = 80;
const orange = [0.59, 0.31];

function seek(video, time, signal) {
  signal.throwIfAborted();
  if (!video.seeking && Math.abs(video.currentTime - time) < 0.001) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('seek timeout')), 8000);
    function finish(error) {
      clearTimeout(timeout);
      video.removeEventListener('seeked', ready);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', aborted);
      if (error) reject(error);
      else resolve();
    }
    const ready = () => finish();
    const failed = () => finish(new Error('video decode failed'));
    const aborted = () => finish(signal.reason);
    video.addEventListener('seeked', ready, { once: true });
    video.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', aborted, { once: true });
    video.currentTime = time;
  });
}

export function samplePath(points) {
  const samples = [];
  let rightIndex = 0;
  for (let time = points[0].time; time <= points.at(-1).time; time += sampleMs) {
    while (points[rightIndex].time < time) rightIndex++;
    const right = points[rightIndex];
    if (right.time === time) {
      samples.push(right);
      continue;
    }
    const left = points[rightIndex - 1];
    if (right.time - left.time > maxGapMs) continue;
    const ratio = (time - left.time) / (right.time - left.time);
    samples.push({
      time,
      x: left.x + (right.x - left.x) * ratio,
      y: left.y + (right.y - left.y) * ratio,
      inferred: true,
    });
  }
  return samples;
}

export async function analyzeShot(video, rim, signal, progress) {
  const scale = Math.min(1, 540 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  const width = canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const scaleX = width / video.videoWidth;
  const scaleY = height / video.videoHeight;
  function readFrame() {
    context.drawImage(video, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  }
  let ring = rim?.map(point => ({ x: point.x * scaleX, y: point.y * scaleY }));
  if (!ring) {
    const frames = [];
    for (const fraction of [0.05, 0.45, 0.85]) {
      await seek(video, video.duration * fraction, signal);
      frames.push(findRimCandidates(readFrame(), width, height));
    }
    ring = selectRim(frames);
    if (!ring) return { rim: null, points: [], outcome: '' };
  }
  const detectedRim = rim ?? ring.map(point => ({ x: point.x / scaleX, y: point.y / scaleY }));
  const rimWidth = Math.abs(ring[0].x - ring[1].x);
  const radius = Math.max(2.5, rimWidth * 0.24);
  const step = sampleMs / 1000;
  const bounds = { left: 0, top: 0, right: width - 1, bottom: height - 1 };
  const active = [];
  let best = null;
  let previous;
  const end = Math.ceil(video.duration * 1000);

  function evaluate({ tracker }) {
    const { result } = tracker.result(ring, width, (points, rim, frameWidth, ballRadius) => {
      const measurement = ShotAnalysis.measure(points, rim, frameWidth, ballRadius);
      if (!measurement || points.length < 7) return null;
      const last = points.at(-1);
      const ringDistance = Math.abs(last.x - measurement.center.x);
      const towardRim = Math.abs(points[0].x - measurement.center.x) - ringDistance;
      if (towardRim < rimWidth * 0.5 || ringDistance > Math.max(width * 0.34, rimWidth * 4)) return null;
      return { ...measurement, observed: points, ballRadius };
    });
    if (!result) return;
    const score = result.points - result.error / Math.max(1, radius / 2) +
      (result.angle == null ? 0 : 10);
    if (!best || score > best.score) best = { score, result };
  }

  for (let time = 0; time < end; time += sampleMs) {
    await seek(video, time / 1000, signal);
    signal.throwIfAborted();
    const frame = readFrame();
    const t = time / 1000;
    if (previous) {
      const centers = active.flatMap(({ tracker }) => tracker.predictions(t).slice(0, 2));
      const candidates = ShotDetector.detect(frame, previous, width, height, bounds, {
        color: orange, radius, centers,
      });
      for (let i = active.length - 1; i >= 0; i--) {
        const job = active[i];
        job.tracker.advance(t, candidates);
        if (t - job.start < 3 && job.tracker.predictions(t + step).length) continue;
        evaluate(job);
        active.splice(i, 1);
      }
      if (active.length < 6) {
        const predictions = active.flatMap(({ tracker }) => tracker.predictions(t + step).slice(0, 2));
        const seeds = candidates.filter(point => point.shape >= 0.62 && point.motion >= 21 &&
          (point.colorDistance < 0.17 || point.motion >= 38));
        for (const seed of seeds.slice(0, 6)) {
          if (predictions.some(point => Math.hypot(seed.x - point.x, seed.y - point.y) < Math.max(radius * 2.4, width * 0.025))) continue;
          const tracker = ShotTracker.create({ x: seed.x, y: seed.y, t }, {
            radius: seed.radius, frameWidth: width, step,
          });
          active.push({ tracker, start: t });
          predictions.push(seed);
          if (active.length === 6) break;
        }
      }
    }
    previous = frame;
    if (time % 200 === 0) progress(time / end);
  }
  active.forEach(evaluate);
  if (!best) return { rim: detectedRim, points: [], outcome: '' };
  const { observed, ballRadius, error } = best.result;
  const outcome = judgeOutcome(observed.map(point => ({ ...point, time: Math.round(point.t * 1000) })),
    ring, ballRadius, error);
  const points = samplePath(observed.map(point => ({
    x: point.x / scaleX,
    y: point.y / scaleY,
    time: Math.round(point.t * 1000),
  })));
  return { rim: detectedRim, points, outcome };
}
