/* ============================================================
   Orbit 360 · Configuración de navegación + metadatos de módulos
   Una sola fuente de verdad para el sidebar y el router.
   estado: 'core' (Núcleo) · 'beta' · 'road' (Roadmap)
   ============================================================ */
window.Orbit = window.Orbit || {};

/* Títulos de módulo (banda de header) — plantilla personalizable por cliente.
   Cada cliente/plan puede sobreescribir icon, title, sub y features. */
Orbit.MODULE_TITLES = {
  ops:           { icon: '🗂', title: 'Ops', sub: 'Gestiones operativas', features: ['Kanban', 'Listas personalizables', 'Enlazado con Leads'] },
  leads:         { icon: '🎯', title: 'Leads', sub: 'Pipeline comercial', features: ['Cadencias', 'Probabilidad', 'Convierte a cliente'] },
  inicio:        { icon: '🌅', title: 'Inicio', sub: 'Mi día', features: ['Metas del mes', 'Prioridades', 'Avance por asesor'] },
  cliente360:    { icon: '🧑‍💼', title: 'Cliente 360', sub: 'Base de asegurados', features: ['Expediente 360', 'Autogestionable', 'Importación inteligente'] },
  polizas:       { icon: '📑', title: 'Pólizas', sub: 'Cartera completa', features: ['Multi-aseguradora', 'Vigencias', 'Ramos y productos'] },
  cobros:        { icon: '💳', title: 'Cobros', sub: 'Cartera y conciliación', features: ['Antigüedad de saldos', 'Recibos', 'Pagos por póliza'] },
  conciliaciones: { icon: '🔗', title: 'Conciliaciones', sub: 'Bandeja de propuestas', features: ['Score', 'Validación', 'No aplica pagos'] },
  renovaciones:  { icon: '🔄', title: 'Renovaciones', sub: 'Pipeline por vencer', features: ['90 días', 'Por urgencia', 'Gestión'] },
  cancelaciones: { icon: '✕', title: 'Cancelaciones', sub: 'Fuga de cartera', features: ['Motivos', 'Valor perdido', 'Tasa de fuga'] },
  comisiones:    { icon: '💼', title: 'Comisiones', sub: 'Devengado y liquidado', features: ['Por asesor', 'Por aseguradora', 'Por periodo'] },
  historial:     { icon: '📝', title: 'Historial', sub: 'Actividades de la cartera', features: ['Llamadas', 'WhatsApp', 'Reuniones'] },
  importar:      { icon: '⬇', title: 'Importación', sub: 'Importación inteligente', features: ['Cualquier formato', 'Mapeo automático', 'Adaptable'] },
  calidad:       { icon: '🩺', title: 'Calidad de datos', sub: 'Expedientes a completar', features: ['Prioridad teléfono', 'Clientes con póliza vigente', 'Notificar por WA/correo'] },
  plantillas:    { icon: '✉', title: 'Plantillas de mensajes', sub: 'WhatsApp y correo', features: ['Propuestas', 'Primas pendientes', 'Actualización de datos'] },
  finanzas:      { icon: '💰', title: 'Finanzas', sub: 'Liquidaciones y conciliación', features: ['Movimientos', 'Liquidación empresa/asesores', 'Conciliación bancaria'] },
  aseguradoras:  { icon: '🏢', title: 'Aseguradoras', sub: 'Directorio operativo', features: ['Fichas completas', 'Ejecutivos de cuenta', 'Documentos', 'Comisiones por ramo'] },
  insights:      { icon: '📊', title: 'Insights', sub: 'Analítica del CRM', features: ['Producción', 'Cartera y aging', 'Pipeline', 'Renovaciones'] }
};

/* Operación multipaís — el cliente puede operar uno o varios países.
   Cada país define moneda + impuestos/recargos configurables (se editan
   al dar de alta el país). Demo: IVA GT 12% · CO 19%. */
Orbit.PAISES = [
  { id: 'TODOS', label: 'Todos los países' },
  { id: 'GT', label: 'Guatemala', moneda: 'GTQ', iva: 12, recargoFinanciero: 5, gastosEmision: 0 },
  { id: 'CO', label: 'Colombia', moneda: 'COP', iva: 19, recargoFinanciero: 6, gastosEmision: 0 }
];
Orbit.paisCfg = function (id) { return Orbit.PAISES.find(p => p.id === id) || { iva: 12, recargoFinanciero: 5, gastosEmision: 0 }; };
Orbit.pais = 'TODOS';

