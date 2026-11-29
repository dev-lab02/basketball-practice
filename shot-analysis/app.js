'use strict';
const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay'), stage = overlay.parentElement;
const clips = new Map();
const palette = ['#c9fa73','#ffac79','#8ed8ff','#f7a9e4','#ffdc82','#acb1ff'];
let current, url, mode, busy = false, database;
let learnedSuggestion;

function learnedModel() {
  return window.ShotTraining?.getModel() ?? null;
}

function announce(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

function openDatabase() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('shot-arc-library',1);
    request.onupgradeneeded = () => request.result.createObjectStore('clips',{keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transact(mode, action) {
  return new Promise((resolve,reject) => {
    const tx = database.transaction('clips',mode);
    const request = action(tx.objectStore('clips'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

async function persist(clip) {
  if (clip.transient) return true;
  try {
    await transact('readwrite', store => store.put(clip));
    clip.saved = true;
    return true;
  } catch {
    if (!clip.saved) clip.transient = true;
    announce('端末に保存できませんでした。空き容量やブラウザの設定を確認してください。この画面を開いている間は分析できます。');
    return false;
  }
}

async function add(blob, name, demo = false, transient = false) {
  const clip = {id:crypto.randomUUID?.() ?? Date.now()+'-'+Math.random(), name, blob, demo,
    created:Date.now(), transient, rim:demo ? [{x:508,y:194},{x:572,y:194}] : [], points:[]};
  if (demo) clip.seed = {x:120,y:270,t:0};
  clips.set(clip.id,clip);
  await persist(clip);
  return clip;
}

function lock(value = true) {
  busy = value;
  for (const id of ['demo','files','transient','play','back','time','forward','override','view','timestamp']) $(id).disabled = value;
  render();
  window.dispatchEvent(new Event('shot-workspace-changed'));
}

async function addFiles(files) {
  if (busy || !files.length) return;
  lock();
  announce('');
  let last;
  try {
    const transient = $('transient').checked;
    for (const file of files) last = await add(file, file.name, false, transient);
    if (last) select(last);
  } finally { lock(false); }
}

$('files').onchange = event => {
  const files = [...event.target.files];
  event.target.value = '';
  addFiles(files);
};
$('demo').onclick = async () => {
  if (busy) return;
  const existing = [...clips.values()].find(clip => clip.demo);
  if (existing) { select(existing); return; }
  lock();
  try {
    const response = await fetch('./assets/sample.mp4');
    if (!response.ok) throw Error();
    select(await add(await response.blob(),'サンプル · サイドビュー',true));
  } catch { announce('サンプルを開けませんでした。端末の動画を追加できます。'); }
  finally { lock(false); }
};

function select(clip) {
  current = clip;
  mode = undefined;
  learnedSuggestion = undefined;
  window.clearTimeout(seekTimer);
  video.pause();
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(clip.blob);
  video.src = url;
  $('time').value = 0;
  $('clock').value = '0.00 秒';
  $('timestamp').value = '';
  render();
  window.dispatchEvent(new Event('shot-workspace-changed'));
}

function updateLearnedControls() {
  const button = $('detectLearned'), discard = $('discardLearned'), note = $('learnedDetectionStatus');
  if (!button) return;
  const model = learnedModel();
  button.disabled = !current || !model || busy || video.seeking || video.readyState < 2;
  button.textContent = learnedSuggestion ? '検出候補を確定' : '学習モデルで検出';
  if (discard) {
    discard.hidden = !learnedSuggestion;
    discard.disabled = busy;
  }
  if (note) {
    const detected = [learnedSuggestion?.rim && 'リング',learnedSuggestion?.ball && 'ボール'].filter(Boolean);
    note.textContent = learnedSuggestion ? `${detected.join('・')}の候補を確認してください。青い印が実際の位置と合う場合に確定できます。` :
      model ? 'リリース直後のフレームで候補を検出できます。' : '端末でモデルを学習すると、ここから候補を検出できます。';
  }
}

function dismissLearned() {
  learnedSuggestion = undefined;
  updateLearnedControls();
  drawOverlay();
}

function render() {
  $('editor').hidden = !current;
  $('empty').hidden = Boolean(current);
  $('clipName').textContent = current?.name ?? '動画未選択';
  overlay.classList.toggle('active', Boolean(mode && !busy));
  const ready = video.readyState >= 2 && Number.isFinite(video.duration) && !busy;
  updateLearnedControls();
  for (const id of ['calibrate','seed','manual']) $(id).disabled = !ready;
  $('run').disabled = !ready || current?.rim.length !== 2 || !current?.seed;
  $('assist').disabled = !ready || !current?.seed;
  $('assist').setAttribute('aria-pressed', String(mode === 'assist'));
  $('clearAssist').hidden = !current?.assist;
  $('clearAssist').disabled = !ready;
  $('manual').textContent = mode === 'manual' ? '入力した軌道を分析' : '軌道を手動で入力';
  $('guide').textContent = busy ? (current ? '処理中…' : '動画を読み込み中…') :
    mode === 'ring-left' ? 'リングの左側の内縁をタップしてください。' :
    mode === 'ring-right' ? 'リングの右側の内縁をタップしてください。' :
    mode === 'seed' ? '再生位置を合わせ、手を離れたボールの中心をタップしてください。' :
    mode === 'assist' ? 'リリースより後でボール全体が見えるフレームに移動し、中心をタップしてください。' :
    mode === 'manual' ? `フレームを移動してボール中心をタップしてください（${current.points.length} 点）。` :
    current?.rim.length !== 2 ? 'まずリングの左右の内縁を指定します。' :
    !current?.seed ? 'ボールを放した直後のフレームでボールを指定します。' :
    current.assist ? '補助点を使って自動分析できます。' : 'リングとボールの指定が完了しました。';
  const result = current?.result;
  $('arcPng').disabled = !result || !ready;
  const projected = current?.view === 'oblique';
  $('view').value = current?.view ?? 'side';
  $('angle').parentElement.firstElementChild.textContent = projected ? '映像上の角度' : '入射角';
  $('angle').textContent = result?.angle != null ? result.angle.toFixed(1)+'°' : '—';
  $('outcome').textContent = current?.override || (result && projected ? '判定保留' : result?.outcome) || '—';
  $('height').textContent = result?.height != null ? result.height.toFixed(2)+' 倍' : '—';
  $('resultNote').textContent = result?.partial ?
    `確認できた ${result.points} 点の軌道を表示しています。入射角とアーチ高は算出できませんでした。` : result ? `${result.points} 点から推定。${result.rejected ? `外れ値 ${result.rejected} 点を除外。` : ''}高さはリング面から頂点までの距離をリング幅で割った値です。` :
    '入射角はリングの水平面と下降中の軌道がなす角です。';
  $('overrideWrap').hidden = !result;
  $('override').value = current?.override ?? '';
  $('count').textContent = clips.size+' 本';
  const list = $('list');
  list.replaceChildren();
  if (!clips.size) list.textContent = 'まだ動画がありません。';
  for (const clip of [...clips.values()].sort((a,b) => b.created-a.created)) {
    const row = document.createElement('div');
    row.className = 'row';
    const open = document.createElement('button');
    open.className = 'button clip'+(clip === current ? ' selected' : '');
    open.textContent = (clip.result ? '✓ ' : '')+clip.name+(clip.transient ? '（一時）' : '');
    open.title = clip.name;
    open.disabled = busy;
    open.onclick = () => select(clip);
    const remove = document.createElement('button');
    remove.className = 'button';
    remove.textContent = '削除';
    remove.setAttribute('aria-label',clip.name+'を削除');
    remove.disabled = busy;
    remove.onclick = async () => {
      if (!confirm(clip.name+'を端末から削除しますか？')) return;
      lock();
      try {
        if (database && !clip.transient) await transact('readwrite',store => store.delete(clip.id));
        clips.delete(clip.id);
        if (clip === current) {
          video.pause();
          video.removeAttribute('src');
          video.load();
          URL.revokeObjectURL(url);
          url = current = mode = undefined;
          if (clips.size) select(clips.values().next().value);
        }
      } catch { announce('動画を削除できませんでした。'); }
      finally { lock(false); }
    };
    row.append(open,remove);
    list.append(row);
  }
  drawOverlay();
  drawChart();
}

function drawOverlay() {
  if (!current || !video.videoWidth) return;
  const scale = Math.min(video.clientWidth/video.videoWidth,video.clientHeight/video.videoHeight);
  overlay.style.width = video.videoWidth*scale+'px';
  overlay.style.height = video.videoHeight*scale+'px';
  if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
  }
  const ctx = overlay.getContext('2d');
  ctx.clearRect(0,0,overlay.width,overlay.height);
  const unit = overlay.width/640;
  function line(points,color) {
    if (!points.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3*unit;
    ctx.beginPath();
    points.forEach((p,i) => i ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y));
    ctx.stroke();
  }
  if (current.result?.partial) ctx.setLineDash([8*unit,5*unit]);
  line(current.result?.curve ?? [],'#c9fa73');
  ctx.setLineDash([]);
  line(current.rim,'#ffac79');
  const markers = [[current.rim,'#ffac79'],[current.points,'#c9fa73']];
  if (current.seed) markers.push([[current.seed],'#8ed8ff']);
  if (current.assist) markers.push([[current.assist],'#ffda78']);
  for (const [points,color] of markers) {
    ctx.fillStyle = color;
    for (const point of points) {
      ctx.beginPath();
      ctx.arc(point.x,point.y,4*unit,0,2*Math.PI);
      ctx.fill();
    }
  }
  if (learnedSuggestion) {
    ctx.setLineDash([7*unit,5*unit]);
    if (learnedSuggestion.rim) {
      line(learnedSuggestion.rim,'#8ed8ff');
      for (const p of learnedSuggestion.rim) {
        ctx.beginPath();
        ctx.arc(p.x,p.y,5*unit,0,Math.PI*2);
        ctx.stroke();
      }
    }
    if (learnedSuggestion.ball) {
      const {x,y,radius} = learnedSuggestion.ball;
      ctx.strokeStyle = '#8ed8ff';
      ctx.lineWidth = 3*unit;
      ctx.beginPath();
      ctx.arc(x,y,Math.max(radius,5*unit),0,Math.PI*2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}

$('view').onchange = async event => {
  if (!current) return;
  current.view = event.target.value;
  render();
  await persist(current);
};

function setMode(next) {
  video.pause();
  learnedSuggestion = undefined;
  mode = next;
  announce('');
  render();
}

function validDetection(box, width, height, kind, minScore) {
  const {x,y,width:w,height:h,score} = box;
  if (![x,y,w,h,score].every(Number.isFinite) || score < minScore || w < 2 || h < 2 ||
      x-w/2 < 0 || y-h/2 < 0 || x+w/2 > width || y+h/2 > height) return false;
  return kind === 'ball' ? Math.max(w,h)/Math.min(w,h) <= 1.9 :
    w >= width*.012 && w >= h*.7;
}

async function ballProposal(model, image, context, time) {
  if (time >= video.duration-.08) return null;
  const {width,height} = image;
  const candidates = (await model.predict(image,{kind:'ball',minScore:.70,limit:24}))
    .filter(box => validDetection(box,width,height,'ball',.70));
  if (!candidates.length) return null;
  let nextFrame;
  try {
    await seek(time+.065);
    context.drawImage(video,0,0,width,height);
    nextFrame = context.getImageData(0,0,width,height).data;
  } catch {
    // A still frame can also supply a proposal when the video cannot advance.
  } finally {
    await seek(time);
  }
  const moving = nextFrame ? candidates.map(box => {
    const radius = (box.width+box.height)/4;
    const motion = ShotAnalysis.motion(nextFrame,image.data,width,height,{x:box.x,y:box.y,radius});
    return {box,motion,rank:box.score+Math.min(.4,Math.max(0,motion-9)/86)};
  }).filter(item => item.motion >= 12).sort((a,b) => b.rank-a.rank) : [];
  return moving[0]?.box ?? candidates.find(box => box.score >= .78);
}

const learnedButton = $('detectLearned');
if (learnedButton) learnedButton.onclick = async () => {
  const model = learnedModel(), clip = current;
  if (!clip || busy || !model || video.seeking || video.readyState < 2) return;
  video.pause();
  clearTimeout(seekTimer);
  if (learnedSuggestion) {
    if (learnedSuggestion.rim) clip.rim = learnedSuggestion.rim;
    if (learnedSuggestion.ball) {
      const {x,y,t} = learnedSuggestion.ball;
      clip.seed = {x,y,t};
      if (clip.assist && (clip.assist.t < t+.12 || clip.assist.t > t+4)) delete clip.assist;
    }
    clip.result = clip.override = undefined;
    setMode(undefined);
    announce('検出候補を確定しました。リングとリリース位置がそろうと自動分析できます。');
    await persist(clip);
    return;
  }
  mode = undefined;
  lock();
  announce('');
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
    const w = canvas.width = Math.round(video.videoWidth*scale);
    const h = canvas.height = Math.round(video.videoHeight*scale);
    const scaleX = video.videoWidth/w, scaleY = video.videoHeight/h;
    const context = canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(video,0,0,w,h);
    const image = context.getImageData(0,0,w,h);
    const t = video.currentTime;
    const ringBox = (await model.predict(image,{kind:'rim',minScore:.78,limit:5}))
      .find(box => validDetection(box,w,h,'rim',.78));
    const ballBox = await ballProposal(model,image,context,t);
    const rim = ringBox ? [
      {x:(ringBox.x-ringBox.width/2)*scaleX,y:ringBox.y*scaleY,t},
      {x:(ringBox.x+ringBox.width/2)*scaleX,y:ringBox.y*scaleY,t}
    ] : null;
    const ball = ballBox ? {x:ballBox.x*scaleX,y:ballBox.y*scaleY,t,
      radius:(ballBox.width*scaleX+ballBox.height*scaleY)/4} : null;
    if (!rim && !ball) {
      announce('このフレームでは候補が見つかりませんでした。別のフレームを試すか、リングとボールの位置を画面上で指定してください。');
      return;
    }
    learnedSuggestion = {rim,ball};
  } catch {
    announce('学習モデルで検出できませんでした。リングとボールは画面上で指定できます。');
  } finally { lock(false); }
};
if ($('discardLearned')) $('discardLearned').onclick = dismissLearned;
window.addEventListener('shot-model-changed',dismissLearned);
window.ShotWorkspace = {
  getSelected: () => current ? {id:current.id,name:current.name} : null,
  isBusy: () => busy,
  setTrainingBusy: value => lock(value)
};

$('calibrate').onclick = () => setMode('ring-left');
$('seed').onclick = () => setMode('seed');
$('assist').onclick = () => setMode(mode === 'assist' ? undefined : 'assist');
$('clearAssist').onclick = async () => {
  const clip = current;
  delete clip.assist;
  setMode(undefined);
  await persist(clip);
};
$('manual').onclick = async () => {
  if (current.rim.length !== 2) { announce('先にリングを指定してください。'); return; }
  if (mode !== 'manual') { setMode('manual'); return; }
  const result = ShotAnalysis.measure(current.points,current.rim,video.videoWidth) ??
    ShotAnalysis.observedPath(current.points,current.rim,video.videoWidth);
  if (!result) {
    announce('異なる時刻でボール中心を 3 点以上入力すると、指定した区間の軌道を表示できます。入射角の推定には上昇・頂点・下降を含む 5 点以上を指定してください。');
    return;
  }
  current.result = result;
  current.override = '';
  setMode(undefined);
  await persist(current);
};

overlay.onclick = async event => {
  if (!mode || busy || video.seeking || !video.paused) return;
  const rect = overlay.getBoundingClientRect();
  const point = {x:(event.clientX-rect.left)/rect.width*overlay.width,
    y:(event.clientY-rect.top)/rect.height*overlay.height,t:video.currentTime};
  if (mode === 'manual') {
    await applyMark(point);
    return;
  }
  if (mode === 'assist' && (point.t < current.seed.t+.12 || point.t > current.seed.t+4)) {
    announce('補助点は、最初のボール指定から 0.12～4 秒後の場面で指定できます。');
    return;
  }
  const zoom = $('zoom'), dialog = $('markDialog');
  const isBall = mode === 'seed' || mode === 'assist';
  const side = overlay.width * .12, startX = point.x - side / 2, startY = point.y - side / 2;
  const ctx = zoom.getContext('2d');
  $('markTitle').textContent = isBall ? 'ボール中心を微調整' : 'リングの内縁を微調整';
  const center = {x:zoom.width/2,y:zoom.height/2};
  const hintButton = $('useHint');
  ctx.clearRect(0,0,zoom.width,zoom.height);
  ctx.drawImage(video,startX,startY,side,side,0,0,zoom.width,zoom.height);
  const data = ctx.getImageData(0,0,zoom.width,zoom.height).data;
  let hint;
  if (isBall) {
    const i = 4*(center.y*zoom.width+center.x);
    const total = data[i]+data[i+1]+data[i+2] || 1;
    hint = ShotAnalysis.candidates(data,zoom.width,zoom.height,
      {left:0,top:0,right:zoom.width-1,bottom:zoom.height-1},[data[i]/total,data[i+1]/total])
      .filter(p => p.radius >= 5 && p.radius < 108 &&
        Math.hypot(p.x-center.x,p.y-center.y) < Math.min(58,p.radius))
      .sort((a,b) => Math.hypot(a.x-center.x,a.y-center.y)-Math.hypot(b.x-center.x,b.y-center.y))[0];
  } else {
    hint = ShotAnalysis.rimEndpoint(data,zoom.width,zoom.height,center,mode === 'ring-left' ? 'left' : 'right');
  }
  hintButton.hidden = !hint;
  hintButton.onclick = () => {
    point.x = startX+hint.x/zoom.width*side;
    point.y = startY+hint.y/zoom.height*side;
    preview();
  };
  function preview() {
    ctx.fillStyle = '#101410';
    ctx.fillRect(0,0,zoom.width,zoom.height);
    ctx.drawImage(video,startX,startY,side,side,0,0,zoom.width,zoom.height);
    const x = (point.x-startX)/side*zoom.width, y = (point.y-startY)/side*zoom.height;
    if (hint) {
      ctx.strokeStyle = '#ffac79';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hint.x,hint.y,7,0,Math.PI*2);
      ctx.stroke();
    }
    ctx.strokeStyle = '#c9fa73';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x-10,y); ctx.lineTo(x+10,y);
    ctx.moveTo(x,y-10); ctx.lineTo(x,y+10);
    ctx.stroke();
  }
  zoom.onclick = event => {
    const rect = zoom.getBoundingClientRect();
    point.x = Math.min(overlay.width-1,Math.max(0,startX+(event.clientX-rect.left)/rect.width*side));
    point.y = Math.min(overlay.height-1,Math.max(0,startY+(event.clientY-rect.top)/rect.height*side));
    preview();
  };
  dialog.returnValue = '';
  dialog.onclose = () => {
    if (dialog.returnValue === 'confirm') applyMark(point);
  };
  preview();
  dialog.showModal();
};

async function applyMark(point) {
  if (mode === 'ring-left') {
    current.rim = [point];
    current.result = current.override = undefined;
    mode = 'ring-right';
  } else if (mode === 'ring-right') {
    if (point.x-current.rim[0].x < overlay.width*.012) {
      announce('右側の内縁を、左端から離して指定してください。'); return;
    }
    current.rim.push(point);
    mode = undefined;
  } else if (mode === 'seed') {
    current.seed = point;
    if (current.assist && (current.assist.t < point.t+.12 || current.assist.t > point.t+4)) {
      delete current.assist;
    }
    mode = undefined;
  } else if (mode === 'assist') {
    current.assist = point;
    mode = undefined;
  } else {
    current.points = current.points.filter(p => Math.abs(p.t-point.t) > .014);
    current.points.push(point);
  }
  announce('');
  render();
  await persist(current);
}

$('override').onchange = async event => {
  current.override = event.target.value;
  render();
  await persist(current);
};

video.onloadeddata = () => {
  $('time').max = video.duration;
  render();
};
video.onerror = () => { announce('このブラウザでは動画を読み取れませんでした。端末に動画の実体があることを確認し、H.264 の MP4 でお試しください。'); render(); };
video.ontimeupdate = () => {
  if (busy) return;
  $('time').value = video.currentTime;
  $('clock').value = video.currentTime.toFixed(2)+' 秒';
};
video.onplay = video.onpause = () => { $('play').textContent = video.paused ? '再生' : '一時停止'; };
video.addEventListener('play',() => { if (learnedSuggestion) dismissLearned(); });
video.addEventListener('seeking',() => {
  if (learnedSuggestion) dismissLearned();
  else updateLearnedControls();
});
video.addEventListener('seeked',updateLearnedControls);
$('play').onclick = () => {
  if (video.paused) video.play().catch(() => announce('動画を再生できませんでした。'));
  else video.pause();
};
let seekTimer;
$('time').oninput = event => {
  video.pause();
  const time = Number(event.target.value);
  $('clock').value = time.toFixed(2)+' 秒';
  clearTimeout(seekTimer);
  seekTimer = setTimeout(() => { video.currentTime = time; },45);
};
$('jump').onsubmit = event => {
  event.preventDefault();
  if (busy || !Number.isFinite(video.duration)) return;
  const value = $('timestamp').value.trim();
  const parts = value.split(':').map(Number);
  const seconds = parts.length === 1 ? parts[0] : parts[0]*60+parts[1];
  if (!/^\d+(?::[0-5]?\d)?(?:\.\d+)?$/.test(value) || seconds >= video.duration) {
    announce('動画の長さに収まる時刻を入力してください。例 12:35 または 755');
    return;
  }
  announce('');
  clearTimeout(seekTimer);
  video.pause();
  video.currentTime = seconds;
};
function step(delta) {
  clearTimeout(seekTimer);
  video.pause();
  video.currentTime = Math.min(video.duration,Math.max(0,video.currentTime+delta/30));
}
$('back').onclick = () => step(-1);
$('forward').onclick = () => step(1);
new ResizeObserver(drawOverlay).observe(stage);

function seek(time) {
  if (Math.abs(video.currentTime-time) < .001 && !video.seeking) return Promise.resolve();
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => finish(false),8000);
    function finish(ok) {
      clearTimeout(timer);
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
      if (ok) resolve(); else reject(Error('seek'));
    }
    const done = () => finish(true), fail = () => finish(false);
    video.addEventListener('seeked',done);
    video.addEventListener('error',fail);
    video.currentTime = time;
  });
}

async function track(clip) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
  const w = canvas.width = Math.round(video.videoWidth*scale);
  const h = canvas.height = Math.round(video.videoHeight*scale);
  const scaleX = w/video.videoWidth, scaleY = h/video.videoHeight;
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  function pixels() {
    ctx.drawImage(video,0,0,w,h);
    return ctx.getImageData(0,0,w,h).data;
  }
  function boundsAround(centers, margin) {
    return {
      left:Math.max(0,Math.min(w-1,Math.floor(Math.min(...centers.map(p => p.x))-margin))),
      top:Math.max(0,Math.min(h-1,Math.floor(Math.min(...centers.map(p => p.y))-margin))),
      right:Math.min(w-1,Math.max(0,Math.ceil(Math.max(...centers.map(p => p.x))+margin))),
      bottom:Math.min(h-1,Math.max(0,Math.ceil(Math.max(...centers.map(p => p.y))+margin)))
    };
  }
  const t0 = clip.seed.t;
  await seek(t0);
  const xs = Math.max(0,Math.min(w-1,Math.round(clip.seed.x*scaleX)));
  const ys = Math.max(0,Math.min(h-1,Math.round(clip.seed.y*scaleY)));
  const sample = pixels(), color = [0,0];
  let total = 0;
  for (let y = Math.max(0,ys-1); y <= Math.min(h-1,ys+1); y++) {
    for (let x = Math.max(0,xs-1); x <= Math.min(w-1,xs+1); x++) {
      const i = (y*w+x)*4;
      color[0] += sample[i]; color[1] += sample[i+1];
      total += sample[i]+sample[i+1]+sample[i+2];
    }
  }
  if (total) {
    color[0] /= total; color[1] /= total;
  } else {
    color[0] = color[1] = 1/3;
  }

  const seed = {x:xs,y:ys};
  const rimWidth = Math.abs(clip.rim[0].x-clip.rim[1].x)*scaleX;
  let radius = Math.max(2.5,rimWidth*.24);
  const seedRange = Math.ceil(Math.max(12,radius*3));
  const seedBall = ShotDetector.detect(sample,null,w,h,boundsAround([seed],seedRange),
    {color,radius,centers:[seed]})
    .filter(p => Math.hypot(p.x-xs,p.y-ys) <= p.radius*.78 && p.radius < seedRange*.78)
    .sort((a,b) => Math.hypot(a.x-xs,a.y-ys)-Math.hypot(b.x-xs,b.y-ys))[0];
  if (seedBall) radius = seedBall.radius;

  const step = 1/24;
  const tracker = ShotTracker.create(clip.seed,{radius:radius/scaleX,frameWidth:video.videoWidth,step});
  const end = Math.min(t0+4,video.duration-.008);
  const assist = clip.assist && clip.assist.t > t0 && clip.assist.t <= t0+4 && end > t0
    ? {...clip.assist,t:Math.min(clip.assist.t,end)} : null;
  const samples = [];
  for (let t = t0+step; t < end-step*.3; t += step) {
    if (!assist || Math.abs(t-assist.t) > step*.43) samples.push(t);
  }
  if (end > t0+step*.5 && (!assist || Math.abs(end-assist.t) > step*.43)) samples.push(end);
  if (assist) {
    samples.push(assist.t);
    samples.sort((a,b) => a-b);
  }
  let model = learnedModel();
  let previous = sample;
  for (const [index,time] of samples.entries()) {
    const isAssist = assist && time === assist.t;
    // Seek slightly inside the sampled frame to avoid rounding backward at video time boundaries.
    await seek(isAssist ? time : Math.min(time+.002,end));
    const frame = pixels();
    if (isAssist) {
      tracker.advance(time,[{x:assist.x,y:assist.y,radius:radius/scaleX,
        motion:100,colorDistance:0,shape:1,anchor:true}]);
    } else {
      const centers = tracker.predictions(time).map(p => ({x:p.x*scaleX,y:p.y*scaleY}));
      if (assist && time < assist.t) {
        const fraction = (time-t0)/(assist.t-t0);
        centers.push({x:xs+(assist.x*scaleX-xs)*fraction,y:ys+(assist.y*scaleY-ys)*fraction});
      }
      if (!centers.length) break;
      const margin = Math.max(Math.max(w,h)*.092,radius*5);
      const bounds = boundsAround(centers,margin);
      const candidates = ShotDetector.detect(frame,previous,w,h,bounds,{color,radius,centers});
      const reliable = candidates.some(p => p.motion >= 25 && p.colorDistance < .14 && p.shape > .55);
      if (model && index % (reliable ? 6 : 3) === 0) {
        try {
          const boxes = await model.predict({data:frame,width:w,height:h},
            {kind:'ball',bounds,size:radius*3,minScore:.8,limit:4});
          for (const box of boxes) {
            if (!validDetection(box,w,h,'ball',.8)) continue;
            const point = {x:box.x,y:box.y,radius:(box.width+box.height)/4};
            if (!centers.some(center => Math.hypot(point.x-center.x,point.y-center.y) <= margin) ||
                point.radius < radius*.38 || point.radius > radius*2.6) continue;
            point.motion = ShotAnalysis.motion(frame,previous,w,h,point);
            if (point.motion < 13) continue;
            point.colorDistance = .10+(1-box.score)*.30;
            point.shape = box.score*Math.min(box.width,box.height)/Math.max(box.width,box.height);
            const nearby = candidates.findIndex(p => Math.hypot(p.x-point.x,p.y-point.y) < point.radius*.55);
            if (nearby < 0) candidates.push(point);
            else if (point.shape > candidates[nearby].shape && candidates[nearby].colorDistance > .18) {
              candidates[nearby] = point;
            }
          }
        } catch {
          model = null;
        }
      }
      tracker.advance(time,candidates.map(p => ({...p,x:p.x/scaleX,y:p.y/scaleY,radius:p.radius/scaleX})));
    }
    previous = frame;
    if (index % 4 === 0 || index === samples.length-1) {
      $('guide').textContent = `フレームを分析中… ${index+1} / ${samples.length}`;
    }
  }
  return tracker.result(clip.rim,video.videoWidth,(points,rim,width,ballRadius) =>
    ShotAnalysis.measure(points,rim,width,ballRadius) ?? ShotAnalysis.observedPath(points,rim,width));
}

$('run').onclick = async () => {
  const clip = current;
  mode = undefined;
  learnedSuggestion = undefined;
  video.pause();
  clearTimeout(seekTimer);
  lock();
  announce('');
  try {
    const {result,count} = await track(clip);
    if (!result) {
      announce(`軌道を作成できませんでした（追跡 ${count} 点）。リリース直後にボールを指定し、上昇中などボールが見える場面で「追跡の補助点」を追加して再分析できます。`);
      return;
    }
    clip.result = result;
    clip.override = '';
    await persist(clip);
  } catch {
    announce('動画のフレームを読み取れませんでした。動画形式を確認してください。');
  } finally {
    lock(false);
    video.ontimeupdate();
  }
};

$('arcPng').onclick = () => {
  if (!current?.result || video.readyState < 2) return;
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
  canvas.width = Math.round(video.videoWidth*scale);
  canvas.height = Math.round(video.videoHeight*scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale,scale);
  ctx.drawImage(video,0,0);
  const {curve} = current.result;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [points,color,width] of [[curve,'#101410',7],[curve,'#c9fa73',4],[current.rim,'#ffac79',4]]) {
    if (!points.length) continue;
    ctx.setLineDash(current.result.partial && points === curve ? [8,5] : []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width*video.videoWidth/640;
    ctx.beginPath();
    points.forEach((point,i) => i ? ctx.lineTo(point.x,point.y) : ctx.moveTo(point.x,point.y));
    ctx.stroke();
  }
  const name = current.name.replace(/\.[^.]+$/,'')+'-arc.png';
  canvas.toBlob(blob => {
    if (!blob) { announce('アーチ画像を作成できませんでした。'); return; }
    const address = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = address;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address),1500);
  },'image/png');
};

function drawChart() {
  const canvas = $('chart'), ctx = canvas.getContext('2d');
  const data = [...clips.values()].filter(clip => clip.result);
  $('export').disabled = !data.length;
  const rect = canvas.getBoundingClientRect(), scale = Math.min(2,devicePixelRatio || 1);
  const w = rect.width, h = rect.height;
  if (!w || !h) return;
  canvas.width = Math.round(w*scale); canvas.height = Math.round(h*scale);
  ctx.scale(scale,scale);
  const legend = $('legend');
  legend.replaceChildren();
  ctx.fillStyle = '#aab9aa';
  ctx.font = '14px system-ui';
  if (!data.length) {
    ctx.textAlign = 'center';
    ctx.fillText('分析した軌道がここに表示されます',w/2,h/2);
    return;
  }
  const curves = data.map(({result:r}) => r.curve.map(p =>
    ({x:(p.x-r.center.x)/r.width*r.direction,y:(r.center.y-p.y)/r.width})));
  let minX = -1, maxX = 1, minY = -1, maxY = 1;
  for (const curve of curves) for (const p of curve) {
    minX = Math.min(minX,p.x); maxX = Math.max(maxX,p.x);
    minY = Math.min(minY,p.y); maxY = Math.max(maxY,p.y);
  }
  minX = Math.floor(minX); maxX = Math.ceil(maxX);
  minY = Math.floor(minY); maxY = Math.ceil(maxY);
  const X = x => 40+(x-minX)/(maxX-minX)*(w-57);
  const Y = y => h-28-(y-minY)/(maxY-minY)*(h-47);
  function line(x1,y1,x2,y2,color,width=1) {
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
  }
  for (let i=0; i<=4; i++) {
    const y = minY+(maxY-minY)*i/4;
    line(39,Y(y),w-17,Y(y),'#384339');
    ctx.fillText(Number(y.toFixed(1)),4,Y(y)+4);
  }
  line(X(0),Y(minY),X(0),Y(maxY),'#698070');
  line(X(-.5),Y(0),X(.5),Y(0),'#e8ece5',4);
  curves.forEach((curve,i) => {
    const color = palette[i%palette.length];
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    ctx.setLineDash(data[i].result.partial || i >= palette.length ? [7,4+(i%5)] : []);
    curve.forEach((p,j) => j ? ctx.lineTo(X(p.x),Y(p.y)) : ctx.moveTo(X(p.x),Y(p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const label = document.createElement('span');
    label.style.color = color;
    label.textContent = '● '+data[i].name;
    legend.append(label);
  });
}

$('export').onclick = () => {
  const rows = [['動画','角度（度）','撮影方向','判定','アーチ高（リング幅比）','追跡点数']];
  for (const clip of clips.values()) {
    const r = clip.result;
    if (!r) continue;
    const name = /^[\s]*[=+\-@]/.test(clip.name) ? "'"+clip.name : clip.name;
    rows.push([name,r.angle?.toFixed(2) ?? '',clip.view === 'oblique' ? '斜め・正面・背面' : '真横に近い',clip.override || (clip.view === 'oblique' ? '判定保留' : r.outcome),r.height?.toFixed(3) ?? '',r.points]);
  }
  const csv = rows.map(row => row.map(value => '"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n');
  const address = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = address;
  link.download = 'shot-arc-results.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(address),1000);
};
new ResizeObserver(drawChart).observe($('chart'));

(async () => {
  lock();
  try {
    database = await openDatabase();
    for (const clip of await transact('readonly',store => store.getAll())) {
      clip.saved = true;
      clips.set(clip.id,clip);
    }
    const latest = [...clips.values()].sort((a,b) => b.created-a.created)[0];
    if (latest) select(latest);
  } catch {
    announce('ブラウザの端末保存を利用できません。この画面の表示中は分析できます。');
  } finally { lock(false); }
})();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => { $('offline').textContent = 'オフライン利用可'; })
    .catch(() => { $('offline').textContent = '端末内で分析'; });
}
