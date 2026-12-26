/* Film contact sheet, page accents and reading motion. */
(() => {
  'use strict';
  const root = document.documentElement;
  const still = !!root.dataset.still;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const motion = () => !still && !reduced.matches;
  const ease = 'cubic-bezier(.2,.82,.2,1)';
  const tags = ['CTFHub','Bugku','课外拓展','Pikachu','SQLi-Labs','Upload-Labs'];
  const captions = ['CTFHub','Bugku','课外拓展','pikachu','sqli-lab','upload-lab'];
  // Sample colours of the warm horizon, contour lines, planet, sunflower, aurora and ribbon.
  const inks = ['#ff966a','#58d6c7','#aa90ff','#ffbc52','#739eff','#ff7c99'];
  const title = document.querySelector('.collection-header');
  const own = tags.indexOf(title?.dataset.channel);
  const inPost=document.querySelector('.post-header .eyebrow')?.textContent.split('/').map(x=>x.trim())||[];
  const subjectIndex=tags.findIndex(name=>inPost.includes(name));
  const get = key => {try{return sessionStorage.getItem(key)}catch{return null}};
  const save = (key,value) => {try{sessionStorage.setItem(key,value)}catch{}};
  const home = !!document.querySelector('.edit-stage');
  const previous=tags.indexOf(get('kun-strip-channel'));
  let channel = own>=0 ? own : subjectIndex>=0 ? subjectIndex : Math.max(0,previous);
  if (home && !still && Number.isInteger(history.state?.kunCover) && inks[history.state.kunCover]) channel=history.state.kunCover;
  if(still)channel=0;
  function select(i){
    if(!inks[i])return;
    channel=i;
    root.style.setProperty('--film-ink',inks[i]);
    if(still)return;
    if(home||own>=0)save('kun-strip-channel', tags[i]);
  }
  select(channel);
  const animations=new WeakMap();
  function intro(el,frames,duration,delay=0){
    if(!motion()||!el?.animate)return;
    animations.get(el)?.cancel();
    const anim=el.animate(frames,{duration,delay,easing:ease,fill:'backwards'});
    animations.set(el,anim);
  }
  const rise=[{opacity:.05,transform:'translateY(16px)'},{opacity:1,transform:'translateY(0)'}];
  const labelIn=[{opacity:.18,transform:'translateY(9px) scale(.965)'},{opacity:1,transform:'translateY(0) scale(1)'}];
  const reading=typeof IntersectionObserver==='function' ? new IntersectionObserver(entries=>{
    let n=0;
    for(const entry of entries){
      if(!entry.isIntersecting)continue;
      const el=entry.target;
      reading.unobserve(el);
      const delay=Math.min(n++,5)*47;
      if(el.classList.contains('section-heading')){
        intro(el,labelIn,470,delay);
        el.classList.add('film-arrived');
      }else if(el.matches('.archive-item')){
        intro(el,rise,480,delay+60);
      }else{
        intro(el,rise,435,delay);
      }
    }
  },{threshold:.04,rootMargin:'0px 0px -26px'}) : null;
  const observe=el=>{if(!still && el)reading?.observe(el)};
  if(!still){
    document.querySelectorAll('.archive-item,.tag-section>h2,.latest-section .section-heading,.tag-cloud,.post-tags,.archive-controls').forEach(observe);
  }
  let previousRows=[],lastSubject='',lastMode='',filters;
  const moveRule = ()=>{
    if(!filters?.isConnected)return;
    const active=filters.querySelector('[aria-pressed=true]');
    filters.style.setProperty('--rule-x',active.offsetLeft+'px');
    filters.style.setProperty('--rule-w',active.offsetWidth+'px');
  };
  const ruleObserver=typeof ResizeObserver==='function'?new ResizeObserver(moveRule):null;
  function updateList(list,buttons,browse,first){
    if(!filters){
      filters=buttons;
      ruleObserver?.observe(filters);
      for(const b of filters.children)ruleObserver?.observe(b);
    }
    const subject=buttons.firstElementChild;
    const current=subject.getAttribute('aria-pressed');
    const change=lastSubject!==subject.textContent;
    if(motion()&&!first&&(change||lastMode!==current)){
      intro(change?subject:buttons.querySelector('[aria-pressed=true]'),labelIn,365);
      intro(browse,[{opacity:.2,transform:'translateY(5px)'},{opacity:1,transform:'none'}],315);
    }
    lastMode=current;lastSubject=subject.textContent;
    moveRule();
    previousRows.forEach(el=>reading?.unobserve(el));
    previousRows=Array.from(list.querySelectorAll('.post-card-link'));
    list.toggleAttribute('data-numbered',current==='true');
    previousRows.forEach((a,i)=>{
      a.style.setProperty('--row-ink',inks[captions.indexOf(a.querySelector('.eyebrow').textContent.trim())] || 'var(--film-ink)');
      if(current==='true'){
        const stamp=document.createElement('span');
        stamp.className='film-number';stamp.setAttribute('aria-hidden','true');
        stamp.textContent=String(i+1).padStart(2,'0');
        const meter=document.createElement('i');meter.append(document.createElement('i'));
        stamp.append(meter);
        a.querySelector('.card-top').append(stamp);
      }
      observe(a);
    });
  }
  const returning=home && previous>=0 && (history.state?.kunCover!=null || (document.referrer.startsWith(location.origin+'/') && document.referrer!==location.origin+'/'));
  window.KunFilm={tags,inks,select,updateList,returning,get channel(){return channel}};
  if(still)return;
  // Tag links keep normal anchor and history behaviour.
  function spotlight(){
    if(!location.hash || !motion())return;
    let id;
    try{id=decodeURIComponent(location.hash.slice(1))}catch{return}
    const target=document.getElementById(id);
    if(!target?.matches('.tag-section h2'))return;
    const play=()=>{
      intro(target,[{opacity:.24,transform:'translateX(-9px)'},{opacity:1,transform:'translateX(0)'}],450);
      const rows=target.parentElement.querySelectorAll('li');
      for(let i=0;i<Math.min(6,rows.length);i++)intro(rows[i],rise,360,i*45+40);
    };
    if(!reading){play();return}
    const onView=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){onView.disconnect();if(target.matches(':target'))play()}
    });
    onView.observe(target);
    window.addEventListener('hashchange',()=>onView.disconnect(),{once:true});
  }
  if(document.querySelector('.tag-cloud')){
    window.addEventListener('hashchange',spotlight);
    spotlight();
  }
  const archive=document.querySelector('.archive-section');
  archive?.addEventListener('change',e=>{
    if(!e.target.matches('select')||!motion())return;
    const shown=archive.querySelectorAll('.archive-item:not([hidden])');
    for(let i=0;i<Math.min(6,shown.length);i++)intro(shown[i],rise,345,i*38);
  });
  if(motion()){
    intro(title?.querySelector('h1')||(!('onpagereveal' in window)&&document.querySelector('.post-title')),labelIn,480,55);
    intro(title?.querySelector('.page-description'),rise,420,130);
  }
  const isLocalPage=location.protocol==='https:'||location.protocol==='http:';
  const remember=()=>{
    if(!isLocalPage || !home)return;
    try{history.replaceState({...history.state,kunCover:channel},'')}catch{}
  };
  document.addEventListener('click',e=>{
    const a=e.target.closest('a');
    if(!a||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||a.target==='_blank')return;
    if(!home||a.origin!==location.origin)return;
    remember();
    if(!motion()||!a.matches('.kb-print[aria-current=true], #kun-vista .tile[aria-current=true]'))return;
    const b=(a.querySelector('.kb-face')||a).getBoundingClientRect();
    save('kun-journey',JSON.stringify({to:a.pathname,x:b.left,y:b.top,w:b.width,h:b.height,stamp:Date.now()}));
  });
  // Native same-origin page transitions share the print. When unavailable, animate
  // the arriving print from the source bounds without delaying or intercepting a link.
  if(own>=0){
    // pageshow can run before pagereveal. Wait for the latter when available to
    // avoid applying a second transform to the incoming shared element.
    function arrive(transition){
      let start;
      try{start=JSON.parse(get('kun-journey'))}catch{}
      save('kun-journey','');
      if(transition || !motion() || start?.to!==location.pathname || Date.now()-start.stamp>4000)return;
      const a=title.querySelector('.film-print'),b=a.getBoundingClientRect();
      if(!b.width || !b.height)return;
      const dx=start.x-b.left,dy=start.y-b.top;
      intro(a,[{transformOrigin:'0 0',transform:'translate('+dx+'px,'+dy+'px) scale('+start.w/b.width+','+start.h/b.height+')'},
        {transformOrigin:'0 0',transform:'translate(0,0) scale(1)'}],535);
    }
    if('onpagereveal' in window)window.addEventListener('pagereveal',event=>arrive(event.viewTransition),{once:true});
    else window.addEventListener('pageshow',event=>arrive(event.persisted),{once:true});
  }
})();