/* Glosario de seguros (colaboradores + clientes). Configurable. */
Orbit.GLOSARIO = [
  { t: 'Prima', d: 'El precio que pagas por tu seguro durante la vigencia.' },
  { t: 'Prima neta', d: 'Valor base del seguro, antes de impuestos y gastos.' },
  { t: 'Deducible', d: 'Monto que asumes tú antes de que la aseguradora pague un siniestro.' },
  { t: 'Suma asegurada', d: 'Cantidad máxima que cubre la póliza ante una pérdida.' },
  { t: 'Cobertura', d: 'Los riesgos y situaciones que tu póliza protege.' },
  { t: 'Vigencia', d: 'Período en el que tu póliza está activa (inicio y fin).' },
  { t: 'Siniestro', d: 'El evento cubierto que da lugar a un reclamo (choque, robo, etc.).' },
  { t: 'Reclamo', d: 'La solicitud para que la aseguradora pague por un siniestro.' },
  { t: 'Endoso', d: 'Modificación que se hace a una póliza ya emitida.' },
  { t: 'Renovación', d: 'Extender la póliza por un nuevo período al vencer.' },
  { t: 'Beneficiario', d: 'Persona que recibe la indemnización en caso de siniestro.' },
  { t: 'Indemnización', d: 'Pago que hace la aseguradora tras un siniestro aprobado.' },
  { t: 'Recargo por fraccionamiento', d: 'Costo adicional por pagar la prima en cuotas.' },
  { t: 'Gastos de emisión', d: 'Cargo administrativo por emitir la póliza.' },
  { t: 'Pérdida total', d: 'Cuando el daño supera cierto % del valor del bien asegurado.' },
  { t: 'Asistencia', d: 'Servicios incluidos (grúa, médico, vial) además de la cobertura.' }
];

/* Catálogo geográfico (departamentos → ciudades) por país. Configurable por cliente. */
Orbit.GEO = (window.OrbitGeoCatalogGTCO && window.OrbitGeoCatalogGTCO.countries) || {};
Orbit.GEO_META = (window.OrbitGeoCatalogGTCO && window.OrbitGeoCatalogGTCO.sources) || {};
/* =========================================================
   CATÁLOGOS configurables (para que TODO sea desplegable →
   analítica). Persistentes; editables desde Configuración.
   Cualquier desplegable ofrece "➕ Otro…" que agrega aquí.
   ========================================================= */
