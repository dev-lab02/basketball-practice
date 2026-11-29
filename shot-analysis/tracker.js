'use strict';
const ShotTracker = (() => {
  const maxPaths = 12;
  const maxGap = 14;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function predict(path, time, step, unit) {
    const points = path.points;
    const last = points.at(-1);
    const before = points.at(-2);
    if (!before) return {x:last.x,y:last.y,vx:0,vy:0};
    const elapsed = (time-last.t)/step;
    const previousElapsed = (last.t-before.t)/step;
    const vx = (last.x-before.x)/previousElapsed;
    const vy = (last.y-before.y)/previousElapsed;
    const third = points.at(-3);
    let ay = 0;
    if (third) {
      const earlierElapsed = (before.t-third.t)/step;
      const earlierVy = (before.y-third.y)/earlierElapsed;
      ay = clamp((vy-earlierVy)*2/(previousElapsed+earlierElapsed),0,unit*.16);
    }
    return {x:last.x+vx*elapsed,y:last.y+vy*elapsed+.5*ay*elapsed*(elapsed+previousElapsed),vx,vy};
  }

  function flightTrend(path, time, step, unit) {
    const points = path.points.slice(-10);
    if (points.length < 7) return null;
    const last = points.at(-1);
    const span = last.t-points[0].t;
    if (span < step*5) return null;
    const times = points.map(point => (point.t-last.t)/span);
    const average = values => values.reduce((sum,value) => sum+value,0)/values.length;
    const meanT = average(times);
    const meanTT = average(times.map(t => t*t));
    const meanX = average(points.map(point => point.x));
    const meanY = average(points.map(point => point.y));
    let tt = 0, tq = 0, qq = 0, tx = 0, ty = 0, qy = 0;
    points.forEach((point,index) => {
      const t = times[index]-meanT, q = times[index]**2-meanTT;
      tt += t*t; tq += t*q; qq += q*q;
      tx += t*(point.x-meanX); ty += t*(point.y-meanY); qy += q*(point.y-meanY);
    });
    const determinant = tt*qq-tq*tq;
    if (determinant < .001) return null;
    const vx = tx/tt;
    const vy = (qq*ty-tq*qy)/determinant;
    const curve = (tt*qy-tq*ty)/determinant;
    const position = t => ({
      x:meanX+vx*(t-meanT),
      y:meanY+vy*(t-meanT)+curve*(t*t-meanTT)
    });
    const error = Math.sqrt(average(points.map((point,index) => {
      const prediction = position(times[index]);
      return (point.x-prediction.x)**2+(point.y-prediction.y)**2;
    })));
    const elapsed = (time-last.t)/span;
    const acceleration = curve*(step/span)**2;
    if (error > unit*.48 || acceleration < -unit*.08 || acceleration > unit*.20) return null;
    return {...position(elapsed),error};
  }

  function create(seed, {radius,frameWidth,step}) {
    const unit = Math.max(radius,frameWidth*.004);
    const seedPath = {points:[seed], radius:unit, score:0, vx:0, vy:0, gap:0, stationary:0};
    let active = [seedPath];
    let completed = [];
    let count = 0;

    function retain(paths, limit) {
      const selected = [];
      for (const path of paths.sort((a,b) => b.score-a.score)) {
        const last = path.points.at(-1);
        const duplicate = selected.some(other => {
          const point = other.points.at(-1);
          return Math.abs(last.t-point.t) < step*.5 &&
            Math.hypot(last.x-point.x,last.y-point.y) < unit*.75 &&
            Math.hypot(path.vx-other.vx,path.vy-other.vy) < unit*.5;
        });
        if (duplicate) continue;
        selected.push(path);
        if (selected.length === limit) break;
      }
      return selected;
    }

    function predictions(time) {
      return active.map(path => {
        const {x,y} = flightTrend(path,time,step,unit) ?? predict(path,time,step,unit);
        return {x,y};
      });
    }

    function advance(time, candidates) {
      const anchor = candidates.find(candidate => candidate.anchor);
      if (anchor) {
        if (time <= seed.t) return;
        const strongest = retain([...active,...completed],maxPaths*3);
        const bridged = strongest.filter(path => path.points.at(-1).t < time).map(path => {
          const last = path.points.at(-1);
          const elapsed = (time-last.t)/step;
          const prediction = predict(path,time,step,unit);
          const error = Math.hypot(anchor.x-prediction.x,anchor.y-prediction.y);
          const gate = Math.max(unit*3,frameWidth*.035)*Math.sqrt(elapsed);
          if (path.points.length === 1 || error > gate) return null;
          return {...path,points:[...path.points,{x:anchor.x,y:anchor.y,t:time}],
            score:path.score-3*(error/gate)**2-elapsed*.3,
            vx:(anchor.x-last.x)/elapsed,vy:(anchor.y-last.y)/elapsed,gap:0,stationary:0};
        }).filter(Boolean);
        // Two confirmed points still give the search a direction after an occlusion.
        const elapsed = (time-seed.t)/step;
        bridged.push({...seedPath,points:[seed,{x:anchor.x,y:anchor.y,t:time}],
          vx:(anchor.x-seed.x)/elapsed,vy:(anchor.y-seed.y)/elapsed});
        active = retain(bridged,maxPaths);
        completed = active.filter(path => path.points.length >= 3);
        count = Math.max(...active.map(path => path.points.length));
        return;
      }
      if (!active.length) return;
      const next = [];
      for (const path of active) {
        const last = path.points.at(-1);
        if (time <= last.t) continue;
        const frames = (time-last.t)/step;
        const trend = flightTrend(path,time,step,unit);
        const prediction = trend ?? predict(path,time,step,unit);
        for (const candidate of candidates) {
          const displacement = Math.hypot(candidate.x-last.x,candidate.y-last.y);
          if (displacement > Math.max(unit*4,frameWidth*.09)*frames) continue;
          const error = Math.hypot(candidate.x-prediction.x,candidate.y-prediction.y);
          const gate = path.points.length < 2 ?
            Math.max(frameWidth*.1,unit*5)*Math.sqrt(frames) :
            Math.max(unit*1.3,frameWidth*.014)*Math.sqrt(frames)+unit*.12*frames**2;
          if (error > gate) continue;
          const radiusRatio = candidate.radius/path.radius;
          if (radiusRatio < .34 || radiusRatio > 2.9) continue;
          const motion = clamp(candidate.motion/36,0,1);
          const color = clamp(candidate.colorDistance,0,1);
          if (color > .28 && motion < .45) continue;
          const stationary = displacement/frames < unit*.14 ? path.stationary+1 : 0;
          if (stationary >= (motion < .35 ? 3 : 5)) continue;
          const vx = (candidate.x-last.x)/frames;
          const vy = (candidate.y-last.y)/frames;
          const appearance = motion*1.45+(candidate.shape-.55)*.65
            - Math.min(1,color*2.3)-Math.abs(Math.log(radiusRatio))*.45;
          const trendScale = Math.max(unit*.46,(trend?.error ?? 0)*2)+unit*.035*frames**2;
          const trendCost = trend ? Math.min(7,(error/trendScale)**2) : 0;
          const score = path.score + 1.7 + appearance - 2.65*(error/gate)**2 - trendCost - stationary*.9;
          next.push({
            points:[...path.points,{x:candidate.x,y:candidate.y,t:time}],
            radius:path.points.length === 1 ? candidate.radius : path.radius*.82+candidate.radius*.18,
            score,vx,vy,gap:0,stationary
          });
        }
        if (path.gap < (trend ? maxGap : 8)) next.push({...path,score:path.score-.7,gap:path.gap+1});
      }

      // Keep high quality endpoints even if the ball leaves the frame or hits the rim.
      const endpoints = next.filter(path => path.gap === 0 && path.points.length >= 3);
      completed = retain([...completed,...retain(endpoints,maxPaths)],maxPaths*4);
      active = retain(next,maxPaths);
      count = Math.max(count,...next.map(path => path.points.length));
    }

    function result(rim, width, measure) {
      if (!completed.length) return {result:null,count};
      const ordered = retain([...completed,...active.filter(path => path.points.length >= 3)],maxPaths*4);
      // Compare measured arcs near the best-supported tracks. Retaining earlier endpoints
      // lets the fit end before a bounce instead of forcing a parabola through it.
      let chosen = null;
      let chosenScore = -Infinity;
      const bestTrackScore = ordered[0].score;
      for (const path of ordered) {
        if (chosen && path.score < bestTrackScore-Math.max(12,bestTrackScore*.32)) break;
        const ringY = (rim[0]?.y+rim[1]?.y)/2;
        const ringWidth = Math.abs(rim[1]?.x-rim[0]?.x);
        let aboveRing = false;
        const crossing = path.points.findIndex(point => {
          if (point.y < ringY-ringWidth*.4) aboveRing = true;
          return aboveRing && point.y > ringY+ringWidth*.38;
        });
        const points = crossing >= 6 ? path.points.slice(0,crossing+1) : path.points;
        const measured = measure(points,rim,width,path.radius);
        if (!measured) continue;
        const fitBonus = measured.partial ? 0 : (measured.angle == null ? 3 : 7);
        const fitPenalty = measured.partial ? 0 :
          (measured.rejected || 0)*1.25+(measured.error || 0)/Math.max(2,unit*.22);
        const score = path.score+fitBonus-fitPenalty;
        if (score <= chosenScore) continue;
        chosen = measured;
        chosenScore = score;
      }
      return {result:chosen,count};
    }

    return {predictions,advance,result};
  }

  return {create};
})();
if (typeof module !== 'undefined') module.exports = ShotTracker;
