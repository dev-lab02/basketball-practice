import { relativePoint, entryAngle } from './analysis.mjs';
import { analyzeShot } from './auto-track.mjs';

const $ = id => document.getElementById(id);
const video = $('video');
const palette = ['#285e48', '#b24c2d', '#526ba1', '#856028', '#7d4f8b'];
const outcomeOf = shot => shot.manualOutcome ?? shot.outcome;
const outcomeLabels = { made: '成功', miss: '失敗', '': '未判定' };
let showingDemo = true;
let mode = 'lines';
let current;
let tracking;
let objectUrl;
let rimDraft = null;
let manualEdit = false;
let history = [];
let shots = [0, 1, 2].map((index) => ({
  name: 'サンプル ' + (index + 1),
  color: palette[index],
  shown: true,
  outcome: index === 1 ? 'miss' : 'made',
  demo: Array.from({ length: 41 }, (_, i) => {
    const x = -9 + i / 4;
    const offset = x - [0, 0.6, -0.23][index];
    return { x, y: -offset * ([0.95, 0.72, 1.15][index] + 0.145 * offset) };
  }),
}));

function svg(tag, attributes, parent) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

const sorted = shot => [...shot.points.values()].sort((a, b) => a.time - b.time);
const data = shot => shot.demo ?? (shot.rim.length === 2 ? sorted(shot).map(point => ({ ...point, ...relativePoint(point, shot.rim) })) : []);
const angleText = angle => angle == null ? '—' : angle.toFixed(1) + '°';

function renderChart(series) {
  const chart = $('chart');
  chart.replaceChildren();
  const points = series.flatMap(({ points }) => points);
  if (!points.length) {
    svg('text', { x: 360, y: 175, 'text-anchor': 'middle', fill: '#626b60', 'font-size': 17 }, chart)
      .textContent = 'リングの両端とボールの位置を記録すると、軌道が表示されます。';
    return;
  }
  let left = -1, right = 1, bottom = -1, top = 1;
  for (const point of points) {
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    bottom = Math.min(bottom, point.y);
    top = Math.max(top, point.y);
  }
  left -= 0.5;
  right += 0.5;
  bottom -= 0.45;
  top += 0.45;
  const scale = Math.min(628 / (right - left), 270 / (top - bottom));
  const xStart = 52 + (628 - (right - left) * scale) / 2;
  const yStart = 22 + (270 - (top - bottom) * scale) / 2;
  const x = value => xStart + (value - left) * scale;
  const y = value => yStart + (top - value) * scale;
  const label = (value, attrs) => {
    svg('text', { fill: '#626b60', 'font-size': 13, ...attrs }, chart).textContent = value;
  };
  const line = (x1, y1, x2, y2, stroke, extra = {}) => svg('line', { x1, y1, x2, y2, stroke, ...extra }, chart);
  const step = Math.max(1, Math.ceil(Math.max(right - left, (top - bottom) * 1.6) / 9));
  for (let value = Math.ceil(left / step) * step; value <= right; value += step) {
    line(x(value), y(top), x(value), y(bottom), '#e3e7de');
    label(value, { x: x(value), y: y(bottom) + 19, 'text-anchor': 'middle' });
  }
  for (let value = Math.ceil(bottom / step) * step; value <= top; value += step) {
    line(x(left), y(value), x(right), y(value), value === 0 ? '#aab5a8' : '#e3e7de');
    label(value, { x: x(left) - 8, y: y(value) + 4, 'text-anchor': 'end' });
  }
  label('リング幅を 1 とした相対距離', { x: 366, y: 334, 'text-anchor': 'middle' });
  for (const { shot, points } of series) {
    if (mode === 'lines' && points.length > 1) {
      const path = points.map((point, index) => {
        const separated = index === 0 || (shot.auto && point.time - points[index - 1].time > 40);
        return (separated ? 'M' : 'L') + x(point.x) + ',' + y(point.y);
      }).join(' ');
      svg('path', {
        d: path,
        fill: 'none', stroke: shot.color, 'stroke-width': 2.6, 'stroke-linejoin': 'round',
        'stroke-dasharray': outcomeOf(shot) === 'miss' ? '7 4' : 'none',
      }, chart);
    } else {
      for (const point of points) svg('circle', {
        cx: x(point.x), cy: y(point.y), r: 3,
        fill: point.inferred ? '#fffefa' : shot.color, stroke: shot.color,
      }, chart);
    }
  }
  line(x(-0.5), y(0), x(0.5), y(0), '#413628', { 'stroke-width': 4, 'stroke-linecap': 'round' });
  label('リング', { x: x(0), y: y(0) + 18, 'text-anchor': 'middle' });
}