Orbit.cat = (function () {
 const DEF={"ramosSinIva":{"GT":[],"CO":["Vida"]},"canales":["Referido","Conocido","Cliente actual","Cliente antiguo","Web / sitio","WhatsApp","Facebook","Instagram","TikTok","LinkedIn","YouTube","Campaña","Telemarketing","Evento / feria"],"ramos":["Auto","Vida","Gastos Médicos","Hogar","Daños","Fianzas","Transporte","RC","Accidentes"],"ramosPais":{"GT":{"Automóviles":["Vehículo Liviano","Vehículo Pesado","Motocicleta","Grúa / Equipo Especial","Pérdidas Totales","Pérdidas Parciales","Responsabilidad Civil Vehículos","Seguro por Kilómetros","Flotilla"],"Vida":["Vida Individual","Vida Colectivo","Vida Deudores","Vida Temporal","Dotal","Renta / Retiro"],"Gastos Médicos":["GM Individual","GM Familiar","GM Colectivo","GM Internacional","Enfermedades Graves"],"Incendio y Líneas Aliadas":["Hogar","Edificio / Comercio","Todo Riesgo Construcción","Lucro Cesante"],"Daños":["Multirriesgo PYME","Multirriesgo Hogar","Robo y Hurto","Rotura de Maquinaria","Equipo Electrónico","Dinero y Valores"],"Fianzas":["Fianza de Cumplimiento","Fianza de Anticipo","Fianza de Sostenimiento de Oferta","Fianza de Calidad / Conservación de Obra","Fianza Judicial","Fianza Aduanera"],"Transporte":["Carga Terrestre","Carga Marítima","Carga Aérea","Casco","Importación / Exportación"],"Responsabilidad Civil":["RC General","RC Profesional","RC Productos","RC Patronal","RC Directores y Funcionarios (D&O)"],"Accidentes Personales":["AP Individual","AP Colectivo","AP Escolar","Viajero / Asistencia"]},"CO":{"Automóviles":["Todo Riesgo Liviano","Todo Riesgo Pesado","Pérdidas Totales","Pérdidas Parciales","Responsabilidad Civil","Motos","Grúa / Maquinaria","Seguro por Kilómetros","SOAT","Flotas"],"Vida":["Vida Individual","Vida Grupo","Vida Deudores","Temporal","Exequias","Renta Voluntaria"],"Salud":["Salud Individual","Salud Familiar","Medicina Prepagada","Plan Complementario","Hospitalización y Cirugía","Salud Internacional"],"Incendio y Terremoto":["Hogar","PYME","Copropiedades","Todo Riesgo Daño Material","Lucro Cesante"],"Daños":["Multirriesgo Empresarial","Multirriesgo Hogar","Sustracción","Rotura de Maquinaria","Equipo y Maquinaria","Manejo"],"Cumplimiento":["Cumplimiento Particular","Cumplimiento Estatal","Seriedad de la Oferta","Buen Manejo de Anticipo","Estabilidad de Obra","Calidad del Servicio"],"Transporte":["Mercancías","Automotor de Carga","Casco Marítimo","Importación / Exportación"],"Responsabilidad Civil":["RC Extracontractual","RC Profesional","RC Directores y Administradores (D&O)","RC Clínicas y Hospitales","RC Contractual"],"ARL / Riesgos Laborales":["ARL","Accidentes Personales","AP Estudiantil","Viajero"]}},"productos":["Auto Total","Auto Plus","Auto Básico","Vida Entera","Vida Temporal","Salud Integral","Salud Familiar","Salud Premium","Hogar Protegido","Hogar Plus","Multirriesgo PYME","Responsabilidad Civil","Transporte de Carga","Fianza Cumplimiento","Accidentes Personales"],"planes":[],"prioridades":["Alta","Media","Baja"],"tiposGestion":[{"t":"Solicitar condiciones de renovación","lista":"Renovaciones / Modif."},{"t":"Renovación de póliza","lista":"Renovaciones / Modif."},{"t":"Modificar suma asegurada","lista":"Renovaciones / Modif."},{"t":"Sustitución de vehículo","lista":"Renovaciones / Modif."},{"t":"Cambio de propietario","lista":"Renovaciones / Modif."},{"t":"Actualizar datos de cliente","lista":"Gestiones Admin"},{"t":"Endoso de beneficiario","lista":"Gestiones Admin"},{"t":"Solicitud de cancelación","lista":"Gestiones Admin"},{"t":"Carta de no adeudo","lista":"Gestiones Admin"},{"t":"Emisión de certificado","lista":"Gestiones Admin"},{"t":"Reclamo / Siniestro","lista":"Gestiones Admin"}],"opsListas":[{"id":"l-admin","nombre":"Gestiones Admin","emoji":"🗂","color":"#1f3a5f","kind":"gestion"},{"id":"l-cotiz","nombre":"Cotizaciones","emoji":"🧮","color":"#c9821b","kind":"negocio","etapa":"cotizando","fixed":true},{"id":"l-insp","nombre":"Inspecciones","emoji":"🔍","color":"#0f766e","kind":"negocio","etapa":"inspeccion","fixed":true},{"id":"l-emis","nombre":"Emisiones","emoji":"📝","color":"#1f8a4c","kind":"negocio","etapa":"emision","fixed":true},{"id":"l-renov","nombre":"Renovaciones / Modif.","emoji":"🔄","color":"#6b4ea0","kind":"gestion"}],"leadsListas":[{"id":"q-nuevo","nombre":"Nuevo","emoji":"🌱","color":"#6b7280","etapa":"nuevo","fixed":true},{"id":"q-cont","nombre":"Contactado","emoji":"📞","color":"#1f3a5f","etapa":"contactado","fixed":true},{"id":"q-cotiz","nombre":"Cotizando","emoji":"🧮","color":"#c9821b","etapa":"cotizando","espejo":true,"fixed":true},{"id":"q-prop","nombre":"Propuesta","emoji":"📨","color":"#6b4ea0","etapa":"propuesta","fixed":true},{"id":"q-nego","nombre":"Negociación","emoji":"🤝","color":"#2563a8","etapa":"negociacion","fixed":true},{"id":"q-insp","nombre":"Inspección","emoji":"🔍","color":"#0f766e","etapa":"inspeccion","espejo":true,"fixed":true},{"id":"q-emis","nombre":"Emisión","emoji":"📝","color":"#1f8a4c","etapa":"emision","espejo":true,"fixed":true},{"id":"q-cierre","nombre":"Cierre","emoji":"🏆","color":"#15803d","etapa":"emitido","fixed":true}],"segmentos":["Premium","Recurrente","Estándar","Nuevo","Activo","Inactivo","Prospecto"],"puntosIngreso":[{"id":"LEADS_INTERES","label":"Leads (interés, sin cotizar)","etapa":"nuevo","origen":"Leads","probability":10},{"id":"OPS_COTIZACION","label":"Ops (pide cotización)","etapa":"cotizando","origen":"Ops","probability":45}]},clone=v=>JSON.parse(JSON.stringify(v)),merge=v=>{const out=clone(DEF),src=v&&typeof v==='object'?v:{};Object.keys(DEF).forEach(k=>{if(src[k]!=null)out[k]=clone(src[k]);});return out;};
 let d=merge(null),source='bootstrap-default',syncPending=true,hydrated=false,inflight=null;
 function publish(next,src,pending){d=merge(next);source=src||'unknown';syncPending=pending===true;hydrated=!syncPending;document.dispatchEvent(new CustomEvent('orbit:cat',{detail:{source,syncPending}}));return d;}
 async function ensure(force){if(hydrated&&!force)return clone(d);if(inflight)return inflight;inflight=(async()=>{if(!Orbit.domainConfig?.ensure)throw Error('CATALOG_CONFIG_CLIENT_REQUIRED');const r=await (force && Orbit.domainConfig.get?Orbit.domainConfig.get('catalogs'):Orbit.domainConfig.ensure('catalogs'));if(!r?.config||r.syncPending===true||!/^protected$|^canonical|^preview_uat/.test(String(r.source||'')))throw Error('CATALOG_CONFIG_CANONICAL_READBACK_REQUIRED');return clone(publish(r.config,r.source||'protected',false));})().finally(()=>{inflight=null;});return inflight;}
 async function saveDurable(next,reason){if(!Orbit.domainConfig?.save)throw Error('CATALOG_CONFIG_SERVER_REQUIRED');const r=await Orbit.domainConfig.save('catalogs',merge(next),reason,clone(d.planes));if(!r||r.ok!==true||!r.config)throw Error('CATALOG_CONFIG_SAVE_NOT_CONFIRMED');return clone(publish(r.config,r.source||'protected',false));}
 function localChange(fn){fn();source='unsaved-local';syncPending=true;document.dispatchEvent(new CustomEvent('orbit:cat',{detail:{source,syncPending}}));}
 const api={get:k=>clone(d[k]||[]),all:()=>clone(d),ramosDe:p=>{const m=(d.ramosPais||{})[p];return m?Object.keys(m):(d.ramos||[]).slice();},subramosDe:(p,r)=>{const m=(d.ramosPais||{})[p];return m&&m[r]?m[r].slice():[];},
 // Ramos cuya prima no lleva IVA, por país. Se administran en Configuración → Catálogos.
 ramoSinIva:(p,r)=>{const k=v=>String(v==null?'':v).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),x=k(r);return !!x&&[].concat((d.ramosSinIva||{})[String(p||'').toUpperCase()]||[]).some(v=>k(v)===x);},
 puntoIngreso:id=>(d.puntosIngreso||[]).find(x=>x.id===id)||null,
 addRamo:(p,r)=>localChange(()=>{d.ramosPais=d.ramosPais||{};d.ramosPais[p]=d.ramosPais[p]||{};if(!d.ramosPais[p][r])d.ramosPais[p][r]=[];}),addSubramo:(p,r,v)=>localChange(()=>{d.ramosPais=d.ramosPais||{};d.ramosPais[p]=d.ramosPais[p]||{};d.ramosPais[p][r]=d.ramosPais[p][r]||[];if(!d.ramosPais[p][r].includes(v))d.ramosPais[p][r].push(v);}),add:(k,v)=>{if(v)localChange(()=>{d[k]=d[k]||[];if(!d[k].includes(v))d[k].push(v);});},setList:(k,a)=>localChange(()=>{d[k]=clone(a||[]);}),
 ensure,saveDurable,resetDurable:reason=>saveDurable(DEF,reason||'Restablecer catálogos del tenant'),save:()=>{throw Error('CATALOG_CONFIG_DURABLE_SAVE_REQUIRED');},status:()=>({source,syncPending,hydrated}),DEF:Object.freeze(clone(DEF))};
 return Object.freeze(api);
})();

