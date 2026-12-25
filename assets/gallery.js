(() => {
  'use strict';
  const tau = Math.PI * 2;
  const limit = (x, a, b) => Math.max(a, Math.min(x, b));
  const mod = (x, n) => (x % n + n) % n;
  const two = n => String(n).padStart(2, '0');
  const colors = ['#ff986a', '#72c9cb', '#9187e3', '#e2b748', '#9db3ef', '#e87c8c'];

  // Each print is rasterized only on mount. Sliding the deck moves cached layers.
  function print(canvas, index, small) {
    const w = 600, h = 756;
    canvas.width=small?350:w;
    canvas.height=small?441:h;
    const g = canvas.getContext('2d', { willReadFrequently:true });
    if (!g) return;
    g.scale(canvas.width/w,canvas.height/h);
    let seed = 17401 + index;
    function noise() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    function grad(x1, y1, x2, y2, ...stops) {
      const fill = g.createLinearGradient(x1,y1,x2,y2);
      stops.forEach((color,i) => fill.addColorStop(i / (stops.length - 1),color));
      return fill;
    }
    function sky(...stops) {
      g.fillStyle = grad(0,0,0,h,...stops);
      g.fillRect(0,0,w,h);
    }
    function orb(x,y,r,color) {
      g.beginPath();g.arc(x,y,r,0,tau);g.fillStyle=color;g.fill();
    }
    function stars(x,y) {
      g.fillStyle = '#fff9ec';
      for(let i=0; i<340; i++) {
        const side = .6 + noise() ** 4 * 2;
        g.globalAlpha=.23+noise()*.6;
        g.fillRect(noise()*x,noise()*y,side,side);
      }
      g.globalAlpha=1;
    }
    function hill(y, i, color, amp=1) {
      const phase = i * 5.74;
      g.beginPath();g.moveTo(-2,h);
      let jump=0;
      for (let x=-2; x<=w+2; x+=2) {
        jump=jump*.925+(noise()-.5)*3.4;
        const top=y+amp*(61*Math.sin(phase+x*.009)+28*Math.sin(i*.94+x*.017)+11*Math.cos(i+x*.038)+jump);
        g.lineTo(x,top);
      }
      g.lineTo(w+2,h);g.closePath();g.fillStyle=color;g.fill();
    }
    if (index===0) {
      sky('#703a57','#ff8f6c','#ffcc8a','#691e37');
      stars(600,220);
      orb(325,292,155,grad(0,130,0,447,'#fffbdc','#ffd38a','#ff9370'));
      for (let i=0;i<5;i++) {
        g.fillStyle='rgba(242,134,103,'+(.15+i*.135)+')';
        g.fillRect(0,286+19*i,w,1+i*1.7);
      }
      ['#d45248','#b23a43','#882443','#551834','#271628','#181324'].forEach((color,i)=>hill(375+48*i,i*.82+1,color,1.08-i*.03));
    } else if (index===1) {
      sky('#07353c','#15666d','#142d33');
      for(let k=0; k<82; k++) {
        g.beginPath();
        for(let i=0;i<=320;i++) {
          const a = tau * i / 320;
          const radius = 37+6*k+(14+k*.42)*Math.sin(a*3+k*.033)+21*Math.cos(a*2-.3)+Math.sin(5*a-k*.08)*9;
          const x=281+Math.cos(a)*radius+Math.sin(k*.055)*23;
          const y=336+Math.sin(a)*radius*1.15-2*k;
          if(i===0)g.moveTo(x,y);else g.lineTo(x,y);
        }
        g.strokeStyle=k%5?'#a2e7d4a0':'#d8ffec';g.lineWidth=k%5?1.3:2.5;g.stroke();
      }
      orb(279,338,13,'#dbffcf');
      g.fillStyle='#dbffcf';g.fillRect(278,177,2,318);g.fillRect(120,337,318,2);
    } else if (index===2) {
      sky('#958bfc','#b3b5f2','#442e83','#130e38');
      orb(300,342,212,grad(130,173,440,527,'#4934b7','#1d1752','#19132e'));
      stars(w,650);
      g.save();g.translate(300,342);g.rotate(-.54);
      for(let k=0;k<74;k++){
        g.beginPath();g.ellipse(0,0,263+k*1.7,62+k*1.37,k*.0007, k<40?-Math.PI*.2:0,Math.PI*1.13);
        g.lineWidth=1.5+noise()*2.2;
        g.strokeStyle=grad(-350,0,350,0,'#c793f4aa','#fff0df','#efb4efbb','#abf2ff88');g.stroke();
      }
      g.restore();
    } else if(index===3) {
      sky('#ffdf85','#f28037','#491a33');
      g.save();g.translate(300,290);
      for(let i=0;i<26;i++) {
        g.rotate(-tau/26);
        g.beginPath();g.moveTo(0,0);g.bezierCurveTo(80,-18,240,-90,302,0);g.quadraticCurveTo(240,112,0,0);
        g.fillStyle=grad(35,-75,198,95,'#f17136','#ffda6c','#f47330','#802840');g.fill();
      }
      g.restore();orb(300,290,59,'#ef6132');
    } else if(index===4) {
      sky('#000d37','#1c3985','#65b6db','#102457');stars(w,413);
      g.save();g.globalCompositeOperation='screen';
      for(let i=0;i<450;i++) {
        const x=i*1.45, y=226+78*Math.sin(i*.014)+44*Math.cos(i*.036);
        const length=150+65*noise()+35*Math.sin(i*.047);
        g.strokeStyle=grad(x-42,y-length,x,y+87,'#4db6ff00','#40facc2c','#81f9d866','#8982fa0a');
        g.lineWidth=3.2;g.beginPath();g.moveTo(x-42,y-length);g.lineTo(x,y+87);g.stroke();
      }
      g.restore();orb(435,290,48,'#f5fff5');
      ['#7496ce','#4665ae','#2c4180','#14295d','#0e1545'].forEach((color,i)=>hill(422+38*i,i*1.33,color,.77));
    } else {
      sky('#ffc7af','#e16980','#3c142e');
      g.save();g.translate(307,322);g.rotate(.44);
      for(let i=0;i<54;i++){
        g.rotate(.053);
        const a=i*.016;
        g.beginPath();g.ellipse(40*Math.sin(a),0,241-i*1.2,193-i*2.1,0,0,tau);
        g.lineWidth=6;
        g.strokeStyle=grad(-240,-160,200,110,'#ffdfc0','#a32752','#ff9d8a','#792851');g.stroke();
      }
      g.restore();
    }
    g.fillStyle=grad(0,450,0,h,'#10091100','#1009111d','#100911bc');g.fillRect(0,450,w,h-450);
    const pixels=g.getImageData(0,0,canvas.width,canvas.height), d=pixels.data;
    for(let k=0;k<d.length;k+=4){
      const grain=(noise()-.5)*21;
      d[k]+=grain;d[k+1]+=grain;d[k+2]+=grain;
    }
    g.putImageData(pixels,0,0);
  }

  const header=document.querySelector('.film-print canvas');
  if(header && window.KunFilm?.channel>=0) {
    const id=window.KunFilm.channel;
    print(header,id,false);
    header.parentElement.hidden=false;
    header.parentElement.style.setProperty('--cover-name','kun-print-'+id);
  }
  window.KunFilm.gallery = ({host,links,reduce,onPick,start=0}) => {
    const events = new AbortController();
    const on=(node,key,fn,opts={})=>node.addEventListener(key,fn,{...opts,signal:events.signal});
    const n=links.length;
    if (!n) return () => {};
    const mini=document.documentElement.dataset.still==='1';
    host.innerHTML='<section class="kb-gallery" aria-label="栏目画廊"><div class="kb-deck" aria-label="栏目封面" role="group"></div><div class="kb-controls"><button type="button" aria-label="上一个栏目"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4M12 4l-8 8 8 8"/></svg></button><output aria-live="polite"></output><button type="button" aria-label="下一个栏目"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4M12 4l-8 8 8 8"/></svg></button></div></section>';
    const elm=host.querySelector('.kb-gallery'),deck=elm.querySelector('.kb-deck'),counter=elm.querySelector('output');
    const [prev,next]=elm.querySelectorAll('button');
    let at=start,goal=start,velocity=0,step=1,touched=null,raf=0,last=0,active=-1,blockUntil=0,wheelStop=0;
    let deckWidth=0,cardWidth=0,keyboard=false;
    const film=document.documentElement.dataset.look==='strip';
    let raised=null,front=null;
    function liftCard(card){
      if(raised===card)return;
      raised?.removeAttribute('data-raised');
      raised=card;
      raised?.setAttribute('data-raised','');
    }
    const slots = links.map(({url,name},i)=>{
      const card=document.createElement('a');
      card.className='kb-print';card.href=url;card.draggable=false;
      card.style.setProperty('--cover-name','kun-print-'+i);
      card.innerHTML='<canvas aria-hidden="true"></canvas><span class="kb-no"></span><span class="kb-name"><span></span><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20 20 4M4 4H20V20"/></svg></span>';
      card.querySelector('.kb-no').textContent=two(i+1);
      card.querySelector('.kb-name span').textContent=name;
      if(i===3||i===5)card.style.setProperty('--kb-top','#451820');
      const canvas=card.querySelector('canvas');
      if(film){
        // Keep the link at rest so the moving lower edge cannot retrigger hover.
        const face=document.createElement('span');
        face.className='kb-face';
        face.append(...card.childNodes);
        card.append(face);
        on(card,'pointerenter',e=>{
          if(e.pointerType==='mouse'&&!e.buttons&&!touched)liftCard(card);
        });
        on(card,'pointerleave',e=>{
          if(e.pointerType==='mouse'&&!touched&&raised===card)liftCard(null);
        });
      }
      deck.append(card);
      on(card,'click',e=>{
        if(!e.detail||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
        if(performance.now()<blockUntil){e.preventDefault();return}
        const dx=offset(i);
        if(Math.abs(dx)>.38){e.preventDefault();goto(at+dx)}
      });
      return {card,canvas,ready:false};
    });
    const offset=i=>mod(i-at+n*.5,n)-n*.5;
    function draw(){
      const small=deckWidth<720;
      // Don't rebuild the article list as a finger crosses and recrosses the midpoint.
      const current=film&&touched?.slid ? active : mod(Math.round(front?.snapping?goal:at),n);
      if(active!==current){
        active=current;
        counter.innerHTML='<b>'+two(current+1)+'</b>　/　'+two(n);
        counter.setAttribute('aria-label',links[current].name+'，第 '+(current+1)+' 个栏目');
        elm.style.setProperty('--kb-cast',colors[current]);
        if(onPick)onPick(current,colors[current]);
        slots.forEach(({card},i)=>{
          card.setAttribute('aria-current',String(i===current));
          card.tabIndex=i===current?0:-1;
        });
        if(keyboard && deck.contains(document.activeElement))slots[current].card.focus({preventScroll:true});
      }
      slots.forEach(({card,canvas,ready},i)=>{
        const picked=front?.card===card;
        const dx=picked&&touched ? front.origin-at : offset(i),d=Math.abs(dx);
        const opacity=picked&&touched ? 1 : limit((2.91-d)*2.5,0,1);
        if(opacity>0&&!ready) { print(canvas,i,mini); slots[i].ready=true; }
        let angle,lift,scale,tilt,x=step*dx;
        {
          // Horizontal position tracks the finger directly. Ease only the depth of the print.
          const flat=picked?front.height:0;
          const depth=Math.min(d,2.7)*(1-flat);
          angle=dx*(small?7.6:6.45)*(1-flat);
          lift=step*(small?.066:.056)*depth**1.45;
          scale=1-.083*depth;
          x*=1-.045*Math.max(0,depth-1);
          tilt=-limit(dx,-1,1)*9*(1-flat);
          if(picked)x+=front.shift;
          // Fade captions at the screen edge without measuring a transformed card on every frame.
          const space=deckWidth/2-Math.abs(x)-cardWidth*scale*.32;
          card.style.setProperty('--caption',Math.max(flat,limit(space/(cardWidth*.14),0,1)).toFixed(3));
          card.style.setProperty('--shade',(depth*.135).toFixed(3));
          card.style.setProperty('--covered',(limit(dx,0,1)*(1-flat)).toFixed(3));
          card.style.setProperty('--leaving',(limit(-dx,0,1)*(1-flat)).toFixed(3));
        }
        card.style.transform=d===0&&x===0?'none':'translate3d('+x+'px,'+lift+'px,0) rotate('+angle+'deg) perspective(850px) rotateY('+tilt+'deg) scale('+scale+')';
        card.style.zIndex=picked&&front.drop<.5?'120':String(Math.round(100-d*20));
        card.style.opacity=String(opacity);
        card.style.pointerEvents=opacity>.25?'auto':'none';
        card.style.setProperty('--sheen', (18+limit(dx,-2,2)*34)+'%');
      });
    }
    function frame(now){
      raf=0;
      const dt=limit((now-last)/1000,.001,.033);last=now;
      if(!touched){
        const f=film?19:16,delta=at-goal,damp=Math.exp(-f*dt),v=velocity+f*delta;
        at=goal+(delta+v*dt)*damp;
        velocity=(velocity-f*v*dt)*damp;
        if(Math.abs(goal-at)<.0005 && Math.abs(velocity)<.005) {at=goal;velocity=0}
      }
      if(front){
        if(touched){
          front.height=1-(1-front.height)*Math.exp(-32*dt);
          if(front.height>.995)front.height=1;
          // A second grab can catch this print halfway through its return arc.
          if(front.shift){
            const p=front.catchTime=Math.min(1,front.catchTime+dt/.18);
            front.shift=front.catchShift*(1-p*p*(3-2*p));
          }
        }else{
          front.drop=Math.min(1,front.drop+dt/.22);
          const p=front.drop;
          front.height=front.startHeight*(1-p*p*(3-2*p));
          // Clear the new centre print before slipping underneath it on release.
          front.shift=front.startShift*(1-p)**2+front.side*(cardWidth*1.035-step)*Math.sin(Math.PI*p)**2;
          if(p===1)front=null;
        }
      }
      draw();
      if((!touched&&at!==goal)||(front&&(!touched||front.height<1||front.shift)))raf=requestAnimationFrame(frame);
    }
    function wake(){if(!raf){last=performance.now();raf=requestAnimationFrame(frame)}}
    function goto(i){
      goal=Math.round(i);
      if(reduce){at=goal;velocity=0;draw()}else wake();
    }
    function resize(){
      deckWidth=deck.clientWidth;cardWidth=slots[0].card.offsetWidth;
      if(!deckWidth||!cardWidth)return;
      const spacing=deckWidth<720?.78:.755;
      step=cardWidth*spacing;draw();
    }
    const observer=new ResizeObserver(resize);observer.observe(deck);resize();
    // Prepare the sixth illustration when idle so the first swipe can stay on the compositor.
    if(!mini){
      const prepare=()=>{
        if(!elm.isConnected)return;
        for(const [i,slot] of slots.entries())if(!slot.ready){print(slot.canvas,i,false);slot.ready=true}
      };
      if(window.requestIdleCallback)window.requestIdleCallback(prepare);
      else setTimeout(prepare,120);
    }
    on(prev,'click',()=>goto(goal-1));on(next,'click',()=>goto(goal+1));
    on(deck,'keydown',e=>{
      if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
      e.preventDefault();
      keyboard=true;
      goto(goal+(e.key==='ArrowRight'?1:-1));
    });
    on(deck,'focusout',e=>{if(!deck.contains(e.relatedTarget))keyboard=false});
    on(deck,'pointerdown',e=>{
      if(e.button!==0||!e.isPrimary||touched)return;
      blockUntil=0;keyboard=false;
      clearTimeout(wheelStop);
      touched={id:e.pointerId,start:e.clientX,y:e.clientY,x:e.clientX,stamp:e.timeStamp,from:at,slid:false};
      velocity=0;
      if(film){
        const card=e.target.closest('.kb-print');
        liftCard(card);
        const previous=front?.card===card?front:null;
        if(front&&!previous)front.card.style.zIndex=String(Math.round(100-20*Math.abs(front.origin-at)));
        front=null;
        if(card){
          const i=slots.findIndex(slot=>slot.card===card);
          const shift=previous?.shift??0;
          front={card,origin:Math.round(at+offset(i)),height:reduce?1:(previous?.height??0),
            shift,catchShift:shift,catchTime:0,drop:0,side:0};
          card.style.zIndex='120';
        }
        wake();
      }
    });
    on(deck,'pointermove',e=>{
      const t=touched;if(!t||t.id!==e.pointerId)return;
      if(!t.slid){
        if(Math.abs(t.start-e.clientX)<6||Math.abs(e.clientY-t.y)>Math.abs(t.start-e.clientX))return;
        t.slid=true;deck.setPointerCapture(e.pointerId);deck.dataset.drag='1';
      }
      at=t.from+(t.start-e.clientX)/step;
      const dt=Math.max(8,e.timeStamp-t.stamp);
      const speed=limit((t.x-e.clientX)/step*1000/dt,-8,8);
      const weight=film?1-Math.exp(-dt/26):.55;
      velocity+=(speed-velocity)*weight;
      t.stamp=e.timeStamp;t.x=e.clientX;wake();
    });
    function end(e){
      const t=touched;if(!t||e.pointerId!==t.id)return;touched=null;delete deck.dataset.drag;
      if(t.slid||e.pointerType!=='mouse'||e.type!=='pointerup')liftCard(null);
      if(front){
        if(reduce)front=null;
        else {
          front.startHeight=front.height;
          front.startShift=front.shift;
        }
        wake();
      }
      if(t.slid){
        blockUntil=performance.now()+270;
        if(e.type!=='pointerup'||e.timeStamp-t.stamp>80)velocity=0;
        else if(film)velocity*=Math.exp(-Math.max(0,e.timeStamp-t.stamp-12)/35);
        const projected=at+limit(velocity*.095,-.49,.49);
        goto(Math.abs(at-t.from)<1.34?limit(projected,Math.round(t.from)-1,Math.round(t.from)+1):projected);
        if(front){
          front.snapping=true;
          if(Math.abs(front.origin-goal)===1)front.side=front.origin-goal;
        }
      } else if(at!==goal||goal!==Math.round(goal))goto(goal);
    }
    on(window,'pointerup',end);on(window,'pointercancel',end);
    on(deck,'lostpointercapture',e=>{if(e.target===deck)end(e)});
    if(film){
      const cancel=()=>{
        if(touched)end({pointerId:touched.id,type:'pointercancel'});
        liftCard(null);
      };
      on(window,'blur',cancel);
      on(window,'pagehide',cancel);
      on(document,'visibilitychange',()=>{if(document.hidden)cancel()});
    }
    on(deck,'wheel',e=>{
      if(e.ctrlKey||touched||Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;
      e.preventDefault();at+=limit(e.deltaX/step,-.55,.55);goal=at;velocity=0;
      clearTimeout(wheelStop);wheelStop=setTimeout(()=>goto(at),106);wake();
    },{passive:false});
    return ()=>{events.abort();observer.disconnect();cancelAnimationFrame(raf);clearTimeout(wheelStop);elm.remove()};
  };
})();
