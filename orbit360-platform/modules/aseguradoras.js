/* ============================================================
   Orbit 360 · Orbit Aseguradoras (directorio operativo) — editable
   Directorio GT/CO buscable y filtrable; ficha por pestañas con
   DRAFT real: editar → revisar → motivo → Guardar/Cancelar (cancelar
   nunca escribe al store). Rol activo vía Orbit.session.rol().
   Catálogo de documentos y conocimiento por aseguradora (_fuentes)
   con dimensiones extendidas y capacidades por documento (tarifas/
   reglas/presentación/comparativo/condiciones/casos de prueba). Gate
   Cotizador/Comparativo default-deny: un ramo solo se ofrece si fue
   HABILITADO explícitamente.
   Seguridad: nunca contraseñas reales en la ficha — solo credentialRef
   + estado honesto. Logo nunca se persiste como Data URL nueva.
   Borrado: normal = desactivar con motivo; borrado físico solo si
   cero vínculos y deja auditoría externa antes de eliminar.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.aseguradoras = (function () {
  const U = Orbit.ui, K = Orbit.kit, S = () => Orbit.store;
  let host, q = '', fPais = 'TODOS', fRamo = '', fEstado = 'TODAS', orderMode = 'country', knowledgeSummaryLoading = false;
  const logoAssetCache = new Map(), reqFilterState = Object.create(null), knowledgeFilterState = Object.create(null);
  function clean(value) { return String(value == null ? '' : value).trim(); }
  function norm(value) { return clean(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function tenantId() {
    try {
      const backend = window.OrbitBackend || window.ORBIT_BACKEND || {};
      const tenant = Orbit.tenant && Orbit.tenant.get ? (Orbit.tenant.get() || {}) : {};
      return clean(backend.tenantId || backend.tenant || tenant.tenantId || tenant.id || tenant.slug);
    } catch (e) { return ''; }
  }
  function isB2PreviewHost() {
    const legacy=/^ays-orbit-360-lab--gi-i(?:3|61|65-b[1-4])-[a-z0-9-]+\.web\.app$/i.test(String(location && location.hostname || ''));
    const runtime=Orbit.productRuntimeBrowserProvidersP0;
    return legacy||!!(runtime&&typeof runtime.protectedHostMode==='function'&&runtime.protectedHostMode()==='preview');
  }
  async function resolveLogoAsset(id, assetRef) {
    id = clean(id); assetRef = clean(assetRef);
    if (!id || !assetRef) throw new Error('INSURER_LOGO_ASSET_REFERENCE_REQUIRED');
    const key = id + '|' + assetRef;
    if (logoAssetCache.has(key)) return logoAssetCache.get(key);
    const provider = Orbit.productRuntimeBrowserProvidersP0;
    if (!provider || typeof provider.callFunction !== 'function') throw new Error('INSURER_LOGO_ASSET_PROVIDER_UNAVAILABLE');
    const preview = isB2PreviewHost();
    const out = await provider.callFunction(
      preview ? 'orbit360ProductAssetReadPreview' : 'orbit360ProductAssetRead',
      { tenantId: tenantId(), activeRole: activeRole(), insurerId: id, assetRef },
      preview ? 'us-east1' : 'us-central1'
    );
    if (!out || out.ok !== true || !out.base64 || !/^image\/(png|jpeg|webp)$/i.test(String(out.mimeType || ''))) throw new Error('INSURER_LOGO_ASSET_READ_NOT_CONFIRMED');
    const src = 'data:' + out.mimeType + ';base64,' + out.base64;
    logoAssetCache.set(key, src);
    return src;
  }
  function logoImg(a, alt, style) {
    const src = clean(a && a.logo), assetRef = clean(a && a.logoAssetRef), id = clean(a && a.id);
    const attrs = assetRef && id ? ' data-asg-logo-id="' + U.esc(id) + '" data-asg-logo-ref="' + U.esc(assetRef) + '"' : '';
    const hidden = assetRef && id ? ';visibility:hidden' : '';
    return '<img' + attrs + (src ? ' src="' + U.esc(src) + '"' : '') + ' alt="' + U.esc(alt || 'Logo') + '" style="' + (style || '') + hidden + '">';
  }
  function hydrateLogoAssets(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('img[data-asg-logo-ref]').forEach(img => {
      if (img.dataset.asgLogoWired === '1') return;
      img.dataset.asgLogoWired = '1';
      const reveal = () => { img.style.visibility = 'visible'; };
      const recover = async () => {
        if (img.dataset.asgLogoResolving === '1') return;
        img.dataset.asgLogoResolving = '1';
        try {
          img.src = await resolveLogoAsset(img.dataset.asgLogoId, img.dataset.asgLogoRef);
          if (img.complete && img.naturalWidth > 0) reveal();
        } catch (error) {
          img.removeAttribute('src');
          img.alt = 'Logo no disponible';
          reveal();
          try { console.warn('[Orbit Aseguradoras] LOGO_ASSET_RESOLVE_FAILED', error && (error.code || error.message) || error); } catch (e) {}
        }
      };
      img.addEventListener('load', reveal);
      img.addEventListener('error', recover, { once: true });
      if (!img.getAttribute('src')) recover();
      else if (img.complete) {
        if (img.naturalWidth > 0) reveal();
        else recover();
      }
    });
  }

  function tenantInsurerConfig() {
    const id = tenantId();
    return [].concat(window.OrbitTenantInsurerConfigsP10 || []).find(item => clean(item && item.tenantId) === id) || {};
  }
  function preferredCountries() {
    const configured = [].concat(tenantInsurerConfig().preferredInsurerCountryOrder || []).map(item => clean(item).toUpperCase()).filter(Boolean);
    if (configured.length) return configured;
    return [].concat(Orbit.PAISES || []).map(item => clean(item && item.id).toUpperCase()).filter(id => id && id !== 'TODOS');
  }
  function saveOrder(value) { orderMode = value || 'country'; }
  function countryRank(country) { const idx = preferredCountries().indexOf(clean(country).toUpperCase()); return idx >= 0 ? idx : 999; }
  function recentValue(row) { const value = row && (row.updatedAt || row.conocimientoActualizadoAt || row.ultimaRevision || row.fuenteFecha || row.createdAt); const time = value ? Date.parse(value) : 0; return Number.isFinite(time) ? time : 0; }
  function compareInsurers(a, b) {
    if (orderMode === 'name') return clean(a.nombre).localeCompare(clean(b.nombre), 'es');
    if (orderMode === 'active') return Number(b.vinculada !== false) - Number(a.vinculada !== false) || countryRank(a.pais) - countryRank(b.pais) || clean(a.nombre).localeCompare(clean(b.nombre), 'es');
    if (orderMode === 'recent') return recentValue(b) - recentValue(a) || clean(a.nombre).localeCompare(clean(b.nombre), 'es');
    return countryRank(a.pais) - countryRank(b.pais) || clean(a.nombre).localeCompare(clean(b.nombre), 'es');
  }
  function paisOK(p) { return !Orbit.pais || Orbit.pais === 'TODOS' || p === Orbit.pais; }
  function up(id, patch) { return S().update('aseguradoras', id, patch); }
  function reload() { if (host) render(host); }
  function roleKey(value) { return norm(value).replace(/\s+/g, ''); }
  function isFirestoreLabStore() {
    try { const raw = S().raw && S().raw(); return !!(raw && raw.__backend && raw.__backend.mode === 'firestore-lab'); } catch (e) { return false; }
  }
  function waitBackendWrite(collection, id, op, timeoutMs) {
    if (!isFirestoreLabStore()) return Promise.resolve({ ok: true, local: true });
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error, detail) => {
        if (done) return; done = true;
        clearTimeout(timer);
        window.removeEventListener('orbit:backend:write-ok', onOk);
        window.removeEventListener('orbit:backend:write-error', onError);
        error ? reject(error) : resolve(detail || { ok: true });
      };
      const matches = event => event && event.detail && event.detail.collection === collection && event.detail.id === id && event.detail.op === op;
      const onOk = event => { if (matches(event)) finish(null, event.detail); };
      const onError = event => { if (matches(event)) finish(new Error(event.detail.error || 'WRITE_REJECTED')); };
      const timer = setTimeout(() => finish(new Error('WRITE_ACK_TIMEOUT')), timeoutMs || 20000);
      window.addEventListener('orbit:backend:write-ok', onOk);
      window.addEventListener('orbit:backend:write-error', onError);
    });
  }
  const ACCESO_ESTADOS = ['Sin verificar', 'Acceso disponible', 'Requiere actualización', 'Sin acceso registrado'];
  const ACCESO_TONE = { 'Sin verificar': 'warn', 'Acceso disponible': 'ok', 'Requiere actualización': 'danger', 'Sin acceso registrado': 'neutral' };

  /* ---- Rol ACTIVO (no el rol base de Auth): usa Orbit.session.rol() si existe ---- */
  function activeRole() {
    try { if (Orbit.session && Orbit.session.rol) return Orbit.session.rol(); } catch (e) {}
    try { if (Orbit.auth && Orbit.auth.user && Orbit.auth.user()) return Orbit.auth.user().rol || 'Asesor'; } catch (e) {}
    return 'Asesor';
  }
  function actorNombre() { const u = (Orbit.auth && Orbit.auth.user && Orbit.auth.user()) || {}; return u.nombre || 'usuario'; }
  /* Extras/restricciones granulares por asesor (además del rol activo): un asesor puede
     tener 'aseguradoras_editar' en permisosExtra (extra) o en restricciones (revoca aunque
     el rol activo lo permitiría). No requiere tocar core/config.js — vive en el registro
     del asesor vinculado a la sesión activa. */
  function asesorActivo() {
    try { const asesorId = Orbit.session && Orbit.session.asesorId && Orbit.session.asesorId(); return asesorId ? (S().get('asesores', asesorId) || {}) : {}; } catch (e) { return {}; }
  }
  function canEdit() {
    const a = asesorActivo();
    if ((a.restricciones || []).indexOf('aseguradoras_editar') >= 0) return false;
    if ((a.permisosExtra || []).indexOf('aseguradoras_editar') >= 0) return true;
    try { if (Orbit.access && Orbit.access.can && Orbit.access.can('aseguradoras', 'edit') === true) return true; } catch (e) {}
    return ['direccion', 'admin', 'superadmin', 'superadministrador', 'operativo'].indexOf(roleKey(activeRole())) >= 0;
  }
  function canManageCredentials() { return canEdit(); }
  function log(a, entrada) {
    const hist = (a.actividad || []).slice();
    hist.unshift(Object.assign({ fecha: new Date().toISOString(), responsable: actorNombre() + ' · ' + activeRole() }, entrada));
    return hist.slice(0, 60);
  }
  /* auditoría EXTERNA (sobrevive aunque se borre la entidad) */
  function auditExterna(entrada) {
    try { S().insert('auditoriaAsegExterna', Object.assign({ id: 'audasg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), fecha: new Date().toISOString(), responsable: actorNombre() + ' · ' + activeRole() }, entrada)); } catch (e) {}
  }

  /* ===================== MOTOR DE FUENTES/CONOCIMIENTO (Tarifas) ===================== */
  const SOURCE_TYPES=(Orbit.insurerSourceRegistry&&Orbit.insurerSourceRegistry.TAXONOMY?Orbit.insurerSourceRegistry.TAXONOMY.map(x=>x[0]):['otro_requiere_clasificacion']);
  const SOURCE_STATES = ['Documento recibido', 'Clasificado', 'Persistido', 'Requiere validación', 'Validado', 'Conocimiento incompleto', 'Listo para habilitar', 'Habilitado para Cotizador', 'Habilitado para Comparativo'];
  // dimensiones extendidas — no todas se capturan en la UI de docs aún (país/moneda/ramo sí);
  // el resto queda disponible en el contrato para consumidores/importadores futuros.
  const DIMENSION_KEYS = ['pais', 'moneda', 'ramo', 'producto', 'familiaProducto', 'subtipoProducto', 'segmento', 'tipoRiesgo', 'tipoVehiculo', 'usoVehiculo', 'plan'];
  const CAT_TO_TYPE=Object.fromEntries((Orbit.insurerSourceRegistry&&Orbit.insurerSourceRegistry.TAXONOMY||[]).map(x=>[x[1],x[0]]));
  function legacyType(cat){return Orbit.insurerSourceRegistry&&Orbit.insurerSourceRegistry.taxonomyId?Orbit.insurerSourceRegistry.taxonomyId(cat):(CAT_TO_TYPE[cat]||'otro_requiere_clasificacion');}
  function normalizarFuente(d,a){if(Orbit.insurerSourceRegistry&&typeof Orbit.insurerSourceRegistry.normalize==='function'){const n=Orbit.insurerSourceRegistry.normalize(d,a);return Object.assign({},d,n,{familiaProducto:d.familiaProducto||'',subtipoProducto:d.subtipoProducto||'',segmento:d.segmento||'',tipoRiesgo:d.tipoRiesgo||'',tipoVehiculo:d.tipoVehiculo||'',usoVehiculo:d.usoVehiculo||''});}return Object.assign({id:d.id,nombre:d.nombre||'Documento',cat:d.cat||'Otro/requiere clasificación',tipo:d.tipo||legacyType(d.cat),pais:d.pais||a.pais,moneda:d.moneda||(a.pais==='GT'?'GTQ':'COP'),ramo:d.ramo||'',producto:d.producto||'',plan:d.plan||'',estado:d.estado||'Documento recibido',version:d.version||1,vigencia:d.vigencia||''},d);}
  function sourceDimensions(d) { const o = {}; DIMENSION_KEYS.forEach(k => { if (d[k]) o[k] = d[k]; }); return o; }
  // Insurer source aliases remain product-specific; do not use broad substring
  // matching or extend country/role visibility. 'Auto', 'Vehículos' and
  // 'Automóviles' are the documented names of the same vehicle insurance ramo.
  function sameInsurerRamo(a,b){
    const left=norm(a),right=norm(b);
    if(!left||!right)return !left&&!right;
    if(left===right)return true;
    const motor=new Set(['auto','automovil','automoviles','vehiculo','vehiculos']);
    return motor.has(left)&&motor.has(right);
  }
  function sourceCombinationKey(d) { return DIMENSION_KEYS.map(k => d[k] || '—').join(' · '); }
  function groupLabel(key) { const parts=clean(key).split(' · ').filter(x=>x&&x!=='—'); return parts.join(' · ')||'Dimensiones pendientes'; }
  function sourceIdentity(item) { return clean(item && (item.documentId || item.sourceDocumentId || item.id || item.nombre || item.fileName || item.archivo)).toLowerCase(); }
  function uniqueText(values){return [...new Set([].concat(values||[]).map(clean).filter(Boolean))];}
  function productOptionsFor(a,ramo){
    let rows=[];try{rows=Orbit.cat&&typeof Orbit.cat.subramosDe==='function'?Orbit.cat.subramosDe(a.pais,ramo)||[]:[];}catch(e){}
    [].concat(a.docsRequeridos||[],a.docs||[],knowledgeSources(a)||[],knowledgeProductsFor(a)||[])
      .forEach(x=>{if((!x?.pais||clean(x.pais).toUpperCase()===clean(a.pais).toUpperCase())&&(!ramo||sameInsurerRamo(x&&x.ramo,ramo))){if(x&&x.producto)rows.push(x.producto);}});
    return uniqueText(rows).sort((x,y)=>x.localeCompare(y,'es'));
  }
  function planOptionsFor(a,ramo,producto){
    const out=[];const det=a&&a.ramosDetalle&&a.ramosDetalle[ramo]||{},raw=det.planes||det.plan||[];
    [].concat(raw||[]).flatMap(v=>String(v||'').split(/[;,|]/)).map(clean).filter(Boolean).forEach(v=>out.push(v));
    [].concat(a.docsRequeridos||[],a.docs||[],knowledgeSources(a)||[],knowledgeProductsFor(a)||[])
      .forEach(x=>{if(x&&(!x.pais||clean(x.pais).toUpperCase()===clean(a.pais).toUpperCase())&&(!ramo||sameInsurerRamo(x.ramo,ramo))&&(!producto||norm(x.producto)===norm(producto))){
        [].concat(x.plan||[],x.planes||[]).forEach(value=>{if(typeof value==='string')out.push(value);});
      }});
    return uniqueText(out).sort((x,y)=>x.localeCompare(y,'es'));
  }
  function commercialPlanCatalog(a,ramo){let out=[];try{out=out.concat(Orbit.cat&&Orbit.cat.get?Orbit.cat.get('planes')||[]:[]);}catch(e){}out=out.concat(planOptionsFor(a,ramo,''));return uniqueText(out).sort((x,y)=>x.localeCompare(y,'es'));}
  function commercialProductCatalog(a,ramo){let out=[];try{out=Orbit.cat&&typeof Orbit.cat.subramosDe==='function'?Orbit.cat.subramosDe(a.pais,ramo)||[]:[];}catch(e){}if(!out.length){try{out=Orbit.cat&&Orbit.cat.get?Orbit.cat.get('productos')||[]:[];}catch(e){}}return uniqueText(out.concat(productOptionsFor(a,ramo))).sort((x,y)=>x.localeCompare(y,'es'));}
  function selectedCommercialList(a,ramo,key,legacyKey){const det=a&&a.ramosDetalle&&a.ramosDetalle[ramo]||{},raw=det[key]!=null?det[key]:det[legacyKey];return uniqueText([].concat(raw||[]).flatMap(v=>String(v||'').split(/[;,|]/))).sort((x,y)=>x.localeCompare(y,'es'));}
  function multiCheckOptions(values,selected,attr,ramo){const chosen=new Set([].concat(selected||[]).map(clean));return '<div class="insurer-offering-checks">'+uniqueText(values).map(v=>'<label><input type="checkbox" '+attr+'="'+U.esc(ramo)+'" value="'+U.esc(v)+'" '+(chosen.has(clean(v))?'checked':'')+'><span>'+U.esc(v)+'</span></label>').join('')+'</div>';}
  function selectOptions(values,current,blank){return (blank!=null?'<option value="">'+U.esc(blank)+'</option>':'')+uniqueText(values).map(v=>'<option value="'+U.esc(v)+'" '+(clean(v)===clean(current)?'selected':'')+'>'+U.esc(v)+'</option>').join('');}
  function visibleState(value) {
    const key = norm(value).replace(/ /g, '_');
    if (/habilitado.*cotizador/.test(key)) return 'Habilitado para Cotizador';
    if (/habilitado.*comparativo/.test(key)) return 'Habilitado para Comparativo';
    if (/requiere.*valid|requires.*valid/.test(key)) return 'Requiere validación';
    if (/validado|validated/.test(key)) return 'Validado';
    if (/persist|metadata_persisted/.test(key)) return 'Persistido';
    if (/mapeado|mapped|lectura_preparada|propuesta_lista/.test(key)) return 'Clasificado';
    if (/incomplet|conflict|error/.test(key)) return 'Conocimiento incompleto';
    return clean(value) || 'Documento recibido';
  }
  function tenantKnowledgeSummaries() {
    const id = tenantId();
    return [].concat(window.OrbitTenantInsurerKnowledgeSummaries || []).filter(item => clean(item && item.tenantId) === id);
  }
  function tenantKnowledgeSummary() {
    const rows = tenantKnowledgeSummaries();
    if (!rows.length) return null;
    return {
      tenantId: tenantId(),
      evidence: rows.reduce((acc, item) => acc.concat(item && item.evidence || []), []),
      productDomains: rows.reduce((acc, item) => acc.concat(item && item.productDomains || []), []),
      insurers: rows.reduce((acc, item) => acc.concat(item && item.insurers || []), [])
    };
  }
  function insurerNames(row) { return [row && row.nombre, row && row.canonicalName, row && row.displayName].concat(row && row.aliases || []).map(norm).filter(Boolean); }
  function mergeKnowledgeRows(rows) {
    if (!rows.length) return null;
    const out = Object.assign({}, rows[0]), sourceMap = Object.create(null), sources = [], productMap = Object.create(null), knowledgeProducts = [];
    rows.forEach(item => {
      [].concat(item && item.sources || []).forEach(source => {
        const key = sourceIdentity(source) || ('source_' + sources.length);
        if (!sourceMap[key]) { sourceMap[key] = {}; sources.push(key); }
        sourceMap[key] = Object.assign({}, sourceMap[key], source);
      });
      [].concat(item && item.knowledgeProducts || []).forEach(product => {
        const key = clean(product && product.id) || [product && product.pais, product && product.ramo, product && product.producto].map(norm).join('|') || ('product_' + knowledgeProducts.length);
        if (!productMap[key]) { productMap[key] = {}; knowledgeProducts.push(key); }
        productMap[key] = Object.assign({}, productMap[key], product);
      });
      out.aliases = Array.from(new Set([].concat(out.aliases || [], item && item.aliases || []).filter(Boolean)));
    });
    out.sources = sources.map(key => sourceMap[key]);
    out.knowledgeProducts = knowledgeProducts.map(key => productMap[key]);
    return out;
  }
  function mappedSummaryFor(row) {
    const names = insurerNames(row);
    const matches = tenantKnowledgeSummaries().reduce((acc, registry) => acc.concat(registry && registry.insurers || []), []).filter(item => [item && item.insurerName].concat(item && item.aliases || []).map(norm).filter(Boolean).some(name => names.indexOf(name) >= 0));
    return mergeKnowledgeRows(matches);
  }
  function tenantProductDomains() {
    const map = Object.create(null), order = [];
    tenantKnowledgeSummaries().forEach(registry => {
      [].concat(registry && registry.productDomains || []).forEach(item => {
        const key = norm(item && item.pais) + '|' + norm(item && item.ramo);
        if (!map[key]) order.push(key);
        map[key] = Object.assign({}, map[key], item);
      });
    });
    return order.map(key => map[key]);
  }
  function mappedSummaryRows(row) {
    const summary = mappedSummaryFor(row);
    return [].concat(summary && summary.sources || []).map(item => Object.assign({}, item, {
      id: clean(item.id || item.documentId || item.sourceDocumentId),
      nombre: clean(item.nombre || item.fileName || item.archivo || item.documentId) || 'Fuente mapeada',
      estado: visibleState(item.estado || item.status || 'Clasificado'),
      sourceOrigin: 'Clasificado'
    }));
  }
  function persistedKnowledgeRows(row) {
    try {
      const service = Orbit.services && Orbit.services.aseguradorasKnowledgeP09;
      const result = service && typeof service.read === 'function' ? service.read({ tenantId: tenantId(), aseguradoraId: row.id }) : null;
      if (!result || result.ok === false) return [];
      return [].concat(result.sources || []).map(item => Object.assign({}, item, { estado: visibleState(item.estado || item.status || 'Persistido'), sourceOrigin: 'Persistido' }));
    } catch (e) { return []; }
  }
  function rawKnowledgeSources(row){const map=Object.create(null),order=[];[mappedSummaryRows(row),persistedKnowledgeRows(row),[].concat(row.docs||[]).map(item=>Object.assign({},item,{sourceOrigin:'Ficha'}))].forEach(group=>group.forEach(item=>{const key=sourceIdentity(item)||('source_'+order.length);if(!map[key]){map[key]={};order.push(key);}map[key]=Object.assign({},map[key],item,{estado:visibleState(item.estado||item.status)});}));return order.map(key=>map[key]);}
  function knowledgeSources(row){const raw=rawKnowledgeSources(row);return Orbit.insurerSourceRegistry&&typeof Orbit.insurerSourceRegistry.buildForInsurer==='function'?Orbit.insurerSourceRegistry.buildForInsurer(row,raw):raw;}
  function configuredKnowledgeSummarySrc() { return clean(tenantInsurerConfig().knowledgeSummarySrc); }
  function refreshOwnerView() {
    const open = document.getElementById('asg-ficha');
    if (open && open.dataset.id && S().get('aseguradoras', open.dataset.id)) {
      const st = fichaState[open.dataset.id];
      // Async knowledge hydration must never replace an active edit form.
      // In particular, replacing a file input clears the browser FileList and can discard a pending logo.
      if (st && st.editing) { st.knowledgeRefreshPending = true; return; }
      ficha(open.dataset.id, undefined, true);
    } else reload();
  }
  function ensureKnowledgeSummaryLoaded() {
    if (tenantKnowledgeSummary() || knowledgeSummaryLoading) return;
    const src = configuredKnowledgeSummarySrc();
    if (!src || document.querySelector('script[data-orbit-insurer-summary-owner]')) return;
    knowledgeSummaryLoading = true;
    const script = document.createElement('script');
    script.src = src + (src.indexOf('?') >= 0 ? '&' : '?') + 'v=20261003-knowledge-r9';
    script.async = false;
    script.setAttribute('data-orbit-insurer-summary-owner', tenantId() || 'tenant');
    script.onload = function () { knowledgeSummaryLoading = false; refreshOwnerView(); };
    script.onerror = function () { knowledgeSummaryLoading = false; };
    document.head.appendChild(script);
  }
  function extraKnowledgeHtml(row,filter) {
    filter=filter||{};
    const rows = knowledgeSources(row).filter(item => item.sourceOrigin !== 'Ficha').filter(item=>(!filter.ramo||norm(item.ramo)===norm(filter.ramo))&&(!filter.producto||norm(item.producto)===norm(filter.producto)));
    if (!rows.length) return '<div class="cfg-note" style="margin-top:10px">Sin conocimiento adicional mapeado o persistido para esta aseguradora.</div>';
    return '<div class="asg-sec-t" style="margin-top:14px">🧠 Fuentes mapeadas y persistidas</div><div style="display:grid;gap:7px">' + rows.map(item => {
      const nd = normalizarFuente(item, row), ev = evaluarFuente(nd);
      const dims = [nd.pais, nd.moneda, nd.ramo, nd.producto].filter(Boolean).join(' · ') || 'Dimensiones pendientes';
      return '<div class="asg-row" style="background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 10px"><span style="flex:1"><b>' + U.esc(nd.nombre || 'Fuente') + '</b><small class="muted" style="display:block">' + U.esc(item.sourceOrigin || 'Conocimiento') + ' · ' + U.esc(dims) + '</small></span><span class="badge ' + (ev.estado.indexOf('Habilitado') === 0 ? 'ok' : ev.estado === 'Conocimiento incompleto' ? 'danger' : 'neutral') + '">' + U.esc(ev.estado) + '</span></div>';
    }).join('') + '</div>';
  }
  function knowledgeProductsFor(row) {
    const summary = mappedSummaryFor(row);
    return [].concat(summary && summary.knowledgeProducts || []);
  }
  function knowledgeStatusLabel(value) {
    const key = clean(value).toUpperCase();
    if (/VALIDADO|CONCORDANTE|ACTIVA/.test(key)) return 'Con evidencia';
    if (/HISTORIC/.test(key)) return 'Fuente histórica';
    if (/REQUIERE|PENDIENTE|RECIBIDA/.test(key)) return 'Requiere revisión';
    return clean(value).replace(/_/g, ' ') || 'Pendiente';
  }
  function knowledgeFactsHtml(row,filter) {
    filter=filter||{};
    const products = knowledgeProductsFor(row).filter(p=>(!filter.ramo||norm(p&&p.ramo)===norm(filter.ramo))&&(!filter.producto||norm(p&&p.producto)===norm(filter.producto)));
    if (!products.length) return '<div class="cfg-note" style="margin-top:12px"><b>Conocimiento verificable:</b> todavía no hay reglas o hechos del producto con fuente suficiente. El sistema no aplicará valores genéricos en su lugar.</div>';
    const sources = knowledgeSources(row);
    const sourceNames = Object.create(null);
    sources.forEach(item => { const key = clean(item.id || item.documentId || item.sourceDocumentId); if (key) sourceNames[key] = clean(item.nombre || item.fileName || item.archivo || key); });
    return '<div class="asg-sec-t" style="margin-top:16px">🧠 Conocimiento vigente y observado · con evidencia</div>' +
      '<div class="cfg-note" style="margin-bottom:9px">Estos datos provienen de tarifarios, cotizadores, pólizas o cotizaciones reales identificadas. Un hecho observado en una muestra se mantiene limitado a ese producto/versión hasta tener autoridad suficiente para generalizarlo.</div>' +
      '<div style="display:grid;gap:10px">' + products.map(product => {
        const rules = [].concat(product && product.rules || []);
        const warnings = [].concat(product && product.warnings || []);
        const sourceLabels = [].concat(product && product.sources || []).map(id => sourceNames[clean(id)] || clean(id)).filter(Boolean);
        return '<div style="border:1px solid var(--line);border-radius:10px;padding:10px;background:var(--card)">' +
          '<div style="display:flex;gap:8px;justify-content:space-between;align-items:flex-start;flex-wrap:wrap"><div><b>' + U.esc([product.ramo, product.producto].filter(Boolean).join(' · ') || 'Producto') + '</b><div class="muted" style="font-size:11px">' + U.esc([product.pais, product.moneda, product.vigencia].filter(Boolean).join(' · ')) + '</div></div><span class="badge neutral">' + U.esc(knowledgeStatusLabel(product.estado)) + '</span></div>' +
          (rules.length ? '<div style="display:grid;gap:5px;margin-top:9px">' + rules.map(rule => '<div style="display:grid;grid-template-columns:minmax(135px,.8fr) minmax(180px,1.4fr);gap:8px;font-size:11.5px;padding:5px 0;border-top:1px dashed var(--line-2)"><b>' + U.esc(rule.label || 'Criterio') + '</b><span>' + U.esc(rule.value || 'Pendiente') + '</span></div>').join('') + '</div>' : '<div class="muted" style="font-size:11.5px;margin-top:8px">Fuente recibida; extracción o validación aún pendiente.</div>') +
          (sourceLabels.length ? '<div class="muted" style="font-size:10.5px;margin-top:8px"><b>Fuentes:</b> ' + sourceLabels.map(U.esc).join(' · ') + '</div>' : '') +
          (warnings.length ? '<div class="cfg-note" style="margin-top:8px">' + warnings.map(U.esc).join('<br>') + '</div>' : '') +
        '</div>';
      }).join('') + '</div>';
  }
  function knowledgeRoadmapHtml(row) {
    const pais = clean(row && row.pais).toUpperCase();
    const canonical = Orbit.cat && typeof Orbit.cat.ramosDe === 'function' ? Orbit.cat.ramosDe(pais) : [];
    const mapped = knowledgeSources(row).map(item => normalizarFuente(item, row));
    const products = knowledgeProductsFor(row);
    const statuses = Object.create(null);
    canonical.forEach(ramo => {
      const hasValidated = products.some(p => norm(p && p.ramo) === norm(ramo) && /VALIDADO|CONCORDANTE|MUESTRA/.test(clean(p && p.estado).toUpperCase()));
      const hasMapped = mapped.some(d => norm(d && d.ramo) === norm(ramo));
      statuses[ramo] = hasValidated ? 'Con evidencia actual' : (hasMapped ? 'Con fuente histórica / por revisar' : 'Pendiente de fuente');
    });
    if (!canonical.length) return '';
    return '<div class="asg-sec-t" style="margin-top:16px">Cobertura de conocimiento por producto</div>' +
      '<div class="cfg-note" style="margin-bottom:9px">La ficha no se limita a Automóviles. Los demás ramos se incorporan por aseguradora y producto conforme aportemos fuentes; lo no documentado permanece pendiente y no genera cálculos automáticos.</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' + canonical.map(ramo => {
        const st = statuses[ramo], tone = st === 'Con evidencia actual' ? 'ok' : (st.indexOf('histórica') >= 0 ? 'neutral' : 'warn');
        return '<span class="badge ' + tone + '" title="' + U.esc(st) + '">' + U.esc(ramo) + ' · ' + U.esc(st) + '</span>';
      }).join('') + '</div>';
  }

  /* Evalúa una fuente y devuelve estado + capacidades de consumo (no solo texto).
     Suficiencia mínima: país + moneda + ramo. Sin eso, "Conocimiento incompleto"
     sin importar el estado que el usuario haya declarado — y NINGUNA capacidad. */
  function evaluarFuente(d) {
    const completa = !!(d.pais && d.moneda && d.ramo);
    const estado = completa ? (d.estado || 'Documento recibido') : 'Conocimiento incompleto';
    const habCot = completa && estado === 'Habilitado para Cotizador';
    const habComp = completa && estado === 'Habilitado para Comparativo';
    return {
      estado,
      sirveParaTarifas: habCot || habComp,
      sirveParaReglas: completa && d.tipo === 'tarifario' && (habCot || habComp),
      sirveParaPresentacion: completa && (d.tipo === 'cotizacion_ejemplo' || d.tipo === 'poliza_ejemplo'),
      sirveParaComparativo: habComp,
      sirveParaCondiciones: completa && ['formulario', 'manual', 'circular'].indexOf(d.tipo) >= 0,
      sirveParaCasosPrueba: completa && d.tipo === 'cotizacion_ejemplo',
      requiereEjemploCotizacion: d.tipo === 'tarifario' && !completa,
      habilitadoCotizador: habCot
    };
  }
  function resumenFuentes(a) {
    const docs = knowledgeSources(a).map(d => normalizarFuente(d, a));
    const out = {}; SOURCE_STATES.concat(['Conocimiento incompleto']).forEach(s => out[s] = 0);
    docs.forEach(d => { const e = evaluarFuente(d).estado; out[e] = (out[e] || 0) + 1; });
    return out;
  }
  function resumenGrupos(a) {
    const docs = knowledgeSources(a).map(d => normalizarFuente(d, a));
    const g = {};
    docs.forEach(d => { const k = sourceCombinationKey(d); (g[k] = g[k] || []).push(d); });
    return Object.keys(g).map(k => {
      const evs = g[k].map(evaluarFuente);
      const incompleto = evs.some(e => e.estado === 'Conocimiento incompleto');
      // habilitado de grupo exige CONJUNTO suficiente: al menos una fuente con tarifas/reglas Y ninguna incompleta
      const habilitado = !incompleto && evs.some(e => e.habilitadoCotizador || e.sirveParaComparativo);
      return { key: k, label: groupLabel(k), docs: g[k], estado: incompleto ? 'Conocimiento incompleto' : (habilitado ? 'Habilitado' : 'Pendiente') };
    });
  }

  /* ===================== DIRECTORIO ===================== */
  function humanPreviewFixtureId(){return'b4003qa_human_insurer_r20';}
  function humanPreviewFixture(){
    const id=humanPreviewFixtureId(),existing=S().get('aseguradoras',id);if(existing)return existing;
    return {id,__syntheticQa:true,previewWrite:true,previewSource:'r20-human-uat',tenantId:tenantId(),nombre:'PRUEBA PREVIEW · Aseguradora',canonicalName:'PRUEBA PREVIEW · Aseguradora',displayName:'PRUEBA PREVIEW · Aseguradora',pais:'GT',moneda:'GTQ',activo:true,vinculada:true,estado:'Activa',contactos:[],portales:[],cuentas:[],ramos:['Auto'],ramosDetalle:{Auto:{segmento:'Individual',plan:''}},ramosHabilitados:{Auto:{cotizador:false}},docsRequeridos:[],docs:[],actividad:[],cotTasas:{},cotTasasValidadas:{},observaciones:'Fixture temporal aislado para validar UI y persistencia en Preview.'};
  }
  async function openHumanPreviewFixture(){
    const id=humanPreviewFixtureId(),existing=S().get('aseguradoras',id);
    if(!existing){
      if(!S().insertDurable)throw new Error('INSURER_PREVIEW_UAT_DURABLE_INSERT_REQUIRED');
      await S().insertDurable('aseguradoras',humanPreviewFixture());
      const readback=S().get('aseguradoras',id);if(!readback)throw new Error('INSURER_PREVIEW_UAT_READBACK_MISSING');
    }
    ficha(id);
  }
  // Do not render unconfirmed protected data as a genuine empty directory.
  function protectedDirectoryReadiness(){
    const store=S();
    if(!store||store._protectedCandidate!==true||typeof store._productStatus!=='function')return 'ready';
    const state=store._productStatus()||{};
    if((state.serverConfirmedCollections||[]).includes('aseguradoras'))return 'ready';
    if((state.deniedCollections||[]).includes('aseguradoras'))return 'denied';
    if((state.snapshotErrors||{}).aseguradoras)return 'failed';
    return 'loading';
  }
  function insurerPolicyCountReadiness(){
    const store=S();
    if(!store||store._protectedCandidate!==true||typeof store._productStatus!=='function')return 'ready';
    const state=store._productStatus()||{};
    if((state.deniedCollections||[]).includes('polizas'))return 'denied';
    if((state.snapshotErrors||{}).polizas)return 'failed';
    return (state.serverConfirmedCollections||[]).includes('polizas')?'ready':'loading';
  }
  function render(h) {
    host = h;
    ensureKnowledgeSummaryLoaded();
    const readState=protectedDirectoryReadiness();
    const todas=readState==='ready'?S().all('aseguradoras'):[];
    const policyCountState=insurerPolicyCountReadiness();
    let all = todas.filter(a => paisOK(a.pais));
    if (fPais !== 'TODOS') all = all.filter(a => a.pais === fPais);
    if (fRamo) all = all.filter(a => (a.ramos || []).includes(fRamo));
    if (fEstado === 'ACTIVAS') all = all.filter(a => a.vinculada !== false);
    if (fEstado === 'INACTIVAS') all = all.filter(a => a.vinculada === false);
    if (q.trim()) {
      const t = q.trim().toLowerCase();
      all = all.filter(a => (a.nombre || '').toLowerCase().includes(t) || (a.nit || '').toLowerCase().includes(t)
        || (a.contactos || []).some(c => (c.nombre || '').toLowerCase().includes(t))
        || (a.ramos || []).some(r => r.toLowerCase().includes(t)));
    }
    all = all.slice().sort(compareInsurers);
    const ramosAll = Array.from(new Set(todas.reduce((acc, a) => acc.concat(a.ramos || []), []))).sort();
    const base = todas.filter(a => paisOK(a.pais));
    const vinc = base.filter(a => a.vinculada !== false);
    const conContactoPpal = base.filter(a => (a.contactos || []).some(c => c.principal));
    const conAcceso = base.filter(a => (a.portales || []).some(p => p.estadoAcceso === 'Acceso disponible'));
    const conDocs = base.filter(a => (a.docs || []).length);
    const pendActualizar = base.filter(a => (a.portales || []).some(p => p.estadoAcceso === 'Requiere actualización'));
    const puedeEditar = canEdit() && readState==='ready';

    host.innerHTML = `<div class="page">
      ${K.banner({ icon: '🏢', title: 'Aseguradoras', sub: 'Directorio de aseguradoras vinculadas', features: [], actions: `${puedeEditar ? `<button class="btn ghost" id="asg-imp" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.25)">✨ Importar</button>` : ''}${puedeEditar ? '<button class="btn primary" id="asg-new" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.28)">+ Aseguradora</button>' : ''}` })}
      ${isB2PreviewHost()&&puedeEditar?'<div class="insurer-preview-uat" data-insurer-preview-uat="1"><div><b>🧪 Ficha de prueba Preview</b><p>Úsala para probar logo, productos/planes, requisitos y documentos. Está aislada y no modifica una aseguradora real.</p></div><button class="btn primary" id="asg-preview-uat">Abrir ficha de prueba</button></div>':''}
      ${K.kpis([
        { label: 'Activas', val: vinc.length, color: 'var(--ok)', foot: 'de ' + base.length + ' en directorio', footTone: 'up', onclick: "Orbit.modules.aseguradoras.kpi('activas')" },
        { label: 'Con contacto principal', val: conContactoPpal.length, color: 'var(--red)', foot: 'marcado como principal', onclick: "Orbit.modules.aseguradoras.kpi('contacto')" },
        { label: 'Con acceso disponible', val: conAcceso.length, color: 'var(--info)', foot: 'según último registro', onclick: "Orbit.modules.aseguradoras.kpi('acceso')" },
        { label: 'Con documentación', val: conDocs.length, color: 'var(--ink-3)', foot: 'con documentos cargados', onclick: "Orbit.modules.aseguradoras.kpi('docs')" },
        { label: 'Requieren actualización', val: pendActualizar.length, color: 'var(--warn)', foot: 'revisar acceso', footTone: pendActualizar.length ? 'down' : undefined, onclick: "Orbit.modules.aseguradoras.kpi('pend')" }
      ].map(item => readState==='ready'?item:Object.assign({},item,{val:'—',foot:readState==='loading'?'Consultando directorio…':'Lectura no confirmada',onclick:null})))}
      ${readState==='ready'?'':('<div class="cfg-note" data-insurer-readiness="'+readState+'" role="status" aria-live="polite" style="margin-bottom:14px">'+U.esc(readState==='loading'?'Consultando directorio autorizado…':readState==='denied'?'El rol activo no tiene acceso al directorio.':'La lectura protegida no se confirmó; vuelve a abrir el módulo.')+'</div>')}
      ${!puedeEditar ? `<div class="cfg-note" style="margin-bottom:14px">Vista de solo lectura para tu rol (<b>${U.esc(activeRole())}</b>).</div>` : ''}
      <div class="card pad" style="margin-bottom:14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <input id="asg-q" class="o-sel" style="flex:1.5;min-width:200px" placeholder="🔎 Buscar por nombre, NIT, contacto o ramo…" value="${U.esc(q)}">
        <select id="asg-fpais" class="o-sel" style="width:120px"><option value="TODOS" ${fPais === 'TODOS' ? 'selected' : ''}>Todo país</option><option value="GT" ${fPais === 'GT' ? 'selected' : ''}>GT</option><option value="CO" ${fPais === 'CO' ? 'selected' : ''}>CO</option></select>
        <select id="asg-fram" class="o-sel" style="width:160px"><option value="">Todo ramo</option>${ramosAll.map(r => `<option ${r === fRamo ? 'selected' : ''}>${r}</option>`).join('')}</select>
        <select id="asg-fest" class="o-sel" style="width:140px"><option value="TODAS" ${fEstado === 'TODAS' ? 'selected' : ''}>Todas</option><option value="ACTIVAS" ${fEstado === 'ACTIVAS' ? 'selected' : ''}>Activas</option><option value="INACTIVAS" ${fEstado === 'INACTIVAS' ? 'selected' : ''}>Inactivas</option></select>
        <select id="asg-order" class="o-sel" style="width:190px"><option value="country" ${orderMode === 'country' ? 'selected' : ''}>País preferido primero</option><option value="name" ${orderMode === 'name' ? 'selected' : ''}>Nombre A–Z</option><option value="active" ${orderMode === 'active' ? 'selected' : ''}>Activas primero</option><option value="recent" ${orderMode === 'recent' ? 'selected' : ''}>Actualización reciente</option></select>
      </div>
      <div class="asg-grid">${all.map(a => card(a,policyCountState)).join('') || '<div class="muted" data-insurer-list-readiness="' + readState + '" style="padding:16px">' + (readState==='ready'?'Sin resultados para este filtro.':readState==='loading'?'Consultando datos del directorio…':readState==='denied'?'Directorio no autorizado para el rol activo.':'Datos no confirmados por el servidor.') + '</div>'}</div>
    </div>`;
    hydrateLogoAssets(host);
    const previewUat=host.querySelector('#asg-preview-uat');if(previewUat)previewUat.addEventListener('click',async()=>{previewUat.disabled=true;try{await openHumanPreviewFixture();}catch(error){previewUat.disabled=false;U.toast('No fue posible preparar la ficha de prueba Preview.');}});
    if (host.querySelector('#asg-new')) host.querySelector('#asg-new').addEventListener('click', nueva);
    if (host.querySelector('#asg-imp')) host.querySelector('#asg-imp').addEventListener('click', () => { if (!canEdit()) { U.toast('Solo Dirección, Superadmin, Admin u Operativo puede importar.'); return; } Orbit.importa.open('directorio-aseguradoras', { onDone: reload }); });
    host.querySelector('#asg-q').addEventListener('input', e => { q = e.target.value; render(host); });
    host.querySelector('#asg-fpais').addEventListener('change', e => { fPais = e.target.value; render(host); });
    host.querySelector('#asg-fram').addEventListener('change', e => { fRamo = e.target.value; render(host); });
    host.querySelector('#asg-fest').addEventListener('change', e => { fEstado = e.target.value; render(host); });
    host.querySelector('#asg-order').addEventListener('change', e => { saveOrder(e.target.value); render(host); });
    host.querySelectorAll('[data-asg]').forEach(el => el.addEventListener('click', e => { if (e.target.closest('.asg-switch') || e.target.closest('[data-act]')) return; ficha(el.dataset.asg); }));
    host.querySelectorAll('[data-toggle]').forEach(t => t.addEventListener('change', async e => {
      e.stopPropagation();
      if (!canEdit()) { e.target.checked = !e.target.checked; U.toast('Solo Dirección, Superadmin, Admin u Operativo puede cambiar la vinculación.'); return; }
      const id = t.dataset.toggle, next = t.checked;
      const motivo = await U.prompt('Motivo del cambio de vinculación:', { title: next ? 'Activar aseguradora' : 'Desactivar aseguradora' });
      if (motivo == null) { e.target.checked = !next; return; }
      const cur = S().get('aseguradoras', id);
      up(id, { vinculada: next, actividad: log(cur, { cambio: (next ? 'Activada' : 'Desactivada') + ' la vinculación', motivo }) });
      render(host);
    }));
    host.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const [act, id] = [b.dataset.act, b.dataset.id];
      const a = S().get('aseguradoras', id); if (!a) return;
      if (act === 'contactar') { ficha(id); setTimeout(() => selectTab('contactos'), 0); }
      if (act === 'plataforma') { ficha(id); setTimeout(() => selectTab('plataformas'), 0); }
      if (act === 'drive') { if (a.drive) window.open(a.drive.match(/^https?:/) ? a.drive : 'https://' + a.drive, '_blank', 'noopener'); }
    }));
    const deepId = Orbit.route && Orbit.route.params && Orbit.route.params.ficha;
    if (deepId && S().get('aseguradoras', deepId)) {
      const preserveEditing = !!(fichaState[deepId] && fichaState[deepId].editing);
      ficha(deepId, undefined, preserveEditing);
    }
  }

  function card(a, policyReadState) {
    const on = a.vinculada !== false;
    // A protected role switch clears the policy cache before its next server
    // response. Empty cache is not evidence of zero policies.
    const policyText=policyReadState==='ready'
      ? S().where('polizas',p=>p.aseguradoraId===a.id).length+' pólizas'
      : policyReadState==='loading'?'Consultando pólizas…':'Pólizas no disponibles';
    const contactoP = (a.contactos || []).find(c => c.principal) || (a.contactos || [])[0];
    const portales = a.portales || [];
    const estAcc = portales.length ? (portales.some(p => p.estadoAcceso === 'Acceso disponible') ? 'Acceso disponible' : portales.some(p => p.estadoAcceso === 'Requiere actualización') ? 'Requiere actualización' : 'Pendiente de conexión segura') : 'Sin acceso registrado';
    const estDoc = (a.docs || []).length ? ((a.docs || []).length + ' documentos') : 'Sin documentos';
    const productos = (a.ramos || []).slice(0, 3);
    const logo = (a.logo || a.logoAssetRef) ? `<span class="asg-dot" style="padding:0;overflow:hidden">${logoImg(a, 'Logo de ' + U.text(a.nombre, 'aseguradora'), 'width:100%;height:100%;object-fit:contain')}</span>` : `<span class="asg-dot" style="background:${U.esc(a.color || '#5a6472')}">${U.esc(U.text(a.nombre, 'A')[0])}</span>`;
    return `<div class="asg-card ${on ? '' : 'off'}" data-asg="${a.id}">
      <div class="asg-card-h">
        ${logo}
        <div style="flex:1;min-width:0"><b>${U.esc(a.nombre)}</b><div class="muted" style="font-size:11.5px" data-insurer-policy-readiness="${policyReadState}">${U.esc(U.text(a.pais, 'País pendiente'))} · ${(a.ramos || []).length} ramos · ${U.esc(policyText)}</div></div>
        <label class="asg-switch" title="Vinculación" onclick="event.stopPropagation()"><input type="checkbox" data-toggle="${a.id}" ${on ? 'checked' : ''} ${canEdit() ? '' : 'disabled'}><span></span></label>
      </div>
      <div class="asg-card-tags">${productos.map(r => `<span class="badge neutral">${U.esc(U.text(r, 'Ramo pendiente'))}</span>`).join('')}</div>
      <div style="font-size:11.5px;color:var(--ink-2);margin-top:8px;display:grid;gap:3px">
        <div>👤 ${contactoP ? U.esc(contactoP.nombre || contactoP.area) + (contactoP.tel ? ' · ' + U.esc(contactoP.tel) : '') : 'Sin contacto registrado'}</div>
        <div>🔗 <span class="badge ${ACCESO_TONE[estAcc] || 'neutral'}" style="font-size:10.5px">${U.esc(U.text(estAcc, 'Sin acceso registrado'))}</span> · 📎 ${U.esc(U.text(estDoc, 'Sin documentos'))}</div>
      </div>
      <div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap">
        <button class="btn ghost sm" data-act="contactar" data-id="${a.id}">👤 Contactar</button>
        <button class="btn ghost sm" data-act="plataforma" data-id="${a.id}">🔗 Plataforma</button>
        ${a.drive ? `<button class="btn ghost sm" data-act="drive" data-id="${a.id}">📁 Drive</button>` : ''}
      </div>
    </div>`;
  }

  function nueva() {
    if (!canEdit()) { U.toast('Solo Dirección, Superadmin, Admin u Operativo puede crear aseguradoras.'); return; }
    const pais = (Orbit.pais && Orbit.pais !== 'TODOS') ? Orbit.pais : 'GT';
    const id = 'asg' + Date.now().toString().slice(-6);
    const ent = {
      id, nombre: 'Nueva aseguradora', color: '#1f3a5f', pais, ramos: [], comisionDefault: 12, comisiones: {}, comisionesProd: {}, condicionesPrimas: {}, ramosHabilitados: {}, ramosDetalle: {},
      vinculada: true, contactos: [], cuentas: [], portales: [], docs: [], docsRequeridos: [], productos: [], facturacion: {}, actividad: [], creadaEnSesion: true
    };
    ent.actividad = log(ent, { cambio: 'Aseguradora creada' });
    S().insert('aseguradoras', ent);
    ficha(id, true);
  }

  /* ===================== FICHA POR PESTAÑAS (DRAFT REAL) ===================== */
  const TABS = [
    ['resumen', '📋 Resumen'], ['contactos', '👤 Contactos'], ['plataformas', '🔗 Plataformas'],
    ['bancos', '🏦 Bancos y pagos'], ['productos', '📦 Productos y planes'], ['documentos', '📁 Documentos y Drive'],
    ['tarifas', '🧮 Tarifas y conocimiento'], ['actividad', '🕒 Actividad']
  ];
  // por-id: { tab, editing, draft } — draft es una copia editable; SOLO se escribe al store en "Guardar cambios"
  const fichaState = {};
  function cloneEnt(a) { return JSON.parse(JSON.stringify(a)); }

  function selectTab(t) {
    const back = document.getElementById('asg-ficha'); if (!back) return;
    const id = back.dataset.id;
    const currentState = fichaState[id];
    if (currentState && currentState.editing && currentState.tab !== t && typeof currentState.snapshotCurrent === 'function') currentState.snapshotCurrent();
    fichaState[id].tab = t;
    back.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    const body = back.querySelector('#af-body');
    const st = fichaState[id]; const data = st.editing ? st.draft : S().get('aseguradoras', id);
    if (!data || !body) return;
    body.innerHTML = tabBody(data, t, st.editing);
    hydrateLogoAssets(body);
    wireBody(back, data, t);
    if(t==='documentos'&&!st.editing)Orbit.officeDocumentRuntimeP0?.mount(body,'aseguradoras',id,true);
  }

  function ficha(id, startEdit, preserveState) {
    ensureKnowledgeSummaryLoaded();
    const a = S().get('aseguradoras', id); if (!a) return;
    const priorState = fichaState[id] || {};
    const preserving = preserveState === true;
    const wantEdit = preserving ? (!!priorState.editing && canEdit()) : (!!startEdit && canEdit());
    if ((Orbit.route && Orbit.route.params && Orbit.route.params.ficha) !== id) { history.replaceState(null, '', '#/aseguradoras?ficha=' + id); if (Orbit.route) Orbit.route.params = Object.assign({}, Orbit.route.params, { ficha: id }); }
    fichaState[id] = {
      tab: priorState.tab || 'resumen',
      editing: wantEdit,
      draft: wantEdit ? (preserving && priorState.draft ? priorState.draft : cloneEnt(a)) : null,
      credentialDrafts: wantEdit ? (preserving ? (priorState.credentialDrafts || {}) : {}) : (priorState.credentialDrafts || {}),
      logoFile: wantEdit && preserving ? (priorState.logoFile || null) : null,
      knowledgeRefreshPending: preserving ? !!priorState.knowledgeRefreshPending : false,
      snapshotCurrent: preserving ? priorState.snapshotCurrent || null : null,
      saving: preserving ? !!priorState.saving : false
    };
    const st = fichaState[id];
    const data = st.editing ? st.draft : a;
    host.innerHTML = `<div class="page" id="asg-ficha" data-id="${id}">
      ${isB2PreviewHost()?'<div class="insurer-preview-uat" data-insurer-preview-uat="1"><div><b>🧪 Prueba segura en Preview</b><p>Las aseguradoras reales están protegidas. Para probar logo y documentos, vuelve al directorio y abre la ficha de prueba Preview.</p></div><button class="btn ghost" onclick="location.hash=\'#/aseguradoras\'">Ir al directorio</button></div>':''}
      <div class="crumb" style="margin-bottom:14px"><a style="cursor:pointer;color:var(--red)" onclick="location.hash='#/aseguradoras'">‹ Aseguradoras</a> / ${U.esc(a.nombre)}</div>
      <div class="card" style="overflow:hidden;padding:0;display:flex;flex-direction:column">
        <div style="padding:20px 24px;background:linear-gradient(120deg,${a.color},#10141a);display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
          <div style="display:flex;gap:13px;align-items:center">
            <span class="asg-logo">${(a.logo || a.logoAssetRef) ? logoImg(a, 'Logo de ' + U.text(a.nombre, 'aseguradora'), 'max-width:100%;max-height:100%;object-fit:contain') : '<span aria-label="Sin logo cargado" style="font-size:28px">🏢</span>'}</span>
            <div><div class="crumb" style="margin-bottom:4px;color:rgba(255,255,255,.8)">Aseguradora · ${a.pais}</div>
              <div style="font-family:var(--f-display);font-weight:800;font-size:20px;color:#fff">${U.esc(a.nombre)}</div>
              <div style="font-size:12px;margin-top:5px;color:rgba(255,255,255,.85)">${a.vinculada !== false ? '✓ Vinculada' : 'Sin vincular'}${st.editing ? ' · <b>Editando</b>' : ''}</div></div>
          </div>
          <div style="display:flex;gap:8px;align-items:center">
            ${canEdit() ? (st.editing ? `<button class="btn ghost sm" id="af-logo-focus" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.3);color:#fff">🖼 Cambiar logo</button>` : `<button class="btn ghost sm" id="af-editar" style="background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.3);color:#fff">✏ Editar</button>`) : '<span class="badge neutral" style="background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.3)">Solo lectura</span>'}
          </div>
        </div>
        <div class="asg-tabbar" role="tablist">${TABS.map(([k, l]) => `<button class="asg-tab ${k === st.tab ? 'active' : ''}" role="tab" aria-selected="${k === st.tab}" data-tab="${k}">${l}</button>`).join('')}</div>
        <div id="af-body" role="tabpanel" style="padding:18px 22px">${tabBody(data, st.tab, st.editing)}</div>
        <div style="padding:12px 22px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap">
          ${st.editing
            ? `<div style="display:flex;gap:8px"><button class="btn primary" id="af-guardar">💾 Guardar cambios</button><button class="btn ghost" id="af-cancelar">✕ Cancelar</button></div>`
            : (canEdit() ? '<button class="btn ghost" id="af-del" style="color:var(--danger)">🗑 Borrar / desactivar</button>' : '<span></span>')}
          <button class="btn ghost" onclick="location.hash='#/aseguradoras'">‹ Volver al directorio</button>
        </div>
      </div>
    </div>`;
    const back = document.getElementById('asg-ficha');
    hydrateLogoAssets(back);
    Orbit.vault.wire(back);
    back.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => selectTab(b.dataset.tab)));
    if (back.querySelector('#af-editar')) back.querySelector('#af-editar').addEventListener('click', () => ficha(id, true));
    if (back.querySelector('#af-logo-focus')) back.querySelector('#af-logo-focus').addEventListener('click', () => { selectTab('resumen'); setTimeout(() => { const input=document.getElementById('af-logo-file') || document.getElementById('af-logo'); if(input){ input.focus(); input.scrollIntoView({block:'center'}); } }, 0); });
    if (back.querySelector('#af-guardar')) back.querySelector('#af-guardar').addEventListener('click', () => guardarDraft(id, back));
    if (back.querySelector('#af-cancelar')) back.querySelector('#af-cancelar').addEventListener('click', () => { fichaState[id].editing = false; fichaState[id].draft = null; fichaState[id].credentialDrafts = {}; ficha(id); });
    if (back.querySelector('#af-del')) back.querySelector('#af-del').addEventListener('click', () => borrarOdesactivar(id, back));
    wireBody(back, data, st.tab);
  }

  function credentialChanges(st, draft) {
    const portals=Array.isArray(draft&&draft.portales)?draft.portales:[];
    return Object.keys(st && st.credentialDrafts || {}).map(key => st.credentialDrafts[key]).filter(item => item && item.password &&
      portals.some((portal,index)=>clean(portal.id||String(index))===clean(item.portalId)));
  }
  function discardRemovedPortalCredential(st, removedIndex) {
    // Legacy portals may use their array index as the resource identity. Drop
    // the removed portal's draft and keep surviving drafts attached to the
    // same row after the array shifts; never replay an orphaned password.
    const retained={};
    (st.draft.portales||[]).forEach((portal,index)=>{
      if(index===removedIndex)return;
      const priorKey=clean(portal.id||String(index)),item=(st.credentialDrafts||{})[priorKey];
      if(!item||clean(item.portalId)!==priorKey)return;
      const nextKey=clean(portal.id||String(index>removedIndex?index-1:index));
      retained[nextKey]=Object.assign({},item,{portalId:nextKey});
    });
    st.credentialDrafts=retained;
  }
  async function secureSourceHash(value) {
    if (!window.crypto || !window.crypto.subtle || typeof TextEncoder === 'undefined') throw new Error('SECURE_HASH_UNAVAILABLE');
    const bytes = new TextEncoder().encode(String(value || ''));
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  async function persistSecureCredentialChanges(insurerId, st) {
    const changes = credentialChanges(st, st.draft);
    if (!changes.length) return 0;
    if (!canManageCredentials()) throw new Error('CREDENTIAL_PERMISSION_DENIED');
    const provider = Orbit.productInsurerCredentialProviderP0;
    if (!provider || typeof provider.importCredentials !== 'function') throw new Error('SECURE_CREDENTIAL_PROVIDER_UNAVAILABLE');
    const sourceHash = await secureSourceHash(insurerId + ':' + Date.now());
    const result = await provider.importCredentials(
      changes.map(item => ({ insurerId, portalId: item.portalId, resourceId: item.portalId, credentialRef: item.credentialRef || '', username: item.username || '', password: item.password })),
      { sourceHash }
    );
    if (!result || result.ok !== true) throw new Error('SECURE_CREDENTIAL_SAVE_NOT_CONFIRMED');
    const mappings = [].concat(result && result.mappings || []);
    if (mappings.length < changes.length) throw new Error('SECURE_CREDENTIAL_MAPPING_INCOMPLETE');
    mappings.forEach(mapping => {
      const portalId = clean(mapping.portalId || mapping.resourceId);
      const index = (st.draft.portales || []).findIndex((portal, idx) => clean(portal.id || String(idx)) === portalId);
      if (index < 0) return;
      st.draft.portales[index] = Object.assign({}, st.draft.portales[index], {
        credentialRef: clean(mapping.credentialRef) || st.draft.portales[index].credentialRef || '',
        estadoCredencial: mapping.available === false ? 'requiere_actualizacion' : 'registrada',
        estadoAcceso: mapping.usernameAvailable === false || mapping.passwordAvailable === false ? 'Requiere actualización' : 'Acceso disponible',
        credencialActualizadaAt: new Date().toISOString()
      });
    });
    changes.forEach(item => { item.password = ''; });
    st.credentialDrafts = {};
    return mappings.length;
  }

  /* ---- diff semántico para trazabilidad antes/después ---- */
  const CHANGE_LABELS={nombre:'Nombre comercial',logo:'Logo',logoAssetRef:'Logo',nit:'NIT / identificación fiscal',codigoIntermediario:'Código de intermediario',web:'Sitio web / app',responsable:'Responsable interno',telGeneral:'Teléfono general',emergencia:'Emergencia / asistencia',ultimaRevision:'Última revisión',observaciones:'Observaciones',drive:'Carpeta Drive',facturacion:'Datos de facturación',contactos:'Contactos',portales:'Plataformas y accesos',cuentas:'Bancos y pagos',ramos:'Ramos ofrecidos',comisiones:'Comisiones por ramo',comisionesProd:'Comisiones por producto',condicionesPrimas:'Emisión, asistencias y fraccionamiento',ramosHabilitados:'Habilitación comercial',ramosDetalle:'Productos, planes y segmentación',docsRequeridos:'Requisitos de emisión',docs:'Documentos y fuentes',vinculada:'Estado de la aseguradora',cotTasas:'Tarifas y condiciones',cotTasasValidadas:'Validación de tarifas'};
  function semanticValue(value,depth){
    depth=depth||0;
    if(value==null||value==='')return undefined;
    if(Array.isArray(value))return value.map(v=>semanticValue(v,depth+1)).filter(v=>v!==undefined);
    if(typeof value==='object'){
      const out={};
      Object.keys(value).sort().forEach(k=>{
        if(depth>0&&['id','createdAt','updatedAt','credencialActualizadaAt'].includes(k))return;
        if(/^__/.test(k))return;
        const v=semanticValue(value[k],depth+1);if(v!==undefined)out[k]=v;
      });
      return Object.keys(out).length?out:undefined;
    }
    if(typeof value==='string')return value.trim();
    return value;
  }
  function semanticEqual(a,b){return JSON.stringify(semanticValue(a,0))===JSON.stringify(semanticValue(b,0));}
  function diffResumen(before, after) {
    const claves = ['nombre', 'logo', 'logoAssetRef', 'nit', 'codigoIntermediario', 'web', 'responsable', 'telGeneral', 'emergencia', 'ultimaRevision', 'observaciones', 'drive', 'facturacion', 'contactos', 'portales', 'cuentas', 'ramos', 'comisiones', 'comisionesProd', 'condicionesPrimas', 'ramosHabilitados', 'ramosDetalle', 'docsRequeridos', 'docs', 'vinculada', 'cotTasas', 'cotTasasValidadas'];
    const cambios=[];claves.forEach(k=>{if(!semanticEqual(before&&before[k],after&&after[k]))cambios.push(k);});return cambios;
  }
  function humanChangeSummary(keys){
    const labels=[];[].concat(keys||[]).forEach(k=>{const label=CHANGE_LABELS[k]||k;if(!labels.includes(label))labels.push(label);});return labels;
  }

  async function guardarDraft(id, back) {
    const st = fichaState[id]; if (!st || !st.draft || st.saving) return;
    const saveButton=back&&back.querySelector('#af-guardar'),originalSaveLabel=saveButton&&saveButton.textContent||'💾 Guardar cambios';
    st.saving=true;if(saveButton){saveButton.disabled=true;saveButton.textContent='Revisando cambios…';saveButton.setAttribute('aria-busy','true');}
    if (typeof st.snapshotCurrent === 'function') st.snapshotCurrent();
    if (st.productCommissionInvalid && st.productCommissionInvalid.length) {
      st.saving=false;
      if(saveButton){saveButton.disabled=false;saveButton.textContent=originalSaveLabel;saveButton.removeAttribute('aria-busy');}
      U.toast('Revisa las comisiones por producto: deben estar entre 0% y 100%, o vacías para heredar la tasa del ramo.');
      return;
    }
    if (st.financialRulesInvalid && st.financialRulesInvalid.length) {
      st.saving=false;
      if(saveButton){saveButton.disabled=false;saveButton.textContent=originalSaveLabel;saveButton.removeAttribute('aria-busy');}
      U.toast('Revisa los topes, tasas, bases y cuotas de las condiciones de prima. Ningún valor inválido fue guardado.');
      return;
    }
    const before = S().get('aseguradoras', id); if (!before) {st.saving=false;if(saveButton){saveButton.disabled=false;saveButton.textContent=originalSaveLabel;saveButton.removeAttribute('aria-busy');}return;}
    let logoUrl = clean(st.draft.logo);
    const pendingLogo = st.logoFile || null;
    const confirmedSideEffects = [];
    let cambios = diffResumen(before, st.draft);
    const secureCount = credentialChanges(st, st.draft).length;
    const pendingLogoCount = pendingLogo ? 1 : 0;
    if (!cambios.length && !secureCount && !pendingLogoCount) { st.saving=false;st.editing = false; st.draft = null; st.credentialDrafts = {}; ficha(id); return; }
    const summary = humanChangeSummary(cambios.concat(pendingLogoCount ? ['logo'] : [], secureCount ? ['Credenciales seguras'] : []));
    if(saveButton)saveButton.textContent='Esperando motivo…';
    const motivo = await U.prompt('Cambios detectados: ' + summary.join(', ') + '.\n\nMotivo del cambio:', { title: 'Guardar cambios' });
    if (motivo == null) {st.saving=false;if(saveButton){saveButton.disabled=false;saveButton.textContent=originalSaveLabel;saveButton.removeAttribute('aria-busy');}return;}
    // Confirm intent before any server-side asset or credential side effect.
    try {
    if (pendingLogo) {
      if(saveButton)saveButton.textContent='Procesando logo…';
      const provider = Orbit.productRuntimeBrowserProvidersP0;
      if (!provider || typeof provider.callFunction !== 'function') throw new Error('INSURER_LOGO_PROVIDER_UNAVAILABLE');
      if (pendingLogo.size > 2 * 1024 * 1024) throw new Error('INSURER_LOGO_TOO_LARGE');
      const bytes = new Uint8Array(await pendingLogo.arrayBuffer());
      let binary = ''; for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i,Math.min(i+0x8000,bytes.length)));
      const previewHost = isB2PreviewHost();
      if (previewHost && !/^(?:b2-asg-[a-z0-9-]+|b4003qa_[A-Za-z0-9._:-]+)$/i.test(id)) throw new Error('INSURER_PREVIEW_REAL_RECORD_PROTECTED');
      const assetCallable = previewHost ? 'orbit360ProductAssetUploadPreview' : 'orbit360ProductAssetUpload';
      const assetRegion = previewHost ? 'us-east1' : 'us-central1';
      const uploaded = await provider.callFunction(assetCallable,{tenantId:tenantId(),activeRole:(Orbit.session&&Orbit.session.rol&&Orbit.session.rol())||'',insurerId:id,fileName:pendingLogo.name,mimeType:pendingLogo.type,base64:btoa(binary)},assetRegion);
      if (!uploaded || uploaded.ok !== true || !uploaded.url || !uploaded.assetRef) throw new Error('INSURER_LOGO_UPLOAD_NOT_CONFIRMED');
      st.draft.logo = uploaded.url; st.draft.logoAssetRef = uploaded.assetRef; st.logoFile = null; logoUrl = uploaded.url; confirmedSideEffects.push('logo');
    }
    if (logoUrl && (pendingLogo || !semanticEqual(before.logo,st.draft.logo)) && !/^https:\/\//i.test(logoUrl)) throw new Error('INSURER_LOGO_HTTPS_REQUIRED');
    if (saveButton) saveButton.textContent = secureCount ? 'Guardando accesos…' : 'Guardando…';
      if (secureCount) { await persistSecureCredentialChanges(id, st); confirmedSideEffects.push('credenciales'); }
      cambios = diffResumen(before, st.draft);
      if (cambios.length) {
        // Send only the edited fields. The server owns actor/date/history and
        // appends to its current before-image, including edits from other tabs.
        const patch = Object.fromEntries(cambios.map(key=>[key,st.draft[key]===undefined?null:st.draft[key]]));
        if (!S().batchDurable) throw new Error('PRODUCT_INSURER_DURABLE_BATCH_MISSING');
        await S().batchDurable([{ action: 'update', collection: 'aseguradoras', id, payload: patch, auditReason: motivo }], { requestId: 'asg_edit_' + id + '_' + Date.now().toString(36), timeoutMs: 20000 });
        const driveProvider=Orbit.productDriveDocumentProviderP0;
        if(driveProvider&&typeof driveProvider.pendingDocument==='function'&&typeof driveProvider.finalize==='function'){
          for(const req of [].concat(st.draft.docsRequeridos||[])){
            const ref=clean(req&&req.documentRef);if(ref&&driveProvider.pendingDocument(ref))await driveProvider.finalize(ref,{entidad:'aseguradora',entidadId:id,insurerId:id,sourceModule:'aseguradoras'});
          }
        }
        if (cambios.indexOf('cotTasas') >= 0 || cambios.indexOf('cotTasasValidadas') >= 0) tarifaValidacionAudit(id, before, st.draft, motivo);
      }
      st.editing = false; st.draft = null; st.credentialDrafts = {}; st.snapshotCurrent = null; st.saving = false;
      U.toast('Cambios guardados correctamente.');
      ficha(id); reload();
    } catch (error) {
      st.saving = false;
      if (saveButton) { saveButton.disabled = false; saveButton.textContent = originalSaveLabel; saveButton.removeAttribute('aria-busy'); }
      const code = String(error && (error.code || error.message) || '');
      let message='No fue posible guardar. La edición continúa abierta para corregir o reintentar.';
      if(/INSURER_LOGO_TOO_LARGE/i.test(code))message='El logo no puede superar 2 MB. La edición continúa abierta.';
      else if(/INSURER_PREVIEW_REAL_RECORD_PROTECTED/i.test(code))message='Preview protege las aseguradoras reales. Usa únicamente la ficha humana de prueba para validar logo y documentos.';
      else if(/INSURER_LOGO_HTTPS_REQUIRED/i.test(code))message='El logo debe usar una referencia HTTPS segura. La edición continúa abierta.';
      else if(/INSURER_LOGO_PROVIDER_UNAVAILABLE|INSURER_LOGO_UPLOAD_NOT_CONFIRMED/i.test(code))message='No fue posible confirmar el logo en el servidor. La edición continúa abierta para reintentar.';
      else if(/CREDENTIAL|SECURE_/i.test(code))message='No fue posible confirmar la contraseña de forma segura. La edición continúa abierta para reintentar.';
      if(confirmedSideEffects.length)message='Se confirmó '+confirmedSideEffects.join(' y ')+' en el servidor, pero la ficha aún no terminó de guardar. La edición sigue abierta: vuelve a pulsar “Guardar cambios”; no se volverá a cargar el recurso confirmado.';
      U.toast(message);
      try { console.warn('[Orbit Aseguradoras] SAVE_FAILED', error && (error.code || error.message) || error); } catch (e) {}
    }
  }
  /* Auditoría externa de cambios en tarifas/validación tarifaria — nombre estable: tarifaValidacionAudit */
  function tarifaValidacionAudit(id, before, after, motivo) {
    const ramos = Array.from(new Set(Object.keys(after.cotTasas || {}).concat(Object.keys(before.cotTasas || {})).concat(Object.keys(after.cotTasasValidadas || {})).concat(Object.keys(before.cotTasasValidadas || {}))));
    ramos.forEach(ramo => {
      const antesVal = !!(before.cotTasasValidadas && before.cotTasasValidadas[ramo]);
      const despuesVal = !!(after.cotTasasValidadas && after.cotTasasValidadas[ramo]);
      const antesCfg = (before.cotTasas && before.cotTasas[ramo]) || null;
      const despuesCfg = (after.cotTasas && after.cotTasas[ramo]) || null;
      if (JSON.stringify(antesCfg) === JSON.stringify(despuesCfg) && antesVal === despuesVal) return;
      auditExterna({ cambio: (despuesVal && !antesVal) ? 'Tarifa activada (validada) para ' + ramo : (!despuesVal && antesVal) ? 'Tarifa desactivada (invalidada) para ' + ramo : 'Tabla de tasas modificada para ' + ramo, aseguradoraId: id, ramo, motivo, antes: { tramos: antesCfg, validada: antesVal }, despues: { tramos: despuesCfg, validada: despuesVal } });
    });
  }

  /* ---- borrado seguro: normal = SOLO desactivar; borrado físico exige cero vínculos + auditoría externa previa ---- */
  function vinculos(id) {
    return {
      polizas: S().where('polizas', p => p.aseguradoraId === id).length,
      cobros: S().where('cobros', c => { const p = S().get('polizas', c.polizaId); return p && p.aseguradoraId === id; }).length,
      comisiones: (S().all('comisiones') || []).filter(c => c.aseguradoraId === id).length,
      reclamos: (S().all('reclamos') || []).filter(r => r.aseguradoraId === id).length,
      gestiones: (S().all('gestiones') || []).filter(g => g.aseguradoraId === id).length,
      negocios: (S().all('negocios') || []).filter(n => n.aseguradoraId === id).length
    };
  }
  async function borrarOdesactivar(id, back) {
    const a = S().get('aseguradoras', id); if (!a) return;
    const v = vinculos(id);
    const total = Object.keys(v).reduce((s, k) => s + v[k], 0);
    if (total > 0) {
      const detalle = Object.keys(v).filter(k => v[k] > 0).map(k => v[k] + ' ' + k).join(', ');
      const motivo = await U.prompt(`Esta aseguradora tiene vínculos activos: ${detalle}. No se ofrece borrado — solo desactivar (conserva histórico).\n\nMotivo de la desactivación:`, { title: 'Desactivar aseguradora' });
      if (motivo == null) return;
      up(id, { vinculada: false, actividad: log(a, { cambio: 'Desactivada (tiene vínculos activos)', motivo, antes: v }) });
      back.remove(); reload(); return;
    }
    // sin vínculos: aun así, por defecto solo se ofrece desactivar. Borrado físico requiere confirmación reforzada explícita.
    const opcion = await U.confirm('Sin vínculos activos. ¿Querés desactivar (recomendado, reversible) o borrar físicamente (irreversible)?', { title: 'Sin vínculos', ok: 'Desactivar', cancel: 'Borrar físicamente…' });
    const motivo = await U.prompt('Motivo:', { title: opcion ? 'Desactivar' : 'Borrar físicamente' });
    if (motivo == null) return;
    if (opcion) { up(id, { vinculada: false, actividad: log(a, { cambio: 'Desactivada (sin vínculos)', motivo }) }); back.remove(); reload(); return; }
    if (!(await U.confirm('Esta acción es irreversible y no se puede deshacer. ¿Confirmás el borrado físico de "' + a.nombre + '"?', { title: 'Confirmación reforzada', ok: 'Sí, borrar físicamente' }))) return;
    // auditoría EXTERNA antes de eliminar (sobrevive al borrado de la entidad)
    auditExterna({ cambio: 'Borrado físico de aseguradora', aseguradoraId: id, nombre: a.nombre, motivo, snapshot: { pais: a.pais, ramos: a.ramos, nit: a.nit } });
    S().remove('aseguradoras', id);
    back.remove(); reload();
  }

  function tabBody(a, t, editing) {
    if (t === 'resumen') return tabResumen(a, editing);
    if (t === 'contactos') return tabContactos(a, editing);
    if (t === 'plataformas') return tabPlataformas(a, editing);
    if (t === 'bancos') return tabBancos(a, editing);
    if (t === 'productos') return tabProductos(a, editing);
    if (t === 'documentos') return tabDocumentos(a, editing);
    if (t === 'tarifas') return tabTarifas(a, editing);
    if (t === 'actividad') return tabActividad(a);
    return '';
  }

  /* ---- Resumen ---- */
  function tabResumen(a, editing) {
    const f = a.facturacion || {};
    const ro = editing ? '' : 'disabled';
    return `<div class="asg-sec"><div class="asg-sec-t">Identidad</div>
      <div class="cgrid">
        <label class="ce-l">Nombre comercial<input id="af-nombre" class="o-sel" value="${U.esc(a.nombre || '')}" ${ro}></label>
        <label class="ce-l">Razón social<input id="af-rs" class="o-sel" value="${U.esc(f.razonSocial || '')}" ${ro}></label>
        <label class="ce-l">NIT / identificación fiscal<input id="af-nit" class="o-sel" value="${U.esc(a.nit || '')}" ${ro}></label>
        <label class="ce-l">Código de intermediario<input id="af-cod" class="o-sel" value="${U.esc(a.codigoIntermediario || '')}" ${ro}></label>
        <label class="ce-l">Sitio web / app<input id="af-web" class="o-sel" value="${U.esc(a.web || '')}" ${ro}></label>
        <div class="ce-l"><span>🖼 Logo</span>${editing ? '<input id="af-logo-file" class="o-sel" type="file" accept="image/png,image/jpeg,image/webp"><div id="af-logo-preview" style="margin-top:8px;min-height:72px;border:1px dashed var(--line);border-radius:12px;display:grid;place-items:center;padding:8px">'+((a.logo||a.logoAssetRef)?logoImg(a,'Vista previa del logo','max-width:180px;max-height:70px;object-fit:contain'):'<span class="muted">Selecciona una imagen para ver la vista previa.</span>')+'</div><details style="margin-top:8px"><summary style="cursor:pointer;font-size:12px;color:var(--ink-2)">Usar URL como alternativa</summary><input id="af-logo" class="o-sel" type="url" placeholder="https://…" value="'+U.esc(a.logo || '')+'" style="margin-top:6px"></details>' : ((a.logo||a.logoAssetRef)?logoImg(a,'Logo','max-width:180px;max-height:70px;object-fit:contain'):'<span class="muted">Sin logo cargado.</span>')}</div>
        <label class="ce-l">Responsable interno<input id="af-resp" class="o-sel" value="${U.esc(a.responsable || '')}" ${ro}></label>
      </div>
      <div class="cgrid" style="margin-top:10px">
        <label class="ce-l">Dirección / oficina<input id="af-dir" class="o-sel" value="${U.esc(f.dirFiscal || '')}" ${ro}></label>
        <label class="ce-l">Teléfono general<input id="af-tel" class="o-sel" value="${U.esc(a.telGeneral || '')}" ${ro}></label>
        <label class="ce-l">Emergencia / asistencia<input id="af-emer" class="o-sel" value="${U.esc(a.emergencia || '')}" ${ro}></label>
        <label class="ce-l">Última revisión<input id="af-rev" class="o-sel" type="date" value="${a.ultimaRevision || ''}" ${ro}></label>
      </div>
      <label class="ce-l" style="margin-top:10px">Observaciones<textarea id="af-obs" class="o-sel" rows="2" ${ro}>${U.esc(a.observaciones || '')}</textarea></label>
      ${editing ? '<div class="cfg-note" style="margin-top:10px">Los cambios de esta y todas las pestañas se aplican al pulsar <b>Guardar cambios</b> abajo (con motivo). <b>Cancelar</b> descarta todo sin tocar el registro.</div>' : ''}
    </div>`;
  }

  /* ---- Contactos ---- */
  const AREAS = ['Comercial', 'Cotizaciones', 'Emisiones', 'Inspecciones', 'Endosos/modificaciones', 'Renovaciones', 'Cobros', 'Aplicación de pagos', 'Siniestros', 'Facturación', 'Comisiones', 'Soporte de plataforma'];
  function tabContactos(a, editing) {
    const cont = a.contactos || [];
    return `<div class="asg-sec">
      <div class="asg-sec-t" style="display:flex;justify-content:space-between;align-items:center">Contactos ${editing ? '<button class="btn ghost sm" id="af-add-cont">+ Contacto</button>' : ''}</div>
      <div id="af-contactos">${cont.map((c, i) => contRow(c, i, editing)).join('') || '<div class="muted" style="font-size:12px">Sin contactos registrados.</div>'}</div>
    </div>`;
  }
  function contRow(c, i, editing) {
    const ro = editing ? '' : 'disabled';
    return `<div class="asg-row" data-cont="${i}" style="flex-wrap:wrap">
      <label style="display:flex;align-items:center;gap:4px;font-size:11px" title="Contacto principal"><input type="checkbox" data-cppal ${c.principal ? 'checked' : ''} ${ro}>Ppal.</label>
      <input class="o-sel" data-cn placeholder="Nombre" value="${U.esc(c.nombre || '')}" style="flex:1" ${ro}>
      <select class="o-sel" data-ca style="flex:1" ${ro}>${AREAS.map(ar => `<option ${ar === c.area ? 'selected' : ''}>${ar}</option>`).join('')}</select>
      <input class="o-sel" data-ce placeholder="Correo" value="${U.esc(c.email || '')}" style="flex:1.2" ${ro}>
      <input class="o-sel" data-cl placeholder="Celular" value="${U.esc(c.tel || '')}" style="flex:1" ${ro}>
      <input class="o-sel" data-cext placeholder="Ext." value="${U.esc(c.ext || '')}" style="width:60px" ${ro}>
      <input class="o-sel" data-cargo placeholder="Cargo" value="${U.esc(c.cargo || '')}" style="flex:1" ${ro}>
      <select class="o-sel" data-cpais style="width:70px" ${ro}><option ${c.pais === 'GT' ? 'selected' : ''}>GT</option><option ${c.pais === 'CO' ? 'selected' : ''}>CO</option></select>
      <select class="o-sel" data-cchan style="width:110px" ${ro}><option ${c.canal === 'Correo' ? 'selected' : ''}>Correo</option><option ${c.canal === 'WhatsApp' ? 'selected' : ''}>WhatsApp</option><option ${c.canal === 'Teléfono' ? 'selected' : ''}>Teléfono</option></select>
      <select class="o-sel" data-cvig style="width:100px" ${ro}><option ${c.vigencia === 'Vigente' || !c.vigencia ? 'selected' : ''}>Vigente</option><option ${c.vigencia === 'Por confirmar' ? 'selected' : ''}>Por confirmar</option><option ${c.vigencia === 'Dado de baja' ? 'selected' : ''}>Dado de baja</option></select>
      <input class="o-sel" data-cgest placeholder="Gestión preferida" value="${U.esc(c.gestionPreferida || '')}" style="flex:1" ${ro}>
      ${editing ? `<button class="asg-del" data-del="contactos:${i}">✕</button>` : ''}
    </div>`;
  }

  /* ---- Plataformas y accesos (sin contraseñas) ---- */
  function tabPlataformas(a, editing) {
    const portales = a.portales && a.portales.length ? a.portales : (a.portal ? [{ nombre: 'Portal principal', url: a.portal, estadoAcceso: 'Sin verificar' }] : []);
    return `<div class="asg-sec">
      <div class="asg-sec-t" style="display:flex;justify-content:space-between;align-items:center">Plataformas y accesos ${editing ? '<button class="btn ghost sm" id="af-add-portal">+ Portal</button>' : ''}</div>
      <div class="cfg-note" style="margin-bottom:9px">El usuario se guarda como dato operativo. Dirección, Superadmin, Admin y Operativo pueden cambiar la contraseña mediante el proveedor seguro; la contraseña nunca se escribe en la ficha.</div>
      <div id="af-portales">${portales.map((p, i) => portalRow(p, i, editing)).join('') || '<div class="muted" style="font-size:12px">Sin plataformas registradas.</div>'}</div>
      <label class="ce-l" style="margin-top:9px">📁 Drive / repositorio<input id="af-drive" class="o-sel" value="${U.esc(a.drive || '')}" ${editing ? '' : 'disabled'}></label>
    </div>`;
  }
  function portalRow(p, i, editing) {
    const ro = editing ? '' : 'disabled';
    const estado = p.estadoAcceso || 'Sin verificar';
    const resourceId = clean(p.id || String(i));
    return `<div class="asg-row" data-portal="${i}" data-resource-id="${U.esc(resourceId)}" style="flex-wrap:wrap">
      <input class="o-sel" data-pn placeholder="Producto / sistema" value="${U.esc(p.nombre || '')}" style="flex:1.1" ${ro}>
      <select class="o-sel" data-ptipo style="width:110px" ${ro}><option ${p.tipo === 'Cotizador' ? 'selected' : ''}>Cotizador</option><option ${p.tipo === 'Emisión' ? 'selected' : ''}>Emisión</option><option ${p.tipo === 'Cobros' ? 'selected' : ''}>Cobros</option><option ${p.tipo === 'Siniestros' ? 'selected' : ''}>Siniestros</option><option ${p.tipo === 'Portal general' || !p.tipo ? 'selected' : ''}>Portal general</option></select>
      <input class="o-sel" data-pu placeholder="https://…" value="${U.esc(p.url || '')}" style="flex:1.2" ${ro}>
      <input class="o-sel" data-puser placeholder="Usuario" value="${U.esc(p.usuario || p.user || p.login || '')}" style="flex:1" ${ro}>
      ${editing && canManageCredentials() ? '<input class="o-sel" data-ppass type="password" autocomplete="new-password" placeholder="Nueva contraseña (vacío = conservar)" style="flex:1">' : ''}
      <select class="o-sel" data-ppais style="width:70px" ${ro}><option ${p.pais === 'GT' ? 'selected' : ''}>GT</option><option ${p.pais === 'CO' ? 'selected' : ''}>CO</option><option ${p.pais === 'Ambos' || !p.pais ? 'selected' : ''}>Ambos</option></select>
      <select class="o-sel" data-pest style="flex:1" ${ro}>${ACCESO_ESTADOS.map(e => `<option ${e === estado ? 'selected' : ''}>${e}</option>`).join('')}</select>
      <input class="o-sel" data-presp placeholder="Responsable" value="${U.esc(p.responsable || '')}" style="flex:1" ${ro}>
      <input class="o-sel" data-pver type="date" title="Última verificación" value="${p.ultimaVerificacion || ''}" style="width:130px" ${ro}>
      <span class="badge ${ACCESO_TONE[estado] || 'neutral'}" style="align-self:center">${estado}</span>
      ${p.url ? `<button class="btn ghost sm" type="button" data-open-portal="${U.esc(p.url)}">↗ Abrir</button>` : ''}
      ${editing ? `<button class="asg-del" type="button" data-del="portales:${i}">✕</button>` : ''}
    </div>`;
  }

  /* ---- Bancos y pagos ---- */
  function tabBancos(a, editing) {
    const cuentas = a.cuentas || [];
    return `<div class="asg-sec">
      <div class="asg-sec-t" style="display:flex;justify-content:space-between;align-items:center">Bancos y pagos ${editing ? '<button class="btn ghost sm" type="button" id="af-add-cta">+ Cuenta</button>' : ''}</div>
      <div class="cfg-note" style="margin-bottom:9px">Directorio dinámico: las cuentas se leen y actualizan desde Orbit.store. Los cambios requieren permiso, motivo, confirmación del backend y auditoría.</div>
      <div id="af-cuentas">${cuentas.map((c, i) => ctaRow(c, i, editing)).join('') || '<div class="muted" style="font-size:12px">Sin cuentas registradas.</div>'}</div>
    </div>`;
  }
  function ctaRow(c, i, editing) {
    if (!editing) {
      return `<div class="asg-row" data-cta="${i}" style="flex-wrap:wrap;align-items:center">
        <span style="flex:1.2;font-size:12.5px">${U.esc(c.banco || '—')}</span>
        <span style="flex:1;font-size:12.5px">${U.esc(c.tipo || '—')}</span>
        <span style="flex:1">${Orbit.vault.field(c.numero || '', { mask: 'right4' })}</span>
        <span style="width:70px;font-size:12.5px">${U.esc(c.moneda || '—')}</span>
        <span style="flex:1;font-size:12.5px">${U.esc(c.titular || '—')}</span>
        <span style="flex:1;font-size:11.5px" class="muted">${c.linkPago ? '🔗 link de pago' : ''}</span>
        <span style="width:130px;font-size:11.5px" class="muted">${c.ultimaVerificacion ? U.fmtDate(c.ultimaVerificacion) : 'sin verificar'}</span>
      </div>`;
    }
    const ro = '';
    return `<div class="asg-row" data-cta="${i}" style="flex-wrap:wrap">
      <input class="o-sel" data-cb placeholder="Banco" value="${U.esc(c.banco || '')}" style="flex:1.2" ${ro}>
      <input class="o-sel" data-ctt placeholder="Tipo de cuenta" value="${U.esc(c.tipo || '')}" style="flex:1" ${ro}>
      <input class="o-sel" data-ccn placeholder="Número de cuenta" value="${U.esc(c.numero || '')}" style="flex:1" ${ro}>
      <input class="o-sel" data-cm placeholder="Moneda" value="${U.esc(c.moneda || '')}" style="width:70px" ${ro}>
      <input class="o-sel" data-ctit placeholder="Titular" value="${U.esc(c.titular || '')}" style="flex:1" ${ro}>
      <input class="o-sel" data-clink placeholder="Link de pago (opcional)" value="${U.esc(c.linkPago || '')}" style="flex:1" ${ro}>
      <input class="o-sel" data-cver type="date" title="Última verificación" value="${c.ultimaVerificacion || ''}" style="width:130px" ${ro}>
      ${editing ? `<button class="asg-del" data-del="cuentas:${i}">✕</button>` : ''}
    </div>`;
  }

  /* ---- Productos y planes ---- */
  function tabProductos(a, editing) {
    const ramos = a.ramos || [],catalogRamos=uniqueText((Orbit.cat&&Orbit.cat.ramosDe?Orbit.cat.ramosDe(a.pais):[]).concat(ramos)),state=reqFilterState[a.id]||(reqFilterState[a.id]={ramo:'',producto:''});
    const products=productOptionsFor(a,state.ramo),reqs=(a.docsRequeridos||[]).map((r,i)=>({r,i})).filter(x=>(!state.ramo||norm(x.r.ramo)===norm(state.ramo))&&(!state.producto||norm(x.r.producto)===norm(state.producto)));
    return `<div class="asg-sec insurer-premium-section"><div class="insurer-premium-head"><div style="display:flex;gap:12px"><span class="insurer-premium-icon">🧩</span><div><h3>Productos, ramos y planes</h3><p><b>Aquí defines qué comercializa la aseguradora.</b> Selecciona ramos, productos y planes aprobados. Los archivos que los respaldan se cargan en Documentos y fuentes.</p></div></div></div><div class="insurer-premium-body">
      <div class="insurer-role-guide"><div><b>1 · Oferta comercial</b><span>Ramos, productos y planes que sí ofrecemos.</span></div><div><b>2 · Evidencia</b><span>Los documentos se administran en Documentos y fuentes.</span></div><div><b>3 · Cálculo</b><span>Solo conocimiento validado pasa a Tarifas y conocimiento.</span></div></div>
      <div class="asg-sec-t">Ramos que ofrece esta aseguradora</div>
      ${editing?'<div class="insurer-ramo-multiselect">'+catalogRamos.map(r=>'<label><input type="checkbox" data-offer-ramo value="'+U.esc(r)+'" '+(ramos.includes(r)?'checked':'')+'><span>'+U.esc(r)+'</span></label>').join('')+'</div>':'<div class="insurer-selected-ramos">'+(ramos.map(r=>'<span class="badge info">'+U.esc(r)+'</span>').join('')||'<span class="muted">Sin ramos seleccionados.</span>')+'</div>'}
      <div class="asg-sec-t" style="margin-top:16px">Matriz comercial por ramo</div>
      <div class="insurer-offering-matrix">${ramos.map((r, i) => ramoRow(a, r, i, editing)).join('') || '<div class="muted" style="font-size:12px">Selecciona al menos un ramo para configurar productos y planes.</div>'}</div>
      <div class="cfg-note" style="margin-top:9px">Seleccionar un producto o plan <b>no habilita cálculos</b>. El Cotizador solo usa un ramo cuando también tenga conocimiento validado y la habilitación correspondiente.</div>
      <div class="asg-sec-t" style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span>Documentos requeridos para emisión</span>${editing ? '<button class="btn ghost sm" id="af-add-req">+ Requisito</button>' : ''}</div>
      <div class="insurer-filter-bar"><label>Ramo<select id="af-req-filter-ramo" class="o-sel">${selectOptions(ramos,state.ramo,'Todos')}</select></label><label>Producto<select id="af-req-filter-producto" class="o-sel">${selectOptions(products,state.producto,'Todos')}</select></label></div>
      <div id="af-reqs">${reqs.map(x => reqRow(x.r, x.i, editing, a)).join('') || '<div class="muted" style="font-size:12px">Sin requisitos para los filtros seleccionados.</div>'}</div></div>
    </div>`;
  }
  function ramoRow(a, r, i, editing) {
    const pct = (a.comisiones && a.comisiones[r] != null) ? a.comisiones[r] : (a.comisionDefault != null ? a.comisionDefault : '');
    const hab = !!(a.ramosHabilitados && a.ramosHabilitados[r] && a.ramosHabilitados[r].cotizador === true);
    const det = (a.ramosDetalle && a.ramosDetalle[r]) || {},selectedProducts=selectedCommercialList(a,r,'productos','producto'),selectedPlans=selectedCommercialList(a,r,'planes','plan');
    const rule=(a.condicionesPrimas&&a.condicionesPrimas[r])||{},rates=rule.recargosPorCuotas||{};
    const rateText=Object.keys(rates).sort((x,y)=>Number(x)-Number(y)).map(k=>k+':'+rates[k]).join('; ');
    const ruleInput=(field,attr={})=>`data-prima-rule="${field}" ${attr.min!=null?'min="'+attr.min+'"':''} ${attr.max!=null?'max="'+attr.max+'"':''}`;
    const products=commercialProductCatalog(a,r),plans=commercialPlanCatalog(a,r);
    const productRates=selectedProducts.map(product=>{
      const configured=Object.prototype.hasOwnProperty.call(a.comisionesProd||{},product);
      const rate=configured?a.comisionesProd[product]:null;
      const inherited=pct===''?'Sin comisión general registrada':'Hereda '+String(pct)+' % del ramo';
      return editing
        ? `<label style="display:flex;align-items:center;justify-content:space-between;gap:10px"><span>${U.esc(product)}</span><input class="o-sel" style="width:115px" type="number" min="0" max="100" step="0.01" data-productpct="${U.esc(product)}" aria-label="Comisión para ${U.esc(product)}" placeholder="Heredar" value="${configured?U.esc(String(rate)):''}"></label>`
        : `<div style="display:flex;justify-content:space-between;gap:10px"><span>${U.esc(product)}</span><b>${configured?U.esc(String(rate))+' %':U.esc(inherited)}</b></div>`;
    });
    return `<section class="insurer-offering-card" data-offering-ramo="${U.esc(r)}"><div class="insurer-offering-head"><div><b>${U.esc(r)}</b><span>${selectedProducts.length} producto(s) · ${selectedPlans.length} plan(es)</span></div><label class="insurer-cotizador-toggle"><input type="checkbox" data-ramohab="${U.esc(r)}" ${hab ? 'checked' : ''} ${editing ? '' : 'disabled'}><span>${hab?'Disponible para Cotizador':'No habilitado para Cotizador'}</span></label></div>
      <div class="insurer-offering-meta">${editing ? `<label>Comisión %<input class="o-sel" type="number" min="0" max="100" step="0.5" data-ramopct="${U.esc(r)}" value="${pct}"></label><label>Segmento<select class="o-sel" data-ramoseg="${U.esc(r)}">${selectOptions((Orbit.cat&&Orbit.cat.get?Orbit.cat.get('segmentos'):[]).filter(x=>typeof x==='string'),det.segmento||'','Seleccionar…')}</select></label>` : `<div class="insurer-offering-readfield"><span>COMISIÓN</span><b>${pct === '' ? 'No registrada' : U.esc(String(pct)) + ' %'}</b></div><div class="insurer-offering-readfield"><span>SEGMENTO</span><b>${U.esc(det.segmento || 'Sin segmento')}</b></div>`}</div>
      <div class="insurer-offering-cols"><div><b>Productos</b><small>Catálogo del país, ramo y evidencia documental; seleccionar no equivale a validar tarifas</small>${editing?multiCheckOptions(products,selectedProducts,'data-ramoprod',r):(selectedProducts.map(v=>'<span class="badge neutral">'+U.esc(v)+'</span>').join('')||'<span class="muted">Sin productos seleccionados.</span>')}</div><div><b>Planes</b><small>Planes comerciales definidos para el tenant o documentados</small>${editing?multiCheckOptions(plans,selectedPlans,'data-ramoplancheck',r):(selectedPlans.map(v=>'<span class="badge neutral">'+U.esc(v)+'</span>').join('')||'<span class="muted">Sin planes específicos.</span>')}</div></div>
      <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:11px"><b>Comisión por producto</b><small style="display:block;margin:4px 0 9px">Tasa editable en esta ficha; dejar vacío hereda el porcentaje del ramo. La comisión se calcula sobre prima neta.</small><div style="display:grid;gap:7px">${productRates.join('')||'<span class="muted">Selecciona productos para configurar una tasa particular.</span>'}</div></div>
      <div data-prima-ramo="${U.esc(r)}" style="margin-top:14px;border-top:1px solid var(--line);padding-top:11px"><b>Condiciones de prima y fraccionamiento</b><small style="display:block;margin:4px 0 9px">Editables por aseguradora y ramo. Los valores no documentados se pueden dejar sin configurar; conserva las excepciones reales y la fuente.</small>${editing?`
        <div class="cgrid">
          <label>Emisión %<input class="o-sel" type="number" min="0" max="100" step="0.01" ${ruleInput('gastosEmisionPct')} value="${U.esc(rule.gastosEmisionPct??'')}" placeholder="Sin configurar"></label>
          <label>Base de emisión<select class="o-sel" ${ruleInput('gastosEmisionBase')}><option value="neta" ${rule.gastosEmisionBase!=='netaMasAsistencia'?'selected':''}>Prima neta</option><option value="netaMasAsistencia" ${rule.gastosEmisionBase==='netaMasAsistencia'?'selected':''}>Neta + asistencia</option></select></label>
          <label>Máximo de recibos<input class="o-sel" type="number" min="1" max="24" step="1" ${ruleInput('maxCuotas')} value="${U.esc(rule.maxCuotas??'')}" placeholder="Sin límite validado"></label>
          <label>Base de recargo<select class="o-sel" ${ruleInput('recargoFinBase')}><option value="neta" ${rule.recargoFinBase!=='netaMasEmision'?'selected':''}>Prima neta</option><option value="netaMasEmision" ${rule.recargoFinBase==='netaMasEmision'?'selected':''}>Neta + gastos de emisión</option></select></label>
          <label><span><input type="checkbox" ${ruleInput('cobraRecargo')} ${rule.cobraRecargo!==false?'checked':''}> Cobra recargo por fraccionamiento</span></label>
          <label>Asistencia autos (importe)<input class="o-sel" type="number" min="0" step="0.01" ${ruleInput('asistenciaAutosMonto')} value="${U.esc(rule.asistenciaAutosMonto??'')}" placeholder="Sin configurar"></label>
        </div>
        <label style="display:block;margin-top:8px">Recargo % por número de cuotas<input class="o-sel" style="width:100%" ${ruleInput('recargosPorCuotas')} value="${U.esc(rateText)}" placeholder="Ej.: 2:2; 6:6; 10:10; 12:13.5"><small>Las excepciones prevalecen sobre la regla general. Usa 0 cuando no exista recargo.</small></label>`:
        `<div class="insurer-offering-readfield"><span>Emisión</span><b>${rule.gastosEmisionPct!=null?U.esc(String(rule.gastosEmisionPct))+' %':'Sin configurar'}</b></div><div class="insurer-offering-readfield"><span>Máximo de recibos</span><b>${rule.maxCuotas||'Sin verificar'}</b></div><div class="insurer-offering-readfield"><span>Recargo</span><b>${rule.cobraRecargo===false?'Exento':U.esc(rateText||'Según documento')}</b></div><div class="insurer-offering-readfield"><span>Base</span><b>${rule.recargoFinBase==='netaMasEmision'?'Neta + emisión':'Prima neta'}</b></div><div class="insurer-offering-readfield"><span>Asistencia de autos</span><b>${rule.asistenciaAutosMonto!=null?U.esc(String(rule.asistenciaAutosMonto))+' '+U.esc(a.moneda||''):'Sin configurar'}</b></div>`}</div>
    </section>`;
  }
  function reconcileInsurerFinancialRules(draft, cards){
    const next=Object.assign({},draft.condicionesPrimas||{}),invalid=[];
    for(const card of cards){
      const ramo=clean(card.dataset.primaRamo);if(!ramo)continue;
      const value=key=>clean((card.querySelector('[data-prima-rule="'+key+'"]')||{}).value);
      const old=next[ramo]&&typeof next[ramo]==='object'?next[ramo]:{},rule=Object.assign({},old);
      const charges=card.querySelector('[data-prima-rule="cobraRecargo"]');
      if(!Object.keys(old).length&&['gastosEmisionPct','asistenciaAutosMonto','maxCuotas','recargosPorCuotas'].every(key=>!value(key))&&charges?.checked!==false)continue;
      for(const field of ['gastosEmisionPct','asistenciaAutosMonto','maxCuotas']){
        const raw=value(field);
        if(!raw){delete rule[field];continue;}
        const n=Number(raw),valid=Number.isFinite(n)&&n>=0&&(field==='gastosEmisionPct'?n<=100:field==='maxCuotas'?Number.isInteger(n)&&n>=1&&n<=24:n<=100000000);
        if(!valid){invalid.push(ramo+':'+field);continue;}
        rule[field]=n;
      }
      rule.gastosEmisionBase=value('gastosEmisionBase');rule.recargoFinBase=value('recargoFinBase');
      if(!['neta','netaMasAsistencia'].includes(rule.gastosEmisionBase)||!['neta','netaMasEmision'].includes(rule.recargoFinBase))invalid.push(ramo+':base');
      rule.cobraRecargo=!!charges?.checked;
      const rawRates=value('recargosPorCuotas'),rates={};
      if(rawRates)for(const part of rawRates.split(/[;,]/)){
        const match=/^\s*(\d{1,2})\s*:\s*(\d+(?:\.\d{1,2})?)\s*$/.exec(part);
        if(!match||Number(match[1])<1||Number(match[1])>24||Number(match[2])>100||Object.hasOwn(rates,match[1])){invalid.push(ramo+':recargos');continue;}
        rates[String(Number(match[1]))]=Number(match[2]);
      }
      rule.recargosPorCuotas=rates;
      if(!Object.keys(rates).length)delete rule.recargosPorCuotas;
      next[ramo]=rule;
    }
    if(!invalid.length)draft.condicionesPrimas=next;
    return invalid;
  }
  function reconcileProductCommissionDraft(draft, inputs) {
    const next=Object.assign({},draft.comisionesProd||{}),invalid=[];
    for(const input of inputs){
      const product=clean(input.product),raw=clean(input.raw);
      if(!product)continue;
      if(!raw){delete next[product];continue;}
      const pct=Number(raw);
      if(!Number.isFinite(pct)||pct<0||pct>100){invalid.push(product);continue;}
      next[product]=pct;
    }
    if(!invalid.length)draft.comisionesProd=next;
    return invalid;
  }
  function reqRow(r, i, editing, a) {
    const ro = editing ? '' : 'disabled',ramos=a.ramos||[],ramo=r.ramo||'',products=productOptionsFor(a,ramo),plans=planOptionsFor(a,ramo,r.producto||''),status=r.estado||'Vigente',type=r.tipo||'Documento';
    const attachment=clean(r.documentRef||r.adjuntoRef||r.driveUrl||r.externalUrl||r.url);
    return `<div class="insurer-requirement-card" data-req="${i}">
      <div class="insurer-requirement-grid">
        <label>País<select class="o-sel" data-rcountry ${ro}>${selectOptions(preferredCountries(),r.pais||a.pais,null)}</select></label>
        <label>Ramo<select class="o-sel" data-rramo ${ro}>${selectOptions(ramos,ramo,'—')}</select></label>
        <label>Producto<select class="o-sel" data-rp ${ro}>${selectOptions(products,r.producto||'','—')}</select></label>
        <label>Plan<select class="o-sel" data-rplan ${ro}>${selectOptions(plans,r.plan||'','Sin plan específico')}</select></label>
        <label>Tipo<select class="o-sel" data-rtype ${ro}>${selectOptions(['Documento','Formulario','Identificación','Declaración','Inspección','Pago','Otro'],type,null)}</select></label>
        <label>Estado<select class="o-sel" data-rstatus ${ro}>${selectOptions(['Vigente','Pendiente','Requiere validación','Inactivo'],status,null)}</select></label>
        <label>Fecha<input class="o-sel" type="date" data-rdate value="${U.esc(r.fecha||r.updatedAt||r.createdAt||'')}" ${ro}></label>
        <label>Origen / responsable<input class="o-sel" data-rprov value="${U.esc(r.provenance||r.origen||'')}" placeholder="Fuente / responsable" ${ro}></label>
      </div>
      <label class="ce-l">Descripción del requisito<textarea class="o-sel" data-ri style="min-height:58px;resize:vertical" ${ro}>${U.esc(r.descripcion||r.items||'')}</textarea></label>
      <div class="insurer-uploader"><input type="hidden" data-rattach value="${U.esc(attachment)}"><div style="flex:1;min-width:180px"><b style="font-size:12px">Documento de respaldo</b><div class="muted" data-rfile-label style="font-size:11px;margin-top:2px">${attachment?'Adjunto registrado':'Sin adjunto'}</div></div>${editing?'<label class="btn ghost sm">📎 Cargar archivo<input type="file" data-rupload hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt"></label>':''}${attachment?'<button type="button" class="btn ghost sm" data-ropen="'+U.esc(attachment)+'">Abrir adjunto</button>':''}</div>
      <div class="insurer-requirement-actions">${editing ? `<button class="asg-del" data-del="docsRequeridos:${i}">Eliminar</button>` : ''}</div>
    </div>`;
  }

  function sourceRegistryHtml(a,editing){
    const rows=knowledgeSources(a);if(!rows.length)return '<div class="cfg-note" style="margin-top:12px">Sin fuentes registradas.</div>';
    const label=k=>k==='BOTH'?'Biblioteca + Drive':k==='DRIVE_FILE'?'Drive':'Biblioteca / conocimiento';
    const human=v=>{
      if(v==null||v==='')return '';
      if(Array.isArray(v))return v.map(human).filter(Boolean).join(' · ');
      if(typeof v==='object'){
        const preferred=['source','origin','type','reference','documentId','actor','date','createdAt','updatedAt','validatedAt'];
        const seen=new Set(),parts=[];
        const humanKey=k=>({provenance:'Origen',metadata:'Información',hash:'Huella',sha256:'Huella',sourceOrigin:'Origen',documentId:'Documento / referencia',createdAt:'Creado',updatedAt:'Actualizado',validatedAt:'Validado',reference:'Referencia',origin:'Origen',source:'Fuente',type:'Tipo',actor:'Responsable',date:'Fecha'})[k]||k.replace(/([A-Z])/g,' $1').replace(/_/g,' ');
        preferred.forEach(k=>{if(Object.prototype.hasOwnProperty.call(v,k)&&v[k]!=null&&v[k]!==''){seen.add(k);parts.push(humanKey(k) + ': ' + human(v[k]));}});
        Object.keys(v).sort().forEach(k=>{if(!seen.has(k)&&v[k]!=null&&v[k]!==''&&typeof v[k]!=='object')parts.push(humanKey(k) + ': ' + human(v[k]));});
        return parts.join(' · ')||'Información adicional disponible';
      }
      return clean(v).replace(/_/g,' ');
    };
    return '<details class="insurer-technical-registry" data-technical-registry="1" style="margin-top:14px"><summary>📚 Fuentes y respaldo · '+rows.length+' fuente(s)</summary><div class="muted" style="font-size:11.5px;margin:6px 0 10px">Consulta cómo se clasificó cada archivo, dónde está guardado, su vigencia y su respaldo.</div><div style="display:grid;gap:7px">'+rows.map(r=>{
      const status=r.validationStatus||r.estado||'Documento recibido',dims=[r.pais,r.moneda,r.ramo,r.producto,r.plan].filter(Boolean);
      const provenance=human(r.provenance||r.sourceOrigin||r.origen||r.fuenteOrigen);
      const version=clean(r.version||r.sourceVersion||r.versión),validity=clean(r.vigencia||r.validFrom||r.fechaVigencia);
      const hash=clean(r.hash||r.sha256||r.contentHash),docId=clean(r.documentId||r.sourceDocumentId);
      const url=clean(r.driveUrl||r.externalUrl||r.url);
      const extra=[
        ['Clasificación',r.taxonomyLabel||r.cat||'Otro/requiere clasificación'],
        ['Ubicación',label(r.storageKind)],
        ['Dimensiones',dims.join(' · ')||'Pendientes de completar'],
        ['Origen / trazabilidad',provenance||'No registrada'],
        ['Versión',version||'No registrada'],
        ['Vigencia',validity||'No registrada'],
        ['Archivo / referencia',r.nombre||docId||'No registrada'],
        ['Integridad del archivo',hash?'Verificada':'Sin verificación registrada']
      ];
      const linkAction=editing&&r.sourceOrigin!=='Ficha'?'<button type="button" class="btn ghost sm" data-source-link="'+U.esc(r.id||r.documentId||r.sourceDocumentId||'')+'">Asociar a ficha</button>':'';
      return '<details class="asg-row insurer-source-card" data-source-registry-row="'+U.esc(r.id||'')+'" style="display:block;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:0;overflow:hidden"><summary style="cursor:pointer;list-style:none;padding:10px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:220px"><b>'+U.esc(r.nombre||'Fuente')+'</b><small class="muted" style="display:block">'+U.esc((r.taxonomyLabel||r.cat||'Otro/requiere clasificación')+' · '+label(r.storageKind)+' · '+(dims.join(' · ')||'Dimensiones pendientes'))+'</small></span><span class="badge '+(/validado/i.test(status)?'ok':'neutral')+'">'+U.esc(status)+'</span><span class="muted" style="font-size:11px">Ver detalles ▾</span></summary><div class="insurer-source-detail" data-source-registry-detail="'+U.esc(r.id||'')+'" style="border-top:1px solid var(--line);padding:10px 12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px">'+extra.map(([k,v])=>'<div><small class="muted">'+U.esc(k)+'</small><div style="font-size:12px;overflow-wrap:anywhere">'+U.esc(human(v))+'</div></div>').join('')+( /^https:\/\/[^\s]+$/i.test(url)?'<div style="grid-column:1/-1"><a class="btn ghost sm" href="'+U.esc(url)+'" target="_blank" rel="noopener">Abrir / descargar fuente</a>'+linkAction+'</div>':(linkAction?'<div style="grid-column:1/-1">'+linkAction+'</div>':''))+'</div></details>';
    }).join('')+'</div></details>';
  }

  /* ---- Documentos y Drive ---- */
  const CATS_DOC=Orbit.insurerSourceRegistry&&Orbit.insurerSourceRegistry.labels?Orbit.insurerSourceRegistry.labels():['Otro/requiere clasificación'];
  function canBrowseInsurerDossier(){
    let role='';try{role=norm(Orbit.session&&Orbit.session.rol?Orbit.session.rol():'');}catch(e){}
    return ['direccion','superadmin','super_admin','admin','admintenant','admin_tenant','operativo'].includes(role);
  }
  function tabDocumentos(a, editing) {
    const docs = a.docs || [], sources = knowledgeSources(a), dossier=canBrowseInsurerDossier();
    return `<div class="asg-sec insurer-knowledge-section insurer-premium-section" data-knowledge-order="5-documents">
      <div class="insurer-premium-head">
        <div style="display:flex;gap:12px;align-items:flex-start"><span class="insurer-premium-icon">📚</span><div><h3>Documentos y fuentes</h3><p><b>Aquí vive el expediente documental.</b> Dirección, Operaciones y Administración pueden navegar la carpeta Drive de la aseguradora; los asesores consumen únicamente fuentes ya clasificadas para productos y planes.</p></div></div>
      </div>
      <div class="insurer-premium-body">
        <div class="insurer-role-guide"><div><b>Expediente Drive</b><span>Archivo completo de la aseguradora según rol.</span></div><div><b>Clasificación</b><span>Cada fuente se vincula a ramo, producto y plan.</span></div><div><b>Uso posterior</b><span>Lo validado puede alimentar conocimiento; nunca activa cálculos por sí solo.</span></div></div>
        ${dossier?'<section class="insurer-drive-panel" data-drive-browser="1"><div class="insurer-drive-head"><div><b>📁 Expediente Drive</b><span>Navega la carpeta vinculada sin salir de Gravicentra.</span></div><button type="button" class="btn ghost sm" data-drive-root disabled>Volver a raíz</button></div><div class="insurer-drive-path" data-drive-path>Cargando carpeta…</div><div class="insurer-drive-items" data-drive-items><div class="muted">Consultando Drive…</div></div><div class="insurer-drive-preview" data-drive-preview hidden></div></section>':'<div class="cfg-note"><b>Vista por rol:</b> el expediente Drive completo está reservado a Dirección, Operaciones y Administración. Tu vista conserva las fuentes comerciales ya clasificadas.</div>'}
        <div class="insurer-knowledge-grid" style="margin:14px 0 12px">
          <div class="insurer-knowledge-card"><span style="flex:1;min-width:0"><b>Fuentes clasificadas</b><small class="muted" style="display:block;margin-top:3px">Archivos ya relacionados con esta aseguradora y su uso.</small></span><span class="badge ${docs.length?'ok':'neutral'}">${docs.length}</span></div>
          <div class="insurer-knowledge-card"><span style="flex:1;min-width:0"><b>Conocimiento relacionado</b><small class="muted" style="display:block;margin-top:3px">Fuentes disponibles para revisión y validación.</small></span><span class="badge ${sources.length?'ok':'neutral'}">${sources.length}</span></div>
        </div>
        <div id="af-docs">${docs.length ? (editing ? docs.map((d,i) => docRow(d,i,true,a)).join('') : `<div class="insurer-doc-view"><div class="insurer-doc-scroll-hint">Vista de fuentes · desplázate horizontalmente para ver todas las columnas →</div><div class="insurer-doc-table-scroll" role="region" aria-label="Fuentes clasificadas por aseguradora" tabindex="0"><table class="tbl insurer-doc-table"><thead><tr><th scope="col">FUENTE</th><th scope="col">CLASIFICACIÓN</th><th scope="col">RAMO</th><th scope="col">PAÍS</th><th scope="col">MONEDA</th><th scope="col">PRODUCTO</th><th scope="col">PLAN</th><th scope="col">SEGMENTO</th><th scope="col">VALIDACIÓN</th></tr></thead><tbody>${docs.map((d,i) => docRow(d,i,false,a)).join('')}</tbody></table></div></div>`) : '<div class="cfg-note" data-drive-empty="1"><b>Aún no hay fuentes clasificadas en la ficha.</b> Puedes cargar una fuente o navegar el expediente Drive si tu rol lo permite.</div>'}</div>
        ${canEdit() ? '<button class="btn primary sm" id="af-imp-doc" style="margin-top:12px">＋ Cargar y clasificar fuente</button>' : ''}
        ${sourceRegistryHtml(a,editing)}
      </div>
    </div>`;
  }
  function docRow(d, i, editing, a) {
    const ro = editing ? '' : 'disabled';
    const nd = normalizarFuente(Object.assign({ id: d.id || ('doc' + i) }, d), a);
    const ev = evaluarFuente(nd);
    if (!editing) {
      const cell = (label, value, fallback='—') => '<td data-label="'+label+'">'+U.esc(value == null || String(value).trim() === '' ? fallback : String(value))+'</td>';
      const tone = ev.estado.indexOf('incompleto') >= 0 ? 'danger' : ev.estado.indexOf('Habilitado') === 0 ? 'ok' : 'neutral';
      return '<tr class="insurer-doc-read-row">'+
        cell('Fuente',d.nombre,'Sin nombre')+
        cell('Clasificación',d.cat||nd.cat,'Sin clasificar')+
        cell('Ramo',d.ramo,'Sin ramo')+
        cell('País',d.pais||a.pais,'Sin país')+
        cell('Moneda',d.moneda||nd.moneda,'—')+
        cell('Producto',d.producto,'Sin producto')+
        cell('Plan',d.plan,'Sin plan')+
        cell('Segmento',d.segmento,'Sin segmento')+
        '<td data-label="Validación"><span class="badge '+tone+'">'+U.esc(String(ev.estado))+'</span></td></tr>';
    }
    return `<div class="asg-row" data-doc="${i}" style="flex-wrap:wrap">
      <span style="font-size:14px">📎</span>
      <input class="o-sel" data-dn value="${U.esc(d.nombre || '')}" style="flex:1.1" ${ro}>
      <select class="o-sel" data-dc style="flex:1" ${ro}>${CATS_DOC.map(c => `<option ${c === d.cat ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <select class="o-sel" data-dr style="width:100px" ${ro}><option value="">Ramo…</option>${(a.ramos || []).map(r => `<option ${r === d.ramo ? 'selected' : ''}>${r}</option>`).join('')}</select>
      <select class="o-sel" data-dpais style="width:90px" ${ro}>${selectOptions(preferredCountries(),d.pais||a.pais,null)}</select>
      <select class="o-sel" data-dmon style="width:75px" ${ro}><option ${(d.moneda || nd.moneda) === 'GTQ' ? 'selected' : ''}>GTQ</option><option ${(d.moneda || nd.moneda) === 'COP' ? 'selected' : ''}>COP</option><option ${(d.moneda || nd.moneda) === 'USD' ? 'selected' : ''}>USD</option></select>
      <select class="o-sel" data-dprod style="min-width:150px" ${ro}>${selectOptions(productOptionsFor(a,d.ramo||''),d.producto||'','Producto…')}</select>
      <select class="o-sel" data-dplan style="min-width:140px" ${ro}>${selectOptions(planOptionsFor(a,d.ramo||'',d.producto||''),d.plan||'','Plan…')}</select>
      <input class="o-sel" data-dseg placeholder="Segmento" value="${U.esc(d.segmento || '')}" style="width:110px" ${ro}>
      <span class="badge ${ev.estado.indexOf('incompleto') >= 0 ? 'danger' : ev.estado.indexOf('Habilitado') === 0 ? 'ok' : 'neutral'}" style="font-size:10px">${ev.estado}</span>
      ${editing ? `<button class="asg-del" data-del="docs:${i}">✕</button>` : ''}
    </div>`;
  }

  /* ---- Tarifas y conocimiento (secundaria, motor real) ---- */
  function tabTarifas(a, editing) {
    const resumen = resumenFuentes(a),grupos = resumenGrupos(a),ramos = a.ramos || [],id = a.id,state=knowledgeFilterState[id]||(knowledgeFilterState[id]={ramo:'',producto:''});
    const sourceRows=knowledgeSources(a),filterRamos=uniqueText(ramos.concat(sourceRows.map(x=>x.ramo))),filterProducts=uniqueText(sourceRows.filter(x=>!state.ramo||norm(x.ramo)===norm(state.ramo)).map(x=>x.producto)).sort((x,y)=>x.localeCompare(y,'es'));
    const filteredGroups=grupos.filter(g=>g.docs.some(x=>(!state.ramo||norm(x.ramo)===norm(state.ramo))&&(!state.producto||norm(x.producto)===norm(state.producto))));
    const validatedSources=sourceRows.filter(x=>/validado/i.test(String(x.validationStatus||x.estado||''))).length,readyRamos=Object.keys(a.cotTasasValidadas||{}).filter(k=>a.cotTasasValidadas[k]===true).length;
    tarifaRamoSel[id] = tarifaRamoSel[id] || ramos[0] || '';
    const ramoSel = tarifaRamoSel[id],filter={ramo:state.ramo,producto:state.producto};
    return `<div class="asg-sec insurer-knowledge-section insurer-premium-section insurer-knowledge-workbench" data-knowledge-order="1-summary"><div class="insurer-premium-head"><div style="display:flex;gap:12px"><span class="insurer-premium-icon">🧠</span><div><h3>Tarifas y conocimiento</h3><p><b>Aquí no se cargan archivos.</b> Esta sección convierte fuentes ya clasificadas en condiciones, reglas y tarifas revisables. Solo lo validado explícitamente puede alimentar Cotizador o Comparativo.</p></div></div></div><div class="insurer-premium-body">
      <div class="insurer-role-guide"><div><b>1 · Fuente</b><span>Se carga y clasifica en Documentos y fuentes.</span></div><div><b>2 · Conocimiento</b><span>Aquí se revisan condiciones y hechos extraídos.</span></div><div><b>3 · Habilitación</b><span>Una tarifa solo calcula después de validación expresa.</span></div></div>
      <div class="insurer-knowledge-status-grid"><div><span>Fuentes disponibles</span><b>${sourceRows.length}</b><small>evidencia vinculada</small></div><div><span>Fuentes validadas</span><b>${validatedSources}</b><small>revisión confirmada</small></div><div class="ready"><span>Ramos listos para cálculo</span><b>${readyRamos}</b><small>habilitación explícita</small></div></div>
      <div class="insurer-filter-bar"><label>Ramo<select id="kf-ramo" class="o-sel">${selectOptions(filterRamos,state.ramo,'Todos')}</select></label><label>Producto<select id="kf-producto" class="o-sel">${selectOptions(filterProducts,state.producto,'Todos')}</select></label></div>
      <section class="insurer-knowledge-block"><div class="insurer-block-head"><div><span class="quality-eyebrow">Cobertura documental</span><h4>Productos con conocimiento disponible</h4><p>Resume qué productos tienen respaldo y cuáles todavía necesitan fuente o validación.</p></div></div><div class="insurer-knowledge-grid" data-knowledge-product-groups="1">${filteredGroups.map(g => `<div class="insurer-knowledge-card"><span style="flex:1;font-size:12px"><b>${U.esc(g.label)}</b><small class="muted" style="display:block;margin-top:3px">${g.docs.length} fuente(s) relacionadas</small></span><span class="badge ${g.estado === 'Conocimiento incompleto' ? 'danger' : g.estado === 'Habilitado' ? 'ok' : 'neutral'}">${g.estado}</span></div>`).join('') || '<div class="muted">Sin combinaciones para los filtros seleccionados.</div>'}</div></section>
      <section class="insurer-knowledge-block"><div class="insurer-block-head"><div><span class="quality-eyebrow">Condiciones conocidas</span><h4>Reglas, hechos y vigencias</h4><p>Información derivada de fuentes; los vacíos permanecen pendientes en lugar de usar valores genéricos.</p></div></div>${extraKnowledgeHtml(a,filter)}${knowledgeFactsHtml(a,filter)}${knowledgeRoadmapHtml(a)}</section>
      <section class="insurer-knowledge-block tariff-block"><div class="insurer-block-head"><div><span class="quality-eyebrow">Cotizador</span><h4>Tarifas y condiciones para cálculo</h4><p>Configura únicamente valores respaldados por una fuente y valida antes de habilitar el cálculo automático.</p></div></div>
      ${ramos.length ? tablaTasasRamo(a, ramoSel, editing) : '<div class="cfg-note">Primero selecciona los ramos que comercializa la aseguradora en Productos, ramos y planes.</div>'}</section>
    </div></div>`;
  }
  /* ---- Tabla de tasas automáticas del Cotizador, POR RAMO — sin esto, calcTasas() del Cotizador siempre queda bloqueado (nunca se usa un valor genérico) ---- */
  const tarifaRamoSel = {};
  /* valida tramos antes de habilitar el cálculo automático */
  function tramosValidos(tramos) {
    if (!tramos || !tramos.length) return false;
    const tasaPositiva = tramos.every(r => r.tasa > 0);
    const minimoNoNegativo = tramos.every(r => r.min >= 0);
    const rangoEnOrden = tramos.every((r, i) => i === 0 || r.hasta > tramos[i - 1].hasta);
    return tasaPositiva && minimoNoNegativo && rangoEnOrden;
  }
  function tablaTasasRamo(a, ramo, editing) {
    const cfg = (a.cotTasas && a.cotTasas[ramo]) || {};
    const tramos = cfg.auto || [];
    const validada = !!(a.cotTasasValidadas && a.cotTasasValidadas[ramo]);
    const puedeValidar = tramos.length > 0 && !!cfg.fuenteDocumentoId && !!cfg.version && !!cfg.vigencia && tramosValidos(tramos);
    return `<div class="asg-sec-t" style="margin-top:16px">📊 Tabla de tasas automáticas · Cotizador</div>
      <div class="cfg-note" style="margin-bottom:9px">Sin esta tabla <b>validada</b>, el Cotizador nunca calcula automático para esta aseguradora/ramo — el asesor solo puede usar modo ✍️ Manual con la prima que le den. Cada ramo tiene su propia tabla.</div>
      <label class="ce-l" style="max-width:260px">Ramo a configurar<select id="tf-ramo" class="o-sel" ${editing ? '' : 'disabled'}>${(a.ramos || []).map(r => `<option ${r === ramo ? 'selected' : ''}>${U.esc(r)}</option>`).join('')}</select></label>
      <div style="overflow-x:auto;margin-top:8px"><table class="tbl" id="tf-tabla"><thead><tr><th>Hasta (valor asegurado)</th><th>Tasa %</th><th>Prima mínima</th><th></th></tr></thead><tbody>
        ${tramos.map((r, i) => `<tr data-tftr="${i}"><td><input class="o-sel" type="number" data-tf-hasta value="${r.hasta || 0}" ${editing ? '' : 'disabled'}></td><td><input class="o-sel" type="number" step="0.01" data-tf-tasa value="${r.tasa || 0}" ${editing ? '' : 'disabled'}></td><td><input class="o-sel" type="number" data-tf-min value="${r.min || 0}" ${editing ? '' : 'disabled'}></td><td>${editing ? `<button class="asg-del" data-tf-del="${i}">✕</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="4" class="muted" style="text-align:center;padding:10px">Sin tramos — ${editing ? 'agregá el primero' : 'sin configurar'}</td></tr>`}
      </tbody></table></div>
      ${editing ? '<button class="btn ghost sm" id="tf-add" style="margin-top:8px">➕ Tramo</button>' : ''}
      <div class="cgrid" style="margin-top:14px">
        <label class="ce-l">Recargo fraccionamiento — 2 pagos %<input class="o-sel" type="number" step="0.1" id="tf-rf2" value="${(cfg.recargoFraccPct && cfg.recargoFraccPct[2]) || 0}" ${editing ? '' : 'disabled'}></label>
        <label class="ce-l">4 pagos %<input class="o-sel" type="number" step="0.1" id="tf-rf4" value="${(cfg.recargoFraccPct && cfg.recargoFraccPct[4]) || 0}" ${editing ? '' : 'disabled'}></label>
        <label class="ce-l">6 pagos %<input class="o-sel" type="number" step="0.1" id="tf-rf6" value="${(cfg.recargoFraccPct && cfg.recargoFraccPct[6]) || 0}" ${editing ? '' : 'disabled'}></label>
        <label class="ce-l">12 pagos %<input class="o-sel" type="number" step="0.1" id="tf-rf12" value="${(cfg.recargoFraccPct && cfg.recargoFraccPct[12]) || 0}" ${editing ? '' : 'disabled'}></label>
        ${ramo === 'Auto' ? `<label class="ce-l">Recargo por antigüedad — año límite<input class="o-sel" type="number" id="tf-ra-anio" value="${(cfg.recargoAntiguedad && cfg.recargoAntiguedad.anioLimite) || ''}" placeholder="Ej. 2015" ${editing ? '' : 'disabled'}></label><label class="ce-l">% recargo si es anterior<input class="o-sel" type="number" step="0.1" id="tf-ra-pct" value="${(cfg.recargoAntiguedad && cfg.recargoAntiguedad.pct) || ''}" ${editing ? '' : 'disabled'}></label>` : ''}
        <label class="ce-l">Gastos de emisión GT %<input class="o-sel" type="number" step="0.1" id="tf-ge-gt" value="${(cfg.gastosEmisionPct && cfg.gastosEmisionPct.GT) || 0}" ${editing ? '' : 'disabled'}></label>
        <label class="ce-l">Gastos de emisión CO %<input class="o-sel" type="number" step="0.1" id="tf-ge-co" value="${(cfg.gastosEmisionPct && cfg.gastosEmisionPct.CO) || 0}" ${editing ? '' : 'disabled'}></label>
        <label class="ce-l">Documento fuente<select class="o-sel" id="tf-fuente" ${editing ? '' : 'disabled'}>${selectOptions(knowledgeSources(a).filter(x=>!ramo||norm(x.ramo)===norm(ramo)).map(x=>x.id||x.documentId||x.sourceDocumentId),cfg.fuenteDocumentoId||'','Seleccionar fuente registrada')}</select></label>
        <label class="ce-l">Versión<input class="o-sel" id="tf-version" value="${U.esc(cfg.version || '')}" placeholder="v2026-1" ${editing ? '' : 'disabled'}></label>
        <label class="ce-l">Vigencia<input class="o-sel" id="tf-vigencia" value="${U.esc(cfg.vigencia || '')}" placeholder="2026-01 a 2026-12" ${editing ? '' : 'disabled'}></label>
      </div>
      <label class="ce-l ck" style="margin-top:10px"><input type="checkbox" id="tf-validada" ${validada ? 'checked' : ''} ${editing && puedeValidar ? '' : 'disabled'}> Tabla validada y habilitada para cálculo automático de ${U.esc(ramo)}</label>
      ${!puedeValidar && editing ? '<div class="cfg-note" style="margin-top:6px">Agregá al menos un tramo con tasas y mínimos válidos, en orden ascendente, y completá documento fuente + versión + vigencia antes de poder validar.</div>' : ''}`;
  }

  /* ---- Actividad ---- */
  function tabActividad(a) {
    const hist=[].concat(a.actividad||[]).map(h=>Object.assign({kind:'ficha'},h));
    const humanStatus=v=>/validado/i.test(v)?'Documento validado':/clasif/i.test(v)?'Documento clasificado':/recib/i.test(v)?'Documento recibido':'Documento actualizado';
    const humanScope=v=>String(v||'').replace(/KNOWLEDGE_REFERENCE/gi,'Conocimiento de la aseguradora').replace(/_/g,' ').replace(/\s+/g,' ').trim();
    const sourceEvents=knowledgeSources(a).map(r=>{
      const status=String(r.validationStatus||r.estado||'Documento registrado'),fecha=r.validatedAt||r.updatedAt||r.createdAt||r.fecha||'';
      const responsible=String(r.actor||r.responsable||'Sistema documental').replace(/^Registry$/i,'Sistema documental');
      return {kind:'fuente',cambio:humanStatus(status),responsable:responsible,fecha,motivo:r.nombre||'Documento de la aseguradora',camposCambiados:[r.taxonomyLabel||r.cat||'Clasificación pendiente',[r.pais,r.ramo,r.producto,r.plan].filter(Boolean).join(' · ')].filter(Boolean).map(humanScope)};
    });
    const rows=hist.concat(sourceEvents).sort((x,y)=>String(y.fecha||'').localeCompare(String(x.fecha||'')));
    return `<div class="asg-sec insurer-knowledge-section" data-knowledge-order="7-activity">
      <div class="asg-sec-t">🕒 Actividad y auditoría</div>
      <div class="cfg-note" style="margin-bottom:9px"><b>Qué ocurrió y quién lo hizo:</b> aquí se registran cambios de la ficha y acciones documentales que modifican información. Consultar un archivo no crea una actividad nueva.</div>
      ${Number(a.actividadTotal)>hist.length?'<div class="muted" style="margin-bottom:9px">Se muestran los últimos '+hist.length+' cambios de la ficha. El historial anterior se conserva.</div>':''}
      ${rows.length ? rows.map(h => {const type=h.kind==='fuente'?'Documento':'Ficha',icon=h.kind==='fuente'?'📄':'✏️',tone=h.kind==='fuente'?'info':'neutral';const changed=[].concat(h.camposCambiados||[]).map(humanScope).filter(Boolean);return `<div class="insurer-activity-row ${h.kind==='fuente'?'documental':''}"><div class="insurer-activity-head"><span class="insurer-activity-icon">${icon}</span><b>${U.esc(humanScope(h.cambio||'Actualización'))}</b><span class="badge ${tone}">${type}</span><span class="muted insurer-activity-time">${h.fecha ? new Date(h.fecha).toLocaleString('es-GT') : 'Fecha no registrada'}</span></div><div class="muted">Hecho por: ${U.esc(humanScope(h.responsable||'Equipo'))}</div>${h.motivo ? '<div class="muted">Documento / motivo: ' + U.esc(humanScope(h.motivo)) + '</div>' : ''}${changed.length ? '<div class="muted">Se actualizó: ' + changed.map(U.esc).join(' · ') + '</div>' : ''}</div>`;}).join('') : '<div class="muted" style="font-size:12px">Sin actividad registrada.</div>'}
    </div>`;
  }

  /* ---- wiring: todo muta el DRAFT en memoria; nada llama up() salvo Guardar cambios ---- */
  function wireBody(back, data, t) {
    const body = back.querySelector('#af-body');
    const id = back.dataset.id;
    const st = fichaState[id];
    const editing = st.editing;
    const draft = st.draft; // objeto mutable cuando editing=true

    body.querySelectorAll('[data-open-portal]').forEach(b => b.addEventListener('click', () => window.open(b.dataset.openPortal.match(/^https?:/) ? b.dataset.openPortal : 'https://' + b.dataset.openPortal, '_blank', 'noopener')));

    if (editing) {
      const fileInput = body.querySelector('#af-logo-file');
      if (fileInput) fileInput.addEventListener('change', () => {
        const file = fileInput.files && fileInput.files[0]; st.logoFile = file || null;
        const preview = body.querySelector('#af-logo-preview'); if (!preview) return;
        if (!file) { preview.innerHTML = (draft.logo || draft.logoAssetRef) ? logoImg(draft, 'Vista previa del logo', 'max-width:180px;max-height:70px;object-fit:contain') : '<span class="muted">Selecciona una imagen para ver la vista previa.</span>'; hydrateLogoAssets(preview); return; }
        const url = URL.createObjectURL(file); preview.innerHTML = '<img src="'+url+'" alt="Vista previa del logo" style="max-width:180px;max-height:70px;object-fit:contain">'; const img=preview.querySelector('img'); if(img)img.addEventListener('load',()=>URL.revokeObjectURL(url),{once:true});
      });
    }
    const driveBrowser=body.querySelector('[data-drive-browser]');
    if(driveBrowser){
      const provider=Orbit.productDriveDocumentProviderP0,itemsHost=driveBrowser.querySelector('[data-drive-items]'),pathHost=driveBrowser.querySelector('[data-drive-path]'),previewHost=driveBrowser.querySelector('[data-drive-preview]'),rootBtn=driveBrowser.querySelector('[data-drive-root]');
      let rootFolder='';
      const esc=U.esc;
      const renderFolder=async(folderId)=>{
        if(!provider||typeof provider.listFolder!=='function'){itemsHost.innerHTML='<div class="cfg-note">Drive no está disponible en este momento.</div>';return;}
        itemsHost.innerHTML='<div class="muted">Consultando carpeta…</div>';previewHost.hidden=true;previewHost.innerHTML='';
        const out=await provider.listFolder({entidad:'aseguradora',entidadId:id,insurerId:id,folderId:folderId||'',sourceModule:'aseguradoras'});
        if(!out||out.ok!==true){itemsHost.innerHTML='<div class="cfg-note"><b>No fue posible abrir el expediente Drive.</b> '+esc(out&&out.message||'Revisa la conexión o los permisos del rol.')+'</div>';return;}
        if(out.folderLinked===false){pathHost.textContent='Sin carpeta Drive vinculada todavía.';itemsHost.innerHTML='<div class="cfg-note">Al cargar la primera fuente se creará o vinculará la carpeta documental de esta aseguradora.</div>';return;}
        rootFolder=out.rootFolderId||rootFolder;pathHost.textContent='Carpeta: '+(out.folderName||'Expediente');if(rootBtn){rootBtn.disabled=!rootFolder||out.currentFolderId===rootFolder;rootBtn.onclick=()=>renderFolder(rootFolder);}
        const rows=[].concat(out.items||[]);itemsHost.innerHTML=rows.length?rows.map(x=>'<button type="button" class="insurer-drive-item '+(x.kind==='folder'?'folder':'file')+'" '+(x.kind==='folder'?'data-drive-folder="'+esc(x.folderId||x.id)+'"':'data-drive-file="'+esc(x.documentRef||x.id)+'"')+'><span class="insurer-drive-item-icon">'+(x.kind==='folder'?'📁':'📄')+'</span><span><b>'+esc(x.name||'Documento')+'</b><small>'+esc(x.kind==='folder'?'Carpeta':x.mimeType||'Archivo')+'</small></span><span>›</span></button>').join(''):'<div class="muted">La carpeta está vacía.</div>';
        itemsHost.querySelectorAll('[data-drive-folder]').forEach(btn=>btn.onclick=()=>renderFolder(btn.dataset.driveFolder));
        itemsHost.querySelectorAll('[data-drive-file]').forEach(btn=>btn.onclick=async()=>{
          btn.disabled=true;
          let file=null;
          try{file=await provider.resolveDossier(btn.dataset.driveFile,{entidad:'aseguradora',entidadId:id,insurerId:id,sourceModule:'aseguradoras'});}
          catch(_error){file={ok:false,status:'no_disponible',message:'No fue posible recuperar el documento del expediente.'};}
          finally{if(btn.isConnected)btn.disabled=false;}
          // The fiche may re-render while Drive responds. Render only into the current connected panel.
          const panel=document.querySelector('#asg-ficha [data-drive-preview]')||previewHost;
          if(!panel||!panel.isConnected)return;
          panel.hidden=false;
          if(!file||file.ok!==true){
            panel.innerHTML='<div class="cfg-note" data-dossier-read-status="'+esc(file&&file.status||'no_disponible')+'"><b>No fue posible abrir el documento.</b><div class="muted">'+esc(file&&file.message||'Comprueba tu acceso al expediente o intenta nuevamente.')+'</div></div>';
            return;
          }
          const name=esc(file.nombre||'Documento');
          if(file.previewUrl){
            panel.innerHTML='<div class="insurer-drive-preview-head"><b>'+name+'</b><button type="button" class="btn ghost sm" data-close-preview>Cerrar vista</button></div>'+(String(file.mimeType||'').startsWith('image/')?'<img src="'+esc(file.previewUrl)+'" alt="'+name+'">':'<iframe src="'+esc(file.previewUrl)+'" title="'+name+'"></iframe>');
          }else{
            panel.innerHTML='<div class="insurer-drive-preview-head"><b>'+name+'</b></div><div class="cfg-note">Este formato no tiene vista previa integrada.<div><a class="btn ghost sm" data-dossier-download href="'+esc(file.downloadUrl||'')+'" download="'+name+'">Descargar archivo</a></div></div>';
          }
          const close=panel.querySelector('[data-close-preview]');
          if(close)close.onclick=()=>{panel.hidden=true;panel.innerHTML='';};
          panel.scrollIntoView({behavior:'smooth',block:'nearest'});
        });
      };
      renderFolder('').catch(()=>{itemsHost.innerHTML='<div class="cfg-note">No fue posible consultar Drive.</div>';});
    }

    const openInsurerSource = (intent, category) => {
      if (!canEdit()) return;
      const liveRow = S().get('aseguradoras', id) || data || {};
      const ramo = intent === 'tarifa' ? (tarifaRamoSel[id] || (liveRow.ramos || [])[0] || '') : '';
      Orbit.importa.open('docs-aseguradora', {
        documentIntent: intent,
        docCategory: category,
        scope: { aseguradoraId: id, aseguradoraNombre: liveRow.nombre || '', pais: liveRow.pais || '', moneda: liveRow.pais === 'GT' ? 'GTQ' : liveRow.pais === 'CO' ? 'COP' : '', ramo: ramo },
        onDone: () => ficha(id, false, true)
      });
    };
    const uploadDoc = body.querySelector('#af-imp-doc'); if (uploadDoc) uploadDoc.addEventListener('click', () => openInsurerSource('documento', 'Formulario'));
    const uploadTariff = body.querySelector('#af-imp-doc2'); if (uploadTariff) uploadTariff.addEventListener('click', () => openInsurerSource('tarifa', 'Tarifario'));
    const reqRamoFilter=body.querySelector('#af-req-filter-ramo'),reqProductFilter=body.querySelector('#af-req-filter-producto');
    if(reqRamoFilter)reqRamoFilter.addEventListener('change',()=>{reqFilterState[id]={ramo:reqRamoFilter.value,producto:''};selectTab('productos');});
    if(reqProductFilter)reqProductFilter.addEventListener('change',()=>{const stf=reqFilterState[id]||(reqFilterState[id]={ramo:'',producto:''});stf.producto=reqProductFilter.value;selectTab('productos');});
    const knowledgeRamoFilter=body.querySelector('#kf-ramo'),knowledgeProductFilter=body.querySelector('#kf-producto');
    if(knowledgeRamoFilter)knowledgeRamoFilter.addEventListener('change',()=>{knowledgeFilterState[id]={ramo:knowledgeRamoFilter.value,producto:''};selectTab('tarifas');});
    if(knowledgeProductFilter)knowledgeProductFilter.addEventListener('change',()=>{const stf=knowledgeFilterState[id]||(knowledgeFilterState[id]={ramo:'',producto:''});stf.producto=knowledgeProductFilter.value;selectTab('tarifas');});
    if (!editing) return; // las cargas documentales son acciones separadas; los campos de ficha siguen solo en edición

    body.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      const [key, idx] = b.dataset.del.split(':');
      snapshotTab();
      if(key==='portales')discardRemovedPortalCredential(st,+idx);
      draft[key] = (draft[key] || []).slice(); draft[key].splice(+idx, 1);
      selectTab(t);
    }));
    body.querySelectorAll('[data-source-link]').forEach(b=>b.addEventListener('click',()=>{
      const liveRow=S().get('aseguradoras',id)||data||{},key=clean(b.dataset.sourceLink),src=knowledgeSources(liveRow).find(x=>clean(x.id||x.documentId||x.sourceDocumentId)===key);
      if(!src)return U.toast('No fue posible identificar la fuente seleccionada.');
      draft.docs=[].concat(draft.docs||[]);
      if(!draft.docs.some(x=>sourceIdentity(x)===sourceIdentity(src)))draft.docs.push(Object.assign({},src,{id:src.id||src.documentId||src.sourceDocumentId,sourceOrigin:'Ficha'}));
      selectTab('documentos');
    }));
    const syncField = () => { /* no-op: se lee directamente del DOM al guardar la pestaña vía snapshot() abajo */ };

    function snapshotTab() {
      // vuelca lo que hay en el DOM de esta pestaña hacia el draft ANTES de repintar/cambiar de tab
      if (t === 'resumen') {
        const g = s => (body.querySelector(s) || {}).value || '';
        Object.assign(draft, { nombre: g('#af-nombre') || draft.nombre, logo: g('#af-logo') || draft.logo || '', nit: g('#af-nit'), codigoIntermediario: g('#af-cod'), web: g('#af-web'), responsable: g('#af-resp'), telGeneral: g('#af-tel'), emergencia: g('#af-emer'), ultimaRevision: g('#af-rev'), observaciones: g('#af-obs') });
        draft.facturacion = Object.assign({}, draft.facturacion, { razonSocial: g('#af-rs'), dirFiscal: g('#af-dir') });
      }
      if (t === 'contactos') {
        const previous=draft.contactos||[];
        draft.contactos = [...body.querySelectorAll('[data-cont]')].map((r,index) => Object.assign({},previous[Number(r.dataset.cont)]||previous[index]||{}, { nombre: r.querySelector('[data-cn]').value, area: r.querySelector('[data-ca]').value, email: r.querySelector('[data-ce]').value, tel: r.querySelector('[data-cl]').value, ext: r.querySelector('[data-cext]').value, cargo: r.querySelector('[data-cargo]').value, pais: r.querySelector('[data-cpais]').value, canal: r.querySelector('[data-cchan]').value, vigencia: r.querySelector('[data-cvig]').value, gestionPreferida: r.querySelector('[data-cgest]').value, principal: r.querySelector('[data-cppal]').checked }));
      }
      if (t === 'plataformas') {
        const previous = draft.portales || [];
        draft.portales = [...body.querySelectorAll('[data-portal]')].map((r, idx) => {
          const prior = previous[idx] || {};
          const resourceId = clean(prior.id || r.dataset.resourceId || String(idx));
          // Keep a real server-issued credential reference if present. Merely
          // opening/editing a portal must not invent a reference that the
          // secure vault cannot resolve (historical backend_required stub).
          const portal = Object.assign({}, prior, { id: prior.id || (resourceId.indexOf('portal_') === 0 ? resourceId : undefined), nombre: r.querySelector('[data-pn]').value, tipo: r.querySelector('[data-ptipo]').value, url: r.querySelector('[data-pu]').value, usuario: r.querySelector('[data-puser]').value, pais: r.querySelector('[data-ppais]').value, estadoAcceso: r.querySelector('[data-pest]').value, responsable: r.querySelector('[data-presp]').value, ultimaVerificacion: r.querySelector('[data-pver]').value });
          const password = r.querySelector('[data-ppass]');
          if (password && password.value) st.credentialDrafts[resourceId] = { portalId: resourceId, credentialRef: portal.credentialRef, username: portal.usuario, password: password.value };
          else if(password&&password.dataset.credentialEdited==='1')delete st.credentialDrafts[resourceId];
          else if(st.credentialDrafts[resourceId])Object.assign(st.credentialDrafts[resourceId],{username:portal.usuario,credentialRef:portal.credentialRef});
          return portal;
        });
        draft.drive = (body.querySelector('#af-drive') || {}).value || draft.drive || '';
      }
      if (t === 'bancos') {
        const previous = draft.cuentas || [];
        draft.cuentas = [...body.querySelectorAll('[data-cta]')].map((r, idx) => Object.assign({}, previous[idx] || {}, { banco: r.querySelector('[data-cb]').value, tipo: r.querySelector('[data-ctt]').value, numero: r.querySelector('[data-ccn]').value, moneda: r.querySelector('[data-cm]').value, titular: r.querySelector('[data-ctit]').value, linkPago: r.querySelector('[data-clink]').value, ultimaVerificacion: r.querySelector('[data-cver]').value }));
      }
      if (t === 'productos') {
        const ramoBoxes=[...body.querySelectorAll('[data-offer-ramo]')];
        if(ramoBoxes.length)draft.ramos=ramoBoxes.filter(x=>x.checked).map(x=>x.value);
        st.productCommissionInvalid=reconcileProductCommissionDraft(draft,
          [...body.querySelectorAll('[data-productpct]')].map(inp=>({product:inp.dataset.productpct,raw:inp.value})));
        st.financialRulesInvalid=reconcileInsurerFinancialRules(draft,[...body.querySelectorAll('[data-prima-ramo]')]);
        // Avoid implicit commission overrides when a field only displays a source-backed default.
        const sourceCommissions=S().get('aseguradoras',id)||{},explicitCommissions=sourceCommissions.comisiones||{};
        body.querySelectorAll('[data-ramopct]').forEach(inp=>{
          const ramo=clean(inp.dataset.ramopct),raw=clean(inp.value),next=raw===''?null:Number(raw);
          if(!ramo||(next!==null&&!Number.isFinite(next)))return;
          const explicit=Object.prototype.hasOwnProperty.call(explicitCommissions,ramo);
          const effective=explicit?Number(explicitCommissions[ramo]):(sourceCommissions.comisionDefault!=null?Number(sourceCommissions.comisionDefault):null);
          if(next===effective||(next===null&&effective===null)){
            if(explicit){draft.comisiones=draft.comisiones||{};draft.comisiones[ramo]=explicitCommissions[ramo];}
            else if(draft.comisiones)delete draft.comisiones[ramo];
            return;
          }
          if(next===null&&!explicit)return;
          draft.comisiones=draft.comisiones||{};draft.comisiones[ramo]=next===null?0:next;
        });
        (draft.ramos || []).forEach(r => {
          const segEl = body.querySelector(`[data-ramoseg="${CSS.escape(r)}"]`),habEl = body.querySelector(`[data-ramohab="${CSS.escape(r)}"]`);
          const prod=[...body.querySelectorAll(`[data-ramoprod="${CSS.escape(r)}"]:checked`)].map(x=>x.value);
          const plans=[...body.querySelectorAll(`[data-ramoplancheck="${CSS.escape(r)}"]:checked`)].map(x=>x.value);
          draft.ramosDetalle = draft.ramosDetalle || {}; draft.ramosDetalle[r] = Object.assign({},draft.ramosDetalle[r]||{},{segmento:segEl?segEl.value:'',productos:prod,planes:plans});
          delete draft.ramosDetalle[r].producto; delete draft.ramosDetalle[r].plan;
          draft.ramosHabilitados = draft.ramosHabilitados || {}; draft.ramosHabilitados[r] = Object.assign({}, draft.ramosHabilitados[r], { cotizador: habEl ? habEl.checked : false });
        });
        // The requirement filter only renders a subset; never replace the whole canonical array with that subset.
        const visibleRequirements=[...body.querySelectorAll('[data-req]')];
        if(visibleRequirements.length){
          const retained=Array.isArray(draft.docsRequeridos)?draft.docsRequeridos.slice():[];
          visibleRequirements.forEach(r=>{
            const index=Number(r.dataset.req);
            if(!Number.isInteger(index)||index<0||index>=retained.length)return;
            retained[index]=Object.assign({},retained[index]||{},{
              pais:(r.querySelector('[data-rcountry]')||{}).value||draft.pais,
              ramo:(r.querySelector('[data-rramo]')||{}).value||'',
              producto:(r.querySelector('[data-rp]')||{}).value||'',
              plan:(r.querySelector('[data-rplan]')||{}).value||'',
              tipo:(r.querySelector('[data-rtype]')||{}).value||'Documento',
              descripcion:(r.querySelector('[data-ri]')||{}).value||'',
              items:(r.querySelector('[data-ri]')||{}).value||'',
              estado:(r.querySelector('[data-rstatus]')||{}).value||'Vigente',
              provenance:(r.querySelector('[data-rprov]')||{}).value||'',
              fecha:(r.querySelector('[data-rdate]')||{}).value||'',
              documentRef:(r.querySelector('[data-rattach]')||{}).value||''
            });
          });
          draft.docsRequeridos=retained;
        }
      }
      if (t === 'documentos') {
        const prevDocs = draft.docs || [];
        draft.docs = [...body.querySelectorAll('[data-doc]')].map((r, idx) => Object.assign({}, prevDocs[idx] || {}, { nombre: r.querySelector('[data-dn]').value, cat: r.querySelector('[data-dc]').value, ramo: r.querySelector('[data-dr]').value, pais: r.querySelector('[data-dpais]').value, moneda: r.querySelector('[data-dmon]').value, producto:(r.querySelector('[data-dprod]')||{}).value||'', plan:(r.querySelector('[data-dplan]')||{}).value||'', segmento: r.querySelector('[data-dseg]').value }));
      }
      if (t === 'tarifas') {
        const ramo = tarifaRamoSel[draft.id] || (draft.ramos || [])[0];
        if (ramo) {
          const tramos = [...body.querySelectorAll('[data-tftr]')].map(r => ({ hasta: +r.querySelector('[data-tf-hasta]').value || 0, tasa: +r.querySelector('[data-tf-tasa]').value || 0, min: +r.querySelector('[data-tf-min]').value || 0 }));
          const g = s => { const el = body.querySelector(s); return el ? el.value : ''; };
          draft.cotTasas = draft.cotTasas || {};
          draft.cotTasas[ramo] = {
            auto: tramos,
            recargoFraccPct: { 1: 0, 2: +g('#tf-rf2') || 0, 4: +g('#tf-rf4') || 0, 6: +g('#tf-rf6') || 0, 12: +g('#tf-rf12') || 0 },
            recargoAntiguedad: { anioLimite: +g('#tf-ra-anio') || 0, pct: +g('#tf-ra-pct') || 0 },
            gastosEmisionPct: { GT: +g('#tf-ge-gt') || 0, CO: +g('#tf-ge-co') || 0 },
            fuenteDocumentoId: g('#tf-fuente'), version: g('#tf-version'), vigencia: g('#tf-vigencia')
          };
          const chk = body.querySelector('#tf-validada');
          draft.cotTasasValidadas = draft.cotTasasValidadas || {};
          const puedeValidarAhora = tramosValidos(tramos) && !!draft.cotTasas[ramo].fuenteDocumentoId && !!draft.cotTasas[ramo].version && !!draft.cotTasas[ramo].vigencia;
          if (chk) draft.cotTasasValidadas[ramo] = chk.checked && puedeValidarAhora;
        }
      }
    }
    st.snapshotCurrent = snapshotTab;

    // Mark an actual password edit separately from a tab repaint. Clearing
    // the field cancels that pending credential; an untouched empty input in
    // a repainted tab does not erase a credential already staged by the user.
    function snapshotChangedField(event) {
      const input=event&&event.currentTarget;
      if(input&&input.matches&&input.matches('[data-ppass]'))input.dataset.credentialEdited='1';
      snapshotTab();
    }
    body.querySelectorAll('input,select,textarea').forEach(el => { el.addEventListener('change', snapshotChangedField); el.addEventListener('input', snapshotChangedField); });

    if (t === 'contactos') { const add = body.querySelector('#af-add-cont'); if (add) add.addEventListener('click', () => { snapshotTab(); draft.contactos = (draft.contactos || []).concat([{ id: 'contact_' + Date.now().toString(36), nombre: '', area: 'Comercial', email: '', tel: '', cargo: '', canal: 'Correo', principal: false }]); selectTab('contactos'); }); }
    if (t === 'plataformas') { const add = body.querySelector('#af-add-portal'); if (add) add.addEventListener('click', () => { snapshotTab(); draft.portales = (draft.portales || []).concat([{ id: 'portal_' + Date.now().toString(36), nombre: '', url: '', usuario: '', estadoAcceso: 'Sin verificar' }]); selectTab('plataformas'); }); }
    if (t === 'bancos') { const add = body.querySelector('#af-add-cta'); if (add) add.addEventListener('click', () => { snapshotTab(); draft.cuentas = (draft.cuentas || []).concat([{ id: 'account_' + Date.now().toString(36), banco: '', tipo: 'Monetaria', numero: '', moneda: draft.pais === 'GT' ? 'GTQ' : 'COP', titular: '', linkPago: '', ultimaVerificacion: '' }]); selectTab('bancos'); }); }
    if (t === 'productos') {
      body.querySelectorAll('[data-offer-ramo]').forEach(chk=>chk.addEventListener('change',()=>{snapshotTab();selectTab('productos');}));
      const addReq = body.querySelector('#af-add-req'); if (addReq) addReq.addEventListener('click', () => { snapshotTab(); draft.docsRequeridos = (draft.docsRequeridos || []).concat([{ pais:draft.pais, ramo:'', producto:'', plan:'', tipo:'Documento', descripcion:'', items:'', estado:'Vigente', provenance:'captura_plataforma', fecha:new Date().toISOString().slice(0,10), documentRef:'' }]); selectTab('productos'); });
      body.querySelectorAll('[data-rupload]').forEach(input=>input.addEventListener('change',async()=>{
        const file=input.files&&input.files[0],card=input.closest('[data-req]');if(!file||!card)return;
        const label=card.querySelector('[data-rfile-label]'),refInput=card.querySelector('[data-rattach]'),provider=Orbit.productDriveDocumentProviderP0;
        if(!provider||typeof provider.upload!=='function'){input.value='';return U.toast('La carga documental no está disponible.');}
        if(label)label.textContent='Subiendo '+file.name+'…';input.disabled=true;
        try{
          const out=await provider.upload(file,{entidad:'aseguradora',entidadId:draft.id,insurerId:draft.id,sourceModule:'aseguradoras',documentType:'requisito_emision',categoria:'Requisito de emisión',nombre:file.name,provisional:true});
          if(!out||out.ok!==true||!(out.documentRef||out.driveUrl||out.externalUrl))throw new Error('INSURER_REQUIREMENT_UPLOAD_NOT_CONFIRMED');
          if(refInput)refInput.value=out.documentRef||out.fileId||out.driveUrl||out.externalUrl||'';
          if(label)label.textContent='Adjunto: '+file.name;
          snapshotTab();U.toast('Documento cargado y vinculado al requisito.');
        }catch(error){if(label)label.textContent='No fue posible cargar el archivo.';U.toast('No fue posible guardar el documento en Drive.');}
        finally{input.disabled=false;input.value='';}
      }));
      body.querySelectorAll('[data-ropen]').forEach(btn=>btn.addEventListener('click',async()=>{const provider=Orbit.productDriveDocumentProviderP0;if(!provider||typeof provider.download!=='function')return;btn.disabled=true;try{await provider.download(btn.dataset.ropen,{entidad:'aseguradora',entidadId:draft.id,insurerId:draft.id,sourceModule:'aseguradoras'});}finally{btn.disabled=false;}}));
      const impCom = body.querySelector('#af-imp-com'); if (impCom) impCom.addEventListener('click', () => { if (!canEdit()) return; document.getElementById('asg-ficha').remove(); Orbit.importa.open('planillas-comision', { onDone: reload }); });
    }
    if (t === 'documentos') {
      const add = body.querySelector('#af-add-doc'); if (add) add.addEventListener('click', () => { snapshotTab(); draft.docs = (draft.docs || []).concat([{ id: 'doc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nombre: 'Documento.pdf', cat: 'Formulario', estado: 'Documento recibido', pais: draft.pais, moneda: draft.pais === 'GT' ? 'GTQ' : 'COP', ramo: '' }]); selectTab('documentos'); });
    }
    if (t === 'tarifas') {
      const sel = body.querySelector('#tf-ramo'); if (sel) sel.addEventListener('change', () => { snapshotTab(); tarifaRamoSel[id] = sel.value; selectTab('tarifas'); });
      const add = body.querySelector('#tf-add'); if (add) add.addEventListener('click', () => { snapshotTab(); const ramo = tarifaRamoSel[id] || (draft.ramos || [])[0]; draft.cotTasas = draft.cotTasas || {}; draft.cotTasas[ramo] = draft.cotTasas[ramo] || { auto: [] }; draft.cotTasas[ramo].auto = (draft.cotTasas[ramo].auto || []).concat([{ hasta: 0, tasa: 0, min: 0 }]); selectTab('tarifas'); });
      body.querySelectorAll('[data-tf-del]').forEach(b => b.addEventListener('click', () => { snapshotTab(); const ramo = tarifaRamoSel[id] || (draft.ramos || [])[0]; if (draft.cotTasas && draft.cotTasas[ramo]) draft.cotTasas[ramo].auto.splice(+b.dataset.tfDel, 1); selectTab('tarifas'); }));
    }
  }

  /* ===================== KPI CON DETALLE ===================== */
  function kpi(tipo) {
    const base = S().all('aseguradoras').filter(a => paisOK(a.pais));
    let title = '', rows = [];
    if (tipo === 'activas') {
      title = 'Aseguradoras activas';
      rows = base.filter(a => a.vinculada !== false).map(a => ({ a, detalle: `${U.esc(U.text(a.pais, 'País pendiente'))} · ${(a.ramos || []).length} ramos` }));
    } else if (tipo === 'contacto') {
      title = 'Con contacto principal';
      rows = base.map(a => { const c = (a.contactos || []).find(x => x.principal); return { a, detalle: c ? `👤 ${U.esc(c.nombre || c.area)}` : '⚠ Sin contacto principal — requiere asignar', falta: !c }; });
      rows.sort((x, y) => (x.falta === y.falta) ? 0 : (x.falta ? -1 : 1));
    } else if (tipo === 'acceso') {
      title = 'Con acceso disponible';
      base.forEach(a => (a.portales || []).forEach(p => rows.push({ a, detalle: `${U.esc(p.nombre || 'Plataforma')} · <span class="badge ${ACCESO_TONE[p.estadoAcceso] || 'neutral'}" style="font-size:10.5px">${U.esc(U.text(p.estadoAcceso, 'Sin registrar'))}</span> · última verificación: ${U.esc(U.text(p.ultimaVerificacion, 'sin registrar'))}` })));
      if (!rows.length) title += ' — sin plataformas registradas';
    } else if (tipo === 'docs') {
      title = 'Con documentación';
      base.forEach(a => (a.docs || []).forEach(d => rows.push({ a, detalle: `${U.esc(d.nombre || d.tipo || 'Documento')} · ${U.esc(U.text(d.tipo, 'Documento'))} · v${U.esc(U.text(d.version, '1'))} · vigencia: ${U.esc(U.text(d.vigencia, 'sin definir'))} · ${U.esc(U.text(d.estado, 'pendiente'))}` })));
    } else if (tipo === 'pend') {
      title = 'Requieren actualización';
      base.forEach(a => (a.portales || []).filter(p => p.estadoAcceso === 'Requiere actualización').forEach(p => rows.push({ a, detalle: `${U.esc(p.nombre || 'Plataforma')} · acción recomendada: reverificar acceso y actualizar credencial` })));
    }
    let back = document.getElementById('asg-kpi'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'asg-kpi'; back.className = 'drawer-back open'; back.style.display = 'grid'; back.style.placeItems = 'center';
    back.innerHTML = `<div class="card" style="width:min(640px,94vw);max-height:86vh;overflow:auto;padding:20px 22px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b style="font-size:16px">${title}</b><button class="btn ghost sm" data-close>✕</button></div>
      <div class="muted" style="font-size:12px;margin-bottom:12px">${rows.length} registro(s) · país: ${Orbit.pais && Orbit.pais !== 'TODOS' ? Orbit.pais : 'todos'}</div>
      <div style="display:grid;gap:8px">${rows.length ? rows.map(r => `<div class="card pad" style="cursor:pointer" data-goto="${r.a.id}"><b>${U.esc(r.a.nombre)}</b><div class="muted" style="font-size:12px;margin-top:3px">${r.detalle}</div></div>`).join('') : '<div class="muted" style="padding:16px;text-align:center">Sin registros para este filtro.</div>'}</div>
    </div>`;
    document.body.appendChild(back);
    back.addEventListener('click', e => { if (e.target === back || e.target.closest('[data-close]')) back.remove(); });
    back.querySelectorAll('[data-goto]').forEach(el => el.addEventListener('click', () => { back.remove(); ficha(el.dataset.goto); }));
  }

  return {
    render, ficha, kpi,
    __ownerKnowledgeV20260717: true,
    __tenantOrderV20260717: true,
    __consumerGatesSeparatedV20260717: true,
    __r102LogoAssetResolver: { resolveLogoAsset, hydrateLogoAssets },
    _fuentes: { SOURCE_TYPES, SOURCE_STATES, DIMENSION_KEYS, normalizarFuente, evaluarFuente, resumenFuentes, resumenGrupos, knowledgeSources, knowledgeProductsFor, tenantProductDomains, sourceDimensions, sourceCombinationKey, groupLabel, legacyType }
  };
})();
