(()=>{
'use strict';
const icons={
  prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',close:'M5 5l14 14M19 5L5 19',
  menu:'M3 9h18M3 15h18',pause:'M9 6v12M15 6v12',play:'M7 5v14l11-7z',
  open:'M6 18 18 6M6 6h12v12',back:'M4 12h16M11 5l-7 7 7 7'
};
const glyphs=[
 'M3 18V6l9-4 9 4v12l-9 4zM3 6l9 5 9-5M12 11v11M7.5 4l9 4.5',
 'M8 7a4 4 0 0 1 8 0M7 8h10v7a5 5 0 0 1-10 0zM12 12v8M3 6l4 4M17 10l4-4M2 13h5M17 13h5M3 20l4-4M17 16l4 4',
 'M12 2q1.2 8.8 10 10-8.8 1.2-10 10Q10.8 13.2 2 12 10.8 10.8 12 2zM18 4h4M20 2v4',
 'M14 2 4 14h7l-1 8L20 10h-7z',
 'M3 6a9 3.4 0 1 0 18 0 9 3.4 0 1 0-18 0v12a9 3.4 0 1 0 18 0V6M3 12a9 3.4 0 1 0 18 0',
 'M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M12 16V3M6 9l6-6 6 6',
 'M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 9h20M8.5 12l-2 2 2 2m7-4 2 2-2 2M13 11.5l-2 5'
];
const svg=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+(icons[k]||k)+'"/></svg>';
function createHorizon(canvas){
  let c=canvas.getContext('2d'),sin=Math.sin,cos=Math.cos,abs=Math.abs;
  const clamp=v=>Math.max(0,Math.min(1,v)),mix=(a,b,t)=>a+(b-a)*t;
  const fade=u=>u*u*(3-2*u);
  let seed=437;
  const rand=()=>(seed=seed*16807%2147483647)/2147483647;
  const table=Array.from({length:1024},()=>rand()*2-1);
  function noise(u){
    const k=Math.floor(u);
    return mix(table[k&1023],table[(k+1)&1023],fade(u-k));
  }
  const palette=[
    '201d39 885266 ed8261 ffc77a fff5c7 d3654d 6b2842 251834 080c1b',
    '07182b 145262 4ba697 e0d69e fffbdf 299184 0b4c5b 0c2338 020c18',
    '11112c 483e83 a485dc f4b7bc fff5eb 8665bb 41367a 211b4a 0b0a21',
    '2b192c 9a4338 ff8f34 ffdc87 fffff0 de612e 753339 331d2d 140e1a',
    '030a20 113373 4478c0 a9ddf8 ecfcff 305cb0 102e76 071844 03081c',
    '31162d 9a395d ff8092 ffc8b9 fff8e3 ce5075 742d59 391532 160e21'
  ].map(row=>row.split(' ').map(hex=>[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16))));
  function texture(w,h,fn){
    const node=canvas.ownerDocument.createElement('canvas');
    node.width=w;node.height=h;
    const g=node.getContext('2d'),img=g.createImageData(w,h);
    for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k+=4)fn(img.data,k,x/w,y/h);
    g.putImageData(img,0,0);
    return node;
  }
  const grain=texture(190,190,(a,k)=>{
    const v=rand()-.5;
    a[k]=a[k+1]=a[k+2]=v>0?255:0;a[k+3]=abs(v)*38;
  });
  const paper=c.createPattern(grain,'repeat');
  const clouds=texture(560,128,(a,k,u,v)=>{
    let n=0;
    const l=v+.075*noise(u*6)+.032*noise(u*20);
    for(let j=1;j<=32;j*=2){
      const x=u*7*j,y=l*9*j,b=Math.floor(y);
      n+=mix(noise(x+b*79),noise(x+(b+1)*79),fade(y-b))/Math.pow(j,.77);
    }
    const f=Math.sin(v*Math.PI);
    a[k]=255;a[k+1]=246;a[k+2]=232;a[k+3]=clamp((n-.11)*.82)*f*f*122;
  });
  const drops=Array.from({length:700},()=>[rand(),rand(),rand(),rand()]);
  const ridges=Array.from({length:7},(_,j)=>{
    const pts=[];
    for(let i=0;i<=840;i++){
      const u=i/700-.1;
      let n=0;
      for(let q=4;q<=512;q*=2)n+=noise((u*1.9+5.14*j)*q)*Math.pow(4/q,.84);
      pts.push([u,n]);
    }
    return pts;
  });
  const circles=(x,y,r)=>{c.beginPath();c.arc(x,y,r,0,6.284);c.fill()};
  function grad(g,values){
    for(const [k,v] of values)g.addColorStop(k,v);
    return g;
  }
  const vertical=(a,b,s)=>grad(c.createLinearGradient(0,a,0,b),s);
  return function render(target,w,h,t,p,x,y,energy){
    c=target.getContext("2d");
    if(!w||!h)return;
    const j=Math.floor(p),a=palette[(j%6+6)%6],b=palette[((j+1)%6+6)%6],f=p-j;
    const rgb=a.map((arr,k)=>arr.map((v,i)=>Math.round(mix(v,b[k][i],f))));
    const col=(k,z=1)=>'rgba('+rgb[k].join(',')+','+z+')';
    const tone=(k,l,d,z=1)=>'rgba('+rgb[k].map((v,i)=>Math.round(mix(v,rgb[l][i],d))).join(',')+','+z+')';
    const s=Math.min(w,h),phase=p*Math.PI/3,shift=sin(phase),water=h*.638;
    const sunX=w*(.68+.039*shift+.012*x),sunY=h*(.388+.042*(cos(phase)-1)+.01*y+.004*sin(t*.29));
    const radius=Math.min(s*.163,w*.16);
    c.save();
    c.clearRect(0,0,w,h);
    c.fillStyle=vertical(0,water,[[0,col(0)],[.39,col(1)],[.72,col(2)],[1,col(3)]]);
    c.fillRect(0,0,w,h);
    c.fillStyle=grad(c.createRadialGradient(sunX,sunY,0,sunX,sunY,radius*4.15),[
      [0,col(4)],[.23,col(3,.94)],[.45,col(3,.5)],[.78,col(2,.2)],[1,col(2,0)]]);
    c.fillRect(0,0,w,h);
    c.fillStyle=vertical(sunY-radius,sunY+radius,[[0,col(4)],[.68,tone(4,3,.24)],[1,col(3)]]);
    circles(sunX,sunY,radius);
    c.globalAlpha=.48;
    c.drawImage(clouds,-w*(.21+.165*sin(t*.048)+.035*shift),h*.05,w*1.42,h*.39);
    c.globalAlpha=.66;
    c.drawImage(clouds,-w*(.21+.16*cos(t*.066)+.045*shift),sunY-radius*.17,w*1.45,h*.178);
    c.globalAlpha=1;
    for(let i=0;i<54;i++){
      const [u,v,z,r]=drops[i],a=sunX+(u-.5)*w+.025*w*sin(.14*t+r*7);
      c.fillStyle=i%3?col(2,.18):col(4,.3);
      c.fillRect(a,sunY+radius*(v*1.32-.25),w*(.025+r*.18),.35+z*1.2);
    }
    function ridge(i,pigment){
      const xo=(x*.022+shift*.053)*i/6;
      c.beginPath();c.moveTo(-w*.1,h);
      const n=ridges[i],near=i>=5;
      const stride=w<390?3:w<700?2:1;
      for(let k=0;k<n.length;k+=stride){
        const [u,e]=n[k],v=u+xo;
        const slope=near?Math.max(.58-u,0)*.54+Math.max(0,u-.74)*1.03:abs(u-.64)*(.235+i*.04);
        const base=near?.78+(i-5)*.12:.513+i*.047;
        const z=base-slope+e*(.041-.002*i)+.018*sin(u*17+phase+i*1.6);
        c.lineTo(v*w,z*h);
      }
      c.lineTo(1.1*w,h);c.closePath();c.fillStyle=pigment;c.fill();
    }
    for(let i=0;i<5;i++){
      const top=i<2?tone(5,6,.13+i*.24,.67):tone(6,7,(i-2)*.42,.92);
      ridge(i,vertical((.29+i*.06)*h,water,[[0,top],[1,tone(3,6,.22+i*.153)]]));
      if(i<3){
        c.fillStyle=grad(c.createRadialGradient(sunX,sunY,0,sunX,sunY,s*.605),[[0,col(3,.68-i*.15)],[1,col(3,0)]]);
        c.fill();
      }
    }
    c.fillStyle=vertical(water,h,[[0,tone(5,3,.32)],[.22,col(6)],[.61,col(7)],[1,col(8)]]);
    c.fillRect(0,water,w,h-water);
    c.save();c.translate(sunX,water);c.scale(1,h/w*1.1);
    c.fillStyle=grad(c.createRadialGradient(0,0,0,0,0,w*.32),[[0,col(4,.91)],[.19,col(3,.72)],[.55,col(2,.28)],[1,col(3,0)]]);
    c.fillRect(-w,0,w*2,w);c.restore();
    for(let i=0;i<3;i++){
      c.fillStyle=i===0?col(7,.38):i===1?col(3,.35):col(4,.92);
      c.beginPath();
      for(let m=0;m<(i===2?390:195);m++){
        const [u,v,z,r]=drops[m+(2-i)*124];
        const dy=v*v,amp=sin(t*(.89+z)+u*46+v*14);
        const depth=water+dy*(h-water);
        const a=i===2?sunX+(u-.5)*w*(.09+dy*.34)+amp*(3+dy*9):u*w+amp*9;
        const width=i===2?w*(.003+r*.027)*(1-.48*dy):w*(.012+r*.12);
        const q=i===2?(1-dy)*(1-abs(u-.5)*1.6)*(.55+.45*amp):.48+dy;
        c.rect(a-width*.5,depth,width,Math.max(0,q)*(.71+dy*3.1)*(.66+z));
      }
      c.fill();
    }
    ridge(5,vertical(h*.4,h*.77,[[0,col(7)],[1,col(8)]]));
    ridge(6,col(8));
    c.fillStyle=vertical(0,h,[[0,col(8,.23)],[.33,col(8,0)],[.64,col(8,0)],[1,col(8,.92)]]);
    c.fillRect(0,0,w,h);
    c.strokeStyle=col(8,.77);c.lineWidth=Math.max(1,s*.0021);c.lineCap='round';
    for(let i=0;i<6;i++){
      const [u,v,z]=drops[70+i];
      const bx=w*(.38+.23*sin(t*.069)+.19*(u-.5)+x*.018);
      const by=h*(.315+.067*(v-.5)+.019*sin(t*.33+u*5+i*.3));
      const size=s*(.005+z*.008),flap=size*(.29+.34*sin(t*3.62+4*z));
      c.beginPath();c.moveTo(bx-size,by-flap);
      c.quadraticCurveTo(bx-size*.5,by-size*.36,bx,by);
      c.quadraticCurveTo(bx+size*.5,by-size*.5,bx+size,by-flap-size*.16);c.stroke()
    }
    c.fillStyle=col(4);
    for(let i=0;i<52;i++){
      const [u,v,z,r]=drops[300+i];
      const cy=(v+t*(.005+z*.004))%1;
      c.globalAlpha=(.2+.22*z+.17*energy)*sin(Math.PI*cy)*(.65+.35*sin(t+r*8));
      circles((u+.017*sin(t*.3+v*21)+.018*x)*w,(1-cy)*h,.28+r*r*1.22);
    }
    c.globalAlpha=.68;c.fillStyle=paper;c.fillRect(0,0,w,h);
    c.restore();
  }
}
function createMotes(canvas){
  const ctx=canvas.getContext('2d'),mask=canvas.ownerDocument.createElement('canvas');
  const {sin,cos,min,max,floor,sqrt}=Math;
  const clamp=v=>min(1,max(0,v));
  let width=0,height=0,word='',start=-9,last=-1,dots=[],pearl;
  function layout(w,h,s,t,reduced){
    const sameSize=width===w&&height===h;
    const old=sameSize&&!reduced?dots:[];
    width=w;height=h;word=s;
    const scale=w<290?3:2;
    mask.width=Math.ceil(w*scale);mask.height=Math.ceil(h*scale);
    const g=mask.getContext('2d',{willReadFrequently:true});
    const chinese=/[一-龥]/.test(s);
    g.font='900 120px Arial, "Microsoft YaHei", "PingFang SC", sans-serif';
    const box=g.measureText(s),left=box.actualBoundingBoxLeft||0;
    const bw=left+box.actualBoundingBoxRight||box.width||120;
    const bh=box.actualBoundingBoxAscent+box.actualBoundingBoxDescent||90;
    const zoom=min(w*.908/bw,h*.835/bh);
    g.translate(scale*((w-bw*zoom)*.5+left*zoom),scale*((h-bh*zoom)*.5+box.actualBoundingBoxAscent*zoom));
    g.scale(scale*zoom,scale*zoom);
    g.fillStyle='#fff';g.fillText(s,0,0);
    const data=g.getImageData(0,0,mask.width,mask.height).data;
    const pitch=max(1.32,zoom*(chinese?4.12:3.62),sqrt(w*h/5200));
    let seed=3783;
    const rnd=()=>(seed=seed*48271%2147483647)/2147483647;
    dots=[];
    for(let i=0,x=pitch*.5;x<w;i++,x+=pitch){
      for(let y=pitch*(i%2?.28:.74);y<h;y+=pitch){
        const a=x+(rnd()-.5)*pitch*.24,b=y+(rnd()-.5)*pitch*.24;
        const coverage=data[4*(floor(b*scale)*mask.width+floor(a*scale))+3];
        if(!(coverage>=87))continue;
        const r=pitch*((pitch<2.12?.323:.283)+.145*rnd())*(.86+.14*coverage/255);
        dots.push({a,b,r,x:a,y:b,dx:0,dy:0,phase:6.283*rnd(),key:rnd()})
      }
    }
    start=old.length?t:-9;
    if(old.length)dots.forEach((p,i)=>{
      const prev=old[floor(i*old.length/dots.length)];
      p.x0=prev.x;p.y0=prev.y
    });
    pearl=ctx.createLinearGradient(w*.16,0,w*.35,h);
    pearl.addColorStop(0,'#fff6e9');pearl.addColorStop(.36,'#fff');
    pearl.addColorStop(.7,'#f2faff');pearl.addColorStop(1,'#c5d1ff')
  }
  return function(w,h,t,text,px,py,hover=0,energy=0,reduced=false){
    if(w<=0||h<=0)return;
    if(text!==word||w!==width||h!==height)layout(w,h,text,t,reduced);
    const dt=min(.085,max(0,t-last));last=t;
    if(reduced){t=0;start=-9;hover=energy=0}
    const progress=(t-start)/.555,reach=min(h*.66,w*.172);
    const damp=reduced?1:1-Math.exp(-dt*17);
    ctx.clearRect(0,0,w,h);ctx.save();ctx.fillStyle=pearl;
    for(let band=0;band<3;band++){
      ctx.globalAlpha=.94+.06*cos(2.2*t+band*2.1);
      for(let i=band;i<dots.length;i+=3){
        const p=dots[i],a=p.a,b=p.b,z=p.phase;
        let x=a,y=b,spread=energy*.049*h;
        if(progress<1&&p.x0!==undefined){
          const u=clamp((progress-.088*a/w-.14*p.key)*1.31),k=u*u*(3-2*u);
          x+=(p.x0-a)*(1-k);y+=(p.y0-b)*(1-k);
          spread+=h*.218*sin(Math.PI*u)*(.25+.75*p.key)
        }
        const u=x-px,v=y-py,dist=sqrt(u*u+v*v)+.002;
        const push=hover&&dist<reach?hover*(1-dist/reach)**2*reach*.46/dist:0;
        p.dx+=(push*u-p.dx)*damp;p.dy+=(push*v-p.dy)*damp;
        const shine=max(0,cos(t*1.55-a*7/w+b/h))**12;
        const spin=t*.95+z;
        const drift=reduced?0:spread+p.r*(.145+.57*shine*p.key);
        p.x=x+p.dx+drift*cos(spin);p.y=y+p.dy+drift*sin(spin);
        const r=p.r*(1+.11*sin(t*2.64+z)+.106*shine);
        if(r<.97)ctx.fillRect(p.x-r*.925,p.y-r*.925,r*1.85,r*1.85);
        else{ctx.beginPath();ctx.arc(p.x,p.y,r,0,6.284);ctx.fill()}
      }
    }
    ctx.restore()
  }
}
const tags=window.KunFilm?.tags||[],count=tags.length,projectSlot=tags.indexOf('My Projects');
const warm=[[255,177,119],[105,220,204],[191,150,255],[255,157,72],[134,198,255],[255,133,159],[159,163,255]];
const wrap=n=>(n%count+count)%count,short=n=>wrap(n+count/2)-count/2;
const {min,max,round,floor,abs,sin,cos,exp}=Math;
const clamp=(n,a=0,b=1)=>max(a,min(n,b)),mix=(a,b,u)=>a+(b-a)*u;
const color=(palette,p)=>{
  const j=floor(p);return palette[wrap(j)].map((v,k)=>round(mix(v,palette[wrap(j+1)][k],p-j))).join(',')
};
let reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const scaleCanvas=(cv,w,h,r)=>{
  const a=round(w*r),b=round(h*r);
  if(cv.width!==a||cv.height!==b){cv.width=a;cv.height=b}
  cv.getContext('2d').setTransform(a/w,0,0,b/h,0,0)
};
function makeButton(parent,name){
  const b=document.createElement('button');
  b.setAttribute('aria-label',name);
  b.type='button';b.className='cursor-interaction';parent.append(b);return b
}

