(() => {
  'use strict';
  const viewer = document.getElementById('work-viewer');
  const photo = viewer.querySelector('.viewer-photo');
  const image = photo.querySelector('img');
  const zoom = viewer.querySelector('[data-zoom]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let current;

  function fullSize(full) {
    viewer.toggleAttribute('data-full', full);
    zoom.setAttribute('aria-pressed', String(full));
    zoom.setAttribute('aria-label', full ? '适应屏幕' : '查看原图大小');
    if (full) {
      photo.scrollLeft = (photo.scrollWidth - photo.clientWidth) / 2;
      photo.scrollTop = (photo.scrollHeight - photo.clientHeight) / 2;
    }
  }
  function display(group) {
    const slide = group.shots[group.index];
    fullSize(false);
    image.src = slide.href;
    image.alt = slide.querySelector('img').alt;
    viewer.querySelector('.viewer-top span').textContent = slide.dataset.label;
    viewer.querySelector('.viewer-bottom span').textContent = (group.index + 1) + ' / ' + group.shots.length;
    viewer.querySelector('.viewer-bottom').hidden = group.shots.length < 2;
  }
  function arrows(event, group) {
    if (event.altKey || event.metaKey || event.ctrlKey || !group) return;
    const dir = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (dir && !viewer.hasAttribute('data-full')) {
      event.preventDefault();
      group.select(group.index + dir);
    }
  }

  // Use the original link as the capture target so a tap stays a click.
  function swipe(surface, getGroup) {
    let start, suppress = false;
    surface.addEventListener('dragstart', e => e.preventDefault());
    surface.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0 || viewer.hasAttribute('data-full')) return;
      suppress = false;
      start = {x:e.clientX, y:e.clientY, id:e.pointerId};
      e.target.setPointerCapture(e.pointerId);
    });
    surface.addEventListener('pointercancel', () => { start = null; });
    surface.addEventListener('pointerup', e => {
      if (e.pointerId !== start?.id) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      start = null;
      suppress = Math.hypot(dx, dy) > 9;
      const group = getGroup();
      if (group && Math.abs(dx) > 32 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        group.select(group.index - Math.sign(dx));
      }
    });
    surface.addEventListener('click', e => {
      if (suppress && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
      suppress = false;
    }, true);
  }

  document.querySelectorAll('[data-showcase]').forEach(root => {
    const art = root.querySelector('.work-art');
    const shots = [...root.querySelectorAll('.work-shot')];
    const buttons = [...root.querySelectorAll('[data-index]')];
    const caption = root.querySelector('.work-caption');
    if (!shots.length) return;
    const group = {
      index: 0, shots,
      select(index) {
        const i = (index + shots.length) % shots.length;
        const dir = Math.sign(index - group.index);
        const refocus = shots[group.index] === document.activeElement;
        group.index = i;
        shots.forEach((shot, j) => {
          shot.hidden = i !== j;
          buttons[j].setAttribute('aria-pressed', String(i === j));
        });
        caption.textContent = shots[i].dataset.label;
        if (viewer.open) return display(group);
        if (refocus) shots[i].focus({preventScroll:true});
        if (dir && !reduced.matches) {
          shots[i].animate?.([{opacity:.5,transform:'translateX(' + dir * 12 + 'px)'},{opacity:1,transform:'none'}], {duration:300,easing:'cubic-bezier(.22,.78,.15,1)'});
        }
      }
    };
    group.select(0);
    root.querySelector('.work-controls').hidden = shots.length < 2;
    root.addEventListener('keydown', e => arrows(e, group));
    root.querySelectorAll('[data-step]').forEach(btn => {
      btn.addEventListener('click', () => group.select(group.index + Number(btn.dataset.step)));
    });
    buttons.forEach((btn, i) => btn.addEventListener('click', () => group.select(i)));
    shots.forEach(shot => {
      shot.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !viewer.showModal) return;
        e.preventDefault();
        current = group;
        display(group);
        viewer.showModal();
      });
    });
    swipe(art, () => group);
    art.addEventListener('pointermove', e => {
      if (reduced.matches || e.pointerType !== 'mouse') return;
      const r = art.getBoundingClientRect();
      art.style.setProperty('--px', ((e.clientX-r.left)/r.width-.5)*13 + 'px');
      art.style.setProperty('--py', ((e.clientY-r.top)/r.height-.5)*10 + 'px');
    });
    art.addEventListener('pointerleave', () => {
      art.style.removeProperty('--px');
      art.style.removeProperty('--py');
    });
  });

  viewer.querySelectorAll('[data-step]').forEach(btn => {
    btn.addEventListener('click', () => current.select(current.index + Number(btn.dataset.step)));
  });
  viewer.addEventListener('keydown', e => arrows(e, current));
  viewer.addEventListener('close', () => {
    fullSize(false);
    current?.shots[current.index].focus({preventScroll:true});
    current = null;
  });
  viewer.querySelector('[data-close]').addEventListener('click', () => viewer.close());
  photo.addEventListener('click', e => {
    if (e.target === photo) viewer.close();
  });
  for (const button of [image, zoom]) {
    button.addEventListener('click', () => fullSize(!viewer.hasAttribute('data-full')));
  }
  swipe(photo, () => current);
})();