/* Canonical insurer source registry · R16 */
Orbit.insurerSourceRegistry=(function(){
  const VERSION='gravicentra-insurer-source-registry-v1';
  const TAXONOMY=[
    ['tarifario_excel','Tarifario / Excel cotizador'],['cotizacion_oficial_ejemplo','Cotización oficial/ejemplo'],['poliza_emitida_ejemplo','Póliza emitida/ejemplo'],
    ['formulario_suscripcion','Formulario de suscripción'],['requisitos_suscripcion','Requisitos/documentos suscripción'],['clausulado_condiciones_generales','Clausulado / condiciones generales'],
    ['condiciones_particulares_modelos','Condiciones particulares/modelos'],['anexo_endoso_modelo','Anexo/endoso modelo'],['manual_procedimiento','Manual/procedimiento'],
    ['comercial_ficha_presentacion','Comercial/ficha/presentación'],['circular_oficial','Circular oficial'],['beneficios_asistencias','Beneficios/asistencias'],
    ['cobranza_pagos','Cobranza/pagos'],['siniestros','Siniestros'],['comisiones_liquidaciones','Comisiones/liquidaciones'],['legal_regulatorio','Legal/regulatorio'],
    ['otro_requiere_clasificacion','Otro/requiere clasificación']
  ];
  const label=Object.fromEntries(TAXONOMY),clean=v=>String(v==null?'':v).trim(),key=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
  function taxonomyId(v){const n=key(v);for(const [re,id] of [[/tarif|cotizador.*excel/,'tarifario_excel'],[/cotiz/,'cotizacion_oficial_ejemplo'],[/poliza/,'poliza_emitida_ejemplo'],[/requisit/,'requisitos_suscripcion'],[/formulario|suscrip/,'formulario_suscripcion'],[/claus|condiciones.*generales/,'clausulado_condiciones_generales'],[/condiciones.*particulares/,'condiciones_particulares_modelos'],[/anexo|endoso/,'anexo_endoso_modelo'],[/manual|procedimiento/,'manual_procedimiento'],[/comercial|ficha|presentacion/,'comercial_ficha_presentacion'],[/circular/,'circular_oficial'],[/beneficio|asistencia/,'beneficios_asistencias'],[/cobranza|pago/,'cobranza_pagos'],[/siniestro|reclamo/,'siniestros'],[/comision|liquidacion/,'comisiones_liquidaciones'],[/legal|regulator/,'legal_regulatorio']])if(re.test(n))return id;return'otro_requiere_clasificacion';}
  function normalize(s,a){s=s||{};a=a||{};const family=taxonomyId(s.taxonomyId||s.tipo||s.tipoFuente||s.cat||s.categoria),state=clean(s.estado||s.status||'Documento recibido'),libraryRef=clean(s.libraryRef||s.sourceDocumentId||s.documentId),documentRef=clean(s.documentRef||s.fileId),driveUrl=clean(s.driveUrl||s.externalUrl||s.url),hasDrive=!!(documentRef||driveUrl),hasKnowledge=!!libraryRef||/mapeado|persistido|biblioteca|knowledge/i.test(clean(s.sourceOrigin)),storageKind=hasDrive&&hasKnowledge?'BOTH':hasDrive?'DRIVE_FILE':'KNOWLEDGE_REFERENCE',hash=clean(s.contentHash||s.hash);return{id:clean(s.id||documentRef||libraryRef||s.nombre||s.fileName),nombre:clean(s.nombre||s.fileName||s.archivo||s.documentId||'Fuente'),taxonomyId:family,taxonomyLabel:label[family],cat:label[family],tipo:family,aseguradoraId:clean(a.id||s.aseguradoraId),aseguradora:clean(a.nombre||a.canonicalName||s.aseguradora),pais:clean(s.pais||a.pais).toUpperCase(),moneda:clean(s.moneda||a.moneda).toUpperCase(),ramo:clean(s.ramo),producto:clean(s.producto),plan:clean(s.plan),familiaDocumento:clean(s.familiaDocumento||label[family]),version:clean(s.version||s.versionFuente),vigencia:clean(s.vigencia||s.vigenciaFuente),hash,contentHash:hash,storageKind,ubicacion:{tipo:storageKind,libraryRef,documentRef,driveUrl},libraryRef,documentRef,driveUrl,provenance:s.provenance||{source:clean(s.sourceOrigin||s.origen||'knowledge')},validationStatus:state,estado:state,requiereValidacion:s.requiereValidacion!==false&&!/^validado$/i.test(state),downstream:{quoteAuthority:'gravicentra-quote-authority-v1',automaticCalculationAllowed:false,requiresExplicitEnablement:true}};}
  function buildForInsurer(a,rows){const map=new Map();[].concat(rows||[],a&&a.docs||[]).forEach(raw=>{const n=normalize(raw,a),id=clean(n.contentHash||n.documentRef||n.libraryRef||n.id||n.nombre).toLowerCase();if(!map.has(id))map.set(id,n);else{const m=Object.assign({},map.get(id),n),d=!!(m.documentRef||m.driveUrl),k=!!m.libraryRef||m.storageKind==='KNOWLEDGE_REFERENCE';m.storageKind=d&&k?'BOTH':d?'DRIVE_FILE':'KNOWLEDGE_REFERENCE';m.ubicacion={tipo:m.storageKind,libraryRef:m.libraryRef||'',documentRef:m.documentRef||'',driveUrl:m.driveUrl||''};map.set(id,m);}});return [...map.values()];}
  return Object.freeze({VERSION,TAXONOMY:Object.freeze(TAXONOMY),labels:()=>TAXONOMY.map(x=>x[1]),taxonomyId,normalize,buildForInsurer});
})();

