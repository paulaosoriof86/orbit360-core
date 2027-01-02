/* ============================================================
   Orbit 360 · Correo · bandeja personal
   Lista, lectura y redacción al estilo de un programa de correo:
   recibidos y enviados reales del buzón conectado, firma de cada
   persona, borradores y vínculo a las fichas. Usa Orbit.correo.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.modules = Orbit.modules || {};
Orbit.modules.correo = (function () {
  const U = Orbit.ui, K = Orbit.kit, C = () => Orbit.correo, S = () => Orbit.store, esc = v => U.esc(v == null ? '' : String(v));
  const TIPOS = [['cliente', 'Cliente', 'clientes', r => r.nombre], ['poliza', 'Póliza', 'polizas', r => [r.numero, r.ramo].filter(Boolean).join(' · ')], ['reclamo', 'Siniestro', 'reclamos', r => [r.numero, r.tipo].filter(Boolean).join(' · ')], ['negocio', 'Negocio', 'negocios', r => r.titulo || r.nombre || r.ramo], ['gestion', 'Gestión', 'gestiones', r => r.titulo || r.tipo], ['aseguradora', 'Aseguradora', 'aseguradoras', r => r.nombre]];
  let carpeta = 'recibidos', sel = null, host, abierto = null, busca = '', sinLeer = false, imagenes = false, turno = 0, dibujado = '';

  const PATHS = {nuevo:'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',todos:'M8 5 2 11l6 6M13 5l-6 6 6 6M7 11h7a7 7 0 0 1 7 7v1',firma:'M3 18c3-1 5-11 8-11 2 0-3 10 0 10 2 0 2-4 4-4s1 4 6 3M3 21h18',responder:'M10 5 4 11l6 6M4 11h9a7 7 0 0 1 7 7v1',reenviar:'m14 5 6 6-6 6M20 11h-9a7 7 0 0 0-7 7v1',actualizar:'M20 5v5h-5M4 19v-5h5M19.5 10A8 8 0 0 0 5.6 7M4.5 14a8 8 0 0 0 13.9 3',inbox:'M3 13h5l1.5 3h5L16 13h5M3 13l3-8h12l3 8v6H3z',enviados:'M21 3 10 14M21 3l-7 18-4-7-7-4z',clip:'M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8L10 17a1.7 1.7 0 0 1-2.4-2.4l7.4-7.3',ajustes:'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',link:'M9 15l6-6M8 12l-2 2a3.5 3.5 0 0 0 5 5l2-2M16 12l2-2a3.5 3.5 0 0 0-5-5l-2 2',volver:'M15 5l-7 7 7 7',sobre:'M3 6h18v12H3zM3 7l9 7 9-7',estrella:'m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z',borrador:'M5 3h9l5 5v13H5zM14 3v5h5M8 13h8M8 17h5',carpeta:'M3 6h7l2 2h9v11H3z',quitar:'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13'};
  const ico = (n, c) => `<svg viewBox="0 0 24 24" aria-hidden="true"${c ? ` class="${c}"` : ''}><path d="${PATHS[n]}"/></svg>`;
  const CSS = `.olk{--ol:var(--line);background:var(--card);border:1px solid var(--ol);border-radius:14px;overflow:hidden;color:var(--ink);box-shadow:var(--sh-1)}.olk svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.olk button{font-family:inherit}.olk-bar{display:flex;align-items:center;gap:4px;padding:8px 12px;border-bottom:1px solid var(--ol);background:var(--card-2);flex-wrap:wrap}.olk-cmd{display:inline-flex;align-items:center;gap:7px;min-height:38px;padding:7px 11px;border:0;border-radius:7px;background:transparent;color:var(--ink);font-size:14px;cursor:pointer}.olk-cmd:hover:not(:disabled){background:var(--red-soft)}.olk-cmd:disabled{opacity:.42;cursor:default}.olk-cmd.main{background:var(--red-600);color:#fff;font-weight:600;padding-inline:15px;margin-right:6px}.olk-cmd.main:hover:not(:disabled){background:var(--red-700)}.olk-acc{margin-left:auto;text-align:right;font-size:12.5px;line-height:1.35;color:var(--ink-2);min-width:0;overflow-wrap:anywhere}.olk-acc b{display:block;color:var(--ink);font-weight:600}
.olk-menu{position:relative}.olk-menu summary{list-style:none}.olk-menu summary::-webkit-details-marker{display:none}.olk-menu>div{position:absolute;right:0;top:calc(100% + 4px);z-index:6;min-width:200px;padding:6px;background:#fff;border:1px solid var(--ol);border-radius:10px;box-shadow:var(--sh-3)}.olk-menu>div button{width:100%}
.olk-grid{display:grid;grid-template-columns:168px minmax(270px,350px) minmax(0,1fr);height:max(520px,calc(100dvh - 126px))}.olk-nav{padding:12px 8px;background:var(--card-2);border-right:1px solid var(--ol)}.olk-fold{display:flex;align-items:center;gap:10px;width:100%;min-height:40px;padding:8px 11px;border:0;border-radius:7px;background:transparent;color:var(--ink);font-size:14px;cursor:pointer;text-align:left}.olk-fold:hover{background:var(--line-2)}.olk-fold[aria-pressed=true]{background:var(--red-soft);color:var(--red-600);font-weight:700}.olk-fold i{margin-left:auto;font-style:normal;font-size:12.5px;font-weight:700;color:var(--red-600)}
.olk-col{display:flex;flex-direction:column;min-width:0;min-height:0;border-right:1px solid var(--ol)}.olk-find{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid var(--ol)}.olk-find input{flex:1;min-width:0;min-height:36px;padding:7px 12px;border:1px solid var(--ol);border-radius:7px;background:var(--card-2);color:var(--ink);font:inherit;font-size:14px}.olk-find input:focus{outline:2px solid var(--red);outline-offset:-1px}.olk-find button{border:1px solid var(--ol);border-radius:7px;background:var(--card);padding:0 11px;font-size:13px;color:var(--ink-2);cursor:pointer;white-space:nowrap}.olk-find button[aria-pressed=true]{background:var(--red-soft);border-color:var(--red);color:var(--red-600);font-weight:600}
.olk-list{overflow:auto;flex:1}.olk-list h4{position:sticky;top:0;z-index:1;margin:0;padding:8px 14px;background:var(--card);font-family:inherit;font-size:12.5px;font-weight:600;letter-spacing:0;color:var(--ink-2)}.olk-row{position:relative;display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:1px 11px;width:100%;padding:10px 14px;border:0;border-bottom:1px solid var(--line-2);background:var(--card);color:var(--ink);text-align:left;cursor:pointer;font-size:14px;line-height:1.4}.olk-row:hover{background:var(--card-2)}.olk-row[aria-current=true]{background:var(--red-soft)}.olk-row.new::before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--red)}.olk-row .olk-av{grid-row:span 2}.olk-row span.t{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.olk-row .s{color:var(--ink-2);font-size:13.5px}.olk-row.new .t{font-weight:700}.olk-row.new .s,.olk-row.new time{color:var(--red-600);font-weight:700}.olk-row time{font-size:12.5px;color:var(--ink-2);white-space:nowrap}.olk-row em{font-style:normal;font-size:12px;font-weight:600;color:#8a5a0a}.olk-av{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;color:#fff;font-size:12.5px;font-weight:600;flex:none}.olk-more{display:block;width:100%;padding:13px;border:0;background:transparent;color:var(--red-600);font-size:13.5px;font-weight:600;cursor:pointer}
.olk-read{overflow:auto;min-width:0;padding:20px 24px;background:var(--card)}.olk-read h3{margin:0 0 16px;font-family:inherit;font-size:20px;font-weight:600;letter-spacing:-.01em;line-height:1.3;overflow-wrap:anywhere}.olk-from{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;margin-bottom:16px}.olk-from .olk-av{width:42px;height:42px;font-size:15px}.olk-from>div:not(.olk-acts){flex:1 1 230px;min-width:0;font-size:13.5px;line-height:1.45;color:var(--ink-2);overflow-wrap:anywhere}.olk-from b{font-size:15px;color:var(--ink)}.olk-from time{display:block}.olk-acts{display:flex;gap:2px;flex-wrap:wrap}.olk-body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;font:inherit;font-size:15px;margin:0}.olk-frame{display:block;width:100%;min-height:120px;border:0;background:#fff}.olk-note[hidden]{display:none}.olk-note{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 14px;padding:9px 13px;border-radius:8px;background:var(--card-2);border:1px solid var(--ol);font-size:13px;color:var(--ink-2)}.olk-note.bad{background:var(--warn-soft);color:#7c4303;border-color:#f3d58a}.olk-link{border:0;background:none;padding:2px 0;color:var(--red-600);font-weight:600;font-size:13px;cursor:pointer;text-decoration:underline}.olk-files{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}.olk-file{display:flex;align-items:center;gap:9px;max-width:260px;padding:8px 12px;border:1px solid var(--ol);border-radius:8px;background:var(--card);color:var(--ink);font-size:13.5px;text-align:left;cursor:pointer}.olk-file:hover:not(:disabled){border-color:var(--red)}.olk-file span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.olk-file small{display:block;color:var(--ink-2)}
.olk-rel{margin-top:22px;padding-top:12px;border-top:1px solid var(--ol);font-size:13.5px;color:var(--ink-2)}.olk-rel summary{display:flex;align-items:center;gap:8px;cursor:pointer;min-height:32px}.olk-rel ul{margin:8px 0;padding-left:20px}.olk-relform{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.olk-relform .sel{width:auto}.olk-relform .inp{flex:1 1 180px;width:auto}.olk-rel p{font-size:12.5px}
.olk-none{display:grid;place-content:center;justify-items:center;gap:10px;height:100%;min-height:220px;padding:24px;text-align:center;color:var(--ink-2);font-size:14.5px}.olk-none svg{width:46px;height:46px;stroke-width:1.1;color:var(--red)}.olk-none h3{margin:0;font-size:19px;color:var(--ink)}.olk-none p{max-width:400px}.olk-err{padding:10px 16px;background:var(--danger-soft);color:var(--danger);font-size:14px}.olk-back{display:none}
@media(max-width:1180px){.olk-grid{grid-template-columns:minmax(230px,300px) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}.olk-nav{grid-column:1/-1;display:flex;gap:4px;padding:6px 10px;border-right:0;border-bottom:1px solid var(--ol)}.olk-fold{width:auto}.olk-fold i{margin-left:2px}}
@media(max-width:760px){.olk-grid{display:block;height:auto}.olk-col{border-right:0}.olk-list{max-height:none;min-height:50vh}.olk-grid.open .olk-nav,.olk-grid.open .olk-col{display:none}.olk-grid:not(.open) .olk-read{display:none}.olk-read{padding:12px 15px 24px;min-height:50vh}.olk-back{display:inline-flex;margin:0 0 8px -8px}.olk-bar .olk-cmd:not(.main) span{display:none}.olk-acc{display:none}.olk-menu{margin-left:auto}.olk-from>div:not(.olk-acts){flex-basis:200px}.olk-acts{width:100%;margin-left:-10px}.olk-bar .olk-acts .olk-cmd span{display:inline}}
.olk-star{border:0;background:none;cursor:pointer;color:var(--ink-3);padding:4px}.olk-star[aria-pressed=true] svg{fill:#e3a008;color:#e3a008}.olk-row .mark{width:14px;height:14px;fill:#e3a008;color:#e3a008;vertical-align:-2px;margin-left:4px}.olk-row .f{grid-column:2/-1;font-size:12.5px;color:var(--ink-2)}.olk-row.new .f{font-weight:400}.olk-row>svg{width:15px;height:15px;justify-self:end;color:var(--ink-2)}
.olk-w label.l{display:grid;grid-template-columns:62px minmax(0,1fr);align-items:center;gap:8px;border-bottom:1px solid var(--line);font-size:14px;color:var(--ink-2)}.olk-w label.l input{border:0!important;box-shadow:none!important;background:transparent!important;border-radius:0!important;min-width:0}.olk-w textarea.b{width:100%;box-sizing:border-box;border:0!important;box-shadow:none!important;background:transparent!important;margin-top:10px;min-height:170px;font-size:15px;line-height:1.55;resize:vertical}.olk-w .olk-body{max-height:220px;overflow:auto;margin-top:8px;font-size:13.5px}.olk-w svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;vertical-align:-3px}.olk-w .small{font-size:13px;color:var(--ink-2)}.olk-w .olk-files{margin:10px 0 0}.olk-g2{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}`;
  const valida = f => f && Number.isFinite(Date.parse(f)), dia0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), hace = f => Math.round((dia0(new Date()) - dia0(new Date(f))) / 864e5);
  const reloj = f => new Date(f).toLocaleTimeString('es-GT', { hour: 'numeric', minute: '2-digit' });
  const larga = f => valida(f) ? new Date(f).toLocaleString('es-GT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const corta = f => { if (!valida(f)) return ''; const n = hace(f), d = new Date(f); return n <= 0 ? reloj(f) : n < 7 ? d.toLocaleDateString('es-GT', { weekday: 'short', day: 'numeric' }) : d.toLocaleDateString('es-GT', Object.assign({ day: 'numeric', month: 'short' }, d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' })); };
  const grupo = f => { if (!valida(f)) return 'Anteriores'; const n = hace(f); return n <= 0 ? 'Hoy' : n === 1 ? 'Ayer' : n < 7 ? 'Esta semana' : n < 31 ? 'Este último mes' : 'Anteriores'; };
  const pesa = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const avatar = n => { const s = String(n || ''), i = (s.replace(/@.*/, '').match(/[\p{L}\d]+/gu) || ['·']).slice(0, 2).map(w => w[0]).join('').toUpperCase(), h = [...s].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 360, 7); return `<span class="olk-av" style="background:hsl(${h} 45% 42%)" aria-hidden="true">${esc(i)}</span>`; };
  const lista = v => [].concat(v || []).filter(Boolean).join(', '), viva = () => host && host.isConnected && host.querySelector('.olk');

  function render(h) {
    host = h; sel = abierto = null; dibujado = '';
    host.innerHTML = `<div class="page"><style>${CSS}</style><section class="olk"></section></div>`;
    paint(); C().cargar().then(() => C().revisar());
    if (window.__orbitCompose) { const pre = window.__orbitCompose; window.__orbitCompose = null; setTimeout(() => redactar(pre), 60); }
  }
  document.addEventListener('orbit:correo', () => { if (viva()) paint(); });

  function filas(st) {
    const q = busca.trim().toLowerCase();
    let base = carpeta === 'preparados' ? st.preparados : carpeta === 'sin' ? st.mensajes.filter(m => m.carpeta === 'recibidos' && !m.vinculo) : carpeta === 'destacados' ? st.mensajes.filter(m => m.destacado) : st.mensajes.filter(m => m.carpeta === carpeta);
    if (sinLeer && carpeta === 'recibidos') base = base.filter(m => !m.leido || m.id === sel);
    return q ? base.filter(m => [m.asunto, m.de, m.deNombre, lista(m.para), m.extracto, m.vinculo && m.vinculo.label].join(' ').toLowerCase().includes(q)) : base;
  }
  function listaHtml(st) {
    const prep = carpeta === 'preparados'; let ult = '';
    const dudosos = prep ? st.sinConfirmar.map(x => `<div class="olk-note bad" style="margin:10px 12px"><span>No sabemos si «${esc(x.asunto || '(sin asunto)')}» le llegó a ${esc(lista(x.para))}. Pregunta antes de repetirlo.</span><button class="olk-link" data-ok-envio="${esc(x.id)}">Ya lo revisé</button></div>`).join('') : '';
    const arr = filas(st).map(m => {
      const para = prep || m.carpeta === 'enviados', quien = para ? lista(m.para) || 'Sin destinatario' : m.deNombre || m.de, g = grupo(m.fecha), t = g === ult ? '' : `<h4>${ult = g}</h4>`;
      return `${t}<button class="olk-row${m.leido === false ? ' new' : ''}" data-id="${esc(m.id)}" aria-current="${sel === m.id}">${avatar(quien)}<span class="t">${esc(quien)}</span><time>${esc(corta(m.fecha))}${m.destacado ? ico('estrella', 'mark') : ''}</time><span class="t s">${esc(m.asunto)}</span>${(m.adjuntos || []).length ? ico('clip') : '<i></i>'}<span class="t f">${esc(m.extracto || String(m.cuerpo || '').slice(0, 90))}</span></button>`;
    }).join('');
    return dudosos + (arr || `<div class="olk-none">${busca || sinLeer ? 'No hay correos que coincidan.' : prep ? 'No hay borradores.' : !st.conectado ? 'Aquí aparecerán tus correos cuando conectes tu buzón.' : C().revisando() ? 'Buscando tus correos…' : 'No hay correos en esta carpeta.'}</div>`);
  }
  const actual = st => (carpeta === 'preparados' ? st.preparados : st.mensajes).find(x => x.id === sel);
  function lectura(st) {
    const prep = carpeta === 'preparados', m = actual(st), cmd = (id, i, t, main) => `<button class="olk-cmd${main ? ' main' : ''}" id="${id}" title="${t}">${ico(i)}<span>${t}</span></button>`;
    if (!m) return `<div class="olk-none">${ico('sobre')}<p>Selecciona un correo para leerlo.</p></div>`;
    const volver = `<button class="olk-cmd olk-back" id="mr-volver">${ico('volver')}<b>Volver</b></button>`, a = abierto && abierto.id === m.id ? abierto : null;
    if (prep) return `${volver}<h3>${esc(m.asunto)}</h3><div class="olk-from">${avatar(lista(m.para))}<div><b>Borrador</b><br>Para: ${esc(lista(m.para) || 'sin destinatario')}<time>${esc(larga(m.fecha))}</time></div><div class="olk-acts">${cmd('mr-seguir', 'nuevo', 'Seguir escribiendo')}${cmd('mr-quitar', 'quitar', 'Descartar')}</div></div><pre class="olk-body">${esc(m.cuerpo)}</pre>${(m.adjuntos || []).length ? `<p class="olk-note" style="margin-top:14px">Archivos por agregar: ${esc(m.adjuntos.join(', '))}</p>` : ''}`;
    const quien = m.deNombre || m.de, usadas = (a && a.usadas) || [], arch = (m.adjuntos || []).map((x, i) => usadas.includes(x.parte) ? '' : `<button class="olk-file" data-adj="${i}" ${x.parte ? 'title="Descargar"' : 'disabled'}>${ico('clip')}<span>${esc(x.nombre)}<small>${pesa(x.bytes)}</small></span></button>`).join('');
    const cuerpo = !a ? '<p class="olk-body" role="status">Abriendo…</p>' : a.error ? `<p class="olk-note bad">${esc(a.error)}</p>` : a.html ? '<iframe class="olk-frame" id="mail-frame" title="Contenido del correo" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe>' : `<pre class="olk-body">${esc(m.cuerpo || '(Este correo no tiene texto)')}</pre>`;
    return `${volver}<h3>${esc(m.asunto)}</h3><div class="olk-from">${avatar(quien)}<div><b>${esc(quien)}</b>${m.deNombre && m.deNombre !== m.de ? ` &lt;${esc(m.de)}&gt;` : ''} <button class="olk-star" id="mr-star" aria-pressed="${!!m.destacado}" aria-label="Destacar" title="Destacar">${ico('estrella')}</button><br>Para: ${esc(lista(m.para))}<time>${esc(larga(m.fecha))}</time></div>
      <div class="olk-acts">${cmd('mr-reply', 'responder', 'Responder')}${m.para.length > 1 && m.carpeta !== 'enviados' ? cmd('mr-todos', 'todos', 'Responder a todos') : ''}${cmd('mr-reenviar', 'reenviar', 'Reenviar')}</div></div>
      <div class="olk-note" id="mr-imagenes" hidden><span>Ocultamos las imágenes de internet para proteger tu privacidad.</span><button class="olk-link" id="mr-ver-imagenes">Mostrar imágenes</button></div>${arch ? `<div class="olk-files">${arch}</div>` : ''}${cuerpo}
      <div class="olk-rel" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">${ico('link')}${m.vinculo ? `<span>En la ficha de <b>${esc(m.vinculo.label)}</b></span>` : ''}<button class="olk-link" id="mr-link">${m.vinculo ? 'Cambiar' : 'Guardar en una ficha'}</button>${m.vinculo && m.vinculo.clienteId ? '<button class="olk-link" id="mr-cliente">Ver cliente</button>' : ''}</div>`;
  }
  /* El diseño del remitente se muestra aislado: sin programas, sin formularios y sin imágenes de internet hasta que la persona las pida. */
  function pintarDiseno() {
    const frame = host.querySelector('#mail-frame'), html = abierto && abierto.html; if (!frame || !html || typeof DOMParser === 'undefined') return;
    const doc=new DOMParser().parseFromString(html,'text/html');
    doc.querySelectorAll('script,noscript,link,meta,base,title,iframe,frame,frameset,object,embed,applet,form>button,input,textarea,select,svg,math,template,audio,video').forEach(n=>n.remove());
    doc.querySelectorAll('*').forEach(n=>{for(const a of [...n.attributes])if(/^on|^(srcdoc|ping|action|formaction|xlink:href)$/i.test(a.name))n.removeAttribute(a.name);if(n.hasAttribute('href')){if(/^\s*(https?:|mailto:|tel:)/i.test(n.getAttribute('href'))){n.setAttribute('target','_blank');n.setAttribute('rel','noopener noreferrer');}else n.removeAttribute('href');}});
    const css=[...doc.querySelectorAll('style')].map(n=>{const t=n.textContent;n.remove();return t;}).join('\n').replace(/<\/?style/gi,''),inline=doc.body.getAttribute('style')||'';
    const remote=/(?:src|srcset|background)\s*=\s*["']?\s*https?:|url\(\s*["']?https?:/i.test(doc.body.innerHTML+css),note=host.querySelector('#mr-imagenes');
    if(note)note.hidden=!remote||imagenes;
    frame.onload=()=>{const fit=()=>{const d=frame.contentDocument;if(d?.body)frame.style.height=Math.max(120,d.documentElement.offsetHeight+4)+'px';};fit();frame.contentDocument?.querySelectorAll('img').forEach(img=>img.addEventListener('load',fit));setTimeout(fit,300);};
    frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:'+(imagenes?' https:':'')+'; style-src \'unsafe-inline\'"><meta name="referrer" content="no-referrer"><style>html{overflow-x:auto;overflow-y:hidden;height:auto!important}body{margin:0;height:auto!important;font:15px/1.5 "Segoe UI",Inter,Arial,sans-serif;color:#242424;overflow-wrap:anywhere}img{max-width:100%;height:auto}'+(imagenes?'':'img[src^="http"]{display:none}')+'</style><style>'+css+'</style></head><body style="'+esc(inline)+'">'+doc.body.innerHTML+'</body></html>';
  }
  function paint() {
    const st = C().estado(), n = { recibidos: C().noLeidos(), preparados: st.preparados.length + st.sinConfirmar.length }, entra = st.conectado || st.preparados.length || st.sinConfirmar.length;
    const aviso = st.estado === 'clave_rechazada' ? 'Tu contraseña cambió o dejó de funcionar. Vuelve a conectar tu correo para seguir recibiendo.' : st.error;
    const html = `${entra ? `<div class="olk-bar"><button class="olk-cmd main" id="cr-new">${ico('nuevo')}<span>Nuevo correo</span></button>${st.conectado ? `<button class="olk-cmd" id="cr-act" title="Actualizar">${ico('actualizar')}<span>Actualizar</span></button><button class="olk-cmd" id="cr-firma" title="Mi firma">${ico('firma')}<span>Mi firma</span></button>` : `<button class="olk-cmd" id="cr-conectar">${ico('sobre')}<span>Conectar mi correo</span></button>`}
        <div class="olk-acc"><b>${esc(st.cuenta)}</b><small id="cr-cuando"></small></div>${st.conectado ? `<details class="olk-menu"><summary class="olk-cmd" aria-label="Opciones de la cuenta" title="Opciones de la cuenta">${ico('ajustes')}</summary><div><button class="olk-cmd" id="cr-cambiar">Cambiar de cuenta</button><button class="olk-cmd" id="cr-salir">Desconectar mi correo</button></div></details>` : ''}</div>` : ''}
      ${aviso && entra ? `<div class="olk-err" role="alert">${esc(aviso)}</div>` : ''}
      ${entra ? `<div class="olk-grid${sel ? ' open' : ''}"><nav class="olk-nav" aria-label="Carpetas">${[['recibidos', 'inbox', 'Recibidos'], ['destacados', 'estrella', 'Destacados'], ['enviados', 'enviados', 'Enviados'], ['preparados', 'borrador', 'Borradores'], ['sin', 'carpeta', 'Sin ficha']].map(f => `<button class="olk-fold" data-f="${f[0]}" aria-pressed="${carpeta === f[0]}">${ico(f[1])}${f[2]}${n[f[0]] ? `<i>${n[f[0]]}</i>` : ''}</button>`).join('')}</nav>
        <div class="olk-col"><div class="olk-find"><input type="search" id="cr-busca" placeholder="Buscar" aria-label="Buscar en el correo" autocomplete="off">${carpeta === 'recibidos' ? `<button id="cr-sinleer" aria-pressed="${sinLeer}">No leídos</button>` : ''}</div><div class="olk-list" id="mail-list">${listaHtml(st)}</div></div>
        <article class="olk-read" id="mail-read">${lectura(st)}</article></div>`
      : `<div class="olk-none" style="min-height:420px">${ico('sobre')}${!st.cargado ? '<p role="status">Abriendo tu correo…</p>' : aviso ? `<h3>${st.estado === 'clave_rechazada' ? 'Vuelve a conectar tu correo' : 'No pudimos abrir tu correo'}</h3><p>${esc(aviso)}</p><button class="btn primary" id="${st.estado === 'clave_rechazada' ? 'cr-conectar' : 'cr-recargar'}">${st.estado === 'clave_rechazada' ? 'Conectar' : 'Intentar de nuevo'}</button>` : '<h3>Conecta tu correo</h3><p>Lee y responde tus correos de trabajo sin salir de Gravicentra. Solo tú verás tu bandeja; lo que guardes en una ficha lo verá quien tenga acceso a ella.</p><button class="btn primary" id="cr-conectar">Conectar mi correo</button>'}</div>`}`;
    const caja = host.querySelector('.olk');
    if (html !== dibujado) {
      /* Se conserva el lugar de lectura y lo que se esté escribiendo en la búsqueda. */
      const y = ['#mail-list', '#mail-read'].map(k => (caja.querySelector(k) || {}).scrollTop || 0), leido = caja.querySelector('#mail-read'), mismo = leido && leido.dataset.id === String(sel), alto = mismo && (caja.querySelector('#mail-frame') || { style: {} }).style.height, foco = document.activeElement && document.activeElement.id === 'cr-busca';
      caja.innerHTML = html; dibujado = html;
      const l = caja.querySelector('#mail-list'), r = caja.querySelector('#mail-read'), b = caja.querySelector('#cr-busca');
      if (l) l.scrollTop = y[0]; if (r) { r.dataset.id = String(sel); if (mismo) { const f = caja.querySelector('#mail-frame'); if (f && alto) f.style.height = alto; r.scrollTop = y[1]; } }
      if (b) { b.value = busca; if (foco) { b.focus(); b.setSelectionRange(busca.length, busca.length); } }
      enlazar(st); pintarDiseno();
    }
    const c = caja.querySelector('#cr-cuando'); if (c) c.textContent = !st.conectado ? '' : C().revisando() ? 'Actualizando…' : valida(st.revisado) ? 'Actualizado ' + (hace(st.revisado) > 0 ? corta(st.revisado) + ' ' : '') + reloj(st.revisado) : '';
  }
  function enlazar(st) {
    const en = (id, f, ev) => { const b = host.querySelector('#' + id); if (b) b.addEventListener(ev || 'click', f); }, cuida = f => async () => { try { await f(); } catch (e) { U.toast(C().mensaje(e)); } }, m = actual(st);
    en('cr-new', () => redactar({})); en('cr-act', () => { C().revisar(); paint(); }); en('cr-firma', firmaUI); en('cr-conectar', conectar); en('cr-cambiar', conectar); en('cr-salir', salir); en('cr-recargar', () => C().cargar(true));
    en('cr-busca', e => { busca = e.target.value; paint(); }, 'input'); en('cr-sinleer', () => { sinLeer = !sinLeer; paint(); });
    host.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { carpeta = b.dataset.f; sel = abierto = null; busca = ''; paint(); }));
    host.querySelectorAll('[data-ok-envio]').forEach(b => b.addEventListener('click', () => C().revisado(b.dataset.okEnvio).catch(e => U.toast(C().mensaje(e)))));
    host.querySelectorAll('[data-id].olk-row').forEach(b => b.addEventListener('click', () => abrir(b.dataset.id)));
    en('mr-volver', () => { turno++; sel = abierto = null; paint(); }); if (!m) return;
    en('mr-star', cuida(() => C().destacar(m.id))); en('mr-link', () => vincularUI(m)); en('mr-ver-imagenes', () => { imagenes = true; pintarDiseno(); });
    en('mr-reply', () => responder(m)); en('mr-todos', () => responder(m, true)); en('mr-reenviar', () => reenviar(m));
    en('mr-cliente', () => { location.hash = '#/cliente360?c=' + encodeURIComponent(m.vinculo.clienteId); });
    en('mr-seguir', () => redactar({ borrador: m.id, para: m.para, asunto: m.asunto, cuerpo: m.cuerpo, clienteId: m.clienteId, vinculo: m.vinculo })); en('mr-quitar', cuida(async () => { if (!await U.confirm('El borrador se borrará.', { title: 'Descartar borrador', ok: 'Descartar' })) return; await C().descartar(m.id); sel = null; paint(); }));
    host.querySelectorAll('[data-adj]').forEach(b => b.addEventListener('click', cuida(async () => {
      b.disabled = true; try { const a = await C().adjunto(m.id, m.adjuntos[+b.dataset.adj].parte), bin = atob(a.base64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        // Se descarga como archivo, nunca se abre dentro de la plataforma.
        const url = URL.createObjectURL(new Blob([u8], { type: 'application/octet-stream' })), l = document.createElement('a'); l.href = url; l.download = a.nombre; l.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); } finally { b.disabled = false; }
    })));
  }
  async function abrir(id) {
    sel = id; const t = ++turno; abierto = null; imagenes = false; paint(); if (carpeta === 'preparados') return;
    const toca = v => { if (t === turno) { abierto = Object.assign({ id }, v); if (viva()) paint(); } };
    try {
      const leer = C().leer(id), vista = C().diseno(id).catch(() => ({ html: '', usadas: [] }));
      await leer; /* Si el diseño tarda, primero se muestra el texto. */
      const d = await Promise.race([vista, new Promise(ok => setTimeout(ok, 1500))]); toca(d || {}); if (!d) { const v = await vista; if (v.html) toca(v); }
    } catch (e) { toca({ error: C().mensaje(e) }); }
  }

  function vincularUI(m) {
    const act = m.vinculo || {}, tipoDe = t => TIPOS.find(x => x[0] === t) || TIPOS[0];
    const opciones = (t, q) => { const x = tipoDe(t), f = q.trim().toLowerCase(); return (S().all(x[2]) || []).map(r => [r.id, String(x[3](r) || 'Sin nombre') + (t === 'negocio' || t === 'gestion' || t === 'poliza' || t === 'reclamo' ? ' · ' + ((S().get('clientes', r.clienteId) || {}).nombre || '') : '')]).filter(o => !f || o[1].toLowerCase().includes(f) || o[0] === act.id && !q).sort((a, b) => a[1].localeCompare(b[1])); };
    const back = ventana('Guardar en una ficha', `<label class="ce-l">Tipo de ficha<select id="vl-tipo" class="o-sel">${TIPOS.map(t => `<option value="${t[0]}" ${t[0] === act.tipo ? 'selected' : ''}>${t[1]}</option>`).join('')}</select></label>
      <label class="ce-l" style="margin-top:10px">Buscar<input id="vl-q" class="o-sel" type="search" placeholder="Nombre o número"></label><label class="ce-l" style="margin-top:10px">Ficha<select id="vl-id" class="o-sel" size="6" style="height:auto"></select></label>
      <div class="muted" id="vl-n" style="font-size:11.5px;margin-top:6px"></div><div class="cfg-note" style="margin-top:10px">Quien tenga acceso a la ficha podrá leer este correo.</div>`, async b => {
      const id = b.querySelector('#vl-id').value; if (!id) throw new Error('Elige una ficha de la lista.'); await C().vincular(m.id, { tipo: b.querySelector('#vl-tipo').value, id }); U.toast('Correo guardado en la ficha.');
    }, 'Guardar', act.id ? ['Quitar de la ficha', async () => { await C().vincular(m.id, null); U.toast('El correo ya no está en esa ficha.'); }] : null);
    const ver = () => { const o = opciones(back.querySelector('#vl-tipo').value, back.querySelector('#vl-q').value), v = o.slice(0, 200); back.querySelector('#vl-id').innerHTML = v.map(x => `<option value="${esc(x[0])}" ${x[0] === act.id ? 'selected' : ''}>${esc(x[1])}</option>`).join(''); back.querySelector('#vl-n').textContent = o.length > 200 ? 'Se muestran 200 de ' + o.length + '. Escribe para acotar.' : o.length ? '' : 'No hay fichas con ese texto.'; };
    back.querySelector('#vl-tipo').addEventListener('change', ver); back.querySelector('#vl-q').addEventListener('input', ver); ver();
  }


  /* ---- Firma ---- */
  const firmaHtml = (f, de) => `<div style="font-size:14px;line-height:1.5;color:#242424">${f.despedida ? `<div style="color:#242424;margin-bottom:12px">${esc(f.despedida)}</div>` : ''}${f.soloImagen ? (f.logo ? `<img src="${esc(f.logo)}" alt="" style="display:block;width:553px;max-width:100%">` : '') : `<b>${esc(f.nombre)}</b>${[f.cargo, f.empresa].filter(Boolean).map(x => `<div>${esc(x)}</div>`).join('')}${f.logo ? `<img src="${esc(f.logo)}" alt="" style="display:block;max-width:200px;max-height:90px;margin:10px 0">` : ''}${[f.telefono && 'Tel.: ' + f.telefono, 'Correo: ' + de, f.web && 'Web: ' + f.web].filter(Boolean).map(x => `<div>${esc(x)}</div>`).join('')}${(f.lineas || []).map(x => `<div style="font-size:11.5px">${esc(x)}</div>`).join('')}`}</div>`;
  /* Un logo transparente se pierde en los programas de correo con fondo oscuro: lleva su propio fondo blanco. */
  function conFondo(c) {
    const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let claro = false; for (let i = 3; i < px.length && !claro; i += 4) claro = px[i] < 250; if (!claro) return c;
    const m = Math.max(4, Math.round(c.height * .06)), o = document.createElement('canvas'), x = o.getContext('2d'); o.width = c.width + 2 * m; o.height = c.height + 2 * m; x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, m, m); return o;
  }
  async function imagenFirma(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      for (const [tipo, max] of [['png', 1106], ['png', 553], ['jpeg', 1106], ['jpeg', 553], ['jpeg', 300]]) {
        const k = Math.min(1, max / img.naturalWidth, 700 / img.naturalHeight), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        x.drawImage(img, 0, 0, c.width, c.height); const r = conFondo(c).toDataURL('image/' + tipo, .88); if (r.length <= 300000) return r;
      }
      throw new Error('No se pudo usar esa imagen.');
    } catch (_) { throw new Error('No se pudo usar esa imagen. Prueba con otra en PNG o JPG.'); } finally { URL.revokeObjectURL(url); }
  }
  function firmaUI() {
    const st = C().estado(), de = st.cuenta, f = st.firma || { activa: true, despedida: 'Cordialmente,', nombre: st.nombre || '', web: 'www.' + de.split('@')[1], lineas: [] }; let logo = f.logo || '';
    const campo = (id, t, max) => `<label class="ce-l" data-texto="${id === 'despedida' || id === 'nombre' ? '' : 1}">${t}<input id="fi-${id}" class="o-sel" maxlength="${max}" value="${esc(f[id])}"></label>`;
    const back = ventana('Mi firma', `<div class="olk-g2">${campo('despedida', 'Despedida', 80)}${campo('nombre', 'Nombre', 120)}${campo('cargo', 'Cargo', 120)}${campo('empresa', 'Empresa', 120)}${campo('telefono', 'Teléfono', 60)}${campo('web', 'Página web', 120)}</div>
      <label class="ce-l" style="margin-top:12px" data-texto="1">Texto al final (opcional, una idea por línea)<textarea id="fi-lineas" class="o-sel" rows="3" style="height:auto;padding:9px 11px">${esc((f.lineas || []).join('\n'))}</textarea></label>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px"><label class="btn ghost sm" style="cursor:pointer">Elegir imagen o logo<input type="file" id="fi-logo" accept="image/*" hidden></label><button type="button" class="olk-link" id="fi-nologo">Quitar imagen</button></div>
      <label class="small" style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" id="fi-solo" ${f.soloImagen ? 'checked' : ''}> Mi firma completa es una imagen</label>
      <label class="small" style="display:flex;gap:8px;align-items:center;margin:8px 0 14px"><input type="checkbox" id="fi-activa" ${f.activa ? 'checked' : ''}> Agregar mi firma a los correos que envíe</label>
      <div class="small" style="margin-bottom:6px">Así se verá</div><div id="fi-vista" style="border:1px solid var(--line);border-radius:10px;padding:16px;background:#fff;overflow-wrap:anywhere"></div>`, async () => { await C().guardarFirma(valor()); U.toast('Firma guardada.'); }, 'Guardar firma');
    const q = id => back.querySelector('#fi-' + id), valor = () => Object.assign({ activa: q('activa').checked, soloImagen: q('solo').checked, lineas: q('lineas').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 6), logo }, ...['despedida', 'nombre', 'cargo', 'empresa', 'telefono', 'web'].map(k => ({ [k]: q(k).value.trim() })));
    const ver = () => { back.querySelectorAll('[data-texto="1"]').forEach(x => { x.hidden = q('solo').checked; x.style.display = x.hidden ? 'none' : ''; }); q('vista').innerHTML = firmaHtml(valor(), de); }; back.addEventListener('input', ver); ver();
    q('logo').addEventListener('change', async e => { const a = e.target.files[0], er = back.querySelector('[data-error]'); e.target.value = ''; if (!a) return; er.textContent = ''; try { logo = await imagenFirma(a); ver(); } catch (x) { er.textContent = x.message; } });
    q('nologo').addEventListener('click', () => { logo = ''; q('solo').checked = false; ver(); });
  }

  /* ---- Redacción ---- */
  const aB64 = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('No se pudo leer ' + file.name + '.')); r.readAsDataURL(file); });
  const citar = m => '\n\n________________________________\nDe: ' + (m.deNombre || m.de) + '\nFecha: ' + larga(m.fecha) + '\nPara: ' + lista(m.para) + '\nAsunto: ' + m.asunto + '\n\n' + String(m.cuerpo || '').slice(0, 20000);
  function redactar(pre) {
    const st = C().estado(), cli = pre.clienteId && S().get('clientes', pre.clienteId), docs = ((cli && Array.isArray(cli.documentos)) ? cli.documentos : []).filter(d => d && (d.documentRef || d.fileId || d.archivoRef || d.driveUrl || d.externalUrl || d.url)), adj = [], v = pre.vinculo, og = pre.original;
    const suyos = pre.reenvia && og ? (og.adjuntos || []).filter(a => a.parte && !(pre.usadas || []).includes(a.parte)) : [], sinPartes = [...(pre.usadas || [])], firma = st.firma && st.firma.activa ? st.firma : null;
    const asunto = pre.asunto || (v && v.tipo === 'cliente' ? 'Gestión · ' + v.label + (pre.poliza ? ' · Póliza ' + pre.poliza : '') : '');
    let envio = C().nuevoEnvio();
    const leer = b => ({ para: b.querySelector('#rd-para').value, cc: b.querySelector('#rd-cc').value, asunto: b.querySelector('#rd-asunto').value, cuerpo: b.querySelector('#rd-cuerpo').value });
    const revisa = d => { if (pre.autorizar && !pre.autorizar({ clienteId: pre.clienteId, canal: 'correo', destino: d.para, asunto: d.asunto, mensaje: d.cuerpo, adjuntos: adj.map(a => a.nombre) })) throw new Error('Vuelve a revisar el destinatario, el contenido y los documentos en Cotizador o Comparativo.'); };
    const guardar = async b => {
      const d = leer(b); revisa(d); if (adj.length + suyos.length && !await U.confirm('El borrador guarda el texto, pero no los archivos. Tendrás que agregarlos otra vez al enviarlo.', { title: 'Guardar borrador', ok: 'Guardar sin archivos' })) return false;
      const [n] = await C().preparar({ para: [d.para, d.cc].filter(Boolean).join(', '), asunto: d.asunto, cuerpo: d.cuerpo + (og ? citar(og) : ''), clienteId: pre.clienteId, vinculo: v }); if (pre.borrador) await C().descartar(pre.borrador);
      U.toast('Borrador guardado, sin enviar.'); carpeta = 'preparados'; sel = n.id; if (viva()) paint();
    };
    const mandar = async b => {
      const d = leer(b), con = b.querySelector('#rd-firma'); revisa(d); if (!d.asunto.trim() && !await U.confirm('El correo no tiene asunto. ¿Lo envías así?', { title: 'Sin asunto', ok: 'Enviar así' })) return false;
      let r; try { r = await C().enviar(Object.assign(d, { envio, responde: pre.responde, reenvia: pre.reenvia, sinPartes: pre.reenvia ? sinPartes : undefined, conCita: !!pre.responde, firma: !(firma && con && con.checked === false), borrador: pre.borrador, vinculo: v && v.tipo === 'cobro' && pre.clienteId ? { tipo: 'cliente', id: pre.clienteId } : v && { tipo: v.tipo, id: v.id }, adjuntos: adj.map(a => ({ nombre: a.nombre, tipo: a.tipo, base64: a.base64 })) })); }
      catch (e) { if ((e.details || {}).code) envio = C().nuevoEnvio(); else if (!e.code || /unavailable|deadline|internal/.test(e.code)) throw new Error('No hubo respuesta. Vuelve a pulsar Enviar: si ya había salido, no se enviará otra vez.'); throw e; }
      if (r.estado === 'no_enviado') { envio = C().nuevoEnvio(); throw new Error(r.motivo || 'El correo no se envió. Inténtalo de nuevo.'); }
      if (r.estado === 'incierto') { carpeta = 'preparados'; sel = null; if (viva()) paint(); U.toast('No pudimos confirmar si el correo salió. Antes de repetirlo, pregunta a quien debía recibirlo.'); return; }
      const mal = (r.rechazados || []).length; U.toast(mal ? 'Enviado, excepto a ' + r.rechazados.join(', ') + ': esa dirección fue rechazada.' : (r.avisos || []).includes('copia') ? 'Correo enviado. No se pudo dejar la copia en tu buzón; sí la verás aquí.' : 'Correo enviado.');
      carpeta = 'enviados'; sel = r.mensaje ? r.mensaje.id : null; if (viva()) { paint(); if (sel) abrir(sel); }
    };
    const puede = st.puedeEnviar, porque = puede ? '' : st.conectado ? 'Por ahora solo puedes guardar borradores. ' + esc(st.motivoEnvio || 'Tu rol no puede enviar correos.') : 'Conecta tu correo para enviar. Mientras tanto puedes guardar el borrador.';
    const back = ventana(pre.titulo || (pre.responde ? 'Responder' : 'Nuevo correo'), `${puede ? `<div class="small" style="margin-bottom:6px">Desde ${esc(st.cuenta)}</div>` : `<p class="olk-note bad">${porque}</p>`}<label class="l">Para<input id="rd-para" class="o-sel" value="${esc(lista(pre.para))}" autocapitalize="none" placeholder="persona@empresa.com"></label><label class="l">Copia<input id="rd-cc" class="o-sel" value="${esc(pre.cc)}" autocapitalize="none" placeholder="Opcional"></label><label class="l">Asunto<input id="rd-asunto" class="o-sel" value="${esc(asunto)}"></label>
      <textarea id="rd-cuerpo" class="o-sel b" aria-label="Mensaje" placeholder="Escribe tu mensaje"></textarea>
      ${firma ? `<div style="padding:10px 4px;border-top:1px dashed var(--line)">${firmaHtml(firma, st.cuenta)}</div><label class="small" style="display:flex;gap:8px;align-items:center;padding:6px 4px"><input type="checkbox" id="rd-firma" checked> Incluir mi firma</label>` : puede ? '<p class="small" style="padding:6px 4px">Puedes agregar tu firma desde «Mi firma».</p>' : ''}
      ${og ? `<details class="small" style="padding:6px 4px"><summary style="cursor:pointer">El correo original va debajo</summary><pre class="olk-body">${esc(String(og.cuerpo || '').slice(0, 5000))}</pre></details>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:11px"><label class="btn ghost sm" style="cursor:pointer">${ico('clip')} Adjuntar archivo<input type="file" id="rd-file" multiple hidden></label>${docs.length ? `<select id="rd-doc" class="o-sel" style="width:auto;max-width:100%" aria-label="Adjuntar un documento del cliente"><option value="">Documentos del cliente…</option>${docs.map((d, i) => `<option value="${i}">${esc(d.nombre || 'Documento ' + (i + 1))}</option>`).join('')}</select>` : ''}</div><div id="rd-adj" class="olk-files"></div>${v ? `<p class="small" style="margin-top:10px">Quedará también en la ficha de <b>${esc(v.label)}</b>.</p>` : ''}`, puede ? mandar : guardar, puede ? 'Enviar' : 'Guardar borrador', puede ? ['Guardar borrador', guardar] : null);
    const ta = back.querySelector('#rd-cuerpo'); ta.value = pre.cuerpo || ''; if (pre.responde) ta.focus();
    const er = m => { back.querySelector('[data-error]').textContent = m || ''; }, suma = () => adj.reduce((n, a) => n + a.bytes, 0);
    const pinta = () => { const z = back.querySelector('#rd-adj'), uno = (a, i, k) => `<button type="button" class="olk-file" data-${k}="${i}" aria-label="Quitar ${esc(a.nombre)}" title="Quitar">${ico('clip')}<span>${esc(a.nombre)}<small>${pesa(a.bytes)} · Quitar</small></span></button>`; z.innerHTML = suyos.map((a, i) => uno(a, i, 'og')).join('') + adj.map((a, i) => uno(a, i, 'rm')).join(''); z.querySelectorAll('[data-rm]').forEach(x => x.addEventListener('click', () => { adj.splice(+x.dataset.rm, 1); pinta(); })); z.querySelectorAll('[data-og]').forEach(x => x.addEventListener('click', () => { sinPartes.push(suyos.splice(+x.dataset.og, 1)[0].parte); pinta(); })); };
    const sumar = a => { if (suma() + a.bytes > 10 * 1048576) throw new Error('Los archivos pueden sumar 10 MB como máximo.'); if (!a.bytes) throw new Error(a.nombre + ' está vacío.'); adj.push(a); pinta(); }; if (suyos.length) pinta();
    // Mientras se carga un archivo no se puede enviar: saldría sin él.
    const cargando = async f => { const bs = back.querySelectorAll('[data-ok],[data-otro]'); bs.forEach(b => { b.disabled = true; }); er(''); try { await f(); } catch (e) { er(C().mensaje(e)); } finally { bs.forEach(b => { b.disabled = false; }); } };
    back.querySelector('#rd-file').addEventListener('change', e => { const fs = [...e.target.files]; cargando(async () => { for (const f of fs) { if (suma() + f.size > 10 * 1048576) throw new Error('Los archivos pueden sumar 10 MB como máximo.'); sumar({ nombre: f.name, tipo: f.type, bytes: f.size, base64: await aB64(f) }); } e.target.value = ''; }); });
    const s = back.querySelector('#rd-doc'); if (s) s.addEventListener('change', () => { const d = docs[+s.value]; if (s.value === '' || !d) return; s.value = ''; cargando(async () => {
      const p = Orbit.productDriveDocumentProviderP0; if (!p || !p.content) throw new Error('Los documentos del cliente no están disponibles ahora.');
      const a = await p.content(d, { entidad: 'cliente', entidadId: pre.clienteId, clienteId: pre.clienteId }); sumar({ nombre: d.nombre || a.nombre, tipo: a.tipo, bytes: Math.floor(a.base64.length * 3 / 4), base64: a.base64 });
    }); });
  }
  const ficha = m => ({ clienteId: m.vinculo && m.vinculo.clienteId, vinculo: m.vinculo, original: m });
  function responder(m, todos) {
    const yo = C().estado().cuenta, para = m.carpeta === 'enviados' ? m.para : [m.responderA || m.de];
    redactar(Object.assign(ficha(m), { titulo: todos ? 'Responder a todos' : 'Responder', responde: m.id, para, cc: todos ? m.para.filter(x => x !== yo && !para.includes(x)).join(', ') : '', asunto: /^re:/i.test(m.asunto) ? m.asunto : 'RE: ' + m.asunto }));
  }
  function reenviar(m) { redactar(Object.assign(ficha(m), { vinculo: null, titulo: 'Reenviar', reenvia: m.id, usadas: (abierto && abierto.id === m.id && abierto.usadas) || [], asunto: /^(rv|fwd?):/i.test(m.asunto) ? m.asunto : 'RV: ' + m.asunto })); }

  function conectar() {
    const st = C().estado(), yo = (Orbit.auth && Orbit.auth.productUser) || {}, dom = v => (String(v).split('@')[1] || '').trim().toLowerCase();
    const back = ventana('Conectar mi correo', `<label class="ce-l">Tu dirección de correo<input id="cn-c" class="o-sel" type="email" autocomplete="off" value="${esc(st.cuenta || yo.email)}"></label>
      <label class="ce-l" style="margin-top:11px">Contraseña de ese correo<input id="cn-k" class="o-sel" type="password" autocomplete="new-password"></label>
      <label class="ce-l" id="cn-sw" style="margin-top:11px">Servidor de correo<input id="cn-s" class="o-sel" autocomplete="off" autocapitalize="none" spellcheck="false"><input id="cn-o" class="o-sel" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Servidor de salida, solo si es distinto" aria-label="Servidor de salida, solo si es distinto" style="margin-top:6px"><span class="muted" style="font-size:11.5px">Lo da tu proveedor de correo. Solo se escribe una vez para toda la empresa.</span></label>
      <div class="small" style="margin-top:11px">Tu contraseña se guarda protegida y nadie puede verla, tampoco Dirección. Tus correos también siguen en tu buzón de siempre. Si tu correo es de Google o Yahoo, usa una contraseña de aplicación.</div>`, async b => {
      const s = b.querySelector('#cn-sw').hidden ? '' : b.querySelector('#cn-s').value.trim();
      try { await C().conectar({ cuenta: b.querySelector('#cn-c').value, clave: b.querySelector('#cn-k').value, servidor: s || undefined, servidorSalida: (!b.querySelector('#cn-sw').hidden && b.querySelector('#cn-o').value.trim()) || undefined }); } finally { b.querySelector('#cn-k').value = ''; }
      const n = C().estado(); U.toast(n.puedeEnviar ? 'Correo conectado. Estamos trayendo los mensajes de los últimos 30 días.' : 'Correo conectado para leer. Todavía no puede enviar: ' + (n.motivoEnvio || 'tu rol no lo permite.'));
    }, 'Conectar');
    const c = back.querySelector('#cn-c'), s = back.querySelector('#cn-s'); let puesto = '';
    const ver = () => { const d = dom(c.value); back.querySelector('#cn-sw').hidden = !st.puedeConfigurar || st.dominios.includes(d); if (s.value === puesto) s.value = puesto = d.includes('.') ? (d === 'gmail.com' ? 'imap.gmail.com' : 'mail.' + d) : ''; };
    c.addEventListener('input', ver); ver();
  }
  async function salir() {
    if (!await U.confirm('Dejarás de ver tu bandeja aquí. Lo que guardaste en fichas se conserva, y tu buzón original no cambia.', { title: 'Desconectar correo', ok: 'Desconectar' })) return;
    try { await C().desconectar(); sel = null; U.toast('Correo desconectado.'); } catch (e) { U.toast(C().mensaje(e)); }
  }


  function ventana(titulo, cuerpo, ok, rotulo, otro) {
    const ya = document.getElementById('cr-drawer'); if (ya) ya.remove();
    const back = document.createElement('div'); back.id = 'cr-drawer'; back.className = 'drawer-back open'; back.style.cssText = 'display:grid;place-items:center;z-index:96';
    back.innerHTML = `<style>${CSS}</style><div class="card olk-w" role="dialog" aria-modal="true" aria-label="${esc(titulo)}" style="width:min(760px,96vw);max-height:94dvh;display:flex;flex-direction:column;overflow:hidden;padding:0"><div style="padding:14px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center"><b style="font-size:17px">${esc(titulo)}</b><button class="imp-x" data-x aria-label="Cerrar">✕</button></div>
      <div style="padding:16px 20px;overflow:auto;flex:1;min-height:0">${cuerpo}</div><div data-error role="alert" style="color:var(--danger);font-size:13.5px;padding:0 20px"></div>
      <div style="padding:12px 20px;border-top:1px solid var(--line);display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-ok>${esc(rotulo)}</button>${otro ? `<button class="btn ghost" data-otro>${esc(otro[0])}</button>` : ''}<button class="btn ghost" data-x style="margin-left:auto">Cancelar</button></div></div>`;
    document.body.appendChild(back);
    back.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => back.remove()));
    const hacer = (b, f) => b && b.addEventListener('click', async () => { const t = b.textContent, er = back.querySelector('[data-error]'); b.disabled = true; b.textContent = 'Un momento…'; er.textContent = ''; try { if (await f(back) === false) { b.disabled = false; b.textContent = t; return; } back.remove(); } catch (e) { er.textContent = C().mensaje(e); b.disabled = false; b.textContent = t; } });
    hacer(back.querySelector('[data-ok]'), ok); if (otro) hacer(back.querySelector('[data-otro]'), otro[1]);
    return back;
  }

  return { render, revalidaPropuesta: true, redactar: pre => redactar(pre || {}) };
})();