function render() {
  const all = shots.map(shot => {
    const points = data(shot);
    return { shot, points, angle: entryAngle(points, shot.auto ? 20 : Infinity) };
  });
  const active = all.filter(({ shot }) => shot.shown);
  const judged = active.filter(({ shot }) => outcomeOf(shot));
  const made = judged.filter(({ shot }) => outcomeOf(shot) === 'made').length;
  const angles = active.map(({ angle }) => angle).filter(angle => angle != null);
  $('total').textContent = active.length;
  $('rate').textContent = judged.length ? Math.round(100 * made / judged.length) + '%' : '—';
  $('results').textContent = '成功 ' + made + ' / 判定済 ' + judged.length;
  $('average').textContent = angleText(angles.length ? angles.reduce((sum, angle) => sum + angle, 0) / angles.length : null);
  $('angle-count').textContent = '算出 ' + angles.length + ' 本';
  $('shot-description').textContent = showingDemo ? 'サンプルデータを表示中' : 'チェックしたショットを比較';
  renderChart(active);
  $('estimates').hidden = mode !== 'dots' || !active.some(({ points }) => points.some(point => point.inferred));
  $('legend').replaceChildren(...active.map(({ shot }) => {
    const item = document.createElement('span');
    const key = document.createElement('span');
    key.className = 'key';
    key.style.background = shot.color;
    item.append(key, shot.name);
    return item;
  }));
  const focusedShot = document.activeElement?.dataset.shot;
  const focusedControl = document.activeElement?.tagName;
  const list = $('list');
  list.replaceChildren();
  for (const [index, { shot, angle }] of all.entries()) {
    const row = document.createElement('div');
    row.className = 'shot';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = shot.shown;
    toggle.dataset.shot = index;
    toggle.setAttribute('aria-label', shot.name + 'を比較');
    toggle.onchange = () => { shot.shown = toggle.checked; render(); };
    const info = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = shot.name;
    const details = document.createElement('span');
    details.className = 'detail';
    const outcome = document.createElement('span');
    const result = outcomeOf(shot);
    outcome.className = 'badge ' + result;
    outcome.textContent = shot.auto && shot.manualOutcome == null
      ? (result ? outcomeLabels[result] + '（自動）' : '判定保留')
      : outcomeLabels[result];
    details.append(outcome, ' ・ ' + angleText(angle));
    info.append(name, details);
    row.append(toggle, info);
    if (shot.file) {
      const edit = document.createElement('button');
      edit.dataset.shot = index;
      edit.textContent = '編集';
      edit.setAttribute('aria-label', shot.name + 'を編集');
      edit.onclick = () => openShot(shot);
      row.append(edit);
    }
    list.append(row);
  }
  if (focusedShot != null && ['INPUT', 'BUTTON'].includes(focusedControl)) {
    list.querySelector(focusedControl + '[data-shot="' + focusedShot + '"]')?.focus({ preventScroll: true });
  }
}

for (const value of ['lines', 'dots']) {
  $(value).onclick = () => {
    mode = value;
    $('lines').setAttribute('aria-pressed', value === 'lines');
    $('dots').setAttribute('aria-pressed', value === 'dots');
    render();
  };
}

$('files').onchange = event => {
  const files = [...event.target.files];
  if (!files.length) return;
  if (showingDemo) {
    shots = [];
    showingDemo = false;
  }
  const added = files.map((file, index) => ({
    file, name: file.name, color: palette[(shots.length + index) % palette.length],
    shown: true, outcome: '', rim: [], points: new Map(), fps: 30, time: 0, history: [],
  }));
  shots.push(...added);
  event.target.value = '';
  render();
  openShot(added[0]);
};

function releaseVideo() {
  if (tracking) {
    if (current) current.time = tracking.restore;
    tracking.controller.abort();
    tracking = undefined;
  } else if (current) current.time = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;
}

function openShot(shot) {
  releaseVideo();
  current = shot;
  history = shot.history;
  rimDraft = null;
  manualEdit = false;
  $('editor').hidden = false;
  $('edit-title').textContent = shot.name;
  $('fps').value = shot.fps;
  $('notice').hidden = true;
  objectUrl = URL.createObjectURL(shot.file);
  video.src = objectUrl;
  updateEditor();
  $('editor').scrollIntoView({ block: 'start' });
}

