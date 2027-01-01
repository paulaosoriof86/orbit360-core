/* ============================================================
   Gravicentra Insurance · Motor operativo Póliza → Recibos Esperados v1.199/I2
   Contrato multi-tenant, idempotente y no destructivo.
   Recibos Esperados, Cartera Primas y Cobros son dominios separados.
   No reemplaza Orbit.store ni crea movimientos financieros.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.policyReceipts = (function () {
  const S = () => Orbit.store;
  const A = () => Orbit.access;
  const ACTIVE = new Set(['vigente', 'porrenovar']);
  const PAID = new Set(['pagado', 'conciliado']);
  const PLAN_CALENDAR_UTC_VERSION = 'UTC_ANCHOR_V1';
  const MANAGE_ROLES = new Set(['Dirección', 'SuperAdmin', 'AdminTenant', 'Admin', 'Operativo']);
  const RECONCILE_ROLES = new Set(['Dirección', 'SuperAdmin', 'AdminTenant', 'Admin', 'Operativo', 'Finanzas']);
  const CRITICAL_FIELDS = new Set([
    'numero','clienteId','asesorId','aseguradoraId','pais','moneda','ramo','subramo','producto',
    'estado','vigenciaInicio','vigenciaFin','frecuencia','formaPago','cuotas','primaNeta',
    'gastosEmision','gastosFinan','otros','ivaPct','ivaMonto','primaTotal','conducto',
    'cargoNoGravadoMonto','cargoNoGravadoConcepto','cargoNoGravadoDocumentRef','vencimientosDocumentados','cashGraceDays',
    'fechaEmision','cashRequirementMode'
  ]);
  const LOCKED_AFTER_PAYMENT = new Set([
    'numero','clienteId','asesorId','aseguradoraId','pais','moneda','vigenciaInicio','frecuencia',
    'formaPago','cuotas','primaNeta','gastosEmision','gastosFinan','otros','ivaPct','ivaMonto',
    'primaTotal','conducto','cargoNoGravadoMonto','cargoNoGravadoConcepto','cargoNoGravadoDocumentRef','vencimientosDocumentados','cashGraceDays',
    'fechaEmision','cashRequirementMode'
  ]);

  // What a payment was recorded against. These change only after the payment is
  // removed ("Corregir pago"); the plan itself can be corrected around it.
  const PAYMENT_IDENTITY = new Set(['clienteId','asesorId','aseguradoraId','pais','moneda']);
  const NUMERIC_FIELDS = new Set(['cuotas','primaNeta','gastosEmision','gastosFinan','otros','ivaPct','ivaMonto','primaTotal','cargoNoGravadoMonto','cashGraceDays']);

  function clean(v) { return String(v == null ? '' : v).trim(); }
  // A stored "1200" and 1200, or a missing charge and 0, are the same datum.
  function sameDatum(key, a, b) {
    if (NUMERIC_FIELDS.has(key)) return Math.abs((+a || 0) - (+b || 0)) < 0.005;
    const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length);
    if (empty(a) && empty(b)) return true;
    if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
    return clean(a) === clean(b);
  }
  function norm(v) {
    if (A() && A().norm) return A().norm(v);
    return clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  }
  function now() { return new Date().toISOString(); }
  function today() {
    try { return Orbit.ui && Orbit.ui.today ? Orbit.ui.today() : now().slice(0, 10); }
    catch (e) { return now().slice(0, 10); }
  }
  function clone(v) {
    try { return JSON.parse(JSON.stringify(v)); }
    catch (e) { return Object.assign({}, v || {}); }
  }
  function tenantId() { return A() && A().tenantId ? A().tenantId() : ''; }
  function role() { return A() && A().activeRole ? A().activeRole() : 'Sin rol'; }
  function actor() { return A() && A().actorUser ? A().actorUser() : { nombre: 'Usuario', rolActivo: role(), asesorId: '' }; }
  function canManagePolicies() {
    const r = role();
    const advisor = A() && A().actorAdvisor ? A().actorAdvisor() : {};
    const extra = [].concat(advisor.permisosExtra || advisor.extras || []);
    const restricted = [].concat(advisor.restricciones || []);
    if (restricted.includes('polizas_editar') || restricted.includes('polizas')) return false;
    return MANAGE_ROLES.has(r) || extra.includes('polizas_editar');
  }
  function canRegisterEffectiveCancellation() {
    return MANAGE_ROLES.has(role()) && canManagePolicies();
  }
  function canApplyPayments() {
    const r = role();
    const advisor = A() && A().actorAdvisor ? A().actorAdvisor() : {};
    const extra = [].concat(advisor.permisosExtra || advisor.extras || []);
    const restricted = [].concat(advisor.restricciones || []);
    if (restricted.includes('cobros_aplicar') || restricted.includes('cobros')) return false;
    return RECONCILE_ROLES.has(r) || extra.includes('cobros_aplicar');
  }
  function isActiveState(state) { return ACTIVE.has(norm(state)); }
  function isPaidReceipt(c) { return !!(c && (PAID.has(norm(c.estado)) || c.fechaPago)); }
  function currencyFor(country) {
    try { if (A() && A().currencyFor) return A().currencyFor(country); } catch (e) {}
    try { const p = (Orbit.PAISES || []).find(x => x.id === country); return (p && p.moneda) || ''; } catch (e) {}
    return '';
  }
  // A country's default currency is not an exclusive policy currency.
  // Guatemala's documented Q/USD policies retain their stated monetary unit.
  function policyCurrencies(country) {
    const values = [currencyFor(country)];
    if (clean(country).toUpperCase() === 'GT') values.push('USD');
    return [...new Set(values.map(value => clean(value).toUpperCase()).filter(Boolean))];
  }
  function linkedInsurerCountry(insurer, country) {
    if (!insurer) return false;
    if (insurer.pais === country) return true;
    return [].concat(insurer.paises || []).includes(country);
  }
  function canonicalPolicyKey(p) {
    const tid = clean(p.tenantId || tenantId());
    return [tid, clean(p.pais), clean(p.aseguradoraId), norm(p.numero), clean(p.clienteId)].join('|');
  }
  function policyVersionKey(p) {
    return [canonicalPolicyKey(p), clean(p.vigenciaInicio || p.vigenciaIni), clean(p.vigenciaFin)].join('|');
  }
  function sequenceOf(c, fallback) {
    const raw = clean(c && (c.secuencia || c.cuota));
    const m = raw.match(/^(\d+)/);
    return m ? +m[1] : (+fallback || 0);
  }
  // Preserve approved durable IDs; the historical prefix is technical compatibility only.
  function receiptId(policyId, sequence) { return 'cob_' + clean(policyId) + '_' + String(sequence).padStart(3, '0'); }
  function operationId(prefix) { return (prefix || 'op') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); }

  function installmentsForFrequency(frequency, requested) {
    const f = clean(frequency || 'Contado');
    const monthly = norm(f) === 'mensual';
    const configured = Orbit.primas && Orbit.primas.cuotasDe ? +Orbit.primas.cuotasDe(f) : 1;
    if (monthly) return Math.max(1, Math.min(24, +requested || configured || 12));
    return Math.max(1, configured || 1);
  }

  function validatePolicy(input, currentId) {
    const p = input || {};
    const errors = [], warnings = [];
    const client = clean(p.clienteId) ? S().get('clientes', p.clienteId) : null;
    const insurer = clean(p.aseguradoraId) ? S().get('aseguradoras', p.aseguradoraId) : null;
    const country = clean(p.pais || (client && client.pais));
    const currency = clean(p.moneda || p.divisa || currencyFor(country));
    const allowedCurrencies = policyCurrencies(country);
    const statusActive = isActiveState(p.estado);
    if (p.planCalendarVersion === PLAN_CALENDAR_UTC_VERSION && p.vigenciaInicio && p.vigenciaFin) {
      try {
        Orbit.primas.recibos({ neta: 0, gastosEmision: 0, gastosFinan: 0, otros: 0, iva: 0, ivaPct: 0, total: 0 }, {
          frecuencia: p.frecuencia, cuotas: p.cuotas, vigenciaInicio: p.vigenciaInicio, vigenciaFin: p.vigenciaFin,
          calendarMode: 'utc_anchor_v1', vencimientosDocumentados: p.vencimientosDocumentados,
          fechaEmision: p.fechaEmision, cashRequirementMode: p.cashRequirementMode
        });
      } catch (error) {
        errors.push('plan_cuotas_invalido:' + clean(error && error.message || 'calendario'));
      }
    }

    if (!clean(p.tenantId || tenantId())) errors.push('tenant_requerido');
    if (!client) errors.push('cliente_requerido');
    if (!country) errors.push('pais_requerido');
    if (!currency) errors.push('moneda_requerida');
    if (client && client.pais && country && client.pais !== country) errors.push('pais_no_coincide_cliente');
    if (currency && !allowedCurrencies.includes(currency)) errors.push('moneda_no_coincide_pais');
    if (!insurer) errors.push('aseguradora_requerida');
    if (insurer && insurer.vinculada === false) errors.push('aseguradora_no_vinculada');
    if (insurer && country && !linkedInsurerCountry(insurer, country)) errors.push('aseguradora_no_habilitada_pais');
    if (!clean(p.numero)) errors.push('numero_poliza_requerido');
    if (!clean(p.ramo)) errors.push('ramo_requerido');
    if (!clean(p.producto || p.subramo)) errors.push('producto_requerido');
    if (!clean(p.estado)) errors.push('estado_requerido');
    if (!clean(p.vigenciaInicio)) errors.push('vigencia_inicio_requerida');
    if (!clean(p.vigenciaFin)) errors.push('vigencia_fin_requerida');
    if (p.vigenciaInicio && p.vigenciaFin && String(p.vigenciaFin) <= String(p.vigenciaInicio)) errors.push('vigencia_invalida');
    if (statusActive && !(+p.primaNeta > 0)) errors.push('prima_neta_requerida');
    if (statusActive && !(+p.cuotas > 0 || (Orbit.primas && Orbit.primas.cuotasDe(p.frecuencia) > 0))) errors.push('cuotas_requeridas');

    const normalizedPolicy = Object.assign({}, p, { pais: country, moneda: currency });
    const key = canonicalPolicyKey(normalizedPolicy);
    const versionKey = policyVersionKey(normalizedPolicy);
    const rows = (S().all('polizas') || []).filter(x => x && x.id !== currentId);
    const sameCommercialRows = rows.filter(x => canonicalPolicyKey(x) === key);
    const editionStart = clean(normalizedPolicy.vigenciaInicio || normalizedPolicy.vigenciaIni);
    const duplicateEdition = sameCommercialRows.find(x => clean(x.vigenciaInicio || x.vigenciaIni) === editionStart);
    if (duplicateEdition) errors.push('poliza_version_duplicada:' + duplicateEdition.id);
    if (sameCommercialRows.length && !clean(p.renuevaDe)) warnings.push('lineage_ediciones_sin_vinculo');
    if (clean(p.renuevaDe)) {
      const source = S().get('polizas', clean(p.renuevaDe));
      if (!source) errors.push('poliza_origen_renovacion_no_encontrada');
      else if (clean(source.clienteId) !== clean(p.clienteId)) errors.push('poliza_origen_no_coincide_cliente');
    }

    if (!statusActive) warnings.push('estado_historico_sin_cartera');
    if (!clean(p.formaPago)) warnings.push('forma_pago_requiere_validacion');
    if (!clean(p.conducto)) warnings.push('conducto_requiere_validacion');

    return { ok: errors.length === 0, errors, warnings, client, insurer, country, currency, key, versionKey, active: statusActive };
  }

  function premiumBreakdown(raw, country) {
    const frequency = clean(raw.frecuencia || raw.forma || 'Contado');
    const installments = installmentsForFrequency(frequency, raw.cuotas);
    let recargoPct = raw.recargoFinPct;
    if (recargoPct == null && +raw.primaNeta > 0 && +raw.gastosFinan >= 0) recargoPct = (+raw.gastosFinan / +raw.primaNeta) * 100;
    return Orbit.primas.desglose(+raw.primaNeta || 0, country, {
      fraccionado: installments > 1,
      gastosEmision: +raw.gastosEmision || 0,
      otros: +raw.otros || 0,
      recargoFinPct: recargoPct,
      recargoFinBase: raw.recargoFinBase,
      ivaPct: raw.ivaPct,
      cargoNoGravadoMonto: raw.cargoNoGravadoMonto,
      cargoNoGravadoConcepto: raw.cargoNoGravadoConcepto,
      cargoNoGravadoDocumentRef: raw.cargoNoGravadoDocumentRef
    });
  }

  function normalizeVehicle(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const pick = (...values) => { for (const value of values) if (value !== undefined && value !== null && clean(value) !== '') return value; return ''; };
    const out = Object.assign({}, raw);
    out.placa = pick(raw.placa, raw.placaNormalizada, raw.placaFuente);
    out.anio = pick(raw.anio, raw.anioModelo, raw.modelo);
    out.marca = pick(raw.marca, raw.marcaFuente);
    out.linea = pick(raw.linea, raw.tipo, raw.modeloLinea);
    out.chasis = pick(raw.chasis, raw.chasisFuente, raw.vin);
    out.vin = pick(raw.vin, raw.chasis, raw.chasisFuente);
    out.motor = pick(raw.motor, raw.motorFuente);
    out.uso = pick(raw.uso, raw.usoFuente);
    out.color = pick(raw.color, raw.colorFuente);
    out.inciso = pick(raw.inciso, raw.incisoFuente);
    out.concepto = pick(raw.concepto, raw.conceptoFuente, raw.descripcion, raw.descripcionFuente);
    out.descripcion = pick(raw.descripcion, raw.descripcionFuente, raw.concepto, raw.conceptoFuente);
    out.comentarios = pick(raw.comentarios, raw.comentariosFuente);
    out.sumaAsegurada = pick(raw.sumaAsegurada, raw.valorAsegurado);
    return out;
  }

  function preparePolicy(raw, existing, opId) {
    const base = Object.assign({}, existing || {}, raw || {});
    if (Array.isArray(base.vencimientosDocumentados) && base.vencimientosDocumentados.length &&
        base.cuotas !== undefined && (!Number.isInteger(Number(base.cuotas)) || Number(base.cuotas) < 1 || Number(base.cuotas) > 24)) {
      throw new RangeError('calendario_documentado_cantidad_invalida');
    }
    const client = S().get('clientes', base.clienteId) || {};
    base.tenantId = clean(base.tenantId || tenantId());
    base.pais = clean(base.pais || client.pais);
    base.moneda = clean(base.moneda || base.divisa || currencyFor(base.pais));
    base.divisa = base.moneda;
    base.asesorId = clean(base.asesorId || client.asesorId);
    base.producto = clean(base.producto || base.subramo);
    base.frecuencia = clean(base.frecuencia || base.forma || 'Contado');
    base.forma = base.frecuencia;
    base.cuotas = installmentsForFrequency(base.frecuencia, base.cuotas);
    base.estado = clean(base.estado || 'Vigente');
    if (Object.prototype.hasOwnProperty.call(base, 'vencimientosDocumentados')) {
      base.vencimientosDocumentados = Orbit.primas.calendarioDocumentado(base.vencimientosDocumentados, base.cuotas);
    }
    // A new policy takes the rate of its country and line of business unless the
    // source states one; a registered policy is never re-rated here.
    if (!existing && (base.ivaPct == null || base.ivaPct === '') && !(+base.ivaMonto > 0)) base.ivaPct = Orbit.primas.cfgPais(base.pais, base.ramo).iva;
    const d = premiumBreakdown(base, base.pais);
    base.primaNeta = d.neta;
    base.gastosEmision = d.gastosEmision;
    base.gastosFinan = d.gastosFinan;
    base.otros = d.otros;
    if (['cargoNoGravadoMonto','cargoNoGravadoConcepto','cargoNoGravadoDocumentRef'].some(key => Object.prototype.hasOwnProperty.call(base, key))) {
      Object.assign(base, Orbit.primas.cargoNoGravado(base));
    }
    base.ivaPct = d.ivaPct;
    base.ivaMonto = d.iva;
    base.iva = d.iva;
    base.baseGravable = d.baseGravable;
    base.primaTotal = d.total;
    base.prima = d.total;
    base.recargoFinPct = d.recargoPct;
    base.recargoFinBase = d.recargoFinBase;
    base.policyKey = canonicalPolicyKey(base);
    base.policyVersionKey = policyVersionKey(base);
    base.fuente = clean(base.fuente || (existing ? existing.fuente : 'ingreso_manual_plataforma'));
    base.operationId = opId;
    base.actualizado = now();
    if (!existing) {
      base.planCalendarVersion = PLAN_CALENDAR_UTC_VERSION;
      base.id = clean(base.id || ('pol_' + Date.now().toString(36)));
      base.creado = now();
      base.creadoPor = actor().id || actor().nombre;
      base.rolCreacion = role();
    } else if (clean(existing.planCalendarVersion)) {
      base.planCalendarVersion = clean(existing.planCalendarVersion);
    } else {
      // Do not silently migrate old payment plans during unrelated policy edits.
      delete base.planCalendarVersion;
    }
    delete base.vehiculo;
    base.trazabilidad = Object.assign({}, base.trazabilidad || {}, {
      tenantId: base.tenantId, operacionId: opId, origen: base.fuente,
      actorId: actor().id || '', actorNombre: actor().nombre || '', rolActivo: role(), fecha: now()
    });
    return base;
  }

  function expectedReceipts(policy) {
    if (!isActiveState(policy.estado)) return [];
    const d = premiumBreakdown(policy, policy.pais);
    const rows = Orbit.primas.recibos(d, {
      frecuencia: policy.frecuencia,
      cuotas: policy.cuotas,
      vigenciaInicio: policy.vigenciaInicio,
      vigenciaFin: policy.vigenciaFin,
      fechaEmision: policy.fechaEmision,
      cashRequirementMode: policy.cashRequirementMode,
      cashGraceDays: policy.cashGraceDays,
      calendarMode: policy.planCalendarVersion === PLAN_CALENDAR_UTC_VERSION ? 'utc_anchor_v1' : 'legacy_local_v0',
      emisionEn: policy.emisionEn,
      recargoEn: policy.recargoEn,
      comAseguradoraPct: policy.comAseguradoraPct,
      comVendedorPct: policy.comVendedorPct,
      vencimientosDocumentados: policy.vencimientosDocumentados
    });
    return rows.map((r, i) => ({
      id: receiptId(policy.id, i + 1),
      receiptKey: [policy.tenantId, policy.id, i + 1].join('|'),
      tenantId: policy.tenantId,
      polizaId: policy.id,
      clienteId: policy.clienteId,
      asesorId: policy.asesorId,
      aseguradoraId: policy.aseguradoraId,
      pais: policy.pais,
      moneda: policy.moneda,
      secuencia: i + 1,
      cuota: r.n,
      neta: r.neta,
      primaNeta: r.neta,
      gastosEmision: r.gastosEmision,
      gastosExpedicion: r.gastosEmision,
      gastosFinan: r.gastosFinan,
      gastosFinanciamiento: r.gastosFinan,
      otros: r.otros,
      ...documentedReceiptProjection(r),
      iva: r.iva,
      impuestosIVA: r.iva,
      monto: r.total,
      montoTotal: r.total,
      primaTotal: r.total,
      comAseguradora: r.comAseguradora,
      comVendedor: r.comVendedor,
      vence: r.vence,
      fechaLimite: r.fechaLimite,
      estado: String(r.vence) < today() ? 'Vencido' : 'Pendiente',
      fechaPago: null,
      metodo: null,
      conducto: policy.conducto || '',
      conciliado: false,
      carteraActiva: true,
      fuente: policy.fuente,
      operationId: policy.operationId
    }));
  }

  function documentedReceiptProjection(receipt) {
    const out = {};
    for (const key of ['cargoNoGravadoMonto','cargoNoGravadoConcepto','cargoNoGravadoDocumentRef',
      'fechaVencimientoContractual','vencimientoDocumentRef','fechaLimiteDocumentada']) {
      if (Object.prototype.hasOwnProperty.call(receipt || {}, key)) out[key] = receipt[key];
    }
    if (receipt && receipt.fechaVencimientoContractual) out.fechaVencimiento = receipt.fechaVencimientoContractual;
    return out;
  }

  function preserveOperationalLimit(target, prior) {
    if (target.fechaVencimientoContractual && prior.fechaVencimientoContractual &&
        !target.fechaLimiteDocumentada && prior.fechaLimite && prior.fechaLimite !== prior.fechaVencimientoContractual) {
      target.fechaLimite = prior.fechaLimite;
    }
    return target;
  }

  function syncReceipts(policy, opts) {
    opts = opts || {};
    const opId = opts.operationId || policy.operationId || operationId('rec');
    const existing = (S().where('recibosEsperados', c => c.polizaId === policy.id) || []).slice()
      .sort((a, b) => sequenceOf(a) - sequenceOf(b));
    const expected = expectedReceipts(policy);
    const used = new Set();
    const result = { inserted: [], updated: [], preserved: [], annulled: [], expected: expected.length, operationId: opId, collection: 'recibosEsperados' };

    function candidatesFor(seq) {
      return existing.filter(c => !used.has(c.id) && sequenceOf(c) === seq);
    }

    expected.forEach((target, index) => {
      const seq = index + 1;
      const candidates = candidatesFor(seq);
      const paid = candidates.find(isPaidReceipt);
      const reusable = paid || candidates[0];
      if (reusable) {
        used.add(reusable.id);
        if (isPaidReceipt(reusable)) {
          result.preserved.push(reusable.id);
        } else {
          const patch = Object.assign({}, preserveOperationalLimit(target, reusable), {
            id: reusable.id,
            estado: norm(reusable.estado) === 'vencido' || String(target.vence) < today() ? 'Vencido' : 'Pendiente',
            reportado: reusable.reportado || null,
            validadoReporte: !!reusable.validadoReporte,
            soporteNombre: reusable.soporteNombre || '',
            operationId: opId,
            actualizado: now()
          });
          S().update('recibosEsperados', reusable.id, patch);
          result.updated.push(reusable.id);
        }
        candidates.filter(x => x.id !== reusable.id && !isPaidReceipt(x)).forEach(x => {
          used.add(x.id);
          S().update('recibosEsperados', x.id, {
            estado: 'Anulado', carteraActiva: false, anuladoMotivo: 'duplicado_recibo_misma_secuencia',
            operationId: opId, actualizado: now()
          });
          result.annulled.push(x.id);
        });
      } else {
        const row = Object.assign({}, target, { operationId: opId, creado: now(), actualizado: now() });
        S().insert('recibosEsperados', row);
        used.add(row.id);
        result.inserted.push(row.id);
      }
    });

    existing.filter(c => !used.has(c.id) && !isPaidReceipt(c) && norm(c.estado) !== 'anulado').forEach(c => {
      S().update('recibosEsperados', c.id, {
        estado: 'Anulado', carteraActiva: false,
        anuladoMotivo: isActiveState(policy.estado) ? 'plan_pago_reemplazado' : 'poliza_sin_cartera',
        operationId: opId, actualizado: now()
      });
      result.annulled.push(c.id);
    });

    const expectedTotal = expected.reduce((s, c) => s + (+c.monto || 0), 0);
    result.expectedTotal = Orbit.primas.r2(expectedTotal);
    result.policyTotal = Orbit.primas.r2(+policy.primaTotal || +policy.prima || 0);
    result.totalMatches = Math.abs(result.expectedTotal - result.policyTotal) < 0.02;
    return result;
  }

  function portfolioId(receiptIdValue) { return 'car_' + clean(receiptIdValue); }
  function portfolioState(receipt) {
    const due = clean(receipt && (receipt.fechaLimite || receipt.vence || receipt.fechaVencimiento));
    const overdue = !!due && due < today();
    return { estado: overdue ? 'Vencido' : 'Pendiente', estadoOperativo: overdue ? 'pendiente_vencido' : 'futuro_pendiente', exigibilidad: overdue ? 'exigible' : 'futura' };
  }
  function syncPortfolio(policy, opts) {
    opts = opts || {};
    const opId = opts.operationId || policy.operationId || operationId('car');
    const receipts = (S().where('recibosEsperados', r => r.polizaId === policy.id) || []).filter(r => norm(r.estado) !== 'anulado');
    const existing = (S().where('carteraPrimas', r => r.polizaId === policy.id) || []).slice();
    const byReceipt = new Map(existing.filter(x => clean(x.reciboId)).map(x => [clean(x.reciboId), x]));
    const keep = new Set(), result = { inserted: [], updated: [], closed: [], expected: 0, operationId: opId, collection: 'carteraPrimas' };
    receipts.forEach(receipt => {
      const prior = byReceipt.get(clean(receipt.id));
      if (isPaidReceipt(receipt) || !isActiveState(policy.estado) || receipt.carteraActiva === false) {
        if (prior && prior.carteraActiva !== false) {
          S().update('carteraPrimas', prior.id, { carteraActiva: false, estado: 'Cerrada', estadoOperativo: 'cerrado_sin_saldo', exigibilidad: 'cerrada', operationId: opId, actualizado: now() });
          result.closed.push(prior.id);
        }
        return;
      }
      const st = portfolioState(receipt), id = prior ? prior.id : portfolioId(receipt.id);
      const row = Object.assign({}, prior || {}, {
        id, tenantId: policy.tenantId, polizaId: policy.id, reciboId: receipt.id, clienteId: policy.clienteId,
        asesorId: policy.asesorId, aseguradoraId: policy.aseguradoraId, pais: policy.pais, moneda: policy.moneda,
        secuencia: receipt.secuencia, cuota: receipt.cuota, monto: receipt.monto, montoTotal: receipt.montoTotal,
        primaTotal: receipt.montoTotal || receipt.monto, vence: receipt.vence, fechaLimite: receipt.fechaLimite || receipt.vence,
        fechaVencimiento: receipt.fechaLimite || receipt.vence, estado: st.estado, estadoOperativo: st.estadoOperativo,
        exigibilidad: st.exigibilidad, carteraTipo: 'cartera_activa', historicalExigible: false, carteraActiva: true,
        fuente: receipt.fuente || policy.fuente, operationId: opId, actualizado: now()
      }, documentedReceiptProjection(receipt));
      if (!prior) {
        row.creado = now(); row.saldoConciliado = false; row.estadoConciliacionSaldo = 'pendiente_conciliacion'; row.requiereValidacion = false;
        S().insert('carteraPrimas', row); result.inserted.push(id);
      } else { S().update('carteraPrimas', id, row); result.updated.push(id); }
      keep.add(id); result.expected += 1;
    });
    existing.filter(x => !keep.has(x.id) && x.carteraActiva !== false).forEach(x => {
      S().update('carteraPrimas', x.id, { carteraActiva: false, estado: 'Cerrada', estadoOperativo: isActiveState(policy.estado) ? 'cerrado_plan_reemplazado' : 'cerrado_poliza_no_activa', exigibilidad: 'cerrada', operationId: opId, actualizado: now() });
      result.closed.push(x.id);
    });
    return result;
  }

  function activityRow(policy,title,detail,opId){return{id:'act_'+clean(opId),tenantId:policy.tenantId,clienteId:policy.clienteId,asesorId:policy.asesorId,pais:policy.pais,tipo:'poliza',icon:'📑',fecha:today(),titulo:title,detalle:detail,operacionId:opId};}
  // Receipts that already carry money or a report of it. They are never rewritten.
  function settledReceipts(policyId){
    const paidIds=new Set((S().where('cobros',c=>c.polizaId===policyId)||[]).filter(isPaidReceipt).map(c=>clean(c.reciboId||c.receiptId)).filter(Boolean));
    return(S().where('recibosEsperados',c=>c.polizaId===policyId)||[]).filter(c=>norm(c.estado)!=='anulado'&&(receiptEditLocked(c)||paidIds.has(clean(c.id))));
  }
  // Correct the plan around the receipts already paid: what is left of the new
  // total is spread over the open receipts, keeping each tax and charge apart.
  function openTargets(policy,expected,settled){
    const cents=v=>Math.round((+v||0)*100),parts=['neta','gastosEmision','gastosFinan','otros','iva','cargoNoGravadoMonto'];
    const alias={gastosEmision:'gastosExpedicion',gastosFinan:'gastosFinanciamiento',iva:'impuestosIVA',neta:'primaNeta'};
    const seqs=settled.map(c=>sequenceOf(c)),outside=settled.filter(c=>sequenceOf(c)>expected.length);
    if(new Set(seqs).size!==seqs.length)throw new RangeError('correccion_recibos_pagados_repetidos');
    if(outside.length)throw new RangeError('correccion_pago_fuera_del_plan:'+outside.map(c=>sequenceOf(c)).sort((a,b)=>a-b).join(','));
    const open=expected.filter((_,i)=>!seqs.includes(i+1)),amount=c=>cents(c.monto!=null?c.monto:(c.montoTotal!=null?c.montoTotal:c.primaTotal));
    const total=expected.reduce((n,t)=>n+cents(t.monto),0),rest=total-settled.reduce((n,c)=>n+amount(c),0);
    if(rest<-1)throw new RangeError('correccion_pagos_superan_prima');
    if(!open.length){if(Math.abs(rest)>1)throw new RangeError('correccion_saldo_sin_recibo');return expected;}
    if(rest<=1)throw new RangeError('correccion_recibos_abiertos_sin_saldo');
    const planned=open.reduce((n,t)=>n+cents(t.monto),0);if(Math.abs(planned-rest)<=1)return expected;
    const read=(c,k)=>cents(c[k]!=null?c[k]:c[alias[k]]),wanted={};
    parts.forEach(k=>{wanted[k]=expected.reduce((n,t)=>n+cents(t[k]),0)-settled.reduce((n,c)=>n+read(c,k),0);});
    // A paid receipt without its breakdown cannot be subtracted by concept.
    if(parts.some(k=>wanted[k]<0)||parts.reduce((n,k)=>n+wanted[k],0)!==rest){
      parts.forEach(k=>{wanted[k]=Math.round(open.reduce((n,t)=>n+cents(t[k]),0)*rest/planned);});
      wanted.neta+=rest-parts.reduce((n,k)=>n+wanted[k],0);
    }
    const used=Object.fromEntries(parts.map(k=>[k,0])),bases=Object.fromEntries(parts.map(k=>[k,open.reduce((n,x)=>n+cents(x[k]),0)]));
    open.forEach((t,i)=>{const last=i===open.length-1;let sum=0;
      parts.forEach(k=>{const base=bases[k],share=last?wanted[k]-used[k]:Math.round(wanted[k]*(base?cents(t[k])/base:1/open.length));used[k]+=share;sum+=share;
        if(k!=='cargoNoGravadoMonto'||share||t[k]!=null)t[k]=share/100;if(alias[k])t[alias[k]]=share/100;});
      t.monto=t.montoTotal=t.primaTotal=sum/100;
      t.comAseguradora=Orbit.primas.r2(t.neta*(+policy.comAseguradoraPct||0)/100);t.comVendedor=Orbit.primas.r2(t.comAseguradora*(+policy.comVendedorPct||0)/100);});
    return expected;
  }
  function planReceipts(policy,opId,mutations,correction){
    const existing=(S().where('recibosEsperados',c=>c.polizaId===policy.id)||[]).slice().sort((a,b)=>sequenceOf(a)-sequenceOf(b)),settled=correction?settledReceipts(policy.id):[],settledIds=new Set(settled.map(c=>c.id)),keepReceipt=c=>isPaidReceipt(c)||settledIds.has(c.id),expected=settled.length?openTargets(policy,expectedReceipts(policy),settled):expectedReceipts(policy),used=new Set(),finalRows=new Map(existing.map(x=>[x.id,clone(x)]));
    const result={inserted:[],updated:[],preserved:[],annulled:[],expected:expected.length,operationId:opId,collection:'recibosEsperados'};
    const addUpdate=(id,patch)=>{mutations.push({action:'update',collection:'recibosEsperados',id,payload:patch});finalRows.set(id,Object.assign({},finalRows.get(id)||{},clone(patch)));};
    expected.forEach((target,index)=>{const seq=index+1,candidates=existing.filter(c=>!used.has(c.id)&&sequenceOf(c)===seq),paid=candidates.find(keepReceipt),reusable=paid||candidates[0];
      if(reusable){used.add(reusable.id);if(keepReceipt(reusable))result.preserved.push(reusable.id);else{const patch=Object.assign({},preserveOperationalLimit(target,reusable),{id:reusable.id,estado:norm(reusable.estado)==='vencido'||String(target.vence)<today()?'Vencido':'Pendiente',reportado:reusable.reportado||null,validadoReporte:!!reusable.validadoReporte,soporteNombre:reusable.soporteNombre||'',operationId:opId,actualizado:now()});addUpdate(reusable.id,patch);result.updated.push(reusable.id);}candidates.filter(x=>x.id!==reusable.id&&!keepReceipt(x)).forEach(x=>{used.add(x.id);addUpdate(x.id,{estado:'Anulado',carteraActiva:false,anuladoMotivo:'duplicado_recibo_misma_secuencia',operationId:opId,actualizado:now()});result.annulled.push(x.id);});}
      else{const row=Object.assign({},target,{operationId:opId,creado:now(),actualizado:now()});mutations.push({action:'insert',collection:'recibosEsperados',id:row.id,payload:row});finalRows.set(row.id,clone(row));used.add(row.id);result.inserted.push(row.id);}
    });
    existing.filter(c=>!used.has(c.id)&&!keepReceipt(c)&&norm(c.estado)!=='anulado').forEach(c=>{addUpdate(c.id,{estado:'Anulado',carteraActiva:false,anuladoMotivo:isActiveState(policy.estado)?'plan_pago_reemplazado':'poliza_sin_cartera',operationId:opId,actualizado:now()});result.annulled.push(c.id);});
    result.expectedTotal=Orbit.primas.r2(expected.reduce((s,c)=>{const kept=settled.find(x=>sequenceOf(x)===c.secuencia);return s+(+(kept||c).monto||0);},0));result.policyTotal=Orbit.primas.r2(+policy.primaTotal||+policy.prima||0);result.totalMatches=Math.abs(result.expectedTotal-result.policyTotal)<0.02;
    return{result,rows:[...finalRows.values()]};
  }
  function planPortfolio(policy,receipts,opId,mutations){
    const activeReceipts=[].concat(receipts||[]).filter(r=>norm(r.estado)!=='anulado'),existing=(S().where('carteraPrimas',r=>r.polizaId===policy.id)||[]).slice(),byReceipt=new Map(existing.filter(x=>clean(x.reciboId)).map(x=>[clean(x.reciboId),x])),keep=new Set(),result={inserted:[],updated:[],closed:[],expected:0,operationId:opId,collection:'carteraPrimas'};
    const update=(id,patch)=>mutations.push({action:'update',collection:'carteraPrimas',id,payload:patch});
    activeReceipts.forEach(receipt=>{const prior=byReceipt.get(clean(receipt.id));if(isPaidReceipt(receipt)||!isActiveState(policy.estado)||receipt.carteraActiva===false){if(prior)keep.add(prior.id);if(prior&&prior.carteraActiva!==false){update(prior.id,{carteraActiva:false,estado:'Cerrada',estadoOperativo:'cerrado_sin_saldo',exigibilidad:'cerrada',operationId:opId,actualizado:now()});result.closed.push(prior.id);}return;}
      const st=portfolioState(receipt),id=prior?prior.id:portfolioId(receipt.id),row=Object.assign({},prior||{},{id,tenantId:policy.tenantId,polizaId:policy.id,reciboId:receipt.id,clienteId:policy.clienteId,asesorId:policy.asesorId,aseguradoraId:policy.aseguradoraId,pais:policy.pais,moneda:policy.moneda,secuencia:receipt.secuencia,cuota:receipt.cuota,monto:receipt.monto,montoTotal:receipt.montoTotal,primaTotal:receipt.montoTotal||receipt.monto,vence:receipt.vence,fechaLimite:receipt.fechaLimite||receipt.vence,fechaVencimiento:receipt.fechaLimite||receipt.vence,estado:st.estado,estadoOperativo:st.estadoOperativo,exigibilidad:st.exigibilidad,carteraTipo:'cartera_activa',historicalExigible:false,carteraActiva:true,fuente:receipt.fuente||policy.fuente,operationId:opId,actualizado:now()});
      Object.assign(row,documentedReceiptProjection(receipt));
      if(!prior){row.creado=now();row.saldoConciliado=false;row.estadoConciliacionSaldo='pendiente_conciliacion';row.requiereValidacion=false;mutations.push({action:'insert',collection:'carteraPrimas',id,payload:row});result.inserted.push(id);}else{update(id,row);result.updated.push(id);}keep.add(id);result.expected+=1;
    });
    existing.filter(x=>!keep.has(x.id)&&x.carteraActiva!==false).forEach(x=>{update(x.id,{carteraActiva:false,estado:'Cerrada',estadoOperativo:isActiveState(policy.estado)?'cerrado_plan_reemplazado':'cerrado_poliza_no_activa',exigibilidad:'cerrada',operationId:opId,actualizado:now()});result.closed.push(x.id);});
    return result;
  }
  function buildAtomicWritePlan(prepared,raw,existing,opId,activityTitle,activityDetail,correction){
    const mutations=[{action:existing?'update':'insert',collection:'polizas',id:prepared.id,payload:prepared}];let vehicle=null;
    if(raw&&raw.vehiculo&&Object.keys(raw.vehiculo).some(k=>k!=='id'&&clean(raw.vehiculo[k]))){
      const prior=existing?(
        clean(raw.vehiculo.id)?S().get('vehiculos',clean(raw.vehiculo.id)):
        (S().all('vehiculos')||[]).find(v=>v&&v.polizaId===prepared.id&&norm(v.estado)!=='historico')
      ):null;
      vehicle=Object.assign({},prior||{},raw.vehiculo,{
        id:prior&&prior.id||clean(raw.vehiculo.id)||('veh_'+Date.now().toString(36)),
        tenantId:prepared.tenantId,clienteId:prepared.clienteId,polizaId:prepared.id,asesorId:prepared.asesorId,
        pais:prepared.pais,fuente:prepared.fuente,operationId:opId,actualizado:now()
      });
      if(!prior)vehicle.creado=now();
      mutations.push({action:prior?'update':'insert',collection:'vehiculos',id:vehicle.id,payload:vehicle});
    }
    const receiptPlan=planReceipts(prepared,opId,mutations,correction),portfolio=planPortfolio(prepared,receiptPlan.rows,opId,mutations),activity=activityRow(prepared,activityTitle,activityDetail,opId);mutations.push({action:'insert',collection:'actividades',id:activity.id,payload:activity});
    return{mutations,receiptRows:receiptPlan.rows,receipts:receiptPlan.result,portfolio,vehicle,activity};
  }

  function updateClientState(clientId) {
    if (!clientId || !A() || !A().deriveClientState) return null;
    const c = S().get('clientes', clientId);
    if (!c) return null;
    const state = A().deriveClientState(clientId);
    if (c.estadoOperativo !== state || c.estado !== state) {
      S().update('clientes', clientId, { estadoOperativo: state, estado: state, estadoActualizado: now() });
    }
    return state;
  }

  function recordActivity(policy, title, detail, opId) {
    try {
      S().insert('actividades', {
        id: 'act_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        tenantId: policy.tenantId, clienteId: policy.clienteId, asesorId: policy.asesorId,
        tipo: 'poliza', icon: '📑', fecha: today(), titulo: title, detalle: detail, operacionId: opId
      });
    } catch (e) {}
  }

  async function createPolicy(raw, options) {
    options=options||{};if(!canManagePolicies())return{ok:false,errors:['permiso_poliza_denegado']};if(!S()||typeof S().batchDurable!=='function')return{ok:false,errors:['contrato_atomico_no_disponible']};
    const opId=options.operationId||operationId('pol');let prepared,check,plan;
    try{prepared=preparePolicy(raw,null,opId);check=validatePolicy(prepared,'');}catch(error){if(documentedValidationError(error))return{ok:false,errors:[error.message],operationId:opId};throw error;}
    if(!check.ok)return Object.assign({ok:false,policy:prepared},check);
    prepared.policyKey=check.key;prepared.policyVersionKey=check.versionKey;prepared.requiereValidacion=check.warnings.length>0;prepared.validacion={estado:prepared.requiereValidacion?'REQUIERE_VALIDACION':'VALIDADA_EN_CAPTURA',alertas:check.warnings,fecha:now()};prepared.historial=[].concat(prepared.historial||[],[{icon:'✳',fecha:today(),t:'Emisión de póliza',d:'Alta desde plataforma · operación '+opId}]);
    try{plan=buildAtomicWritePlan(prepared,raw,null,opId,'Póliza creada: '+prepared.numero,prepared.ramo+' · '+prepared.moneda+' '+prepared.primaTotal);}catch(error){if(documentedValidationError(error))return{ok:false,errors:[error.message],operationId:opId};throw error;}
    try{await S().batchDurable(plan.mutations,{requestId:opId,timeoutMs:25000});try{await updateClientState(prepared.clienteId);}catch(ignore){}try{if(A()&&A().audit)A().audit('crear_con_recibos','polizas',prepared.id,null,prepared,options.motivo||'Alta operativa de póliza',{operacionId:opId,recibos:plan.receipts,cartera:plan.portfolio,atomicServerCommit:true});}catch(ignore){}return{ok:true,policy:prepared,receipts:plan.receipts,portfolio:plan.portfolio,vehicle:plan.vehicle,warnings:check.warnings,operationId:opId,atomicServerCommit:true};}
    catch(error){return{ok:false,errors:['operacion_atomica_no_confirmada'],error:String(error&&(error.code||error.message||error)),policy:prepared,operationId:opId};}
  }

  function documentedValidationError(error) {
    return !!(error && /^(?:(cargo_no_gravado_|calendario_documentado_)[a-z_]+|correccion_[a-z_]+(?::[\d,]+)?)(?![\s\S])/.test(error.message || ''));
  }

  // Renewal classification is metadata, never a financial re-materialization.
  function isRenewabilityOnlyPatch(patch) {
    return !!patch && !Array.isArray(patch) && Object.keys(patch).length === 1 &&
      Object.prototype.hasOwnProperty.call(patch, 'renovable') &&
      (patch.renovable === true || patch.renovable === false || patch.renovable === null);
  }

  function isAdvisorMetadataPatch(patch) {
    return !!patch && !Array.isArray(patch) && Object.prototype.hasOwnProperty.call(patch,'asesorId') &&
      !!clean(patch.asesorId) && Object.keys(patch).every(key=>key==='asesorId'||key==='renovable') &&
      (!Object.prototype.hasOwnProperty.call(patch,'renovable')||[true,false,null].includes(patch.renovable));
  }

  async function correctAdvisorAssignment(spec, options) {
    options = options || {}; spec = spec || {};
    if (norm(role()) !== 'direccion' || !canManagePolicies())
      return { ok: false, errors: ['CORRECTION_DIRECTION_REQUIRED'] };
    if (!S() || typeof S().correctAdvisorAssignment !== 'function')
      return { ok: false, errors: ['CORRECTION_TRANSPORT_UNAVAILABLE'] };
    if (spec.version !== 1 || !['preview', 'commit'].includes(spec.operation))
      return { ok: false, errors: ['INVALID_CORRECTION_OPERATION'] };
    const requestId = clean(options.requestId || options.operationId ||
      (spec.operation === 'commit' && /^[a-f0-9]{64}$/i.test(clean(spec.expectedPreviewDigest))
        ? 'advcorr_' + clean(spec.expectedPreviewDigest).slice(0, 40) : ''));
    try {
      const result = await S().correctAdvisorAssignment(clone(spec), { requestId });
      if (!result || result.ok !== true || result.serverOwned !== true ||
          result.schemaVersion !== 'gravicentra-advisor-assignment-correction-v1' ||
          result.financialWrites !== 0 || !/^[a-f0-9]{64}$/i.test(clean(result.previewDigest)))
        return { ok: false, errors: ['CORRECTION_SERVER_PROOF_REQUIRED'], operationId: requestId };
      if (spec.operation === 'preview' && (result.readOnly !== true || !Array.isArray(result.expectedBefore) ||
          !Array.isArray(result.changes) || !result.changes.length || !result.preservationFingerprints))
        return { ok: false, errors: ['CORRECTION_SERVER_PROOF_REQUIRED'], operationId: requestId };
      if (spec.operation === 'commit' && (result.committed !== true || result.canonicalReadback !== true ||
          result.preservationVerified !== true || result.previewDigest !== spec.expectedPreviewDigest))
        return { ok: false, errors: ['CORRECTION_READBACK_MISMATCH'], operationId: requestId };
      return Object.assign({}, result, { operationId: result.requestId || requestId });
    } catch (error) {
      return { ok: false, errors: [String(error && error.details && error.details.reason || 'CORRECTION_NOT_CONFIRMED')],
        error: String(error && (error.message || error.code) || error), operationId: requestId };
    }
  }

  // An already issued cancellation is a documented state change of this exact
  // policy. It never normalizes its premium or regenerates financial records.
  // This method deliberately precedes the generic comparison/refinement path.
  async function registerEffectiveCancellation(id, input, options) {
    options = options || {}; input = input || {};
    const opId = options.operationId || operationId('polcan');
    const hold = code => ({ok:false,errors:[code],operationId:opId});
    if (!canRegisterEffectiveCancellation()) return hold('permiso_cancelacion_denegado');
    if (!S() || typeof S().batchDurable !== 'function') return hold('contrato_atomico_no_disponible');
    const current = S().get('polizas', id);
    if (!current) return hold('poliza_no_encontrada');
    const before = clone(current), client = S().get('clientes', before.clienteId);
    if (!clean(tenantId()) || clean(before.tenantId) !== clean(tenantId()) || !client ||
        clean(client.id) !== clean(before.clienteId) || !clean(before.pais) ||
        clean(client.pais) !== clean(before.pais) ||
        (client.tenantId && clean(client.tenantId) !== clean(before.tenantId)) ||
        !A() || typeof A().canView !== 'function' ||
        !A().canView('polizas', before, 'polizas') || !A().canView('clientes', client, 'cliente360'))
      return hold('cancelacion_identidad_fuera_alcance');
    const fields = ['fechaCancelacion','motivoCancelacion','cancelacionDocumentoRef','referenciaCancelacion'];
    if (Object.keys(input).some(key => !fields.includes(key))) return hold('cancelacion_campos_no_autorizados');
    if (options.issuedConfirmed !== true) return hold('cancelacion_emision_requerida');
    if (!['vigente','porrenovar','vencida','requierevalidacion','cancelada'].includes(norm(before.estado)))
      return hold('cancelacion_estado_invalido');
    const patch = {estado:'Cancelada'};
    fields.forEach(key => { patch[key] = clean(input[key]); });
    const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
    if (!validDate(patch.fechaCancelacion) || patch.fechaCancelacion > today()) return hold('cancelacion_fecha_invalida');
    const start = clean(before.vigenciaInicio || before.vigenciaIni), end = clean(before.vigenciaFin);
    if (!validDate(start) || !validDate(end) || patch.fechaCancelacion < start || patch.fechaCancelacion > end)
      return hold('cancelacion_fecha_fuera_vigencia');
    if (!patch.motivoCancelacion) return hold('cancelacion_motivo_requerido');
    if (!patch.cancelacionDocumentoRef) return hold('cancelacion_documento_requerido');
    if (!patch.referenciaCancelacion) return hold('cancelacion_referencia_requerida');
    if (norm(before.estado) === 'cancelada') {
      if (fields.every(key => clean(before[key]) === patch[key]))
        return {ok:false,alreadyRecorded:true,errors:['cancelacion_ya_registrada'],operationId:opId};
      // Legacy cancelled records may be completed, but known documentary facts
      // cannot silently be replaced by a new cancellation registration.
      if (fields.some(key => clean(before[key]) && clean(before[key]) !== patch[key]) ||
          (clean(before.cancellationDate) && clean(before.cancellationDate) !== patch.fechaCancelacion) ||
          (clean(before.cancellationReason) && clean(before.cancellationReason) !== patch.motivoCancelacion))
        return hold('cancelacion_existente_difiere');
    }
    const finalPolicy = Object.assign({},before,patch);
    const activity = activityRow(finalPolicy,'Cancelación efectiva registrada: '+(before.numero||id),
      patch.fechaCancelacion+' · '+patch.motivoCancelacion+' · Referencia: '+patch.referenciaCancelacion+
      ' · Soporte: '+patch.cancelacionDocumentoRef,opId);
    activity.polizaId = id;
    try {
      const result = await S().batchDurable([
        {action:'update',collection:'polizas',id,payload:patch},
        {action:'insert',collection:'actividades',id:activity.id,payload:activity}
      ],{requestId:opId,policyCancellationOnly:true});
      if (!result || result.canonicalReadback !== true) throw Error('PRODUCT_SERVER_CANONICAL_READBACK_REQUIRED');
      const readback = S().get('polizas',id);
      if (!readback || Object.keys(patch).some(key => readback[key] !== patch[key]))
        throw Error('PRODUCT_CANCELLATION_READBACK_MISMATCH');
      return {ok:true,cancellationEffective:true,policy:clone(readback),operationId:opId,
        receipts:{preserved:true},portfolio:{preserved:true},atomicServerCommit:true,canonicalReadback:true};
    } catch (error) {
      return {ok:false,errors:['operacion_atomica_no_confirmada'],
        error:String(error&&(error.code||error.message||error)),operationId:opId};
    }
  }

  // Someone may have registered a payment after this screen loaded. Read the
  // receipts again before rewriting them; without that proof nothing is saved.
  async function receiptsConfirmed(policyId) {
    const store=S();if(!store||typeof store._refreshPolicyRelated!=='function')return true;
    try{await store._refreshPolicyRelated(policyId);return true;}catch(ignore){return false;}
  }

  async function updatePolicy(id, patch, options) {
    options=options||{};if(!canManagePolicies())return{ok:false,errors:['permiso_poliza_denegado']};if(!S()||typeof S().batchDurable!=='function')return{ok:false,errors:['contrato_atomico_no_disponible']};
    const current=S().get('polizas',id);if(!current)return{ok:false,errors:['poliza_no_encontrada']};
    const before=clone(current),opId=options.operationId||operationId('polupd');
    if (patch && (['fechaCancelacion','motivoCancelacion','cancelacionDocumentoRef','referenciaCancelacion'].some(key=>Object.prototype.hasOwnProperty.call(patch,key)) ||
        (norm(patch.estado)==='cancelada' && norm(before.estado)!=='cancelada')))
      return {ok:false,errors:['cancelacion_usar_ficha_efectiva'],operationId:opId};
    // A vehicle-data correction is NOT a policy premium/receipt renewal.
    // Keep its existing canonical vehicle identity and relationship; write only
    // the vehicle and one audit activity through the same durable server path.
    // This avoids requiring Cobros permission merely to correct a car field,
    // and prevents any incidental receipt/portfolio regeneration.
    if(patch&&Object.keys(patch).length===1&&patch.vehiculo&&typeof patch.vehiculo==='object'&&!Array.isArray(patch.vehiculo)){
      if(!clean(options.motivo))return{ok:false,errors:['motivo_requerido'],operationId:opId};
      const input=patch.vehiculo,vehicleId=clean(input.id);
      const prior=vehicleId&&S().get('vehiculos',vehicleId);
      if(!prior||clean(prior.polizaId)!==clean(id)||
         (prior.tenantId&&clean(prior.tenantId)!==clean(before.tenantId))||
         (prior.clienteId&&clean(prior.clienteId)!==clean(before.clienteId))||
         (prior.pais&&clean(prior.pais)!==clean(before.pais)))
        return{ok:false,errors:['vehiculo_vinculo_canonico_invalido'],operationId:opId};
      const editable=new Set(['marca','linea','anio','placa','uso','color','chasis','vin','motor','inciso','sumaAsegurada','concepto','descripcion']);
      if(Object.keys(input).some(key=>key!=='id'&&!editable.has(key)))
        return{ok:false,errors:['vehiculo_campos_no_autorizados'],operationId:opId};
      const changed={};
      for(const key of editable)if(Object.prototype.hasOwnProperty.call(input,key)&&
         JSON.stringify(input[key])!==JSON.stringify(prior[key]))changed[key]=input[key];
      if(!Object.keys(changed).length)return{ok:false,errors:['poliza_sin_cambios'],operationId:opId};
      const activity=activityRow(before,'Datos de vehículo actualizados: '+(before.numero||id),options.motivo,opId);
      const mutations=[
        {action:'update',collection:'vehiculos',id:vehicleId,payload:Object.assign(changed,{operationId:opId,actualizado:now()})},
        {action:'insert',collection:'actividades',id:activity.id,payload:activity}
      ];
      try{
        await S().batchDurable(mutations,{requestId:opId,timeoutMs:25000});
        return{ok:true,policy:before,vehicle:Object.assign({},prior,changed),operationId:opId,
          receipts:{preserved:true},portfolio:{preserved:true},vehicleOnly:true,atomicServerCommit:true};
      }catch(error){return{ok:false,errors:['operacion_atomica_no_confirmada'],
        error:String(error&&(error.code||error.message||error)),operationId:opId};}
    }
    if (isRenewabilityOnlyPatch(patch)) {
      if (!clean(options.motivo)) return {ok:false,errors:['motivo_requerido'],operationId:opId};
      if (before.renovable === patch.renovable) return {ok:false,errors:['renovabilidad_sin_cambios'],operationId:opId};
      const renewal = { renovable: patch.renovable };
      const finalPolicy = Object.assign({}, before, renewal);
      const activity = activityRow(finalPolicy,'Renovabilidad actualizada: '+(before.numero||before.id),
        options.motivo,opId);
      const mutations = [
        {action:'update',collection:'polizas',id,payload:renewal},
        {action:'insert',collection:'actividades',id:activity.id,payload:activity}
      ];
      try {
        await S().batchDurable(mutations,{requestId:opId,policyRenewabilityOnly:true});
        return {ok:true,policy:finalPolicy,operationId:opId,
          receipts:{preserved:true},portfolio:{preserved:true},vehicle:null,
          renewabilityOnly:true,atomicServerCommit:true};
      } catch (error) {
        return {ok:false,errors:['operacion_atomica_no_confirmada'],
          error:String(error&&(error.code||error.message||error)),operationId:opId};
      }
    }
    if(isAdvisorMetadataPatch(patch)){
      if(!clean(options.motivo))return{ok:false,errors:['motivo_requerido'],operationId:opId};
      const metadata={};
      if(clean(patch.asesorId)!==clean(before.asesorId))metadata.asesorId=clean(patch.asesorId);
      if(Object.prototype.hasOwnProperty.call(patch,'renovable')&&patch.renovable!==before.renovable)metadata.renovable=patch.renovable;
      if(!Object.keys(metadata).length)return{ok:false,errors:['poliza_sin_cambios'],operationId:opId};
      // Preserve the existing assignment lock after payment. This path removes
      // unintended financial normalization; it does not expand business rights.
      const paid=(S().where('cobros',c=>c.polizaId===id)||[]).filter(isPaidReceipt);
      if(metadata.asesorId&&paid.length)return{ok:false,errors:['pagos_existentes_requieren_endoso'],lockedChanges:['asesorId'],paidReceipts:paid.map(c=>c.id),operationId:opId};
      if(!metadata.asesorId)return updatePolicy(id,{renovable:metadata.renovable},options);
      const finalPolicy=Object.assign({},before,metadata),activity=activityRow(finalPolicy,
        'Responsable de póliza actualizado: '+(before.numero||id),options.motivo,opId);
      try{
        await S().batchDurable([{action:'update',collection:'polizas',id,payload:metadata},
          {action:'insert',collection:'actividades',id:activity.id,payload:activity}],
          {requestId:opId,policyMetadataOnly:true});
        return{ok:true,policy:finalPolicy,operationId:opId,receipts:{preserved:true},
          portfolio:{preserved:true},vehicle:null,metadataOnly:true,atomicServerCommit:true};
      }catch(error){return{ok:false,errors:['operacion_atomica_no_confirmada'],
        error:String(error&&(error.code||error.message||error)),operationId:opId};}
    }
    if(!await receiptsConfirmed(id))return{ok:false,errors:['recibos_actuales_no_confirmados'],operationId:opId};
    let merged;try{merged=preparePolicy(Object.assign({},current,patch||{},{id}),current,opId);}catch(error){if(documentedValidationError(error))return{ok:false,errors:[error.message],operationId:opId};throw error;}
    const changedCritical=Object.keys(patch||{}).filter(k=>CRITICAL_FIELDS.has(k)&&!sameDatum(k,before[k],merged[k])),paidReceipts=[...(S().where('cobros',c=>c.polizaId===id)||[]).filter(isPaidReceipt),...(S().where('recibosEsperados',c=>c.polizaId===id)||[]).filter(receiptEditLocked)],lockedChanges=changedCritical.filter(k=>LOCKED_AFTER_PAYMENT.has(k)),reactivatingWithPayments=paidReceipts.length&&!isActiveState(before.estado)&&isActiveState(merged.estado);
    // With payments applied the plan changes only as an explicit correction that
    // keeps every paid receipt; whom and where the money belongs to does not.
    const correcting=paidReceipts.length>0&&(lockedChanges.length>0||reactivatingWithPayments),identityChanges=lockedChanges.filter(k=>PAYMENT_IDENTITY.has(k));
    if(correcting&&identityChanges.length)return{ok:false,errors:['correccion_requiere_retirar_pago'],lockedChanges:identityChanges,correctable:false,paidReceipts:paidReceipts.map(c=>c.id)};
    if(correcting&&options.correctPlanWithPayments!==true)return{ok:false,errors:['pagos_existentes_requieren_endoso'],lockedChanges,correctable:true,paidReceipts:paidReceipts.map(c=>c.id)};
    if(correcting&&clean(options.motivo).length<5)return{ok:false,errors:['motivo_requerido'],changedCritical,operationId:opId};
    if(!clean(options.motivo))return{ok:false,errors:['motivo_requerido'],changedCritical};
    const check=validatePolicy(merged,id);if(!check.ok)return Object.assign({ok:false,policy:merged},check);merged.policyKey=check.key;merged.policyVersionKey=check.versionKey;merged.requiereValidacion=check.warnings.length>0;merged.validacion={estado:merged.requiereValidacion?'REQUIERE_VALIDACION':'VALIDADA_EN_CAPTURA',alertas:check.warnings,fecha:now()};merged.historial=[].concat(current.historial||[],[{icon:'✏',fecha:today(),t:'Actualización de póliza',d:(options.motivo||'Actualización')+(changedCritical.length?' · '+changedCritical.join(', '):'')}]);
    let plan;try{plan=buildAtomicWritePlan(merged,patch||{},current,opId,(correcting?'Plan corregido conservando los pagos: ':'Póliza actualizada: ')+merged.numero,options.motivo||'Actualización operativa',correcting);}catch(error){if(documentedValidationError(error))return{ok:false,errors:[error.message],operationId:opId};throw error;}
    if(options.previewOnly===true)return{ok:true,preview:true,correcting,policy:merged,before,receipts:plan.receipts,receiptsBefore:clone((S().where('recibosEsperados',c=>c.polizaId===id)||[]).filter(c=>norm(c.estado)!=='anulado').sort((a,b)=>sequenceOf(a)-sequenceOf(b))),receiptsAfter:clone(plan.receiptRows.filter(c=>norm(c.estado)!=='anulado').sort((a,b)=>sequenceOf(a)-sequenceOf(b))),warnings:check.warnings,operationId:opId};
    try{await S().batchDurable(plan.mutations,{requestId:opId,timeoutMs:25000});try{await updateClientState(before.clienteId);if(merged.clienteId!==before.clienteId)await updateClientState(merged.clienteId);}catch(ignore){}try{if(A()&&A().audit)A().audit('actualizar_con_recibos','polizas',id,before,merged,options.motivo,{operacionId:opId,recibos:plan.receipts,cartera:plan.portfolio,camposCriticos:changedCritical,atomicServerCommit:true});}catch(ignore){}return{ok:true,policy:merged,receipts:plan.receipts,portfolio:plan.portfolio,vehicle:plan.vehicle,warnings:check.warnings,operationId:opId,atomicServerCommit:true};}
    catch(error){return{ok:false,errors:['operacion_atomica_no_confirmada'],error:String(error&&(error.code||error.message||error)),operationId:opId};}
  }

  function receiptEditLocked(receipt) {
    const op=norm(receipt&&receipt.estadoOperativo);
    return isPaidReceipt(receipt)||!!(receipt&&receipt.conciliado)||!!(receipt&&receipt.conciliadoPago)||op==='pagoreportado'||!!clean(receipt&&receipt.fechaPagoReportada)||!!clean(receipt&&receipt.reportado);
  }
  async function updateReceipt(receiptIdValue, patch, options) {
    options=options||{};patch=patch||{};
    if(!canManagePolicies())return{ok:false,errors:['permiso_poliza_denegado']};
    if(!S()||typeof S().batchDurable!=='function')return{ok:false,errors:['contrato_atomico_no_disponible']};
    const id=clean(receiptIdValue),shown=S().get('recibosEsperados',id);
    if(!shown)return{ok:false,errors:['recibo_no_encontrado']};
    if(!await receiptsConfirmed(shown.polizaId))return{ok:false,errors:['recibos_actuales_no_confirmados']};
    const current=S().get('recibosEsperados',id);if(!current)return{ok:false,errors:['recibo_no_encontrado']};
    if(receiptEditLocked(current))return{ok:false,errors:['recibo_con_evidencia_pago_protegido']};
    const reason=clean(options.motivo||options.reason);if(reason.length<5)return{ok:false,errors:['motivo_requerido']};
    const policy=S().get('polizas',current.polizaId);if(!policy)return{ok:false,errors:['poliza_no_encontrada']};
    if(['cargoNoGravadoMonto','cargoNoGravadoConcepto','cargoNoGravadoDocumentRef','fechaVencimientoContractual','vencimientoDocumentRef','vencimientosDocumentados'].some(k=>Object.prototype.hasOwnProperty.call(patch,k)))return{ok:false,errors:['condicion_contractual_editar_desde_poliza']};
    const allowed=['serie','numeroReciboFuente','fechaLimite','primaNeta','gastosExpedicion','gastosFinanciamiento','descuento','impuestosIVA','primaTotal'],nextPatch={};
    allowed.forEach(k=>{if(Object.prototype.hasOwnProperty.call(patch,k))nextPatch[k]=patch[k];});
    const numeric=['primaNeta','gastosExpedicion','gastosFinanciamiento','descuento','impuestosIVA','primaTotal'];
    for(const k of numeric){if(Object.prototype.hasOwnProperty.call(nextPatch,k)){const n=Number(nextPatch[k]);if(!Number.isFinite(n))return{ok:false,errors:['recibo_valor_invalido:'+k]};nextPatch[k]=n;}}
    // Keep proven aliases of an explicitly edited amount coherent; a date-only
    // edit never manufactures a financial value or changes an untouched amount.
    for(const [canonical,legacy] of [['primaNeta','neta'],['gastosExpedicion','gastosEmision'],['gastosFinanciamiento','gastosFinan'],['impuestosIVA','iva']]){if(Object.prototype.hasOwnProperty.call(nextPatch,canonical))nextPatch[legacy]=nextPatch[canonical];}
    if(Object.prototype.hasOwnProperty.call(nextPatch,'fechaLimite')){const d=clean(nextPatch.fechaLimite);try{Orbit.primas.fechaCivilDocumentada(d);}catch(error){return{ok:false,errors:['recibo_fecha_invalida']};}nextPatch.fechaLimite=d;if(!current.fechaVencimientoContractual){nextPatch.vence=d;nextPatch.fechaVencimiento=d;}}
    if(Object.prototype.hasOwnProperty.call(nextPatch,'primaTotal')){nextPatch.montoTotal=Number(nextPatch.primaTotal);nextPatch.monto=Number(nextPatch.primaTotal);}
    const opId=options.operationId||operationId('recedit');nextPatch.operationId=opId;nextPatch.actualizado=now();
    const next=Object.assign({},current,nextPatch),mutations=[{action:'update',collection:'recibosEsperados',id,payload:nextPatch}];
    const portfolio=(S().where('carteraPrimas',r=>r&&clean(r.reciboId)===id)||[])[0]||null;
    let portfolioPatch=null;
    const affectsPortfolio=['fechaLimite','primaNeta','gastosExpedicion','gastosFinanciamiento','descuento','impuestosIVA','primaTotal'].some(k=>Object.prototype.hasOwnProperty.call(nextPatch,k));
    if(portfolio&&portfolio.carteraActiva!==false&&affectsPortfolio){const st=portfolioState(next),total=next.primaTotal!=null?Number(next.primaTotal):Number(next.montoTotal!=null?next.montoTotal:next.monto)||0;portfolioPatch={fechaLimite:next.fechaLimite||next.vence,vence:next.fechaVencimientoContractual||next.fechaLimite||next.vence,fechaVencimiento:next.fechaVencimientoContractual||next.fechaLimite||next.vence,monto:total,montoTotal:total,primaTotal:total,estado:st.estado,estadoOperativo:st.estadoOperativo,exigibilidad:st.exigibilidad,operationId:opId,actualizado:now(),...documentedReceiptProjection(next)};mutations.push({action:'update',collection:'carteraPrimas',id:portfolio.id,payload:portfolioPatch});}
    const activityId=('act_'+opId).slice(0,250);mutations.push({action:'insert',collection:'actividades',id:activityId,payload:{id:activityId,tenantId:current.tenantId||tenantId(),clienteId:current.clienteId,asesorId:current.asesorId,pais:current.pais||policy.pais,tipo:'recibo',icon:'🧾',fecha:today(),titulo:'Recibo actualizado',detalle:'Edición individual controlada · '+(current.serie||current.cuota||id),polizaId:current.polizaId,reciboId:id,operationId:opId,motivo:reason}});
    try{await S().batchDurable(mutations,{requestId:opId,timeoutMs:25000});const persisted=S().get('recibosEsperados',id);if(!persisted)return{ok:false,errors:['recibo_edit_readback_missing']};return{ok:true,receipt:clone(persisted),portfolio:portfolio?clone(S().get('carteraPrimas',portfolio.id)):null,operationId:opId,atomicServerCommit:true};}
    catch(error){return{ok:false,errors:['recibo_edit_commit_failed'],error:String(error&&(error.code||error.message)||error),operationId:opId};}
  }

  function applyPayment(receiptIdValue, payment, options) {
    options = options || {};
    if (!canApplyPayments()) return { ok: false, errors: ['permiso_cobro_denegado'] };
    const c = S().get('cobros', receiptIdValue);
    if (!c) return { ok: false, errors: ['cobro_no_encontrado'] };
    if (isPaidReceipt(c)) return { ok: true, alreadyApplied: true, receipt: c };
    return { ok: false, errors: ['cobro_no_confirmado_por_backend'], contract: 'Cobros 10.10.2' };
  }

  function createReconciliationProposal(receiptIdValue, input) {
    if (!canApplyPayments()) return { ok: false, errors: ['permiso_conciliacion_denegado'] };
    const c = S().get('cobros', receiptIdValue);
    if (!c || !isPaidReceipt(c)) return { ok: false, errors: ['cobro_confirmado_requerido'] };
    return { ok: false, errors: ['ledger_run_requerido'], contract: 'Cobros 10.10.2', cobroId: c.id };
  }

  async function linkVehicleToPolicy(vehicleIdValue, policyIdValue, options) {
    options = options || {};
    if (!canManagePolicies()) return { ok: false, errors: ['permiso_poliza_denegado'] };
    if (!S() || typeof S().batchDurable !== 'function') return { ok: false, errors: ['contrato_atomico_no_disponible'] };
    const vehicleId = clean(vehicleIdValue), policyId = clean(policyIdValue);
    const source = S().get('vehiculos', vehicleId), policy = S().get('polizas', policyId);
    if (!source || !policy) return { ok: false, errors: [!source ? 'vehiculo_no_encontrado' : 'poliza_no_encontrada'] };
    if (clean(source.clienteId) !== clean(policy.clienteId)) return { ok: false, errors: ['vehiculo_cliente_no_coincide'] };
    if (clean(source.polizaId) === policyId) return { ok: true, alreadyLinked: true, vehicle: normalizeVehicle(source), vehicleId: source.id, policyId };
    const reason = clean(options.motivo || options.reason);
    if (!reason) return { ok: false, errors: ['motivo_requerido'] };
    const historicalPolicyId = clean(source.polizaId);
    const stableSuffix = (policyId + '_' + vehicleId).replace(/[^A-Za-z0-9._:-]+/g, '_').slice(0, 220);
    const targetId = historicalPolicyId ? ('vehrel_' + stableSuffix) : vehicleId;
    const existingTarget = S().get('vehiculos', targetId);
    if (existingTarget && clean(existingTarget.polizaId) === policyId && clean(existingTarget.versionOfVehicleId || existingTarget.id) === clean(historicalPolicyId ? vehicleId : targetId)) {
      return { ok: true, alreadyLinked: true, vehicle: normalizeVehicle(existingTarget), vehicleId: existingTarget.id, policyId, historyPreserved: true };
    }
    if (existingTarget && targetId !== vehicleId) return { ok: false, errors: ['vehicle_relation_id_conflict'] };
    const opId = options.operationId || operationId('vehlink');
    const normalized = normalizeVehicle(source);
    const payload = Object.assign({}, source, normalized, {
      id: targetId,
      tenantId: policy.tenantId || source.tenantId,
      clienteId: policy.clienteId,
      polizaId: policy.id,
      asesorId: policy.asesorId || source.asesorId,
      aseguradoraId: policy.aseguradoraId || source.aseguradoraId,
      pais: policy.pais || source.pais,
      operationId: opId,
      actualizado: now(),
      relationKind: historicalPolicyId ? 'versioned_policy_relation' : 'direct_policy_relation',
      versionOfVehicleId: historicalPolicyId ? vehicleId : clean(source.versionOfVehicleId),
      relationSourcePolicyId: historicalPolicyId,
      relationTargetPolicyId: policy.id
    });
    if (historicalPolicyId) payload.creado = now();
    const mutations = [{ action: historicalPolicyId ? 'insert' : 'update', collection: 'vehiculos', id: targetId, payload }];
    const activityId = ('act_' + opId).slice(0, 250);
    mutations.push({ action: 'insert', collection: 'actividades', id: activityId, payload: {
      id: activityId, tenantId: policy.tenantId, clienteId: policy.clienteId, asesorId: policy.asesorId,
      tipo: 'vehiculo', icon: '🚘', fecha: today(), titulo: 'Vehículo vinculado a póliza',
      detalle: 'Relación explícita por IDs físicos · vehículo ' + targetId + ' · póliza ' + policy.id,
      polizaId: policy.id, vehiculoId: targetId, sourceVehicleId: vehicleId, sourcePolicyId: historicalPolicyId,
      operationId: opId, motivo: reason
    }});
    try {
      await S().batchDurable(mutations, { requestId: opId, timeoutMs: 25000 });
      const persisted = S().get('vehiculos', targetId);
      if (!persisted || clean(persisted.polizaId) !== policy.id || clean(persisted.clienteId) !== clean(policy.clienteId)) return { ok: false, errors: ['vehicle_link_readback_failed'] };
      try { if (A() && A().audit) A().audit('vincular_vehiculo_poliza', 'vehiculos', targetId, historicalPolicyId ? null : source, persisted, reason, { operationId: opId, sourceVehicleId: vehicleId, sourcePolicyId: historicalPolicyId, targetPolicyId: policy.id, historyPreserved: true }); } catch (ignore) {}
      return { ok: true, vehicle: normalizeVehicle(persisted), vehicleId: targetId, policyId: policy.id, sourceVehicleId: vehicleId, sourcePolicyId: historicalPolicyId, historyPreserved: true, atomicServerCommit: true, operationId: opId };
    } catch (error) {
      return { ok: false, errors: ['vehicle_link_commit_failed'], error: String(error && (error.code || error.message) || error), operationId: opId };
    }
  }

  return {
    ACTIVE, isActiveState, isPaidReceipt, canManagePolicies, canRegisterEffectiveCancellation, registerEffectiveCancellation, canApplyPayments,
    canonicalPolicyKey, policyVersionKey, validatePolicy, preparePolicy, normalizeVehicle, expectedReceipts, syncReceipts, syncPortfolio, buildAtomicWritePlan,
    createPolicy, updatePolicy, correctAdvisorAssignment, linkVehicleToPolicy, updateReceipt, receiptEditLocked, applyPayment, createReconciliationProposal, updateClientState,
    receiptId, sequenceOf, installmentsForFrequency, policyCurrencies
  };
})();