/* Keep real links, browser history and native scroll restoration in charge. */
;(() => {
  'use strict';
  const root=document.documentElement;
  const film=window.KunFilm;
  if(!film||root.dataset.look!=='strip'||root.dataset.still)return;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const description=document.querySelector('.hero-description');
  if(description?.textContent.includes(' · ')){
    const [school,major]=description.textContent.split(' · ');
    const second=document.createElement('span');
    second.className='description-break';
    second.textContent=major;
    description.replaceChildren(school,second);
  }
  const list=document.querySelector('.latest-section,.archive-section');
  if(list){
    let marked;
    const clear=()=>{
      if(marked)marked.style.removeProperty('view-transition-name');
      marked=null;
    };
    const mark=href=>{
      if(!href||motion.matches)return;
      const link=Array.from(list.querySelectorAll('.post-card-link')).find(a=>a.href===href);
      const title=link?.querySelector('h3');
      if(!title)return;
      clear();
      marked=title;
      marked.style.viewTransitionName='kun-headline';
    };
    window.addEventListener('pageswap',event=>{
      if(event.viewTransition){
        mark(event.activation?.entry?.url);
        event.viewTransition.finished.then(clear,clear);
      }
    });
    window.addEventListener('pagereveal',event=>{
      if(event.viewTransition){
        mark(window.navigation?.activation?.from?.url);
        event.viewTransition.finished.then(clear,clear);
      }
    });
  }
  // Use the six cover colours consistently, even when a reader opens a deep link.
  const paths=['ctfhub','bugku','extracurricular','pikachu','sqli-labs','upload-lab'];
  const swatches=film.inks;
  const menu=document.querySelector('.nav-links');
  menu?.querySelectorAll('a').forEach(link=>{
    const index=paths.indexOf(new URL(link.href).pathname.split('/').filter(Boolean).pop());
    if(index>=0)link.style.setProperty('--mark',swatches[index]);
  });
  const search=document.querySelector('.search-dialog');
  if(search){
    const field=search.querySelector('input');
    const results=search.querySelector('.search-results');
    field.addEventListener('input',()=>{results.scrollTop=0});
    field.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||e.isComposing||!field.value.trim())return;
      const best=results.querySelector('li:not([hidden]) a');
      if(best){e.preventDefault();best.click()}
    });
  }
})();