function mountGallery(el,config){
  const {links,start,onPick,play}=config;
  const find=k=>el.querySelector('.'+k);
  const scene=find('kf-stage'),shelf=find('shelf'),dock=find('kf-rail'),lens=find('kf-lens');
  const live=find('voice');
  dock.style.setProperty('--slots',String(count));
  const buttons=[],cards=[],tones=warm,controls={speed:100,amount:100,glass:100};
  const double=document.createElement('span');double.className='double';lens.append(double);
  const coords={x:0,y:0,hover:0},mouse={x:0,y:0,hover:0};
  let t=2.4,p=start,goal=p,active=-1,paused=reduce,zoom=false,cover=0,dirty=true,force=true;
  let W=0,H=0,cw=0,ch=0,tw=0,th=0,tx=0,ty=0,pitch=1,midpoint=.461,dpr=1,prev=0;
  let drag=null,hover=-1,pressed=-1,energy=0,menuOn=false,lastHue='',drawSky,tagMotion=0;
  let slider=p,aim=p,magnify=0,hold=null,under=false,skipScene=false;
  let visible=true,raf=0,wheelSum=0,wheelTime=0,blockedUntil=0;
  function updatePlay(){
    play.innerHTML=svg(paused?'play':'pause');
    play.setAttribute('aria-label',paused?'播放动效':'暂停动效')
  }
  function markCard(i){
    const card=cards[i].button;

      card.setAttribute('aria-current',String(i===active));
      card.setAttribute('aria-label',(i===active?'进入 ':'选择 ')+tags[i])
  }
  function addCard(i){
    const button=document.createElement('a');
    {
      button.href=links[i].url;button.draggable=false;
      button.style.setProperty('--cover-name','kun-print-'+i);
      shelf.append(button)
    }
    button.classList.add('tile');button.dataset.tag=i;
    button.style.setProperty('--cardtone','rgb('+warm[i].join(',')+')');
    const ticks=Array.from({length:1+(count-1)*5},(_,j)=>j===i*5?'<i class="fill"></i>':'<i></i>').join('');
    button.innerHTML='<canvas class="tide" aria-hidden="true"></canvas><span class="soft"></span><span class="serial">0'+(i+1)+'</span><span class="symbol">'+svg(glyphs[i])+'</span><canvas class="dust" aria-hidden="true"></canvas><span class="notches" aria-hidden="true">'+ticks+'</span><span class="expand">'+svg('open')+'</span><span class="glaze"></span>';
    const tide=button.querySelector('.tide'),dust=button.querySelector('.dust');
    if(i===projectSlot){
      button.classList.add('project-cover');
      tide.replaceWith(document.getElementById('project-art').content.cloneNode(true));
    }else if(!drawSky)drawSky=createHorizon(tide);
    const item={button,tide,dust,shine:button.querySelector('.glaze'),lift:0,stamp:-1,printed:false,word:createMotes(dust)};
    button.addEventListener('click',e=>{
      if(e.metaKey||e.altKey||e.ctrlKey||e.shiftKey)return;
      if(e.detail&&skipScene){e.preventDefault();return}
      if(active!==i){e.preventDefault();select(i);return}

    });
    cards.push(item)
  }
  tags.forEach((name,i)=>{
    const icon=makeButton(dock,name);
    icon.innerHTML=svg(glyphs[i]);icon.dataset.tag=i;
    const glassIcon=document.createElement('i');glassIcon.innerHTML=svg(glyphs[i]);double.append(glassIcon);
    buttons.push(icon);
    icon.addEventListener('click',e=>{if(!e.detail)select(i)});
    addCard(i)
  });
  // Only the refracted strokes under the two curved ends can disperse light.
  const fringe=double.cloneNode(true);
  lens.querySelector('.refraction').append(fringe);
  let lastSlider=-1,lastMagnify=-1,lastStretch=-1,lastActive=-1;
  function resize(){
    const w=el.clientWidth,h=el.clientHeight,r=min(2.25,window.devicePixelRatio||1);
    if(!w||!h||W===w&&H===h&&dpr===r)return;
    W=w;H=h;dpr=r;
    const mobile=clamp((720-W)/370),compact=H<400;
    midpoint=compact?.389:.431;
    cw=round(min(670,W*mix(.57,.766,mobile),H*(compact?.96:.93)));
    ch=round(min(H*(compact?.548:.6),cw/mix(1.56,1.095,mobile)));
    pitch=cw*mix(.734,.786,mobile);
    tw=round(cw*.736);th=round(min(ch*.25,tw*.296));tx=cw*.0395;ty=ch*.901-th;
    for(const item of cards){
      const {button,tide,dust}=item;
      button.style.width=cw+'px';button.style.height=ch+'px';
      button.style.setProperty('--tw',tw+'px');button.style.setProperty('--th',th+'px');
      if(tide.isConnected)scaleCanvas(tide,cw,ch,min(1.8,dpr));
      scaleCanvas(dust,tw,th,max(1.65,dpr));
      item.printed=false
    }
    force=true;wake()
  }
  function nameChange(n){
    if(n===active)return;
    active=n;
    for(let k=0;k<tags.length;k++){
      buttons[k].setAttribute('aria-pressed',k===n);

      markCard(k)
    }

    live.textContent=tags[n];
    if(!hold&&!under)aim=n;
    dirty=true
  }
  function select(n,notify=true){
    const next=goal+round(short(n-goal));
    const changed=next!==goal;
    goal=next;if(reduce)p=goal;
    if(!hold&&!under)aim=wrap(goal);
    if(changed)energy=reduce?0:max(energy,.44);
    nameChange(wrap(goal));wake();
    if(notify&&changed)onPick(active,paused)
  }
  function clearHover(){
    hover=-1;mouse.x=mouse.y=mouse.hover=0;dirty=true
  }
  function locate(e){
    const rect=el.getBoundingClientRect();
    mouse.x=clamp((e.clientX-rect.left)*2/W-1,-1,1);mouse.y=clamp((e.clientY-rect.top)*2/H-1,-1,1);
    mouse.hover=1;dirty=true
  }
  function hoverIndex(e){
    const hit=e.target.closest('.tile');
    return hit?Number(hit.dataset.tag):-1
  }
  scene.addEventListener('pointerdown',e=>{
    if(drag||hold||e.button!==0||!W||e.isPrimary===false)return;
    if(e.metaKey||e.shiftKey||e.ctrlKey||e.altKey)return;
    locate(e);pressed=hoverIndex(e);skipScene=false;
    drag={id:e.pointerId,ox:e.clientX,y0:mouse.y,start:p,dx:0,velocity:0,lx:e.clientX,ts:e.timeStamp,slide:false,selected:goal};
    scene.setAttribute('data-press','');
    (e.target.closest('.tile')||scene).setPointerCapture(e.pointerId);

  });
  scene.addEventListener('pointermove',e=>{
    if(!W||hold||e.isPrimary===false)return;
    if(!drag){
      if(e.pointerType!=='touch'){locate(e);hover=hoverIndex(e)}
      return
    }
    if(drag.id!==e.pointerId)return;
    locate(e);
    const dx=drag.ox-e.clientX;
    if(abs(dx)>5){drag.slide=true;skipScene=true}
    if(!drag.slide)return;
    const ms=max(5,e.timeStamp-drag.ts);
    drag.velocity=mix(drag.velocity,(drag.lx-e.clientX)/ms,.56);
    drag.lx=e.clientX;drag.ts=e.timeStamp;
    const distance=pitch;
    drag.dx=clamp(dx/distance,-1.68,1.68);
    p=drag.start+drag.dx;
    energy=reduce?0:min(1,abs(drag.velocity)*.65+.1);
    nameChange(wrap(round(p)))
  });
  function finishDrag(e){
    if(!drag||drag.id!==e.pointerId)return;
    const before=drag;drag=null;pressed=-1;scene.removeAttribute('data-press');
    if(e.pointerType==='touch'||before.slide||e.type!=='pointerup')clearHover();
    if(e.type!=='pointerup'){
      skipScene=true;select(before.selected,false);return
    }
    if(before.slide){
      const toss=e.timeStamp-before.ts<82?clamp(before.velocity*.34,-.44,.44):0;
      const prior=round(before.start);
      let dest=round(p+toss);
      if(dest===prior&&abs(before.dx)>.31)dest+=Math.sign(before.dx);
      select(dest);
    }
    dirty=true
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])scene.addEventListener(name,finishDrag);
  scene.addEventListener('pointerleave',()=>{if(!drag)clearHover()});
  scene.addEventListener('contextmenu',e=>{if(drag)e.preventDefault()});

  function dockCoord(e){
    const rect=dock.getBoundingClientRect();
    return clamp((e.clientX-rect.left-5)*count/(rect.width-10)-.5,0,count-1)
  }
  dock.addEventListener('pointerdown',e=>{
    if(hold||drag||e.button!==0||e.isPrimary===false)return;
    const b=e.target.closest('button');if(!b)return;
    hold={id:e.pointerId};aim=dockCoord(e);dirty=true;
    dock.setAttribute('data-held','');b.setPointerCapture(e.pointerId)
  });
  dock.addEventListener('pointermove',e=>{
    if(drag||hold&&hold.id!==e.pointerId||!hold&&e.pointerType==='touch')return;
    under=e.pointerType!=='touch';aim=dockCoord(e);dirty=true
  });
  function endDock(e){
    if(!hold||hold.id!==e.pointerId)return;
    hold=null;under=false;dock.removeAttribute('data-held');
    const r=dock.getBoundingClientRect();
    if(e.type==='pointerup'&&e.clientY>=r.top-38&&e.clientY<=r.bottom+38&&e.clientX>=r.left-25&&e.clientX<=r.right+25)select(round(dockCoord(e)));
    aim=active;dirty=true
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])dock.addEventListener(name,endDock);
  dock.addEventListener('pointerleave',()=>{under=false;if(!hold)aim=active;dirty=true});

  function drawLens(ease){
    slider=mix(slider,aim,ease);
    if(abs(aim-slider)<.0008)slider=aim;
    magnify=mix(magnify,Number(!!hold||under),ease);
    if(abs(magnify-Number(!!hold||under))<.001)magnify=Number(!!hold||under);
    const stretch=1+min(.1,abs(aim-slider)*.083)+magnify*.04;
    if(slider===lastSlider&&stretch===lastStretch&&magnify===lastMagnify&&active===lastActive)return;
    lastSlider=slider;lastStretch=stretch;lastMagnify=magnify;lastActive=active;
    lens.style.transform='translate('+slider*100+'%,-50%) scale('+stretch+','+(1+magnify*.07)+')';
    lens.style.setProperty('--shine',(64+sin(slider*1.34)*22)+'%');
    double.style.transform=fringe.style.transform='translateX('+(-slider*100/count)+'%)';
    dock.style.setProperty('--x',(slider+.5)*100/count+'%');
    dock.style.setProperty('--mark',String(clamp(abs(slider-active)*2)));
    buttons.forEach((b,i)=>{
      const d=i-slider,fold=clamp(1-abs(d));
      const distortion='perspective(48px) rotateY('+(-d*fold*139)+'deg) scale('+(1-.12*(1-fold))+')';
      double.children[i].style.transform=fringe.children[i].style.transform=distortion;
      b.firstElementChild.style.transform='perspective(44px) translateX('+d*fold*2.5+'px) rotateY('+fold*d*124+'deg) scale('+(1+fold*.09)+')';
      b.firstElementChild.style.opacity=clamp((abs(d)-.19)*2,0,i===active?.97:.78)
    })
  }

  function drawCards(time,ease,depth){
    const x=coords.x,y=coords.y;
    el.style.setProperty('--mx',50+x*16*depth+'%');
    el.style.setProperty('--my',46+y*9*depth+'%');
    const zoomScale=min(W*.92/cw,H*.76/ch);
    let unsettled=false;
    cards.forEach((item,i)=>{
      const {button:b,shine}=item,s=b.style;
      const d=short(i-p),m=abs(d),grab=i===pressed;
      const hot=grab||hover===i&&!drag;
      const strength=reduce?0:grab?1:hot?.78:0;
      item.lift=mix(item.lift,strength,ease);
      if(abs(strength-item.lift)>.001)unsettled=true;
      const l=item.lift;
      const picked=grab&&drag.slide;
      const z=grab?124:Math.round(90-m*25+l*9);
      const visibility=clamp((2.17-m)*3);
      if((!visibility||abs(d)*pitch>W*.5+cw*.77)&&!grab){s.visibility='hidden';return}
      s.visibility='visible';
      if(b.style.zIndex!==String(z))b.style.zIndex=z;
      const gx=d*pitch*(1-.068*min(m,2))*(1+cover*.45);
      const offset=grab?clamp((mouse.y-drag.y0)*H/2,-35,35)*.21:0;
      const scale=(1-min(m,2)*.095*(picked?.34:1)+l*.042)*(1+(zoomScale-1)*cover);
      const bob=(reduce?0:sin(t*.91+i*1.7)*3.4)*(1-l);
      const cx=W*.5+gx+x*(6+5*m)*depth;
      const cy=H*(midpoint+cover*(.537-midpoint))+min(1.6,m)*ch*.095+bob+y*6*depth-l*min(24,H*.045)+offset;
      const mx=clamp(((x+1)*W*.5-cx)/(cw*scale)*2,-1,1);
      const my=clamp(((y+1)*H*.5-cy)/(ch*scale)*2,-1,1);
      const tilt=(d*(W<520?8.7:7.6)*(1-l*.48)+.58*sin(t*.65+i)*(reduce?0:1))*(1-cover);
      const rotY=(-d*11*(1-l*.66)+mx*10*l)*depth;
      const rotX=-my*10*l*depth;
      s.transform='translate3d('+(cx-cw*.5)+'px,'+(cy-ch*.5)+'px,0) perspective(1200px) rotateZ('+tilt+'deg) rotateY('+rotY+'deg) rotateX('+rotX+'deg) scale('+scale+')';
      s.opacity=visibility*(1-.193*min(1,m)*(1-l))*(1-.77*cover*clamp(m));
      item.dust.style.opacity=1-(W<610?.85:.53)*clamp(m)*(1-l);
      if(l>.005){
        s.setProperty('--gx',(50+mx*44)+'%');s.setProperty('--gy',(50+my*42)+'%')
      }
      shine.style.opacity=l*.78;
      const main=m<.57||hot||l>.02;
      const due=!item.printed||force||time-item.stamp>(main?15:112);
      if(drag&&!main&&item.printed&&!force)return;
      if(!due)return;
      const u=i;
      const phase=t+u*1.67;
      const nx=depth*(x*.31+mx*l*.67),ny=depth*(y*.29+my*l*.55);
      if(i===projectSlot){
        const float=paused?0:sin(phase*.88)*.008;
        s.setProperty('--fan-x',(nx*.022*cw).toFixed(2)+'px');
        s.setProperty('--fan-y',((ny*.025+float)*ch).toFixed(2)+'px');
        s.setProperty('--fan-angle',(l*4).toFixed(2)+'deg');
      }else drawSky(item.tide,cw,ch,phase,u,nx,ny,clamp(energy+l*.55));
      if(main||item.lastMain||!item.printed||force){
        item.word(tw,th,t,tags[i],(mx+1)*cw*.5-tx,(my+1)*ch*.5-ty,l,energy*.63,paused||!main)
      }
      item.printed=true;item.stamp=time;item.lastMain=main;
    });
    return unsettled
  }

  function frame(time){
    raf=0;if(menuOn||!visible||document.hidden||!el.isConnected){prev=0;return}
    if(!prev)resize();
    if(!W||!H)return;
    const busy=dirty||(!drag&&abs(p-goal)>.00015)||abs(cover-Number(zoom))>.0002||slider!==aim||abs(magnify-Number(!!hold||under))>.001||abs(coords.x-mouse.x)+abs(coords.y-mouse.y)+abs(coords.hover-mouse.hover)>.002||energy>.001||tagMotion>0;
    if(prev&&!busy&&(paused||time-prev<30)){if(!paused)schedule();return}
    const dt=prev?clamp((time-prev)*.001,.003,.062):.017;
    prev=time;dirty=false;
    const ease=k=>reduce?1:1-exp(-dt*k);
    if(!paused)t+=dt*controls.speed*.01;
    tagMotion-=dt;energy*=exp(-dt*5.6);
    if(!drag){
      p=mix(p,goal,ease(10.7));
      if(abs(p-goal)<.0002)p=goal
    }
    cover=mix(cover,Number(zoom),ease(8.1));
    const depth=reduce?0:controls.amount*.01;
    for(const axis of ['x','y','hover'])coords[axis]=mix(coords[axis],mouse[axis],ease(13));
    const tint=color(tones,p);
    if(lastHue!==tint){
      lastHue=tint;el.style.setProperty('--light',tint);el.style.setProperty('--tint','rgb('+tint+')')
    }
    dirty=drawCards(time,ease(15.6),depth);
    drawLens(ease(23));force=false;
    if(!paused||dirty||busy)schedule()
  }
  play.addEventListener('click',()=>{
    paused=!paused;force=true;updatePlay();wake();config.pause?.(paused)
  });
  el.addEventListener('keydown',e=>{
    if(!menuOn&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();e.stopPropagation();select(goal+(e.key==='ArrowLeft'?-1:1));
      if(e.target.closest('.kf-rail'))buttons[active].focus({preventScroll:true});
      else if(e.target.closest('.tile'))cards[active].button.focus({preventScroll:true})
    }
  });
  scene.addEventListener('wheel',e=>{
    const delta=e.shiftKey&&!e.deltaX?e.deltaY:e.deltaX;
    if(e.ctrlKey||drag||!delta||!e.shiftKey&&abs(delta)<=abs(e.deltaY)*1.25)return;
    e.preventDefault();
    if(e.timeStamp-wheelTime>155)wheelSum=0;
    wheelTime=e.timeStamp;
    if(e.timeStamp<blockedUntil)return;
    wheelSum+=delta*(e.deltaMode===1?14:1);
    if(abs(wheelSum)>46){select(goal+Math.sign(wheelSum));wheelSum=0;blockedUntil=e.timeStamp+400}
  },{passive:false});
  function reset(){
    drag=hold=null;under=false;pressed=-1;
    scene.removeAttribute('data-press');dock.removeAttribute('data-held');
    aim=wrap(goal);nameChange(aim);clearHover();wake()
  }
  window.addEventListener('blur',reset);
  window.addEventListener('pagehide',reset);
  for(const k of ['pointermove','pointerdown','pointerup','pointercancel','pointerleave','lostpointercapture'])el.addEventListener(k,wake,true);
  function wake(){dirty=true;schedule()}
  function schedule(){
    if(!raf&&visible&&!menuOn&&!document.hidden)raf=requestAnimationFrame(frame)
  }
  nameChange(goal);updatePlay();
  if('ResizeObserver' in window)new ResizeObserver(resize).observe(el);
  else window.addEventListener('resize',resize);
  if('IntersectionObserver' in window)new IntersectionObserver(([e])=>{
    visible=e.isIntersecting;prev=0;
    if(visible)wake()
  }).observe(el);
  document.addEventListener('visibilitychange',()=>{prev=0;wake()});
  window.addEventListener('pageshow',()=>{prev=0;wake()});
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change',e=>{
    reduce=e.matches;paused=reduce;updatePlay();force=true;wake()
  });
  resize();
}
const film=window.KunFilm;
if(!film||!document.createElement('canvas').getContext('2d'))return;
const header=document.querySelector('.film-print canvas');
if(header&&film.channel>=0){
  const i=film.channel;
  scaleCanvas(header,420,274,1.7);
  createHorizon(header)(header,420,274,2.4+1.67*i,i,0,0,0);
  header.parentElement.hidden=false;
  header.parentElement.style.setProperty('--cover-name','kun-print-'+i)
}
const host=document.getElementById('kun-vista');
if(!host)return;
const root=document.documentElement,mini=false;
const custom=host,classic=document.querySelector('.collections-section');
const links=[...classic.querySelectorAll('.collection-card')].map(a=>({name:a.querySelector('h3').textContent,url:a.href}));
if(links.length!==tags.length)return;
  const latest = document.querySelector('.latest-section');
  const list = latest.querySelector('.post-grid'),heading = latest.querySelector('h2');
  const browse = latest.querySelector('.text-link');
  const original = {title:heading.textContent, href:browse.href, label:browse.firstChild.textContent};
  const rows = [...list.children];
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
    const portfolio=index===projectSlot;
    const showLatest=portfolio||allPosts||!source.length;
    subject.hidden=portfolio;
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

