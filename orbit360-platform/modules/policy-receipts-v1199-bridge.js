/* ============================================================
   Orbit 360 · Puente operativo Póliza/Recibos/Cobros v1.199
   Conecta formularios y acciones al motor idempotente sin sustituir
   módulos base ni archivos protegidos.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
(function () {
  const E = Orbit.policyReceipts;
  const A = Orbit.access;
  const U = Orbit.ui;
  const S = () => Orbit.store;
  if (!E || !A || Orbit.__policyReceiptsV1199) return;
  Orbit.__policyReceiptsV1199 = true;

  function esc(v) { return U && U.esc ? U.esc(String(v == null ? '' : v)) : String(v || ''); }
  function toast(v) { try { U.toast(v); } catch (e) {} }
  function today() { return U && U.today ? U.today() : new Date().toISOString().slice(0, 10); }
  function plusYear(date) { const parts=String(date||today()).split('-').map(Number);if(parts.length!==3||!parts.every(Number.isInteger))return '';const [year,month,day]=parts;const endYear=year+1,last=new Date(Date.UTC(endYear,month,0)).getUTCDate();return new Date(Date.UTC(endYear,month-1,Math.min(day,last))).toISOString().slice(0,10); }
  function modal(id, inner, width) {
    let b = document.getElementById(id); if (b) b.remove();
    b = document.createElement('div'); b.id = id; b.className = 'drawer-back open';
    b.style.cssText = 'display:grid;place-items:center;z-index:230';
    b.innerHTML = `<div class="card" style="width:min(${width || 780}px,96vw);max-height:94vh;overflow:auto;padding:0">${inner}</div>`;
    document.body.appendChild(b);
    const close = () => b.remove();
    b.querySelectorAll('[data-close]').forEach(x => x.addEventListener('click', close));
    b.addEventListener('click', e => { if (e.target === b) { e.preventDefault(); e.stopPropagation(); } });
    return b;
  }
  const ERROR_LABELS = {
    tenant_requerido: 'El tenant no está configurado.', cliente_requerido: 'Selecciona un cliente.',
    pais_requerido: 'El cliente necesita país.', moneda_requerida: 'El país necesita moneda configurada.',
    pais_no_coincide_cliente: 'El país de la póliza no coincide con el cliente.',
    moneda_no_coincide_pais: 'Selecciona una moneda de póliza habilitada para el país.',
    aseguradora_requerida: 'Selecciona una aseguradora.', aseguradora_no_vinculada: 'La aseguradora no está vinculada para operación.',
    aseguradora_no_habilitada_pais: 'La aseguradora no está habilitada para el país del cliente.',
    numero_poliza_requerido: 'Ingresa el número real de póliza.', ramo_requerido: 'Selecciona el ramo.',
    producto_requerido: 'Selecciona el producto o subramo.', estado_requerido: 'Selecciona el estado.',
    vigencia_inicio_requerida: 'Ingresa el inicio de vigencia.', vigencia_fin_requerida: 'Ingresa el fin de vigencia.',
    fecha_emision_requerida_contado: 'Para contado, ingresa la fecha real de emisión que aparece en el documento. El requerimiento se calculará un mes calendario después.',
    vigencia_invalida: 'La fecha final debe ser posterior a la inicial.', prima_neta_requerida: 'La prima neta debe ser mayor que cero.',
    cuotas_requeridas: 'La cantidad de recibos no es válida.', cuotas_superan_maximo_aseguradora: 'El plan supera el máximo de recibos configurado en la ficha de la aseguradora para este ramo.', motivo_requerido: 'Explica el motivo del cambio.',
    renovabilidad_sin_cambios: 'La renovabilidad ya tiene ese valor. No se modificó la póliza.',
    poliza_sin_cambios: 'No se detectaron cambios para guardar. La póliza y sus recibos se conservaron.',
    permiso_poliza_denegado: 'Tu rol activo no puede modificar pólizas.', permiso_cobro_denegado: 'Tu rol activo no puede aplicar cobros.',
    reporte_cliente_requiere_validacion: 'Valida primero el pago reportado por el cliente.', poliza_sin_cartera_activa: 'La póliza no tiene cartera activa.',
    pagos_existentes_requieren_endoso: 'La póliza tiene pagos aplicados. Dirección puede corregir el asesor con respaldo documental desde esta misma ficha.',
    correccion_requiere_retirar_pago: 'El pago aplicado pertenece a este cliente, asesor, aseguradora, país y moneda. Para cambiar uno de esos datos, abre el recibo, usa «Corregir pago» para retirarlo y vuelve a aplicarlo después del cambio.',
    correccion_pago_fuera_del_plan: 'El plan nuevo tiene menos recibos que los ya pagados.',
    correccion_pagos_superan_prima: 'Los pagos ya aplicados suman más que la prima total nueva. Revisa el importe o retira el pago mal aplicado con «Corregir pago».',
    correccion_saldo_sin_recibo: 'Todos los recibos del plan nuevo ya están pagados y aún queda prima por cobrar. Agrega recibos o revisa el importe.',
    correccion_recibos_abiertos_sin_saldo: 'Los pagos aplicados ya cubren la prima total nueva y quedarían recibos en cero. Reduce la cantidad de recibos o revisa el importe.',
    correccion_recibos_pagados_repetidos: 'Hay dos recibos pagados con el mismo número de orden. Retira el pago repetido con «Corregir pago» antes de cambiar el plan.',
    operacion_incompleta: 'La operación quedó marcada para revisión; no la repitas sin verificar.',
    recibos_actuales_no_confirmados: 'No se pudo comprobar si los recibos cambiaron desde que abriste esta pantalla. No se guardó nada; inténtalo de nuevo.',
    operacion_atomica_no_confirmada: 'No fue posible confirmar el guardado en el servidor. Ningún cambio debe darse por aplicado hasta obtener readback.',
    permiso_cancelacion_denegado: 'El rol activo no puede registrar una cancelación efectiva. Puedes crear una solicitud en Gestión.',
    cancelacion_identidad_fuera_alcance: 'Confirma el cliente, país y póliza dentro de tu alcance antes de registrar la cancelación.',
    cancelacion_campos_no_autorizados: 'La cancelación sólo admite su fecha, motivo, referencia y soporte.',
    cancelacion_emision_requerida: 'Confirma que la cancelación ya fue emitida y corresponde a esta póliza.',
    cancelacion_fecha_invalida: 'Ingresa la fecha efectiva real, válida y no futura, del documento de cancelación.',
    cancelacion_fecha_fuera_vigencia: 'La fecha efectiva debe corresponder a la vigencia de la póliza seleccionada.',
    cancelacion_motivo_requerido: 'Indica el motivo documentado de la cancelación.',
    cancelacion_documento_requerido: 'Ingresa la referencia o enlace del documento de cancelación emitido.',
    cancelacion_referencia_requerida: 'Ingresa el número o referencia con que la aseguradora identifica la cancelación.',
    cancelacion_estado_invalido: 'El estado actual de la póliza requiere revisión antes de registrar una cancelación.',
    cancelacion_ya_registrada: 'La póliza ya muestra esta cancelación. Revisa los datos guardados antes de registrar otro cambio.',
    cancelacion_existente_difiere: 'La póliza ya tiene una cancelación registrada con otros datos. Revisa el registro antes de sustituirlo.',
    cancelacion_usar_ficha_efectiva: 'Usa Registrar cancelación efectiva en la ficha de esta póliza para indicar fecha, referencia y soporte.',
    CORRECTION_DIRECTION_REQUIRED: 'La corrección documentada de asesor requiere Dirección como rol activo.',
    CORRECTION_TRANSPORT_UNAVAILABLE: 'La corrección documentada aún no está disponible en esta versión.',
    CORRECTION_STALE_PREIMAGE: 'El cliente o la póliza cambió. Revisa una nueva previsualización antes de confirmar.',
    CORRECTION_STALE_PREVIEW: 'La información cambió desde la previsualización. Revísala nuevamente.',
    CORRECTION_NO_CHANGE: 'Los registros seleccionados ya tienen el asesor indicado.',
    CORRECTION_NOT_CONFIRMED: 'No se pudo confirmar la corrección. Consulta el registro antes de repetirla.',
    CORRECTION_READBACK_MISMATCH: 'La verificación posterior necesita revisión; no se declara aplicada la corrección.',
    CORRECTION_SERVER_PROOF_REQUIRED: 'Falta la confirmación canónica del servidor.'
  };
  function errorText(errors) { return (errors || []).map(x => (/^correccion_pago_fuera_del_plan:/.test(String(x)) ? 'El recibo '+String(x).split(':')[1].replace(/,/g,', ')+' ya tiene un pago y no cabe en el plan nuevo. Deja al menos esa cantidad de recibos o retira el pago con «Corregir pago».' : null) || (/fecha_emision_requerida_contado/.test(String(x)) ? ERROR_LABELS.fecha_emision_requerida_contado : null) || ERROR_LABELS[String(x).split(':')[0]] ||
    (/^recargo_financiero_requiere_confirmacion/.test(x) ? 'Selecciona el recargo financiero documentado de la aseguradora para este plan, o registra explícitamente 0 si está exento.' :
    (/^cargo_no_gravado_/.test(x) ? 'Revisa el cargo no gravado: importe no negativo con dos decimales, concepto y documento de respaldo.' :
      /^calendario_documentado_/.test(x) ? 'Revisa los vencimientos del documento: una línea por recibo, secuencia desde 1, fecha válida y referencia. El límite operativo se valida como una fecha independiente.' :
      'No fue posible confirmar esta operación.'))).join(' · '); }
  function protectedPreviewRealPolicy(id){
    const host=String(location&&location.hostname||''),runtime=Orbit.productRuntimeBrowserProvidersP0;
    const releasePreview=runtime&&typeof runtime.protectedHostMode==='function'&&runtime.protectedHostMode()==='preview';
    return (releasePreview||/^ays-orbit-360-lab--gi-i65-b4-/i.test(host))&&!/^(?:b3004qa_|b4003qa_)/i.test(String(id||''));
  }
  // The plan of a policy with payments changes only after the person sees, receipt
  // by receipt, what stays and what moves. Resolves true when they confirm it.
  function confirmPlanCorrection(result, reason) {
    return new Promise(resolve => {
      const cur=result.policy.moneda,kept=new Set(result.receipts.preserved),num=c=>+c.secuencia||0,when=c=>c?esc(c.fechaVencimientoContractual||c.vence||'sin fecha'):'—',
        amount=c=>c?esc(money(cur,+(c.monto!=null?c.monto:c.montoTotal)||0)):'—',sum=rows=>rows.reduce((n,c)=>n+(+(c.monto!=null?c.monto:c.montoTotal)||0),0),
        before=result.receiptsBefore,after=result.receiptsAfter,count=Math.max(0,...before.concat(after).map(num)),rows=[];
      for(let i=1;i<=count;i++){
        const a=before.find(c=>num(c)===i),z=after.find(c=>num(c)===i);if(!a&&!z)continue;
        const state=z&&kept.has(z.id)?['ok','Pagado · se conserva']:!z?['danger','Se retira']:!a?['info','Nuevo']:when(a)===when(z)&&amount(a)===amount(z)?['neutral','Sin cambio']:['warn','Cambia'];
        rows.push(`<tr><td><b>${i}</b></td><td>${when(a)}</td><td style="text-align:right">${amount(a)}</td><td>${when(z)}</td><td style="text-align:right">${amount(z)}</td><td><span class="badge ${state[0]}">${state[1]}</span></td></tr>`);
      }
      const b=modal('policy-plan-correction',`<div style="padding:20px 22px"><div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start"><div><h3 style="margin:0">Corregir el plan conservando los pagos</h3><p class="muted" style="margin:6px 0 0">Póliza ${esc(result.policy.numero)}. Los recibos pagados no se tocan; la diferencia se reparte en los que siguen abiertos.</p></div><button type="button" class="btn ghost sm" data-close aria-label="Cerrar">✕</button></div>
        <div style="overflow:auto;margin:14px 0"><table class="tbl" style="width:100%"><thead><tr><th>Recibo</th><th>Vencía</th><th style="text-align:right">Importe</th><th>Vence</th><th style="text-align:right">Importe</th><th>Qué pasa</th></tr></thead><tbody>${rows.join('')}</tbody>
        <tfoot><tr><td><b>Total</b></td><td></td><td style="text-align:right"><b>${esc(money(cur,sum(before)))}</b></td><td></td><td style="text-align:right"><b>${esc(money(cur,sum(after)))}</b></td><td></td></tr></tfoot></table></div>
        <p class="cfg-note">Motivo que quedará en el historial: ${esc(reason)}</p>
        <div style="display:flex;justify-content:flex-end;gap:8px"><button type="button" class="btn ghost" data-close>Volver a la póliza</button><button type="button" class="btn primary" data-confirm-plan>Guardar corrección</button></div></div>`,820);
      b.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click',()=>resolve(false)));
      b.querySelector('[data-confirm-plan]').addEventListener('click',()=>{b.remove();resolve(true);});
    });
  }
  async function requestCorrection(client, policyId, action) {
    if (!client) return toast('Cliente no disponible');
    try {
      await A.correction('Gestión de póliza · ' + client.nombre, 'Solicitud desde Clientes 360: ' + action, { clienteId: client.id, polizaId: policyId || '', asesorId: client.asesorId });
      toast('Solicitud creada y confirmada en Ops');
    } catch (e) {
      toast(/PREVIEW_SYNTHETIC_ONLY/i.test(String(e && (e.message || e.code) || '')) ? 'Preview protege los datos reales: no se creó ninguna gestión.' : 'No fue posible crear la gestión. No se registró nada.');
    }
  }

  function scopedClients() { return A.filter('clientes', S().all('clientes') || [], 'cliente360'); }
  function linkedInsurers(country) { return (S().all('aseguradoras') || []).filter(a => a.vinculada !== false && (a.pais === country || [].concat(a.paises || []).includes(country))); }
  function ramos(country) { try { return Orbit.cat.ramosDe(country) || []; } catch (e) { return []; } }
  function subramos(country, ramo) { try { return Orbit.cat.subramosDe(country, ramo) || []; } catch (e) { return []; } }
  function renewabilityState(p) {
    if(!p || !Object.prototype.hasOwnProperty.call(p,'renovable') || p.renovable==null || String(p.renovable).trim()==='') return 'UNKNOWN';
    const v=String(p.renovable).trim().toLowerCase();
    if(p.renovable===true || ['true','si','sí','renovable'].includes(v)) return 'YES';
    if(p.renovable===false || ['false','no','no renovable'].includes(v)) return 'NO';
    return 'UNKNOWN';
  }
  function money(cur, n) {
    // Policy/receipt forms need documentary cents; the shared compact KPI
    // formatter intentionally rounds and must not be changed by this view.
    if (typeof n !== 'number' && typeof n !== 'string' || typeof n === 'string' && !n.trim()) return '—';
    const value = Number(n), currency = typeof cur === 'string' ? cur.trim().toUpperCase() : '';
    if (!Number.isFinite(value) || !/^[A-Z]{3}$/.test(currency)) return '—';
    const symbol = currency === 'GTQ' ? 'Q' : currency === 'USD' ? 'US$' : currency === 'COP' ? '$' : currency;
    const amount = Object.is(value, -0) ? 0 : value;
    let formatted;
    try { formatted = amount.toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    catch (e) { formatted = amount.toFixed(2); }
    return symbol + ' ' + formatted;
  }

  function explicitCommission(value) {
    if (value == null || String(value).trim() === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= 100 ? number : null;
  }
  function insurerCommission(insurerId, branch, product) {
    const insurer = S().get('aseguradoras', insurerId) || {};
    if (product && insurer.comisionesProd && insurer.comisionesProd[product] != null) return explicitCommission(insurer.comisionesProd[product]);
    if (branch && insurer.comisiones && insurer.comisiones[branch] != null) return explicitCommission(insurer.comisiones[branch]);
    return explicitCommission(insurer.comisionDefault);
  }
  function insurerPremiumRule(insurerId, branch){
    const insurer=S().get('aseguradoras',insurerId)||{},rows=insurer.condicionesPrimas||{};
    const key=String(branch||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    const match=Object.keys(rows).find(value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()===key);
    return match&&rows[match]&&typeof rows[match]==='object'?rows[match]:null;
  }
  function sellerCommission(advisorId) {
    const advisor = S().get('asesores', advisorId) || {};
    if (advisor.comModo && advisor.comModo !== 'comision') return null;
    return explicitCommission(advisor.shareCom);
  }

  function countryTaxPct(country, ramo) {
    try {
      if (ramo && Orbit.cat && typeof Orbit.cat.ramoSinIva === 'function' && Orbit.cat.ramoSinIva(country, ramo)) return 0;
      const cfg = Orbit.paisCfg ? (Orbit.paisCfg(country) || {}) : {};
      if (cfg.iva != null && Number.isFinite(+cfg.iva)) return +cfg.iva;
    } catch (e) {}
    return String(country || '').toUpperCase() === 'CO' ? 19 : 12;
  }
  // A registered policy keeps the tax it was issued with; the rule by line of
  // business only proposes the rate of a new one.
  function storedTaxPct(policy) {
    const rate = policy.ivaPct;
    if (rate != null && rate !== '' && Number.isFinite(+rate) && !(+rate === 0 && +policy.ivaMonto > 0)) return +rate;
    return countryTaxPct(policy.pais, +policy.ivaMonto > 0 ? '' : policy.ramo);
  }
  function installB2VisualContract() {
    if (document.getElementById('gi-b2-policy-visual-contract')) return;
    const style = document.createElement('style');
    style.id = 'gi-b2-policy-visual-contract';
    style.textContent = [
      '#policy-v1199>.card{border-radius:22px!important;border:1px solid #e8e3de;box-shadow:0 24px 70px rgba(24,28,34,.18);background:#fffdfb;overflow:hidden}',
      '#policy-v1199>.card>div:first-child{background:linear-gradient(135deg,#fff7f8 0%,#f7f4f0 68%,#f4f7fb 100%)!important;border-bottom:1px solid #ebe5e0;color:var(--ink)!important}',
      '#policy-v1199>.card>div:first-child small,#policy-v1199>.card>div:first-child b{color:var(--ink)!important}',
      '#policy-v1199>.card>div:first-child small{letter-spacing:.09em;text-transform:uppercase;font-weight:700;color:var(--ink-3)!important}',
      '#policy-v1199>.card>div:first-child .btn{color:#a51228!important;background:#fff!important;border-color:#e3c7cc!important;box-shadow:none!important}',
      '#policy-v1199>.card>div:first-child .imp-x{color:#5e2630!important;background:#fff!important;border:1px solid #ddd5d1!important;border-radius:50%!important}',
      '#policy-v1199 .gi-form-section-title{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:#f8f6f3;border-left:3px solid var(--red);font-family:var(--f-display);font-weight:800;font-size:14px}',
      '#policy-v1199 .gi-form-section-title small{display:block;font-family:var(--f-body);font-size:11.5px;font-weight:500;color:var(--ink-3);margin-top:2px}',
      '#policy-v1199 .gi-client-search{padding:10px 12px;border-radius:14px;background:#fff;border:1px solid #ece7e2}',
      '#policy-v1199 .gi-policy-preview{border-radius:16px!important;background:linear-gradient(135deg,#fff8f8,#faf7f2);border:1px solid #eadcdf!important;box-shadow:none!important}',
      '#policy-v1199 .gi-vehicle-panel{padding:14px;border-radius:16px;background:#f5f8fb;border:1px solid #dce5ed}',
      '#policy-v1199 .ce-l{font-size:12.5px;color:var(--ink-2)}',
      '#policy-v1199 .o-sel{background:#fff;border-radius:10px}',
      '#policy-v1199 [data-installments][readonly]{background:#f3f1ee;color:var(--ink-2);cursor:not-allowed}',
      '#policy-v1199 [data-installments-hint]{display:block;margin-top:5px;font-size:10.5px;color:var(--ink-3)}',
      '@media(max-width:680px){#policy-v1199>.card{width:96vw!important;border-radius:16px!important}#policy-v1199 .gi-form-section-title{align-items:flex-start}}'
    ].join('');
    document.head.appendChild(style);
  }

  function openEffectiveCancellationForm(existing, client) {
    if (!existing || typeof E.registerEffectiveCancellation !== 'function') return toast('Póliza no disponible');
    if (!E.canRegisterEffectiveCancellation || !E.canRegisterEffectiveCancellation())
      return toast(ERROR_LABELS.permiso_cancelacion_denegado);
    if (!A.canView('polizas',existing,'polizas')) return toast('Póliza fuera de tu alcance');
    const insurer = S().get('aseguradoras',existing.aseguradoraId) || {};
    const inner = `<div style="padding:17px 20px;display:flex;justify-content:space-between;align-items:center"><div><small>Ficha de póliza</small><b style="display:block">Registrar cancelación efectiva</b></div><button class="imp-x" data-close>✕</button></div>
      <div style="padding:18px 20px;display:grid;gap:14px">
        <div class="cfg-note">Registra aquí la cancelación que ya emitió la aseguradora. Para una cancelación aún pendiente, utiliza Solicitar cancelación en la ficha.</div>
        <div class="cgrid" data-cancellation-context>
          <label class="ce-l">Póliza<input class="o-sel" data-cancellation-policy readonly value="${esc(existing.numero)}"></label>
          <label class="ce-l">Cliente<input class="o-sel" data-cancellation-client readonly value="${esc(client.nombre || existing.aseguradoNombreFuente || '')}"></label>
          <label class="ce-l">Aseguradora<input class="o-sel" data-cancellation-insurer readonly value="${esc(insurer.nombre || existing.aseguradoraNombreVerificado || '')}"></label>
          <label class="ce-l">Vigencia<input class="o-sel" data-cancellation-term readonly value="${esc(existing.vigenciaInicio || existing.vigenciaIni)} → ${esc(existing.vigenciaFin)}"></label>
          <label class="ce-l">País / moneda<input class="o-sel" readonly value="${esc(existing.pais)} · ${esc(existing.moneda)}"></label>
          <label class="ce-l">Prima de la póliza<input class="o-sel" data-cancellation-premium readonly value="${esc(money(existing.moneda,existing.primaTotal))}"></label>
        </div>
        <div class="gi-form-section-title">Datos del documento de cancelación</div>
        <div class="cgrid">
          <label class="ce-l">Fecha efectiva *<input type="date" class="o-sel" data-cancellation-date min="${esc(existing.vigenciaInicio || existing.vigenciaIni)}" max="${esc(today())}" value="${esc(existing.fechaCancelacion || existing.cancellationDate || '')}"></label>
          <label class="ce-l">Número / referencia de la aseguradora *<input class="o-sel" data-cancellation-reference value="${esc(existing.referenciaCancelacion || '')}" placeholder="Referencia del documento emitido"></label>
        </div>
        <label class="ce-l">Motivo documentado *<textarea class="o-sel" data-cancellation-reason rows="3">${esc(existing.motivoCancelacion || existing.cancellationReason || '')}</textarea></label>
        <label class="ce-l">Documento emitido / enlace del soporte *<input class="o-sel" data-cancellation-document value="${esc(existing.cancelacionDocumentoRef || '')}" placeholder="Referencia verificable o enlace del documento"></label>
        <label class="ce-l"><span><input type="checkbox" data-cancellation-confirmed> Confirmo que la cancelación ya fue emitida y que el documento corresponde a esta póliza y vigencia.</span></label>
        <div class="cfg-note">Se conservarán los recibos, pagos e importes registrados. Los ajustes de prima o devoluciones se registran con su respaldo correspondiente.</div>
        <div class="hint error" data-error style="display:none"></div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button class="btn ghost" data-close>Cerrar</button><button class="btn primary" data-save>Registrar cancelación efectiva</button></div>`;
    const b = modal('policy-v1199',inner,800), $ = selector => b.querySelector(selector);
    const requestId = 'polcan_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7);
    let saving = false, uncertain = false;
    $('[data-save]').addEventListener('click',async () => {
      if (saving || uncertain) return;
      const save=$('[data-save]'), err=$('[data-error]');
      if (protectedPreviewRealPolicy(existing.id)) {err.style.display='';err.textContent='Esta Preview protege los registros reales. El registro se valida aquí con una póliza sintética equivalente.';return;}
      const input={fechaCancelacion:$('[data-cancellation-date]').value,
        motivoCancelacion:$('[data-cancellation-reason]').value,
        cancelacionDocumentoRef:$('[data-cancellation-document]').value,
        referenciaCancelacion:$('[data-cancellation-reference]').value};
      saving=true;save.disabled=true;save.textContent='Guardando…';
      try {
        const result=await E.registerEffectiveCancellation(existing.id,input,{operationId:requestId,
          issuedConfirmed:$('[data-cancellation-confirmed]').checked === true});
        if (!result || !result.ok) {
          err.style.display='';err.textContent=errorText(result&&result.errors);
          uncertain=!!(result&&(result.errors||[]).includes('operacion_atomica_no_confirmada'));
          if (uncertain) err.textContent+=' Referencia: '+requestId+'. Verifica la póliza antes de repetir el registro.';
          save.disabled=uncertain;save.textContent=uncertain?'Verificación requerida':'Registrar cancelación efectiva';
          return;
        }
        b.remove();toast('Cancelación efectiva registrada; recibos y pagos conservados.');
        const route='cliente360?c='+encodeURIComponent(existing.clienteId)+'&p='+encodeURIComponent(existing.id);
        if(Orbit.router&&typeof Orbit.router.go==='function')Orbit.router.go(route);else location.hash='#/'+route;
      } catch (error) {
        uncertain=true;err.style.display='';err.textContent='No fue posible confirmar el registro. Verifica la póliza antes de repetirlo. Referencia: '+requestId+'.';
        save.disabled=true;save.textContent='Verificación requerida';
      } finally { saving=false; }
    });
    return b;
  }

  function openPolicyForm(opts) {
    installB2VisualContract();
    opts = opts || {};
    const existing = opts.policyId ? S().get('polizas', opts.policyId) : null;
    const clients = scopedClients();
    const selectedClient = existing ? S().get('clientes', existing.clienteId) : S().get('clientes', opts.clientId) || clients[0];
    if (!selectedClient || !A.canView('clientes', selectedClient, 'cliente360')) return toast('Cliente fuera de tu alcance');
    if (opts.operation === 'effectiveCancellation') return openEffectiveCancellationForm(existing,selectedClient);
    if (!E.canManagePolicies()) return requestCorrection(selectedClient, existing && existing.id, existing ? 'editar póliza' : 'crear póliza');

    const start = existing && existing.vigenciaInicio || today();
    const end = existing && existing.vigenciaFin || plusYear(start);
    const country = existing && existing.pais || selectedClient.pais;
    const cur = existing && (existing.moneda || existing.divisa) || A.currencyFor(country);
    const rs = ramos(country).slice(), initialRamo = existing && existing.ramo || rs[0] || '';
    if (initialRamo && !rs.includes(initialRamo)) rs.unshift(initialRamo);
    const initialProduct = existing && (existing.producto || existing.subramo) || '';
    const initialSubs = subramos(country, initialRamo).slice();
    if (initialProduct && !initialSubs.includes(initialProduct)) initialSubs.unshift(initialProduct);
    const insurers = linkedInsurers(country);
    // The legacy `asesores` store includes historical labels and can be stale
    // after a user is created in Equipos. Only the signed, scoped roster may
    // offer an advisor for a new policy; no user names are hard-coded here.
    let advisors = [], advisorRosterConfirmed = false, advisorRosterSequence = 0;
    const existingVehicleRaw = existing ? ((S().all('vehiculos') || []).find(v => v.polizaId === existing.id && String(v.estado || '').toLowerCase() !== 'histórico') || null) : null;
    const existingVehicle = existingVehicleRaw && E.normalizeVehicle ? E.normalizeVehicle(existingVehicleRaw) : existingVehicleRaw;
    const initialAdvisorId = existing && existing.asesorId || selectedClient.asesorId || '';
    const frequencies = Object.keys(Orbit.primas.FRECUENCIAS || { Contado: 1 });
    const forms = (Orbit.primas.FORMAS_PAGO || ['Transferencia']).slice();
    const conducts = (Orbit.primas.CONDUCTOS || ['Cobro directo del intermediario','Cobro de la aseguradora']).slice();
    if (existing && existing.formaPago && !forms.includes(existing.formaPago)) forms.unshift(existing.formaPago);
    if (existing && existing.conducto && !conducts.includes(existing.conducto)) conducts.unshift(existing.conducto);
    const status = ['Vigente','Por renovar','Vencida','Cancelada','Anulada','Rechazada','Requiere validación'];
    const assignmentCorrectionAvailable = !!existing && String(A.activeRole ? A.activeRole() : '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() === 'direccion';
    const inner = `
      <div style="padding:17px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center;gap:12px">
        <div><small style="color:rgba(255,255,255,.65)">📑 Pólizas · operación controlada</small><b style="display:block;font-family:var(--f-display);font-size:18px;color:#fff">${existing ? 'Editar póliza' : 'Nueva póliza'}</b></div>
        <div style="display:flex;gap:8px"><button class="btn ghost sm" data-import style="color:#fff;border-color:rgba(255,255,255,.3)">✨ Importar documento</button><button class="imp-x" data-close style="color:#fff" aria-label="Cerrar">✕</button></div>
      </div>
      <div style="padding:18px 20px;display:grid;gap:14px">
        <div class="cfg-note">Vigente y Por renovar generan recibos. Los demás estados quedan como histórico. Los pagos existentes se preservan y ningún recibo se elimina físicamente.</div>
        <div class="gi-form-section-title"><span>👤</span><div>Identidad y responsables<small>Selecciona el cliente y el asesor que realmente comercializó la póliza.</small></div></div>
        <label class="ce-l gi-client-search">🔎 Buscar cliente<input class="o-sel" data-client-search placeholder="Nombre, identificación o correo"></label>
        <div class="cgrid">
          <label class="ce-l">Cliente *<select class="o-sel" data-client>${clients.map(c => `<option value="${esc(c.id)}" ${c.id === selectedClient.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
           <label class="ce-l">Asesor / vendedor *<select class="o-sel" data-advisor disabled><option value="">Consultando asesores habilitados en Equipos…</option></select><small data-advisor-hint>El listado se actualiza desde los permisos y países vigentes, sin configurar nombres en código.</small></label>
          <label class="ce-l">País del cliente<input class="o-sel" data-country value="${esc(country)}" disabled></label>
          <label class="ce-l">Moneda de la póliza *<select class="o-sel" data-currency><option value="">— Seleccionar —</option>${E.policyCurrencies(country).map(value => '<option value="'+esc(value)+'" '+(value === cur ? 'selected' : '')+'>'+esc(value)+'</option>').join('')}</select><small>Usa la moneda del documento; los importes no se convierten.</small></label>
          <label class="ce-l">Aseguradora *<select class="o-sel" data-insurer><option value="">— Seleccionar aseguradora —</option>${insurers.map(a => `<option value="${esc(a.id)}" ${existing && a.id === existing.aseguradoraId ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select></label>
          <label class="ce-l">N.º real de póliza *<input class="o-sel" data-number value="${esc(existing && existing.numero || '')}" placeholder="No se genera un número ficticio"></label>
          <label class="ce-l">Estado *<select class="o-sel" data-status>${status.map(x => `<option ${existing && x === existing.estado ? 'selected' : (!existing && x === 'Vigente' ? 'selected' : '')}>${x}</option>`).join('')}</select></label>
          <label class="ce-l">Renovabilidad *<select class="o-sel" data-renewable><option value="" ${existing && renewabilityState(existing)==='UNKNOWN'?'selected':''}>Pendiente de validar</option><option value="yes" ${(!existing || renewabilityState(existing)==='YES')?'selected':''}>Renovable</option><option value="no" ${renewabilityState(existing)==='NO'?'selected':''}>No renovable</option></select></label>
          <label class="ce-l">Ramo *<select class="o-sel" data-ramo>${rs.map(x => `<option ${x === initialRamo ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="ce-l">Producto / subramo *<select class="o-sel" data-product>${initialSubs.map(x => `<option ${existing && (existing.producto === x || existing.subramo === x) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        </div>
        <div class="gi-form-section-title"><span>📅</span><div>Vigencia y plan de pago<small>Las frecuencias fijas determinan automáticamente la cantidad de recibos; Mensual permite ajustar la cantidad.</small></div></div>
        <div class="cgrid">
          <label class="ce-l">Inicio vigencia *<input type="date" class="o-sel" data-start value="${esc(start)}"></label>
          <label class="ce-l">Fin vigencia *<input type="date" class="o-sel" data-end value="${esc(end)}"></label>
          <label class="ce-l">Fecha de emisión según póliza<input type="date" class="o-sel" data-issue-date value="${esc(existing && existing.fechaEmision || '')}"><small>En contado, confirma esta fecha del documento: el requerimiento vence un mes calendario después. No se infiere desde la vigencia.</small></label>
          <label class="ce-l">Frecuencia<select class="o-sel" data-frequency>${frequencies.map(x => `<option ${existing && x === existing.frecuencia ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="ce-l">Cantidad de recibos<input type="number" min="1" max="24" class="o-sel" data-installments value="${esc(existing && existing.cuotas || Orbit.primas.cuotasDe(existing && existing.frecuencia || 'Contado'))}"><small data-installments-hint></small></label>
          <label class="ce-l">Forma de pago<select class="o-sel" data-payment-form><option value="" ${!existing || !existing.formaPago ? 'selected' : ''}>Pendiente de validar</option>${forms.map(x => `<option ${existing && x === existing.formaPago ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="ce-l">Conducto<select class="o-sel" data-conduct><option value="" ${!existing || !existing.conducto ? 'selected' : ''}>Pendiente de validar</option>${conducts.map(x => `<option ${existing && x === existing.conducto ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        </div>
        <details class="card pad" data-contractual-calendar-panel ${existing && existing.vencimientosDocumentados && existing.vencimientosDocumentados.length ? "open" : ""}><summary style="cursor:pointer;font-weight:700">Vencimientos excepcionales según documento (opcional)</summary><div class="muted" style="font-size:12px;margin:8px 0">Normalmente no necesitas escribir nada aquí: la plataforma genera todos los recibos según el inicio de vigencia y la periodicidad. Solo ábrelo si el documento trae fechas distintas.</div><label class="ce-l">Una línea por recibo, únicamente si existe calendario especial<textarea class="o-sel" data-documented-calendar rows="3" placeholder="Ejemplo: 1 | 2026-11-18 | requerimiento 123">${esc(Orbit.primas.formatCalendarioDocumentado(existing && existing.vencimientosDocumentados))}</textarea><small>Formato: cuota | AAAA-MM-DD | referencia del documento. Si no tienes esas fechas, deja el campo vacío y utiliza el calendario calculado.</small></label></details>
        <div class="gi-form-section-title"><span>💰</span><div>Prima y condiciones<small data-tax-note>IVA según país y ramo. Emisión, asistencia y recargo continúan editables para conservar excepciones reales.</small></div></div>
        <div class="cgrid">
          <label class="ce-l">Prima neta *<input type="number" min="0" step="0.01" class="o-sel" data-net value="${esc(existing && existing.primaNeta || 0)}"></label>
          <label class="ce-l">Gastos de emisión<input type="number" min="0" step="0.01" class="o-sel" data-issue value="${esc(existing ? (existing.gastosEmision || 0) : '')}"></label>
          <label class="ce-l">Otros / asistencias<input type="number" min="0" step="0.01" class="o-sel" data-other value="${esc(existing && existing.otros || 0)}"></label>
          <label class="ce-l">Cargo documentado no gravado con IVA<input type="number" min="0" step="0.01" class="o-sel" data-nonvat value="${esc(existing && existing.cargoNoGravadoMonto || 0)}"></label>
          <label class="ce-l">Concepto del cargo no gravado<input class="o-sel" data-nonvat-concept value="${esc(existing && existing.cargoNoGravadoConcepto || '')}" placeholder="Concepto indicado por la aseguradora"></label>
          <label class="ce-l">Documento del cargo no gravado<input class="o-sel" data-nonvat-ref value="${esc(existing && existing.cargoNoGravadoDocumentRef || '')}" placeholder="Referencia verificable del documento"></label>
          <label class="ce-l">IVA %<input type="number" min="0" max="100" step="0.01" class="o-sel" data-tax value="${esc(existing ? storedTaxPct(existing) : '')}"></label>
          <label class="ce-l">Recargo financiero %<input type="number" min="0" step="0.01" class="o-sel" data-surcharge value="${esc(existing && existing.recargoFinPct != null ? existing.recargoFinPct : '')}"></label>
          <label class="ce-l">Suma asegurada<input type="number" min="0" step="0.01" class="o-sel" data-sum value="${esc(existing && existing.sumaAsegurada || 0)}"></label>
        </div><div class="muted" data-financial-rule-note style="font-size:12px">Los importes automáticos se sujetan a la aseguradora, ramo y modalidad; puedes corregirlos con respaldo.</div>
        ${!existing ? '<div class="gi-form-section-title"><span>💼</span><div>Comisiones de esta póliza<small>Confirma los porcentajes con la planilla o la configuración vigente del vendedor.</small></div></div><div class="cgrid"><label class="ce-l">Comisión aseguradora % de prima neta *<input type="number" min="0" max="100" step="0.01" class="o-sel" data-commission-insurer value="" placeholder="Porcentaje documentado"></label><label class="ce-l">Participación vendedor % de comisión *<input type="number" min="0" max="100" step="0.01" class="o-sel" data-commission-seller value="" placeholder="Porcentaje confirmado"></label></div>' : ''}
        <div class="card pad gi-policy-preview" data-preview></div>
        <div data-vehicle class="gi-vehicle-panel" style="display:none"><div class="gi-form-section-title"><span>🚘</span><div>Vehículo asegurado<small>Completa el riesgo vinculado a esta póliza.</small></div></div><div class="cgrid" style="margin-top:12px"><label class="ce-l">Marca<input class="o-sel" data-vbrand value="${esc(existingVehicle && existingVehicle.marca || '')}"></label><label class="ce-l">Línea<input class="o-sel" data-vline value="${esc(existingVehicle && existingVehicle.linea || '')}"></label><label class="ce-l">Placa<input class="o-sel" data-vplate value="${esc(existingVehicle && existingVehicle.placa || '')}"></label><label class="ce-l">Año<input type="number" class="o-sel" data-vyear value="${esc(existingVehicle && existingVehicle.anio || '')}"></label><label class="ce-l">Uso<input class="o-sel" data-vuse value="${esc(existingVehicle && existingVehicle.uso || 'Particular')}"></label><label class="ce-l">Color<input class="o-sel" data-vcolor value="${esc(existingVehicle && existingVehicle.color || '')}"></label><label class="ce-l">VIN<input class="o-sel" data-vvin value="${esc(existingVehicle && existingVehicle.vin || '')}"></label><label class="ce-l">Chasis<input class="o-sel" data-vchasis value="${esc(existingVehicle && existingVehicle.chasis || '')}"></label><label class="ce-l">Motor<input class="o-sel" data-vmotor value="${esc(existingVehicle && existingVehicle.motor || '')}"></label></div></div>
        ${existing ? '<label class="ce-l">Motivo del cambio *<textarea class="o-sel" data-reason style="min-height:58px"></textarea></label>' : ''}
        ${assignmentCorrectionAvailable ? '<label class="ce-l"><span><input type="checkbox" data-assignment-mode data-assignment-field> Corregir asesor con respaldo documental</span></label><div class="card pad" data-assignment-panel style="display:none"><p class="cfg-note">Revisa el cambio de responsable con la fuente confirmada por Dirección. La prima, el calendario, los pagos y las comisiones históricas conservan sus valores y atribución originales.</p><label class="ce-l"><span><input type="checkbox" data-assignment-client data-assignment-field> Actualizar también responsable del cliente</span></label><div class="cgrid" style="margin-top:10px"><label class="ce-l">Referencia de la decisión de Dirección *<input class="o-sel" data-assignment-decision data-assignment-field placeholder="Decisión o instrucción documentada"></label><label class="ce-l">Periodo del documento *<input type="month" class="o-sel" data-assignment-period data-assignment-field></label><label class="ce-l">Documento / referencia *<input class="o-sel" data-assignment-source data-assignment-field placeholder="Archivo o referencia del expediente"></label><label class="ce-l">Hoja / renglón *<input class="o-sel" data-assignment-line data-assignment-field placeholder="Referencia exacta en el documento"></label></div><label class="ce-l" style="margin-top:10px">Seleccionar documento para verificarlo<input type="file" class="o-sel" data-assignment-file data-assignment-field accept=".xlsx,.xls,.csv,.pdf,.json,.txt"></label><details style="margin-top:10px"><summary>Verificación documental</summary><label class="ce-l">Huella SHA-256 del documento original<input class="o-sel mono" data-assignment-sha data-assignment-field maxlength="64" placeholder="Se completa al seleccionar el documento"></label></details><div data-assignment-summary class="cfg-note" style="margin-top:12px">La previsualización consultará esta póliza y su cliente antes de habilitar la confirmación.</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn ghost" data-assignment-preview>Previsualizar corrección</button><button class="btn primary" data-assignment-confirm disabled>Confirmar corrección</button></div></div>' : ''}
        <div class="hint error" data-error style="display:none"></div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card)">${existing ? '<button class="btn ghost" data-delete style="margin-right:auto;color:var(--danger,var(--red))">Eliminar</button>' : ''}<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>${existing ? 'Guardar y sincronizar recibos' : 'Crear póliza y recibos'}</button></div>`;
    const b = modal('policy-v1199', inner, 800), $ = s => b.querySelector(s);
    const assignmentMode = $('[data-assignment-mode]');
    let assignmentReceipt = null, assignmentIntent = '', assignmentFileSequence = 0;
    if(opts.focusField==='renovabilidad')setTimeout(()=>{const el=$('[data-renewable]');if(el&&el.scrollIntoView)el.scrollIntoView({block:'center'});if(el)el.focus();},0);
    const clientEl = $('[data-client]'), advisorEl = $('[data-advisor]'), insurerEl = $('[data-insurer]'), ramoEl = $('[data-ramo]'), productEl = $('[data-product]');
    const currencyEl = $('[data-currency]');
    const clientSearch = $('[data-client-search]');
    async function refreshAdvisors(preferredId) {
      const sequence = ++advisorRosterSequence;
      const save = $('[data-save]');
      const country2 = String(client().pais || '').toUpperCase();
      const hint = $('[data-advisor-hint]');
      advisorRosterConfirmed = false;
      advisors = [];
      advisorEl.disabled = true;
      advisorEl.innerHTML = '<option value="">Consultando asesores habilitados…</option>';
      if (save) save.disabled = true;
      try {
        const service = Orbit.assignableAdvisorRoster;
        if (!service || typeof service.list !== 'function') throw Error('ASSIGNABLE_ADVISOR_ROSTER_REQUIRED');
        const rows = await service.list(country2, { force: true });
        if (!b.isConnected || sequence !== advisorRosterSequence) return;
        advisors = rows.filter(a => a && a.id && a.nombre && a.assignable === true &&
          a.roleEligible === true && a.activo !== false &&
          [].concat(a.paises || []).includes(country2));
        advisorEl.innerHTML = '<option value="">— Seleccionar asesor habilitado —</option>' +
          advisors.map(a => '<option value="'+esc(a.id)+'">'+esc(a.nombre)+'</option>').join('');
        const desiredId = preferredId || '';
        if (desiredId && advisors.some(a => a.id === desiredId)) advisorEl.value = desiredId;
        else if (existing && desiredId === initialAdvisorId && desiredId) {
          // Preserve the historical assignment on an edit, but do not allow
          // it to be selected for a new policy or reassigned to other records.
          const historical = S().get('asesores', desiredId);
          advisorEl.insertAdjacentHTML('beforeend', '<option value="'+esc(desiredId)+'" data-historical="1">'+esc(historical && historical.nombre || 'Asesor histórico')+' · asignación anterior</option>');
          advisorEl.value = desiredId;
        }
        advisorEl.disabled = false;
        advisorRosterConfirmed = true;
        if (save) save.disabled = false;
        if (hint) hint.textContent = advisors.length ? 'Lista vigente de Equipos · '+advisors.length+' asesor(es) habilitado(s) para '+country2+'.' : 'No hay asesores habilitados para '+country2+'. Revisa roles y país en Equipos.';
        resetNewCommissions('seller');
      } catch (error) {
        if (!b.isConnected || sequence !== advisorRosterSequence) return;
        if (hint) hint.textContent = 'No se pudo verificar el padrón vigente. Por seguridad, no se permite guardar hasta recuperarlo.';
      }
    }
    function paintClientOptions(query) {
      const current = clientEl.value || (selectedClient && selectedClient.id) || '';
      const q = String(query || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
      const matches = !q ? clients : clients.filter(c => [c.nombre,c.identificacion,c.email].some(v => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').includes(q)));
      clientEl.innerHTML = matches.length ? matches.map(c => '<option value="'+esc(c.id)+'">'+esc(c.nombre)+(c.identificacion?' · '+esc(c.identificacion):'')+'</option>').join('') : '<option value="">Sin coincidencias</option>';
      if (matches.some(c => c.id === current)) clientEl.value = current;
    }
    if (clientSearch) clientSearch.addEventListener('input', () => paintClientOptions(clientSearch.value));
    function client() { return S().get('clientes', clientEl.value) || selectedClient; }
    function refreshCountry() {
      const c = client(), country2 = c.pais || '', currencies = E.policyCurrencies(country2);
      const currency2 = currencies.includes(currencyEl.value) ? currencyEl.value : currencies[0] || '';
      currencyEl.innerHTML = '<option value="">— Seleccionar —</option>'+currencies.map(value => '<option value="'+esc(value)+'">'+esc(value)+'</option>').join('');
      currencyEl.value = currency2;
      $('[data-country]').value = country2;
      const taxNote = $('[data-tax-note]'); if (taxNote) taxNote.textContent = 'IVA según país y ramo. Emisión, asistencia, IVA y recargo continúan editables para conservar excepciones reales.';
      const availableInsurers = linkedInsurers(country2);
      insurerEl.innerHTML = '<option value="">— Seleccionar aseguradora —</option>' + availableInsurers.map(a => `<option value="${esc(a.id)}">${esc(a.nombre)}</option>`).join('');
      insurerEl.value = existing && availableInsurers.some(a => a.id === existing.aseguradoraId) ? existing.aseguradoraId : '';
      ramoEl.innerHTML = ramos(country2).map(x => `<option>${esc(x)}</option>`).join(''); refreshProducts('');
      refreshAdvisors(existing ? initialAdvisorId : (c.asesorId || ''));
    }
    function refreshProducts(preferred, preserveSourceValue) {
      const current = preferred != null ? String(preferred) : String(productEl.value || '');
      const options = subramos(client().pais, ramoEl.value).slice();
      productEl.innerHTML = '<option value="">— Seleccionar producto —</option>'+options.map(x => `<option>${esc(x)}</option>`).join('');
      if (preserveSourceValue === true && current && !options.includes(current)) {
        productEl.insertAdjacentHTML('beforeend','<option data-source-taxonomy="preserved" value="'+esc(current)+'">'+esc(current)+'</option>');
        productEl.value=current;
      } else {
        productEl.value=current&&options.includes(current)?current:'';
      }
      $('[data-vehicle]').style.display = /auto|veh/i.test(ramoEl.value) ? '' : 'none'; preview();
    }
    function syncInstallments() {
      const frequency = $('[data-frequency]').value;
      const input = $('[data-installments]');
      const monthly = (A && A.norm ? A.norm(frequency) : String(frequency || '').toLowerCase().replace(/[^a-z0-9]/g,'')) === 'mensual';
      const fixed = Orbit.primas && Orbit.primas.cuotasDe ? (+Orbit.primas.cuotasDe(frequency) || 1) : 1;
      if (monthly) {
        input.readOnly = false;
        if (!(+input.value > 0)) input.value = fixed || 12;
        $('[data-installments-hint]').textContent = 'Editable en frecuencia mensual.';
      } else {
        input.value = fixed;
        input.readOnly = true;
        $('[data-installments-hint]').textContent = 'Definido automáticamente por la frecuencia: ' + fixed + '.';
      }
      preview();
    }
    function resetNewCommissions(scope) {
      if (existing) return;
      if (scope !== 'seller') {
        const insurerRate = insurerCommission(insurerEl.value, ramoEl.value, productEl.value);
        $('[data-commission-insurer]').value = insurerRate == null ? '' : String(insurerRate);
      }
      if (scope !== 'insurer') {
        const sellerRate = sellerCommission(advisorEl.value);
        $('[data-commission-seller]').value = sellerRate == null ? '' : String(sellerRate);
      }
      preview();
    }
    function raw() {
      const c = client(), country2 = c.pais || '', currency2 = currencyEl.value;
      const count=E.installmentsForFrequency($('[data-frequency]').value,Number($('[data-installments]').value)||1);
      const financialRule=insurerPremiumRule(insurerEl.value,ramoEl.value);
      if(financialRule?.maxCuotas!=null&&count>Number(financialRule.maxCuotas))throw new RangeError('cuotas_superan_maximo_aseguradora');
      if(!existing && count>1 && !$('[data-surcharge]').value.trim())throw new RangeError('recargo_financiero_requiere_confirmacion');
      const documented = {}, amount = $('[data-nonvat]').value, concept = $('[data-nonvat-concept]').value.trim(), ref = $('[data-nonvat-ref]').value.trim();
      if (Number(amount) !== 0 || concept || ref || existing && Object.prototype.hasOwnProperty.call(existing,'cargoNoGravadoMonto')) {
        Object.assign(documented, Orbit.primas.cargoNoGravado({ cargoNoGravadoMonto: amount, cargoNoGravadoConcepto: concept, cargoNoGravadoDocumentRef: ref }));
      }
      const calendar = $('[data-documented-calendar]').value;
      if (calendar.trim() || existing && Object.prototype.hasOwnProperty.call(existing,'vencimientosDocumentados')) {
        documented.vencimientosDocumentados = Orbit.primas.parseCalendarioDocumentado(calendar, E.installmentsForFrequency($('[data-frequency]').value, +$('[data-installments]').value));
      }
      return {
        ...documented,
        ...(!existing ? ($('[data-frequency]').value==='Contado' ? { cashRequirementMode: 'ISSUE_PLUS_ONE_CALENDAR_MONTH_V1' } : { cashGraceDays: 30 }) : {}),
        id: existing && existing.id, tenantId: existing && existing.tenantId || A.tenantId(), clienteId: c.id, asesorId: advisorEl && advisorEl.value || c.asesorId,
        pais: country2, moneda: currency2, aseguradoraId: insurerEl.value, numero: $('[data-number]').value.trim(), estado: $('[data-status]').value,
        ramo: ramoEl.value, subramo: productEl.value, producto: productEl.value, renovable: $('[data-renewable]').value==='yes' ? true : ($('[data-renewable]').value==='no' ? false : null), vigenciaInicio: $('[data-start]').value, vigenciaFin: $('[data-end]').value,
        fechaEmision: $('[data-issue-date]').value,
        frecuencia: $('[data-frequency]').value, formaPago: $('[data-payment-form]').value, conducto: $('[data-conduct]').value,
        cuotas: +$('[data-installments]').value || 1, ivaPct: $('[data-tax]').value.trim() === '' ? countryTaxPct(country2, ramoEl.value) : +$('[data-tax]').value, primaNeta: +$('[data-net]').value || 0, gastosEmision: +$('[data-issue]').value || 0,
        otros: +$('[data-other]').value || 0, recargoFinPct: +$('[data-surcharge]').value || 0,
        recargoFinBase:financialRule?.recargoFinBase||'neta', sumaAsegurada: +$('[data-sum]').value || 0,
        comAseguradoraPct: existing ? existing.comAseguradoraPct || 0 : explicitCommission($('[data-commission-insurer]').value),
        comVendedorPct: existing ? existing.comVendedorPct || 0 : explicitCommission($('[data-commission-seller]').value),
        fuente: existing && existing.fuente || 'ingreso_manual_plataforma',
        vehiculo: /auto|veh/i.test(ramoEl.value) ? { id: existingVehicle && existingVehicle.id || '', marca: $('[data-vbrand]').value.trim(), linea: $('[data-vline]').value.trim(), placa: $('[data-vplate]').value.trim(), anio: $('[data-vyear]').value, uso: $('[data-vuse]').value.trim(), color: $('[data-vcolor]').value.trim(), vin: $('[data-vvin]').value.trim(), chasis: $('[data-vchasis]').value.trim(), motor: $('[data-vmotor]').value.trim(), sumaAsegurada: +$('[data-sum]').value || 0 } : null
      };
    }
    // I6.6: never overwrite a documented human premium override or an old policy.
    // Only the owner-confirmed GT vehicle rules are eligible for automatic defaults.
    let issueManuallyEdited=!!existing, assistanceManuallyEdited=!!existing, surchargeManuallyEdited=!!existing, taxManuallyEdited=!!existing, endManuallyEdited=!!existing;
    function syncFinancialDefaults(){
      if(existing)return;
      const insurer=S().get('aseguradoras',insurerEl.value)||{};
      const country2=String(client().pais||'').toUpperCase(),vehicle=/auto|veh/i.test(ramoEl.value);
      if(!taxManuallyEdited)$('[data-tax]').value=String(countryTaxPct(country2,ramoEl.value));
      const rule=insurerPremiumRule(insurerEl.value,ramoEl.value),other=$('[data-other]');
      if(vehicle&&!assistanceManuallyEdited&&rule?.asistenciaAutosMonto!=null)other.value=String(Number(rule.asistenciaAutosMonto));
      const net=Number($('[data-net]').value)||0,assistance=Number(other.value)||0;
      const fee=$('[data-issue]'),pct=$('[data-surcharge]'),note=$('[data-financial-rule-note]'),hint=$('[data-installments-hint]');
      let ruleNote='Gastos y recargos sujetos a la regla documental de aseguradora y producto.';
      if(!issueManuallyEdited&&country2==='GT'){
        let amount=null;
        if(rule?.gastosEmisionPct!=null){
          const base=rule.gastosEmisionBase==='netaMasAsistencia'?net+assistance:net;
          amount=Orbit.primas.r2(base*Number(rule.gastosEmisionPct)/100);
          ruleNote='Gastos de emisión calculados desde la ficha de la aseguradora ('+rule.gastosEmisionPct+' %).';
        }else if(vehicle){amount=Orbit.primas.r2(net*.05);ruleNote='Regla general de Dirección: emisión 5 % sobre neta; registra cualquier excepción en la ficha de aseguradora.';}
        if(amount!==null)fee.value=String(amount);
      }
      const freq=$('[data-frequency]').value,installments=E.installmentsForFrequency(freq,Number($('[data-installments]').value)||1);
      const pay=String($('[data-payment-form]').value||'');
      if(!surchargeManuallyEdited){
        const configured=rule?.recargosPorCuotas||{};
        if(installments===1||pay==='Visa Cuotas'||rule?.cobraRecargo===false)pct.value='0';
        else if(configured[String(installments)]!=null)pct.value=String(configured[String(installments)]);
        else if(freq==='Mensual'&&installments<=11)pct.value=String(installments);
        else if(freq==='Mensual'&&installments===12)pct.value='13.5';
        else pct.value='';
      }
      if(rule?.maxCuotas!=null&&hint)hint.textContent='Máximo configurado para '+ramoEl.value+': '+rule.maxCuotas+' recibos.';
      if(installments>1&&pct.value.trim()==='')ruleNote+=' Recargo fraccionado por confirmar con la aseguradora antes de guardar.';
      else if(rule)ruleNote+=' Base de recargo: '+(rule.recargoFinBase==='netaMasEmision'?'neta más gastos de emisión':'prima neta')+'.';
      if(note)note.textContent=ruleNote;
    }
    function preview() {
      try {
      const preserve=!!existing&&(!nonRenewalBaseline||metadataOnlyPatch()!==null);
      const prepared=preserve?existing:E.preparePolicy(raw(),existing||null,'preview');
      const recs=preserve?(S().where('recibosEsperados',r=>r.polizaId===existing.id&&String(r.estado||'').toLowerCase()!=='anulado')||[]):E.expectedReceipts(prepared);
      const active=E.isActiveState(prepared.estado);
      const preview=$('[data-preview]');
      const total=prepared.primaTotal!=null?prepared.primaTotal:prepared.prima;
      const amount=value=>preserve&&value==null?'No desglosado en el registro':money(prepared.moneda,value);
      preview.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start"><div><small class="muted">${preserve?'Valores existentes · sin recálculo por asesor o renovabilidad':'Resultado antes de guardar'}</small><b style="display:block">${active ? recs.length + ' recibo(s) '+(preserve?'existente(s) cargado(s)':'en cartera') : 'Histórico · sin cartera nueva'}</b></div><b>${amount(total)}</b></div><div class="asg197-info-grid" style="margin-top:10px"><div><small>Prima neta</small><b>${amount(prepared.primaNeta)}</b></div><div><small>Gastos financieros</small><b>${amount(prepared.gastosFinan)}</b></div><div><small>IVA</small><b>${amount(prepared.ivaMonto)}</b></div><div><small>Cargo no gravado${prepared.cargoNoGravadoConcepto?' · '+esc(prepared.cargoNoGravadoConcepto):''}</small><b>${money(prepared.moneda,prepared.cargoNoGravadoMonto||0)}</b></div><div><small>Total</small><b>${amount(total)}</b></div></div>`;
      $('[data-save]').textContent=assignmentMode&&assignmentMode.checked?'Confirma en la corrección documentada':preserve?'Guardar sin recalcular recibos':existing?'Guardar y sincronizar recibos':'Crear póliza y recibos';
      $('[data-save]').disabled=!advisorRosterConfirmed||!!(assignmentMode&&assignmentMode.checked);
      if(active&&recs.length)preview.insertAdjacentHTML('beforeend','<div style="margin-top:12px"><div style="font-weight:800;font-size:14px;margin-bottom:7px">🧾 '+(preserve?'Calendario existente que se conserva':'Calendario que quedará guardado')+'</div><div style="max-height:190px;overflow:auto;border:1px solid var(--line);border-radius:10px"><table class="tbl"><thead><tr><th>Recibo</th><th>Vencimiento</th><th>Límite operativo</th><th class="num">Monto</th></tr></thead><tbody>'+recs.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.fechaVencimientoContractual||r.vence||r.fechaVencimiento||'—')+'</td><td>'+esc(r.fechaLimite||'—')+'</td><td class="num">'+esc(money(prepared.moneda,r.montoTotal!=null?r.montoTotal:r.monto))+'</td></tr>').join('')+'</tbody></table></div></div>');
      if(preserve&&!recs.length)preview.insertAdjacentHTML('beforeend','<p class="cfg-note">No hay recibos cargados en esta vista. Esta edición conserva el plan existente: no crea, elimina ni recalcula recibos.</p>');
      } catch(error) {
        const code=String(error&&error.message||''), message=errorText([code]);
        $('[data-preview]').innerHTML='<div role="alert" class="hint error" style="display:block">No se puede calcular el calendario todavía. '+esc(message)+'</div>';
        if(/^calendario_documentado_/.test(code))$('[data-documented-calendar]').setAttribute('aria-invalid','true');
        // Never silently disable the button: the save handler must expose the exact validation problem.
        $('[data-save]').disabled=!advisorRosterConfirmed||!!(assignmentMode&&assignmentMode.checked);
      }
    }
    clientEl.addEventListener('change', () => { refreshCountry(); resetNewCommissions(); }); ramoEl.addEventListener('change', () => refreshProducts('', false));
    [insurerEl, ramoEl, productEl].forEach(el => el.addEventListener('change', () => resetNewCommissions('insurer')));
    advisorEl.addEventListener('change', () => { resetNewCommissions('seller'); if(existing)preview(); });
    $('[data-end]').addEventListener('input',()=>{endManuallyEdited=true;});
    $('[data-start]').addEventListener('change', () => { if(!endManuallyEdited) $('[data-end]').value=plusYear($('[data-start]').value); preview(); });
    $('[data-issue]').addEventListener('input',()=>{issueManuallyEdited=true;});
    $('[data-other]').addEventListener('input',()=>{assistanceManuallyEdited=true;});
    $('[data-tax]').addEventListener('input',()=>{taxManuallyEdited=true;});
    $('[data-surcharge]').addEventListener('input',()=>{surchargeManuallyEdited=true;});
    [insurerEl,ramoEl,productEl,$('[data-payment-form]'),$('[data-frequency]')].forEach(el=>el.addEventListener('change',()=>{syncFinancialDefaults();preview();}));
    $('[data-frequency]').addEventListener('change', syncInstallments);
    b.querySelectorAll('input,select').forEach(el => el.addEventListener('input',()=>{syncFinancialDefaults();preview();}));
    $('[data-documented-calendar]').addEventListener('input', preview);
    $('[data-import]').addEventListener('click', () => { b.remove(); Orbit.importa.open('polizas', { scope: { clienteId: selectedClient.id } }); });
    const deletePolicy = $('[data-delete]');
    if (deletePolicy && existing) deletePolicy.addEventListener('click', async () => {
      if (!Orbit.recordDelete) return toast('Eliminación canónica no disponible');
      deletePolicy.disabled = true;
      try {
        const result = await Orbit.recordDelete.remove('polizas', existing.id, { label: existing.numero || existing.id });
        if (result && result.ok) {
          b.remove();
          location.hash = '#/cliente360?c=' + encodeURIComponent(existing.clienteId) + '&t=polizas';
          return;
        }
      } catch (error) {
        toast('No fue posible confirmar la eliminación de la póliza');
      }
      deletePolicy.disabled = false;
    });
    let nonRenewalBaseline = null;
    function otherPolicyFieldsUnchanged() {
      return !!nonRenewalBaseline && nonRenewalBaseline.every(function(item){
        return item.el.isConnected && item.el.value === item.value;
      });
    }
    function metadataOnlyPatch(){
      if(!existing||!nonRenewalBaseline)return null;
      if(!nonRenewalBaseline.every(item=>item.el.isConnected&&
          (item.el.matches('[data-advisor]')||item.el.value===item.value)))return null;
      const patch={},selectedAdvisor=advisorEl.value||initialAdvisorId;
      if(selectedAdvisor!==initialAdvisorId)patch.asesorId=selectedAdvisor;
      const renewal=$('[data-renewable]').value==='yes'?true:$('[data-renewable]').value==='no'?false:null;
      if((renewal===true?'YES':renewal===false?'NO':'UNKNOWN')!==renewabilityState(existing))patch.renovable=renewal;
      return patch;
    }
    function invalidateAssignmentPreview() {
      if (!assignmentMode) return;
      assignmentReceipt = null; assignmentIntent = '';
      $('[data-assignment-confirm]').disabled = true;
      $('[data-assignment-summary]').textContent = 'Previsualiza los registros actuales antes de confirmar la corrección.';
    }
    function assignmentSpec() {
      const patch = metadataOnlyPatch(), updateClient = $('[data-assignment-client]').checked === true;
      if (!assignmentMode || !assignmentMode.checked || !existing || !patch ||
          Object.keys(patch).some(key => key !== 'asesorId'))
        throw new Error('La corrección documentada cambia únicamente el asesor. Guarda otros cambios por separado.');
      if (!patch.asesorId && !updateClient) throw new Error('Selecciona un asesor distinto o revisa el responsable del cliente.');
      if (!advisorRosterConfirmed || !advisors.some(row => row.id === advisorEl.value))
        throw new Error('Selecciona un asesor habilitado para el país desde Equipos.');
      const reason = $('[data-reason]').value.trim(), sourceAuthority = {
        decisionRef: $('[data-assignment-decision]').value.trim(), sourceReference: $('[data-assignment-source]').value.trim(),
        sourceSha256: $('[data-assignment-sha]').value.trim().toLowerCase(), lineRef: $('[data-assignment-line]').value.trim(),
        period: $('[data-assignment-period]').value.trim()
      };
      if (reason.length < 8 || sourceAuthority.decisionRef.length < 4 || !sourceAuthority.sourceReference || !sourceAuthority.lineRef ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(sourceAuthority.period) || !/^[a-f0-9]{64}$/.test(sourceAuthority.sourceSha256))
        throw new Error('Completa el motivo, la decisión, el periodo y la referencia exacta del documento verificado.');
      return { version: 1, operation: 'preview', clientId: existing.clienteId, policyIds: [existing.id],
        updateClient, targetAdvisorId: advisorEl.value, reason, sourceAuthority };
    }
    if (assignmentMode) {
      assignmentMode.addEventListener('change', () => {
        invalidateAssignmentPreview();
        $('[data-assignment-panel]').style.display = assignmentMode.checked ? '' : 'none';
        $('[data-save]').disabled = assignmentMode.checked === true;
        preview();
      });
      b.querySelectorAll('input,select').forEach(el => {
        el.addEventListener('input', invalidateAssignmentPreview);
        el.addEventListener('change', invalidateAssignmentPreview);
      });
      $('[data-reason]').addEventListener('input', invalidateAssignmentPreview);
      $('[data-assignment-file]').addEventListener('change', async () => {
        const file = $('[data-assignment-file]').files && $('[data-assignment-file]').files[0], sequence = ++assignmentFileSequence;
        $('[data-assignment-sha]').value = '';
        if (!file) return;
        try {
          if (file.size > 30 * 1024 * 1024) throw new Error('El documento supera 30 MB. Usa su referencia documental y la huella ya verificada.');
          if (!window.crypto || !window.crypto.subtle || typeof file.arrayBuffer !== 'function')
            throw new Error('Este navegador no pudo verificar el archivo. Usa la huella documental ya confirmada.');
          const bytes = await file.arrayBuffer(), digest = await window.crypto.subtle.digest('SHA-256', bytes);
          if (sequence !== assignmentFileSequence || !b.isConnected) return;
          $('[data-assignment-sha]').value = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
          if (!$('[data-assignment-source]').value.trim()) $('[data-assignment-source]').value = file.name;
          invalidateAssignmentPreview();
        } catch (error) {
          $('[data-error]').style.display = ''; $('[data-error]').textContent = String(error.message || error);
        }
      });
      $('[data-assignment-preview]').addEventListener('click', async () => {
        const button = $('[data-assignment-preview]'), err = $('[data-error]');
        invalidateAssignmentPreview(); err.style.display = 'none';
        try {
          if (protectedPreviewRealPolicy(existing.id)) throw new Error('Esta Preview admite únicamente pólizas sintéticas para probar la corrección.');
          const spec = assignmentSpec(); button.disabled = true;
          const result = await E.correctAdvisorAssignment(spec);
          if (!result.ok) throw new Error(errorText(result.errors));
          assignmentReceipt = result; assignmentIntent = JSON.stringify(spec);
          const summary = result.summary || {}, fingerprints = result.preservationFingerprints;
          $('[data-assignment-summary]').innerHTML = '<b>Corrección verificada para '+esc(summary.targetAdvisorName || advisorEl.value)+'</b><p>'+Number(summary.changedPolicyCount || 0)+' póliza(s) cambiarán de asesor. '+(summary.clientChanged?'El responsable del cliente también cambiará.':'El responsable del cliente conserva su asignación.')+'</p><p>Se preservan '+Number(fingerprints.recibosEsperados && fingerprints.recibosEsperados.count || 0)+' recibos, '+Number(fingerprints.cobros && fingerprints.cobros.count || 0)+' cobros y '+Number(fingerprints.comisiones && fingerprints.comisiones.count || 0)+' comisiones históricas. Revisa estos cambios y confirma.</p>';
          $('[data-assignment-confirm]').disabled = false;
        } catch (error) { err.style.display = ''; err.textContent = String(error.message || error); }
        finally { button.disabled = false; }
      });
      $('[data-assignment-confirm]').addEventListener('click', async () => {
        const button = $('[data-assignment-confirm]'), err = $('[data-error]');
        try {
          const spec = assignmentSpec();
          if (!assignmentReceipt || assignmentIntent !== JSON.stringify(spec)) throw new Error('La selección cambió. Genera una nueva previsualización.');
          const commit = Object.assign({}, spec, { operation: 'commit', expectedBefore: assignmentReceipt.expectedBefore,
            expectedPreviewDigest: assignmentReceipt.previewDigest });
          button.disabled = true;
          const result = await E.correctAdvisorAssignment(commit);
          if (!result.ok) throw new Error(errorText(result.errors));
          b.remove(); toast('Asesor corregido y auditado; prima, recibos, pagos y comisiones históricas preservados.');
          location.hash = '#/cliente360?c=' + encodeURIComponent(existing.clienteId) + '&t=polizas';
        } catch (error) {
          invalidateAssignmentPreview(); err.style.display = ''; err.textContent = String(error.message || error);
        }
      });
    }
    $('[data-save]').addEventListener('click', async () => {
      const save = $('[data-save]'), reason = existing ? $('[data-reason]').value.trim() : 'Alta operativa desde plataforma';
      const err = $('[data-error]'), originalText = save.textContent;
      if (!existing && !insurerEl.value) { err.style.display=''; err.textContent='Selecciona la aseguradora real del documento antes de crear la póliza.'; insurerEl.focus(); return; }
      let payload;try{payload=raw();}catch(error){const code=String(error&&error.message||'');err.style.display='';err.textContent=errorText([code]);if(/^calendario_documentado_/.test(code)){const details=$('[data-contractual-calendar-panel]');if(details)details.open=true;const box=$('[data-documented-calendar]');if(box){box.setAttribute('aria-invalid','true');box.focus();}}return;}
      if (assignmentMode && assignmentMode.checked) { err.style.display = ''; err.textContent = 'Usa la previsualización y confirmación de la corrección documentada.'; return; }
      if (!advisorRosterConfirmed || !payload.asesorId ||
          (!advisors.some(a => a.id === payload.asesorId) && !(existing && payload.asesorId === initialAdvisorId))) {
        err.style.display=''; err.textContent='Selecciona un asesor habilitado para el país desde Equipos. Si falta, revisa su rol y país allí.';
        return;
      }
      const commissionAdvisor = S().get('asesores', payload.asesorId) || {};
      if (!existing && commissionAdvisor.comModo && commissionAdvisor.comModo !== 'comision') {
        err.style.display = ''; err.textContent = 'El vendedor usa otro modelo de comisión. Conserva esa configuración y registra este caso mediante su flujo correspondiente; no se convertirá a participación porcentual.';
        return;
      }
      if (!existing && (payload.comAseguradoraPct == null || payload.comVendedorPct == null)) {
        err.style.display = ''; err.textContent = 'Completa ambos porcentajes de comisión entre 0 y 100; no se sustituye una tarifa pendiente por cero.';
        const field = payload.comAseguradoraPct == null ? $('[data-commission-insurer]') : $('[data-commission-seller]');
        field.focus(); return;
      }
      if (existing && !reason) { err.style.display=''; err.textContent=ERROR_LABELS.motivo_requerido; $('[data-reason]').focus(); return; }
      const renewableNow=payload.renovable===true?'YES':payload.renovable===false?'NO':'UNKNOWN';
      const otherFieldsSame=!!existing&&otherPolicyFieldsUnchanged();
      const renewabilityOnly=otherFieldsSame&&renewableNow!==renewabilityState(existing);
      const metadataPatch=metadataOnlyPatch(),metadataOnly=!!metadataPatch&&Object.prototype.hasOwnProperty.call(metadataPatch,'asesorId');
      if(otherFieldsSame&&!renewabilityOnly){
        err.style.display='';err.textContent='No se detectaron otros cambios. Selecciona un valor distinto en Renovabilidad para registrar su actualización.';return;
      }
      if(existing&&protectedPreviewRealPolicy(existing.id)){err.style.display='';err.textContent='Esta Preview protege los registros reales. La persistencia se valida aquí con una póliza sintética equivalente; el cambio real se prueba únicamente en el gate LIVE autorizado.';return;}
      save.disabled = true; save.textContent = 'Guardando…';
      try {
        let result = existing
          ? await E.updatePolicy(existing.id,metadataOnly?metadataPatch:(renewabilityOnly?{renovable:payload.renovable}:payload),{motivo:reason})
          : await E.createPolicy(payload,{motivo:reason});
        if (!result.ok && result.correctable === true) {
          const plan = await E.updatePolicy(existing.id,payload,{motivo:reason,correctPlanWithPayments:true,previewOnly:true});
          if (!plan.ok) result = plan;
          else if (!await confirmPlanCorrection(plan, reason)) { save.disabled=false; save.textContent=originalText; return; }
          else result = await E.updatePolicy(existing.id,payload,{motivo:reason,correctPlanWithPayments:true});
        }
        if (!result.ok) {
          err.style.display='';err.textContent=errorText(result.errors);
          if((result.errors||[]).includes('operacion_atomica_no_confirmada')){
            const reference=String(result.operationId||'').replace(/[^A-Za-z0-9._:-]/g,'').slice(0,110);
            const match=String(result.error||'').match(/(?:permission-denied|deadline-exceeded|failed-precondition|already-exists|not-found|unavailable|internal|PRODUCT_[A-Z_]+)/);
            err.textContent+=(reference?' Referencia: '+reference+'.':'')+
              (match?' Código: '+match[0]+'.':'')+
              ' Verifica el estado antes de intentar otro guardado.';
            save.disabled=true;save.textContent='Verificación requerida';
            return;
          }
          save.disabled=false;save.textContent=originalText;return;
        }
        err.style.display = 'none'; b.remove(); toast(metadataOnly ? 'Responsable actualizado y auditado; importes, cartera y recibos preservados' : renewabilityOnly ? 'Renovabilidad actualizada y auditada; cartera y recibos preservados' : existing ? (result.receipts&&result.receipts.preserved&&result.receipts.preserved.length?'Plan corregido; los recibos pagados se conservaron':'Póliza actualizada; recibos y vehículo confirmados') : 'Póliza creada; recibos y vehículo confirmados');
        location.hash = '#/cliente360?c=' + encodeURIComponent(result.policy.clienteId) + '&t=polizas';
      } catch (error) {
        err.style.display = ''; err.textContent = 'No fue posible confirmar el guardado. Revisa y reintenta.';
        save.disabled = false; save.textContent = originalText;
      }
    });
    refreshProducts(initialProduct, true); syncInstallments(); resetNewCommissions(); syncFinancialDefaults(); preview();
    refreshAdvisors(initialAdvisorId);
    // Snapshot after default normalization: classify only user-originated form changes.
    nonRenewalBaseline=existing?Array.from(b.querySelectorAll('input,select')).concat($('[data-documented-calendar]'))
      .filter(el=>!el.matches('[data-client-search],[data-country],[data-renewable],[data-assignment-field]'))
      .map(el=>({el,value:el.matches('[data-advisor]')?initialAdvisorId:el.value})):null;
  }

  function openVehicleForm(vehicleId) {
    const current = S().get('vehiculos', vehicleId);
    if (!current) return toast('Vehículo no disponible');
    const initial = E.normalizeVehicle ? E.normalizeVehicle(current) : Object.assign({}, current);
    const policy = S().get('polizas', current.polizaId);
    const client = policy && S().get('clientes', policy.clienteId);
    if (!policy || !client) return toast('No fue posible resolver la póliza vinculada al vehículo.');
    if (!A.canView('clientes', client, 'cliente360')) return toast('Vehículo fuera de tu alcance');
    if (!E.canManagePolicies()) return requestCorrection(client, policy.id, 'editar vehículo');
    const value = v => esc(v == null || /^(undefined|null)$/i.test(String(v).trim()) ? '' : v);
    const inner = `
      <div style="padding:17px 20px;background:linear-gradient(135deg,#fff7f8 0%,#f7f4f0 68%,#f4f7fb 100%);border-bottom:1px solid #ebe5e0;display:flex;justify-content:space-between;align-items:center;gap:12px">
        <div><small class="muted" style="letter-spacing:.08em;text-transform:uppercase">🚘 Riesgo asegurado</small><b style="display:block;font-family:var(--f-display);font-size:18px">Editar vehículo · póliza ${value(policy.numero)}</b></div>
        <button class="imp-x" data-close aria-label="Cerrar">✕</button>
      </div>
      <div style="padding:18px 20px;display:grid;gap:14px">
        <div class="cfg-note">La edición actualiza el mismo vehículo y conserva su vínculo con cliente y póliza. No crea un registro nuevo.</div>
        <div class="cgrid">
          <label class="ce-l">Marca<input class="o-sel" data-vbrand value="${value(initial.marca)}"></label>
          <label class="ce-l">Línea / tipo<input class="o-sel" data-vline value="${value(initial.linea)}"></label>
          <label class="ce-l">Año<input type="number" class="o-sel" data-vyear value="${value(initial.anio)}"></label>
          <label class="ce-l">Placa<input class="o-sel" data-vplate value="${value(initial.placa)}"></label>
          <label class="ce-l">Uso<input class="o-sel" data-vuse value="${value(initial.uso)}"></label>
          <label class="ce-l">Color<input class="o-sel" data-vcolor value="${value(initial.color)}"></label>
          <label class="ce-l">Chasis / VIN<input class="o-sel" data-vchasis value="${value(initial.chasis || initial.vin)}"></label>
          <label class="ce-l">Motor<input class="o-sel" data-vmotor value="${value(initial.motor)}"></label>
          <label class="ce-l">Inciso<input class="o-sel" data-vinciso value="${value(initial.inciso)}"></label>
          <label class="ce-l">Suma asegurada<input type="number" min="0" step="0.01" class="o-sel" data-vsum value="${value(initial.sumaAsegurada)}"></label>
        </div>
        <label class="ce-l">Concepto / descripción<input class="o-sel" data-vconcept value="${value(initial.concepto || initial.descripcion)}"></label>
        <label class="ce-l">Motivo del cambio *<textarea class="o-sel" data-vreason style="min-height:58px" placeholder="Describe por qué se actualiza el vehículo"></textarea></label>
        <div class="hint error" data-verror style="display:none"></div>
      </div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;position:sticky;bottom:0;background:var(--card)"><button class="btn ghost" data-vdelete style="margin-right:auto;color:var(--danger,var(--red))">Eliminar</button><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-vsave>Guardar vehículo</button></div>`;
    const b = modal('vehicle-v1199', inner, 720), q = s => b.querySelector(s);
    const deleteVehicle = q('[data-vdelete]');
    if (deleteVehicle) deleteVehicle.addEventListener('click', async () => {
      if (!Orbit.recordDelete) return toast('Eliminación canónica no disponible');
      deleteVehicle.disabled = true;
      const vehicleLabel = [initial.marca, initial.linea, initial.placa].filter(Boolean).join(' · ') || current.id;
      try {
        const result = await Orbit.recordDelete.remove('vehiculos', current.id, { label: vehicleLabel });
        if (result && result.ok) {
          b.remove();
          location.hash = '#/cliente360?c=' + encodeURIComponent(policy.clienteId) + '&t=vehiculos';
          return;
        }
      } catch (error) {
        toast('No fue posible confirmar la eliminación del vehículo');
      }
      deleteVehicle.disabled = false;
    });
    q('[data-vsave]').addEventListener('click', async () => {
      const reason = q('[data-vreason]').value.trim(), err = q('[data-verror]'), save = q('[data-vsave]'), originalText = save.textContent;
      if (!reason) { err.style.display=''; err.textContent=ERROR_LABELS.motivo_requerido; q('[data-vreason]').focus(); return; }
      const edited = {
        marca: q('[data-vbrand]').value.trim(), linea: q('[data-vline]').value.trim(), anio: q('[data-vyear]').value,
        placa: q('[data-vplate]').value.trim(), uso: q('[data-vuse]').value.trim(), color: q('[data-vcolor]').value.trim(),
        chasis: q('[data-vchasis]').value.trim(), motor: q('[data-vmotor]').value.trim(),
        inciso: q('[data-vinciso]').value.trim(), sumaAsegurada: q('[data-vsum]').value === '' ? '' : +q('[data-vsum]').value,
        concepto: q('[data-vconcept]').value.trim(), descripcion: q('[data-vconcept]').value.trim()
      };
      const displayedChassisBefore = String(initial.chasis || initial.vin || '').trim();
      const displayedChassisAfter = q('[data-vchasis]').value.trim();
      if (displayedChassisAfter !== displayedChassisBefore) edited.vin = displayedChassisAfter;
      const vehicle = { id: current.id };
      Object.keys(edited).forEach(key => {
        const before = initial[key] == null ? '' : String(initial[key]).trim();
        const after = edited[key] == null ? '' : String(edited[key]).trim();
        if (before !== after) vehicle[key] = edited[key];
      });
      if (Object.keys(vehicle).length === 1) { b.remove(); toast('No hay cambios en el vehículo.'); return; }
      save.disabled=true; save.textContent='Guardando…';
      try {
        const result = await E.updatePolicy(policy.id, { vehiculo: vehicle }, { motivo: reason });
        if (!result || !result.ok) { err.style.display=''; err.textContent=errorText(result && result.errors); save.disabled=false; save.textContent=originalText; return; }
        const persisted = S().get('vehiculos', current.id);
        if (!persisted || persisted.id !== current.id || persisted.polizaId !== policy.id) {
          err.style.display=''; err.textContent='El servidor no confirmó el mismo vehículo vinculado a esta póliza.'; save.disabled=false; save.textContent=originalText; return;
        }
        err.style.display='none'; b.remove(); toast('Vehículo actualizado y vínculo confirmado.');
        location.hash = '#/cliente360?c=' + encodeURIComponent(policy.clienteId) + '&v=' + encodeURIComponent(current.id);
      } catch (error) {
        err.style.display=''; err.textContent='No fue posible confirmar el guardado del vehículo. Revisa y reintenta.'; save.disabled=false; save.textContent=originalText;
      }
    });
  }

  function openPayment(receiptId) {
    const c = S().get('cobros', receiptId);
    if (!c || !A.canView('cobros', c, 'cobros')) return toast('Recibo fuera de tu alcance');
    if (!E.canApplyPayments()) return toast('Tu rol activo no puede aplicar cobros');
    if (c.reportado && !c.validadoReporte) return toast('Valida primero el pago reportado por el cliente');
    const inner = `<div style="padding:17px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:center"><div><small style="color:rgba(255,255,255,.65)">Recaudo comercial</small><b style="display:block;color:#fff">Confirmar pago · ${money(c.moneda, c.monto)}</b></div><button class="imp-x" data-close style="color:#fff">✕</button></div><div style="padding:18px 20px;display:grid;gap:12px"><div class="cfg-note">Confirmar el pago actualiza cartera y producción recaudada. No crea un movimiento financiero de la empresa y queda pendiente de conciliación bancaria.</div><label class="ce-l">Fecha de pago *<input type="date" class="o-sel" data-date value="${today()}"></label><label class="ce-l">Método<select class="o-sel" data-method>${['Transferencia bancaria','Tarjeta de crédito','Tarjeta de débito','Cheque','Efectivo','Domiciliado','Otro'].map(x => `<option>${x}</option>`).join('')}</select></label><label class="ce-l">Motivo / referencia *<input class="o-sel" data-reason placeholder="Ej. Confirmado contra soporte recibido"></label><div class="hint error" data-error style="display:none"></div></div><div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Confirmar pago</button></div>`;
    const b = modal('payment-v1199', inner, 500);
    b.querySelector('[data-save]').onclick = () => {
      const reason = b.querySelector('[data-reason]').value.trim();
      if (!reason) { const e=b.querySelector('[data-error]'); e.style.display=''; e.textContent='Explica la referencia o motivo de confirmación.'; return; }
      const result = E.applyPayment(receiptId, { fecha: b.querySelector('[data-date]').value, metodo: b.querySelector('[data-method]').value }, { motivo: reason });
      if (!result.ok) { const e=b.querySelector('[data-error]'); e.style.display=''; e.textContent=errorText(result.errors); return; }
      b.remove(); toast('Pago confirmado; queda pendiente de conciliación'); const h = document.getElementById('host'); if (h && Orbit.modules.cobros) Orbit.modules.cobros.render(h);
    };
  }

  function openReconciliationProposal(receiptId) {
    const c = S().get('cobros', receiptId);
    if (!c || !A.canView('cobros', c, 'cobros')) return toast('Recibo fuera de tu alcance');
    const inner = `<div style="padding:17px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between"><div><small class="muted">Conciliación</small><b style="display:block">Crear propuesta de cruce</b></div><button class="imp-x" data-close>✕</button></div><div style="padding:18px 20px;display:grid;gap:12px"><div class="cfg-note">Esta acción no concilia el recibo. Crea una propuesta para revisión contra banco, factura o planilla.</div><label class="ce-l">Fuente<select class="o-sel" data-source><option>estado_cuenta_bancario</option><option>planilla_aseguradora</option><option>soporte_pago_plataforma</option></select></label><label class="ce-l">Archivo / referencia<input class="o-sel" data-file placeholder="Nombre del soporte o archivo"></label><label class="ce-l">documentRef<input class="o-sel" data-ref placeholder="Se completa al conectar el repositorio"></label><div class="hint error" data-error style="display:none"></div></div><div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-save>Crear propuesta</button></div>`;
    const b = modal('reconcile-v1199', inner, 500);
    b.querySelector('[data-save]').onclick = () => {
      const result = E.createReconciliationProposal(receiptId, { fuente: b.querySelector('[data-source]').value, archivo: b.querySelector('[data-file]').value.trim(), documentRef: b.querySelector('[data-ref]').value.trim() });
      if (!result.ok) { const e=b.querySelector('[data-error]'); e.style.display=''; e.textContent=errorText(result.errors); return; }
      b.remove(); toast(result.proposal.bloqueos.length ? 'Propuesta creada; requiere documento de soporte' : 'Propuesta creada para revisión'); location.hash = '#/conciliaciones';
    };
  }

  function detailRows(title, rows) {
    modal('policy-kpi-v1199', `<div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between"><b>${esc(title)}</b><button class="imp-x" data-close>✕</button></div><div style="padding:12px 18px 18px">${rows.length ? rows.join('') : '<div class="empty">No hay registros para este indicador.</div>'}</div><div style="padding:12px 18px;border-top:1px solid var(--line);display:flex;justify-content:flex-end"><button class="btn ghost" data-close>Cerrar</button></div>`, 760);
  }
  function policyRow(p) { const c = S().get('clientes', p.clienteId) || {}; return `<button class="asg197-detail-row" data-open-policy="${esc(p.id)}"><span><b>${esc(p.numero)} · ${esc(c.nombre)}</b><small>${esc(p.ramo)} · ${esc(p.estado)} · ${esc(p.moneda)}</small></span><span>Ver póliza →</span></button>`; }
  function receiptRow(c) { const cli = S().get('clientes', c.clienteId) || {}, p = S().get('polizas', c.polizaId) || {}; return `<button class="asg197-detail-row" data-open-receipt="${esc(c.id)}"><span><b>${esc(cli.nombre)} · ${esc(p.numero)}</b><small>${esc(c.cuota)} · ${esc(c.estado)} · ${money(c.moneda,c.monto)}</small></span><span>Ver recibo →</span></button>`; }
  function moneyMap(rows, field) { const out={}; rows.forEach(r=>{const cur=r.moneda||'SIN_MONEDA';out[cur]=(out[cur]||0)+(+r[field]||0);});return out; }
  function mapHtml(map) { const keys=Object.keys(map); return keys.map(k=>`<span style="display:block;font-size:${keys.length>1?'13px':'21px'}">${esc(k)} ${Number(map[k]).toLocaleString('es-GT',{maximumFractionDigits:0})}</span>`).join('')||'0'; }
  function wireDetailModal() { const b=document.getElementById('policy-kpi-v1199'); if(!b)return; b.querySelectorAll('[data-open-policy]').forEach(x=>x.onclick=()=>{b.remove();Orbit.modules.cliente360.verPoliza(x.dataset.openPolicy);}); b.querySelectorAll('[data-open-receipt]').forEach(x=>x.onclick=()=>{b.remove();Orbit.modules.cobros.detalle(x.dataset.openReceipt);}); }
  function enhancePolicies(host) {
    if(!host)return;
    const rows=A.filter('polizas',S().all('polizas')||[],'polizas');
    const metrics=Orbit.modules.polizas&&Orbit.modules.polizas.policyMetrics;
    const active=rows.filter(p=>metrics?metrics.isActivePolicy(p):E.isActiveState(p.estado));
    const renew=rows.filter(p=>metrics?metrics.isRenewalWithin45Days(p):A.norm(p.estado)==='porrenovar');
    const hist=rows.filter(p=>metrics?metrics.isHistoricalNoPortfolio(p):!E.isActiveState(p.estado));
    const premium=metrics?metrics.premiumByCurrency(rows):moneyMap(active,'primaNeta');
    const defs=[['Pólizas activas',String(active.length),'Vigente y Por renovar',()=>{detailRows('Pólizas activas',active.map(policyRow));wireDetailModal();}],['Prima neta vigente',mapHtml(premium),'Separada por moneda; no se suman GTQ y COP',()=>detailRows('Prima neta vigente',Object.keys(premium).map(cur=>`<div class="asg197-detail-row"><span><b>${esc(cur)}</b><small>${active.filter(p=>(p.moneda||p.divisa||'SIN_MONEDA')===cur).length} póliza(s)</small></span><span>${Number(premium[cur]).toLocaleString('es-GT')}</span></div>`))],['Por renovar ≤45 d',String(renew.length),'Vigentes con vencimiento en 0–45 días',()=>{detailRows('Renovaciones próximas',renew.map(policyRow));wireDetailModal();}],['Histórico / sin cartera',String(hist.length),'Ediciones no vigentes sin cartera activa',()=>{detailRows('Pólizas históricas',hist.map(policyRow));wireDetailModal();}]];
    host.querySelectorAll('.kpi-row .kpi').forEach((el,i)=>{const d=defs[i];if(!d)return;el.removeAttribute('onclick');const l=el.querySelector('.k-label'),v=el.querySelector('.k-val'),f=el.querySelector('.k-foot');if(l)l.textContent=d[0];if(v)v.innerHTML=d[1];if(f)f.textContent=d[2];el.onclick=d[3];});
  }
  function enhanceCollections(host) {
    if(!host)return; const rows=A.filter('cobros',S().all('cobros')||[],'cobros').filter(c=>A.norm(c.estado)!=='anulado'),paid=rows.filter(c=>A.norm(c.estado)==='pagado'),pending=rows.filter(c=>A.norm(c.estado)==='pendiente'),overdue=rows.filter(c=>A.norm(c.estado)==='vencido'),reconcile=paid.filter(c=>!c.conciliado);
    const defs=[['Pagado',mapHtml(moneyMap(paid,'monto')),'Recaudo comercial confirmado',()=>{detailRows('Pagos confirmados',paid.map(receiptRow));wireDetailModal();}],['Pendiente',mapHtml(moneyMap(pending,'monto')),'Por vencer',()=>{detailRows('Recibos pendientes',pending.map(receiptRow));wireDetailModal();}],['Vencido',mapHtml(moneyMap(overdue,'monto')),'En gestión',()=>{detailRows('Recibos vencidos',overdue.map(receiptRow));wireDetailModal();}],['Por conciliar',String(reconcile.length),'Pagados sin cruce validado',()=>{detailRows('Pagos por conciliar',reconcile.map(receiptRow));wireDetailModal();}]];
    host.querySelectorAll('.kpi-row .kpi').forEach((el,i)=>{const d=defs[i];if(!d)return;el.removeAttribute('onclick');const l=el.querySelector('.k-label'),v=el.querySelector('.k-val'),f=el.querySelector('.k-foot');if(l)l.textContent=d[0];if(v)v.innerHTML=d[1];if(f)f.textContent=d[2];el.onclick=d[3];});
  }

  const clientMod=Orbit.modules.cliente360;
  if(clientMod){
    clientMod.__policyReceiptsV1199={nuevaPoliza:clientMod.nuevaPoliza,editarPoliza:clientMod.editarPoliza,renovar:clientMod.renovar,endoso:clientMod.endoso};
    clientMod.nuevaPoliza=function(clientId){const c=S().get('clientes',clientId)||scopedClients()[0];if(!c)return toast('No hay clientes disponibles');return openPolicyForm({clientId:c.id});};
    clientMod.editarPoliza=function(policyId,focusField){return openPolicyForm({policyId,focusField});};
    clientMod.registrarCancelacionEfectiva=function(policyId){return openPolicyForm({policyId,operation:'effectiveCancellation'});};
    clientMod.editarVehiculo=function(vehicleId){return openVehicleForm(vehicleId);};
    clientMod.renovar=function(policyId){const p=S().get('polizas',policyId),c=p&&S().get('clientes',p.clienteId);if(c)requestCorrection(c,policyId,'renovación; definir número y vigencia de la nueva póliza');};
    clientMod.endoso=function(policyId){const p=S().get('polizas',policyId),c=p&&S().get('clientes',p.clienteId);if(c)requestCorrection(c,policyId,'endoso; requiere tipo, fecha efectiva y documento');};
  }
  const cob=Orbit.modules.cobros;
  if(cob){
    cob.__policyReceiptsV1199={
      aplicarPago:cob.aplicarPago,conciliarFactura:cob.conciliarFactura,detalle:cob.detalle,render:cob.render,
      kpiOwner:'cobros.js',kpiOwnerDelegated:true,canonicalPaymentOwner:'modules/cobros.js',
      legacyPaymentOverrideDisabled:true,legacyReconciliationOverrideDisabled:true
    };
    // B3-004: payment application and reconciliation remain owned by modules/cobros.js.
    // Legacy openPayment/openReconciliationProposal helpers stay inert for lineage only.
  }
  const pol=Orbit.modules.polizas;
  if(pol){
    const canonicalRender=pol.render.bind(pol);
    pol.__policyReceiptsV1199={render:canonicalRender,kpiOwner:'polizas.js',kpiOwnerDelegated:true};
    // Pólizas KPIs are owned only by modules/polizas.js. This bridge retains receipt/payment
    // workflows but must not asynchronously overwrite canonical policy metrics after render.
  }
})();

