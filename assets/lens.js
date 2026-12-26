/* A small, local refraction pass over the icon paths. No image downloads or WebGL required. */
(() => {
  'use strict';
  const dock = document.querySelector('.dock');
  if (!dock || document.documentElement.dataset.still) return;
  const rail = dock.querySelector('.dock-track'), lens = dock.querySelector('.lens');
  const canvas = lens.querySelector('canvas'), ctx = canvas.getContext('2d');
  const buttons = Array.from(rail.querySelectorAll('a'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const dialog = document.querySelector('.search-dialog');
  const reading = !!document.querySelector('.post-content');
  const sections = ['main','collections','about'].map(key => document.getElementById(key));
  const source = document.createElement('canvas'), off = source.getContext('2d',{willReadFrequently:true});
  const clamp = (x,min,max) => Math.min(max, Math.max(min,x));
  let glass=false, previewing=false;
  let expansion=0, scrollAnchor=window.scrollY;
  let current = 0, target = 0, x = 0, v = 0, lift = 0, stretch = 0, last = 0, task = 0;
  let held = false, drag = false, pid = null, start = 0, origin = 0, left = 0, ratio = 1, lastMove = 0, dx = 0;
  let step = 0, rx = 0, ry = 0, pixels, map, frame, light, suppress = 0, intended = null;
  const s = 4, pad = 64;
  const centers = i => (i+.5)*step;
  const nearest = n => clamp(Math.floor(n / step),0,buttons.length-1);
  function prepare(){
    if(glass && pid!==null)cancelGesture();
    bounds=null;
    glass=document.documentElement.dataset.look==='strip';
    previewing=false;
    lift=stretch=expansion=dx=0;
    if(reading&&!glass)dock.removeAttribute('data-reading');
    rail.style.removeProperty('--cap');
    lens.style.removeProperty('--lift');
    step = rail.clientWidth/buttons.length;
    if (!step) return;
    x = target = centers(current); v = 0;
    rx = lens.offsetWidth/2; ry = lens.offsetHeight/2;
    light = document.documentElement.dataset.theme === 'light';
    if (ctx && off && typeof Path2D === 'function') {
      // Rasterize once at high resolution. Only the small lens is redrawn as it moves.
      const res = Math.min(2.25,Math.max(glass?2:1.75,devicePixelRatio||1));
      source.width = Math.round((rail.clientWidth+2*pad)*s);source.height=rail.clientHeight*s;
      off.scale(s,s);
      off.strokeStyle='#fff';off.lineCap='round';off.lineJoin='round';off.lineWidth=1.9;
      buttons.forEach((btn,i) => {
        off.save();off.translate(pad+centers(i)-12,rail.clientHeight/2-12);
        // Only the part of the icon seen through the glass uses a solid glyph.
        const icon=new Path2D(btn.querySelector('path').getAttribute('d'));
        if(glass && btn.dataset.dest!=='search'){
          off.fillStyle='#fff';off.fill(icon);off.lineWidth=1.25;
        }else if(glass)off.lineWidth=3.15;
        off.stroke(icon);off.restore();
      });
      pixels = off.getImageData(0,0,source.width,source.height).data;
      const width = Math.round(2*rx*res), height = Math.round(2*ry*res);
      canvas.width=width;canvas.height=height;frame=ctx.createImageData(width,height);
      map=[];
      for(let j=0;j<height;j++) for(let i=0;i<width;i++){
        const u=(i+.5)*2/width-1, w=(j+.5)*2/height-1;
        if(glass){
          // Distance from the capsule's central segment keeps the ends curved
          // while the upper and lower edges refract along a straight line.
          const px=u*rx,py=w*ry,axis=clamp(px,ry-rx,rx-ry);
          const nx=(px-axis)/ry,ny=w,r=Math.hypot(nx,ny);
          if(r>1)continue;
          const rim=clamp((r-.54)/.46,0,1), band=Math.sin(rim*Math.PI);
          // Bend rays back just before the lip, separating their colour at the fold.
          const bend=ry*(.12*rim+.25*band*band);
          // Dispersion only at the outer 4px of each end, never across the face.
          const edge=clamp(1-(1-r)*ry/4,0,1);
          const split=.54*edge*edge*(3-2*edge)*Math.abs(nx);
          map.push((j*width+i)*4,(px*.89+nx*bend)*s,(py*.89+ny*bend)*s,nx*split*s,ny*split*s);
          continue;
        }
        const d=Math.hypot(u,w);
        if(d>1)continue;
        // The central region magnifies. The curved bevel first compresses and then
        // folds the texture back. Separate ray offsets create the spectral edge.
        const edge = clamp((d-.6)/.4,0,1), wave=Math.sin(edge*Math.PI);
        const scale = .847 + .22*edge + .225*wave*wave - .15*edge**5;
        const split = .07+.68*wave*wave+.49*edge;
        map.push((j*width+i)*4, u*rx*s*scale,w*ry*s*scale,split*u*s,split*w*s);
      }
      map=Float32Array.from(map);
      dock.classList.add('refracting');
    }
    paint();
  }
  function refract(sx,sy){
    if (!map) return;
    const data=frame.data, w=source.width, h=source.height;
    const px=s*(pad+x),py=h/2;
    const aberration=glass?1:1+lift*.75+stretch*1.8;
    if(glass){
      // The centre stays optically clear. Increase magnification with pressure.
      const focus=1-.112*lift-.185*stretch;
      sx*=focus;sy*=focus;
    }
    for (let i=0; i<map.length; i+=5) {
      const idx=map[i],a=px+map[i+1]*sx, b=py+map[i+2]*sy;
      const ux=map[i+3]*aberration,uy=map[i+4]*aberration;
      const red=pixels[4*((((b-uy)|0)*w)+((a-ux)|0))+3]||0;
      const mid=pixels[4*(((b|0)*w)+(a|0))+3]||0;
      const blue=pixels[4*((((b+uy)|0)*w)+((a+ux)|0))+3]||0;
      const alpha=Math.max(red,mid,blue);
      data[idx+3]=alpha;
      if(!alpha)continue;
      if(glass){
        const r=red/alpha,g=mid/alpha,b=blue/alpha;
        const ink=light?26:250, tint=light?100:-100;
        data[idx]=ink+tint*(1-r);
        data[idx+1]=ink+tint*.76*(1-g);
        data[idx+2]=ink+tint*(1-b);
      }else if(light){
        data[idx]=36+187*(1-blue/alpha);
        data[idx+1]=46+110*(1-mid/alpha);
        data[idx+2]=97+158*(1-red/alpha);
      }else{
        data[idx]=65+190*red/alpha;
        data[idx+1]=100+155*mid/alpha;
        data[idx+2]=151+104*blue/alpha;
      }
    }
    ctx.putImageData(frame,0,0);
  }
  function paint(){
    const room=clamp(Math.min(x,step*4-x)/step-.5,0,1);
    const sx=glass ? .866+.134*lift+stretch*(.52+.38*room) : 1+(lift*.062+stretch)*(.26+.74*room);
    const sy=glass ? .812+.188*lift-stretch*.35 : 1;
    const pan=x/(step*4)-.5;
    lens.style.transform='translate3d('+(x-rx)+'px,-50%,0) scale('+sx+','+sy+')';
    if(glass){
      lens.style.setProperty('--lift',lift.toFixed(3));
      lens.style.setProperty('--glint',(45+pan*44+dx*3.5).toFixed(1)+'%');
      rail.style.setProperty('--cap',ry*sx+'px');
    }
    rail.style.setProperty('--lx',x+'px');
    rail.style.setProperty('--rx',rx*sx+'px');rail.style.setProperty('--ry',ry*sy+'px');
    lens.style.setProperty('--shine',(pan*115+dx*5+9)+'deg');
    lens.style.setProperty('--power',String(.76+lift*.24));
    refract(sx,sy);
  }
  function tick(now) {
    task=0;
    const dt=clamp((now-last)/1000,.001,.034);last=now;
    const raised=Number(held||previewing);
    if(reduced.matches){x=target;lift=glass?raised:0;stretch=expansion=0;v=0;dx=0}
    else {
      if(drag){x=target;v=0}
      else {
        // Substeps keep spring behaviour consistent between 60 and 120 Hz.
        for(let t=dt;t>0;t-=1/180){
          const h=Math.min(t,1/180);
          v+=(glass&&previewing?(target-x)*2200-v*80:(target-x)*840-v*45)*h; x+=v*h;
        }
      }
      lift+=(raised-lift)*(1-Math.exp(-dt*(glass&&!raised?15:22)));
      if(glass){
        // Spring only the silhouette. A dragged lens stays centred on the finger.
        const pull=Math.min(.19,Math.abs(dx)*.066+Math.abs(v)*.000071);
        for(let t=dt;t>0;t-=1/180){
          const h=Math.min(t,1/180);
          expansion+=((pull-stretch)*1480-expansion*44)*h;
          stretch+=expansion*h;
        }
        dx*=Math.exp(-dt*17);
      }else{
        dx*=Math.exp(-dt*12);
        stretch+=(Math.min(.18,Math.abs(dx)*.042+Math.abs(v)*.000048)-stretch)*(1-Math.exp(-dt*31));
      }
    }
    const settled = Math.abs(v)<.2&&Math.abs(x-target)<.04&&Math.abs(lift-raised)<.002&&Math.abs(dx)<.002&&Math.abs(stretch)<.001&&Math.abs(expansion)<.04;
    if(settled){x=target;v=0;stretch=expansion=0;lift=raised}
    paint();
    if(!reduced.matches&&!settled) wake();
  }
  function wake(){if(!task)task=requestAnimationFrame(tick)}
  function set(i){
    current = i;if(!previewing)target=centers(i);
    buttons.forEach((a,j)=>{if(i===j)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current')});
    wake();
  }
  function sync(){
    if(pid!==null)return;
    if(glass&&reading){
      const y=Math.max(0,window.scrollY), delta=y-scrollAnchor;
      if(y<88||Math.abs(delta)>=12){
        if(!previewing&&!dialog?.open){
          dock.toggleAttribute('data-reading',y>112 && delta>0 && !dock.matches(':focus-within'));
        }
        scrollAnchor=y;
      }
    }
    let next=sections[1]?0:1;
    if (dialog?.open) next=2;
    else if (sections[2] && window.scrollY>1 && sections[2].getBoundingClientRect().bottom<=innerHeight+4) next=3;
    else if (sections[1] && window.scrollY>4 && sections[1].getBoundingClientRect().top<innerHeight*.52) next=1;
    if (intended!==null && intended!==next) return;
    intended=null;
    if (next!==current) set(next);
  }
  let syncFrame=0,unlock;
  function queueSync(){
    if(!syncFrame)syncFrame=requestAnimationFrame(()=>{syncFrame=0;sync()});
  }
  function select(i){
    previewing=false;
    set(i);
    intended=i;
    clearTimeout(unlock);
    unlock=setTimeout(()=>{intended=null;sync()},1100);
  }
  // D: the preview follows a pointer, while current and aria-current describe
  // the actual page. Only a tap/release or a real link click commits a choice.
  let bounds, direct=false;
  const modified=e=>e.ctrlKey||e.metaKey||e.shiftKey||e.altKey;
  function measure(){
    bounds=rail.getBoundingClientRect();
    ratio=rail.clientWidth/bounds.width;
  }
  function follow(e){
    const point=(e.clientX-bounds.left)*ratio;
    const next=clamp(point,rx,step*buttons.length-rx);
    dx=previewing?clamp((next-target)/Math.max(4,e.timeStamp-lastMove),-4,4):0;
    lastMove=e.timeStamp;target=next;previewing=true;
    wake();
  }
  function restore(){
    if(!glass)return;
    pid=null;previewing=held=drag=direct=false;bounds=null;
    target=centers(current);
    wake();queueSync();
  }
  function cancelGesture(){
    if(!glass)return;
    if(pid!==null)suppress=performance.now()+480;
    restore();
  }
  dock.addEventListener('pointerenter',e=>{
    if(!glass||!e.isPrimary||e.pointerType!=='mouse'||e.buttons||pid!==null)return;
    measure();follow(e);
  });
  dock.addEventListener('pointerleave',e=>{
    if(glass&&e.pointerType==='mouse'&&pid===null)restore();
  });
  if(reading)dock.addEventListener('focusin',e=>{
    if(glass&&pid===null&&e.target.matches(':focus-visible'))dock.removeAttribute('data-reading');
  });
  dock.addEventListener('pointerdown',e=>{
    if(!glass||!e.isPrimary||e.button!==0||pid!==null||modified(e))return;
    measure();pid=e.pointerId;start=e.clientX;held=true;drag=false;
    direct=e.pointerType!=='mouse';suppress=0;
    if(direct){
      // Do not let the original link take focus or activate on touch-down.
      e.preventDefault();dock.setPointerCapture(pid);
    }
    follow(e);
  });
  dock.addEventListener('pointermove',e=>{
    if(!glass||!e.isPrimary)return;
    if(pid===null){
      if(e.pointerType!=='mouse'||e.buttons)return;
      if(!bounds)measure();
    }else{
      if(e.pointerId!==pid)return;
      if(Math.abs(e.clientX-start)>3)drag=true;
    }
    follow(e);
  },{passive:true});
  function finish(e,aborted){
    if(!glass||e.pointerId!==pid)return;
    const touch=direct;
    const inside=!aborted && e.clientX>=bounds.left-8 && e.clientX<=bounds.right+8 &&
      e.clientY>=bounds.top-14 && e.clientY<=bounds.bottom+14;
    const index=nearest((e.clientX-bounds.left)*ratio);
    const changedSlot=nearest((start-bounds.left)*ratio)!==index;
    restore();
    if(touch){
      // iOS may deliver a compatibility click after pointerup. Activate only
      // the final link, exactly once, during the user's release gesture.
      suppress=performance.now()+480;
      if(inside)buttons[index].click();
    }else if(changedSlot||!inside){
      suppress=performance.now()+360;
    }
  }
  window.addEventListener('pointerup',e=>finish(e,false),true);
  window.addEventListener('pointercancel',e=>finish(e,true),true);
  dock.addEventListener('lostpointercapture',e=>{if(e.target===dock)finish(e,true)});
  dock.addEventListener('click',e=>{
    if(!glass)return;
    if((e.detail>0||e.pointerType==='touch'||e.pointerType==='pen')&&performance.now()<suppress){
      e.preventDefault();e.stopImmediatePropagation();return;
    }
    if(!modified(e)&&e.target.closest('a'))restore();
  },true);
  window.addEventListener('blur',cancelGesture);
  window.addEventListener('pagehide',cancelGesture);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture()});
  document.addEventListener('keydown',e=>{if(glass&&e.key==='Escape')cancelGesture()});
  rail.addEventListener('pointerdown',e=>{
    if(glass)return;
    if(!e.isPrimary||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    const rect=rail.getBoundingClientRect();
    left=rect.left;ratio=rail.clientWidth/rect.width;start=e.clientX;pid=e.pointerId;
    suppress=0;
    origin=x;lastMove=e.timeStamp;held=true;drag=false;
    wake();
  });
  rail.addEventListener('pointermove',e=>{
    if(glass)return;
    if(e.pointerId!==pid)return;
    if(!drag&&Math.abs(e.clientX-start)>3){
      drag=true;rail.setPointerCapture(pid);intended=null;
    }
    if(!drag)return;
    const under=nearest((start-left)*ratio);
    const next=clamp(under===current?origin+(e.clientX-start)*ratio:(e.clientX-left)*ratio,centers(0)-1,centers(3)+1);
    dx=clamp((next-target)/Math.max(4,e.timeStamp-lastMove),-4,4);
    lastMove=e.timeStamp;target=next;
    wake();
  });
  function release(e,cancel){
    if(glass||e.pointerId!==pid)return;
    const didDrag=drag;
    pid=null;held=drag=false;
    if(didDrag&&!cancel){
      const index=nearest(target);
      suppress=performance.now()+440;
      buttons[index].click();
    } else if(cancel)set(current);
    wake();
  }
  window.addEventListener('pointerup',e=>release(e,false),true);
  window.addEventListener('pointercancel',e=>release(e,true),true);
  rail.addEventListener('lostpointercapture',e=>release(e,true));
  rail.addEventListener('dragstart',e=>e.preventDefault());
  rail.addEventListener('click',e=>{
    if(!glass&&e.detail>0&&performance.now()<suppress){e.preventDefault();e.stopImmediatePropagation();return}
    const idx=buttons.indexOf(e.target.closest('a'));
    if(idx>=0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)select(idx);
  },true);
  if(dialog)new MutationObserver(()=>{intended=null;sync()}).observe(dialog,{attributes:true,attributeFilter:['open']});
  document.addEventListener('kun:appearance',prepare);
  document.addEventListener('kun:sections',()=>{sections[1]=document.getElementById('collections');queueSync()});
  window.addEventListener('scroll',queueSync,{passive:true});
  window.addEventListener('pageshow',queueSync);
  new ResizeObserver(()=>{prepare();queueSync()}).observe(rail);
  sync();prepare();set(current);
})();
