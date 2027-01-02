/* ============================================================
   Orbit 360 · Facturas de comisión a aseguradoras (Guatemala, FEL)
   Borrador → certificada por la SAT → cobrada. El servidor valida,
   guarda y relee cada paso; aquí solo se muestra y se captura.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.facturasComision = (function () {
  const U = Orbit.ui, q = Orbit.q, S = () => Orbit.store;
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const ESTADOS = { por_emitir: ['warn', 'Por emitir'], por_cobrar: ['info', 'Por cobrar'], cobrada: ['ok', 'Cobrada'], anulada: ['neutral', 'Anulada'] };
  const state = { key: '', rows: [], status: 'idle', error: '' };
  const esc = v => U.esc(String(v == null ? '' : v));
  const money = (v, c) => q.financeMoneyText(v, c);
  const cents = v => Math.round((Number(v) + Number.EPSILON) * 100);
  const mesTexto = p => MESES[+String(p).slice(5, 7) - 1] + ' de ' + String(p).slice(0, 4);
  const pais = () => (!Orbit.pais || Orbit.pais === 'TODOS') ? '' : Orbit.pais;
  const contextKey = () => { const u = (Orbit.auth && Orbit.auth.productUser) || {}; return [u.uid, u.tenantId, (Orbit.session && Orbit.session.rol && Orbit.session.rol()) || ''].join('|'); };
  const available = () => !!(S() && typeof S().commissionInvoice === 'function');
  const repaint = () => { const host = document.getElementById('host'); if (host && /^#\/finanzas/.test(location.hash) && Orbit.modules.finanzas) Orbit.modules.finanzas.render(host); };
  const sync = () => { const key = contextKey(); if (state.key !== key) Object.assign(state, { key, rows: [], status: 'idle', error: '' }); return key; };

  function load(force) {
    const key = sync();
    if (!available() || state.status === 'loading' || (!force && state.status !== 'idle')) return Promise.resolve();
    state.status = 'loading';
    return S().commissionInvoice({ operation: 'list' }).then(r => { if (state.key === key) Object.assign(state, { rows: r.invoices, status: 'ready', error: '' }); },
      e => { if (state.key === key) Object.assign(state, { rows: [], status: 'error', error: e.message || 'No se pudieron leer las facturas.' }); }).then(repaint);
  }
  function all() { sync(); if (state.status === 'idle') load(); const p = pais(); return state.rows.filter(f => !p || f.pais === p); }
  const get = id => state.rows.find(f => f.id === id);
  function send(spec) {
    const key = contextKey();
    return S().commissionInvoice(spec).then(r => {
      if (r.invoice && state.key === key) state.rows = state.rows.filter(f => f.id !== r.invoice.id).concat(r.invoice);
      return r;
    });
  }

  function dialog(id, title, body, actions) {
    const old = document.getElementById(id); if (old) old.remove();
    const back = document.createElement('div'); back.id = id; back.className = 'drawer-back open'; back.style.cssText = 'display:grid;place-items:center;z-index:98';
    back.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="width:min(660px,96vw);max-height:92vh;overflow:auto;padding:0">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:12px"><b style="font-family:var(--f-display);font-size:16px">${esc(title)}</b><button class="imp-x" data-close aria-label="Cerrar">✕</button></div>
      <div style="padding:20px;display:grid;gap:14px">${body}<div data-error role="alert" style="color:var(--danger);font-size:13px"></div></div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">${actions}</div></div>`;
    document.body.appendChild(back);
    back.querySelectorAll('.o-sel').forEach(el => { el.style.cssText = 'width:100%;min-width:0;box-sizing:border-box'; });
    const close = () => back.remove(), $ = s => back.querySelector(s);
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    const run = (button, label, task) => {
      const before = button.textContent; $('[data-error]').textContent = ''; button.disabled = true; button.textContent = label;
      return Promise.resolve().then(task).catch(e => { $('[data-error]').textContent = e.message || 'No se pudo completar. Recarga antes de reintentar.'; button.disabled = false; button.textContent = before; });
    };
    return { back, close, $, run };
  }
  const field = (label, control) => `<label style="display:grid;gap:4px;font-size:12.5px"><span class="muted">${label}</span>${control}</label>`;
  const grid = inner => `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">${inner}</div>`;

  function pendientes(asgId, periodo, moneda) {
    const used = new Set(state.rows.filter(f => f.estado !== 'anulada').flatMap(f => f.comisionIds || []));
    return S().all('comisiones').filter(c => c.aseguradoraId === asgId && c.periodo === periodo && c.pais === 'GT' && String(c.moneda || '').toUpperCase() === moneda && !used.has(c.id));
  }
  function mesAnterior() { const [y, m] = U.today().slice(0, 7).split('-').map(Number); return m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'); }

  function nueva(asgId) {
    if (!available() || state.status !== 'ready') { U.toast(state.error || 'Las facturas aún se están cargando.'); return; }
    const list = S().all('aseguradoras').filter(a => (a.pais || '') === 'GT').sort((a, b) => String(a.nombre).localeCompare(String(b.nombre)));
    if (asgId && !list.some(a => a.id === asgId)) return U.toast('FEL aplica solo a aseguradoras de Guatemala.');
    const d = dialog('fac-nueva', 'Preparar factura de comisiones',
      grid(field('Aseguradora', `<select class="o-sel" data-f="asg"><option value="">Selecciona</option>${list.map(a => `<option value="${esc(a.id)}" ${a.id === asgId ? 'selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select>`) +
        field('Mes de las comisiones', `<input class="o-sel" type="month" data-f="periodo" value="${mesAnterior()}">`) +
        field('Tipo', '<select class="o-sel" data-f="kind"><option value="comision">Comisiones</option><option value="incentivo">Incentivo</option></select>') +
        field('Moneda', '<select class="o-sel" data-f="moneda"><option>GTQ</option><option>USD</option></select>')) +
      field('Total a facturar según la planilla, con IVA', '<input class="o-sel" type="number" inputmode="decimal" min="0.01" step="0.01" data-f="total">') +
      field('Concepto', '<input class="o-sel" maxlength="300" data-f="concepto">') +
      '<div class="cfg-note" data-sum></div>' +
      `<div data-reason hidden>${field('Motivo de la diferencia', '<input class="o-sel" maxlength="300" data-f="differenceReason" placeholder="Ej. La planilla incluye ajustes de meses anteriores">')}</div>`,
      '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-ok>Guardar borrador</button>');
    const v = k => d.$(`[data-f="${k}"]`).value.trim(); let touched = false;
    const rows = () => v('kind') === 'comision' ? pendientes(v('asg'), v('periodo'), v('moneda')) : [];
    function paint() {
      if (!touched && v('periodo')) d.$('[data-f="concepto"]').value = (v('kind') === 'comision' ? 'Comisiones por venta de seguros correspondientes al mes de ' : 'Incentivo por producción correspondiente al mes de ') + mesTexto(v('periodo'));
      const asg = S().get('aseguradoras', v('asg')), total = cents(v('total') || 0), base = Math.round(total * 100 / 112), items = rows(), sum = items.reduce((t, c) => t + cents(c.monto || 0), 0);
      const differs = v('kind') === 'comision' && total > 0 && Math.abs(base - sum) > Math.max(5, items.length);
      d.$('[data-reason]').hidden = !differs;
      d.$('[data-sum]').innerHTML = (asg ? `NIT de la aseguradora: <b>${esc(asg.nit || 'falta en su ficha')}</b><br>` : '') +
        `Base ${esc(money(base / 100, v('moneda')))} · IVA ${esc(money((total - base) / 100, v('moneda')))}` +
        (v('kind') === 'comision' ? `<br>${items.length} comisiones del mes sin facturar: ${esc(money(sum / 100, v('moneda')))} sin IVA${differs ? ' · <b>no coincide con la planilla</b>' : ''}` : '');
    }
    d.$('[data-f="concepto"]').addEventListener('input', () => { touched = true; });
    d.back.querySelectorAll('[data-f]').forEach(el => el.addEventListener('input', paint)); paint();
    d.$('[data-ok]').addEventListener('click', e => d.run(e.target, 'Guardando…', async () => {
      if (!v('asg')) throw new Error('Selecciona la aseguradora.');
      const r = await send({ operation: 'prepare', aseguradoraId: v('asg'), periodo: v('periodo'), kind: v('kind'), moneda: v('moneda'), total: Number(v('total')), concepto: v('concepto'), differenceReason: v('differenceReason'), comisionIds: rows().map(c => c.id) });
      d.close(); repaint(); ver(r.invoice.id);
    }));
  }

  const datosSat = f => ['Tipo: Factura', 'NIT receptor: ' + f.nit, 'Nombre: ' + f.razonSocial, 'Moneda: ' + f.moneda, 'Bien o servicio: Servicio', 'Cantidad: 1', 'Descripción: ' + f.concepto, 'Precio unitario con IVA: ' + Number(f.total).toFixed(2)].join('\n');
  function ver(id) {
    const f = get(id); if (!f) return;
    const line = (k, val) => `<div style="display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-bottom:1px solid var(--line)"><span class="muted">${k}</span><b style="text-align:right;min-width:0;overflow-wrap:anywhere">${val}</b></div>`, dte = f.dte, c = f.cobro;
    const next = { por_emitir: '<button class="btn ghost" data-copy>Copiar datos para la SAT</button><button class="btn primary" data-xml>Adjuntar XML certificado</button>',
      por_cobrar: '<button class="btn ghost" data-download>Descargar XML</button><button class="btn primary" data-pay>Registrar cobro</button>', cobrada: '<button class="btn ghost" data-download>Descargar XML</button>',
      anulada: dte ? '<button class="btn ghost" data-download>Descargar XML</button>' : '' }[f.estado] || '';
    const d = dialog('fac-ver', (dte ? 'Factura ' + f.numero : 'Borrador') + ' · ' + f.razonSocial,
      `<div><span class="badge ${ESTADOS[f.estado][0]}">${ESTADOS[f.estado][1]}</span></div>
      <div>${line('Concepto', esc(f.concepto))}${line('NIT', esc(f.nit))}${line('Mes', esc(mesTexto(f.periodo)))}${line('Base', esc(money(f.base, f.moneda)))}${line('IVA (' + f.ivaPct + ' %)', esc(money(f.iva, f.moneda)))}${line('Total', esc(money(f.total, f.moneda)))}
      ${f.motivoDiferencia ? line('Diferencia con las comisiones registradas', esc(money(f.diferencia, f.moneda)) + '<br>' + esc(f.motivoDiferencia)) : ''}
      ${dte ? line('Autorización', `<span class="mono" style="font-size:11.5px;overflow-wrap:anywhere">${esc(dte.autorizacion)}</span>`) + line('Emitida', esc(U.fmtDate(dte.fecha))) + line('Certificador', esc(dte.certificador)) : ''}
      ${c ? line('Depósito', esc(money(c.deposito, f.moneda)) + (c.ref ? '<br>' + esc(c.banco + ' · ' + c.ref) : '')) + line('ISR retenido', esc(money(c.retencionIsr, f.moneda))) + line('IVA retenido', esc(money(c.retencionIva, f.moneda))) : ''}
      ${f.anulacion ? line('Motivo de anulación', esc(f.anulacion.motivo)) : ''}</div>
      ${f.estado === 'por_emitir' ? '<div class="cfg-note">Emite la factura en la SAT con estos datos, descarga el XML y adjúntalo aquí. Gravicentra comprueba que coincida con el borrador.</div>' : ''}
      <input type="file" accept=".xml,text/xml,application/xml" data-file hidden>`,
      (['por_emitir', 'por_cobrar'].includes(f.estado) ? `<button class="btn ghost" data-void style="color:var(--danger);margin-right:auto">${dte ? 'Registrar anulación' : 'Descartar borrador'}</button>` : '') + next + '<button class="btn ghost" data-close>Cerrar</button>');
    const on = (s, fn) => { const el = d.$(s); if (el) el.addEventListener('click', () => fn(el)); };
    on('[data-copy]', el => d.run(el, 'Copiando…', async () => { await navigator.clipboard.writeText(datosSat(f)); el.textContent = 'Copiado'; el.disabled = false; }));
    on('[data-xml]', () => d.$('[data-file]').click());
    d.$('[data-file]').addEventListener('change', e => { const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      d.run(d.$('[data-xml]'), 'Comprobando…', async () => { if (file.size > 200000) throw new Error('El XML supera 200 KB.'); await send({ operation: 'registerDte', id, rev: f.rev, xml: await file.text() }); U.toast('Factura registrada como cuenta por cobrar.'); repaint(); ver(id); }); });
    on('[data-download]', el => d.run(el, 'Descargando…', async () => { const r = await send({ operation: 'xml', id }), a = document.createElement('a'), url = URL.createObjectURL(new Blob([r.xml], { type: 'application/xml' })); a.href = url; a.download = f.dte.autorizacion + '.xml'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); el.textContent = 'Descargar XML'; el.disabled = false; }));
    on('[data-pay]', () => { d.close(); cobrar(id); });
    on('[data-void]', () => { d.close(); anular(id); });
  }

  function cobrar(id) {
    const f = get(id); if (!f || f.estado !== 'por_cobrar') return;
    const n = (label, key) => field(label, `<input class="o-sel" type="number" inputmode="decimal" min="0" step="0.01" value="${key === 'deposito' ? f.total : 0}" data-f="${key}">`), t = (label, key) => field(label, `<input class="o-sel" maxlength="120" data-f="${key}">`);
    const d = dialog('fac-cobro', 'Registrar cobro · ' + f.numero, `<div>Total de la factura: <b>${esc(money(f.total, f.moneda))}</b></div>` +
      grid(n('Depósito recibido', 'deposito') + field('Fecha', `<input class="o-sel" type="date" max="${U.today()}" value="${U.today()}" data-f="fecha">`) + t('Banco', 'banco') + t('Número de depósito', 'ref') +
        n('ISR retenido', 'retencionIsr') + t('Constancia de ISR', 'constanciaIsr') + n('IVA retenido', 'retencionIva') + t('Constancia de IVA', 'constanciaIva')) + '<div class="cfg-note" data-sum></div>',
      '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-ok>Confirmar cobro</button>');
    const v = k => d.$(`[data-f="${k}"]`).value.trim();
    const paint = () => { const rest = cents(f.total) - ['deposito', 'retencionIsr', 'retencionIva'].reduce((s, k) => s + cents(v(k) || 0), 0); d.$('[data-sum]').textContent = rest ? (rest > 0 ? 'Falta ' : 'Sobra ') + money(Math.abs(rest) / 100, f.moneda) + ' para completar la factura.' : 'El depósito y las retenciones completan la factura.'; d.$('[data-ok]').disabled = rest !== 0; };
    d.back.querySelectorAll('[data-f]').forEach(el => el.addEventListener('input', paint)); paint();
    d.$('[data-ok]').addEventListener('click', e => d.run(e.target, 'Guardando…', async () => {
      await send({ operation: 'collect', id, rev: f.rev, cobro: { fecha: v('fecha'), deposito: Number(v('deposito') || 0), retencionIsr: Number(v('retencionIsr') || 0), retencionIva: Number(v('retencionIva') || 0), constanciaIsr: v('constanciaIsr'), constanciaIva: v('constanciaIva'), banco: v('banco'), ref: v('ref') } });
      d.close(); U.toast('Cobro registrado.'); repaint();
    }));
  }
  function anular(id) {
    const f = get(id); if (!f) return;
    const d = dialog('fac-anular', f.dte ? 'Registrar anulación · ' + f.numero : 'Descartar borrador',
      (f.dte ? '<div class="cfg-note">Gravicentra no anula en la SAT. Hazlo primero allí y registra aquí el resultado.</div>' : '') + field('Motivo', '<input class="o-sel" maxlength="300" data-f="motivo">') +
      (f.dte ? field('Fecha de anulación en la SAT', `<input class="o-sel" type="date" max="${U.today()}" value="${U.today()}" data-f="fecha">`) + '<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" data-sat> Ya la anulé en la SAT</label>' : ''),
      '<button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-ok>Confirmar</button>');
    d.$('[data-ok]').addEventListener('click', e => d.run(e.target, 'Guardando…', async () => {
      await send(Object.assign({ operation: 'void', id, rev: f.rev, motivo: d.$('[data-f="motivo"]').value.trim() }, f.dte ? { anuladaEnSat: d.$('[data-sat]').checked, fechaAnulacion: d.$('[data-f="fecha"]').value } : {}));
      d.close(); repaint();
    }));
  }

  function tabla() {
    const rows = all().slice().sort((a, b) => b.periodo.localeCompare(a.periodo) || a.razonSocial.localeCompare(b.razonSocial));
    const head = `<div style="padding:11px 14px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:10px"><b style="font-family:var(--f-display);font-size:14px">Facturas de comisión</b>${state.status === 'ready' ? '<button class="btn primary sm" onclick="Orbit.facturasComision.nueva()">Preparar factura</button>' : ''}</div>`;
    const note = !available() ? 'Las facturas no están disponibles en esta versión.' : state.status === 'error' ? `${esc(state.error)} <button class="btn ghost sm" onclick="Orbit.facturasComision.load(true)">Reintentar</button>` : state.status !== 'ready' ? 'Cargando facturas…' : 'Aún no hay facturas. Prepara la primera con el total de la planilla.';
    if (!rows.length) return `<div class="card" style="overflow:hidden;margin-top:16px">${head}<div style="padding:16px" class="muted">${note}</div></div>`;
    return `<div class="card" style="overflow:hidden;margin-top:16px">${head}<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Aseguradora</th><th>Mes</th><th>Factura</th><th class="num">Total</th><th>Estado</th></tr></thead><tbody>${rows.map(f => `<tr class="clickable" tabindex="0" onclick="Orbit.facturasComision.ver('${esc(f.id)}')" onkeydown="if(event.key==='Enter')this.click()">
      <td><b>${esc(f.razonSocial)}</b><div class="muted">${f.kind === 'incentivo' ? 'Incentivo' : 'Comisiones'}</div></td><td>${esc(mesTexto(f.periodo))}</td><td class="mono" style="font-size:11.5px">${f.dte ? esc(f.numero) : '—'}</td>
      <td class="num"><b>${esc(money(f.total, f.moneda))}</b></td><td><span class="badge ${ESTADOS[f.estado][0]}">${ESTADOS[f.estado][1]}</span></td></tr>`).join('')}</tbody></table></div></div>`;
  }
  return { load, all, get, nueva, ver, cobrar, anular, tabla };
})();
