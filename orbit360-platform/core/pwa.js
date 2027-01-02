/* ============================================================
   Gravicentra Insurance · PWA — manifiesto estático auditable
   - Manifiesto HTTPS estable y PWA de producto con iconos del tenant al construir el artifact
   - Favicon / apple-touch-icon desde la marca canónica del tenant, sin sobrescribirla
   - Captura beforeinstallprompt y ofrece instalar (auto, según dispositivo)
   - Registra service worker (no-op si el origen no lo permite)
   ============================================================ */
(function () {
  var RUNTIME_BUILD = '20260905-recovery-i2-canonical-role-owner-1';
  var CRITICAL_RELEASE = 'recovery-i2-canonical-role-owner-20260905-1';
  var workerState = window.OrbitPwaWorkerState = { runtimeBuild: RUNTIME_BUILD, criticalRelease: CRITICAL_RELEASE, status: 'registering', controlled: false, scriptPath: '' };
  function workerPath(worker) { try { return worker && worker.scriptURL ? new URL(worker.scriptURL).pathname + new URL(worker.scriptURL).search : ''; } catch (e) { return ''; } }
  function controllerMatches(registration) { var controller = navigator.serviceWorker && navigator.serviceWorker.controller; var active = registration && registration.active; if (!controller || !active) return false; return workerPath(controller) === workerPath(active) && workerPath(controller).indexOf('v=' + RUNTIME_BUILD) >= 0; }
  function signalWorker(status) { workerState.status = status; workerState.controlled = status === 'controlled'; try { console.log('ORBIT360_RUNTIME_SIGNAL:pwa-controller:' + status); } catch (e) {} }
  function waitForWorkerActivation(registration) { var worker = registration && (registration.installing || registration.waiting); if (!worker || worker.state === 'activated') return Promise.resolve(registration); return new Promise(function (resolve) { var settled = false; var timer = setTimeout(finish, 15000); function finish() { if (settled) return; settled = true; clearTimeout(timer); resolve(registration); } worker.addEventListener('statechange', function () { if (worker.state === 'activated' || worker.state === 'redundant') finish(); }); }); }
  function waitForWorkerControl(registration) { if (controllerMatches(registration)) return Promise.resolve(registration); return new Promise(function (resolve) { var settled = false; var timer = setTimeout(finish, 10000); function finish() { if (settled) return; settled = true; clearTimeout(timer); navigator.serviceWorker.removeEventListener('controllerchange', check); resolve(registration); } function check() { if (controllerMatches(registration)) finish(); } navigator.serviceWorker.addEventListener('controllerchange', check); check(); }); }
  function registerServiceWorker() { if (!('serviceWorker' in navigator)) { signalWorker('unsupported'); return Promise.resolve(workerState); } try { return navigator.serviceWorker.register('sw.js?v=' + RUNTIME_BUILD).then(function (registration) { return registration.update().catch(function () { return registration; }).then(function () { return waitForWorkerActivation(registration); }).then(function () { return waitForWorkerControl(registration); }).then(function () { workerState.scriptPath = workerPath(navigator.serviceWorker.controller || registration.active); signalWorker(controllerMatches(registration) ? 'controlled' : 'uncontrolled'); return workerState; }); }).catch(function () { signalWorker('error'); return workerState; }); } catch (error) { signalWorker('error'); return Promise.resolve(workerState); } }
  window.OrbitPwaWorkerReady = registerServiceWorker();
  var buildFreshness = window.OrbitPwaBuildFreshness = { runtimeBuild: RUNTIME_BUILD, serverBuild: '', status: 'idle', checks: 0, lastReason: '' };
  function reloadForBuild(targetBuild) {
    try {
      var key = 'orbit360-build-reload-target', retryKey = 'orbit360-build-reload-retries';
      var u = new URL(window.location.href), marker = u.searchParams.get('orbitBuild') || '';
      var retries = Number(sessionStorage.getItem(retryKey) || 0);
      sessionStorage.setItem(key, targetBuild);
      if (marker !== targetBuild) {
        sessionStorage.setItem(retryKey, '0'); u.searchParams.set('orbitBuild', targetBuild); u.searchParams.set('orbitFresh', String(Date.now())); window.location.replace(u.href); return;
      }
      if (retries < 2) {
        sessionStorage.setItem(retryKey, String(retries + 1)); u.searchParams.set('orbitFresh', String(Date.now())); window.location.replace(u.href); return;
      }
      buildFreshness.status = 'stale-reload-exhausted';
    } catch (e) { window.location.reload(); }
  }
  function checkBuildFreshness(reason) {
    buildFreshness.status = 'checking';
    buildFreshness.lastReason = reason || 'manual';
    buildFreshness.checks += 1;
    var marker = new URL('__recovery__/build.json?fresh=' + Date.now(), document.baseURI).href;
    return fetch(marker, { cache: 'no-store', credentials: 'same-origin', headers: { 'Cache-Control': 'no-cache, no-store', 'Pragma': 'no-cache' } })
      .then(function (response) { if (!response.ok) throw new Error('BUILD_MARKER_HTTP_' + response.status); return response.json(); })
      .then(function (meta) {
        var serverBuild = String(meta && meta.buildId || '');
        buildFreshness.serverBuild = serverBuild;
        if (serverBuild && serverBuild !== RUNTIME_BUILD) {
          buildFreshness.status = 'stale';
          reloadForBuild(serverBuild);
          return buildFreshness;
        }
        if (serverBuild === RUNTIME_BUILD) {
          buildFreshness.status = 'current';
          try {
            sessionStorage.removeItem('orbit360-build-reload-target'); sessionStorage.removeItem('orbit360-build-reload-retries');
            var currentUrl = new URL(window.location.href);
            if (currentUrl.searchParams.has('orbitBuild') || currentUrl.searchParams.has('orbitFresh')) {
              currentUrl.searchParams.delete('orbitBuild'); currentUrl.searchParams.delete('orbitFresh');
              window.history.replaceState(window.history.state, '', currentUrl.pathname + currentUrl.search + currentUrl.hash);
            }
          } catch (e) {}
          return buildFreshness;
        }
        buildFreshness.status = 'unverified';
        return buildFreshness;
      })
      .catch(function () { buildFreshness.status = 'unverified'; return buildFreshness; });
  }
  function publicBrand() { try { return window.OrbitPublicTenantBranding && OrbitPublicTenantBranding.current ? OrbitPublicTenantBranding.current() : null; } catch (e) { return null; } }
  function clientLogo() { try { var p=publicBrand(),t = Orbit.tenant && Orbit.tenant.get(); return (p&&p.logo) || (t && t.branding && t.branding.logo) || localStorage.getItem('orbit360_logo') || ''; } catch (e) { return ''; } }
  function tenantIcon() { var b=publicBrand(), src=b&&typeof b.favicon==='string'?b.favicon.trim():''; if (/^\/?assets\/tenant\/[a-z0-9_-]+\/[a-z0-9_.-]+\.png(?:\?[^#]*)?$/i.test(src)) return src.charAt(0)==='/'?src:'/'+src; if (/^data:image\/(?:png|svg\+xml);base64,/i.test(src)) return src; return '/assets/icons/gravicentra-192.png'; }
  function tenantAppleTouchIcon() { var b=publicBrand(), src=b&&typeof b.favicon==='string'?b.favicon.trim().replace(/^\/+/, ''):''; var m=src.match(/^(assets\/tenant\/[a-z0-9_-]+\/[a-z0-9_.-]+?)(?:-\d+)?\.png$/i); return m?'/'+m[1]+'-192.png':tenantIcon(); }
  function clientName() { return 'Gravicentra Insurance'; }
  function themeColor() { try { return getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#C5162E'; } catch (e) { return '#C5162E'; } }
  function fallbackIcon() { var c = themeColor(); var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="34" fill="#1E2227"/><circle cx="96" cy="96" r="42" fill="' + c + '"/><circle cx="96" cy="96" r="18" fill="#1E2227"/></svg>'; return 'data:image/svg+xml;base64,' + btoa(svg); }
  function setFavicons() { ['icon', 'apple-touch-icon'].forEach(function (rel) { var l = document.querySelector('link[rel="' + rel + '"]'); if (!l) { l = document.createElement('link'); l.rel = rel; document.head.appendChild(l); } l.href = rel==='apple-touch-icon'?tenantAppleTouchIcon():tenantIcon(); }); }
  function buildManifest() { var link = document.querySelector('link[rel="manifest"]'); if (!link) { link = document.createElement('link'); link.rel = 'manifest'; document.head.appendChild(link); } link.href = '/manifest.webmanifest'; }
  var deferredPrompt = null;
  function showInstall(estado) {
    var prev = document.getElementById('pwa-install'); if (prev) prev.remove();
    var btn = document.createElement('button'); btn.id = 'pwa-install'; btn.type='button';
    if (estado === 'instalada') { btn.textContent = '✓ App instalada'; btn.setAttribute('data-state', 'instalada'); }
    else if (estado === 'ios') { btn.textContent = '📲 Instalar en iPhone/iPad'; btn.setAttribute('data-state', 'ios'); }
    else { btn.textContent = '⬇ Instalar como app'; btn.setAttribute('data-state', 'instalar'); }
    var bg = estado === 'instalada' ? 'var(--ok,#1F8A5B)' : 'var(--red,#C5162E)';
    var mobile = !!(window.matchMedia && window.matchMedia('(max-width:560px)').matches);
    var slot = mobile ? document.getElementById('pwa-mobile-slot') : null;
    btn.style.cssText = mobile
      ? 'position:static;z-index:auto;background:' + bg + ';color:#fff;border:none;border-radius:18px;padding:9px 14px;font-weight:700;font-size:12px;box-shadow:none;cursor:pointer;font-family:var(--f-display,sans-serif);transition:opacity .3s'
      : 'position:fixed;right:18px;bottom:18px;z-index:300;background:' + bg + ';color:#fff;border:none;border-radius:30px;padding:11px 20px;font-weight:700;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.25);cursor:pointer;font-family:var(--f-display,sans-serif);transition:opacity .3s';
    btn.onclick = function () {
      if (estado === 'instalada') { btn.style.opacity='0'; setTimeout(function(){btn.remove();},300); return; }
      openInstall();
    };
    (slot || document.body).appendChild(btn); syncEntries();
    if (estado === 'instalada') setTimeout(function(){ if(btn.parentNode){btn.style.opacity='0';setTimeout(function(){btn.remove();},300);} },4000);
  }
  function isStandalone() { return !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true); }
  function isIOSDevice() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1); }
  /* Pasos exactos cuando el navegador no abre su propio diálogo de instalación. */
  function installSteps() {
    var ua = navigator.userAgent;
    if (isIOSDevice()) return /crios|fxios|edgios/i.test(ua) ? ['Abre esta página en <b>Safari</b>.', 'Toca <b>Compartir</b> ⬆.', 'Elige <b>Agregar a inicio</b> y confirma.'] : ['Toca <b>Compartir</b> ⬆ en la barra de Safari.', 'Elige <b>Agregar a inicio</b>.', 'Confirma con <b>Agregar</b>.'];
    if (/android/i.test(ua)) return ['Abre el menú <b>⋮</b> del navegador.', 'Elige <b>Instalar aplicación</b> o <b>Agregar a pantalla principal</b>.', 'Confirma con <b>Instalar</b>.'];
    if (/macintosh/i.test(ua) && /safari/i.test(ua) && !/chrome|chromium|edg/i.test(ua)) return ['Abre el menú <b>Archivo</b> de Safari.', 'Elige <b>Agregar al Dock</b>.'];
    if (/firefox/i.test(ua)) return ['Firefox de escritorio no instala aplicaciones web.', 'Abre esta página en <b>Chrome</b> o <b>Edge</b> y vuelve a tocar <b>Instalar como app</b>.'];
    return ['Busca el icono <b>Instalar</b> al final de la barra de direcciones.', 'Si no aparece, abre el menú del navegador y elige <b>Instalar Gravicentra Insurance</b>.'];
  }
  function iosHint() {
    var prev = document.getElementById('pwa-steps'); if (prev) prev.remove();
    var d = document.createElement('div'); d.id = 'pwa-steps'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Instalar como app');
    d.style.cssText = 'position:fixed;left:50%;bottom:max(24px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:100001;background:#1E2227;color:#fff;padding:18px 20px;border-radius:16px;font-size:14px;line-height:1.5;width:min(360px,calc(100vw - 32px));box-sizing:border-box;box-shadow:0 18px 48px rgba(0,0,0,.4)';
    d.innerHTML = '<b style="display:block;font-size:15px;margin-bottom:8px">Instalar como app</b><ol style="margin:0 0 14px;padding-left:20px">' + installSteps().map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol><button type="button" style="width:100%;border:0;border-radius:12px;padding:11px;background:var(--red,#C5162E);color:#fff;font:inherit;font-weight:700;cursor:pointer">Entendido</button>';
    d.querySelector('button').onclick = function () { d.remove(); };
    document.body.appendChild(d); d.querySelector('button').focus();
  }
  function openInstall() {
    if (isStandalone()) return showInstall('instalada');
    if (!deferredPrompt) return iosHint();
    var p = deferredPrompt; deferredPrompt = null; p.prompt();
    return p.userChoice.then(function () { var b = document.getElementById('pwa-install'); if (b) b.remove(); });
  }
  /* Entradas fijas: acceso y menú lateral. Se ocultan cuando ya se usa instalada. */
  function syncEntries() { var hide = isStandalone(); document.querySelectorAll('[data-pwa-open]').forEach(function (x) { x.hidden = hide; }); }
  function loggedIn() { var lg = document.getElementById('login'); return !document.body.classList.contains('pre-auth') && !(lg && lg.getClientRects().length && getComputedStyle(lg).visibility !== 'hidden'); }
  /* El aviso espera a que la persona haya entrado, tarde lo que tarde en escribir su clave. */
  function offerAfterLogin(tries) {
    if (isStandalone() || document.getElementById('pwa-install')) return;
    if (!loggedIn()) { if (tries < 600) setTimeout(function () { offerAfterLogin(tries + 1); }, 2000); return; }
    syncEntries(); if (deferredPrompt) showInstall('instalar'); else if (isIOSDevice()) showInstall('ios');
  }
  function init() { try { setFavicons(); buildManifest(); } catch (e) {} document.addEventListener('orbit:company-branding', function () { try { setFavicons(); } catch (e) {} }); var _ab = Orbit.applyBrand; if (_ab) Orbit.applyBrand = function () { try { _ab.apply(this, arguments); } catch (e) {} try { setFavicons(); buildManifest(); } catch (e) {} }; window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; offerAfterLogin(0); }); document.addEventListener('click', function (e) { var x = e.target && e.target.closest && e.target.closest('[data-pwa-open]'); if (x) { e.preventDefault(); openInstall(); } }); window.addEventListener('appinstalled', function () { deferredPrompt = null; showInstall('instalada'); }); var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone; if (standalone) { setTimeout(function () { if (!document.body.classList.contains('pre-auth')) showInstall('instalada'); }, 2500); } else if (isIOSDevice()) { setTimeout(function () { offerAfterLogin(0); }, 4000); } syncEntries(); Orbit.pwa = { refresh: function () { try { setFavicons(); buildManifest(); } catch (e) {} }, install: showInstall, open: openInstall, workerReady: window.OrbitPwaWorkerReady, buildFreshness: buildFreshness, checkBuildFreshness: checkBuildFreshness }; setTimeout(function () { checkBuildFreshness('startup'); }, 1200); window.addEventListener('focus', function () { checkBuildFreshness('focus'); }); document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') checkBuildFreshness('visible'); }); setInterval(function () { if (document.visibilityState !== 'hidden') checkBuildFreshness('interval'); }, 60000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();