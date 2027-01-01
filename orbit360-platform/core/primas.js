/* ============================================================
   Orbit 360 · Motor de primas y recibos
   ------------------------------------------------------------
   Desglose de prima (confirmado con pólizas reales SIGA-GT):
     Prima Neta
   + Gastos de Expedición (emisión)
   + Gastos Financieros  = recargo por fraccionamiento (% sobre neta,
                            SOLO si el pago es fraccionado)
   + Otros (asistencias / cargos adicionales)
   = Base gravable
   + IVA (% configurable por país: GT 12% · CO 19%)
   = PRIMA TOTAL
   Validación del ejemplo GT:
     neta 15095.36 + GFin 754.77 (5%) + IVA 1902.02 (12% de 15850.13)
     = 17752.15  ·  /12 cuotas = 1479.35
   ------------------------------------------------------------
   Generación de recibos por forma de pago:
     · Contado / Tarjeta de crédito / Visa Cuotas al contado → 1 recibo
       (SIN recargo financiero).
     · Fraccionado (Mensual=12, Bimestral=6, Trimestral=4,
       Cuatrimestral=3, Semestral=2) → N recibos, prorrateados,
       CON recargo financiero. El residuo de redondeo se ajusta en
       el último recibo para cuadrar exacto con la prima total.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.primas = (function () {

  // cuotas por frecuencia de pago
  const FRECUENCIAS = {
    'Contado': 1, 'Anual': 1, 'Semestral': 2, 'Cuatrimestral': 3,
    'Trimestral': 4, 'Bimestral': 6, 'Mensual': 12
  };
  const FORMAS_PAGO = ['Tarjeta de crédito', 'Visa Cuotas', 'Transferencia', 'Efectivo', 'Domiciliado', 'Cheque'];
  const CONDUCTOS = ['CAT (cargo automático)', 'Cobro directo del intermediario', 'Cobro de la aseguradora'];

  function cuotasDe(frecuencia) { return FRECUENCIAS[frecuencia] || 1; }
  function r2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

  // An amount printed separately by the issuer is not an inferred tax rate.
  // Missing legacy fields mean zero for calculation; they do not manufacture
  // a documentary claim or alter the existing taxable components.
  function cargoNoGravado(o) {
    o = o || {};
    const raw = o.cargoNoGravadoMonto;
    const amount = raw == null || raw === '' ? 0 : Number(raw);
    if ((raw != null && typeof raw !== 'number' && typeof raw !== 'string') ||
        !Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100)) ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
      throw new RangeError('cargo_no_gravado_monto_invalido');
    }
    const text = value => value == null ? '' : typeof value === 'string' ? value.trim() : null;
    const concepto = text(o.cargoNoGravadoConcepto), documentRef = text(o.cargoNoGravadoDocumentRef);
    if (concepto === null || documentRef === null || (concepto || '').length > 160 ||
        (documentRef || '').length > 2000 || /[\r\n\u0000]/.test((concepto || '') + (documentRef || ''))) {
      throw new RangeError('cargo_no_gravado_proveniencia_invalida');
    }
    if (amount > 0 && (!concepto || !documentRef)) throw new RangeError('cargo_no_gravado_documento_requerido');
    return { cargoNoGravadoMonto: r2(amount), cargoNoGravadoConcepto: concepto || '', cargoNoGravadoDocumentRef: documentRef || '' };
  }

  function fechaCivilDocumentada(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?![\s\S])/.test(value)) throw new RangeError('calendario_documentado_fecha_invalida');
    const d = new Date(value + 'T00:00:00.000Z');
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new RangeError('calendario_documentado_fecha_invalida');
    return value;
  }

  function calendarioDocumentado(value, count) {
    if (value === undefined || (Array.isArray(value) && !value.length)) return [];
    if (!Array.isArray(value) || !Number.isInteger(count) || count < 1 || count > 24 || value.length !== count) {
      throw new RangeError('calendario_documentado_cantidad_invalida');
    }
    const allowed = ['secuencia', 'fechaVencimiento', 'documentRef', 'fechaLimiteOperativa'];
    let lastDate = '';
    return value.map((row, index) => {
      if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(key => !allowed.includes(key)) ||
          !Number.isInteger(row.secuencia) || row.secuencia !== index + 1) throw new RangeError('calendario_documentado_secuencia_invalida');
      const date = fechaCivilDocumentada(row.fechaVencimiento);
      if (lastDate && date < lastDate) throw new RangeError('calendario_documentado_orden_invalido');
      lastDate = date;
      if (typeof row.documentRef !== 'string' || !row.documentRef.trim() || row.documentRef.length > 2000 || /[\r\n\u0000|]/.test(row.documentRef)) {
        throw new RangeError('calendario_documentado_documento_requerido');
      }
      const out = { secuencia: row.secuencia, fechaVencimiento: date, documentRef: row.documentRef.trim() };
      if (row.fechaLimiteOperativa !== undefined && row.fechaLimiteOperativa !== '') {
        out.fechaLimiteOperativa = fechaCivilDocumentada(row.fechaLimiteOperativa);
      }
      return out;
    });
  }

  // The same plain-language input is used by policy, issuance and renewal UI.
  // No generated date is silently substituted for an incomplete source row.
  function parseCalendarioDocumentado(text, count) {
    if (typeof text !== 'string') throw new RangeError('calendario_documentado_formato_invalido');
    if (!text.trim()) return [];
    const rows = text.split(/\r?\n/).filter(line => line.trim()).map(line => {
      const parts = line.split('|').map(part => part.trim());
      if (parts.length < 3 || parts.length > 4 || !/^[1-9]\d*(?![\s\S])/.test(parts[0])) throw new RangeError('calendario_documentado_formato_invalido');
      const row = { secuencia: Number(parts[0]), fechaVencimiento: parts[1], documentRef: parts[2] };
      if (parts[3]) row.fechaLimiteOperativa = parts[3];
      return row;
    });
    return calendarioDocumentado(rows, count);
  }

  function formatCalendarioDocumentado(rows) {
    return (rows || []).map(row => [row.secuencia, row.fechaVencimiento, row.documentRef,
      ...(row.fechaLimiteOperativa ? [row.fechaLimiteOperativa] : [])].join(' | ')).join('\n');
  }

  /* ---- País → tasas (configurables al dar de alta el país) ---- */
  function cfgPais(pais, ramo) {
    const c = (Orbit.paisCfg ? Orbit.paisCfg(pais) : null) || {};
    const exento = !!(ramo && Orbit.cat && typeof Orbit.cat.ramoSinIva === 'function' && Orbit.cat.ramoSinIva(pais, ramo));
    return { iva: exento ? 0 : c.iva != null ? c.iva : 12, recargoFinanciero: c.recargoFinanciero != null ? c.recargoFinanciero : 5, gastosEmision: c.gastosEmision || 0 };
  }

  /**
   * Calcula el desglose de prima.
   * @param {number} primaNeta
   * @param {string} pais  GT|CO (define IVA y recargo por defecto)
   * @param {object} o     { fraccionado, gastosEmision, otros, recargoFinPct, ivaPct }
   */
  function desglose(primaNeta, pais, o) {
    o = o || {};
    const cfg = cfgPais(pais, o.ramo);
    const neta = +primaNeta || 0;
    const gastosEmision = +(o.gastosEmision != null ? o.gastosEmision : cfg.gastosEmision) || 0;
    const otros = +o.otros || 0;
    const recargoPct = o.recargoFinPct != null ? o.recargoFinPct : cfg.recargoFinanciero;
    const ivaPct = o.ivaPct != null ? o.ivaPct : cfg.iva;
    // The issuer decides whether financing is assessed on net premium alone
    // or on net premium plus issuance. Preserve historical net-only behavior
    // when older policies have no documented base.
    if (o.recargoFinBase != null && !['neta','netaMasEmision'].includes(o.recargoFinBase))
      throw new RangeError('recargo_financiero_base_invalida');
    const recargoFinBase=o.recargoFinBase||'neta';
    const financeBase=recargoFinBase==='netaMasEmision'?neta+gastosEmision:neta;
    const gastosFinan = o.fraccionado ? r2(financeBase * recargoPct / 100) : 0;
    const baseGravable = r2(neta + gastosEmision + gastosFinan + otros);
    const iva = r2(baseGravable * ivaPct / 100);
    const documentedCharge = cargoNoGravado(o);
    const total = r2(baseGravable + iva + documentedCharge.cargoNoGravadoMonto);
    return {
      neta: r2(neta), gastosEmision: r2(gastosEmision), gastosFinan, otros: r2(otros),
      baseGravable, iva, ivaPct, recargoPct, recargoFinBase, total, fraccionado: !!o.fraccionado,
      ...documentedCharge
    };
  }

  /**
   * Genera la tabla de recibos a partir del desglose y la frecuencia.
   * @returns [{ n, neta, gastosEmision, gastosFinan, otros, iva, total,
   *            comAseguradora, comVendedor, vence, fechaLimite }]
   */
  // Civil dates in business policies are calendar days, never local instants.
  function asCivilUtcDate(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    const match = /^(\d{4})-(\d{2})-(\d{2})(?=$|[T\s])/.exec(raw);
    if (match) {
      const year = +match[1], month = +match[2], day = +match[3];
      const civil = new Date(Date.UTC(year, month - 1, day));
      if (civil.getUTCFullYear() !== year || civil.getUTCMonth() !== month - 1 || civil.getUTCDate() !== day) {
        throw new RangeError('vigenciaInicio_fecha_civil_invalida');
      }
      return civil;
    }
    const original = value ? new Date(value) : new Date();
    if (!Number.isFinite(original.getTime())) throw new RangeError('vigenciaInicio_invalida');
    return new Date(Date.UTC(original.getUTCFullYear(), original.getUTCMonth(), original.getUTCDate()));
  }

  // Explicit payment frequency controls cadence; count controls how many dues.
  function frequencyMonths(frequency) {
    const steps = { mensual: 1, bimestral: 2, trimestral: 3, cuatrimestral: 4,
      semestral: 6, anual: 12, contado: 0 };
    const key = String(frequency == null ? '' : frequency).trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(steps, key)) throw new RangeError('frecuencia_cuotas_no_soportada');
    return steps[key];
  }

  // Keep the original day as the immutable anchor; clamp only short months.
  // Example: Jan 31 -> Feb 28/29 -> Mar 31 (never drifts to Mar 28).
  function dueAtCalendarMonthUtc(start, monthOffset) {
    const first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + monthOffset, 1));
    const year = first.getUTCFullYear(), month = first.getUTCMonth();
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, month, Math.min(start.getUTCDate(), lastDay)));
  }

  function recibos(d, opts) {
    opts = opts || {};
    const n = Math.max(1, +opts.cuotas || cuotasDe(opts.frecuencia || 'Contado'));
    const documentedDues = calendarioDocumentado(opts.vencimientosDocumentados, n);
    const documentedCharge = cargoNoGravado(d);
    const legacyCalendar = opts.calendarMode === 'legacy_local_v0';
    // Forward-only contract: a newly issued cash policy has an insurer
    // requirement one *calendar month* after the actual issue date, never a
    // guessed 30 days after the start of coverage. Older calendars retain
    // their persisted dates and prior calculation semantics.
    const issueBasedCash = !legacyCalendar && n === 1 &&
      String(opts.frecuencia || '').trim().toLowerCase() === 'contado' &&
      opts.cashRequirementMode === 'ISSUE_PLUS_ONE_CALENDAR_MONTH_V1' &&
      documentedDues.length === 0;
    if (issueBasedCash && !opts.fechaEmision) throw new RangeError('fecha_emision_requerida_contado');
    const issuedOn = issueBasedCash ? asCivilUtcDate(opts.fechaEmision) : null;
    const inicio = legacyCalendar
      ? (opts.vigenciaInicio ? new Date(opts.vigenciaInicio) : new Date())
      : asCivilUtcDate(opts.vigenciaInicio);
    const comAsegPct = +opts.comAseguradoraPct || 0;
    const comVendPct = +opts.comVendedorPct || 0;
    const pasoMeses = legacyCalendar ? 12 / n : frequencyMonths(opts.frecuencia || 'Contado');
    const finCivil = !legacyCalendar && opts.vigenciaFin ? asCivilUtcDate(opts.vigenciaFin) : null;
    // ¿En cuántos recibos se reparte cada cargo? Por defecto en TODOS (prorrateo).
    // Algunas aseguradoras cobran gastos de emisión / recargo de una vez → emisionEn:1.
    const clampK = k => Math.max(1, Math.min(n, +k || n));
    const emisionEn = clampK(opts.emisionEn != null ? opts.emisionEn : n);
    const recargoEn = clampK(opts.recargoEn != null ? opts.recargoEn : n);
    // reparte `totalComp` en partes iguales entre los primeros `k` recibos (residuo en el k-ésimo)
    const splitK = (totalComp, idx, k) => {
      if (idx >= k) return 0;
      const base = r2(totalComp / k);
      if (idx === k - 1) return r2(totalComp - base * (k - 1));
      return base;
    };
    const split = (totalComp, idx) => splitK(totalComp, idx, n); // prorrateo simple en todos
    const rows = [];
    for (let i = 0; i < n; i++) {
      const neta = split(d.neta, i);
      const gastosEmision = splitK(d.gastosEmision, i, emisionEn);
      const gastosFinan = splitK(d.gastosFinan, i, recargoEn);
      const otros = split(d.otros, i);
      const chargeCents = Math.round(documentedCharge.cargoNoGravadoMonto * 100), chargeBase = Math.floor(chargeCents / n);
      const cargoNoGravadoMonto = (i === n - 1 ? chargeCents - chargeBase * (n - 1) : chargeBase) / 100;
      const baseGrav = r2(neta + gastosEmision + gastosFinan + otros);
      // IVA por recibo = 12%/19% sobre la base de ESE recibo (cuadra exacto al sumar)
      const iva = i === n - 1 ? r2(d.iva - rows.reduce((s, r) => s + r.iva, 0)) : r2(baseGrav * (d.ivaPct || 0) / 100);
      const total = r2(baseGrav + iva + cargoNoGravadoMonto);
      const months = Math.round(i * pasoMeses);
      const venc = issuedOn ? dueAtCalendarMonthUtc(issuedOn, 1) :
        (legacyCalendar ? new Date(inicio) : dueAtCalendarMonthUtc(inicio, months));
      if (legacyCalendar) venc.setMonth(venc.getMonth() + months);
      if (!documentedDues.length && finCivil && venc.getTime() > finCivil.getTime()) throw new RangeError('cuotas_fuera_vigencia');
      const lim = new Date(venc);
      if (legacyCalendar) lim.setDate(lim.getDate() + 15);
      // New canonical single-payment policies receive a 30-day operational limit;
      // the first contractual requirement remains on the policy inception date.
      // Historical legacy calendars keep their original 15-day semantics.
      // Do not invent an additional collection grace beyond the contractual
      // due date when its issue-date basis was explicitly confirmed.
      else if (!issuedOn) lim.setUTCDate(lim.getUTCDate() + (n === 1 && Number(opts.cashGraceDays) === 30 ? 30 : 15));
      const comAseguradora = r2(neta * comAsegPct / 100);
      const due = documentedDues[i];
      rows.push({
        n: (i + 1) + '/' + n,
        neta, gastosEmision, gastosFinan, otros, iva, total,
        comAseguradora,
        comVendedor: r2(comAseguradora * comVendPct / 100),
        cargoNoGravadoMonto,
        cargoNoGravadoConcepto: documentedCharge.cargoNoGravadoConcepto,
        cargoNoGravadoDocumentRef: documentedCharge.cargoNoGravadoDocumentRef,
        vence: due ? due.fechaVencimiento : venc.toISOString().slice(0, 10),
        fechaLimite: due ? (due.fechaLimiteOperativa || due.fechaVencimiento) : lim.toISOString().slice(0, 10),
        ...(due ? { fechaVencimientoContractual: due.fechaVencimiento, vencimientoDocumentRef: due.documentRef,
          fechaLimiteDocumentada: !!due.fechaLimiteOperativa } : {})
      });
    }
    if (documentedCharge.cargoNoGravadoMonto || documentedDues.length) {
      const cents = key => rows.reduce((sum, row) => sum + Math.round(row[key] * 100), 0);
      if (rows.length !== n || cents('total') !== Math.round(d.total * 100) ||
          cents('cargoNoGravadoMonto') !== Math.round(documentedCharge.cargoNoGravadoMonto * 100)) {
        throw new RangeError('calendario_documentado_suma_inconsistente');
      }
    }
    return rows;
  }

  function documentaryAmountVariance(input) {
    input = input || {};
    const left = input.original || {}, right = input.documented || {};
    const country = String(input.country || '').trim().toUpperCase();
    const currency = String(input.currency || '').trim().toUpperCase();
    const cents = value => {
      if (value == null || value === '' || typeof value === 'boolean') return null;
      const amount = Number(value), result = Math.round(amount * 100);
      return Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(result) &&
        Math.abs(amount * 100 - result) <= 1e-6 ? result : null;
    };
    const originalCents = cents(left.amount), documentedCents = cents(right.amount);
    const originalSourceRef = String(left.sourceRef || '').trim();
    const documentedSourceRef = String(right.sourceRef || '').trim();
    const kindApproved = ['CONTRACT_SCHEDULE', 'APPLICATION_DOCUMENT'].includes(input.kind);
    const scopeApproved = country === 'GT' && currency === 'GTQ';
    const identityExact = input.identityExact === true;
    const sourcesPresent = !!originalSourceRef && !!documentedSourceRef;
    const amountsValid = originalCents != null && documentedCents != null;
    const eligible = kindApproved && scopeApproved && identityExact && sourcesPresent && amountsValid;
    const differenceCents = amountsValid ? documentedCents - originalCents : null;
    const withinTolerance = eligible && Math.abs(differenceCents) <= 5;
    return {
      schema: 'GI_R51_DOCUMENTARY_AMOUNT_VARIANCE_V1',
      authorityRef: 'artifacts/orbit360-recovery/release-control/I6_6_DIRECTION_URGENT_COMPLETION_TOLERANCE_AND_DIRECT_RENEWAL_20261124.json#/decisions/extendPreviouslyApprovedToleranceToAllInsurersAndCases',
      authorityBlob: 'c1e69da9d018a75c0a73c5dbf3a3495e9afcd550',
      thresholdAuthorityRef: 'artifacts/orbit360-recovery/release-control/I6_6_DIRECCION_DECISIONES_FINANCIERAS_Y_PLAN_INTEGRAL_20261122.md#D01',
      kind: String(input.kind || ''), country, currency, scopeApproved, identityExact, sourcesPresent, amountsValid,
      eligible, accepted: withinTolerance,
      reason: !kindApproved ? 'DOCUMENTARY_COMPARISON_KIND_REQUIRED' : !scopeApproved ? 'R51_GT_GTQ_SCOPE_REQUIRED'
        : !identityExact ? 'DOCUMENTARY_EXACT_IDENTITY_REQUIRED' : !sourcesPresent ? 'DOCUMENTARY_SOURCE_REFERENCES_REQUIRED'
        : !amountsValid ? 'DOCUMENTARY_AMOUNT_PRECISION_INVALID' : !withinTolerance ? 'DOCUMENTARY_VARIANCE_EXCEEDS_R51'
        : differenceCents === 0 ? 'EXACT_DOCUMENTARY_AMOUNTS' : 'DOCUMENTARY_ROUNDING_VARIANCE',
      originalAmount: originalCents == null ? null : originalCents / 100,
      documentedAmount: documentedCents == null ? null : documentedCents / 100,
      originalSourceRef, documentedSourceRef, differenceCents,
      differenceAmount: differenceCents == null ? null : differenceCents / 100,
      toleranceCents: scopeApproved && kindApproved ? 5 : 0,
      amountsPreserved: true, bankSettlementProved: false
    };
  }

  /** ¿Esta forma de pago es de un solo pago aunque la frecuencia diga otra cosa? */
  function esContado(frecuencia, forma) {
    if (cuotasDe(frecuencia) === 1) return true;
    return false; // tarjeta/visa cuotas fraccionada SÍ genera N recibos
  }

  return { FRECUENCIAS, FORMAS_PAGO, CONDUCTOS, cuotasDe, cfgPais, desglose, recibos, esContado, r2, documentaryAmountVariance,
    cargoNoGravado, calendarioDocumentado, parseCalendarioDocumentado, formatCalendarioDocumentado, fechaCivilDocumentada };
})();