/* =========================================================
   SESSION — vista activa del usuario (multi-rol "ver como").
   Un usuario puede tener varios roles; elige cuál tablero ver.
   El asesor NO ve Orbit Ops (interno del equipo); ve sus
   gestiones vía Orbit Leads. Persistente.
   ========================================================= */
Orbit.session = (function () {
  const KEY = 'orbit360_sessionview';
  const def = { rol: 'Dirección', asesorId: 'ase001' };
  let d = null;
  try { const r = localStorage.getItem(KEY); if (r) d = JSON.parse(r); } catch (e) {}
  if (!d) d = JSON.parse(JSON.stringify(def));
  function save() { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} }
  function esAsesor() { return d.rol === 'Asesor'; }
  return {
    rol: () => d.rol,
    asesorId: () => d.asesorId,
    esAsesor,
    verEmpresa: () => ['Dirección', 'Admin', 'Finanzas'].includes(d.rol),
    canSee: (route) => { const a = (d.asesorId && Orbit.store) ? Orbit.store.get('asesores', d.asesorId) : null; if (a && a.modulosOverride && a.modulosOverride.length) return a.modulosOverride.includes(route); const r = Orbit.ROLES[d.rol]; if (!r) return true; return !r.modulos || r.modulos.includes(route); },
    set: (rol, asesorId) => { d.rol = rol; if (asesorId) d.asesorId = asesorId; save(); document.dispatchEvent(new CustomEvent('orbit:session')); }
  };
})();

