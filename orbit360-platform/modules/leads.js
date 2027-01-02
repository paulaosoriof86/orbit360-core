/* ============================================================
   Orbit 360 · Orbit Leads — pipeline comercial (vista del asesor)
   Mismo ciclo que Ops, proyectado por etapa. Listas espejo de las
   etapas operativas (Cotizando/Inspección/Emisión) para que el
   asesor sepa el avance sin entrar a Ops. Cadencias automáticas.
   Sincronizado EN VIVO con Orbit Ops.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.leads = (function () {
  const U = Orbit.ui, K = Orbit.kit, C = () => Orbit.ciclo;
  let host, unsub, observedStore;

  function render(h) {
    if(unsub && observedStore!==Orbit.store){unsub();unsub=null;}
    host = h;
    draw();
    if (!unsub) {
      const source=observedStore=Orbit.store;
      const re = () => {
        if(source!==observedStore || Orbit.route?.key!=='leads' || !document.body.contains(host))return;
        if(source!==Orbit.store){render(host);return;}
        draw();
      };
      const u1 = source.on(re);
      const f = () => re();
      document.addEventListener('orbit:ciclo', f);
      document.addEventListener('orbit:pais', f);
      document.addEventListener('orbit:session', f);
      document.addEventListener('orbit:inbox-state', f);
      unsub = () => { u1(); document.removeEventListener('orbit:ciclo', f); document.removeEventListener('orbit:pais', f); document.removeEventListener('orbit:session', f); document.removeEventListener('orbit:inbox-state', f); };
      // Reconcile a server snapshot that could have arrived between first draw and subscription.
      Promise.resolve().then(re);
    }
  }

  // A read-only projection. The original ficha owns history, attachments and transitions.
  function recoverable() {
    if (!Orbit.access?.canView) return [];
    return C().negocios({surface:'leads'}).filter(n => n.etapa === 'perdido' && n.id &&
      Orbit.access.canView('negocios',n,'leads'));
  }

  function wireRecovery(panel) {
    const body = panel.querySelector('section');
    panel.addEventListener('toggle', () => {
      if (!panel.open) { body.replaceChildren(); return; }
      const records = recoverable();
      const rows = records.map(n => ({
        id:n.id, name:n.nombre || 'Sin nombre', reason:n.motivoPerdido || 'Sin motivo',
        advisor:String(n.asesorId || ''), country:n.pais || 'Sin país',
        date:String(n.actualizado || '').slice(0,10)
      })).sort((a,b)=>b.date.localeCompare(a.date));
      const advisors = new Map();
      for (const row of rows) {
        if (!advisors.has(row.advisor)) advisors.set(row.advisor,
          C().verifiedAdvisor(row.advisor,row.country)?.nombre || 'Sin asignar');
      }
      const filters = document.createElement('div');
      filters.style.cssText='display:flex;flex-wrap:wrap;gap:10px;margin:12px 0';
      const list = document.createElement('div');
      const counter = document.createElement('p');
      counter.setAttribute('role','status');
      body.replaceChildren(filters,counter,list);
      const fields = {};
      let limit = 20;
      for (const [key,label] of Object.entries({reason:'Motivo',advisor:'Asesor',country:'País',from:'Actualizado desde',to:'Hasta'})) {
        const wrap = document.createElement('label');
        wrap.textContent = label;
        const date = key==='from' || key==='to';
        const field = fields[key] = document.createElement(date?'input':'select');
        field.className = 'o-sel';
        wrap.style.cssText='display:grid;gap:4px;min-width:0;max-width:100%';
        field.style.minWidth='0';
        if (date) field.type='date';
        else {
          field.add(new Option('Todos',''));
          for (const value of new Set(rows.map(r=>r[key]))) {
            field.add(new Option(key==='advisor'?advisors.get(value):value,'='+value));
          }
        }
        field.addEventListener('change',()=>{ limit=20; paint(); });
        wrap.append(field);
        filters.append(wrap);
      }
      function paint() {
        const {from,to} = fields;
        const results = rows.filter(row=>['reason','advisor','country'].every(k=>!fields[k].value || '='+row[k]===fields[k].value)
          && (!from.value || row.date>=from.value) && (!to.value || (row.date && row.date<=to.value)));
        counter.textContent=from.value && to.value && from.value>to.value ? 'Revisa el intervalo de fechas.' :
          results.length+' oportunidades · Abre la ficha para consultar el historial, ver adjuntos o reactivar.';
        list.replaceChildren();
        for(const row of results.slice(0,limit)){
          const button=document.createElement('button');
          button.type='button';
          button.className='btn ghost';
          button.style.cssText='display:block;text-align:left;white-space:normal;overflow-wrap:anywhere;height:auto;width:100%;margin-bottom:6px';
          button.textContent=[row.name,row.reason,advisors.get(row.advisor),row.country,row.date].filter(Boolean).join(' · ');
          button.onclick=()=>{
            if (!panel.isConnected || !recoverable().some(n=>n.id===row.id)) { panel.open=false; return; }
            C().openNegocio(row.id);
          };
          list.append(button);
        }
        if(results.length>limit){
          const more=document.createElement('button');
          more.type='button'; more.className='btn ghost'; more.textContent='Ver más';
          more.onclick=()=>{limit+=20;paint();};
          list.append(more);
        }
      }
      paint();
    });
  }

  function draw() {
    const state=C().boardReadState('negocios'),ready=state==='ready';
    const board = !ready?[]:C().leadsBoard().map(col=>({...col,items:col.items.filter(it=>
      Orbit.access?.canView?.('negocios',it.rec,'leads'))}));
    const actionRanks=C().actionQueueRanks('leads',board.flatMap(col=>col.items.map(it=>it.rec)));
    const assignedManagement = C().gestiones({surface:'leads'}).filter(g =>
      C().collaborationOwner(g) === 'advisor' && g.estado !== 'Resuelta' &&
      Orbit.access && Orbit.access.canView && Orbit.access.canView('gestiones',g,'leads'));
    const m = ready && C().metricasLeads();
    const esAse = Orbit.session && Orbit.session.esAsesor && Orbit.session.esAsesor();
    host.innerHTML = `<div class="page">
      ${K.bannerFor('leads', `<button class="btn ghost" id="ld-lists">⚙ Listas</button><button class="btn primary" id="ld-new">+ Nuevo lead</button>`)}
      ${!ready ? '<section role="status" class="card pad">'+(state==='blocked'?'No se pudo confirmar la lectura de oportunidades.':'Cargando oportunidades…')+'</section>':K.kpis([
        { label: 'Leads activos', val: m.activos, color: 'var(--red)', foot: esAse ? 'tu pipeline' : 'en pipeline', onclick: 'location.hash=\'#/leads\'' },
        { label: 'Prima estimada', val: U.moneyShort(m.tot, Orbit.q.monedaPais()), color: 'var(--info)', foot: 'potencial', onclick: 'location.hash=\'#/leads\'' },
        { label: 'Pronóstico ponderado', val: U.moneyShort(m.pond, Orbit.q.monedaPais()), color: 'var(--ok)', foot: 'por probabilidad', footTone: 'up', onclick: 'location.hash=\'#/leads\'' },
        { label: 'Ganados (emitidos)', val: m.ganados, color: 'var(--warn)', foot: 'cierre del mes', onclick: 'location.hash=\'#/cliente360\'' }
      ])}
      ${assignedManagement.length ? `<section class="card pad" aria-label="Gestiones devueltas al asesor"><b>Gestiones devueltas al asesor · ${assignedManagement.length}</b><div class="kcol-body">${assignedManagement.map(g=>C().cardGestion(g)).join('')}</div></section>` : ''}
      ${ready?'<details class="card pad" id="ld-recover"><summary style="cursor:pointer">Oportunidades por recuperar</summary><section></section></details>':''}
      <div class="ops-legend">
        <span class="muted">🎯 Cadencia configurable desde la creación del lead · la entrega WA/correo requiere confirmación del proveedor · <span class="kmirror" style="position:static">🔗 en Ops</span> = el equipo lo está gestionando</span>
        <span class="ops-sync">${ready&&C().boardReadState('gestiones')==='ready'?'Vinculado con Ops':'Sincronización por confirmar'}</span>
      </div>
      <div class="kanban">
        ${board.map(col => kcol(col, actionRanks)).join('')}
      </div>
    </div>`;
    C().wireCards(host);
    const panel=host.querySelector('#ld-recover');
    if(panel) wireRecovery(panel);
    const lb = host.querySelector('#ld-lists'); if (lb) lb.addEventListener('click', () => C().gestionarListas('leadsListas'));
    host.querySelector('#ld-new').addEventListener('click', () => C().nuevoNegocio());
    host.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => C().nuevoNegocio()));
  }

  function kcol(col, actionRanks) {
    const L = col.def, q = Orbit.q;
    const subt = col.items.reduce((s, it) => s + q.norm(it.rec.primaEst, it.rec.moneda), 0);
    const cards = col.items.map(it => C().cardNegocio(it.rec, { espejo: L.espejo, board: 'leads', actionRank:(actionRanks||{})[it.rec.id]||0 })).join('');
    return `<div class="kcol ${L.espejo ? 'kcol-espejo' : ''}">
      <div class="kcol-h2" style="--lc:${L.color}">
        <span class="kcol-emoji">${L.emoji}</span><b>${L.nombre}</b><span class="kcount">${col.items.length}</span>
      </div>
      <div class="ksub">${U.moneyShort(subt, Orbit.q.monedaPais())}${L.espejo ? ' · <span style="color:var(--ink-3)">operativo</span>' : ''}</div>
      <div class="kcol-body">
        ${cards || '<div class="kempty">—</div>'}
        ${!L.espejo && L.etapa === 'nuevo' ? '<button class="kadd" data-add="neg">+ Nuevo lead</button>' : ''}
      </div>
    </div>`;
  }

  return { render };
})();
