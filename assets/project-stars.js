(() => {
  'use strict';
  const projects = new Map();
  document.querySelectorAll('[data-project-stars]').forEach(link => {
    const repo = link.dataset.projectStars;
    const count = link.querySelector('[data-star-count]');
    if (!count || !/^[\w-]+\/[\w.-]+$/.test(repo)) return;
    const key = repo.toLowerCase();
    if (!projects.has(key)) projects.set(key, {repo, links: []});
    const project = projects.get(key);
    project.links.push({link, count});
    if (/^\d+$/.test(link.dataset.snapshot)) project.snapshot = Number(link.dataset.snapshot);
  });
  if (!projects.size) return;

  // Share recent results across visits and spread the anonymous API budget over all projects.
  const lifetime = 120000 * projects.size;
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const storageKey = key => 'kun:stars:' + key;
  function read(key) {
    try { return JSON.parse(localStorage.getItem(storageKey(key))); } catch { return null; }
  }
  function save(key, data) {
    try { localStorage.setItem(storageKey(key), JSON.stringify(data)); } catch {}
  }
  function show(project, state) {
    const value = project.result?.value ?? project.snapshot;
    const number = valid(value) ? value.toLocaleString('zh-CN') : '—';
    const label = project.repo + ' · GitHub Stars ' + number + ' · ' + state;
    project.links.forEach(({link, count}) => {
      count.textContent = number;
      link.title = label;
      link.setAttribute('aria-label', label);
    });
  }
  function fallback(project) {
    if (project.result) show(project, '缓存，暂时无法更新');
    else show(project, valid(project.snapshot) ? '发布时快照，暂时无法更新' : '暂不可用');
  }
  for (const project of projects.values()) {
    if (valid(project.snapshot)) show(project, '发布时快照');
  }

  let pausedUntil = 0, busy = false;
  async function load(key, project) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch('https://api.github.com/repos/' + project.repo, {
        signal: controller.signal, credentials: 'omit', cache: 'no-cache'
      });
      if (response.status === 403 || response.status === 429) {
        const retry = Number(response.headers.get('Retry-After')) * 1000;
        const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000;
        pausedUntil = Math.max(Date.now() + (retry || 120000), reset || 0);
        save('pause', pausedUntil);
      }
      if (!response.ok) throw new Error('GitHub unavailable');
      const value = (await response.json()).stargazers_count;
      if (!valid(value)) throw new Error('Invalid star count');
      project.result = {value, time: Date.now()};
      save(key, project.result);
      show(project, '已从 GitHub 更新');
    } catch {
      project.retryAt = Date.now() + 60000;
      fallback(project);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      pausedUntil = Math.max(pausedUntil, Number(read('pause')) || 0);
      for (const [key, project] of projects) {
        if (document.hidden) break;
        const saved = read(key), now = Date.now();
        if (valid(saved?.value) && valid(saved.time) && saved.time <= now &&
            saved.time > (project.result?.time ?? 0)) {
          project.result = saved;
          show(project, '缓存');
        }
        if ((project.result && now - project.result.time < lifetime) || now < project.retryAt) continue;
        if (now < pausedUntil || navigator.onLine === false) {
          fallback(project);
          continue;
        }
        await load(key, project);
      }
    } finally {
      busy = false;
    }
  }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', refresh);
  setInterval(refresh, 30000);
  refresh();
})();
