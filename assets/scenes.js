(() => {
  'use strict';
  const root = document.documentElement;
  const hero = document.querySelector('.hero');
  const custom = document.querySelector('.custom-stage');
  const canvas = document.querySelector('#art');
  const replay = document.querySelector('[data-replay]'), pause = document.querySelector('[data-pause]');
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const mini = !!root.dataset.still;
  const links = [...document.querySelectorAll('.collection-card')].map(a => ({
    name:a.querySelector('h3').textContent,url:a.href
  }));
  const classic = document.querySelector('.collections-section');
  const latest = document.querySelector('.latest-section');
  const list = latest.querySelector('.post-grid'),heading = latest.querySelector('h2');
  const browse = latest.querySelector('.text-link');
  const original = {title:heading.textContent, href:browse.href, label:browse.firstChild.textContent};
  const rows = [...list.children];
  const film=window.KunFilm;
  const tags=film.tags;
  const library = tags.map(()=>[]);
  if(!mini) document.querySelectorAll('[data-topics]').forEach(li=>{
    const cats=JSON.parse(li.dataset.topics);
    tags.forEach((tag,i)=>{if(cats.includes(tag))library[i].push(li)});
  });
  const filters = document.createElement('span');
  filters.className='ed-filter';
  filters.innerHTML='<button type="button" aria-pressed="true"></button><button type="button" aria-pressed="false">最新文章</button>';
  const [subject,all] = filters.children;
  let index=mini?0:film.channel,allPosts=false,first=true;
  function populate(){
    const cat=links[index], source=library[index];
    const showLatest=allPosts||!source.length;
    if(subject.textContent!==cat.name)subject.textContent=cat.name;
    subject.setAttribute('aria-pressed',String(!showLatest));
    all.setAttribute('aria-pressed',String(showLatest));
    browse.href=showLatest?original.href:cat.url;
    browse.firstChild.textContent=showLatest?original.label:'全部 '+source.length+' 篇 ';
    if(showLatest){
      list.replaceChildren(...rows);
    }else{
      list.replaceChildren(...source.slice(0,6).map(item=>{
        const article=rows[0].cloneNode(true);
        article.classList.remove('reveal-ready');
        article.querySelector('.post-card-link').href=item.querySelector('a').href;
        article.querySelector('.eyebrow').textContent=cat.name;
        article.querySelector('h3').textContent=item.querySelector('span').textContent;
        article.querySelector('time').replaceWith(item.querySelector('time').cloneNode(true));
        return article;
      }));
    }
    if(!mini)film.updateList(list,filters,browse,first);
    first=false;
  }
  subject.onclick=()=>{if(allPosts){allPosts=false;populate()}};
  all.onclick=()=>{if(!allPosts){allPosts=true;populate()}};
  function pick(next){
    if(index!==next)allPosts=false;
    index=next;film.select(next);populate();
  }
  classic.hidden=true;
  classic.removeAttribute('id');custom.id='collections';custom.hidden=false;
  heading.replaceChildren(filters);
  document.dispatchEvent(new Event('kun:sections'));
  const tau = 2*Math.PI, sin=Math.sin,cos=Math.cos;
  const clamp=(v,a=0,b=1)=>Math.min(Math.max(a,v),b);
  const mix=(a,b,t)=>a+(b-a)*t;
  function random(seed){return ()=>{seed=Math.imul(1664525,seed)+1013904223|0;return (seed>>>0)/4294967296}}
  function mount({theme,reduce,resume=false}){
    const light=theme==='light';
    const c=canvas.getContext('2d');
    if(!c)return;
    const life=new AbortController(),signal=life.signal;
    const on=(el,name,fn)=>el.addEventListener(name,fn,{signal,passive:true});
    let w=1,h=1,dpr,points=[],grains=[],visible=true,paused=false,raf=0,last=0;
    let time=0,p=0,scroll=0,px=0,py=0,mx=0,my=0,hit=0,hover=0,entry=reduce||resume?1:0,burst=1,lastY=0;
    let unit=0,cx=0,cy=0,base=0;
    const strip=root.dataset.look==='strip';
    const ink=parseInt(root.style.getPropertyValue('--film-ink').trim().slice(1),16)||0x879fff;
    const tint=[ink>>16,(ink>>8)&255,ink&255],target=tint.slice();
    let buckets=[],mist=null,sky=null,flare=null,lastDraw=0;
    const spectrum=light ? [[12,20,50],[24,37,92],[44,56,137],[66,60,160],[77,54,149],[86,62,175],[36,43,114],[35,80,191]]
                         : [[252,254,255],[216,235,255],[181,212,255],[210,203,255],[170,163,255],[203,176,255],[254,227,255],[255,255,255]];
    let shades=[];
    function mixInk(){
      shades=spectrum.map((rgb,i)=>{
        const strength=(light?.62:1)*[0,.1,.22,.12,.26,.4,.66,0][i];
        return 'rgb('+rgb.map((v,k)=>Math.round(mix(v,tint[k],strength))).join(',')+')';
      });
    }
    if(strip){
      mixInk();
      on(window,'kun:tint',({detail})=>{
        if(!detail)return;
        const {r,g,b}=detail;
        if(![r,g,b].every(Number.isFinite))return;
        target[0]=r;target[1]=g;target[2]=b;
        if(reduce){
          if(tint.every((v,k)=>v===target[k]))return;
          tint.splice(0,3,r,g,b);mixInk();paint();
        }else wake();
      });
    }
    const colors=light?['#131933','#252855','#344582','#4662b9','#5450bf','#6751c8','#9061ca','#4f64c8']:['#fafcff','#e4f2ff','#d5e4ff','#a6c9ff','#aab2ff','#b0a4ff','#d9b9ff','#ecceff'];
    function sample(){
      const mask=document.createElement('canvas');
      mask.width=560;mask.height=448;
      const t=mask.getContext('2d',{willReadFrequently:true});
      t.font='bold 224px Arial,sans-serif';t.textAlign='center';t.fillText('CTF',280,206);t.fillText('Kun',280,404);
      const pix=t.getImageData(0,0,560,448).data, rand=random(71);
      const gap=(strip?clamp(1170/unit,5.2,11.4):clamp(1200/unit,5.35,10.8))*(mini?1.06:1);
      points=[];grains=[];
      if(strip)buckets=Array.from({length:8},()=>[]);
      for(let j=1;j<448;j+=gap)for(let i=1;i<560;i+=gap){
        if(pix[4*(Math.floor(j)*560+Math.floor(i))+3]<114)continue;
        const a=rand(),b=rand(),v=rand(),f=rand(),u=rand();
        if(strip){
          const spacing=gap*unit/448;
          const col=j<220?Math.floor(f*3):3+Math.floor(f*4);
          const x=cx+(i-280)*unit/448,y=cy+(j-224)*unit/448;
          // Precompute a curved stream for each grain. Scroll traverses it in either direction.
          const theta=tau*u,lane=.24+.74*v;
          buckets[col].push({
            x:x+(a-.5)*spacing*.39,y:y+(b-.5)*spacing*.39,
            radius:spacing*(.29+.136*u),phase:tau*b,ax:cos(theta),ay:sin(theta),
            delay:.22*(j/448)+.09*f,offset:a,
            tx:w*lane,ty:h*(.73+.096*sin(lane*10+f*.9)+(a-.5)*.13),
            bend:(b-.44)*unit*.62
          });
          continue;
        }
        points.push({
          x:cx+(i-280+gap*(a-.5)*.56)*unit/448,y:cy+(j-224+gap*(b-.5)*.56)*unit/448,
          a,b,v,f,u,angle:u*tau,
          endX:w*(.25+.75*u),trail:(f-.5)*h*.15,
          r:(.63+v*.86)*clamp(unit/196,mini?1.08:.91,1.1),
          color:colors[j<220?Math.floor(a*3.6):Math.floor(a*4)+4]
        });
      }
      if(strip){
        for(let i=0;i<Math.min(w*.58,425);i++)grains.push([rand(),rand(),rand(),rand()]);
        const glow=(x,y,r,color)=>{
          const g=c.createRadialGradient(x,y,0,x,y,r);
          g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');return g;
        };
        sky=glow(cx,cy-unit*.19,unit*.77,light?'#779bff24':'#5078f02d');
        mist=glow(cx,cy+unit*.24,unit*.62,light?'#a188ff20':'#8e6cff2f');
        flare=glow(0,0,unit*.32,light?'#544aaa18':'#8bbdff38');
      }else for(let i=0;i<Math.min(w*1.4,1000);i++)grains.push([rand(),rand(),rand(),rand()]);
    }
    function wash(x,y,r,color){
      const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
      c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);
    }
    function filmDust(){
      if(!sky)return;
      const flow=clamp(p*1.27),pulse=burst===1?0:sin(burst*Math.PI)*(1-burst)*1.34;
      const radius=unit*.34;
      c.globalAlpha=1-flow*.62;
      c.fillStyle=sky;c.fillRect(0,0,w,h);
      c.fillStyle=mist;c.fillRect(0,0,w,h);
      if(hover>.004){
        c.save();c.translate(px,py);c.fillStyle=flare;c.globalAlpha=hover;
        c.fillRect(-radius,-radius,radius*2,radius*2);c.restore();
      }
      // A sparse ribbon of lights behind the type, fading at both edges.
      c.fillStyle=shades[4];
      for(const [u,q,a,z] of grains){
        const x=w*(.33+u*.67),wave=h*(.59+.14*sin(u*6.7+time*.13+q*.65+flow)+.17*flow);
        const y=wave+(q-.5)*h*(.12+z*.84)*(1-.66*flow);
        c.globalAlpha=sin(Math.PI*u)*(.19+.12*cos(time*1.3+z*34))*(light?.74:1);
        c.fillRect(x,y,.55+1.15*a,.55+1.15*a);
      }
      // One fill per hue. No per-particle canvas style switches, shadows or filters.
      const sway=.48*cos(time*.72),lift=sin(time*.89)*.83;
      const curl=sin(time*.48)*.31;
      for(let k=0;k<buckets.length;k++){
        const dots=buckets[k];
        if(!dots.length)continue;
        c.fillStyle=shades[k];c.beginPath();
        c.globalAlpha=(.91+.075*sin(time*1.4+1.72*k))*(1-.62*flow*flow)*(.24+.76*clamp(entry*3));
        for(const dot of dots){
          const t=clamp((flow-dot.delay)/(1-dot.delay)),ease=t*t*(3-2*t);
          const arc=4*ease*(1-ease);
          const rem=entry===1?0:(1-clamp((entry-.21*dot.offset)/.79))**3;
          const scatter=unit*(rem*(.32+dot.offset)+pulse*(.13+.49*dot.offset));
          let x=mix(dot.x,dot.tx,ease)+dot.bend*arc+dot.ax*scatter;
          let y=mix(dot.y,dot.ty,ease)-unit*.23*arc+dot.ay*scatter;
          x+=sway+dot.ay*curl+sin(time*.78+dot.phase)*.26;
          y+=lift+dot.ax*curl+cos(time*.94+dot.phase)*.3;
          if(hover>.004){
            const dx=x-px,dy=y-py,d2=dx*dx+dy*dy;
            if(d2<radius*radius){
              const dist=Math.sqrt(d2)+.7,force=hover*(1-dist/radius)**2*unit*.165/dist;
              x+=(dx-.25*dy)*force;y+=(dy+.25*dx)*force;
            }
          }
          const r=dot.radius*(1-.35*ease);
          c.moveTo(x+r,y);c.arc(x,y,r,0,tau);
        }
        c.fill();
      }
      c.globalAlpha=1;
    }
    function dust(){
      if(strip){filmDust();return}
      const alpha=light?.64:1;
      const morph=clamp(p*1.34),pulse=sin(burst*Math.PI)*(1-burst)*1.62;
      const drift=time*.33;
      wash(cx,cy*.74,unit*.8,light?'#819cff25':'#4a76eb3b');
      wash(cx-w*.045,cy*1.29,unit*.64,light?'#b6a1ff26':'#6c48c83c');
      const begin=.24,span=1-begin;
      const wave=(u,z)=>h*(.58+.21*sin(u*6.1+drift*.45+z*.95+morph*.95)+.14*cos(u*8.2-.5*z+morph));
      const line=c.createLinearGradient(w*begin,0,w,0);
      line.addColorStop(0,'transparent');line.addColorStop(.36,'#ab77fd');line.addColorStop(.67,'#6e9fff');line.addColorStop(.9,'#9a91ff');line.addColorStop(1,'transparent');
      c.lineWidth=.68;c.strokeStyle=line;
      for(let k=0;k<19;k++){
        c.globalAlpha=(light?.145:.10)+morph*.09;c.beginPath();
        for(let m=0;m<=104;m++){const u=m/104;c.lineTo(w*(begin+span*u),wave(u,k/19))}
        c.stroke();
      }
      for(const [u,q,a,z] of grains){
        c.globalAlpha=Math.min(1,Math.max(0,(.25+a*.65)*(.65+.33*sin(2*time+q*30))*sin(Math.PI*u)*alpha));
        c.fillStyle=colors[Math.floor(q*8)];
        const x=w*(begin+span*u),y=wave(u,z)+(q-.5)*(.19+a*a*.68)*h;
        c.fillRect(x,y,1.8*a+.3,1.8*a+.3);
      }
      for(const dot of points){
        const progress=clamp((morph-.24*dot.b)/.76),ease=progress*progress*(3-2*progress);
        const rem=(1-clamp((entry-.2*dot.a)/.8))**3;
        const fall=rem*(.2+dot.v)*unit*1.26+pulse*unit*(.12+dot.f*.55);
        let x=mix(dot.x,dot.endX,ease)+cos(dot.angle)*fall+cos(time*.85+dot.a*8)*.64;
        let y=mix(dot.y,wave(dot.u,dot.a)+dot.trail,ease)+sin(dot.angle)*fall+sin(time*.94+dot.b*7)*.68;
        const dx=x-px,dy=y-py,d2=dx*dx+dy*dy;
        let force=0;
        if(hover>.005&&d2<unit*unit*.145){
          const dist=Math.sqrt(d2)+1;
          force=hover*clamp(1-dist/(unit*.38))**2;
          x+=dx/dist*force*unit*.187;y+=dy/dist*force*unit*.187;
        }
        c.fillStyle=force>.14?(light?'#4555de':'#92f3fc'):dot.color;
        c.globalAlpha=(.48+dot.a*.52)*(1-rem*.8);
        const r=dot.r*(1-ease*.29);
        c.beginPath();c.arc(x,y,r,0,tau);c.fill();
      }
      c.globalAlpha=1;
    }
    function paint(){
      c.clearRect(0,0,w,h);
      dust();
    }
    function move(){
      const distance=strip?h*.65:h*.55;
      scroll=reduce||paused?0:clamp((window.scrollY-base)/Math.max(distance,1));
      if(!reduce&&!paused)wake();
    }
    function resize(){
      const box=canvas.getBoundingClientRect();
      w=canvas.clientWidth;h=canvas.clientHeight;
      if(!w||!h)return;
      dpr=mini?1:Math.min(devicePixelRatio||1,w>980?1.55:2);
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
      c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
      base=window.scrollY+box.top-(mini?0:document.querySelector('.site-header').offsetHeight);
      unit=Math.min(w*.43,h*.84);cx=w*.74;cy=h*.466;
      px=mx=cx;py=my=cy;
      sample();
      move();
      if(strip&&!paused)p=scroll;
      paint();
    }
    function wake(){
      if(!raf&&visible&&!paused&&!reduce&&!document.hidden)raf=requestAnimationFrame(loop);
    }
    function loop(now){
      raf=0;
      if(strip&&paused)return;
      const tinting=strip&&target.some((v,i)=>v!==tint[i]);
      const resting=strip&&entry===1&&burst===1&&!tinting&&hover<.004&&!hit&&Math.abs(scroll-p)<.001;
      if(resting&&now-lastDraw<32){wake();return}
      lastDraw=now;
      const dt=last?clamp((now-last)/1000,0,strip?.066:.04):1/60;
      last=now;time+=dt;
      const f=1-Math.exp(-dt*(strip?26:15));
      p=mix(p,scroll,f);px=mix(px,mx,f);py=mix(py,my,f);hover=mix(hover,hit,f);
      if(tinting){
        for(let i=0;i<3;i++)tint[i]=Math.abs(tint[i]-target[i])<.6?target[i]:mix(tint[i],target[i],f);
        mixInk();
      }
      entry=clamp(entry+dt/1.1);burst=clamp(burst+dt/1.04);
      if(Math.abs(p-lastY)>.0007){hero.style.setProperty('--move',p.toFixed(4));lastY=p}
      paint();wake();
    }
    function point(e){
      const rect=canvas.getBoundingClientRect();
      mx=e.clientX-rect.left;my=e.clientY-rect.top;hit=1;
      if(strip&&hover<.004){px=mx;py=my}
    }
    function start(){entry=0;burst=1;wake()}
    const controls=hero.querySelector('.scene-controls');
    controls.hidden=reduce;
    canvas.parentElement.classList.add('ready');
    pause.setAttribute('aria-pressed','false');pause.setAttribute('aria-label','暂停动效');replay.disabled=false;
    hero.style.setProperty('--move',0);
    resize();
    const ro=new ResizeObserver(resize);ro.observe(hero);
    const io=new IntersectionObserver(([e])=>{
      visible=e.isIntersecting;
      if(visible){last=0;wake()}else{cancelAnimationFrame(raf);raf=0}
    });io.observe(hero);
    if(!reduce){
      on(window,'scroll',move);on(canvas,'pointermove',point);
      if(strip){
        on(canvas,'pointerdown',point);
        on(canvas,'pointercancel',()=>{hit=0});
        on(canvas,'pointerup',e=>{if(e.pointerType!=='mouse')hit=0});
        on(window,'blur',()=>{hit=0});
      }
      on(canvas,'pointerleave',()=>{hit=0});
      on(canvas,'click',e=>{if(!paused){point(e);burst=0;if(e.pointerType==='touch'||(strip&&!e.pointerType&&matchMedia('(hover:none)').matches))hit=0}});
      on(replay,'click',start);on(pause,'click',()=>{
        paused=!paused;pause.setAttribute('aria-pressed',String(paused));replay.disabled=paused;
        pause.setAttribute('aria-label',paused?'继续动效':'暂停动效');
        if(!paused)move();else{cancelAnimationFrame(raf);raf=0}
      });
      on(document,'visibilitychange',()=>{last=0;wake()});on(window,'pageshow',wake);
      wake();
    }
    return ()=>{life.abort();cancelAnimationFrame(raf);io.disconnect();ro.disconnect()};
  }
  let dispose,stopGallery,activeReduce;
  function render(){
    const reduce=media.matches,theme=root.dataset.theme;
    const keepDeck=!!stopGallery && reduce===activeReduce;
    const resume=!!stopGallery || film.returning;
    activeReduce=reduce;
    dispose?.();
    dispose=mount({theme,reduce,resume});
    if(!keepDeck){
      stopGallery?.();
      stopGallery=film.gallery({host:custom,links,reduce,onPick:pick,start:index});
    }
  }
  document.addEventListener('kun:appearance',render);
  media.addEventListener('change',render);render();
})();
