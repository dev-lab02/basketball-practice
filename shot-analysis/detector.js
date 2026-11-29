'use strict';

const ShotDetector = (() => {
  const MAX_CANDIDATES = 24;

  function pixelDelta(current, previous, index, shift) {
    return (Math.abs(current[index] - previous[index] - shift[0]) +
      Math.abs(current[index+1] - previous[index+1] - shift[1]) +
      Math.abs(current[index+2] - previous[index+2] - shift[2])) / 3;
  }

  function middle(values, quantile = .5) {
    values.sort((a,b) => a-b);
    return values[Math.floor((values.length-1)*quantile)];
  }

  function motionThreshold(current, previous, width, area) {
    const step = Math.max(5, Math.floor(Math.sqrt(area.width*area.height/240)));
    const samples = [];
    const channels = [[],[],[]];
    for (let y = area.top + Math.min(step>>1,area.height-1); y < area.top+area.height; y += step) {
      for (let x = area.left + Math.min(step>>1,area.width-1); x < area.left+area.width; x += step) {
        const i = 4*(y*width+x);
        samples.push(i);
        for (let c=0; c<3; c++) channels[c].push(current[i+c]-previous[i+c]);
      }
    }
    const shift = channels.map(values => middle(values));
    const noise = middle(samples.map(i => pixelDelta(current,previous,i,shift)),.75);
    return {shift, floor:Math.min(42,Math.max(13,noise*1.7+7))};
  }

  function localContrast(pixels, width, height, x, y, radius) {
    const center = 4*(y*width+x);
    const offset = Math.max(2,Math.round(radius*1.35));
    let contrast = 0, count = 0;
    for (const [dx,dy] of [[offset,0],[-offset,0],[0,offset],[0,-offset]]) {
      const px = x+dx, py = y+dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = 4*(py*width+px);
      contrast += (Math.abs(pixels[center]-pixels[i]) + Math.abs(pixels[center+1]-pixels[i+1]) +
        Math.abs(pixels[center+2]-pixels[i+2]))/3;
      count++;
    }
    return count ? contrast/count : 0;
  }

  function components(mask, queue, area, limit, visit) {
    const {width,height} = area;
    for (let start=0; start<mask.length; start++) {
      if (!mask[start]) continue;
      mask[start] = 0;
      queue[0] = start;
      let size=1, xSum=0, ySum=0, left=width, right=0, top=height, bottom=0;
      for (let j=0; j<size; j++) {
        const idx = queue[j], x = idx % width, y = Math.floor(idx/width);
        xSum += x;
        ySum += y;
        left = Math.min(left,x); right = Math.max(right,x);
        top = Math.min(top,y); bottom = Math.max(bottom,y);
        if (x && mask[idx-1]) { mask[idx-1]=0; queue[size++]=idx-1; }
        if (x+1<width && mask[idx+1]) { mask[idx+1]=0; queue[size++]=idx+1; }
        if (y && mask[idx-width]) { mask[idx-width]=0; queue[size++]=idx-width; }
        if (y+1<height && mask[idx+width]) { mask[idx+width]=0; queue[size++]=idx+width; }
      }
      const w = right-left+1, h = bottom-top+1;
      const ratio = Math.min(w,h)/Math.max(w,h);
      const fill = size/(w*h);
      // Thin outlines are common when a static court line shifts with the camera.
      if (size < 5 || w < 2 || h < 2 || Math.max(w,h) > limit || ratio < .34 || fill < .25) continue;
      visit({x:area.left+xSum/size,y:area.top+ySum/size,radius:(w+h)/4,
        shape:Math.min(1,ratio*.72+Math.min(fill/.72,1)*.28)},queue,size);
    }
  }

  function predictedComponents(current, width, area, centers, reference, motion, visit) {
    const separation = Math.max(2,Math.round(reference*.72));
    const reach = Math.max(5,Math.round(reference*2.25));
    const active = [];
    for (const center of centers.slice(0,5)) {
      if (active.some(p => Math.hypot(p.x-center.x,p.y-center.y)<separation)) continue;
      active.push(center);
      const cx = Math.round(center.x), cy = Math.round(center.y);
      const left = Math.max(area.left,cx-reach), top = Math.max(area.top,cy-reach);
      const right = Math.min(area.left+area.width-1,cx+reach);
      const bottom = Math.min(area.top+area.height-1,cy+reach);
      const w = right-left+1, h = bottom-top+1;
      if (w<3 || h<3) continue;
      const queue = new Int32Array(w*h), seen = new Uint8Array(w*h);
      const colors = [];
      // Color around a predicted position can differ from the release sample.
      // Segment in the current frame so nearby moving objects don't merge into one blob.
      for (const [dx,dy] of [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]]) {
        const x = cx+dx*separation, y = cy+dy*separation;
        if (x<left || x>right || y<top || y>bottom) continue;
        const index = 4*(y*width+x), start = (y-top)*w+x-left;
        const r = current[index], g = current[index+1], b = current[index+2];
        if (colors.some(c => Math.abs(c[0]-r)+Math.abs(c[1]-g)+Math.abs(c[2]-b)<29)) continue;
        colors.push([r,g,b]);
        seen.fill(0);
        queue[0] = start; seen[start] = 1;
        let size=1, sx=0, sy=0, minX=w, minY=h, maxX=0, maxY=0;
        const limit = Math.PI*reference*reference*3.5;
        function add(next) {
          if (seen[next]) return;
          seen[next] = 1;
          const pixel = 4*((top+Math.floor(next/w))*width+left+next%w);
          if (Math.abs(current[pixel]-r)+Math.abs(current[pixel+1]-g)+Math.abs(current[pixel+2]-b)<=64) {
            queue[size++] = next;
          }
        }
        for (let j=0; j<size && size<limit; j++) {
          const next = queue[j], px = next%w, py = Math.floor(next/w);
          sx += px;
          sy += py;
          minX=Math.min(minX,px); maxX=Math.max(maxX,px);
          minY=Math.min(minY,py); maxY=Math.max(maxY,py);
          if (px) add(next-1);
          if (px+1<w) add(next+1);
          if (py) add(next-w);
          if (py+1<h) add(next+w);
        }
        if (size < 5 || size>=limit || minX===0 || minY===0 || maxX===w-1 || maxY===h-1) continue;
        const bw=maxX-minX+1, bh=maxY-minY+1;
        const ratio=Math.min(bw,bh)/Math.max(bw,bh), fill=size/(bw*bh);
        if (bw<3 || bh<3 || ratio<.53 || fill<.38) continue;
        const p={x:left+sx/size,y:top+sy/size,radius:(bw+bh)/4,shape:ratio*.72+Math.min(fill/.72,1)*.28};
        let changes=0;
        for (let j=0; j<size; j++) {
          const next=queue[j];
          changes += motion[(top-area.top+Math.floor(next/w))*area.width+left-area.left+next%w];
        }
        if (changes/size>9) visit(p,changes/size,[r,g,b]);
      }
    }
  }

  function detect(current, previous, width, height, bounds, options) {
    const left = Math.max(0,Math.floor(bounds.left));
    const top = Math.max(0,Math.floor(bounds.top));
    const right = Math.min(width-1,Math.ceil(bounds.right));
    const bottom = Math.min(height-1,Math.ceil(bounds.bottom));
    if (right<left || bottom<top) return [];
    const area = {left,top,width:right-left+1,height:bottom-top+1};
    const count = area.width*area.height;
    const queue = new Int32Array(count);
    const colorMask = new Uint8Array(count);
    const movement = new Uint8Array(count);
    const motionMask = previous ? new Uint8Array(count) : null;
    const {color,radius,centers = []} = options;
    const reference = Math.max(2,radius);
    const motion = previous ? motionThreshold(current,previous,width,area) : null;
    for (let y=top; y<=bottom; y++) {
      for (let x=left; x<=right; x++) {
        const i = 4*(y*width+x), j = (y-top)*area.width+x-left;
        const r = current[i], g = current[i+1], b = current[i+2];
        const total = r+g+b || 1;
        const tone = Math.abs(r/total-color[0])+Math.abs(g/total-color[1]);
        colorMask[j] = total>60 && tone < .105;
        if (!motion) continue;
        movement[j] = Math.round(pixelDelta(current,previous,i,motion.shift));
        motionMask[j] = movement[j] >= motion.floor;
      }
    }
    const found = [];
    function score(candidate, meanMotion, colorDistance, contrast) {
      const nearest = centers.length ? Math.min(...centers.map(p => Math.hypot(p.x-candidate.x,p.y-candidate.y))) : 0;
      const rank = nearest/(reference+6)*.6 + Math.abs(Math.log(candidate.radius/reference))*1.45 +
        colorDistance*3 + (1-candidate.shape)*1.8 - Math.min(meanMotion/70,1)*.9 - Math.min(contrast/100,1)*.6;
      found.push({...candidate,colorDistance,motion:meanMotion,rank});
    }
    function add(candidate, pixels, size, byMotion) {
      if (candidate.radius < Math.max(1.25,reference*.31) || candidate.radius > reference*2.55) return;
      let red=0, green=0, total=0, changes=0;
      for (let j=0; j<size; j++) {
        const index = pixels[j];
        const i = 4*((top+Math.floor(index/area.width))*width+left+index%area.width);
        red += current[i];
        green += current[i+1];
        total += current[i]+current[i+1]+current[i+2];
        changes += movement[index];
      }
      const colorDistance = total ? Math.abs(red/total-color[0])+Math.abs(green/total-color[1]) : 1;
      const meanMotion = changes/size;
      const x = Math.round(candidate.x), y = Math.round(candidate.y);
      const contrast = localContrast(current,width,height,x,y,candidate.radius);
      if (byMotion) {
        const priorContrast = localContrast(previous,width,height,x,y,candidate.radius);
        // A difference mask shows both the entering object and its old footprint.
        // Keep color-independent candidates only when the current frame has an object edge.
        if (contrast < Math.max(10,motion.floor*.48) ||
            (priorContrast > contrast*1.85 && colorDistance > .12)) return;
      } else if (motion && meanMotion < motion.floor*.29) {
        return;
      }
      score(candidate,meanMotion,colorDistance,contrast);
    }
    components(colorMask,queue,area,reference*5.4,(p,pixels,size) => add(p,pixels,size,false));
    if (motionMask) {
      components(motionMask,queue,area,reference*5.4,(p,pixels,size) => add(p,pixels,size,true));
      predictedComponents(current,width,area,centers,reference,movement,(point,meanMotion,[r,g,b]) => {
        const total = r+g+b || 1;
        const distance = Math.abs(r/total-color[0])+Math.abs(g/total-color[1]);
        const contrast = localContrast(current,width,height,Math.round(point.x),Math.round(point.y),point.radius);
        if (contrast > 11 && point.radius >= Math.max(1.25,reference*.38)) {
          score(point,meanMotion,distance,contrast);
        }
      });
    }
    found.sort((a,b) => a.rank-b.rank);
    const kept = [];
    for (const {rank,...candidate} of found) {
      if (kept.some(p => Math.hypot(p.x-candidate.x,p.y-candidate.y) < Math.max(2,Math.min(p.radius,candidate.radius)*.65))) continue;
      kept.push(candidate);
      if (kept.length >= MAX_CANDIDATES) break;
    }
    return kept;
  }

  return {detect};
})();

if (typeof module !== 'undefined') module.exports = ShotDetector;