/* Enlarge only standalone article images. Keep linked images and code samples intact. */
;(() => {
  'use strict';
  const photos=[...document.querySelectorAll('.post-content img')].filter(img=>
    !img.closest('a,button,pre,code,[role=button]')&&!img.hasAttribute('usemap'));
  if(!photos.length || !window.HTMLDialogElement?.prototype.showModal)return;
  const dialog=document.createElement('dialog');
  dialog.className='kun-viewer';
  dialog.setAttribute('aria-label','查看图片');
  dialog.innerHTML='<img draggable="false" alt=""><div>'+
    '<button type="button" aria-label="放大"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6"/><path class="kun-plus" d="M10 7v6"/></svg></button>'+
    '<button type="button" aria-label="关闭" autofocus><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M5 19 19 5"/></svg></button></div>';
  document.body.append(dialog);
  const image=dialog.querySelector('img'),[zoom,close]=dialog.querySelectorAll('button');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const fingers=new Map();
  const clamp=(v,n)=>Math.max(-n,Math.min(v,n));
  let source,anim,gesture,closing=false,w,h,cx,cy,x,y,k,lastTap=-Infinity;
  function paint(instant=true){
    anim?.cancel();
    const from=image.style.transform;
    const to='translate3d('+x+'px,'+y+'px,0) scale('+k+')';
    image.style.transform=to;
    if(!instant)animate(from,to,205);
    if(dialog.hasAttribute('data-zoom')!==(k>1)){
      dialog.toggleAttribute('data-zoom',k>1);
      zoom.setAttribute('aria-label',k>1?'还原':'放大');
    }
  }
  function animate(from,to,duration){
    if(motion.matches||!image.animate)return;
    anim=image.animate([{transform:from},{transform:to}],{duration,easing:'cubic-bezier(.2,.8,.2,1)'});
    return anim;
  }
  function fit(preserve=false){
    const keep=preserve&&k>1&&w&&h;
    const u=keep?x/w:0,v=keep?y/h:0;
    fingers.clear();gesture=null;
    dialog.style.removeProperty('--shade');
    cx=dialog.clientWidth/2;cy=dialog.clientHeight/2;
    w=image.offsetWidth;h=image.offsetHeight;
    if(!keep)k=1;
    pan(u*w,v*h);paint();
  }
  function thumb(){
    const r=source.getBoundingClientRect();
    return 'translate3d('+(r.left+r.width/2-cx)+'px,'+(r.top+r.height/2-cy)+'px,0) scale('+
      (r.width/w)+','+(r.height/h)+')';
  }
  function open(img){
    if(dialog.open||!img.naturalWidth)return;
    source=img;lastTap=-Infinity;
    image.alt=img.alt||'文章图片';
    image.src=img.currentSrc||img.src;
    document.documentElement.classList.add('kun-viewing');
    dialog.setAttribute('data-fade','');
    dialog.showModal();fit();
    if(w&&h)animate(thumb(),image.style.transform,295);
    dialog.removeAttribute('data-fade');
  }
  function dismiss(){
    if(closing||!dialog.open)return;
    closing=true;
    dialog.setAttribute('data-fade','');
    const from=getComputedStyle(image).transform;
    anim?.cancel();
    const back=w&&h&&animate(from,thumb(),220);
    if(back)back.onfinish=()=>dialog.close();
    else dialog.close();
  }
  dialog.addEventListener('close',()=>{
    document.documentElement.classList.remove('kun-viewing');
    closing=false;fingers.clear();anim?.cancel();image.removeAttribute('src');
    source.focus({preventScroll:true});
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
  close.onclick=dismiss;
  window.addEventListener('resize',()=>{if(dialog.open&&!closing)fit(true)});
  image.onload=()=>{if(dialog.open&&!closing&&(!w||!h))fit()};
  function pan(a,b){
    x=clamp(a,Math.max(0,w*k/2-cx+10));
    y=clamp(b,Math.max(0,h*k/2-cy+10));
  }
  function toggle(a=0,b=0){
    if(closing||fingers.size)return;
    k=k>1?1:Math.min(4,Math.max(2,source.naturalWidth/w));
    pan(a*(1-k),b*(1-k));paint(false);
  }
  zoom.onclick=()=>toggle();
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation();
    if(closing||fingers.size)return;
    const dir={ArrowLeft:[1,0],ArrowRight:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
    if(dir&&k>1){e.preventDefault();pan(x+dir[0]*50,y+dir[1]*50);paint()}
    if(!e.ctrlKey&&!e.metaKey&&['+','=','-','0'].includes(e.key)){
      e.preventDefault();
      if((e.key==='+'||e.key==='=')===(k===1))toggle();
    }
  });
  // Pinch around the point under the fingers, not the centre of the viewport.
  function measure(){
    const [a,b=a]=fingers.values();
    return {a:(a.x+b.x)/2-cx,b:(a.y+b.y)/2-cy,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function start(tap){
    gesture={...measure(),x,y,k,tap};
  }
  dialog.onpointerdown=e=>{
    if(e.button!==0||closing||fingers.size>=2||e.target.closest('button,div'))return;
    dialog.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    start(fingers.size===1);
    gesture.outside=e.target===dialog;
  };
  dialog.onpointermove=e=>{
    if(closing||!fingers.has(e.pointerId))return;
    fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    const {a,b,d}=measure(),g=gesture,dx=a-g.a,dy=b-g.b;
    if(g.tap&&Math.hypot(dx,dy)<6)return;
    g.tap=false;
    if(fingers.size===2||k>1){
      dialog.style.removeProperty('--shade');
      k=Math.min(6,Math.max(1,g.k*d/g.d));
      pan(a-(g.a-g.x)*k/g.k,b-(g.b-g.y)*k/g.k);
    }else{
      x=dx*.1;y=Math.max(0,dy);
      dialog.style.setProperty('--shade',String(Math.max(.28,.94-y/cy)));
    }
    paint();
  };
  function release(e){
    if(!fingers.delete(e.pointerId)||closing)return;
    if(fingers.size){start(false);return}
    const up=e.type==='pointerup';
    if(k===1&&up&&y>Math.min(110,cy*.26)){dismiss();return}
    if(gesture.tap&&up){
      if(gesture.outside){dismiss();return}
      if(e.timeStamp-lastTap>280)toggle(gesture.a,gesture.b);
      lastTap=e.timeStamp;
    }else if(k===1){
      x=y=0;dialog.style.removeProperty('--shade');paint(false);
    }
  }
  dialog.onpointerup=dialog.onpointercancel=dialog.onlostpointercapture=release;
  for(const img of photos){
    const enhance=()=>{
      if(img.naturalWidth<48||img.naturalHeight<32)return;
      img.setAttribute('data-enlarge','');
      img.setAttribute('role','button');img.tabIndex=0;
      img.setAttribute('aria-haspopup','dialog');
      img.setAttribute('aria-label','查看大图 '+img.alt);
      img.addEventListener('click',()=>open(img));
      img.addEventListener('keydown',e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();open(img)}
      });
    };
    if(img.complete)enhance();else img.addEventListener('load',enhance,{once:true});
  }
})();
