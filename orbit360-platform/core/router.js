/* ============================================================
   Orbit 360 · Router + Shell wiring
   - Construye el sidebar desde Orbit.NAV
   - Navegación por hash (#/route)
   - Despacha a Orbit.modules[route].render(host) o a un placeholder
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};

Orbit.router = (function () {
  const U = Orbit.ui;
  let host, sidebar, current = null, storeRefreshTimer = null, storeRefreshUnsub = null;
  const REACTIVE_COLLECTIONS = {
    inicio: ['clientes', 'polizas', 'cobros', 'carteraPrimas', 'recibosEsperados', 'aseguradoras', 'asesores', 'metas', 'negocios', 'gestiones', 'comisiones'],
    ops: ['negocios', 'gestiones', 'tareas', 'clientes', 'polizas', 'aseguradoras', 'asesores'],
    oficina: ['polizas', 'clientes', 'vehiculos', 'carteraPrimas', 'recibosEsperados', 'cobros', 'reclamos', 'negocios', 'gestiones', 'comisiones', 'finmovs', 'aseguradoras', 'asesores'],
    leads: ['negocios', 'gestiones', 'clientes', 'polizas', 'aseguradoras', 'asesores'],
    cliente360: ['clientes', 'asesores', 'polizas', 'cobros', 'carteraPrimas', 'recibosEsperados', 'comisiones', 'vehiculos'],
    // Insurer cards display policy counts; request that relation on this route,
    // and rerender when its protected server-confirmed snapshot arrives.
    aseguradoras: ['aseguradoras', 'asesores', 'polizas'],
    polizas: ['polizas', 'clientes', 'aseguradoras', 'vehiculos'],
    cobros: ['cobros', 'clientes', 'polizas', 'recibosEsperados', 'carteraPrimas'],
    cronograma: ['clientes', 'polizas', 'recibosEsperados', 'carteraPrimas', 'cobros', 'gestiones', 'tareas'],
    // Demand-load formal proposals only on this route. Cobros retains the
    // operational payment owner and is not requested merely for this table.
    conciliaciones: ['conciliaciones', 'conciliacionesPrimas'],
    renovaciones: ['polizas', 'clientes', 'aseguradoras', 'gestiones'],
    comisiones: ['comisiones', 'polizas', 'clientes', 'asesores'],
    calidad: ['clientes', 'polizas', 'asesores'],
    historial: ['actividades', 'clientes', 'polizas', 'asesores'],
    equipo: ['asesores','metas'],
    cancelaciones: ['cancelaciones','polizas','clientes'],
    siniestros: ['reclamos','polizas','clientes'],
    finanzas: ['metas','polizas','clientes','cobros','comisiones','finmovs','asesores','aseguradoras']
  };
  function badgeHtml(estado) { if (!estado) return ''; let hide = false; try { hide = !!(Orbit.tenant && Orbit.tenant.get && Orbit.tenant.get().hideTechnicalBadges); } catch (e) {} if (hide) return ''; const txt = { core: 'NÚCLEO', beta: 'BETA', road: 'PRÓX.' }[estado] || ''; return `<span class="nav-badge ${estado}">${txt}</span>`; }
  function buildSidebar() {
    let h = ''; const active = (r) => (window.Orbit && Orbit.access && Orbit.access.can) ? Orbit.access.can(r, 'view') : ((window.Orbit && Orbit.accessScope && Orbit.accessScope.puedeVerModulo) ? Orbit.accessScope.puedeVerModulo(r) : ((!(Orbit.tenant && Orbit.tenant.isActive) || Orbit.tenant.isActive(r)) && (!(Orbit.session && Orbit.session.canSee) || Orbit.session.canSee(r))));
    Orbit.NAV.forEach(blk => { if (blk.type === 'home') { if (!active(blk.route)) return; h += `<div class="nav-home"><div class="nav-link" data-route="${blk.route}"><span class="nav-ico">${blk.icon}</span><span class="nav-txt">${blk.label}</span></div></div>`; } else { const items = blk.items.filter(it => active(it.route)); if (!items.length) return; const gid = 'g-' + blk.label.replace(/\s+/g, ''); const col = blk.open ? '' : 'collapsed'; h += `<div class="nav-group"><div class="nav-toggle" data-grp="${gid}"><span class="nav-label">${blk.label}</span><span class="nav-arrow ${col}" id="${gid}-arr">▾</span></div><div class="nav-links ${col}" id="${gid}">`; items.forEach(it => { h += `<div class="nav-link" data-route="${it.route}"><span class="nav-ico">${it.icon}</span><span class="nav-txt">${it.label}</span>${badgeHtml(it.estado)}</div>`; }); h += `</div></div>`; } });
    h += `<hr class="nav-divider"><div class="nav-foot">Producto <b style="color:#fff">Gravicentra Insurance</b>.<div class="pwa"><span>📲</span><span>Instalable como <b>app (PWA)</b></span></div></div>`; sidebar.innerHTML = h;
    sidebar.querySelectorAll('.nav-link').forEach(el => el.addEventListener('click', () => go(el.dataset.route))); sidebar.querySelectorAll('.nav-toggle').forEach(el => el.addEventListener('click', () => { const id = el.dataset.grp; document.getElementById(id).classList.toggle('collapsed'); document.getElementById(id + '-arr').classList.toggle('collapsed'); }));
  }
  function setActive(route) { sidebar.querySelectorAll('.nav-link').forEach(el => el.classList.toggle('active', el.dataset.route === route)); }
  function placeholder(route) { const m = Orbit.MODULE_META[route]; if (!m) return `<div class="page"><div class="modstate"><div class="ms-ico">🚧</div><h2>Módulo no encontrado</h2><p>La ruta <code>${U.esc(route)}</code> no existe.</p></div></div>`; const tag = { core: 'Núcleo', beta: 'En estabilización (Beta)', road: 'En roadmap' }[m.estado]; return `<div class="page"><div class="page-head"><div><div class="crumb"><b>Gravicentra Insurance</b> / ${U.esc(m.title)}</div><div class="page-title">${m.icon} ${U.esc(m.title)}</div></div><span class="badge ${m.estado === 'beta' ? 'info' : 'neutral'}">${tag}</span></div><div class="modstate"><div class="ms-ico">${m.icon}</div><h2>${U.esc(m.title)}</h2><p>${U.esc(m.desc)}</p><ul class="scope">${m.scope.map(s => `<li>${U.esc(s)}</li>`).join('')}</ul><p style="margin-top:20px;font-size:13px" class="muted">Módulo en construcción según el plan del producto; el núcleo CRM está activo.</p></div></div>`; }
  function routeReady(route){try{document.dispatchEvent(new CustomEvent('orbit:route-ready',{detail:{route:route||'',hash:String(location.hash||''),at:Date.now()}}));}catch(e){}}
  function go(route) { if (!route) route = 'inicio'; if (isMobile()) closeMobile(); if (location.hash !== '#/' + route) { location.hash = '#/' + route; return; } render(route); }
  function parseQuery(qs) { const out = {}; (qs || '').split('&').forEach(kv => { if (!kv) return; const [k, v] = kv.split('='); out[decodeURIComponent(k)] = decodeURIComponent(v || ''); }); return out; }
  function render(raw, options) { const [route, qs] = String(raw).split('?'); Orbit.route = { key: route, params: parseQuery(qs) }; current = route; setActive(route); const preserveScroll = !!(options && options.preserveScroll); if (!preserveScroll) closeMobile(); const active = (r) => (window.Orbit && Orbit.access && Orbit.access.can) ? Orbit.access.can(r, 'view') : ((window.Orbit && Orbit.accessScope && Orbit.accessScope.puedeVerModulo) ? Orbit.accessScope.puedeVerModulo(r) : ((!(Orbit.tenant && Orbit.tenant.isActive) || Orbit.tenant.isActive(r)) && (!(Orbit.session && Orbit.session.canSee) || Orbit.session.canSee(r)))); const previousScroll = preserveScroll ? window.scrollY : 0; host.scrollTop = 0; if (route !== 'inicio' && !active(route)) { host.innerHTML = `<div class="page"><div class="modstate"><div class="ms-ico">🔒</div><h2>No tienes acceso con el rol activo</h2><p>Tu rol activo no incluye este módulo. Si crees que deberías tenerlo, pedile a Dirección/Admin que lo habilite desde Configuración → Usuarios y permisos.</p><button class="btn primary" style="margin-top:14px" onclick="location.hash='#/inicio'">‹ Volver a Inicio</button></div></div>`; routeReady(route); return; } const mod = Orbit.modules[route]; if (mod && typeof mod.render === 'function') {
       // Hydrate only the currently visible route, never every optional module.
       // Inicio requests its financial dependencies after first paint.
       try{const store=Orbit.store;const deps=route==='inicio'?['clientes','polizas']:REACTIVE_COLLECTIONS[route]||[];
         if(store&&typeof store._ensureCollections==='function'&&deps.length)store._ensureCollections(deps);}
       catch(_){} host.innerHTML = ''; if(Orbit.access&&typeof Orbit.access.withScope==='function') Orbit.access.withScope(route,function(){mod.render(host);}); else mod.render(host); } else host.innerHTML = placeholder(route); if (preserveScroll) window.scrollTo(0, previousScroll); else window.scrollTo(0, 0); routeReady(route); }
  function onHash() { const r = (location.hash || '').replace(/^#\/?/, '') || 'inicio'; render(r); }
  function hydrateAccessAuthority() {
    try {
      if (!Orbit.domainConfig || typeof Orbit.domainConfig.ensure !== 'function') return Promise.resolve(null);
      return Promise.resolve(Orbit.domainConfig.ensure('access')).catch(function(){ return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function refreshAccessShell() { try { buildSidebar(); onHash(); } catch (e) {} }
  function wireStoreRefresh() { if (storeRefreshUnsub || !Orbit.store || typeof Orbit.store.on !== 'function') return; storeRefreshUnsub = Orbit.store.on('*', function (collection) { const routeAtEvent = current; const deps = REACTIVE_COLLECTIONS[routeAtEvent]; if (!deps) return; if (collection && collection !== '*' && deps.indexOf(collection) < 0) return; if (storeRefreshTimer) clearTimeout(storeRefreshTimer); storeRefreshTimer = setTimeout(function () { storeRefreshTimer = null; if (routeAtEvent !== current) return; render((location.hash || '').replace(/^#\/?/, '') || 'inicio', { preserveScroll: true }); }, 140); }); }
  function isMobile() { return !!(window.matchMedia && window.matchMedia('(max-width:980px)').matches); }
  function paintMobile(open) { const overlay = document.querySelector('.sb-overlay'); if (!sidebar || !overlay) return; sidebar.classList.toggle('open', !!open); overlay.classList.toggle('show', !!open); document.body.classList.toggle('sb-open', !!open); const burger = document.getElementById('burger'); if (burger) burger.setAttribute('aria-expanded', open ? 'true' : 'false'); }
  function openMobile() { if (isMobile()) paintMobile(true); }
  function closeMobile() { paintMobile(false); }
  function toggleMobile() { if (isMobile()) paintMobile(!sidebar.classList.contains('open')); }
  const runtimeContractState = {};
  const RUNTIME_CONTRACTS = [
    { src: '', marker: 'data-orbit-role-session-owner-v20260728', ready: () => Orbit.session && typeof Orbit.session.allowedRoles === 'function' && Orbit.session.writeAuthorized === false },
    { src: 'core/client-canonical-view-projection-v20260716.js?v=20260717-2', marker: 'data-orbit-client-projection-runtime-v20260716', ready: () => Orbit.clientProjection && Orbit.clientProjection.get },
    { src: 'core/tenant-insurer-config-p10.js?v=20260717-1', marker: 'data-orbit-tenant-insurer-config-core-v20260717', ready: () => Orbit.tenantInsurerConfigP10 && typeof Orbit.tenantInsurerConfigP10.registerTenantConfig === 'function' },
    { src: 'data/tenant-runtime-config-index.js?v=20260717-1', marker: 'data-orbit-tenant-runtime-index-v20260717', ready: () => window.OrbitTenantRuntimeConfigIndex },
    { src: () => { let tenantId = ''; try { const cfg = Orbit.tenant && Orbit.tenant.get ? (Orbit.tenant.get() || {}) : {}; tenantId = String((window.OrbitBackend && (OrbitBackend.tenantId || OrbitBackend.tenant)) || cfg.tenantId || cfg.id || '').trim(); } catch (e) {} const index = window.OrbitTenantRuntimeConfigIndex || {}; return index[tenantId] && index[tenantId].insurerConfigSrc || ''; }, marker: 'data-orbit-tenant-insurer-config-active-v20260717', ready: () => { let tenantId = ''; try { const cfg = Orbit.tenant && Orbit.tenant.get ? (Orbit.tenant.get() || {}) : {}; tenantId = String((window.OrbitBackend && (OrbitBackend.tenantId || OrbitBackend.tenant)) || cfg.tenantId || cfg.id || '').trim(); } catch (e) {} return [].concat(window.OrbitTenantInsurerConfigsP10 || []).some(item => item && item.tenantId === tenantId); } }
  ];
  function contractReady(item) { try { return !item.ready || !!item.ready(); } catch (e) { return false; } }
  function runtimeSignal(code, detail) { try { console.log('ORBIT360_RUNTIME_SIGNAL:' + code + (detail ? ':' + detail : '')); } catch (e) {} }
  function loadRuntimeContracts(done) { let pos = 0; function next() { if (pos >= RUNTIME_CONTRACTS.length) { if (typeof done === 'function') done(); return; } const item = RUNTIME_CONTRACTS[pos++]; const src = typeof item.src === 'function' ? item.src() : item.src; const state = runtimeContractState[item.marker] = { src: src || '', status: 'pending', ready: contractReady(item), startedAt: Date.now() }; if (state.ready) { state.status = 'ready'; state.finishedAt = Date.now(); runtimeSignal('contract-ready', item.marker); next(); return; } if (!src) { state.status = 'no-source'; state.finishedAt = Date.now(); runtimeSignal('contract-terminal', item.marker + ':no-source'); next(); return; } let settled = false, poll = null, cutoff = null; let script = document.querySelector('script[' + item.marker + ']'); if (script) state.status = 'existing-marker'; function finish(status) { if (settled) return; settled = true; if (poll) clearInterval(poll); if (cutoff) clearTimeout(cutoff); state.status = status; state.ready = contractReady(item); state.finishedAt = Date.now(); runtimeSignal(state.ready ? 'contract-ready' : 'contract-terminal', item.marker + (state.ready ? '' : ':' + status)); next(); } function checkReady() { if (contractReady(item)) finish('ready'); } function ensureMarker() { if (script) return script; script = document.createElement('script'); script.type = 'application/json'; script.async = false; script.setAttribute(item.marker, '1'); script.setAttribute('data-orbit-runtime-owner', 'router'); script.textContent = '{}'; document.head.appendChild(script); return script; } function loadDeterministically() { const target = new URL(src, window.location.href); if (target.origin !== window.location.origin) { state.errorCode = 'cross-origin'; runtimeSignal('contract-load-error', item.marker); finish('cross-origin'); return; } ensureMarker(); state.status = 'importing'; state.executionMode = 'dynamic-import'; runtimeSignal('contract-requested', item.marker); import(target.href).then(function () { if (settled) return; state.loadEvent = true; runtimeSignal('contract-loaded', item.marker); checkReady(); }).catch(function (error) { if (settled) return; state.errorEvent = true; state.errorCode = String(error && (error.name || error.message) || 'load-error').replace(/[^a-z0-9_-]/gi, '').slice(0, 80); runtimeSignal('contract-load-error', item.marker); finish('error'); }); } poll = setInterval(checkReady, 100); cutoff = setTimeout(function () { finish(contractReady(item) ? 'ready' : 'timeout'); }, 15000); loadDeterministically(); checkReady(); } next(); }
  function start() { buildSidebar(); try { if (Orbit.applyBrand) Orbit.applyBrand(); } catch (e) {} const burger = document.getElementById('burger'); const overlay = document.querySelector('.sb-overlay'); if (burger) burger.addEventListener('click', function (event) { if (!isMobile()) return; event.preventDefault(); event.stopImmediatePropagation(); toggleMobile(); }, true); if (overlay) overlay.addEventListener('click', function (event) { if (!isMobile()) return; event.preventDefault(); event.stopImmediatePropagation(); closeMobile(); }, true); document.querySelectorAll('[data-home]').forEach(el => el.addEventListener('click', () => go('inicio'))); wireMobileSearchToggle(); wireGlobalSearch(); wireStoreRefresh(); window.addEventListener('resize', function () { if (!isMobile()) closeMobile(); }); window.addEventListener('hashchange', onHash); window.addEventListener('orbit:domain-config',function(event){if(event&&event.detail&&event.detail.domain==='access')refreshAccessShell();}); document.addEventListener('orbit:session',function(){refreshAccessShell();hydrateAccessAuthority();}); window.addEventListener('orbit:product-readonly-bootstrap',function(){hydrateAccessAuthority();}); onHash(); setTimeout(function(){hydrateAccessAuthority();},0); runtimeSignal('router-ready', '1'); }
  function init() { host = document.getElementById('host'); sidebar = document.getElementById('sidebar'); start(); const defer = window.requestIdleCallback || function (fn) { return setTimeout(fn, 0); }; defer(function () { loadRuntimeContracts(function () { let roleBefore = '', roleAfter = ''; try { roleBefore = String(Orbit.session && Orbit.session.rol ? Orbit.session.rol() : ''); if (Orbit.session && Orbit.session.syncFromAuth) Orbit.session.syncFromAuth(); roleAfter = String(Orbit.session && Orbit.session.rol ? Orbit.session.rol() : ''); } catch (e) {} try { buildSidebar(); setActive((Orbit.route && Orbit.route.key) || 'inicio'); if (current == null || roleBefore !== roleAfter) onHash(); } catch (e) {} runtimeSignal('router-optional-contracts-ready', '1'); }); }); const pwaReady = window.OrbitPwaWorkerReady; if (!pwaReady || typeof pwaReady.then !== 'function') { runtimeContractState.__pwa = { status: 'unavailable', controlled: false, startupBlocking: false }; runtimeSignal('pwa-ready', 'unavailable'); return; } Promise.resolve(pwaReady).then(function (state) { const status = state && state.controlled ? 'controlled' : String(state && state.status || 'uncontrolled'); runtimeContractState.__pwa = { status: status, controlled: status === 'controlled', startupBlocking: false }; runtimeSignal('pwa-ready', status); }).catch(function () { runtimeContractState.__pwa = { status: 'error', controlled: false, startupBlocking: false }; runtimeSignal('pwa-ready', 'error'); }); }

  function wireMobileSearchToggle() {
    const btn = document.getElementById('tb-search-toggle'), box = document.querySelector('.tb-search');
    if (!btn || !box) return;
    const inp = box.querySelector('input');
    const close = () => { box.classList.remove('mobile-open'); btn.setAttribute('aria-expanded','false'); };
    btn.addEventListener('click', function (event) {
      if (!isMobile()) return;
      event.preventDefault(); event.stopPropagation();
      const open = !box.classList.contains('mobile-open');
      box.classList.toggle('mobile-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && inp) setTimeout(() => inp.focus(), 0);
    });
    document.addEventListener('click', function (event) {
      if (!isMobile() || !box.classList.contains('mobile-open')) return;
      if (box.contains(event.target) || btn.contains(event.target)) return;
      close();
    });
    document.addEventListener('keydown', function (event) { if (event.key === 'Escape') close(); });
    window.addEventListener('resize', function () { if (!isMobile()) close(); });
  }

  function wireGlobalSearch() {
    const box = document.querySelector('.tb-search'); if (!box) return;
    const inp = box.querySelector('input'); if (!inp) return;
    let dd = document.getElementById('tb-search-dd');
    if (!dd) { dd = document.createElement('div'); dd.id = 'tb-search-dd'; dd.className = 'tb-search-dd'; box.appendChild(dd); }
    const U = Orbit.ui;
    // Topbar is cross-module. A search made while Cobros is open cannot use
    // Cobros' module facade for every other collection: each destination must
    // be resolved through its own authorized scope. Never read a raw,
    // unscoped collection to compensate for missing hydration.
    const SEARCH_OWNERS = { clientes:'cliente360', polizas:'polizas',
      vehiculos:'polizas', cobros:'cobros', aseguradoras:'aseguradoras' };
    const SEARCH_COLLECTIONS = Object.keys(SEARCH_OWNERS);
    function allowedSearchCollections() {
      return SEARCH_COLLECTIONS.filter(name => {
        try { return !Orbit.access || typeof Orbit.access.can !== 'function' ||
          Orbit.access.can(SEARCH_OWNERS[name], 'view'); }
        catch (_) { return false; }
      });
    }
    function searchRows(name) {
      if (!allowedSearchCollections().includes(name)) return [];
      const S = Orbit.access && typeof Orbit.access.scopedStore === 'function'
        ? Orbit.access.scopedStore(SEARCH_OWNERS[name]) : Orbit.store;
      return S && typeof S.all === 'function' ? S.all(name) || [] : [];
    }
    // Accent folding belongs to BOTH the indexed text and the typed query;
    // it is a search-only projection and never changes client identities.
    const normalized = v => String(v == null ? '' : v).toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    let cached = null, pending = null, hydrationRequestedFor = '';
    function cacheKey() {
      const member = Orbit.auth && Orbit.auth.productUser || {};
      let role = ''; try { role = Orbit.session && Orbit.session.rol ? Orbit.session.rol() : ''; } catch (_) {}
      return [current || 'inicio', Orbit.pais || '', role, member.uid || '', member.tenantId || ''].join('|');
    }
    function hydrationKey() { return cacheKey().split('|').slice(1).join('|'); }
    function searchReadiness() {
      const S = Orbit.store;
      if (!S || typeof S._productStatus !== 'function') return [];
      let state; try { state = S._productStatus(); } catch (_) { return []; }
      const ready = new Set(state.serverConfirmedCollections || []);
      const denied = new Set(state.deniedCollections || []);
      const errors = state.snapshotErrors || {};
      return allowedSearchCollections().filter(name =>
        !ready.has(name) && !denied.has(name) && !errors[name]);
    }
    function ensureSearchSources() {
      const S = Orbit.store;
      if (!S || typeof S._ensureCollections !== 'function') return;
      // Demand-driven, once per role/country/member epoch. Calling ensure on
      // every keystroke keeps extending the protected store's 2.5s deferred
      // pause and makes a previously responsive search appear permanently empty.
      const key = hydrationKey();
      if (hydrationRequestedFor === key) return;
      hydrationRequestedFor = key;
      const missing = searchReadiness();
      if (missing.length) S._ensureCollections(missing);
    }
    // An indexed, scoped snapshot is rebuilt only when the tenant/role/country,
    // route or source changes. S.all('vehiculos') inside EACH policy used to
    // deep-clone the whole fleet over a thousand times on EVERY keypress.
    function searchIndex() {
      const key = cacheKey();
      if (cached && cached.key === key) return cached.rows;
      const rows = [];
      const clients = searchRows('clientes'), policies = searchRows('polizas');
      const vehicles = searchRows('vehiculos'), charges = searchRows('cobros');
      const insurers = searchRows('aseguradoras'), clientsById = new Map(), vehiclesByPolicy = new Map();
      function add(ic, title, subtitle, route, query) {
        rows.push({ ic, t: title, s: subtitle, go: route, query: normalized(query) });
      }
      clients.forEach(raw => {
        if (!raw) return;
        // The authorized scopedStore().all('clientes') ALREADY uses the current
        // approved canonical client view projection. Calling project() again
        // can re-read/clone the entire portfolio for EACH client (444 x).
        // Index only the six search fields; never reproject or mutate records.
        const c = { id: raw.id, tipo: raw.tipo,
          nombre: raw.nombre || raw.nombreCompleto || raw.razonSocial || '',
          identificacion: raw.identificacion || raw.numeroDocumento || raw.documento || raw.nit || '',
          email: raw.email || raw.correo || raw.contactoPrincipalCorreo || '',
          telefono: raw.telefono || raw.whatsapp || raw.telefonoAlterno || raw.contactoPrincipalTelefono || '' };
        clientsById.set(String(c.id), c);
        add('🧑', c.nombre || 'Cliente', 'Cliente · ' + (c.identificacion || c.tipo || ''),
          '#/cliente360?c=' + c.id, (c.nombre || '') + ' ' + (c.identificacion || '') + ' ' + (c.email || '') + ' ' + (c.telefono || ''));
      });
      vehicles.forEach(v => { if (v && v.polizaId && !vehiclesByPolicy.has(String(v.polizaId))) vehiclesByPolicy.set(String(v.polizaId), v); });
      // Never consult a global/unscoped store for a client excluded from the
      // current role/country snapshot. Also prevents per-policy fallback reads.
      const clientView = id => clientsById.get(String(id)) || null;
      policies.forEach(p => {
        const veh = vehiclesByPolicy.get(String(p.id));
        const placa = veh && veh.placa || p.placa || '', cli = clientView(p.clienteId);
        add('📑', (p.numero || '') + (placa ? ' · ' + placa : ''), 'Póliza · ' + (p.ramo || '') + (cli ? ' · ' + cli.nombre : ''),
          cli ? '#/cliente360?c=' + cli.id : '#/polizas',
          (p.numero || '') + ' ' + (p.producto || '') + ' ' + placa + ' ' + (cli ? cli.nombre : '') + ' ' + (veh ? (veh.marca || '') + ' ' + (veh.linea || '') : ''));
      });
      vehicles.forEach(v => {
        const cli = clientView(v.clienteId);
        add('🚗', v.placa || ((v.marca || '') + ' ' + (v.linea || '')),
          'Vehículo · ' + (v.marca || '') + ' ' + (v.linea || '') + (cli ? ' · ' + cli.nombre : ''),
          cli ? '#/cliente360?c=' + cli.id : '#/polizas', (v.placa || '') + ' ' + (v.marca || '') + ' ' + (v.linea || ''));
      });
      charges.forEach(cb => {
        const cli = clientView(cb.clienteId);
        add('💳', (cb.numeroRecibo || 'Recibo') + ' · ' + U.money(cb.monto || 0, cb.moneda),
          'Cobro · ' + cb.estado + (cli ? ' · ' + cli.nombre : ''),
          cli ? '#/cliente360?c=' + cli.id : '#/cobros', (cli ? cli.nombre : '') + ' ' + (cb.numeroRecibo || ''));
      });
      insurers.forEach(a => add('🏛️', a.nombre, 'Aseguradora · ' + (a.pais || ''), '#/aseguradoras', a.nombre || ''));
      cached = { key, rows };
      return rows;
    }
    function buscar(query) {
      const term = normalized(query.trim());
      if (term.length < 2) { dd.classList.remove('open'); dd.innerHTML = ''; return; }
      ensureSearchSources();
      const top = [], seen = new Set(); let total = 0;
      searchIndex().forEach(row => {
        if (!row.query.includes(term)) return;
        // Historical editions of the same policy may be separate records, yet
        // point to the same client. One topbar option per visible destination
        // and policy label avoids crowding out other matching clients.
        const identity = [row.ic, row.t, row.go].join('\u0000');
        if (seen.has(identity)) return;
        seen.add(identity);
        total++;
        if (top.length < 12) top.push(row);
      });
      dd.innerHTML = top.length
        ? top.map(r => `<button class="tb-sr" data-go="${U.esc(r.go)}"><span>${r.ic}</span><span class="tb-sr-t">${U.esc(r.t)}<small>${U.esc(r.s)}</small></span></button>`).join('') +
          (total > 12 ? `<div class="tb-sr-more">+${total - 12} más…</div>` : '')
        : searchReadiness().length
          ? '<div class="tb-sr-empty" role="status">Buscando resultados autorizados…</div>'
          : '<div class="tb-sr-empty">Sin resultados para "' + U.esc(query) + '"</div>';
      dd.classList.add('open');
      dd.querySelectorAll('[data-go]').forEach(b => b.addEventListener('mousedown', e => {
        e.preventDefault(); location.hash = b.dataset.go; dd.classList.remove('open'); inp.value = '';
      }));
    }
    function schedule() { if (pending) clearTimeout(pending); pending = setTimeout(() => { pending = null; buscar(inp.value); }, 120); }
    // Ops, notifications and unrelated modules emit frequent write/hydration
    // events. Rebuilding six scoped collections for those unrelated events
    // caused the next global keypress to repeat the expensive first search.
    const indexedCollections = new Set(['clientes','polizas','vehiculos','cobros','aseguradoras','asesores']);
    const invalidate = event => {
      const collection = event && event.detail && event.detail.collection;
      if (collection && collection !== '*' && !indexedCollections.has(collection)) return;
      cached = null;
      if (collection === '*') hydrationRequestedFor = '';
      if (inp.value.trim().length >= 2) schedule();
    };
    document.addEventListener('orbit:store', invalidate);
    // Product authoritative snapshots notify on WINDOW, not document.
    // A cache without this event could keep stale clients/receipts after an
    // otherwise successful live hydration or write.
    window.addEventListener('orbit:store:emit', invalidate);
    document.addEventListener('orbit:session', invalidate);
    window.addEventListener('hashchange', invalidate);
    window.addEventListener('orbit:domain-config', invalidate);
    inp.addEventListener('input', schedule);
    inp.addEventListener('focus', () => { if (inp.value.trim().length >= 2) schedule(); });
    // Enter is the expected primary action on a global search field. Without
    // this handler the matches appear but pressing Enter silently does nothing.
    // Build the pending index before selecting so fast typists are supported.
    inp.addEventListener('keydown', event => {
      if (event.key === 'Escape') { dd.classList.remove('open'); return; }
      if (event.key !== 'Enter' || inp.value.trim().length < 2) return;
      event.preventDefault();
      if (pending) { clearTimeout(pending); pending = null; }
      buscar(inp.value);
      const first = dd.querySelector('[data-go]');
      if (!first) return;
      location.hash = first.dataset.go;
      dd.classList.remove('open');
      inp.value = '';
    });
    inp.addEventListener('blur', () => setTimeout(() => dd.classList.remove('open'), 180));
  }
  return { init, go, loadRuntimeContracts, runtimeContractState, rebuildSidebar: () => { try { buildSidebar(); setActive((Orbit.route && Orbit.route.key) || 'inicio'); } catch (e) {} } };
})();
