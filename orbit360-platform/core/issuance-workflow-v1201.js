/* ============================================================
   Orbit 360 · Solicitud de emisión / propuesta aceptada v1.201
   ------------------------------------------------------------
   La solicitud vive como gestión tipada dentro de Orbit Ops.
   No crea una Póliza hasta recibir número real de aseguradora.
   No crea módulos paralelos ni reemplaza Orbit.store.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.issuance = (function () {
  const S = () => Orbit.store;
  const A = () => Orbit.access;
  const P = () => Orbit.policyReceipts;
  const MANAGE_ROLES = new Set(['Dirección','SuperAdmin','AdminTenant','Admin','Operativo']);
  const ACTIVE_STAGES = new Set(['PROPUESTA_ACEPTADA','PENDIENTE_DOCUMENTOS','PENDIENTE_INSPECCION','PENDIENTE_EMISION']);
  const TRANSITIONS = {
    PROPUESTA_ACEPTADA: ['PENDIENTE_DOCUMENTOS','PENDIENTE_INSPECCION','PENDIENTE_EMISION','CANCELADA','RECHAZADA'],
    PENDIENTE_DOCUMENTOS: ['PENDIENTE_INSPECCION','PENDIENTE_EMISION','CANCELADA','RECHAZADA'],
    PENDIENTE_INSPECCION: ['PENDIENTE_DOCUMENTOS','PENDIENTE_EMISION','CANCELADA','RECHAZADA'],
    PENDIENTE_EMISION: ['EMITIDA','CANCELADA','RECHAZADA'],
    EMITIDA: [], CANCELADA: [], RECHAZADA: []
  };

  function clean(v) { return String(v == null ? '' : v).trim(); }
  function norm(v) {
    return clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  }
  function now() { return new Date().toISOString(); }
  function today() { return (Orbit.ui && Orbit.ui.today) ? Orbit.ui.today() : now().slice(0, 10); }
  function clone(v) { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return Object.assign({}, v || {}); } }
  function tenantId() { return A() && A().tenantId ? A().tenantId() : ''; }
  function actor() { return A() && A().actorUser ? A().actorUser() : { nombre: 'Usuario', rolActivo: activeRole(), asesorId: '' }; }
  function activeRole() { return A() && A().activeRole ? A().activeRole() : 'Sin rol'; }
  function canManage() {
    const advisor = A() && A().actorAdvisor ? A().actorAdvisor() : {};
    const extras = [].concat(advisor.permisosExtra || advisor.extras || []);
    const restrictions = [].concat(advisor.restricciones || []);
    if (restrictions.includes('emisiones') || restrictions.includes('polizas')) return false;
    return MANAGE_ROLES.has(activeRole()) || extras.includes('emisiones_gestionar');
  }
  function operationId(prefix) { return (prefix || 'emi') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }
  function explicitPaymentValue(input, key, fallback) {
    return clean(Object.prototype.hasOwnProperty.call(input || {}, key) ? input[key] : fallback);
  }
  function documentedTerms(input, fallback, count, renewal) {
    const out = {}, chargeKeys = ['cargoNoGravadoMonto','cargoNoGravadoConcepto','cargoNoGravadoDocumentRef'];
    const hasInputCharge = chargeKeys.some(key => Object.prototype.hasOwnProperty.call(input || {}, key));
    const hasFallbackCharge = chargeKeys.some(key => Object.prototype.hasOwnProperty.call(fallback || {}, key));
    if (renewal && Number(fallback && fallback.cargoNoGravadoMonto) > 0 && !hasInputCharge) throw new RangeError('cargo_no_gravado_documento_renovacion_requerido');
    if (hasInputCharge || !renewal && hasFallbackCharge) Object.assign(out, Orbit.primas.cargoNoGravado(hasInputCharge ? input : fallback));
    if (Object.prototype.hasOwnProperty.call(input || {}, 'vencimientosDocumentados')) {
      out.vencimientosDocumentados = Orbit.primas.calendarioDocumentado(input.vencimientosDocumentados, count);
    } else if (!renewal && fallback && Object.prototype.hasOwnProperty.call(fallback, 'vencimientosDocumentados')) {
      out.vencimientosDocumentados = Orbit.primas.calendarioDocumentado(fallback.vencimientosDocumentados, count);
    } else if (renewal && fallback && Array.isArray(fallback.vencimientosDocumentados) && fallback.vencimientosDocumentados.length) {
      throw new RangeError('calendario_documentado_renovacion_requerido');
    }
    return out;
  }
  async function ensureAuthoritativeCollections(names, timeoutMs) {
    const store = S(), wanted = [...new Set([].concat(names || []).map(clean).filter(Boolean))];
    if (!wanted.length || !store || typeof store._productStatus !== 'function') return { ok: true, bypass: true };
    const initial = store._productStatus() || {};
    if (initial.fullHydrationDeferred !== true) return { ok: true, bypass: true };
    // A direct issuance or renewal is an explicit user action. The previous
    // implementation waited for optional read snapshots but never requested
    // them; deep links and modules whose route prefetch omits 'gestiones'
    // could therefore time out even when the actor had valid write rights.
    if (typeof store._ensureCollections !== 'function')
      return { ok: false, errors: ['datos_autoritativos_solicitud_no_disponible'] };
    try {
      const started = store._ensureCollections(wanted);
      if (!Array.isArray(started) || wanted.some(name => !started.includes(name)))
        return { ok: false, errors: ['datos_autoritativos_solicitud_incompleta'] };
    } catch (_) {
      return { ok: false, errors: ['datos_autoritativos_solicitud_fallida'] };
    }
    const inspect = () => {
      const st = store._productStatus() || {}, confirmed = [].concat(st.serverConfirmedCollections || []);
      const denied = [].concat(st.deniedCollections || []), errors = st.snapshotErrors || {};
      const failed = wanted.filter(name => denied.includes(name) || !!errors[name]);
      const missing = wanted.filter(name => !confirmed.includes(name) && !failed.includes(name));
      return { ok: failed.length === 0 && missing.length === 0, failed, missing, status: st };
    };
    let current = inspect();
    if (current.failed.length) return { ok: false, errors: ['datos_autoritativos_no_disponibles'], failed: current.failed, missing: current.missing };
    if (current.ok) return { ok: true, waited: false };
    const limit = Math.max(1000, Number(timeoutMs) || 20000);
    return await new Promise(resolve => {
      let settled = false, off = null, timer = null, poll = null;
      const done = value => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (poll) clearInterval(poll);
        try { if (typeof off === 'function') off(); } catch (e) {}
        resolve(value);
      };
      const check = () => {
        const next = inspect();
        if (next.failed.length) return done({ ok: false, errors: ['datos_autoritativos_no_disponibles'], failed: next.failed, missing: next.missing });
        if (next.ok) return done({ ok: true, waited: true });
      };
      try { if (typeof store.on === 'function') off = store.on('*', check); } catch (e) {}
      poll = setInterval(check, 125);
      timer = setTimeout(() => {
        const last = inspect();
        done({ ok: false, errors: ['datos_autoritativos_en_carga_timeout'], failed: last.failed, missing: last.missing });
      }, limit);
      check();
    });
  }
  function currencyFor(country) {
    if (A() && A().currencyFor) return A().currencyFor(country);
    const p = (Orbit.PAISES || []).find(x => x.id === country);
    return p && p.moneda || '';
  }
  function stageLabel(stage) {
    return ({
      PROPUESTA_ACEPTADA: 'Propuesta aceptada', PENDIENTE_DOCUMENTOS: 'Pendiente de documentos',
      PENDIENTE_INSPECCION: 'Pendiente de inspección', PENDIENTE_EMISION: 'Pendiente de emisión',
      EMITIDA: 'Emitida', RECHAZADA: 'Rechazada', CANCELADA: 'Cancelada'
    })[stage] || stage;
  }
  function opsState(stage) {
    if (stage === 'EMITIDA') return 'Resuelta';
    if (stage === 'RECHAZADA' || stage === 'CANCELADA') return 'Resuelta';
    return stage === 'PROPUESTA_ACEPTADA' ? 'Pendiente' : 'En proceso';
  }
  function requestKey(input) {
    const offer = input.acceptedOffer || {};
    return [
      clean(input.tenantId || tenantId()), clean(input.sourcePolicyId || 'NUEVA'), clean(input.clienteId),
      clean(input.aseguradoraId || offer.aseguradoraId), norm(input.ramo || offer.ramo),
      norm(input.producto || offer.producto), norm(offer.sourceRef || offer.documentRef || offer.quoteId || offer.nombre || '')
    ].join('|');
  }
  function activeRequests() {
    return (S().all('gestiones') || []).filter(g => g && g.workflowType === 'issuance_request' && ACTIVE_STAGES.has(g.emissionStage));
  }
  function existingByKey(key) { return activeRequests().find(g => g.requestKey === key) || null; }

  function validateRequest(input) {
    input = input || {};
    const offer = input.acceptedOffer || {};
    const errors = [], warnings = [];
    const client = clean(input.clienteId) ? S().get('clientes', input.clienteId) : null;
    const sourcePolicy = clean(input.sourcePolicyId) ? S().get('polizas', input.sourcePolicyId) : null;
    const insurerId = clean(input.aseguradoraId || offer.aseguradoraId);
    const insurer = insurerId ? S().get('aseguradoras', insurerId) : null;
    const country = clean(input.pais || offer.pais || (client && client.pais));
    const currency = clean(input.moneda || offer.moneda || currencyFor(country));
    if (!clean(input.tenantId || tenantId())) errors.push('tenant_requerido');
    if (!client) errors.push('cliente_requerido');
    if (!insurer) errors.push('aseguradora_requerida');
    if (!country) errors.push('pais_requerido');
    if (!currency) errors.push('moneda_requerida');
    if (client && client.pais && country && client.pais !== country) errors.push('pais_no_coincide_cliente');
    if (currencyFor(country) && currency !== currencyFor(country)) errors.push('moneda_no_coincide_pais');
    if (!clean(input.ramo || offer.ramo || (sourcePolicy && sourcePolicy.ramo))) errors.push('ramo_requerido');
    if (!clean(input.producto || offer.producto || (sourcePolicy && (sourcePolicy.producto || sourcePolicy.subramo)))) errors.push('producto_requerido');
    if (!input.acceptedConfirmed) errors.push('aceptacion_cliente_requerida');
    if (!(+(offer.primaNeta || input.primaNeta) > 0)) errors.push('prima_neta_aceptada_requerida');
    if (!(+(offer.primaTotal || offer.total || input.primaTotal) > 0)) errors.push('prima_total_aceptada_requerida');
    if (sourcePolicy && sourcePolicy.clienteId !== input.clienteId) errors.push('poliza_origen_no_coincide_cliente');
    if (!clean(offer.sourceRef || offer.documentRef || offer.quoteId)) warnings.push('fuente_oferta_requiere_validacion');
    if (!clean(offer.documentRef)) warnings.push('documento_cotizacion_pendiente');
    return { ok: !errors.length, errors, warnings, client, sourcePolicy, insurer, insurerId, country, currency };
  }

  async function createRequest(input, options) {
    input = input || {}; options = options || {};
    if (!canManage()) return { ok: false, errors: ['permiso_emision_denegado'] };
    const hydration = await ensureAuthoritativeCollections(['clientes','aseguradoras','gestiones'].concat(clean(input.sourcePolicyId) ? ['polizas'] : []), 20000);
    if (!hydration.ok) return hydration;
    const check = validateRequest(input);
    if (!check.ok) return Object.assign({ ok: false }, check);
    const key = requestKey(Object.assign({}, input, { aseguradoraId: check.insurerId, pais: check.country, moneda: check.currency }));
    const found = existingByKey(key);
    if (found) return { ok: true, reused: true, request: found, warnings: check.warnings };
    const opId = options.operationId || operationId('emireq');
    const offer = clone(input.acceptedOffer || {});
    offer.aseguradoraId = check.insurerId;
    offer.pais = check.country;
    offer.moneda = check.currency;
    offer.primaNeta = +(offer.primaNeta || input.primaNeta) || 0;
    offer.gastosEmision = +(offer.gastosEmision || 0);
    offer.gastosFinan = +(offer.gastosFinan || 0);
    offer.otros = +(offer.otros || 0);
    offer.ivaMonto = +(offer.ivaMonto || offer.iva || 0);
    offer.primaTotal = +(offer.primaTotal || offer.total || input.primaTotal) || 0;
    offer.cuotas = Math.max(1, +(offer.cuotas || input.cuotas) || 1);
    offer.frecuencia = clean(offer.frecuencia || input.frecuencia || (offer.cuotas > 1 ? 'Mensual' : 'Contado'));
    offer.formaPago = clean(offer.formaPago || input.formaPago || '');
    offer.aceptadaAt = now();
    offer.aceptadaPor = actor();
    const source = check.sourcePolicy;
    const isRenewal = !!source;
    const id = 'ges_emi_' + Date.now().toString(36);
    const request = {
      id, tenantId: clean(input.tenantId || tenantId()), workflowType: 'issuance_request',
      requestKey: key, operationId: opId, issuanceMode: isRenewal ? 'renewal' : 'new_business',
      lista: 'Emisiones', tipo: 'Solicitud de emisión',
      titulo: (isRenewal ? 'Emisión de renovación · ' + source.numero : 'Emisión nueva') + ' · ' + check.client.nombre,
      clienteId: check.client.id, polizaId: source ? source.id : '', sourcePolicyId: source ? source.id : '',
      renewalManagementId: clean(input.renewalManagementId || input.gestionId),
      asesorId: clean(input.asesorId || check.client.asesorId || actor().asesorId),
      aseguradoraId: check.insurerId, ramo: clean(input.ramo || offer.ramo || (source && source.ramo)),
      producto: clean(input.producto || offer.producto || (source && (source.producto || source.subramo))),
      pais: check.country, moneda: check.currency, acceptedOffer: offer,
      acceptedConfirmed: true, emissionStage: 'PROPUESTA_ACEPTADA', estado: 'Pendiente', prioridad: input.prioridad || 'Alta',
      requiereInspeccion: !!input.requiereInspeccion, documentosCompletos: false,
      requiereValidacion: check.warnings.length > 0, validacionAlertas: check.warnings,
      proximaAccion: input.requiereInspeccion ? 'Completar documentos e inspección' : 'Completar documentos y solicitar emisión',
      vence: clean(input.vence || (source && source.vigenciaFin)),
      checklist: [
        { t: 'Propuesta aceptada por el cliente', done: true },
        { t: 'Datos del riesgo actualizados', done: !!input.riesgoActualizado },
        { t: 'Documentos requeridos completos', done: false },
        ...(input.requiereInspeccion ? [{ t: 'Inspección aprobada', done: false }] : []),
        { t: 'Número real de póliza recibido', done: false },
        { t: 'Póliza emitida y documento vinculado', done: false }
      ],
      nota: clean(input.nota || 'Propuesta aceptada. Pendiente completar requisitos y recibir número real de póliza.'),
      origen: clean(input.origen || 'Comparativo'),
      bitacora: [{ ts: now(), user: actor().nombre || activeRole(), campo: 'Creación', de: '', a: 'Solicitud de emisión creada', origen: 'manual' }],
      creado: today(), actualizado: today(), archivado: false
    };
    if (!S().insertDurable) return { ok: false, errors: ['escritura_durable_emision_no_disponible'] };
    await S().insertDurable('gestiones', request);
    try {
      S().insert('actividades', {
        id: 'act_' + Date.now().toString(36), tenantId: request.tenantId, clienteId: request.clienteId,
        asesorId: request.asesorId, tipo: 'emision', icon: '📝', fecha: today(),
        titulo: 'Solicitud de emisión creada', detalle: request.titulo + ' · no crea póliza hasta número real',
        gestionId: request.id, polizaId: request.sourcePolicyId, operationId: opId
      });
    } catch (e) {}
    if (A() && A().audit) A().audit('crear_solicitud_emision', 'gestiones', request.id, null, request, options.motivo || 'Propuesta aceptada; pendiente emisión real', { operationId: opId, noPolicyCreated: true });
    return { ok: true, request, warnings: check.warnings, operationId: opId };
  }

  async function advanceRequest(id, nextStage, patch, options) {
    patch = patch || {}; options = options || {};
    if (!canManage()) return { ok: false, errors: ['permiso_emision_denegado'] };
    const hydration = await ensureAuthoritativeCollections(['gestiones'], 20000);
    if (!hydration.ok) return hydration;
    const current = S().get('gestiones', id);
    if (!current || current.workflowType !== 'issuance_request') return { ok: false, errors: ['solicitud_emision_no_encontrada'] };
    const terminalWithoutPolicy=['CANCELADA','RECHAZADA'].includes(nextStage);
    const terminalReason=clean(patch.resultado||options.motivo);
    if(terminalWithoutPolicy&&!terminalReason)return{ok:false,errors:['motivo_cierre_solicitud_requerido']};
    const from = current.emissionStage || 'PROPUESTA_ACEPTADA';
    if (!(TRANSITIONS[from] || []).includes(nextStage)) return { ok: false, errors: ['transicion_emision_no_permitida'], from, nextStage };
    if (nextStage === 'PENDIENTE_INSPECCION' && !current.requiereInspeccion) return { ok: false, errors: ['inspeccion_no_requerida'] };
    const before = clone(current);
    const bitacora = [].concat(current.bitacora || [], [{ ts: now(), user: actor().nombre || activeRole(), campo: 'Etapa emisión', de: stageLabel(from), a: stageLabel(nextStage), origen: 'manual' }]);
    const next = Object.assign({}, patch, {
      emissionStage: nextStage, estado: opsState(nextStage), bitacora, actualizado: today(),
      proximaAccion: patch.proximaAccion || (nextStage === 'PENDIENTE_DOCUMENTOS' ? 'Completar documentos' : nextStage === 'PENDIENTE_INSPECCION' ? 'Completar inspección' : nextStage === 'PENDIENTE_EMISION' ? 'Recibir número real y póliza emitida' : nextStage === 'EMITIDA' ? 'Cerrada' : 'Cerrar gestión')
    });
    if(terminalWithoutPolicy){next.resultado=terminalReason;next.resolutionRequest={kind:'issuance_terminal',policyId:'',operationManagementId:id};}
    if (!S().updateDurable) return { ok: false, errors: ['escritura_durable_emision_no_disponible'] };
    await S().updateDurable('gestiones', id, next);
    const after = S().get('gestiones', id);
    if (A() && A().audit) A().audit('cambiar_etapa_emision', 'gestiones', id, before, after, options.motivo || ('Etapa ' + stageLabel(nextStage)));
    return { ok: true, request: after };
  }

  function renewalVehicleSnapshot(source) {
    if(!source||!source.id||!S()||typeof S().all!=='function')return null;
    const rows=(S().all('vehiculos')||[]).filter(v=>v&&v.polizaId===source.id&&String(v.estado||'').toLowerCase()!=='historico');
    if(rows.length!==1)return null;
    const v=rows[0],out={};['marca','linea','placa','anio','uso','color','vin','chasis','motor','inciso','concepto','descripcion','comentarios','sumaAsegurada'].forEach(k=>{if(v[k]!=null&&clean(v[k])!=='')out[k]=v[k];});
    return Object.keys(out).length?out:null;
  }

  async function issueRequest(id, policyInput, options) {
    policyInput = policyInput || {}; options = options || {};
    if (!canManage()) return { ok: false, errors: ['permiso_emision_denegado'] };
    const hydration = await ensureAuthoritativeCollections(['gestiones','polizas','vehiculos','clientes'], 20000);
    if (!hydration.ok) return hydration;
    const request = S().get('gestiones', id);
    if (!request || request.workflowType !== 'issuance_request') return { ok: false, errors: ['solicitud_emision_no_encontrada'] };
    if (request.policyCreatedId) {
      const existing = S().get('polizas', request.policyCreatedId);
      if (existing) return { ok: true, alreadyIssued: true, policy: existing, request };
    }
    if (['CANCELADA','RECHAZADA'].includes(request.emissionStage)) return { ok: false, errors: ['solicitud_emision_cerrada'] };
    if (!P() || !P().createPolicy) return { ok: false, errors: ['motor_polizas_no_disponible'] };
    const offer = request.acceptedOffer || {};
    const source = request.sourcePolicyId ? S().get('polizas', request.sourcePolicyId) : null;
    const raw = {
      numero: clean(policyInput.numero), clienteId: request.clienteId, asesorId: request.asesorId,
      aseguradoraId: request.aseguradoraId, pais: request.pais, moneda: request.moneda,
      ramo: clean(policyInput.ramo || request.ramo), subramo: clean(policyInput.subramo || request.producto),
      producto: clean(policyInput.producto || request.producto), estado: 'Vigente',
      vigenciaInicio: clean(policyInput.vigenciaInicio), vigenciaFin: clean(policyInput.vigenciaFin),
      frecuencia: clean(policyInput.frecuencia || offer.frecuencia || 'Contado'),
      formaPago: explicitPaymentValue(policyInput, 'formaPago', offer.formaPago), cuotas: Math.max(1, +(policyInput.cuotas || offer.cuotas) || 1),
      conducto: explicitPaymentValue(policyInput, 'conducto', offer.conducto),
      primaNeta: +(policyInput.primaNeta != null ? policyInput.primaNeta : offer.primaNeta) || 0,
      gastosEmision: +(policyInput.gastosEmision != null ? policyInput.gastosEmision : offer.gastosEmision) || 0,
      gastosFinan: +(policyInput.gastosFinan != null ? policyInput.gastosFinan : offer.gastosFinan) || 0,
      otros: +(policyInput.otros != null ? policyInput.otros : offer.otros) || 0,
      ivaPct: policyInput.ivaPct != null ? +policyInput.ivaPct : offer.ivaPct,
      recargoFinPct: policyInput.recargoFinPct != null ? +policyInput.recargoFinPct : offer.recargoFinPct,
      sumaAsegurada: +(policyInput.sumaAsegurada || offer.sumaAsegurada) || 0,
      comAseguradoraPct: +(policyInput.comAseguradoraPct || offer.comAseguradoraPct) || 0,
      comVendedorPct: +(policyInput.comVendedorPct || offer.comVendedorPct) || 0,
      fuente: 'solicitud_emision_aceptada', sourceRef: clean(policyInput.sourceRef || offer.sourceRef),
      documentRef: clean(policyInput.documentRef || offer.documentRef), solicitudEmisionId: request.id,
      propuestaAceptadaRef: clean(offer.sourceRef || offer.documentRef),
      renuevaDe: source ? source.id : '', gestionRenovacionId: request.renewalManagementId || '',
      emissionOperationId: '',
      vehiculo: policyInput.vehiculo || (source ? renewalVehicleSnapshot(source) : null)
    };
    if (!raw.numero) return { ok: false, errors: ['numero_poliza_real_requerido'] };
    if (!raw.vigenciaInicio || !raw.vigenciaFin) return { ok: false, errors: ['vigencia_real_requerida'] };
    if (!raw.documentRef) return { ok: false, errors: ['documento_poliza_emitida_requerido'] };
    try { Object.assign(raw, documentedTerms(policyInput, offer, P().installmentsForFrequency ? P().installmentsForFrequency(raw.frecuencia, raw.cuotas) : raw.cuotas, false)); }
    catch (error) { return { ok: false, errors: [String(error && error.message || 'calendario_documentado_invalido')] }; }
    const opId = options.operationId || operationId('emit');
    raw.emissionOperationId = opId;
    const created = await P().createPolicy(raw, { operationId: opId, motivo: options.motivo || 'Conversión de solicitud de emisión con número real' });
    if (!created.ok) return created;
    const policy = created.policy;
    const checklist = [].concat(request.checklist || []).map(x => {
      if (/Número real|Póliza emitida/.test(x.t || '')) return Object.assign({}, x, { done: true });
      return x;
    });
    if (!S().updateDurable) return { ok: false, errors: ['escritura_durable_emision_no_disponible'] };
    if (source) {
      const hist = [].concat(source.historial || [], [{ icon: '🔄', fecha: today(), t: 'Renovación emitida', d: 'Nueva póliza ' + policy.numero + ' · vínculo ' + policy.id }]);
      await S().updateDurable('polizas', source.id, {
        renovadaPor: policy.id, renovacionEstado: 'Renovada', renovacionFechaEfectiva: policy.vigenciaInicio,
        renovacionSolicitudId: request.id, historial: hist
      });
      if (request.renewalManagementId) {
        const rg = S().get('gestiones', request.renewalManagementId);
        if (rg) await S().updateDurable('gestiones', rg.id, {
          estado: 'Resuelta', nuevaPolizaId: policy.id, emisionGestionId: request.id,
          proximaAccion: 'Cerrada', actualizado: today()
        });
      }
    }
    await S().updateDurable('gestiones', request.id, {
      emissionStage: 'EMITIDA', estado: 'Resuelta', policyCreatedId: policy.id, policyNumber: policy.numero,
      documentRef: raw.documentRef, checklist, resultado: 'Póliza emitida ' + policy.numero,
      proximaAccion: 'Cerrada', resueltaAt: now(), actualizado: today()
    });
    try {
      S().insert('actividades', {
        id: 'act_' + Date.now().toString(36), tenantId: request.tenantId, clienteId: request.clienteId,
        asesorId: request.asesorId, tipo: 'emision', icon: '✅', fecha: today(),
        titulo: 'Póliza emitida: ' + policy.numero,
        detalle: (source ? 'Renovación de ' + source.numero : 'Nueva emisión') + ' · solicitud ' + request.id,
        gestionId: request.id, polizaId: policy.id, operationId: opId
      });
    } catch (e) {}
    const finalRequest = S().get('gestiones', request.id);
    if (A() && A().audit) A().audit('convertir_solicitud_a_poliza', 'gestiones', request.id, request, finalRequest, options.motivo || 'Número real y documento emitido recibidos', { operationId: opId, newPolicyId: policy.id, sourcePolicyId: source && source.id || '', oldPolicyStateUnchanged: true });
    return { ok: true, policy: S().get('polizas', policy.id), request: finalRequest, receipts: created.receipts, operationId: opId };
  }

  async function createDirectRenewal(managementId, input, options) {
    input = input || {}; options = options || {};
    if (!canManage()) return { ok: false, errors: ['permiso_renovacion_denegado'] };
    const hydration = await ensureAuthoritativeCollections(['gestiones','polizas','vehiculos','clientes'], 20000);
    if (!hydration.ok) return hydration;
    const management = S().get('gestiones', managementId);
    if (!management || management.workflowType !== 'renewal_accepted') return { ok: false, errors: ['gestion_renovacion_aceptada_no_encontrada'] };
    if (!management.acceptedConfirmed) return { ok: false, errors: ['aceptacion_cliente_requerida'] };
    if (management.directRenewalPolicyId || management.nuevaPolizaId) {
      const prior = S().get('polizas', management.directRenewalPolicyId || management.nuevaPolizaId);
      if (prior) return { ok: true, alreadyCreated: true, policy: prior, management };
    }
    const sourceId = clean(management.sourcePolicyId || management.polizaId);
    const source = sourceId ? S().get('polizas', sourceId) : null;
    if (!source) return { ok: false, errors: ['poliza_origen_no_encontrada'] };
    if (!P() || !P().createPolicy) return { ok: false, errors: ['motor_polizas_no_disponible'] };
    const insurerId = clean(input.aseguradoraId || source.aseguradoraId);
    const opId = options.operationId || operationId('rendirect');
    const raw = {
      numero: clean(input.numero), clienteId: source.clienteId, asesorId: source.asesorId,
      aseguradoraId: insurerId, pais: clean(input.pais || source.pais), moneda: clean(input.moneda || source.moneda),
      ramo: clean(input.ramo || source.ramo), subramo: clean(input.subramo || source.subramo || source.producto),
      producto: clean(input.producto || source.producto || source.subramo), estado: 'Vigente',
      vigenciaInicio: clean(input.vigenciaInicio), vigenciaFin: clean(input.vigenciaFin),
      frecuencia: clean(input.frecuencia || source.frecuencia || 'Contado'),
      formaPago: explicitPaymentValue(input, 'formaPago', source.formaPago), cuotas: Math.max(1, +(input.cuotas || source.cuotas) || 1),
      conducto: explicitPaymentValue(input, 'conducto', source.conducto),
      primaNeta: +(input.primaNeta != null ? input.primaNeta : source.primaNeta) || 0,
      gastosEmision: +(input.gastosEmision != null ? input.gastosEmision : source.gastosEmision) || 0,
      gastosFinan: +(input.gastosFinan != null ? input.gastosFinan : source.gastosFinan) || 0,
      otros: +(input.otros != null ? input.otros : source.otros) || 0,
      ivaPct: input.ivaPct != null ? +input.ivaPct : source.ivaPct,
      recargoFinPct: input.recargoFinPct != null ? +input.recargoFinPct : source.recargoFinPct,
      sumaAsegurada: +(input.sumaAsegurada != null ? input.sumaAsegurada : source.sumaAsegurada) || 0,
      comAseguradoraPct: +(input.comAseguradoraPct != null ? input.comAseguradoraPct : source.comAseguradoraPct) || 0,
      comVendedorPct: +(input.comVendedorPct != null ? input.comVendedorPct : source.comVendedorPct) || 0,
      fuente: 'renovacion_en_firme', sourceRef: clean(input.sourceRef), documentRef: clean(input.documentRef),
      renuevaDe: source.id, gestionRenovacionId: management.id, renewalOperationId: opId,
      vehiculo: renewalVehicleSnapshot(source)
    };
    if (!raw.numero) return { ok: false, errors: ['numero_poliza_real_requerido'] };
    if (!raw.vigenciaInicio || !raw.vigenciaFin) return { ok: false, errors: ['vigencia_real_requerida'] };
    if (source.vigenciaFin && raw.vigenciaInicio && String(raw.vigenciaInicio) < String(source.vigenciaFin)) return { ok: false, errors: ['traslape_requiere_regla_tenant'], sourceEnd: source.vigenciaFin, newStart: raw.vigenciaInicio };
    if (!raw.documentRef) return { ok: false, errors: ['documento_renovacion_en_firme_requerido'] };
    if (/^(prueba|test|x|na|n\/a)$/i.test(raw.documentRef) || raw.documentRef.length < 6) return { ok: false, errors: ['soporte_renovacion_en_firme_invalido'] };
    try { Object.assign(raw, documentedTerms(input, source, P().installmentsForFrequency ? P().installmentsForFrequency(raw.frecuencia, raw.cuotas) : raw.cuotas, true)); }
    catch (error) { return { ok: false, errors: [String(error && error.message || 'calendario_documentado_invalido')] }; }
    const created = await P().createPolicy(raw, { operationId: opId, motivo: options.motivo || 'Renovación en firme recibida y aprobada por el cliente' });
    if (!created.ok) return created;
    const policy = created.policy;
    const hist = [].concat(source.historial || [], [{ icon: '🔄', fecha: today(), t: 'Renovación registrada', d: 'Nueva póliza ' + policy.numero + ' · vínculo ' + policy.id }]);
    await S().updateDurable('polizas', source.id, {
      renovadaPor: policy.id, renovacionEstado: 'Renovada', renovacionFechaEfectiva: policy.vigenciaInicio,
      renovacionGestionId: management.id, historial: hist
    });
    await S().updateDurable('gestiones', management.id, {
      estado: 'Resuelta', workflowType: 'renewal_accepted', renewalAction: 'direct_policy_registered',
      directRenewalPolicyId: policy.id, nuevaPolizaId: policy.id, resultado: 'Renovación registrada · póliza ' + policy.numero,
      proximaAccion: 'Cerrada', actualizado: today()
    });
    try {
      S().insert('actividades', {
        id: 'act_' + Date.now().toString(36), tenantId: management.tenantId, clienteId: source.clienteId,
        asesorId: source.asesorId, tipo: 'renovacion', icon: '✅', fecha: today(),
        titulo: 'Renovación registrada: ' + policy.numero,
        detalle: 'Renueva ' + source.numero + ' · gestión ' + management.id,
        gestionId: management.id, polizaId: policy.id, sourcePolicyId: source.id, operationId: opId
      });
    } catch (e) {}
    if (A() && A().audit) A().audit('registrar_renovacion_en_firme', 'gestiones', management.id, management, S().get('gestiones', management.id), options.motivo || 'Renovación en firme recibida', { operationId: opId, newPolicyId: policy.id, sourcePolicyId: source.id });
    return { ok: true, policy: S().get('polizas', policy.id), management: S().get('gestiones', management.id), receipts: created.receipts, operationId: opId };
  }

  return {
    ACTIVE_STAGES, TRANSITIONS, canManage, stageLabel, requestKey, activeRequests, existingByKey,
    validateRequest, createRequest, advanceRequest, issueRequest, createDirectRenewal
  };
})();
