window.AppShell = (() => {
  const byId = id => document.getElementById(id);
  const sidebar = byId('appSidebar');
  const backdrop = byId('drawerBackdrop');
  const bottomNav = document.querySelector('.mobile-nav');
  const more = byId('mobileMore');
  const shortcuts = [...bottomNav.querySelectorAll('[data-page]')];
  const header = document.querySelector('.app-header');
  const main = document.querySelector('main');
  const headerToggle = header.querySelector('[data-sidebar-toggle]');
  const items = [...sidebar.querySelectorAll('[data-page]')];
  const account = byId('accountMenu');
  const accountToggle = account.querySelector('summary');
  const desktop = matchMedia('(min-width: 1024px)');
  const mobile = matchMedia('(max-width: 767px)');
  const preference = 'suanjai:sidebar-collapsed';
  const tooltip = document.createElement('div');
  tooltip.className = 'shell-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('aria-hidden', 'true');
  document.body.append(tooltip);

  let collapsed = false;
  let drawerOpen = false;
  let drawerTrigger = headerToggle;
  let gated = false;
  try { collapsed = localStorage.getItem(preference) === 'true'; } catch { /* Storage is optional. */ }

  const version = document.querySelector('meta[name="app-version"]').content;
  byId('sidebarVersion').textContent = version.startsWith('__') ? '' : 'V' + version;

  function updateNavigation() {
    const rail = desktop.matches ? collapsed : !mobile.matches && !drawerOpen;
    document.body.dataset.sidebarCollapsed = String(collapsed);
    document.body.dataset.drawerOpen = String(drawerOpen);
    backdrop.hidden = !drawerOpen;
    bottomNav.hidden = !mobile.matches;
    bottomNav.inert = gated || drawerOpen;
    more.setAttribute('aria-expanded', String(drawerOpen));
    header.inert = main.inert = gated || drawerOpen;
    sidebar.inert = gated || (mobile.matches && !drawerOpen);
    headerToggle.setAttribute('aria-expanded', String(desktop.matches ? !collapsed : drawerOpen));
    headerToggle.setAttribute('aria-label', desktop.matches && !collapsed ? 'ย่อเมนูหลัก' : 'เปิดเมนูหลัก');
    items.forEach(item => {
      item.setAttribute('aria-label', item.querySelector('.nav-label').textContent);
      item.dataset.tooltip = rail ? item.getAttribute('aria-label') : '';
    });
    tooltip.hidden = true;
  }

  function closeDrawer(restoreFocus = false) {
    if (!drawerOpen) return;
    drawerOpen = false;
    updateNavigation();
    if (restoreFocus && !gated) (drawerTrigger === more && !mobile.matches ? headerToggle : drawerTrigger).focus();
  }

  function toggleSidebar(event) {
    if (desktop.matches) {
      collapsed = !collapsed;
      try { localStorage.setItem(preference, String(collapsed)); } catch { /* Keep the in-memory setting. */ }
      updateNavigation();
    } else if (drawerOpen) {
      closeDrawer(true);
    } else {
      account.open = false;
      drawerTrigger = event.currentTarget;
      drawerOpen = true;
      updateNavigation();
      items[0].focus();
    }
  }

  function setPage(page) {
    const menuPage = page === 'gardenEditor' ? 'gardens' : page === 'orderEditor' ? 'customers' : page;
    for (const shortcut of shortcuts) {
      if (shortcut.dataset.page === menuPage) shortcut.setAttribute('aria-current', 'page');
      else shortcut.removeAttribute('aria-current');
    }
    more.classList.toggle('is-current', !shortcuts.some(shortcut => shortcut.dataset.page === menuPage));
    const current = items.find(item => item.dataset.page === menuPage);
    for (const item of items) {
      if (item === current) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    byId('appPageName').textContent = (page === 'gardenEditor' ? byId('gardenFormTitle').textContent : page === 'orderEditor' ? byId('deliveryFormTitle').textContent : current?.getAttribute('aria-label')) ||
      byId(page)?.querySelector('h1')?.textContent || 'พื้นที่ทำงาน';
    const focusWasInMenu = account.open && account.contains(document.activeElement);
    account.open = false;
    closeDrawer(true);
    if (focusWasInMenu) accountToggle.focus();
  }

  function setGate(open) {
    gated = open;
    if (open) {
      drawerOpen = false;
      account.open = false;
    }
    updateNavigation();
  }

  function setAccount(user, role, platformAdmin) {
    const email = user.email || '';
    const name = String(user.user_metadata?.full_name || '').trim() || email || 'บัญชีของฉัน';
    const labels = { owner: 'เจ้าของสวน', admin: 'ผู้ดูแล', member: 'สมาชิก', viewer: 'ดูข้อมูล' };
    const avatar=byId('accountAvatar');
    const changed=avatar.dataset.userId!==user.id;
    avatar.dataset.userId=user.id;avatar.dataset.initial=[...name][0].toLocaleUpperCase();
    if(changed||!avatar.querySelector('img'))avatar.textContent=avatar.dataset.initial;
    byId('accountName').textContent = name;
    byId('accountEmail').textContent = email;
    byId('accountEmail').hidden = !email;
    byId('accountRole').textContent = platformAdmin ? 'Super Admin' : labels[role] || role;
    account.hidden = false;
  }

  function setAccountPhoto(id,url='') {
    const avatar=byId('accountAvatar');
    if(!id||avatar.dataset.userId!==id)return;
    if(!url||!url.startsWith('blob:')){avatar.textContent=avatar.dataset.initial||'บ';return;}
    const image=document.createElement('img');image.src=url;image.alt='';
    image.onerror=()=>{if(avatar.firstElementChild===image)avatar.textContent=avatar.dataset.initial||'บ';};
    avatar.replaceChildren(image);
  }

  function setCloudStatus(message = '', state = 'local') {
    const labels = {
      local: 'โหมดในเครื่อง', checking: 'กำลังตรวจสอบ Cloud', connected: 'เชื่อมต่อ Cloud แล้ว',
      offline: 'ออฟไลน์', syncing: 'กำลังซิงก์', pending: 'รอซิงก์', error: 'ตรวจสอบการเชื่อมต่อ Cloud'
    };
    const badge = byId('cloudBadge');
    const compact = byId('headerCloud');
    badge.dataset.state = compact.dataset.state = state;
    badge.textContent = message || labels[state];
    compact.textContent = labels[state];
  }

  for (const item of items) {
    function showTooltip() {
      if (!item.dataset.tooltip) return;
      const rect = item.getBoundingClientRect();
      tooltip.textContent = item.dataset.tooltip;
      tooltip.style.left = rect.right + 12 + 'px';
      tooltip.style.top = rect.top + rect.height / 2 + 'px';
      tooltip.hidden = false;
    }
    item.addEventListener('mouseenter', showTooltip);
    item.addEventListener('focus', showTooltip);
    item.addEventListener('mouseleave', () => { tooltip.hidden = true; });
    item.addEventListener('blur', () => { tooltip.hidden = true; });
  }

  headerToggle.addEventListener('click', toggleSidebar);
  more.addEventListener('click', toggleSidebar);
  backdrop.addEventListener('click', () => closeDrawer(true));
  document.addEventListener('click', event => {
    if (account.open && !account.contains(event.target)) account.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drawerOpen) closeDrawer(true);
    else if (event.key === 'Escape' && account.open) {
      account.open = false;
      accountToggle.focus();
    }
    if (event.key !== 'Tab' || !drawerOpen) return;
    const first = items[0];
    const last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  for (const query of [desktop, mobile]) query.addEventListener('change', () => {
    const hadDrawer = drawerOpen;
    drawerOpen = false;
    updateNavigation();
    if (hadDrawer || sidebar.inert && sidebar.contains(document.activeElement)) headerToggle.focus();
  });
  updateNavigation();
  return { setPage, setGate, setAccount, setAccountPhoto, setCloudStatus };
})();

(() => {
  const format = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {day:'numeric',month:'long',year:'numeric'});
  const monthFormat = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {month:'long',year:'numeric'});
  const iso = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  const parse = value => new Date(value+'T12:00:00');
  const dialog = document.createElement('dialog');
  dialog.className = 'thai-date-dialog';
  dialog.setAttribute('aria-label','เลือกวันที่');
  dialog.innerHTML = '<div class="date-picker-heading"><button type="button" data-move="-1" aria-label="เดือนก่อน">‹</button><strong aria-live="polite"></strong><button type="button" data-move="1" aria-label="เดือนถัดไป">›</button></div><div class="date-picker-grid"></div><div class="date-picker-actions"><button type="button" data-today>วันนี้</button><button type="button" data-clear>ล้างวันที่</button><button type="button" data-close>ปิด</button></div>';
  document.body.append(dialog);
  let active, trigger, shown;
  function draw() {
    dialog.querySelector('strong').textContent=monthFormat.format(shown);
    const grid=dialog.querySelector('.date-picker-grid');
    grid.replaceChildren();
    for(const name of ['จ.','อ.','พ.','พฤ.','ศ.','ส.','อา.']){
      const label=document.createElement('span');
      label.textContent=name;
      grid.append(label);
    }
    const start=new Date(shown.getFullYear(),shown.getMonth(),1,12);
    start.setDate(start.getDate()-(start.getDay()+6)%7);
    for(let index=0;index<42;index++){
      const day=new Date(start);
      day.setDate(start.getDate()+index);
      const value=iso(day);
      const button=document.createElement('button');
      button.type='button';
      button.textContent=day.getDate();
      button.dataset.date=value;
      button.setAttribute('aria-label',format.format(day));
      button.setAttribute('aria-pressed',String(value===active.value));
      if(day.getMonth()!==shown.getMonth())button.className='outside';
      if(value===iso(new Date()))button.setAttribute('aria-current','date');
      button.disabled=Boolean(active.min&&value<active.min||active.max&&value>active.max);
      grid.append(button);
    }
  }
  function choose(value){
    active.value=value;
    active.dispatchEvent(new Event('input',{bubbles:true}));
    active.dispatchEvent(new Event('change',{bubbles:true}));
    dialog.close();
  }
  dialog.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.dataset.move){
      shown=new Date(shown.getFullYear(),shown.getMonth()+Number(button.dataset.move),1,12);
      draw();
    }else if(button.dataset.date)choose(button.dataset.date);
    else if(button.hasAttribute('data-today')){
      const today=iso(new Date());
      if((!active.min||today>=active.min)&&(!active.max||today<=active.max))choose(today);
    }else if(button.hasAttribute('data-clear'))choose('');
    else dialog.close();
  });
  dialog.addEventListener('close',()=>trigger?.focus());
  const descriptor=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');
  for(const input of document.querySelectorAll('input[type="date"]')){
    const wrapper=document.createElement('span');
    wrapper.className='thai-date-control';
    input.before(wrapper);
    wrapper.append(input);
    const button=document.createElement('button');
    button.type='button';
    button.className='thai-date-trigger';
    button.setAttribute('aria-haspopup','dialog');
    wrapper.append(button);
    const label=input.labels?.[0];
    const name=input.getAttribute('aria-label')||label?.textContent.trim()||'วันที่';
    const refresh=()=>{
      button.textContent=(input.value?format.format(parse(input.value)):'เลือกวันที่')+' ▦';
      button.setAttribute('aria-label',name+' '+button.textContent);
      button.disabled=input.disabled;
    };
    Object.defineProperty(input,'value',{
      configurable:true,
      get(){return descriptor.get.call(this);},
      set(value){descriptor.set.call(this,value);refresh();}
    });
    input.tabIndex=-1;
    input.addEventListener('input',refresh);
    input.addEventListener('change',refresh);
    input.addEventListener('invalid',()=>{button.focus();},true);
    button.addEventListener('click',()=>{
      active=input;
      trigger=button;
      shown=input.value?parse(input.value):new Date();
      shown=new Date(shown.getFullYear(),shown.getMonth(),1,12);
      draw();
      dialog.showModal();
      dialog.querySelector('[aria-pressed="true"]')?.focus();
    });
    new MutationObserver(refresh).observe(input,{attributes:true,attributeFilter:['disabled','required']});
    refresh();
  }
})();
