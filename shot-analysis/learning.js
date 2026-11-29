'use strict';

const ShotLearning = (() => {
  const classes = ['background', 'ball', 'rim'];
  const field = 25, stride = 4, context = 1.46, version = 1;

  function tensorflow() {
    if (globalThis.tf) return globalThis.tf;
    if (typeof module !== 'undefined') return require('./vendor/tf.min.js');
    throw new Error('TensorFlow.js を読み込めませんでした。');
  }

  function readPixels(image) {
    const width = image.videoWidth || image.naturalWidth || image.width;
    const height = image.videoHeight || image.naturalHeight || image.height;
    if (!width || !height) throw new Error('フレームを読み込めませんでした。');
    if (image.data && image.data.length >= width*height*4) return image;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,width,height);
    return ctx.getImageData(0,0,width,height);
  }

  // Sample the same linear RGB values in training and in every inference scale.
  function sample(image, left, top, pixelSize, cols, rows, output, offset = 0, options = {}) {
    const {data,width,height} = image;
    const {flip = false, gain = 1, bias = 0} = options;
    const x1 = new Int32Array(cols), x2 = new Int32Array(cols), fx = new Float32Array(cols);
    for (let x=0; x<cols; x++) {
      const raw = left + ((flip ? cols-x-1 : x)+.5)*pixelSize-.5;
      const source = Math.max(0,Math.min(width-1,raw));
      x1[x] = Math.floor(source)*4;
      x2[x] = Math.min(x1[x]+4,(width-1)*4);
      fx[x] = source-Math.floor(source);
    }
    for (let y=0; y<rows; y++) {
      const raw = top+(y+.5)*pixelSize-.5;
      const source = Math.max(0,Math.min(height-1,raw));
      const yBase = Math.floor(source);
      const a = 4*yBase*width, b = 4*Math.min(yBase+1,height-1)*width;
      const fy = source-yBase;
      for (let x=0; x<cols; x++) {
        for (let c=0; c<3; c++) {
          const upper = data[a+x1[x]+c]*(1-fx[x])+data[a+x2[x]+c]*fx[x];
          const lower = data[b+x1[x]+c]*(1-fx[x])+data[b+x2[x]+c]*fx[x];
          output[offset++] = ((upper*(1-fy)+lower*fy)/127.5-1)*gain+bias;
        }
      }
    }
  }

  function median(values) {
    return [...values].sort((a,b) => a-b)[Math.floor(values.length/2)];
  }

  function patchPriority(image, x, y, side, color) {
    const {data,width} = image;
    let closeness = 0, contrast = 0;
    for (let row=-2; row<=2; row++) {
      let previous;
      for (let col=-2; col<=2; col++) {
        const sx = Math.round(x+col*side*.18), sy = Math.round(y+row*side*.18);
        const i = 4*(sy*width+sx);
        const total = data[i]+data[i+1]+data[i+2] || 1;
        const distance = Math.abs(data[i]/total-color[0])+Math.abs(data[i+1]/total-color[1]);
        closeness += Math.max(0,1-distance*4);
        if (previous !== undefined) contrast += Math.abs(total-previous)/255;
        previous = total;
      }
    }
    return closeness/25+Math.min(contrast/16,1);
  }

  function automaticBackground(scenes) {
    const patches = [];
    for (const [image, boxes] of scenes) {
      if (!boxes.some(box => box.kind === 1) || !boxes.some(box => box.kind === 2)) continue;
      for (const object of boxes) {
        const side = context*Math.max(object.width,object.height);
        const border = Math.ceil(side*.63);
        const sx = Math.round(object.left+object.width/2), sy = Math.round(object.top+object.height/2);
        const i = 4*(sy*image.width+sx), pixels = image.data;
        const total = pixels[i]+pixels[i+1]+pixels[i+2] || 1;
        const color = [pixels[i]/total,pixels[i+1]/total];
        const step = Math.max(14, Math.round(side*.58));
        // Stratify by vertical band so court lines and floor appear in training.
        const regions = [[],[],[]];
        for (let y=border; y<image.height-border; y+=step) {
          for (let x=border; x<image.width-border; x+=step) {
            if (boxes.some(box => x+border>box.left && x-border<box.left+box.width &&
              y+border>box.top && y-border<box.top+box.height)) continue;
            const region = Math.min(2,Math.floor(3*y/image.height));
            regions[region].push({x,y,score:patchPriority(image,x,y,side,color)});
          }
        }
        for (const region of regions) {
          region.sort((a,b) => b.score-a.score);
          if (!region.length) continue;
          const best = region[0];
          const next = region.find(p => Math.hypot(p.x-best.x,p.y-best.y)>side*2);
          for (const p of next ? [best,next] : [best]) patches.push({image,x:p.x,y:p.y,side});
        }
      }
    }
    return patches;
  }

  function dataset(records) {
    const loaded = new Map(), scenes = new Map();
    const buckets = classes.map(() => []);
    for (const record of records) {
      const kind = classes.indexOf(record.kind);
      if (kind < 0) throw new Error('学習データの種類を確認してください。');
      if (!loaded.has(record.image)) loaded.set(record.image,readPixels(record.image));
      const image = loaded.get(record.image);
      const left = Math.max(0,Math.min(image.width-1,record.x ?? 0));
      const top = Math.max(0,Math.min(image.height-1,record.y ?? 0));
      const width = Math.max(1,Math.min(image.width-left,record.width ?? image.width));
      const height = Math.max(1,Math.min(image.height-top,record.height ?? image.height));
      if (!Number.isFinite(left+top+width+height) || Math.min(width,height)<3) {
        throw new Error('ボール・リング・背景の範囲を確認してください。');
      }
      const box = {image,left,top,width,height,kind};
      buckets[kind].push(box);
      if (kind) {
        if (!scenes.has(image)) scenes.set(image,[]);
        scenes.get(image).push(box);
      }
    }
    if (!buckets[1].length || !buckets[2].length) {
      throw new Error('ボールとリングをそれぞれ指定してください。');
    }
    const automatic = automaticBackground(scenes);
    if (!buckets[0].length && !automatic.length) {
      throw new Error('背景を指定するか、同じフレームにボールとリングの両方を指定してください。');
    }
    const shapes = {};
    for (let kind=1; kind<classes.length; kind++) {
      const bucket = buckets[kind];
      shapes[classes[kind]] = {
        width: median(bucket.map(box => box.width/(context*Math.max(box.width,box.height)))),
        height: median(bucket.map(box => box.height/(context*Math.max(box.width,box.height)))),
        window: median(bucket.map(box => context*Math.max(box.width,box.height)/Math.max(box.image.width,box.image.height)))
      };
    }
    return {buckets,shapes,automatic};
  }

  function augment(buckets, automatic) {
    const perKind = Math.max(36,Math.min(108,Math.max(...buckets.map(b=>b.length))*10));
    const examples = perKind*classes.length;
    const values = new Float32Array(examples*field*field*3);
    const labels = new Float32Array(examples*classes.length);
    let randomState = 14641;
    const random = () => {
      randomState = (Math.imul(1664525,randomState)+1013904223)>>>0;
      return randomState/4294967296;
    };
    const patchSizes = buckets.slice(1).flatMap(bucket => bucket.map(box =>
      context*Math.max(box.width,box.height)/Math.max(box.image.width,box.image.height)));
    for (let i=0; i<perKind; i++) {
      for (let kind=0; kind<classes.length; kind++) {
        const bucket = buckets[kind];
        const index = i*classes.length+kind;
        labels[index*classes.length+kind] = 1;
        if (kind === 0 && automatic.length && (!bucket.length || i%4!==0)) {
          const {image,x,y,side} = automatic[Math.floor(random()*automatic.length)];
          const step = side*(.92+random()*.19)/field;
          sample(image,x-step*field/2,y-step*field/2,step,field,field,values,index*field*field*3,
            {flip:random()<.5,gain:.89+random()*.22,bias:(random()-.5)*.18});
          continue;
        }
        const record = bucket[(kind === 0 && automatic.length ? i/4 : i)%bucket.length];
        const {image,left,top,width,height} = record;
        const jitter = i >= bucket.length;
        let side = context*Math.max(width,height), x = left+width/2, y = top+height/2;
        if (kind === 0) {
          const ratio = patchSizes[i%patchSizes.length];
          side = Math.min(width,height,ratio*Math.max(image.width,image.height));
          if (jitter) side *= .81+random()*.32;
          x = left+side/2+Math.max(0,width-side)*(jitter ? random() : .5);
          y = top+side/2+Math.max(0,height-side)*(jitter ? random() : .5);
        } else if (jitter) {
          x += (random()-.5)*side*.14;
          y += (random()-.5)*side*.14;
          side *= .84+.32*random();
        }
        sample(image,x-side/2,y-side/2,side/field,field,field,values,index*field*field*3,
          jitter ? {flip:random()<.5,gain:.79+random()*.42,bias:(random()-.5)*.38} : {});
      }
    }
    return {values,labels,examples};
  }

  function build(tf) {
    const model = tf.sequential();
    model.add(tf.layers.conv2d({inputShape:[null,null,3],filters:8,kernelSize:5,strides:2,activation:'relu',
      kernelInitializer:tf.initializers.glorotUniform({seed:17})}));
    model.add(tf.layers.conv2d({filters:12,kernelSize:3,strides:2,activation:'relu',
      kernelInitializer:tf.initializers.glorotUniform({seed:29})}));
    model.add(tf.layers.conv2d({filters:16,kernelSize:3,activation:'relu',
      kernelInitializer:tf.initializers.glorotUniform({seed:41})}));
    model.add(tf.layers.conv2d({filters:classes.length,kernelSize:3,activation:'softmax',
      kernelInitializer:tf.initializers.glorotUniform({seed:53})}));
    model.compile({optimizer:tf.train.adam(.003),loss:'categoricalCrossentropy'});
    return model;
  }

  function searchBounds(image,bounds) {
    const left = Math.max(0,Math.min(image.width-1,bounds?.left ?? 0));
    const top = Math.max(0,Math.min(image.height-1,bounds?.top ?? 0));
    const right = Math.min(image.width-1,bounds?.right ?? image.width-1);
    const bottom = Math.min(image.height-1,bounds?.bottom ?? image.height-1);
    return {left,top,right,bottom};
  }

  function detector(tf,model,shapes) {
    async function predict(source, {kind, bounds, size, limit = 5, minScore = .55} = {}) {
      const image = readPixels(source);
      const area = searchBounds(image,bounds);
      if (area.left>area.right || area.top>area.bottom) return [];
      const kinds = kind ? [kind] : classes.slice(1);
      const candidates = [];
      for (const label of kinds) {
        const shape = shapes[label];
        if (!shape) continue;
        const base = shape.window*Math.max(image.width,image.height);
        const windows = Array.isArray(size) ? size : size ? [size] : [base*.8,base,base*1.24];
        for (const requested of windows.slice(0,4)) {
          if (!(requested>0)) continue;
          // Keep the work bounded for very small objects in a full-frame search.
          const areaWidth = area.right-area.left+1, areaHeight = area.bottom-area.top+1;
          const span = Math.max(8,requested,field*Math.sqrt(areaWidth*areaHeight/210000),
            field*Math.max(areaWidth,areaHeight)/650);
          const pixelSize = span/field;
          const scanStep = stride*pixelSize;
          const half = span/2;
          const starts = {
            x:area.left+((area.right-area.left)%scanStep)/2,
            y:area.top+((area.bottom-area.top)%scanStep)/2
          };
          const cols = field+stride*Math.floor((area.right-starts.x)/scanStep);
          const rows = field+stride*Math.floor((area.bottom-starts.y)/scanStep);
          const values = new Float32Array(cols*rows*3);
          sample(image,starts.x-half,starts.y-half,pixelSize,cols,rows,values);
          const prediction = tf.tidy(() => model.predict(tf.tensor4d(values,[1,rows,cols,3])));
          try {
            const scores = await prediction.data();
            const [,h,w] = prediction.shape;
            const classIndex = classes.indexOf(label);
            for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
              const score = scores[(y*w+x)*classes.length+classIndex];
              if (score < minScore) continue;
              candidates.push({kind:label,x:starts.x+x*scanStep,y:starts.y+y*scanStep,
                width:shape.width*span,height:shape.height*span,radius:span*Math.max(shape.width,shape.height)/2,score});
            }
          } finally {
            prediction.dispose();
          }
        }
      }
      candidates.sort((a,b) => b.score-a.score);
      const found = [];
      for (const item of candidates) {
        if (found.length >= limit) break;
        if (found.some(p => p.kind === item.kind && Math.hypot(p.x-item.x,p.y-item.y) <
          Math.min(item.radius,p.radius)*.95)) continue;
        found.push(item);
      }
      return found;
    }

    async function serialize() {
      let data;
      await model.save(tf.io.withSaveHandler(async artifacts => {
        data = {version,shapes,artifacts};
        return {modelArtifactsInfo:tf.io.getModelArtifactsInfoForJSON(artifacts)};
      }));
      return data;
    }

    function dispose() {
      model.optimizer?.dispose();
      model.dispose();
    }

    return {predict,serialize,dispose,shapes};
  }

  async function train(records, {epochs = 16, onProgress} = {}) {
    const tf = tensorflow();
    await tf.ready();
    const {buckets,shapes,automatic} = dataset(records);
    const {values,labels,examples} = augment(buckets,automatic);
    const x = tf.tensor4d(values,[examples,field,field,3]);
    const y = tf.tensor4d(labels,[examples,1,1,classes.length]);
    const model = build(tf);
    try {
      await model.fit(x,y,{epochs,batchSize:12,shuffle:false,yieldEvery:'batch',callbacks:{
        onEpochEnd(epoch, logs) { return onProgress?.({epoch:epoch+1,epochs,loss:logs.loss}); }
      }});
      return detector(tf,model,shapes);
    } catch (error) {
      model.optimizer?.dispose();
      model.dispose();
      throw error;
    } finally {
      x.dispose();
      y.dispose();
    }
  }

  async function restore(data) {
    if (data?.version !== version || !data.artifacts || !data.shapes) throw new Error('保存したモデルの形式を確認してください。');
    const tf = tensorflow();
    await tf.ready();
    const model = await tf.loadLayersModel(tf.io.fromMemory(data.artifacts));
    return detector(tf,model,data.shapes);
  }

  return {train,restore};
})();

if (typeof module !== 'undefined') module.exports = ShotLearning;