$('close').onclick = () => {
  releaseVideo();
  current = undefined;
  $('editor').hidden = true;
};
function refresh() { updateEditor(); render(); }

function updateEditor() {
  if (!current) return;
  const ready = video.readyState >= 2 && !video.seeking;
  const paused = video.paused;
  $('edit-status').textContent = tracking ? (tracking.percent == null ? 'リングを認識中…' : 'ボールを追跡中… ' + tracking.percent + '%') : video.error ? 'この動画は再生できません。H.264 の MP4 動画をお試しください。'
    : !ready ? '動画を読み込み中…'
      : rimDraft ? (rimDraft.length ? 'リングの反対側の端をタップ' : 'リングの片側の端をタップ')
        : current.autoMessage ?? '「自動分析」でリング、ボール、成否をまとめて分析します。';
  $('play').textContent = paused ? '再生' : '一時停止';
  for (const id of ['play', 'prev', 'next', 'rim', 'ball', 'seek', 'fps']) {
    $(id).disabled = Boolean(tracking) || (!ready && id !== 'seek') || !Number.isFinite(video.duration);
  }
  $('auto').disabled = !tracking && (!ready || Boolean(rimDraft) || !Number.isFinite(video.duration));
  $('auto').textContent = tracking ? '分析を中止' : '自動分析';
  $('outcome').disabled = Boolean(tracking);
  $('outcome').options[0].textContent = '自動判定：' + (current.auto && !current.outcome ? '保留' : outcomeLabels[current.outcome]);
  $('outcome').value = current.manualOutcome ?? 'auto';
  $('undo').disabled = Boolean(tracking) || (history.length === 0 && !rimDraft?.length);
  $('ball').setAttribute('aria-pressed', manualEdit);
  $('rim').setAttribute('aria-pressed', rimDraft !== null);
  if (Number.isFinite(video.duration)) {
    $('seek').max = video.duration;
    $('seek').value = video.currentTime;
  }
  $('time').textContent = video.currentTime.toFixed(3) + ' 秒';
  const overlay = $('overlay');
  overlay.replaceChildren();
  overlay.classList.toggle('marking', !tracking && (rimDraft !== null || manualEdit));
  if (!video.videoWidth || !paused || tracking) return;
  overlay.setAttribute('viewBox', '0 0 ' + video.videoWidth + ' ' + video.videoHeight);
  const radius = video.videoWidth / 160;
  const rim = rimDraft?.length ? rimDraft : current.rim;
  if (rim.length === 2) {
    svg('line', { x1: rim[0].x, y1: rim[0].y, x2: rim[1].x, y2: rim[1].y, stroke: '#ffe488', 'stroke-width': radius / 2 }, overlay);
  }
  for (const point of rim) svg('circle', { cx: point.x, cy: point.y, r: radius, fill: '#ffe488' }, overlay);
  const frame = Math.round(video.currentTime * 1000);
  for (const point of current.points.values()) {
    if (point.time > frame + 1) continue;
    const active = Math.abs(point.time - frame) <= 1;
    svg('circle', { cx: point.x, cy: point.y, r: active ? radius * 1.5 : radius / 2, fill: active ? '#a8ffbf' : '#fff', stroke: '#253f2d', 'stroke-width': radius / 4 }, overlay);
  }
}