Orbit.tenant = (function () {
  const KEY = 'orbit360_tenant';
  const DEFAULT = {
    empresa: 'Tu marca',
    plan: 'personalizado',
    paises: ['GT', 'CO'],
    monedaBase: 'GTQ',
    // Config fiscal por país (fuente ÚNICA multi-tenant): IVA, moneda, gastos de emisión.
    // La leen facturaAseg (Finanzas), el motor de primas y la creación de pólizas.
    paisesCfg: {
      GT: { iva: 12, moneda: 'GTQ', gastosEmisionPct: 5 },
      CO: { iva: 19, moneda: 'COP', gastosEmisionPct: 0 }
    },
    branding: { logo: '', sidebar: 'oscuro', paleta: 'rojo', tipografia: 'Manrope' },
    // Producto comercializable: etiquetas técnicas (NÚCLEO/BETA/PRÓX) ocultas por defecto.
    // Poner en false SOLO en modo interno/demo desde Configuración → Marca.
    hideTechnicalBadges: true,
    // módulos activos (config INTERNA nuestra) — todos los del nav
    modulosActivos: ['inicio', 'cronograma', 'ops', 'leads', 'aseguradoras', 'cotizador', 'comparativo', 'cliente360', 'polizas', 'cobros', 'conciliaciones', 'renovaciones', 'cancelaciones', 'siniestros', 'historial', 'comisiones', 'importar', 'calidad', 'plantillas', 'reportes', 'oficina', 'ia', 'academia', 'insights', 'correo', 'automatizaciones', 'notificaciones', 'marketing', 'portal', 'finanzas', 'equipo', 'configuracion'],
    addons: { make: false, drive: true, whatsapp: true, correo: true, metricool: false, facebook: false, linkedin: false, web: true, canva: false, gamma: false, heygen: false, ia: false, mailchimp: false, sheets: false },
    portalVisibility: { polizas: true, recibos: true, documentos: true, asesor: true, comisiones: false, drive: false },
    // Glosario/localización POR TENANT: sobreescribe términos por clave (opcional, por país).
    // Formato: { GT: { poliza: 'Póliza', ... }, CO: {...}, '*': {...} }. Vacío = usa defaults de Orbit.TERMINOS.
    glosario: {},
    // Catálogo financiero editable por tenant (P6): categorías de ingresos/egresos + especiales.
    // Incluye las clases usadas por el seed para no romper movimientos existentes.
    catalogoFinanciero: {
      ingresos: ['Comisiones aseguradora', 'Incentivos', 'Honorarios', 'Reintegros', 'Aportes', 'Otros'],
      egresos: ['Comisiones asesores', 'Gastos fijos', 'Marketing', 'Operación', 'Tecnología', 'Administración', 'Impuestos', 'Bancos', 'Devolución de préstamo', 'Otros'],
      especiales: ['Saldo inicial', 'Transferencia interna', 'Ajuste', 'Sin clasificar']
    },
    // Cierre financiero por tenant (P5): último periodo consolidado. Vacío = se calcula
    // relativo a la fecha viva (2 meses atrás). Configurable por país en Configuración.
    cierreFinanciero: {},
    apis: []
  };
  let data = null;
  try { const raw = localStorage.getItem(KEY); if (raw) data = JSON.parse(raw); } catch (e) {}
  if (!data) data = JSON.parse(JSON.stringify(DEFAULT));
  else { // heredar claves nuevas del DEFAULT sin pisar lo que el cliente ya configuró
    for (const k in DEFAULT) { if (!(k in data)) data[k] = JSON.parse(JSON.stringify(DEFAULT[k])); }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {} }
  return {
    get: () => data,
    set: (patch) => { Object.assign(data, patch); save(); document.dispatchEvent(new CustomEvent('orbit:tenant')); },
    setDeep: (k, v) => { data[k] = v; save(); document.dispatchEvent(new CustomEvent('orbit:tenant')); },
    isActive: (route) => (data.modulosActivos.includes(route) || (DEFAULT.modulosActivos.indexOf(route) >= 0 && !(data.modulosDesactivados || []).includes(route))),
    reset: () => { data = JSON.parse(JSON.stringify(DEFAULT)); save(); document.dispatchEvent(new CustomEvent('orbit:tenant')); },
    DEFAULT
  };
})();

/* ============================================================
   Localización por país — términos configurables por tenant.
   Uso en módulos:  Orbit.termino('poliza')  ó  Orbit.termino('poliza', 'CO')
   Resolución:  tenant.glosario[pais][clave]  →  tenant.glosario['*'][clave]
                →  Orbit.TERMINOS[pais][clave]  →  Orbit.TERMINOS['*'][clave]  →  clave
   Todo es override opcional; sin config usa los defaults de abajo. NO rompe textos existentes.
   ============================================================ */
Orbit.TERMINOS = {
  '*': {
    poliza: 'Póliza', recibo: 'Recibo', prima: 'Prima', prima_neta: 'Prima neta',
    cliente: 'Cliente', asegurado: 'Asegurado', aseguradora: 'Aseguradora',
    comision: 'Comisión', ramo: 'Ramo', vigencia: 'Vigencia', deducible: 'Deducible',
    siniestro: 'Siniestro', cobro: 'Cobro', tomador: 'Tomador', id_fiscal: 'ID fiscal',
    corredor: 'Corredor', gestion: 'Gestión'
  },
  GT: { id_fiscal: 'NIT', tomador: 'Contratante', corredor: 'Corredor de seguros' },
  CO: { id_fiscal: 'NIT', tomador: 'Tomador', corredor: 'Intermediario de seguros', comision: 'Comisión de intermediación' },
  MX: { id_fiscal: 'RFC', tomador: 'Contratante', corredor: 'Agente de seguros' },
  PA: { id_fiscal: 'RUC', poliza: 'Póliza' },
  CR: { id_fiscal: 'Cédula jurídica', corredor: 'Corredor de seguros' }
};
Orbit.termino = function (clave, pais) {
  if (!clave) return '';
  try {
    const t = (Orbit.tenant && Orbit.tenant.get) ? Orbit.tenant.get() : {};
    const p = pais || Orbit.pais || (t.paises && t.paises[0]) || '*';
    const g = t.glosario || {};
    const src = [ g[p], g['*'], Orbit.TERMINOS[p], Orbit.TERMINOS['*'] ];
    for (const o of src) { if (o && o[clave] != null && o[clave] !== '') return o[clave]; }
  } catch (e) {}
  return clave;
};

