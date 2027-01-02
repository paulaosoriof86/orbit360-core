/* ============================================================
   Gravicentra Insurance · Google Drive document provider P0
   B2 R84 · tenant-persistent backend authority
   - Routine users never authorize/select a Google account.
   - Drive refresh token lives only in backend Secret Manager.
   - Gravicentra role/scope authorizes each document operation.
   - Preview writes remain isolated to synthetic B2 folders.
   ============================================================ */
(function () {
  'use strict';
  window.Orbit = window.Orbit || {};

  const runtime = () => Orbit.productRuntimeBrowserProvidersP0;
  const tenantId = () => String((window.__ORBIT360_PRODUCT_PUBLIC_CONFIG__ || {}).tenantHint || '').trim();
  const activeRole = () => {
    try { return Orbit.session && Orbit.session.rol ? String(Orbit.session.rol() || '').trim() : ''; }
    catch (_) { return ''; }
  };
  const isPreview = () => /--/.test(String(location.hostname || ''));
  const stagedByRef = new Map();
  const state = {
    probed: false,
    probing: null,
    bootstrapping: null,
    lastProbeAt: 0,
    status: { available: false, configured: false, backendPersistent: true, status: 'checking', message: 'Verificando repositorio documental.' }
  };

  function call(name, data, region) {
    const r = runtime();
    if (!r || typeof r.callFunction !== 'function') return Promise.reject(new Error('PRODUCT_RUNTIME_CALLABLE_UNAVAILABLE'));
    return r.callFunction(name, data, region);
  }
  function callableNames() {
    return isPreview()
      ? { status: 'orbit360DocumentDriveStatusPreview', upload: 'orbit360DocumentDriveUploadPreview', listFolder: 'orbit360DocumentDriveListFolderPreview', readDossier: 'orbit360DocumentDriveReadDossierPreview', read: 'orbit360DocumentDriveReadPreview', download: 'orbit360DocumentDriveDownloadPreview', finalize: 'orbit360DocumentDriveFinalizePreview', quarantine: 'orbit360DocumentDriveQuarantinePreview', bootstrap: 'orbit360DocumentDriveBootstrapPreview', region: 'us-east1' }
      : { status: 'orbit360DocumentDriveStatus', upload: 'orbit360DocumentDriveUpload', listFolder: 'orbit360DocumentDriveListFolder', readDossier: 'orbit360DocumentDriveReadDossier', read: 'orbit360DocumentDriveRead', download: 'orbit360DocumentDriveDownload', finalize: 'orbit360DocumentDriveFinalize', quarantine: 'orbit360DocumentDriveQuarantine', bootstrap: 'orbit360DocumentDriveBootstrap', region: 'us-central1' };
  }
  function requestBase(extra) {
    return {
      tenantId: tenantId(),
      activeRole: activeRole(),
      entidad: String(extra && extra.entidad || 'cliente'),
      entidadId: String(extra && extra.entidadId || ''),
      clienteId: String(extra && (extra.clienteId || extra.clientId) || ''),
      polizaId: String(extra && (extra.polizaId || extra.policyId) || ''),
      receiptId: String(extra && (extra.receiptId || extra.reciboId) || ''),
      sourceModule: String(extra && extra.sourceModule || ''),
      documentType: String(extra && extra.documentType || ''),
      categoria: String(extra && extra.categoria || ''),
      nombre: String(extra && extra.nombre || '')
    };
  }
  function toBase64(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('DOCUMENT_FILE_REQUIRED'));
      if (file.size > 15 * 1024 * 1024) return reject(new Error('DOCUMENT_FILE_TOO_LARGE'));
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('DOCUMENT_FILE_READ_FAILED'));
      reader.onload = () => {
        const value = String(reader.result || '');
        const comma = value.indexOf(',');
        resolve(comma >= 0 ? value.slice(comma + 1) : value);
      };
      reader.readAsDataURL(file);
    });
  }
  function bytesFromBase64(base64, mimeType) {
    const raw = atob(String(base64 || ''));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type: String(mimeType || 'application/octet-stream') });
  }
  function driveFileId(ref) {
    const raw = typeof ref === 'object' && ref ? ref : { documentRef: ref };
    const direct = String(raw.documentRef || raw.fileId || raw.archivoRef || '').trim();
    if (/^[A-Za-z0-9_-]{20,}$/.test(direct)) return direct;
    const url = String(raw.driveUrl || raw.externalUrl || raw.url || '').trim();
    const m = url.match(/\/d\/([A-Za-z0-9_-]{20,})/) || url.match(/[?&]id=([A-Za-z0-9_-]{20,})/);
    return m ? m[1] : '';
  }
  function probe(force) {
    if (state.probing && !force) return state.probing;
    if (state.probed && !force) return Promise.resolve(state.status);
    const names = callableNames();
    state.lastProbeAt = Date.now();
    state.probing = call(names.status, { tenantId: tenantId(), activeRole: activeRole() }, names.region)
      .then(out => {
        state.probed = true;
        state.status = Object.assign({ available: false, configured: false, backendPersistent: true, status: 'no_disponible' }, out || {});
        if (state.status.bootstrapRequired === true && state.status.bootstrapClientId) setTimeout(() => loadGoogleIdentity().catch(() => {}), 0);
        return state.status;
      })
      .catch(error => {
        state.status = { available: false, configured: false, backendPersistent: true, status: 'no_disponible', message: 'No fue posible verificar el repositorio documental.', code: String(error && (error.code || error.message) || '') };
        return state.status;
      })
      .finally(() => { state.probing = null; });
    return state.probing;
  }
  function connect() { return probe(true); }

  let gisPromise = null;
  function loadGoogleIdentity() {
    if (window.google && google.accounts && google.accounts.oauth2 && typeof google.accounts.oauth2.initCodeClient === 'function') return Promise.resolve(window.google);
    if (gisPromise) return gisPromise;
    gisPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-orbit-google-identity]');
      const ready = () => {
        if (window.google && google.accounts && google.accounts.oauth2 && typeof google.accounts.oauth2.initCodeClient === 'function') resolve(window.google);
        else reject(new Error('DRIVE_BOOTSTRAP_GIS_UNAVAILABLE'));
      };
      if (existing) {
        existing.addEventListener('load', ready, { once: true });
        existing.addEventListener('error', () => reject(new Error('DRIVE_BOOTSTRAP_GIS_LOAD_FAILED')), { once: true });
        if (window.google && google.accounts && google.accounts.oauth2) ready();
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.dataset.orbitGoogleIdentity = '1';
      script.onload = ready;
      script.onerror = () => reject(new Error('DRIVE_BOOTSTRAP_GIS_LOAD_FAILED'));
      document.head.appendChild(script);
    }).catch(error => { gisPromise = null; throw error; });
    return gisPromise;
  }

  async function bootstrap() {
    if (state.bootstrapping) return state.bootstrapping;
    state.bootstrapping = (async () => {
      const status = state.status && state.status.bootstrapRequired === true ? state.status : await probe(true);
      const clientId = String(status && status.bootstrapClientId || '').trim();
      if (!clientId) return { ok: false, status: 'bootstrap_client_unavailable', message: 'No está disponible la configuración segura de Google Drive.' };
      const g = await loadGoogleIdentity();
      const names = callableNames();
      return new Promise(resolve => {
        let settled = false;
        const done = value => { if (!settled) { settled = true; resolve(value); } };
        const client = g.accounts.oauth2.initCodeClient({
          client_id: clientId,
          scope: 'https://www.googleapis.com/auth/drive',
          include_granted_scopes: true,
          ux_mode: 'popup',
          select_account: true,
          callback: async response => {
            if (!response || response.error || !response.code) {
              done({ ok: false, status: 'bootstrap_google_denied', message: 'Google no completó la autorización de Drive.', code: String(response && (response.error || response.error_description) || '') });
              return;
            }
            try {
              const out = await call(names.bootstrap, {
                tenantId: tenantId(),
                activeRole: activeRole(),
                authorizationCode: String(response.code),
                redirectUri: location.origin
              }, names.region);
              state.probed = false;
              await probe(true);
              done(Object.assign({ ok: true }, out || {}));
            } catch (error) {
              done({ ok: false, status: 'bootstrap_failed', message: 'No fue posible configurar Drive de forma persistente.', code: String(error && (error.code || error.message) || '') });
            }
          },
          error_callback: error => done({ ok: false, status: 'bootstrap_popup_failed', message: 'No fue posible abrir la autorización segura de Google Drive.', code: String(error && (error.type || error.message) || '') })
        });
        client.requestCode();
      });
    })().catch(error => ({ ok: false, status: 'bootstrap_failed', message: 'No fue posible configurar Drive de forma persistente.', code: String(error && (error.code || error.message) || '') }))
      .finally(() => { state.bootstrapping = null; });
    return state.bootstrapping;
  }

  async function upload(file, extra) {
    const names = callableNames();
    let base64;
    try { base64 = await toBase64(file); }
    catch (error) { return { ok: false, status: /TOO_LARGE/.test(String(error && error.message)) ? 'archivo_demasiado_grande' : 'lectura_fallida', message: /TOO_LARGE/.test(String(error && error.message)) ? 'El archivo supera el límite de 15 MB.' : 'No fue posible leer el archivo.' }; }
    const autoStage = !!(extra && String(extra.sourceModule || '').toLowerCase() === 'cobros');
    const payload = Object.assign(requestBase(extra), { name: file.name || (extra && extra.nombre) || 'Documento', mimeType: file.type || 'application/octet-stream', size: file.size || 0, base64, provisional: !!(extra && extra.provisional) || autoStage });
    try {
      const out = await call(names.upload, payload, names.region);
      if (!out || out.ok !== true || !(out.documentRef || out.driveUrl || out.externalUrl)) return Object.assign({ ok: false, status: 'sin_readback', message: 'Drive no confirmó el documento.' }, out || {});
      const ref = driveFileId(out);
      if (ref && out.provisional === true) stagedByRef.set(ref, Object.assign({}, extra || {}, { clientFolderId: out.clientFolderId || '', stagingFolderId: out.stagingFolderId || out.folderId || '', documentRef: ref }));
      return out;
    } catch (error) {
      const raw = String(error && (error.code || error.message) || '');
      // A signed upload error is not proof of a Drive billing, role, or file failure.
      // Ask the existing backend for its current tenant state before reporting why.
      const current = await probe(true);
      if (current && current.status === 'tenant_setup_required') {
        return { ok: false, status: 'tenant_setup_required', action: 'configurar_drive',
          message: 'Drive de A&S todavía no tiene la conexión administrativa. Dirección debe abrir Clientes 360 → Documentos → Configurar Drive y autorizar la cuenta con acceso a la carpeta Clientes. El archivo no se guardó.', code: raw };
      }
      if (current && current.status === 'tenant_connection_invalid') {
        return { ok: false, status: 'tenant_connection_invalid', action: 'reconectar_drive',
          message: 'La conexión administrativa de Drive necesita revisión por Dirección. El archivo no se guardó.', code: raw };
      }
      if (/permission-denied/i.test(raw)) return { ok: false, status: 'sin_permiso', message: 'No se autorizó guardar este soporte en el expediente. Revisa los permisos de la gestión y de la carpeta Drive; el archivo no se guardó.', code: raw };
      if (/not-found/i.test(raw)) return { ok: false, status: 'sin_referencia', message: 'No se encontró el expediente o la carpeta de destino en Drive. El archivo no se guardó.', code: raw };
      return { ok: false, status: 'no_disponible', message: 'Drive no confirmó el guardado del soporte. No se aplicó ningún cambio al documento; verifica la conexión e inténtalo nuevamente.', code: raw };
    }
  }
  async function listFolder(extra) {
    const names=callableNames();
    try{
      const out=await call(names.listFolder,Object.assign(requestBase(extra),{folderId:String(extra&&extra.folderId||'')}),names.region);
      return Object.assign({ok:false,status:'no_disponible',items:[]},out||{});
    }catch(error){return{ok:false,status:'no_disponible',items:[],message:'No fue posible consultar la carpeta de Drive.',code:String(error&&(error.code||error.message)||'')};}
  }
  async function resolveDossier(ref,extra) {
    const id=driveFileId(ref);if(!id)return{ok:false,status:'sin_referencia',message:'Documento sin referencia Drive.'};
    const names=callableNames();
    try{
      const out=await call(names.readDossier,Object.assign(requestBase(extra),{documentRef:id}),names.region);
      if(!out||out.ok!==true||!out.base64)return Object.assign({ok:false,status:'sin_readback'},out||{});
      const blob=bytesFromBase64(out.base64,out.mimeType),blobUrl=URL.createObjectURL(blob);
      return Object.assign({},out,{ok:true,status:'disponible',previewUrl:out.previewAvailable===true?blobUrl:'',downloadUrl:blobUrl,downloadAvailable:true,backendPersistent:true});
    }catch(error){return{ok:false,status:'no_disponible',message:'No fue posible abrir el documento del expediente.',code:String(error&&(error.code||error.message)||'')};}
  }
  async function resolve(ref, extra) {
    const id = driveFileId(ref);
    if (!id) return { ok: false, status: 'sin_referencia', message: 'Documento sin referencia Drive.', downloadAvailable: false };
    const names = callableNames();
    try {
      const out = await call(names.read, Object.assign(requestBase(extra), { documentRef: id }), names.region);
      if (!out || out.ok !== true || !out.base64) return Object.assign({ ok: false, status: 'sin_readback', downloadAvailable: false }, out || {});
      const blob = bytesFromBase64(out.base64, out.mimeType);
      const blobUrl = URL.createObjectURL(blob);
      return Object.assign({}, out, { ok: true, status: 'disponible', previewUrl: out.previewAvailable === true ? blobUrl : '', downloadAvailable: true, backendPersistent: true });
    } catch (error) {
      return { ok: false, status: 'no_disponible', message: 'No fue posible abrir el documento.', downloadAvailable: false, code: String(error && (error.code || error.message) || '') };
    }
  }
  // Bytes de un documento autorizado, para adjuntarlo sin descargarlo al equipo.
  async function content(ref, extra) {
    const id = driveFileId(ref), names = callableNames(); if (!id) throw new Error('Documento sin referencia Drive.');
    const out = await call(names.download, Object.assign(requestBase(extra), { documentRef: id }), names.region);
    if (!out || out.ok !== true || !out.base64) throw new Error('No fue posible leer el documento.');
    return { nombre: String(out.nombre || 'documento'), tipo: String(out.mimeType || ''), base64: out.base64 };
  }
  async function download(ref, extra) {
    const id = driveFileId(ref);
    if (!id) return { ok: false, status: 'sin_referencia', message: 'Documento sin referencia Drive.' };
    const names = callableNames();
    try {
      const out = await call(names.download, Object.assign(requestBase(extra), { documentRef: id }), names.region);
      if (!out || out.ok !== true || !out.base64) return Object.assign({ ok: false, status: 'sin_readback' }, out || {});
      const blob = bytesFromBase64(out.base64, out.mimeType);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = String(out.nombre || 'documento'); a.style.display = 'none';
      document.body.appendChild(a); a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} try { a.remove(); } catch (_) {} }, 2000);
      return { ok: true, status: 'descargado', downloaded: true, fileName: a.download, mimeType: out.mimeType || blob.type || '', backendPersistent: true };
    } catch (error) {
      return { ok: false, status: 'no_disponible', message: 'No fue posible descargar el documento.', code: String(error && (error.code || error.message) || '') };
    }
  }

  function lifecycleExtra(ref, extra) {
    const id = driveFileId(ref), staged = id ? stagedByRef.get(id) : null;
    return Object.assign({}, staged || {}, extra || {});
  }
  async function finalize(ref, extra) {
    const id = driveFileId(ref);
    if (!id) return { ok: false, status: 'sin_referencia' };
    const ctx = lifecycleExtra(id, extra), names = callableNames();
    try {
      const out = await call(names.finalize, Object.assign(requestBase(ctx), { documentRef: id, clientFolderId: String(ctx.clientFolderId || ''), stagingFolderId: String(ctx.stagingFolderId || '') }), names.region);
      if (out && out.ok === true) stagedByRef.delete(id);
      return out;
    } catch (error) {
      return { ok: false, status: 'finalize_failed', code: String(error && (error.code || error.message) || '') };
    }
  }
  async function quarantine(ref, extra) {
    const id = driveFileId(ref);
    if (!id) return { ok: true, status: 'nothing_to_quarantine' };
    const ctx = lifecycleExtra(id, extra), names = callableNames();
    try {
      const out = await call(names.quarantine, Object.assign(requestBase(ctx), { documentRef: id, clientFolderId: String(ctx.clientFolderId || ''), stagingFolderId: String(ctx.stagingFolderId || '') }), names.region);
      if (out && out.ok === true) stagedByRef.delete(id);
      return out;
    } catch (error) {
      return { ok: false, status: 'quarantine_failed', code: String(error && (error.code || error.message) || '') };
    }
  }
  function pendingDocument(ref) {
    const id=driveFileId(ref); return id && stagedByRef.has(id) ? Object.assign({}, stagedByRef.get(id)) : null;
  }

  const provider = {
    resolve, resolveDossier, listFolder, download, upload, finalize, quarantine, pendingDocument, connect, bootstrap,
    uploadStatus: () => {
      const stale = Date.now() - state.lastProbeAt > 30000;
      if (!state.probing && (!state.probed || stale)) setTimeout(() => probe(true), 0);
      return Object.assign({}, state.status);
    },
    probe,
    status: () => Object.assign({}, state.status),
    repository: 'Google Drive',
    oauthDelegated: false,
    backendPersistent: true,
    tokenPersistence: 'backend_secret_manager',
    maxBytes: 15 * 1024 * 1024,
    previewIsolated: isPreview()
  };
  function register() {
    if (!Orbit.secureResources || typeof Orbit.secureResources.registerDocumentProvider !== 'function') return false;
    Orbit.secureResources.registerDocumentProvider(provider);
    setTimeout(() => probe(false), 0);
    return true;
  }
  if (!register()) {
    let attempts = 0;
    const timer = setInterval(() => { attempts += 1; if (register() || attempts > 80) clearInterval(timer); }, 100);
  }
  document.addEventListener('orbit:active-role-changed', () => { state.probed = false; probe(true); });

  // The callable outcome must be reconciled if owner, tenant or assigned scope changes
  // during an asynchronous Office operation; a successful server write may already exist.
  function officeContextCurrent(user,uid,role,tenant,country){
    return !!uid&&!!role&&!!tenant&&Orbit.auth?.productUser===user&&user.uid===uid&&
      user.productReadOnly===true&&role===activeRole()&&tenant===tenantId()&&user.tenantId===tenant&&
      Array.isArray(user.roles)&&user.roles.includes(role)&&
      Array.isArray(user.countries)&&user.countries.includes(country);
  }

  async function reviewBoundSource(reference,expected){
    const denied={ok:false,writeAllowed:false}, user=Orbit.auth&&Orbit.auth.productUser;
    const role=activeRole(),uid=user&&user.uid, tenant=tenantId(), country=reference?.pais;
    if(!uid||!role||!tenant||user.productReadOnly!==true||!reference||!expected||
       (expected.prepare!==true&&(!Array.isArray(expected.docs)||!expected.revision))||!Array.isArray(user.roles)||!user.roles.includes(role)||
       tenant!==user.tenantId||tenant!==reference.tenantId||!Array.isArray(user.countries)||
       !user.countries.includes(reference.pais)||!reference.aseguradoraId||!reference.documentId||
       !/^[a-f0-9]{64}$/.test(reference.sourceHash)||!/^[A-Za-z0-9_-]{20,}$/.test(reference.fileRef))return denied;
    const names=callableNames();
    const payload=requestBase({entidad:'aseguradora',entidadId:reference.aseguradoraId,sourceModule:'oficina'});
    // No top-level documentRef. A legacy endpoint cannot fall back to returning file bytes.
    payload.officeSourceReview={reference,expected:expected.prepare===true?{prepare:true}:{revision:expected.revision,docs:expected.docs}};
    try{
      const out=await call(names.read,payload,names.region);
      if(!officeContextCurrent(user,uid,role,tenant,country)||
         !out||out.ok!==true||out.code!=='BOUND_FILE_REVIEW_ONLY'||out.persistent!==false||
         out.writeAllowed!==false||out.base64)return denied;
      if(expected.prepare===true){
        if(!/^[a-f0-9]{64}$/.test(out.fingerprint)||!/^\d+\.\d{9}$/.test(out.revision))return denied;
        return {ok:true,writeAllowed:false,persistent:false,revision:out.revision,fingerprint:out.fingerprint,uid,role,reference:{...reference},parserStatus:out.parserStatus||null};
      }
      return {ok:true,writeAllowed:false,persistent:false};
    }catch(_){return denied;}
  }
  // P09b receives only a scoped adapter to the original authenticated Read
  // callable, never an endpoint or alternate transport.
  function officeParserBridge(proposal){
    const user=Orbit.auth?.productUser,ref=proposal?.reference,role=activeRole();
    const uid=user?.uid,tenant=tenantId(),country=ref?.pais;
    const live=()=>!!(proposal?.ok&&ref&&proposal.reference===ref&&proposal.uid===uid&&proposal.role===role&&
      ref.tenantId===tenant&&ref.pais===country&&officeContextCurrent(user,uid,role,tenant,country));
    const validStatus=()=>live()&&proposal.parserStatus?.connected===true&&proposal.parserStatus.version==='gi-office-p04-p07b-bound-20261225.1'&&proposal.parserStatus.deterministic===true&&proposal.parserStatus.externalAi===false;
    return Object.freeze({
      async status(){return validStatus()?proposal.parserStatus:{connected:false,status:'backend_required',tasks:[]};},
      async execute(task,read){
        const exact=['tenantId','pais','aseguradoraId','documentId','sourceHash','fileRef'];
        if(!validStatus()||!proposal.parserStatus.tasks?.includes(task)||exact.some(k=>read[k]!==ref[k])||read.reviewFingerprint!==proposal.fingerprint||read.reviewRevision!==proposal.revision)throw Error('EXTRACTION_SCOPE');
        const names=callableNames(),payload=requestBase({entidad:'aseguradora',entidadId:ref.aseguradoraId,sourceModule:'oficina'});
        payload.officeSourceReview={reference:ref,expected:{prepare:true},extraction:{task,reviewFingerprint:proposal.fingerprint,reviewRevision:proposal.revision}};
        const out=await call(names.read,payload,names.region);
        if(!live()||out?.ok!==true||out.code!=='BOUND_DOCUMENT_MANIFEST_ONLY'||out.persistent!==false||out.writeAllowed!==false||out.base64||!out.manifest||
           exact.some(k=>out.manifest[k]!==ref[k]))throw Error('EXTRACTION_SCOPE');
        return out.manifest;
      }
    });
  }
  async function confirmBoundSource(proposal,decision){
    const user=Orbit.auth&&Orbit.auth.productUser, ref=proposal?.reference;
    const denied={ok:false,writeAllowed:false};
    const uid=user?.uid,role=activeRole(),tenant=tenantId(),country=ref?.pais;
    if(!proposal?.ok||!ref||!officeContextCurrent(user,uid,role,tenant,country)||
       proposal.uid!==uid||proposal.role!==role||tenant!==ref.tenantId||
       !proposal.revision||!proposal.fingerprint||decision?.fingerprint!==proposal.fingerprint||decision?.revision!==proposal.revision||decision.confirmed!==true||
       !decision.reason?.trim()||!/^[a-zA-Z0-9_-]{16,100}$/.test(decision.requestId||''))return denied;
    const names=callableNames();
    const payload=requestBase({entidad:'aseguradora',entidadId:ref.aseguradoraId,sourceModule:'oficina'});
    payload.officeSourceReview={reference:ref,expected:{revision:proposal.revision,revisionOnly:true},
      confirmation:{uid,fingerprint:proposal.fingerprint,revision:proposal.revision,requestId:decision.requestId,
        confirmed:true,reason:decision.reason}};
    const unknown={...denied,code:'RECONCILE_BEFORE_RETRY',requestId:decision.requestId};
    try{
      const out=await call(names.finalize,payload,names.region);
      if(out?.ok!==true||out.code!=='BOUND_SOURCE_CONFIRMED'||out.requestId!==decision.requestId||
         out.persistent!==true||out.canonicalReadback!==true||
         !officeContextCurrent(user,uid,role,tenant,country))return unknown;
      return {ok:true,requestId:out.requestId,persistent:true,canonicalReadback:true,writeAllowed:false};
    }catch(_){return unknown;}
  }
  Orbit.productDriveDocumentProviderP0 = Object.freeze({
    confirmBoundSource,
    reviewBoundSource,officeParserBridge,
    VERSION: 'b3-004-r10-20260930.3-payment-staged-lifecycle',
    connect, bootstrap, probe, upload, finalize, quarantine, pendingDocument, resolve, resolveDossier, listFolder, download, content,
    status: () => Object.assign({}, state.status),
    previewIsolated: isPreview(),
    oauthDelegated: false,
    backendPersistent: true,
    tokenPersistence: 'backend_secret_manager',
    repository: 'Google Drive'
  });
})();
