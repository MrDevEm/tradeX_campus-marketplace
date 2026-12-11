/** Mobile information routes reuse the actual desktop content, without duplicating IDs. */
export function initMobileInformation(): void {
  const mobile = window.matchMedia('(max-width: 767px)');
  const routes: Record<string, { title: string; sections: string[]; target?: string }> = {
    '#about': { title: 'About TradeX', sections: ['community'] },
    '#community': { title: 'About TradeX', sections: ['community'] },
    '#how-it-works': { title: 'How TradeX works', sections: ['how-it-works', 'activities'] },
    '#activities': { title: 'Ways to trade', sections: ['how-it-works', 'activities'], target: 'activities' },
    '#safety': { title: 'Campus safety', sections: ['community'], target: 'safety' },
  };
  const sections = ['how-it-works', 'activities', 'community'].map(id => document.getElementById(id)).filter((el): el is HTMLElement => Boolean(el));
  const homes = new Map<HTMLElement, Comment>();
  sections.forEach(section => { const marker = document.createComment(`home of ${section.id}`); section.before(marker); homes.set(section, marker); });
  const view = document.createElement('section');
  view.id = 'campus-info-view'; view.hidden = true;
  view.setAttribute('aria-labelledby', 'campus-info-title');
  view.innerHTML = '<header class="campus-info-header"><button type="button" class="btn-view-listing" id="campus-info-back">Back to marketplace</button><h1 id="campus-info-title" tabindex="-1"></h1></header><div id="campus-info-content"></div>';
  document.body.appendChild(view);
  const content = view.querySelector<HTMLElement>('#campus-info-content')!;
  const title = view.querySelector<HTMLElement>('#campus-info-title')!;
  let active = '', priorOverflow = '', returnFocus: HTMLElement | null = null;
  const background = [...document.querySelectorAll<HTMLElement>('#stage, #categories, #marketplace, .footer-wrap, #campus-mobile-note')];
  function restore() { sections.forEach(section => homes.get(section)?.after(section)); }
  function render() {
    const route = routes[location.hash];
    if (!mobile.matches || !route) {
      restore(); view.hidden = true;
      if (active) { document.body.style.overflow = priorOverflow; background.forEach(el => { el.inert = false; }); returnFocus?.focus({ preventScroll: true }); }
      active = '';
      if (!mobile.matches && route) document.getElementById(route.target || route.sections[0])?.scrollIntoView();
      return;
    }
    if (active === location.hash) return;
    if (!active) { priorOverflow = document.body.style.overflow; returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null; }
    restore(); route.sections.forEach(id => { const section = document.getElementById(id); if (section) content.appendChild(section); });
    active = location.hash; title.textContent = route.title;
    view.hidden = false; document.body.style.overflow = 'hidden'; background.forEach(el => { el.inert = true; });
    view.scrollTop = 0; title.focus({ preventScroll: true });
    if (route.target) document.getElementById(route.target)?.scrollIntoView({ block: 'start' });
  }
  document.addEventListener('click', event => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    const href = link?.getAttribute('href');
    if (!mobile.matches || !href || !routes[href] || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== href) history.pushState({ campusInfo: true }, '', href);
    // Let the navigation drawer release its scroll lock before this view acquires it.
    queueMicrotask(render);
  }, true);
  view.querySelector('#campus-info-back')?.addEventListener('click', () => {
    if (history.state?.campusInfo) history.back();
    else { history.replaceState(null, '', '#marketplace'); render(); document.getElementById('marketplace')?.scrollIntoView(); }
  });
  view.addEventListener('keydown', event => {
    if (event.key === 'Escape') (view.querySelector('button') as HTMLButtonElement).click();
    // The information view replaces the mobile page for keyboard users too.
    if (event.key === 'Tab') {
      const focusable = [...view.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]')].filter(el => el.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === title)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  });
  window.addEventListener('hashchange', render); window.addEventListener('popstate', render); mobile.addEventListener('change', render);
  render();

}