Orbit.NAV = [
  { type: 'home', route: 'inicio', icon: '🌅', label: 'Inicio' },
  {
    type: 'group', label: 'Operación', open: true, items: [
      { route: 'cronograma', icon: '📅', label: 'Cronograma', estado: 'beta' },
      { route: 'ops', icon: '🗂', label: 'Ops', estado: 'beta' },
      { route: 'leads', icon: '🎯', label: 'Leads', estado: 'beta' },
      { route: 'aseguradoras', icon: '🏢', label: 'Aseguradoras', estado: 'beta' },
      { route: 'cotizador', icon: '🧮', label: 'Cotizador', estado: 'beta' },
      { route: 'comparativo', icon: '📋', label: 'Comparativo', estado: 'beta' }
    ]
  },
  {
    type: 'group', label: 'CRM', open: true, items: [
      { route: 'cliente360', icon: '🧑‍💼', label: 'Clientes 360', estado: 'core' },
      { route: 'polizas', icon: '📑', label: 'Pólizas', estado: 'core' },
      { route: 'cobros', icon: '💳', label: 'Cobros y cartera', estado: 'core' },
      { route: 'conciliaciones', icon: '🔗', label: 'Conciliaciones', estado: 'core' },
      { route: 'renovaciones', icon: '🔄', label: 'Renovaciones', estado: 'core' },
      { route: 'cancelaciones', icon: '✕', label: 'Cancelaciones', estado: 'core' },
      { route: 'siniestros', icon: '🚨', label: 'Siniestros', estado: 'beta' },
      { route: 'historial', icon: '📝', label: 'Historial y actividades', estado: 'core' },
      { route: 'comisiones', icon: '💼', label: 'Comisiones', estado: 'core' }
    ]
  },
  {
    type: 'group', label: 'Datos e importación', open: false, items: [
      { route: 'importar', icon: '⬇', label: 'Importación inteligente', estado: 'beta' },
      { route: 'calidad', icon: '🩺', label: 'Calidad de datos', estado: 'beta' },
      { route: 'plantillas', icon: '✉', label: 'Plantillas de mensajes', estado: 'beta' },
      { route: 'reportes', icon: '📈', label: 'Reportes', estado: 'beta' }
    ]
  },
  {
    type: 'group', label: 'Gestión y recursos', open: false, items: [
      { route: 'oficina', icon: '🧠', label: 'Oficina de agentes', estado: 'beta' },
      { route: 'ia', icon: '🤖', label: 'IA de Gravicentra', estado: 'beta' },
      { route: 'academia', icon: '🎓', label: 'Academia', estado: 'beta' }
    ]
  },
  {
    type: 'group', label: 'Analítica', open: false, items: [
      { route: 'insights', icon: '📊', label: 'Insights', estado: 'beta' }
    ]
  },
  {
    type: 'group', label: 'Comunicación', open: false, items: [
      { route: 'correo', icon: '✉', label: 'Correo', estado: 'beta' },
      { route: 'automatizaciones', icon: '⚡', label: 'Automatizaciones', estado: 'beta' },
      { route: 'notificaciones', icon: '💬', label: 'Notificaciones WA', estado: 'beta' },
      { route: 'marketing', icon: '📣', label: 'Marketing', estado: 'beta' },
      { route: 'portal', icon: '🚪', label: 'Portal del Cliente', estado: 'beta' }
    ]
  },
  {
    type: 'group', label: 'Administración', open: false, items: [
      { route: 'finanzas', icon: '💰', label: 'Finanzas', estado: 'beta' },
      { route: 'equipo', icon: '👥', label: 'Equipo y permisos', estado: 'beta' },
      { route: 'configuracion', icon: '⚙', label: 'Configuración', estado: 'road' }
    ]
  }
];