const play=document.querySelector('[data-vista-pause]');
const nativeDock=document.querySelector('.dock');
const search=document.querySelector('[data-vista-search]');
const trigger=nativeDock.querySelector('[data-search-open]');
const dialog=document.querySelector('.search-dialog');
let fromHeader=false;
if(trigger&&search){
  search.addEventListener('click',()=>{
    fromHeader=true;trigger.click()
  });
  dialog?.addEventListener('close',()=>{
    if(fromHeader||nativeDock.inert)search.focus({preventScroll:true});
    fromHeader=false
  })
}
const view=host.querySelector('.kf');
custom.hidden=false;
mountGallery(view,{start:index,links,play,onPick:pick});
classic.hidden=true;
classic.removeAttribute('id');
const anchor=document.createElement('span');
anchor.id='collections';anchor.setAttribute('aria-hidden','true');latest.prepend(anchor);
heading.replaceChildren(filters);
document.body.classList.add('vista-ready');
play.hidden=false;search.hidden=false;populate();
document.dispatchEvent(new Event('kun:sections'));
function syncNav(){
  const rect=view.getBoundingClientRect();
  const front=rect.bottom>Math.min(window.innerHeight*.54,390);
  nativeDock.setAttribute('aria-hidden',String(front));
  nativeDock.inert=front
}
if('IntersectionObserver' in window){
  new IntersectionObserver(syncNav,{threshold:[0,.15,.25,.35,.45,.55,.65,.75,.85,1]}).observe(view)
}else window.addEventListener('scroll',syncNav,{passive:true});
window.addEventListener('resize',syncNav);
window.addEventListener('pageshow',syncNav);
syncNav();

})();
