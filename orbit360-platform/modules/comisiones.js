/* ============================================================
   Orbit 360 · CRM · Comisiones (vista global)  — NÚCLEO
   Comisiones generadas, por asesor / aseguradora / periodo.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.comisiones = (function () {
  const U = Orbit.ui, q = Orbit.q, K = Orbit.kit, S = () => Orbit.store;
  let vista = 'asesor'; // asesor | aseguradora | periodo | conciliacion
  let fAnio = '', fEstado = '';
  // Del año en curso hacia atrás, hasta el primero con comisiones registradas.
  const anios = () => { const hoy = +U.today().slice(0, 4), min = Math.min(2024, ...S().all('comisiones').map(c => +String(c.periodo || '').slice(0, 4)).filter(y => y > 2000)); return Array.from({ length: hoy - min + 1 }, (_, i) => String(hoy - i)); };
  const buckets = (rows, valueOf) => q.financeCurrencyBuckets(rows, valueOf || (c => c.monto));
  function moneyBuckets(summary) {
    const values = Object.entries(summary.amounts).map(([currency, value]) => q.financeMoneyText(value, currency));
    if (summary.unverified) values.push(summary.unverified + ' importe(s) sin moneda o valor verificado');
    return values.join(' · ') || '—';
  }
  const exactMoney = (value, moneda) => moneyBuckets(buckets([{ monto: value, moneda }]));

  function render(host) {
    if (vista === 'conciliacion') return renderConciliacion(host);
    let all = S().all('comisiones');
    if (fAnio) all = all.filter(c => (c.periodo || '').startsWith(fAnio));
    if (fEstado) all = all.filter(c => fEstado === 'Liquidada' ? c.estado === 'Liquidada' : c.estado !== 'Liquidada');
    const tot = buckets(all), liq = buckets(all.filter(c => c.estado === 'Liquidada'));
    const pending = buckets(all.filter(c => c.estado !== 'Liquidada'));

    const campo = vista === 'asesor' ? 'asesorId' : vista === 'aseguradora' ? 'aseguradoraId' : 'periodo';
    // agregación sobre el set filtrado (no q.comisionesPor que ignora filtros)
    const agg = {};
    all.forEach(c => { const groupKey = c[campo]; if (!groupKey) return;
      const moneda = String(c.moneda || '').trim().toUpperCase(), k = JSON.stringify([groupKey, moneda]);
      agg[k] = agg[k] || { groupKey, moneda, items: [] }; agg[k].items.push(c); });
    const entries = Object.values(agg).map(g => [g.groupKey, { ...g,
      total: buckets(g.items).amounts[g.moneda] || 0,
      liquidada: buckets(g.items.filter(c => c.estado === 'Liquidada')).amounts[g.moneda] || 0,
      devengada: buckets(g.items.filter(c => c.estado !== 'Liquidada')).amounts[g.moneda] || 0
    }]).sort((a, b) => a[1].moneda.localeCompare(b[1].moneda) || (vista === 'periodo' ? b[0].localeCompare(a[0]) : b[1].total - a[1].total));
    const max = {}; entries.forEach(([, v]) => { max[v.moneda] = Math.max(max[v.moneda] || 1, v.total); });

    function labelOf(k) {
      if (vista === 'asesor') { const a = q.asesor(k); return a ? `<span style="display:flex;align-items:center;gap:8px">${U.avatar(a.nombre, a.color, 'sm')}${U.esc(a.nombre)}</span>` : k; }
      if (vista === 'aseguradora') { const a = q.aseguradora(k); return a ? `<span style="display:flex;align-items:center;gap:8px"><span class="dot-s" style="background:${a.color}"></span>${U.esc(a.nombre)}</span>` : k; }
      return `<span class="mono">${k}</span>`;
    }

    host.innerHTML = `<div class="page">
      ${K.bannerFor('comisiones', `<button class="btn ghost" onclick="location.hash='#/equipo'" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.2)">⚙ Tarifas y % (en Equipo)</button>`)}
      ${K.kpis([
        { label: 'Comisión generada', val: moneyBuckets(tot), color: 'var(--red)', foot: 'total cartera · por moneda' },
        { label: 'Liquidada', val: moneyBuckets(liq), color: 'var(--ok)', foot: 'pagada', footTone: 'up' },
        { label: 'Por liquidar', onclick: "location.hash='#/finanzas'", val: moneyBuckets(pending), color: 'var(--warn)', foot: 'devengada' },
        { label: 'Registros', val: all.length, color: 'var(--info)', foot: 'cuotas con comisión' }
      ])}

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
        <div class="tabs" style="max-width:440px;margin:0">
          ${[['asesor', 'Por asesor'], ['aseguradora', 'Por aseguradora'], ['periodo', 'Por periodo'], ['conciliacion', '🔄 Conciliación']].map(v =>
            `<div class="tab ${vista === v[0] ? 'active' : ''}" data-v="${v[0]}">${v[1]}</div>`).join('')}
        </div>
        <select id="cm-anio" class="o-sel" style="width:auto;margin-left:auto"><option value="">Todos los años</option>${anios().map(y => `<option ${fAnio === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <select id="cm-est" class="o-sel" style="width:auto"><option value="">Todos los estados</option><option ${fEstado === 'Liquidada' ? 'selected' : ''}>Liquidada</option><option value="Por liquidar" ${fEstado === 'Por liquidar' ? 'selected' : ''}>Por liquidar</option></select>
        <button class="btn ghost sm" id="cm-csv">⬇ CSV</button>
      </div>

      <div class="card" style="overflow:hidden"><div style="overflow-x:auto"><table class="tbl">
        <thead><tr><th>${vista === 'asesor' ? 'Asesor' : vista === 'aseguradora' ? 'Aseguradora' : 'Periodo'}</th><th></th><th class="num">Liquidada</th><th class="num">Por liquidar</th><th class="num">Total</th><th></th></tr></thead>
        <tbody>${entries.map(([k, v]) => `<tr class="clickable" onclick="Orbit.modules.comisiones.detalle('${campo}','${k}')">
          <td style="min-width:180px">${labelOf(k)}</td>
          <td style="width:34%"><div class="muted">${U.esc(v.moneda || 'Moneda no verificada')}</div><div class="bar"><i style="width:${v.total / max[v.moneda] * 100}%"></i></div></td>
          <td class="num" style="color:var(--ok)">${exactMoney(v.liquidada, v.moneda)}</td>
          <td class="num" style="color:var(--warn)">${exactMoney(v.devengada, v.moneda)}</td>
          <td class="num"><b>${moneyBuckets(buckets(v.items))}</b></td>
          <td style="text-align:right;color:var(--ink-3)">›</td>
        </tr>`).join('')}</tbody>
      </table></div></div>
      <div class="cfg-note" style="margin-top:12px">Clic en una fila para ver el <b>detalle de comisiones</b> (cuota por cuota). La configuración de <b>tarifas y % por asesor</b> se administra en <a style="color:var(--red);cursor:pointer" onclick="location.hash='#/equipo'">Equipo y permisos</a>.</div>
    </div>`;

    host.querySelectorAll('.tab[data-v]').forEach(el => el.addEventListener('click', () => { vista = el.dataset.v; render(host); }));
    host.querySelector('#cm-anio').addEventListener('change', e => { fAnio = e.target.value; render(host); });
    host.querySelector('#cm-est').addEventListener('change', e => { fEstado = e.target.value; render(host); });
    host.querySelector('#cm-csv').addEventListener('click', () => exportCSV(all));
  }

  /* ---- Conciliación de statement: esperado (tarifa vigente) vs pagado/registrado ---- */
  function renderConciliacion(host) {
    const c = Orbit.comeng.conciliarStatement();
    c.rows = c.rows.map(r => ({ ...r, moneda: (S().get('comisiones', r.comId) || {}).moneda || (S().get('polizas', r.polizaId) || {}).moneda || '' }));
    const M = (n, currency) => exactMoney(n, currency);
    const desvColor = d => Math.abs(d) < 0.5 ? 'var(--ok)' : d < 0 ? 'var(--danger)' : 'var(--warn)';
    const conDesv = c.rows.filter(r => Math.abs(r.desv) >= 0.5).sort((a, b) => Math.abs(b.desv) - Math.abs(a.desv));
    host.innerHTML = `<div class="page">
      ${K.bannerFor('comisiones', `<button class="btn ghost" onclick="Orbit.importa.open('planillas-comision')" style="background:rgba(255,255,255,.1);color:#fff;border-color:rgba(255,255,255,.2)">📄 Importar planilla</button>`)}
      ${K.kpis([
        { label: 'Comisión esperada', val: moneyBuckets(buckets(c.rows, r => r.esperado)), color: 'var(--info)', foot: 'según tarifa vigente · por moneda' },
        { label: 'Registrada / pagada', val: moneyBuckets(buckets(c.rows, r => r.pagado)), color: 'var(--red)', foot: c.n + ' registros' },
        { label: 'Desviación', val: moneyBuckets(buckets(c.rows, r => r.desv)), color: c.conDesviacion ? 'var(--warn)' : 'var(--ok)', foot: 'diferencias por moneda; sin conversión' },
        { label: 'Con desviación', val: c.conDesviacion, color: c.conDesviacion ? 'var(--warn)' : 'var(--ok)', foot: 'de ' + c.n + ' pólizas' }
      ])}
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px">
        <div class="tabs" style="max-width:560px;margin:0">
          ${[['asesor', 'Por asesor'], ['aseguradora', 'Por aseguradora'], ['periodo', 'Por periodo'], ['conciliacion', '🔄 Conciliación']].map(v => `<div class="tab ${vista === v[0] ? 'active' : ''}" data-v="${v[0]}">${v[1]}</div>`).join('')}
        </div>
      </div>
      <div class="cfg-note" style="margin-bottom:12px">Compara la <b>comisión esperada</b> (recomputada con las tarifas vigentes por ramo/producto de cada aseguradora) contra la <b>registrada</b>. Detecta <b>desviaciones</b> (tarifa cambiada, pago incompleto de la aseguradora o error de dato). Importa la planilla para conciliar contra lo realmente pagado.</div>
      <div class="card" style="overflow:hidden"><div style="padding:11px 14px;border-bottom:1px solid var(--line);font-family:var(--f-display);font-weight:800;font-size:14px">⚠️ Pólizas con desviación (${conDesv.length})</div>
      <div style="overflow-x:auto"><table class="tbl">
        <thead><tr><th>Póliza</th><th>Periodo</th><th class="num">Base neta</th><th class="num">Esperado</th><th class="num">Registrado</th><th class="num">Retención</th><th class="num">Ajuste</th><th class="num">Desviación</th><th class="num">%</th><th>Conciliación</th></tr></thead>
        <tbody>${conDesv.slice(0, 40).map(r => `<tr class="clickable" onclick="Orbit.modules.cliente360.verPoliza('${r.polizaId}')">
          <td class="mono" style="font-size:11.5px"><b>${U.esc(r.ref)}</b></td>
          <td class="mono" style="font-size:11px">${U.esc(r.periodo || '—')}</td>
          <td class="num">${M(r.base, r.moneda)}</td>
          <td class="num" style="color:var(--info)">${M(r.esperado, r.moneda)}</td>
          <td class="num">${M(r.pagado, r.moneda)}</td>
          <td class="num muted">${r.retencion ? M(r.retencion, r.moneda) : '—'}</td>
          <td class="num muted">${r.ajuste ? M(r.ajuste, r.moneda) : '—'}</td>
          <td class="num" style="color:${desvColor(r.desv)}"><b>${r.desv >= 0 ? '+' : ''}${M(r.desv, r.moneda)}</b></td>
          <td class="num" style="color:${desvColor(r.desv)}">${r.pct >= 0 ? '+' : ''}${r.pct}%</td>
          <td>${scoreBadge(r)}</td></tr>`).join('') || '<tr><td colspan="10" class="muted" style="text-align:center;padding:20px">Sin diferencias detectadas — comisiones conciliadas con las tarifas vigentes.</td></tr>'}</tbody>
      </table></div></div>
    </div>`;
    host.querySelectorAll('.tab[data-v]').forEach(el => el.addEventListener('click', () => { vista = el.dataset.v; render(host); }));
  }

  function exportCSV(regs) {
    const esc = s => '"' + String(s).replace(/"/g, '""') + '"';
    const head = ['Periodo', 'Cliente', 'Poliza', 'Asesor', 'Aseguradora', 'Base neta', '%', 'Comision', 'Estado'];
    const rows = regs.map(c => [c.periodo || '', (S().get('clientes', c.clienteId) || {}).nombre || '', (S().get('polizas', c.polizaId) || {}).numero || '', (q.asesor(c.asesorId) || {}).nombre || '', (q.aseguradora(c.aseguradoraId) || {}).nombre || '', c.base, c.pct + '%', c.monto, c.estado]);
    const csv = [head.map(esc).join(',')].concat(rows.map(r => r.map(esc).join(','))).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Orbit_Comisiones.csv'; a.click();
    const t = document.createElement('div'); t.className = 'ciclo-toast'; t.textContent = '✓ Comisiones exportadas (CSV)'; document.body.appendChild(t); setTimeout(() => t.remove(), 2400);
  }

  /* ---- Detalle de comisiones de un grupo (asesor/aseguradora/periodo) ---- */
  function detalle(campo, key) {
    const regs = S().all('comisiones').filter(c => (campo === 'asesorId' ? c.asesorId : campo === 'aseguradoraId' ? c.aseguradoraId : c.periodo) === key)
      .sort((a, b) => (b.periodo || '').localeCompare(a.periodo || ''));
    let titulo = key;
    if (campo === 'asesorId') { const a = q.asesor(key); titulo = a ? a.nombre : key; }
    else if (campo === 'aseguradoraId') { const a = q.aseguradora(key); titulo = a ? a.nombre : key; }
    const tot = buckets(regs), liq = buckets(regs.filter(c => c.estado === 'Liquidada'));
    let back = document.getElementById('com-det'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'com-det'; back.className = 'drawer-back open';
    back.style.display = 'grid'; back.style.placeItems = 'center'; back.style.zIndex = 96;
    back.innerHTML = `<div class="card" style="width:min(720px,95vw);max-height:92vh;display:flex;flex-direction:column;padding:0">
      <div style="padding:17px 20px;background:linear-gradient(120deg,var(--graph),#10141a);display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div><div class="crumb" style="margin-bottom:4px;color:rgba(255,255,255,.8)">Detalle de comisiones</div>
          <b style="font-family:var(--f-display);font-size:18px;color:#fff">${U.esc(titulo)}</b>
          <div style="font-size:12.5px;margin-top:3px;color:rgba(255,255,255,.85)">${regs.length} registros · ${moneyBuckets(tot)} total · ${moneyBuckets(liq)} liquidada</div></div>
        <button class="imp-x" id="cd-x" style="background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);color:#fff">✕</button>
      </div>
      <div style="overflow:auto;flex:1"><table class="tbl">
        <thead><tr><th>Periodo</th><th>Cliente</th><th>Póliza</th><th class="num">Base neta</th><th class="num">%</th><th class="num">Comisión</th><th>Estado</th><th></th></tr></thead>
        <tbody>${regs.map(c => { const cli = S().get('clientes', c.clienteId), p = S().get('polizas', c.polizaId); return `<tr>
          <td class="mono" style="font-size:11.5px">${c.periodo || '—'}</td>
          <td style="font-size:12.5px">${cli ? U.esc(cli.nombre) : '—'}</td>
          <td class="mono" style="font-size:11.5px">${p ? `<a style="color:var(--red);cursor:pointer" onclick="document.getElementById('com-det').remove();Orbit.modules.cliente360.verPoliza('${c.polizaId}')">${p.numero}</a>` : '—'}</td>
          <td class="num">${exactMoney(c.base, c.moneda)}</td>
          <td class="num">${c.pct == null || String(c.pct).trim() === '' ? '—' : U.esc(c.pct) + '%'}</td>
          <td class="num"><b>${exactMoney(c.monto, c.moneda)}</b></td>
          <td><span class="badge ${c.estado === 'Liquidada' ? 'ok' : 'warn'}" title="Estado financiero: no se modifica con un clic">${U.esc(c.estado || 'Devengada')}</span></td>
          <td><button class="btn ghost sm" style="color:var(--danger,var(--red))" onclick="event.stopPropagation();Orbit.modules.comisiones.eliminar('${c.id}','${campo}','${key}')">Eliminar</button></td></tr>`; }).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:20px">Sin registros.</td></tr>'}</tbody>
      </table></div>
      <div style="padding:13px 20px;border-top:1px solid var(--line);display:flex;justify-content:flex-end"><button class="btn primary" id="cd-ok">Cerrar</button></div>
    </div>`;
    document.body.appendChild(back);
    const close = () => back.remove();
    back.addEventListener('click', e => { if (e.target === back) close(); });
    back.querySelector('#cd-x').addEventListener('click', close);
    back.querySelector('#cd-ok').addEventListener('click', close);
  }

  /* Score de conciliación visible (P0-06): mapea desviación → estado validable, no aplica nada solo. */
  function scoreConciliacion(r) {
    const base = Math.abs(r.esperado || r.base || 0) || 1;
    const rel = Math.abs(r.desv || 0) / base;
    if (!r.pagado && r.esperado) return { k: 'REQUIERE_VALIDACION', t: '🔎 Requiere validación', tone: 'warn' };
    if (Math.abs(r.desv) < 0.5) return { k: 'MATCH_EXACTO', t: '✓ Coincide', tone: 'ok' };
    if (rel <= 0.05) return { k: 'MATCH_PROBABLE', t: '≈ Probable', tone: 'info' };
    if (rel > 0.25) return { k: 'BLOQUEADO', t: '⛔ Bloqueado', tone: 'danger' };
    return { k: 'REQUIERE_VALIDACION', t: '🔎 Requiere validación', tone: 'warn' };
  }
  function scoreBadge(r) { const s = scoreConciliacion(r); return '<span class="badge ' + s.tone + '" title="Propuesta de conciliación — requiere validación antes de aplicar">' + s.t + '</span>'; }

  return { render, detalle, toggleEstado, eliminar, renderConciliacion };

  async function eliminar(id, campo, key) {
    const c = S().get('comisiones', id); if (!c) return;
    if (!Orbit.recordDelete) return U.toast('Eliminación canónica no disponible.');
    try {
      const result = await Orbit.recordDelete.remove('comisiones', id, { label: (c.periodo || '') + ' · ' + U.money(c.monto, c.moneda) });
      if (result && result.ok) {
        const modal = document.getElementById('com-det'); if (modal) modal.remove();
        const remaining = S().all('comisiones').some(x => (campo === 'asesorId' ? x.asesorId : campo === 'aseguradoraId' ? x.aseguradoraId : x.periodo) === key);
        if (remaining) detalle(campo, key);
        const h = document.getElementById('host'); if (h) render(h);
      }
    } catch (error) {
      U.toast('No fue posible confirmar la eliminación de la comisión.');
    }
  }

  function toggleEstado(id, campo, key) {
    return U.toast('La liquidación se prepara como CxP en Finanzas. No se marca pagada sin su proceso de pago documentado.');
  }
})();