/* Metadatos para módulos aún no construidos (pantalla placeholder honesta) */
Orbit.MODULE_META = {
  ops: { icon: '🗂', title: 'Ops', estado: 'beta', desc: 'Kanban colaborativo de gestiones del intermediario: cotizaciones, leads, inspecciones, emisiones, renovaciones y modificaciones — con ficha editable y flujos personalizables.', scope: ['6 columnas reales con color y conteo', 'Tarjeta con asesor, aseguradora, producto, prioridad y checklist documental', 'Ficha 360 editable por gestión', 'Flujos personalizables por tipo de actividad', 'Sincronía con Cliente 360 y Finanzas'] },
  leads: { icon: '🎯', title: 'Leads', estado: 'beta', desc: 'Pipeline comercial con cadencias automáticas de seguimiento de prospectos.', scope: ['Embudo por etapa con probabilidad de cierre', 'Cadencias automáticas (toques programados)', 'Origen y canal de cada lead', 'Conversión de lead → cliente sin recapturar datos'] },
  cotizador: { icon: '🧮', title: 'Cotizador multicompañía', estado: 'road', desc: 'Wizard Tipo → Cliente → Cotizaciones que consulta varias aseguradoras a la vez con tarifas oficiales. Útil para equipo, asesores y clientes.', scope: ['Multicompañía en paralelo', 'Wizard de 3 pasos integrado al shell', 'País GT / CO y tarifas oficiales', 'Resultado lleva directo a emisión y a Cliente 360'] },
  comparativo: { icon: '📋', title: 'Comparativo IA', estado: 'road', desc: 'Extrae coberturas de PDFs y genera una recomendación consultiva — mucho más que una tabla.', scope: ['Lectura de coberturas desde PDF (IA)', 'Tabla visual lado a lado', 'Recomendación consultiva argumentada', 'Imprimir / enviar por WhatsApp'] },
  aseguradoras: { icon: '🏢', title: 'Aseguradoras', estado: 'beta', desc: 'Directorio + repositorio por aseguradora (contactos, logos, cotizadores, clausulados, pólizas ejemplo) que además alimenta a IA de Gravicentra Insurance.', scope: ['Directorio con contactos y accesos', 'Repositorio de clausulados y cotizadores', 'Pólizas ejemplo por ramo', 'Fuente de conocimiento para IA de Gravicentra Insurance'] },
  oficina: { icon: '🧠', title: 'Oficina de agentes', estado: 'beta', desc: 'Agentes que buscan casos en la cartera, comprueban los datos y dejan el mensaje listo para que Dirección decida.', scope: ['Renovaciones, cartera, siniestros, oportunidades y bienvenida', 'Cada borrador se aprueba antes de usarse', 'Registro de cada decisión'] },
  ia: { icon: '🤖', title: 'IA de Gravicentra', estado: 'beta', desc: 'Un cerebro, tres usuarios: asesora al equipo interno, a los asesores (mejores argumentos de venta) y a los clientes, usando el repositorio y la biblioteca de conocimiento.', scope: ['Asesoría según tipo de usuario', 'Argumentos de venta por propuesta', 'Responde sobre una propuesta puntual', 'Usa repositorio de aseguradoras + biblioteca'] },
  academia: { icon: '🎓', title: 'Academia de Gravicentra', estado: 'road', desc: 'Centro de formación: certificación, inducción, capacitación técnica/comercial/blandas y piezas comerciales.', scope: ['Rutas de certificación e inducción', 'Capacitación técnica, comercial y habilidades blandas', 'Biblioteca de piezas comerciales', 'Progreso por asesor'] },
  insights: { icon: '📊', title: 'Insights', estado: 'beta', desc: 'Analítica integral en 9 vistas sobre los datos del CRM.', scope: ['Resumen · Metas · Cumplimiento', 'Recaudo · Cartera · Devengado', 'Top clientes · Vencidas s/renovar · Análisis crítico', 'Se alimenta de Cliente 360, Cobros y Comisiones'] },
  notificaciones: { icon: '💬', title: 'Notificaciones WhatsApp', estado: 'road', desc: 'Mensajería transaccional y de seguimiento por WhatsApp, automatizada por cadencia.', scope: ['Recordatorios de pago y renovación', 'Cadencias automáticas de seguimiento', 'Encuestas de satisfacción', 'Plantillas configurables'] },
  marketing: { icon: '📣', title: 'Marketing', estado: 'beta', desc: 'Calendario real (cada día con sus piezas), creación/automatización de contenidos y segmentación desde la cartera real → campañas inteligentes.', scope: ['Calendario por día con piezas', 'Automatización de creación de piezas', 'Segmentación desde info real de clientes', 'Campañas inteligentes medibles'] },
  finanzas: { icon: '💰', title: 'Finanzas', estado: 'beta', desc: 'Movimientos, liquidaciones (empresa + asesores), import de estados de cuenta y planillas, con DOBLE conciliación cobro confirmado/conciliado↔póliza.', scope: ['Movimientos mensuales', 'Liquidación de comisiones empresa y asesores', 'Importar estados de cuenta y planillas', 'Doble conciliación: cobro confirmado/conciliado con póliza'] },
  equipo: { icon: '👥', title: 'Equipo y permisos', estado: 'road', desc: 'Gestión de usuarios, roles y permisos sin escribir código.', scope: ['Roles y permisos por módulo', 'Metas por asesor', 'Estructura por equipo / país', 'Sin código'] },
  configuracion: { icon: '⚙', title: 'Configuración', estado: 'road', desc: 'Parámetros del intermediario: países, ramos, aseguradoras, plantillas y metas — todo sin código.', scope: ['Países y ramos', 'Catálogo de aseguradoras', 'Plantillas y metas', 'White-label / marca'] },
  reportes: { icon: '📈', title: 'Reportes', estado: 'road', desc: 'Zona de reportes exportables sobre todos los datos del CRM y Finanzas.', scope: ['Reportes de cartera, recaudo y comisiones', 'Filtros por país, asesor, aseguradora y periodo', 'Exportar a Excel / PDF', 'Reportes programados por correo'] },
  portal: { icon: '🚪', title: 'Portal del Cliente', estado: 'road', desc: 'Portal externo para el cliente final: sus pólizas, recibos, documentos y contacto directo con su asesor.', scope: ['Consulta de pólizas y vigencias', 'Recibos y estado de pagos', 'Documentos (enlace a Drive)', 'Contacto con su asesor y solicitudes'] }
};