video.onloadedmetadata = () => {
  if (current?.time) video.currentTime = Math.min(current.time, video.duration);
  updateEditor();
};
for (const name of ['loadeddata', 'seeking', 'seeked', 'timeupdate', 'play', 'pause', 'ended', 'error']) {
  video.addEventListener(name, () => { if (!tracking) updateEditor(); });
}
$('play').onclick = async () => {
  if (!video.paused) video.pause();
  else {
    try { await video.play(); }
    catch {
      $('notice').textContent = '動画を再生できませんでした。';
      $('notice').hidden = false;
    }
  }
};
$('seek').oninput = () => { video.pause(); video.currentTime = Number($('seek').value); };
function step(direction) {
  video.pause();
  const fps = current.fps;
  const next = (Math.round(video.currentTime * fps) + direction) / fps;
  video.currentTime = Math.min(Math.max(0, video.duration - 0.001), Math.max(0, next));
}
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
$('fps').onchange = () => { current.fps = Number($('fps').value); };
$('outcome').onchange = () => {
  current.manualOutcome = $('outcome').value === 'auto' ? undefined : $('outcome').value;
  refresh();
};
$('rim').onclick = () => {
  video.pause();
  manualEdit = false;
  rimDraft = [];
  updateEditor();
};
$('ball').onclick = () => {
  video.pause();
  rimDraft = null;
  manualEdit = true;
  current.autoMessage = '修正するコマでボールの中心をタップしてください。';
  updateEditor();
};
$('auto').onclick = async () => {
  if (tracking) {
    tracking.controller.abort();
    return;
  }
  const shot = current;
  if (!shot || video.readyState < 2) return;
  video.pause();
  manualEdit = false;
  const manualRim = shot.rimManual ? shot.rim : null;
  const job = { controller: new AbortController(), restore: video.currentTime, percent: manualRim ? 0 : null };
  tracking = job;
  updateEditor();
  try {
    const { rim, points, outcome } = await analyzeShot(video, manualRim, job.controller.signal, fraction => {
      job.percent = Math.floor(fraction * 100);
      updateEditor();
    });
    if (tracking !== job) return;
    if (!rim) {
      shot.autoMessage = 'リングを認識できませんでした。「リング両端を設定」で指定してから再分析してください。';
      return;
    }
    const previous = {
      rim: shot.rim, points: shot.points, auto: shot.auto, outcome: shot.outcome, autoMessage: shot.autoMessage,
    };
    history.push(() => Object.assign(shot, previous));
    shot.rim = rim;
    shot.points = new Map(points.map(point => [point.time, point]));
    shot.auto = true;
    shot.outcome = outcome;
    const rimStatus = manualRim ? '手動で指定したリング' : 'リングを自動認識';
    const inferred = points.filter(point => point.inferred).length;
    shot.autoMessage = points.length
      ? rimStatus + ' ・ 0.02秒間隔で ' + points.length + ' 点（補間 ' + inferred + ' 点）'
      : rimStatus + ' ・ ボールの軌道を検出できませんでした。';
  } catch {
    if (tracking === job) shot.autoMessage = job.controller.signal.aborted
      ? '分析を中止しました。'
      : '動画を分析できませんでした。H.264のMP4でお試しください。';
  } finally {
    if (tracking === job) {
      tracking = undefined;
      video.currentTime = job.restore;
      refresh();
    }
  }
};
$('undo').onclick = () => {
  if (rimDraft?.length) rimDraft.pop();
  else history.pop()?.();
  refresh();
};

$('overlay').onclick = event => {
  if (!current || tracking || (!rimDraft && !manualEdit) || video.readyState < 2 || video.seeking || !video.paused) return;
  const overlay = $('overlay');
  const matrix = overlay.getScreenCTM();
  if (!matrix) return;
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  if (x < 0 || x > video.videoWidth || y < 0 || y > video.videoHeight) return;
  const shot = current;
  if (rimDraft) {
    const first = rimDraft[0];
    if (first && Math.abs(x - first.x) < 5) {
      $('edit-status').textContent = 'リングの左右で離れた2点を指定してください。';
      return;
    }
    rimDraft.push({ x, y });
    if (rimDraft.length === 2) {
      const previous = { rim: shot.rim, rimManual: shot.rimManual, outcome: shot.outcome, autoMessage: shot.autoMessage };
      history.push(() => Object.assign(shot, previous));
      shot.rim = rimDraft;
      shot.rimManual = true;
      shot.outcome = '';
      shot.autoMessage = 'リングの両端を設定しました。「自動分析」で軌道と成否を分析できます。';
      rimDraft = null;
    }
  } else {
    const time = Math.round(video.currentTime * 1000);
    const nearest = shot.auto ? [...shot.points.keys()].find(key => Math.abs(key - time) <= 10) : undefined;
    const key = nearest ?? time;
    const previous = shot.points.get(key);
    const previousOutcome = shot.outcome;
    history.push(() => {
      shot.outcome = previousOutcome;
      if (previous) shot.points.set(key, previous);
      else shot.points.delete(key);
    });
    shot.points.set(key, { x, y, time: key });
    shot.outcome = '';
  }
  refresh();
};

render();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('offline').textContent = 'オフライン利用可'; })
    .catch(() => { $('offline').textContent = 'オフライン準備に失敗'; });
} else $('offline').textContent = 'オフライン保存に HTTPS が必要';
