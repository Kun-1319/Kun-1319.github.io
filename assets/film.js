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
  const get = key => {try{return sessionStorage.getItem(key)}catch{return null}};
  const save = (key,value) => {try{sessionStorage.setItem(key,value)}catch{}};
  const home = !!document.querySelector('.edit-stage');
  const previous=tags.indexOf(get('kun-strip-channel'));
  let channel = !still && own >= 0 ? own : Math.max(0,previous);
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
  window.KunFilm={tags,select,updateList,returning,get channel(){return channel}};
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
    intro(title?.querySelector('h1')||document.querySelector('.post-title'),labelIn,480,55);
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
    if(!motion()||!a.matches('.kb-print[aria-current=true]'))return;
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
