'use strict';

const ShotTraining = (() => {
  const byId = id => document.getElementById(id);
  const labels = {ball:'ボール',rim:'リング',background:'背景'};
  const frameCanvas = document.createElement('canvas');
  const canvas = byId('trainingCanvas');
  const context = canvas.getContext('2d');
  const video = byId('video');
  const examples = new Map();
  const minimum = 6;
  let db, snapshot, corner, dragStart, rectangle, model;
  let working = true, storageFailed = false;

  function status(message) {
    byId('trainingStatus').textContent = message;
  }

  function storage() {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('shot-arc-training',1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('examples',{keyPath:'id'});
        request.result.createObjectStore('model');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function query(store, mode, action) {
    return new Promise((resolve,reject) => {
      const tx = db.transaction(store,mode);
      const request = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  }

  function frameKey(sample) {
    return `${sample.clipId}/${Math.round(sample.time*1000)}`;
  }

  function counts() {
    const totals = {ball:0,rim:0,background:0};
    const videos = new Set(), balls = new Set(), rims = new Set();
    for (const sample of examples.values()) {
      totals[sample.kind]++;
      if (sample.kind !== 'background') videos.add(sample.clipId);
      if (sample.kind === 'ball') balls.add(frameKey(sample));
      if (sample.kind === 'rim') rims.add(frameKey(sample));
    }
    const paired = [...balls].some(key => rims.has(key));
    return {...totals,videos:videos.size,paired};
  }

  function canTrain(totals) {
    return totals.ball >= minimum && totals.rim >= minimum && totals.videos >= 2 && (totals.background > 0 || totals.paired);
  }

  function refresh() {
    const blocked = working || window.ShotWorkspace?.isBusy();
    const totals = counts();
    byId('trainingCapture').disabled = blocked || !db || !window.ShotWorkspace?.getSelected() ||
      video.readyState < 2 || video.seeking;
    byId('trainingKind').disabled = blocked;
    byId('trainingSave').disabled = blocked || !snapshot || !rectangle || !db;
    byId('trainingRun').disabled = blocked || !db || !canTrain(totals);
    byId('trainingReset').hidden = !model;
    byId('trainingReset').disabled = blocked;
    byId('trainingCount').textContent = db ?
      `ボール ${totals.ball} 件 · リング ${totals.rim} 件 · 背景 ${totals.background} 件 · 動画 ${totals.videos} 本。学習には、2 本以上の動画からボールとリングを各 ${minimum} 件以上登録してください。背景を登録するか、少なくとも1フレームでボールとリングの両方を登録してください。` :
      (storageFailed ? 'このブラウザでは学習データを端末に保存できません。' : '学習用の端末保存を確認しています。');
  }

  function updateList() {
    const list = byId('trainingList');
    list.replaceChildren();
    const sorted = [...examples.values()].sort((a,b) => b.updated-a.updated);
    byId('trainingDetails').hidden = !sorted.length;
    for (const sample of sorted) {
      const row = document.createElement('li');
      row.textContent = `${labels[sample.kind]} · ${sample.name} · ${sample.time.toFixed(2)} 秒`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button';
      remove.textContent = '削除';
      remove.onclick = async () => {
        if (working || window.ShotWorkspace?.isBusy()) return;
        try {
          await query('examples','readwrite',store => store.delete(sample.id));
          examples.delete(sample.id);
          updateList();
          refresh();
          status('学習例を削除しました。モデルに反映するには、もう一度学習してください。');
        } catch {
          status('学習例を削除できませんでした。');
        }
      };
      row.append(remove);
      list.append(row);
    }
  }

  function draw(draft) {
    context.clearRect(0,0,canvas.width,canvas.height);
    context.drawImage(frameCanvas,0,0);
    const box = draft ?? rectangle;
    context.lineWidth = 2;
    context.strokeStyle = '#c9fa73';
    if (box) context.strokeRect(box.x,box.y,box.width,box.height);
    if (corner) {
      context.beginPath();
      context.arc(corner.x,corner.y,4,0,Math.PI*2);
      context.stroke();
    }
  }

  function boxFrom(start,end) {
    return {x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),
      width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)};
  }

  function pointFor(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x:Math.max(0,Math.min(canvas.width,(event.clientX-bounds.left)/bounds.width*canvas.width)),
      y:Math.max(0,Math.min(canvas.height,(event.clientY-bounds.top)/bounds.height*canvas.height))
    };
  }

  function selectBox(box) {
    if (box.width < 3 || box.height < 3) {
      status('対象が入るように、少し広く囲んでください。');
      return;
    }
    rectangle = box;
    status('');
  }

  canvas.onpointerdown = event => {
    if (!snapshot || working || window.ShotWorkspace?.isBusy()) return;
    dragStart = pointFor(event);
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = event => {
    if (!dragStart) return;
    const box = boxFrom(dragStart,pointFor(event));
    if (box.width > 3 || box.height > 3) draw(box);
  };
  canvas.onpointerup = event => {
    if (!dragStart) return;
    const end = pointFor(event);
    const drag = boxFrom(dragStart,end);
    if (drag.width > 4 || drag.height > 4) {
      corner = null;
      selectBox(drag);
    } else if (corner) {
      selectBox(boxFrom(corner,end));
      corner = null;
    } else {
      corner = end;
      rectangle = null;
    }
    dragStart = null;
    draw();
    refresh();
  };
  canvas.onpointercancel = () => { dragStart = null; draw(); };

  byId('trainingCapture').onclick = () => {
    const clip = window.ShotWorkspace?.getSelected();
    if (!clip || video.readyState < 2 || video.seeking) return;
    video.pause();
    const scale = Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
    frameCanvas.width = canvas.width = Math.round(video.videoWidth*scale);
    frameCanvas.height = canvas.height = Math.round(video.videoHeight*scale);
    frameCanvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    snapshot = {clipId:clip.id,name:clip.name,time:video.currentTime};
    rectangle = corner = dragStart = null;
    byId('trainingEditor').hidden = false;
    byId('trainingFrameLabel').textContent = `${clip.name} · ${snapshot.time.toFixed(2)} 秒`;
    draw();
    refresh();
  };

  byId('trainingKind').onchange = () => {
    rectangle = corner = dragStart = null;
    if (snapshot) draw();
    refresh();
  };

  byId('trainingSave').onclick = async () => {
    if (!snapshot || !rectangle || working || window.ShotWorkspace?.isBusy()) return;
    working = true;
    refresh();
    const kind = byId('trainingKind').value;
    try {
      const blob = await new Promise(resolve => frameCanvas.toBlob(resolve,'image/jpeg',.92));
      if (!blob) throw Error('capture');
      const id = `${frameKey(snapshot)}/${kind}`;
      const sample = {id,kind,...snapshot,...rectangle,blob,updated:Date.now()};
      await query('examples','readwrite',store => store.put(sample));
      examples.set(id,sample);
      rectangle = corner = null;
      draw();
      updateList();
      status(`${labels[kind]}の正解例を保存しました。`);
    } catch {
      status('正解例を保存できませんでした。ブラウザの空き容量を確認してください。');
    } finally {
      working = false;
      refresh();
    }
  };

  async function imageFor(blob) {
    const image = new Image();
    const address = URL.createObjectURL(blob);
    try {
      await new Promise((resolve,reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = address;
      });
      const frame = document.createElement('canvas');
      frame.width = image.naturalWidth;
      frame.height = image.naturalHeight;
      frame.getContext('2d').drawImage(image,0,0);
      return frame;
    } finally {
      URL.revokeObjectURL(address);
    }
  }

  function changeModel(next) {
    model?.dispose();
    model = next;
    window.dispatchEvent(new Event('shot-model-changed'));
  }

  byId('trainingRun').onclick = async () => {
    const totals = counts();
    if (!canTrain(totals) || working || window.ShotWorkspace?.isBusy()) return;
    let fresh;
    const inputs = [];
    working = true;
    video.pause();
    window.ShotWorkspace?.setTrainingBusy(true);
    refresh();
    try {
      status('学習用フレームを読み込み中…');
      const frames = new Map();
      for (const sample of examples.values()) {
        const key = frameKey(sample);
        if (!frames.has(key)) frames.set(key,await imageFor(sample.blob));
        const {blob, ...info} = sample;
        inputs.push({...info,image:frames.get(key)});
      }
      fresh = await ShotLearning.train(inputs,{
        onProgress: ({epoch,epochs}) => status(`モデルを学習中… ${epoch} / ${epochs}`)
      });
      status('学習したモデルを端末に保存中…');
      try {
        const data = await fresh.serialize();
        await query('model','readwrite',store => store.put({data},'active'));
        changeModel(fresh);
        fresh = null;
        status('学習が完了しました。動画で「学習モデルで検出」を試せます。');
      } catch {
        changeModel(fresh);
        fresh = null;
        status('学習は完了しましたが、端末に保存できませんでした。この画面を開いている間は使えます。');
      }
    } catch (error) {
      console.error('Shot model training failed',error);
      status('学習を完了できませんでした。ほかのアプリやタブを閉じて再試行してください。');
    } finally {
      fresh?.dispose();
      working = false;
      window.ShotWorkspace?.setTrainingBusy(false);
      refresh();
    }
  };

  byId('trainingReset').onclick = async () => {
    if (working || window.ShotWorkspace?.isBusy() ||
        !confirm('学習済みのモデルを端末から削除しますか？学習例は保存されます。')) return;
    working = true;
    window.ShotWorkspace?.setTrainingBusy(true);
    refresh();
    try {
      await query('model','readwrite',store => store.delete('active'));
      changeModel(null);
      status('学習済みモデルを削除しました。');
    } catch {
      status('モデルを削除できませんでした。');
    } finally {
      working = false;
      window.ShotWorkspace?.setTrainingBusy(false);
      refresh();
    }
  };

  for (const event of ['loadeddata','seeking','seeked','emptied']) video.addEventListener(event,refresh);
  window.addEventListener('shot-workspace-changed',refresh);

  (async () => {
    try {
      db = await storage();
      for (const example of await query('examples','readonly',store => store.getAll())) {
        examples.set(example.id,example);
      }
      updateList();
      const saved = await query('model','readonly',store => store.get('active'));
      if (saved) {
        changeModel(await ShotLearning.restore(saved.data));
        status('この端末に保存した学習済みモデルを利用できます。');
      }
    } catch (error) {
      storageFailed = !db;
      console.error('Shot training storage failed',error);
      status('学習データまたはモデルの読み込みに失敗しました。');
    } finally {
      working = false;
      refresh();
    }
  })();

  return {getModel:() => model ?? null};
})();
window.ShotTraining = ShotTraining;
