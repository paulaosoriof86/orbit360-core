'use strict';

const crypto = require('node:crypto');
const { getApps, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { resolveProductActiveRole } = require('./product-active-role-contract');

const INGRESS_CAPABILITY = Symbol('canonical-lead-ingress');
const REGION = process.env.ORBIT360_FUNCTIONS_REGION || 'us-central1';
const PREVIEW_REGION = 'us-east1';
const VERSION = 'orbit360-ops-leads-product-domain-v13-management-collaboration';
const DEFAULT_CADENCE_STEPS=Object.freeze([
 {day:1,channel:'whatsapp',label:'Bienvenida y primer contacto',templateId:'lead_wa_d1',subject:'',body:'Hola {nombre}, gracias por contactarnos. ¿En qué podemos ayudarte?'},
 {day:3,channel:'whatsapp',label:'Seguimiento comercial',templateId:'lead_wa_d3',subject:'',body:'Hola {nombre}, seguimos atentos a tu solicitud de {producto}.'},
 {day:7,channel:'email',label:'Seguimiento por correo',templateId:'lead_email_d7',subject:'Seguimiento a tu solicitud',body:'Hola {nombre}, te damos seguimiento a tu solicitud de {producto}.'},
 {day:14,channel:'whatsapp',label:'Último seguimiento',templateId:'lead_wa_d14',subject:'',body:'Hola {nombre}, seguimos disponibles cuando quieras retomar tu seguro.'}
]);
const app = getApps()[0] || initializeApp();
const db = getFirestore(app);
const DEFAULT_STAGES = Object.freeze({
  nuevo:{leads:true,ops:false,next:['contactado','cotizando','perdido']},
  contactado:{leads:true,ops:false,next:['cotizando','perdido']},
  cotizando:{leads:true,ops:true,opsList:'Cotizaciones',next:['propuesta','perdido']},
  propuesta:{leads:true,ops:false,next:['negociacion','inspeccion','emision','perdido']},
  negociacion:{leads:true,ops:false,next:['inspeccion','emision','perdido']},
  inspeccion:{leads:true,ops:true,opsList:'Inspecciones',next:['emision','perdido']},
  emision:{leads:true,ops:true,opsList:'Emisiones',next:['emitido','perdido']},
  emitido:{leads:true,ops:false,terminal:true,next:[]},
  perdido:{leads:true,ops:false,terminal:true,next:['contactado']}
});
const OPERATIONS = new Set(['create_business','transition_business','update_business','archive_business','create_management','update_management','assign_management','resolve_management','reopen_management','archive_management','hide_management_card','portal_request']);
const ADMIN_ROLES = new Set(['superadmin','admintenant','direccion','admin','operativo']);
const SELF_SERVICE_ROLES = new Set(['asesor','asesora','asesor_sr','asesora_sr','asesor_jr','asesora_jr','comercial']);
const MANAGE_PERMISSIONS = new Set(['ops_manage','leads_manage','gestiones_manage','workflow_manage']);
const BUSINESS_MUTABLE_FIELDS = Object.freeze([
  'nombre','tipo','email','telefono','asesorId','clienteId','polizaId','vehiculoId','cancelacionId','pais','moneda','canal','producto','ramo','aseguradoraId','aseguradoraIds','puntoIngreso','commercialIdentityId','sourceOpportunityId','plan','segmento',
  'emissionContract','primaEst','prioridad','origen','proximoToque','descripcion','prob','cadenciaActiva','cadencia','nroCotizacion','decision',
  'bitacora','motivoPerdido','checklist','colLeads','notas','comentarios','vence','creado','actualizado','ultimoContacto'
]);
const MANAGEMENT_MUTABLE_FIELDS = Object.freeze([
  'lista','tipo','titulo','clienteId','polizaId','negocioId','cancelacionId','asesorId','aseguradoraId','ramo','pais','moneda','producto','estado','prioridad','vence',
  'proximaAccion','checklist','nota','notas','origen','bitacora','comentarios','creado','actualizado','resultado',
  'adjuntos','documentoCargaPendiente','documentoCargaFallida','resolutionRequest'
]);
const BUSINESS_CREATE_EXTRA_FIELDS = Object.freeze(['plan','segmento','aseguradoraIds','puntoIngreso','commercialIdentityId','sourceOpportunityId','polizaId','cancelacionId','prob','proximoToque','descripcion','cadenciaActiva','cadencia','cadenciaRetrasoDias','nroCotizacion','decision','bitacora','motivoPerdido','checklist','colLeads','notas','comentarios','vence','creado','actualizado','ultimoContacto']);
const MANAGEMENT_CREATE_EXTRA_FIELDS = Object.freeze(['cancelacionId','ramo','pais','moneda','producto','vence','proximaAccion','checklist','notas','bitacora','comentarios','creado','actualizado','resultado','adjuntos','documentoCargaPendiente','documentoCargaFallida','reclamoId']);
const ISSUANCE_MANAGEMENT_FIELDS = Object.freeze(['workflowType','requestKey','operationId','issuanceMode','sourcePolicyId','renewalManagementId','pais','moneda','producto','acceptedOffer','acceptedConfirmed','emissionStage','requiereInspeccion','documentosCompletos','requiereValidacion','validacionAlertas','policyCreatedId','policyNumber','documentRef','resueltaAt','nuevaPolizaId','emisionGestionId']);
const RENEWAL_MANAGEMENT_FIELDS = Object.freeze(['workflowType','renewalAction','sourcePolicyId','acceptedConfirmed','clientApprovalAt','clientApprovalNote','quoteContext','directRenewalPolicyId','issuanceRequestId','nuevaPolizaId','emisionGestionId']);
// Endosos are owned by Ops, never by the general product-operational writer.
// The proposed contract is immutable after creation; only the documented
// approval/application fields can advance through the guarded lifecycle.
const ENDORSEMENT_CREATE_FIELDS = Object.freeze(['workflowType','endorsementKey','endorsementType','endorsementLabel','endorsementStage','operationId','propuestaCambios','documentRef','requiereValidacion','validacionAlertas']);
const ENDORSEMENT_MUTABLE_FIELDS = Object.freeze(['endorsementStage','referenciaAseguradora','documentRef','fechaEfectiva','aprobadoAt','aprobadoPor','policyUpdatedId','resueltaAt','operationId']);
const DELETE_AUDIT_FIELDS = Object.freeze(['deleted','eliminado','archivado','deletedAt','eliminadoAt','deleteReason','motivoEliminacion','deletedByRole','deletedByUid','deletedByEmail','estadoEliminacion','deletedParentCollection','deletedParentId']);

const text=(v,max=1000)=>String(v==null?'':v).replace(/\u0000/g,'').trim().slice(0,max);
const norm=v=>text(v,180).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'');
const unique=v=>Array.from(new Set([].concat(v||[]).map(x=>text(x,180)).filter(Boolean)));
const sha=v=>crypto.createHash('sha256').update(String(v??''),'utf8').digest('hex');
const stable=v=>{if(v==null)return v;if(Array.isArray(v))return v.map(stable);if(typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));return v;};
const digest=v=>sha(JSON.stringify(stable(v)));
const now=()=>FieldValue.serverTimestamp();
function id(v,label){const out=text(v,180);if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,179}$/.test(out))throw new HttpsError('invalid-argument',`${label||'ID'} inválido.`);return out;}
function memberRef(t,u){return db.collection('tenants').doc(t).collection('members').doc(u);}
function dataRef(t,c,i){return db.collection('tenants').doc(t).collection('data').doc(c).collection('items').doc(i);}
function configRef(t){return db.collection('tenants').doc(t).collection('config').doc('workflow');}
function accessRef(t){return db.collection('tenants').doc(t).collection('config').doc('access');}
function requestRef(t,r,preview){return db.collection('tenants').doc(t).collection(preview?'previewWorkflowRequests':'workflowRequests').doc(r);}
function eventRef(t,e,preview){return db.collection('tenants').doc(t).collection(preview?'previewWorkflowEvents':'workflowEvents').doc(e);}
function outboxRef(t,e,preview){return db.collection('tenants').doc(t).collection(preview?'previewNotificationOutbox':'notificationOutbox').doc(e);}
function permissions(m){return unique([...(m.permissions||[]),...(m.permisosExtra||[]),...(m.extras||[])]).map(norm);}
function active(m){
  if(!m||m.active===false||m.activo===false||m.inactivo===true)return false;
  // The two legacy status aliases must agree: pending/invited/missing is not active.
  const states=[m.status,m.estado].map(norm).filter(Boolean);
  return states.length>0&&states.every(s=>s==='active'||s==='activo');
}
function scope(m,domain,activeRole,accessConfig){
 const ds=m.dataScopes||{},modules=ds.modules&&typeof ds.modules==='object'&&!Array.isArray(ds.modules)?ds.modules:{};
 const raw=domain==='leads'?(modules.leads??ds.leads??ds.commercial??ds.default):
   (modules.ops??modules.gestiones??ds.ops??ds.workflow??ds.gestiones??ds.default);
 const value=norm(raw??m.scopeDatos??m.dataScope),role=norm(activeRole);
 // Privileged operational roles inherit the same authorized country-wide
 // portfolio scope when the signed tenant grants each role all-scope.
 // An explicit module NONE still denies; Asesor never inherits this grant.
 const byRole=accessConfig&&accessConfig.roleScopes||{};
 const roleKey=Object.keys(byRole).find(k=>norm(k)===role);
 const roleScope=roleKey===undefined?'':norm(byRole[roleKey]);
 if(['operativo','direccion','superadmin','super_admin','admintenant','admin_tenant','admin'].includes(role)&&
    ['all','todos','global'].includes(roleScope)&&
    !['none','ninguno','sin_acceso'].includes(value))return'all';
 if(['asesor','asesora','asesor_sr','asesora_sr','asesor_jr','asesora_jr','comercial'].includes(role))
   return ['none','ninguno','sin_acceso'].includes(value)?'none':'own';
 if(['propios','propio','own'].includes(value))return'own';
 if(['equipo','team'].includes(value))return'team';
 if(['ninguno','none','sin_acceso'].includes(value))return'none';
 if(['todos','all','global'].includes(value))return'all';
 if(value)return'none'; // Unknown explicit scope must never expand to all.
 if(domain==='leads'&&text(m.advisorId||m.asesorId,180))return'own';
 return'all'; // Legacy unspecified operational scope; preserve existing contract.
}
function advisorAllowed(m,target,domain,activeRole,accessConfig){
 if(m&&m[INGRESS_CAPABILITY]===true)return domain==='leads'&&activeRole==='integration'&&!text(target,180);
 const sc=scope(m,domain,activeRole,accessConfig),own=text(m.advisorId||m.asesorId,180),t=text(target,180);
 if(sc==='none')return false;
 if(sc==='own')return!!own&&own===t;
 if(sc==='team'){
   const byRole=m.roleVisibleAdvisorIds&&typeof m.roleVisibleAdvisorIds==='object'?m.roleVisibleAdvisorIds:{};
   const roleKey=Object.keys(byRole).find(k=>norm(k)===norm(activeRole));
   if(roleKey!==undefined&&!Array.isArray(byRole[roleKey]))return false;
   const ids=roleKey===undefined?unique(m.teamAdvisorIds||m.asesoresEquipo||[]):unique(byRole[roleKey]);
   const set=new Set(ids);if(own)set.add(own);return set.has(t);
 }
 return true;
}
function collaborationWriteDirection(before,payload){const prior=[].concat(before&&before.comentarios||[]),next=[].concat(payload&&payload.comentarios||[]);if(next.length<=prior.length)return'';const last=next[next.length-1]||{},direction=text(last.direction,40),eventId=text(last.eventId,180);if(!eventId||!['advisor','operations'].includes(direction))return'';const seen=new Set(prior.map(x=>text(x&&x.eventId,180)).filter(Boolean));return seen.has(eventId)?'':direction;}
function assertRecordCountryScope(member,before,after){
 const allowed=unique(member&& (member.countries||member.paises) || []).map(x=>text(x,8).toUpperCase());
 if(!allowed.length)return; // Preserve legacy membership semantics unless signed country scope exists.
 for(const row of [before,after]){
   if(!row)continue;
   const country=text(row.pais,8).toUpperCase();
   if(country&&!allowed.includes(country))
     throw new HttpsError('permission-denied','OPS_RECORD_COUNTRY_SCOPE_MISMATCH');
 }
}
function workflowAuthorizationDomain(authz,operation,entityType,before,payload,cfg){
  if(entityType!=='negocios')return'ops';
  const stage=norm((before&&before.etapa)||(payload&&payload.etapa));
  const origin=norm((before&&before.origen)||(payload&&payload.origen));
  const operationalContext=origin==='ops'||!!(cfg&&cfg.stages&&cfg.stages[stage]&&cfg.stages[stage].ops===true);
  // Ops users may manage operational business stages with their Ops scope.
  // Never grant advisor/tenant/country access here; authorization still checks signed membership.
  if(ADMIN_ROLES.has(authz.actor.activeRole)&&operationalContext&&
     ['create_business','update_business','transition_business','archive_business'].includes(operation))return'ops';
  return'leads';
}
function workflowRoleModuleAllowed(authz,moduleKey,row){
 // Every privileged business role, not only Operativo, must honor signed
 // module denials and country membership before a durable workflow command.
 // Advisor self-service keeps its own separately constrained contract.
 if(!['operativo','direccion','superadmin','super_admin','admintenant','admin_tenant','admin'].includes(norm(authz&&authz.actor&&authz.actor.activeRole)))return true;
 const member=authz.member||{},blocked=unique(member.modulesRestricted||member.modulosRestringidos).map(norm);
 if(blocked.includes(norm(moduleKey)))return false;
 const countries=unique(member.countries||member.paises).map(x=>text(x,8).toUpperCase());
 const country=text(row&&(row.pais||row.country),8).toUpperCase();
 if(!['GT','CO'].includes(country)||!countries.includes(country))return false;
 const matrix=authz.accessConfig&&authz.accessConfig.rolePermissions||{};
 const roleKey=Object.keys(matrix).find(k=>norm(k)===norm(authz.actor.activeRole));
 const roleMatrix=roleKey===undefined?{}:matrix[roleKey]||{};
 const moduleKeyActual=Object.keys(roleMatrix).find(k=>norm(k)===norm(moduleKey));
 const granted=moduleKeyActual===undefined?{}:roleMatrix[moduleKeyActual]||{};
 return granted.ver!==false&&granted.editar!==false;
}
function canonicalizeCollaborationPayload(before,payload,actor){
 const prior=[].concat(before&&before.comentarios||[]),next=[].concat(payload&&payload.comentarios||[]);
 if(next.length<=prior.length)return payload;
 const last=next[next.length-1]||{},direction=text(last.direction,40),eventId=text(last.eventId,180),seen=new Set(prior.map(x=>text(x&&x.eventId,180)).filter(Boolean));
 if(!eventId||!['advisor','operations'].includes(direction)||seen.has(eventId))return payload;
 const serverTs=new Date().toISOString(),actorName=text(actor&&actor.name||actor&&actor.email||actor&&actor.uid||'Usuario',220);
 const comment=Object.assign({},last,{ts:serverTs,user:actorName,actorName,actorUid:text(actor&&actor.uid,180),sequence:prior.length+1});
 const out=Object.assign({},payload,{comentarios:prior.concat([comment])});
 const priorBits=[].concat(before&&before.bitacora||[]),nextBits=[].concat(payload&&payload.bitacora||[]);
 if(nextBits.length>priorBits.length){
  const bit=Object.assign({},nextBits[nextBits.length-1]||{},{ts:serverTs,user:actorName,actorName,actorUid:text(actor&&actor.uid,180),sequence:priorBits.length+1});
  out.bitacora=priorBits.concat([bit]);
 }
 return out;
}
function humanActorName(value){
 const v=text(value,220);
 if(!v||v.includes('@')||/^(?:admin|admintenant|superadmin|direccion|operativo|asesor|comercial|unknown|undefined|uid[:_-].*)$/i.test(norm(v)))
   return '';
 return v;
}
async function authorize(request,operation){
 if(!request.auth||!request.auth.uid)throw new HttpsError('unauthenticated','Se requiere sesión activa.');
 const tenantId=id(request.data&&request.data.tenantId,'tenantId');
 const [snap,accessSnap]=await Promise.all([memberRef(tenantId,request.auth.uid).get(),accessRef(tenantId).get()]);
 const member=snap.exists?snap.data():null,accessConfig=accessSnap.exists?accessSnap.data()||{}:{};
 if(!active(member)||text(member.tenantId,180)!==tenantId)
   throw new HttpsError('permission-denied','Membresía inactiva o fuera del tenant.');
 let roleState;
 try{roleState=resolveProductActiveRole(member,request.data&&request.data.activeRole);}
 catch(error){throw new HttpsError('permission-denied',error&&error.code==='PRODUCT_ASSIGNED_ROLES_MISSING'?'La membresía no tiene roles asignados.':'El rol activo no está asignado.');}
 if(operation==='hide_management_card'&&!ADMIN_ROLES.has(roleState.activeRole))
   throw new HttpsError('permission-denied','OPS_BOARD_HIDE_REQUIRES_OPERATIONS_ROLE');
 const pr=permissions(member),can=ADMIN_ROLES.has(roleState.activeRole)||pr.some(p=>MANAGE_PERMISSIONS.has(p));
 const selfService=SELF_SERVICE_ROLES.has(roleState.activeRole)&&['create_management','portal_request'].includes(operation);
 if(!can&&!selfService&&!['update_business','transition_business','update_management','resolve_management'].includes(operation))
   throw new HttpsError('permission-denied','No tiene permiso para administrar este flujo.');
 const advisorId=text(member.advisorId||member.asesorId,180);
 let actorName=humanActorName(member.nombre)||humanActorName(member.displayName)||humanActorName(member.name);
 if(!actorName&&advisorId){
   // Canonical advisor roster is the approved person display owner; never
   // publish a membership email or UID as the author of a collaboration.
   const advisorSnap=await dataRef(tenantId,'asesores',advisorId).get();
   if(advisorSnap.exists){
     const row=advisorSnap.data()||{};
     if((!row.tenantId||row.tenantId===tenantId)&&(!row.id||row.id===advisorId))
       actorName=humanActorName(row.nombre)||humanActorName(row.displayName)||humanActorName(row.name);
   }
 }
 if(!actorName)actorName=humanActorName(request.auth.token&&request.auth.token.name)||'Usuario del equipo';
 return{tenantId,member,accessConfig,actor:{uid:request.auth.uid,
   email:text(member.email||request.auth.token&&request.auth.token.email,320),
   name:actorName,advisorId,activeRole:roleState.activeRole,roles:roleState.assignedRoles}};
}
function workflowConfig(raw){raw=raw||{};const stages={};const source=raw.stages&&typeof raw.stages==='object'?raw.stages:DEFAULT_STAGES;Object.entries(source).forEach(([key,s])=>{const k=norm(key);stages[k]={leads:s.leads!==false,ops:s.ops===true,opsList:text(s.opsList||s.listaOps,100),terminal:s.terminal===true,next:unique(s.next||s.siguientes||[]).map(norm)};});const cadenceSteps=Array.isArray(raw.cadenceSteps)&&raw.cadenceSteps.length?raw.cadenceSteps:DEFAULT_CADENCE_STEPS;return{version:text(raw.version||VERSION,120),stages,notificationChannels:unique(raw.notificationChannels||['portal','in_app']),portalResponseEnabled:raw.portalResponseEnabled!==false,cadenceEnabled:raw.cadenceEnabled!==false,cadenceStart:'creation',cadenceSteps};}
async function config(t){const s=await configRef(t).get();return workflowConfig(s.exists?s.data():{});}
function copyAllowed(target,input,fields){fields.forEach(k=>{if(input&&input[k]!==undefined)target[k]=stable(input[k]);});return target;}
function copyWorkflowManagementFields(target,input,before){
  const wt=text((before&&before.workflowType)||(input&&input.workflowType),80);
  if(wt==='issuance_request')copyAllowed(target,input,ISSUANCE_MANAGEMENT_FIELDS);
  if(['renewal_proposals','renewal_accepted'].includes(wt))copyAllowed(target,input,RENEWAL_MANAGEMENT_FIELDS);
  if(wt==='endorsement_request')copyAllowed(target,input,ENDORSEMENT_MUTABLE_FIELDS);
  return target;
}
function sanitizeBusiness(input,actor,capability){const out={id:id(input.id||`neg_${Date.now().toString(36)}`,'businessId'),nombre:text(input.nombre||input.name,220),tipo:text(input.tipo||input.type,80),email:text(input.email||input.correo,320),telefono:text(input.telefono||input.phone,100),etapa:norm(input.etapa||input.stage||'nuevo'),asesorId:capability===INGRESS_CAPABILITY?'':id(input.asesorId||input.advisorId||actor.advisorId,'advisorId'),clienteId:text(input.clienteId||input.clientId,180),pais:text(input.pais||input.country,8).toUpperCase(),moneda:text(input.moneda||input.currency,8).toUpperCase(),canal:text(input.canal||input.channel,100),piezaOrigen:text(input.piezaOrigen,120),producto:text(input.producto||input.product,180),ramo:text(input.ramo||input.line,140),aseguradoraId:text(input.aseguradoraId||input.insurerId,180),primaEst:Number(input.primaEst||input.estimatedPremium||0),prioridad:text(input.prioridad||input.priority||'Media',40),origen:text(input.origen||input.origin||'Plataforma',100),archivado:false};copyAllowed(out,input,BUSINESS_CREATE_EXTRA_FIELDS);return out;}
function canonicalizeCreationAudit(business,actor){
 const name=humanActorName(actor&&actor.name)||'Usuario del equipo';
 business.bitacora=[{ts:new Date().toISOString(),user:name,actorUid:text(actor&&actor.uid,180),actorName:name,campo:'Creación',de:'',a:'Ingreso ('+(norm(business.origen)==='ops'?'Ops':'Leads')+')',origen:'manual'}];
 return business;
}
function sanitizeManagement(input,actor){const out={id:id(input.id||`ges_${Date.now().toString(36)}`,'managementId'),lista:text(input.lista||input.opsList||'Gestiones Admin',120),tipo:text(input.tipo||input.type||'Gestión',180),titulo:text(input.titulo||input.title||input.tipo||'Gestión',240),clienteId:text(input.clienteId||input.clientId,180),polizaId:text(input.polizaId||input.policyId,180),negocioId:text(input.negocioId||input.businessId,180),asesorId:id(input.asesorId||input.advisorId||actor.advisorId,'advisorId'),aseguradoraId:text(input.aseguradoraId||input.insurerId,180),ramo:text(input.ramo||input.line,140),pais:text(input.pais||input.country,8).toUpperCase(),moneda:text(input.moneda||input.currency,8).toUpperCase(),producto:text(input.producto||input.product,180),estado:text(input.estado||input.status||'Pendiente',80),prioridad:text(input.prioridad||input.priority||'Media',40),origen:text(input.origen||input.origin||'Plataforma',100),nota:text(input.nota||input.note,3000),archivado:false};copyAllowed(out,input,MANAGEMENT_CREATE_EXTRA_FIELDS);const wt=text(input.workflowType,80);if(wt==='issuance_request')copyAllowed(out,input,ISSUANCE_MANAGEMENT_FIELDS);if(wt==='renewal_proposals'||wt==='renewal_accepted')copyAllowed(out,input,RENEWAL_MANAGEMENT_FIELDS);if(wt==='endorsement_request')copyAllowed(out,input,ENDORSEMENT_CREATE_FIELDS);return out;}
async function enrichManagementContext(tenantId,row){if(!row)return row;let policy=null,client=null;if(row.polizaId){const s=await dataRef(tenantId,'polizas',row.polizaId).get();policy=s.exists?s.data():null;}if(!row.clienteId&&policy&&policy.clienteId)row.clienteId=text(policy.clienteId,180);if(row.clienteId){const s=await dataRef(tenantId,'clientes',row.clienteId).get();client=s.exists?s.data():null;}row.pais=text(row.pais||(policy&&policy.pais)||(client&&client.pais),8).toUpperCase();row.moneda=text(row.moneda||(policy&&policy.moneda)||(client&&client.moneda),8).toUpperCase();row.ramo=text(row.ramo||(policy&&policy.ramo),140);row.producto=text(row.producto||(policy&&(policy.producto||policy.subramo)),180);return row;}
function requestId(t,op,entity,payload,supplied){const explicit=text(supplied,180);return explicit?id(explicit,'requestId'):`wf_${sha(JSON.stringify(stable({t,op,entity,payload}))).slice(0,28)}`;}
function reason(data){const out=text(data.reason||data.motivo,600);if(!out)throw new HttpsError('invalid-argument','El motivo es obligatorio.');return out;}
function clientIdentity(row){const email=text(row&&row.email,320).toLowerCase(),phone=text(row&&row.telefono,80).replace(/\D/g,'');return{email,phone,key:email?'email:'+email:phone?'phone:'+phone:''};}
function deterministicClientId(tenantId,businessId,identityKey){return`cli_${sha(`${tenantId}|client|${identityKey||('business:'+businessId)}`).slice(0,24)}`;}
function deterministicPolicyId(tenantId,businessId){return`pol_${sha(`${tenantId}|business-policy|${businessId}`).slice(0,24)}`;}
function deterministicVehicleId(tenantId,businessId,plate){return`veh_${sha(`${tenantId}|business-vehicle|${norm(plate)||businessId}`).slice(0,24)}`;}
function deterministicActivityId(tenantId,businessId){return`act_${sha(`${tenantId}|business-issued|${businessId}`).slice(0,24)}`;}
function validDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(text(value,40));}
// A policy-linked applied endorsement must remain durable and historically
// visible. A separate Ops-only command may hide its *card*, never delete its
// audit trail or mutate the insured contract. No special case by tenant/QA ID.
function protectedEndorsementLink(before,policy,entityId){
 if(!before||before.workflowType!=='endorsement_request'||!policy)return false;
 return text(before.endorsementStage,80)==='APLICADO'||
   !!text(before.policyUpdatedId,180)||text(policy.ultimoEndosoId,180)===entityId||
   [].concat(policy.historial||[]).some(row=>row&&text(row.gestionId,180)===entityId);
}

async function validateEndorsementMutation(tx,{tenantId,authz,operation,entityId,payload,before,after,previewOnly}){
  if(after.workflowType!=='endorsement_request')return;
  const verifiedClose=operation==='resolve_management'&&after.resolution&&after.resolution.kind==='endorsement';
  if(!verifiedClose&&!['create_management','update_management','assign_management','archive_management'].includes(operation))
    throw new HttpsError('failed-precondition','ENDOSO_WORKFLOW_OWNER_REQUIRED: usa el ciclo de aprobación del endoso.');
  if(!text(after.polizaId,180)||!text(after.clienteId,180)||!text(after.endorsementType,100)||!text(after.endorsementKey,400))
    throw new HttpsError('failed-precondition','ENDOSO_POLICY_LINK_REQUIRED');
  if(!/^[a-z][a-z0-9_]{1,99}$/.test(text(after.endorsementType,100)))
    throw new HttpsError('invalid-argument','ENDOSO_TYPE_INVALID');
  if(after.endorsementKey!==`${tenantId}|${after.polizaId}|${after.endorsementType}`)
    throw new HttpsError('failed-precondition','ENDOSO_REQUEST_KEY_MISMATCH');
  const ps=await tx.get(dataRef(tenantId,'polizas',id(after.polizaId,'policyId'))),policy=ps.exists?ps.data()||{}:null;
  if(!policy||policy.tenantId&&policy.tenantId!==tenantId||
    text(policy.clienteId,180)!==text(after.clienteId,180)||
    text(policy.asesorId,180)!==text(after.asesorId,180))
    throw new HttpsError('permission-denied','ENDOSO_CANONICAL_POLICY_SCOPE_MISMATCH');
  const countries=unique(authz.member.countries||authz.member.paises||[]).map(x=>text(x,8).toUpperCase());
  if(!['GT','CO'].includes(text(policy.pais,8).toUpperCase())||
    text(policy.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()||
    (countries.length&&!countries.includes(text(policy.pais,8).toUpperCase())))
    throw new HttpsError('permission-denied','ENDOSO_COUNTRY_SCOPE_MISMATCH');
  if(previewOnly&&(!/^b4003qa_[A-Za-z0-9._:-]+$/.test(after.polizaId)||policy.__syntheticQa!==true))
    throw new HttpsError('permission-denied','ENDOSO_PREVIEW_SYNTHETIC_POLICY_ONLY');
  if(operation==='archive_management'){
    const audited=payload.deleted===true&&payload.eliminado===true&&text(payload.deleteReason,600).length>=5;
    if(!before||!ADMIN_ROLES.has(authz.actor.activeRole)||!audited)
      throw new HttpsError('permission-denied','ENDOSO_ARCHIVE_REQUIRES_AUDITED_OPERATIONS_DELETE');
    if(!['SOLICITADO','EN_REVISION'].includes(text(before.endorsementStage,80))||
       text(before.policyUpdatedId,180)||text(policy.ultimoEndosoId,180)===entityId||
       [].concat(policy.historial||[]).some(row=>row&&text(row.gestionId,180)===entityId))
      throw new HttpsError('failed-precondition','ENDOSO_APPLIED_OR_REFERENCED_ARCHIVE_FORBIDDEN');
    return; // Audit fields and soft-hide are committed by archive_management below.
  }
  if(!before){
    if(operation!=='create_management'||after.endorsementStage!=='SOLICITADO'||
      !after.propuestaCambios||typeof after.propuestaCambios!=='object'||
      JSON.stringify(after.propuestaCambios).length>12000)
      throw new HttpsError('failed-precondition','ENDOSO_REQUEST_CONTRACT_INVALID');
    return;
  }
  if(payload.propuestaCambios!==undefined&&digest(payload.propuestaCambios)!==digest(before.propuestaCambios))
    throw new HttpsError('failed-precondition','ENDOSO_APPROVED_PROPOSAL_IMMUTABLE');
  if(text(after.endorsementStage)!==text(before.endorsementStage)){
    if(!ADMIN_ROLES.has(authz.actor.activeRole))
      throw new HttpsError('permission-denied','ENDOSO_APPROVAL_REQUIRES_OPERATIONS_ROLE');
    if(after.endorsementStage==='APROBADO_PENDIENTE_APLICACION'&&
      ['SOLICITADO','EN_REVISION'].includes(before.endorsementStage)){
      if(!text(after.referenciaAseguradora)||!text(after.documentRef)||!validDate(after.fechaEfectiva))
        throw new HttpsError('failed-precondition','ENDOSO_APPROVAL_REFERENCE_DOCUMENT_DATE_REQUIRED');
      after.aprobadoAt=new Date().toISOString();
      after.aprobadoPor={uid:authz.actor.uid,nombre:authz.actor.name,rolActivo:authz.actor.activeRole};
    }else if(after.endorsementStage==='APLICADO'&&before.endorsementStage==='APROBADO_PENDIENTE_APLICACION'){
      if(text(policy.ultimoEndosoId)!==entityId||
        ![].concat(policy.historial||[]).some(x=>x&&text(x.gestionId)===entityId))
        throw new HttpsError('failed-precondition','ENDOSO_POLICY_DURABLE_APPLICATION_REQUIRED');
      after.policyUpdatedId=after.polizaId;
    }else throw new HttpsError('failed-precondition','ENDOSO_STAGE_TRANSITION_INVALID');
  }
  if(after.endorsementStage!=='APLICADO'&&norm(after.estado)==='resuelta')
    throw new HttpsError('failed-precondition','ENDOSO_CANNOT_RESOLVE_BEFORE_APPLICATION');
}

// Ops closes the existing management only after its outcome is proven. The
// policy writer remains the sole owner of policy/receipt/vehicle mutations.
// In particular a policy commit followed by a failed Ops close is resumed by
// verifying its durable links here, never by replaying the policy operation.
function managementResolutionKind(row){
  return ({issuance_request:'issuance',renewal_proposals:'renewal',renewal_accepted:'renewal',
    endorsement_request:'endorsement',cancellation_request:'cancellation'})[text(row&&row.workflowType,80)]||'';
}
async function verifyManagementResolution(tx,{authz,entityId,before,after,payload,rid,previewOnly}){
  if(norm(after.estado)!=='resuelta'||before&&norm(before.estado)==='resuelta')return null;
  assertRecordCountryScope(authz.member,before,after);
  const request=payload.resolutionRequest&&typeof payload.resolutionRequest==='object'?payload.resolutionRequest:{};
  const ownedKind=managementResolutionKind(before)||managementResolutionKind(after);
  const terminalIssuance=ownedKind==='issuance'&&['CANCELADA','RECHAZADA'].includes(text(after.emissionStage,80));
  const kind=text(request.kind,40)||(terminalIssuance?'issuance_terminal':ownedKind)||'administrative';
  if(!['administrative','claim_followup','issuance_terminal','issuance','renewal','endorsement','cancellation'].includes(kind)||
     ownedKind&&kind!==ownedKind&&!(terminalIssuance&&kind==='issuance_terminal'))
    throw new HttpsError('failed-precondition','OPS_RESOLUTION_WORKFLOW_RESULT_MISMATCH');
  if(before&&ownedKind&&managementResolutionKind(after)!==ownedKind)
    throw new HttpsError('failed-precondition','OPS_RESOLUTION_WORKFLOW_OWNER_IMMUTABLE');
  const clientId=text((before&&before.clienteId)||after.clienteId,180);
  const sourcePolicyId=text((before&&(before.sourcePolicyId||before.polizaId))||after.sourcePolicyId||after.polizaId,180);
  if(before&&(text(after.clienteId,180)!==text(before.clienteId,180)||
      text(after.polizaId,180)!==text(before.polizaId,180)))
    throw new HttpsError('failed-precondition','OPS_RESOLUTION_CONTEXT_IMMUTABLE');
  const read=async(collection,recordId)=>{
    if(!recordId)return null;
    const s=await tx.get(dataRef(authz.tenantId,collection,id(recordId,collection+'Id')));
    const row=s.exists?s.data()||{}:null;
    if(!row||row.tenantId&&row.tenantId!==authz.tenantId||row.deleted===true||row.eliminado===true)
      throw new HttpsError('failed-precondition','OPS_RESOLUTION_CANONICAL_RECORD_REQUIRED');
    return row;
  };
  const client=await read('clientes',clientId);
  if(client&&text(client.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase())
    throw new HttpsError('permission-denied','OPS_RESOLUTION_CLIENT_COUNTRY_MISMATCH');
  let policyId='',operationManagementId='',policy=null,documentRef='',claimId='',claimState='';
  const policyMutationClaimed=!['administrative','claim_followup','issuance_terminal'].includes(kind);
  if(kind==='issuance_terminal'){
    if(!terminalIssuance||!before||!['PROPUESTA_ACEPTADA','PENDIENTE_DOCUMENTOS','PENDIENTE_INSPECCION','PENDIENTE_EMISION'].includes(before.emissionStage)||
       !ADMIN_ROLES.has(authz.actor.activeRole)||text(before.policyCreatedId)||text(after.policyCreatedId))
      throw new HttpsError('failed-precondition','OPS_RESOLUTION_ISSUANCE_TERMINAL_OWNER_REQUIRED');
    const linked=await tx.get(dataRef(authz.tenantId,'polizas','_').parent.where('solicitudEmisionId','==',entityId).limit(1));
    if(linked.docs.length)throw new HttpsError('failed-precondition','OPS_RESOLUTION_ISSUANCE_ALREADY_APPLIED');
    operationManagementId=entityId;
  }
  if(kind==='claim_followup'){
    claimId=text(before&&before.reclamoId,180);const claim=await read('reclamos',claimId);
    if(!claim||text(claim.clienteId,180)!==clientId||text(claim.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()||
       text(claim.polizaId,180)!==text(after.polizaId,180)||!['pagado','rechazado'].includes(norm(claim.estado))||
       !text(claim.motivoEstadoFinal,1000))
      throw new HttpsError('failed-precondition','OPS_RESOLUTION_FINAL_CLAIM_READBACK_REQUIRED');
    claimState=text(claim.estado,80);
  }
  if(policyMutationClaimed){
    if(!ADMIN_ROLES.has(authz.actor.activeRole))throw new HttpsError('permission-denied','OPS_RESOLUTION_POLICY_ROLE_REQUIRED');
    if(!clientId)throw new HttpsError('failed-precondition','OPS_RESOLUTION_CLIENT_REQUIRED');
    policyId=text(request.policyId||(kind==='issuance'?after.policyCreatedId:kind==='renewal'?
      after.directRenewalPolicyId||after.nuevaPolizaId:after.polizaId),180);
    if(!policyId)throw new HttpsError('failed-precondition','OPS_RESOLUTION_POLICY_REQUIRED');
    policy=await read('polizas',policyId);
    if(text(policy.clienteId,180)!==clientId||text(policy.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()||
       !advisorAllowed(authz.member,policy.asesorId,'ops',authz.actor.activeRole,authz.accessConfig))
      throw new HttpsError('permission-denied','OPS_RESOLUTION_POLICY_SCOPE_MISMATCH');
    if(previewOnly&&(policy.__syntheticQa!==true||!/^b4003qa_[A-Za-z0-9._:-]+$/.test(policyId)))
      throw new HttpsError('permission-denied','OPS_RESOLUTION_PREVIEW_SYNTHETIC_POLICY_ONLY');
    operationManagementId=text(request.operationManagementId||(ownedKind?entityId:''),180);
    if(ownedKind&&operationManagementId&&operationManagementId!==entityId)
      throw new HttpsError('failed-precondition','OPS_RESOLUTION_SAME_MANAGEMENT_REQUIRED');
    let owner=operationManagementId===entityId?after:await read('gestiones',operationManagementId);
    if(kind!=='cancellation'&&(!owner||managementResolutionKind(owner)!==kind||
       text(owner.clienteId,180)!==clientId||text(owner.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()||
       operationManagementId!==entityId&&norm(owner.estado)!=='resuelta'))
      throw new HttpsError('failed-precondition','OPS_RESOLUTION_OPERATION_MANAGEMENT_REQUIRED');
    if(owner&&sourcePolicyId&&kind!=='issuance'&&text(owner.sourcePolicyId||owner.polizaId,180)!==sourcePolicyId)
      throw new HttpsError('failed-precondition','OPS_RESOLUTION_SOURCE_POLICY_MISMATCH');
    documentRef=text(policy.documentRef,1000);
    if(kind==='issuance'){
      if(text(policy.solicitudEmisionId,180)!==operationManagementId||!text(policy.numero,180)||!documentRef)
        throw new HttpsError('failed-precondition','OPS_RESOLUTION_ISSUANCE_LINK_REQUIRED');
      if(text(owner.sourcePolicyId,180)){
        const origin=await read('polizas',text(owner.sourcePolicyId,180));
        if(text(origin.clienteId,180)!==clientId||text(origin.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()||
           text(origin.renovadaPor,180)!==policyId||text(policy.renuevaDe,180)!==text(owner.sourcePolicyId,180))
          throw new HttpsError('failed-precondition','OPS_RESOLUTION_RENEWAL_LINK_REQUIRED');
      }
      if(ownedKind){after.policyCreatedId=policyId;after.policyNumber=text(policy.numero,180);after.emissionStage='EMITIDA';after.documentRef=documentRef;}
    }else if(kind==='renewal'){
      const originId=text(owner.sourcePolicyId||owner.polizaId,180),origin=await read('polizas',originId);
      let linked=text(policy.gestionRenovacionId,180)===operationManagementId;
      if(!linked&&text(policy.solicitudEmisionId,180)){
        const issuance=await read('gestiones',text(policy.solicitudEmisionId,180));
        linked=issuance.workflowType==='issuance_request'&&text(issuance.renewalManagementId,180)===operationManagementId&&
          text(issuance.clienteId,180)===clientId&&text(issuance.sourcePolicyId,180)===originId;
      }
      if(!origin||text(origin.clienteId,180)!==clientId||text(origin.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()||text(origin.renovadaPor,180)!==policyId||
         text(policy.renuevaDe,180)!==originId||!linked||!text(policy.numero,180)||!documentRef)
        throw new HttpsError('failed-precondition','OPS_RESOLUTION_RENEWAL_LINK_REQUIRED');
      if(ownedKind){after.nuevaPolizaId=policyId;if(text(policy.gestionRenovacionId,180)===entityId)after.directRenewalPolicyId=policyId;}
    }else if(kind==='endorsement'){
      if(policyId!==text(owner.polizaId,180)||text(policy.ultimoEndosoId,180)!==operationManagementId||
         ![].concat(policy.historial||[]).some(x=>x&&text(x.gestionId,180)===operationManagementId)||
         !text(owner.documentRef)||!text(owner.referenciaAseguradora)||!validDate(owner.fechaEfectiva))
        throw new HttpsError('failed-precondition','OPS_RESOLUTION_ENDORSEMENT_PROOF_REQUIRED');
      documentRef=text(owner.documentRef,1000);
      if(ownedKind){after.endorsementStage='APLICADO';after.policyUpdatedId=policyId;}
    }else if(kind==='cancellation'){
      if(policyId!==sourcePolicyId||norm(policy.estado)!=='cancelada'||!validDate(policy.fechaCancelacion)||
         !text(policy.motivoCancelacion)||!text(policy.cancelacionDocumentoRef)||!text(policy.referenciaCancelacion))
        throw new HttpsError('failed-precondition','OPS_RESOLUTION_CANCELLATION_PROOF_REQUIRED');
      documentRef=text(policy.cancelacionDocumentoRef,1000);
    }
  }
  const outcome=text(payload.resultado||after.resultado,3000)||
    (policyMutationClaimed?'Operación confirmada: '+({issuance:'emisión',renewal:'renovación',endorsement:'endoso',cancellation:'cancelación'})[kind]+' · póliza '+text(policy.numero,180):'');
  if(outcome.length<5)throw new HttpsError('failed-precondition','OPS_RESOLUTION_RESULT_REQUIRED');
  const resolution={version:1,kind,policyId,sourcePolicyId,operationManagementId,documentRef,claimId,claimState,
    policyMutationClaimed,verified:true,requestId:rid,
    actorUid:authz.actor.uid,actorName:authz.actor.name,actorRole:authz.actor.activeRole,
    verifiedAt:new Date().toISOString(),activityId:(previewOnly?'b4003qa_act_res_':'act_res_')+sha(authz.tenantId+'|'+rid).slice(0,24)};
  after.resultado=outcome;after.resolution=resolution;after.resolvedAt=now();after.proximaAccion='Cerrada';
  after.bitacora=[].concat(after.bitacora||[],[{ts:resolution.verifiedAt,user:authz.actor.name,actorUid:authz.actor.uid,
    actorName:authz.actor.name,campo:'Resolución',de:text(before&&before.estado),a:outcome,origen:'canonical_ops',requestId:rid,
    resolutionKind:kind,policyId,operationManagementId}]);
  return resolution;
}

async function execute(request,previewOnly=false,ingressContext=null){const d=request.data||{},operation=norm(d.operation);if(!OPERATIONS.has(operation))throw new HttpsError('invalid-argument','Operación no soportada.');const authz=ingressContext?ingressContext.authz:await authorize(request,operation),cfg=await config(authz.tenantId),motivo=reason(d);let payload=d.payload&&typeof d.payload==='object'?d.payload:{};const isBusiness=operation.includes('business'),entityType=isBusiness?'negocios':'gestiones';let entityId=text(d.entityId||payload.id,180),prepared=null;
// The Preview endpoint shares the Firebase tenant but must never create a
// business-looking record, link a real client/policy, or emit a real policy.
// In LIVE this entire guard is inactive: signed operators retain normal CRUD.
if(previewOnly){
 if(authz.tenantId!=='alianzas-soluciones'||!/^b4003qa_[A-Za-z0-9._:-]+$/.test(entityId)||
    (payload.id&&text(payload.id,180)!==entityId))
   throw new HttpsError('permission-denied','PREVIEW_SYNTHETIC_ENTITY_ID_REQUIRED');
 if(['clienteId','polizaId','vehiculoId','negocioId','clientId','policyId','businessId','sourcePolicyId'].some(k=>text(payload[k],180)))
   throw new HttpsError('permission-denied','PREVIEW_REAL_RELATION_DENIED');
 if(operation==='transition_business'&&norm(payload.to||payload.etapa||payload.stage)==='emitido')
   throw new HttpsError('permission-denied','PREVIEW_POLICY_EMISSION_DENIED');
}
const metaQaId='b4003qa_meta_tr_v27_20261025_01';
if(entityId===metaQaId||text(payload.id,180)===metaQaId){
 if(previewOnly!==true||authz.tenantId!=='alianzas-soluciones'||entityId!==metaQaId||(payload.id&&text(payload.id,180)!==metaQaId))throw new HttpsError('permission-denied','META_TR_QA_PREVIEW_ONLY: ID y tenant deben coincidir en la función Preview.');
 if(operation==='create_business'&&(text(payload.piezaOrigen,120)!=='F02-V27-QA'||text(payload.canal,100)!=='Facebook'||text(payload.origen,100)!=='Leads'||norm(payload.etapa)!=='nuevo'||text(payload.pais,8).toUpperCase()!=='GT'||text(payload.email||payload.correo,320)||text(payload.telefono||payload.phone,100)))throw new HttpsError('permission-denied','META_TR_QA_PREVIEW_ONLY: se requiere el caso sintético exacto sin datos reales.');
}
if(operation==='create_business')prepared=canonicalizeCreationAudit(sanitizeBusiness(payload,authz.actor,ingressContext&&ingressContext.capability),authz.actor);if(operation==='create_management'||operation==='portal_request')prepared=sanitizeManagement(payload,authz.actor);if(prepared&&entityType==='gestiones')prepared=await enrichManagementContext(authz.tenantId,prepared);if(prepared&&ingressContext){prepared.ingressProvenance=ingressContext.provenance;prepared.assignmentState='pending_operations';prepared.__syntheticQa=previewOnly===true;prepared.bitacora[0].origen='make_ad_ingress';}
if(prepared)entityId=prepared.id;entityId=id(entityId,isBusiness?'businessId':'managementId');const entity=dataRef(authz.tenantId,entityType,entityId);if(previewOnly===true&&!['create_management','create_business','portal_request'].includes(operation)){const ps=await entity.get(),pr=ps.exists?ps.data():null;if(!pr||pr.previewWrite!==true)throw new HttpsError('permission-denied','PREVIEW_TEST_RECORD_ONLY: en Preview solo se modifican gestiones/negocios creados durante la prueba.');}const rid=requestId(authz.tenantId,operation,entityId,payload,d.requestId),req=requestRef(authz.tenantId,rid,previewOnly),eventId=`evt_${sha(`${authz.tenantId}|${rid}`).slice(0,28)}`;
const ingressSupport=ingressContext?require('./product-lead-ingress-owner-support'):null;
const committed=await db.runTransaction(async tx=>{
const ingressFresh=ingressContext?await ingressSupport.fresh(tx,{db,dataRef,ctx:ingressContext}):null;
const priorReq=await tx.get(req);
if(priorReq.exists&&priorReq.data().status==='committed'){
 if(ingressContext){const current=await tx.get(entity);return ingressSupport.replayExisting(priorReq.data(),current.exists?current.data():null,ingressFresh,ingressContext);}
 return Object.assign({reused:true},priorReq.data().result||{});
}
const snap=await tx.get(entity),before=snap.exists?snap.data():null;
if(prepared&&before){
 if(ingressContext){
  const result={ok:true,operation,entityType,entityId,requestId:rid,eventId,previewWrite:previewOnly===true,
   storageMode:'productCanonicalDataV1',writePath:'tenants/{tenant}/data/{collection}/items',
   ingressIdentityKey:ingressContext.identityKey,ingressMessageKey:ingressContext.messageKey};
  return ingressSupport.attachMessage(tx,{db,ctx:ingressContext,before,freshState:ingressFresh,req,
   event:eventRef(authz.tenantId,eventId,previewOnly),result,now});
 }
 throw new HttpsError('already-exists','El registro ya existe.');
}
if(ingressContext&&ingressFresh.message)throw new HttpsError('failed-precondition','INGRESS_MESSAGE_WITHOUT_CANONICAL_LEAD');if(!prepared&&!before)throw new HttpsError('not-found','El registro no existe.');let after=prepared?Object.assign({},prepared):Object.assign({},before);if(operation==='update_business'||operation==='update_management')payload=canonicalizeCollaborationPayload(before,payload,authz.actor);const authorizationDomain=workflowAuthorizationDomain(authz,operation,entityType,before,payload,cfg);assertRecordCountryScope(authz.member,before,after);
if(!workflowRoleModuleAllowed(authz,authorizationDomain,after))throw new HttpsError('permission-denied','El rol activo no puede escribir en este módulo o país.');
if(!advisorAllowed(authz.member,after.asesorId||payload.asesorId||payload.advisorId,authorizationDomain,authz.actor.activeRole,authz.accessConfig))throw new HttpsError('permission-denied','El asesor está fuera de su alcance activo.');
if(prepared&&entityType==='gestiones'&&text(after.reclamoId,180)){
  // Claims are created by the portal writer. Bind the existing claim to Ops
  // only after its tenant, client, country and policy identity agree.
  const claimId=id(after.reclamoId,'reclamoId');
  const cs=await tx.get(dataRef(authz.tenantId,'reclamos',claimId));
  const claim=cs.exists?cs.data()||{}:null;
  if(!claim||(claim.tenantId&&claim.tenantId!==authz.tenantId)||
     text(claim.clienteId,180)!==text(after.clienteId,180)||
     (text(claim.pais,8)&&text(claim.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase()))
    throw new HttpsError('failed-precondition','PORTAL_CLAIM_CLIENT_SCOPE_MISMATCH');
  const policyId=text(claim.polizaId,180);
  if(policyId){
    if(after.polizaId&&text(after.polizaId,180)!==policyId)
      throw new HttpsError('failed-precondition','PORTAL_CLAIM_POLICY_RELATION_MISMATCH');
    const ps=await tx.get(dataRef(authz.tenantId,'polizas',id(policyId,'policyId')));
    const insured=ps.exists?ps.data()||{}:null;
    if(!insured||(insured.tenantId&&insured.tenantId!==authz.tenantId)||
       text(insured.clienteId,180)!==text(after.clienteId,180)||
       text(insured.pais,8).toUpperCase()!==text(after.pais,8).toUpperCase())
      throw new HttpsError('failed-precondition','PORTAL_CLAIM_POLICY_CLIENT_COUNTRY_MISMATCH');
    after.polizaId=policyId;
  }
}
if(operation==='create_business'){
  const stage=cfg.stages[after.etapa];
  if(!stage||stage.leads!==true)throw new HttpsError('failed-precondition','BUSINESS_ENTRY_STAGE_NOT_CONFIGURED');
  after.opsVisible=stage.ops===true;after.opsList=stage.opsList||'';
  if(after.clienteId){
    // A customer from Cliente 360 is a canonical identity, not a new lead
    // identity to be silently created when this business is later issued.
    const cs=await tx.get(dataRef(authz.tenantId,'clientes',id(after.clienteId,'clientId'))),cli=cs.exists?cs.data()||{}:null;
    if(!cli||cli.archivado===true||cli.eliminado===true||cli.tenantId&&cli.tenantId!==authz.tenantId||
       text(cli.pais,8).toUpperCase()&&text(cli.pais,8).toUpperCase()!==after.pais)
      throw new HttpsError('failed-precondition','BUSINESS_EXISTING_CLIENT_SCOPE_MISMATCH');
  }
  const delay=Number(after.cadenciaRetrasoDias||0);
  if(!Number.isInteger(delay)||delay<0||delay>30)throw new HttpsError('invalid-argument','CADENCE_DELAY_OUT_OF_RANGE');
  after.cadenciaRetrasoDias=delay;
  after.cadenciaActiva=previewOnly!==true&&cfg.cadenceEnabled&&payload.cadenciaActiva!==false;
  after.cadenciaPaso=1;
  after.cadenciaInicio=localDate();
  after.cadencia=(cfg.cadenceSteps||DEFAULT_CADENCE_STEPS).map(s=>`Día ${s.day} · ${s.label}`);
  after.proximoToque=after.cadenciaActiva?plusDays(after.cadenciaInicio,delay+Number(cfg.cadenceSteps[0].day)):'';
}
if(entityType==='gestiones'&&after.workflowType==='endorsement_request'&&prepared)
  await validateEndorsementMutation(tx,{tenantId:authz.tenantId,authz,operation,entityId,payload,before,after,previewOnly});
if(operation==='transition_business'){const from=norm(before.etapa),to=norm(payload.to||payload.etapa||payload.stage),stage=cfg.stages[from];if(!cfg.stages[to])throw new HttpsError('failed-precondition','La etapa destino no está configurada.');if(!stage||!stage.next.includes(to))throw new HttpsError('failed-precondition','Transición no permitida.');copyAllowed(after,payload,BUSINESS_MUTABLE_FIELDS.filter(k=>!['etapa','archivado'].includes(k)));after.etapa=to;after.prob=Number(payload.prob!=null?payload.prob:after.prob||0);after.opsVisible=cfg.stages[to].ops===true;after.opsList=cfg.stages[to].opsList||'';
if(to==='emitido'){
  const emission=after.emissionContract&&typeof after.emissionContract==='object'?after.emissionContract:{},policyDraft=emission.policy&&typeof emission.policy==='object'?emission.policy:{},vehicleDraft=emission.vehicle&&typeof emission.vehicle==='object'?emission.vehicle:null;
  const identity=clientIdentity(after),explicitClientId=text(after.clienteId||after.clienteIdCreado,180),candidateIds=new Set();
  if(!explicitClientId){
    const clientParent=dataRef(authz.tenantId,'clientes','_').parent,queries=[];
    if(identity.key)queries.push(clientParent.where('identityKey','==',identity.key).limit(3));
    if(identity.email)queries.push(clientParent.where('email','==',identity.email).limit(3));
    if(identity.phone)queries.push(clientParent.where('telefono','==',identity.phone).limit(3));
    for(const query of queries){const matches=await tx.get(query);matches.docs.forEach(doc=>candidateIds.add(doc.id));}
    if(candidateIds.size>1)throw new HttpsError('failed-precondition','EMISSION_CLIENT_IDENTITY_AMBIGUOUS: existen varios clientes para el mismo contacto; selecciona el cliente correcto antes de emitir.');
  }
  const clientId=explicitClientId||Array.from(candidateIds)[0]||deterministicClientId(authz.tenantId,entityId,identity.key),clientRef=dataRef(authz.tenantId,'clientes',clientId),clientSnap=await tx.get(clientRef);
  const policyNumber=text(policyDraft.numero||policyDraft.policyNumber||after.numeroPoliza,180),coverageStart=text(policyDraft.vigenciaInicio||policyDraft.startDate,40),coverageEnd=text(policyDraft.vigenciaFin||policyDraft.endDate,40);
  const policyId=text(after.polizaId||policyDraft.id,180)||deterministicPolicyId(authz.tenantId,entityId),policyRef=dataRef(authz.tenantId,'polizas',policyId),policySnap=await tx.get(policyRef);
  if(!policySnap.exists&&(!policyNumber||!validDate(coverageStart)||!validDate(coverageEnd)))throw new HttpsError('failed-precondition','EMISSION_POLICY_DATA_REQUIRED: número de póliza y vigencias válidas son obligatorios.');
  if(coverageStart&&coverageEnd&&coverageStart>coverageEnd)throw new HttpsError('failed-precondition','EMISSION_POLICY_DATES_INVALID: la vigencia final no puede ser anterior a la inicial.');
  const existingPolicy=policySnap.exists?policySnap.data()||{}:null;
  if(existingPolicy&&text(existingPolicy.clienteId,180)&&text(existingPolicy.clienteId,180)!==clientId)throw new HttpsError('failed-precondition','EMISSION_POLICY_CLIENT_CONFLICT: la póliza ya pertenece a otro cliente.');
  if(existingPolicy&&text(existingPolicy.negocioId||existingPolicy.sourceBusinessId,180)&&text(existingPolicy.negocioId||existingPolicy.sourceBusinessId,180)!==entityId)throw new HttpsError('failed-precondition','EMISSION_POLICY_BUSINESS_CONFLICT: la póliza ya está vinculada a otra oportunidad.');
  let vehicleId='';
  if(vehicleDraft&&text(vehicleDraft.placa||vehicleDraft.plate,80)){
    vehicleId=text(vehicleDraft.id,180)||deterministicVehicleId(authz.tenantId,entityId,vehicleDraft.placa||vehicleDraft.plate);
    const vehicleRef=dataRef(authz.tenantId,'vehiculos',vehicleId),vehicleSnap=await tx.get(vehicleRef),existingVehicle=vehicleSnap.exists?vehicleSnap.data()||{}:null;
    if(existingVehicle&&text(existingVehicle.clienteId,180)&&text(existingVehicle.clienteId,180)!==clientId)throw new HttpsError('failed-precondition','EMISSION_VEHICLE_CLIENT_CONFLICT: el vehículo ya pertenece a otro cliente.');
    if(existingVehicle&&text(existingVehicle.polizaId,180)&&text(existingVehicle.polizaId,180)!==policyId)throw new HttpsError('failed-precondition','EMISSION_VEHICLE_POLICY_CONFLICT: el vehículo ya está vinculado a otra póliza.');
    if(!vehicleSnap.exists)tx.set(vehicleRef,{id:vehicleId,tenantId:authz.tenantId,clienteId:clientId,polizaId:policyId,negocioId:entityId,placa:text(vehicleDraft.placa||vehicleDraft.plate,80).toUpperCase(),marca:text(vehicleDraft.marca||vehicleDraft.make,120),modelo:text(vehicleDraft.modelo||vehicleDraft.model,120),anio:Number(vehicleDraft.anio||vehicleDraft.year)||null,pais:after.pais,createdAt:now(),createdByUid:authz.actor.uid,updatedAt:now()},{merge:false});
  }
  if(!clientSnap.exists)tx.set(clientRef,{id:clientId,tenantId:authz.tenantId,identityKey:identity.key,tipo:after.tipo||'Persona',nombre:after.nombre,pais:after.pais,moneda:after.moneda,ciudad:'',departamento:'',direccion:'',identificacion:'',email:identity.email||text(after.email,320),telefono:identity.phone||text(after.telefono,80),asesorId:after.asesorId,segmento:'Nuevo',canal:after.canal||'Leads',fechaAlta:new Date().toISOString().slice(0,10),etiquetas:['Nuevo'],notas:`Cliente creado desde el ciclo comercial (negocio ${entityId}).`,encuestasActivas:true,createdAt:now(),createdByUid:authz.actor.uid,updatedAt:now()},{merge:false});
  if(!policySnap.exists)tx.set(policyRef,{id:policyId,tenantId:authz.tenantId,numero:policyNumber,clienteId:clientId,asesorId:after.asesorId,aseguradoraId:after.aseguradoraId,ramo:after.ramo,producto:after.producto,pais:after.pais,moneda:after.moneda,estado:'Vigente',vigenciaInicio:coverageStart,vigenciaFin:coverageEnd,primaTotal:Number(policyDraft.primaTotal!=null?policyDraft.primaTotal:after.primaEst)||0,negocioId:entityId,sourceBusinessId:entityId,vehiculoId:vehicleId,origen:'Ciclo comercial',createdAt:now(),createdByUid:authz.actor.uid,updatedAt:now()},{merge:false});
  else tx.set(policyRef,{negocioId:entityId,sourceBusinessId:entityId,vehiculoId:vehicleId||text(existingPolicy.vehiculoId,180),updatedAt:now(),updatedByUid:authz.actor.uid},{merge:true});
  const activityId=deterministicActivityId(authz.tenantId,entityId);tx.set(dataRef(authz.tenantId,'actividades',activityId),{id:activityId,tenantId:authz.tenantId,clienteId:clientId,polizaId:policyId,vehiculoId:vehicleId,asesorId:after.asesorId,tipo:'sistema',icon:'🏆',fecha:new Date().toISOString().slice(0,10),titulo:'Emisión integrada confirmada',detalle:`Negocio ganado: ${after.producto||''}. Cliente y póliza vinculados en una sola transacción.`,negocioId:entityId,createdAt:now(),createdByUid:authz.actor.uid},{merge:true});
  after.clienteIdCreado=clientId;after.clienteId=clientId;after.polizaId=policyId;after.vehiculoId=vehicleId||text(existingPolicy&&existingPolicy.vehiculoId,180);
}}
else if(operation==='update_business'){copyAllowed(after,payload,BUSINESS_MUTABLE_FIELDS);}
else if(operation==='archive_business'){after.archivado=true;copyAllowed(after,payload,DELETE_AUDIT_FIELDS);}
else if(operation==='update_management'){copyAllowed(after,payload,MANAGEMENT_MUTABLE_FIELDS);copyWorkflowManagementFields(after,payload,before);}
else if(operation==='assign_management'){copyAllowed(after,payload,MANAGEMENT_MUTABLE_FIELDS.filter(k=>k!=='asesorId'));copyWorkflowManagementFields(after,payload,before);after.asesorId=id(payload.asesorId||payload.advisorId,'advisorId');}
else if(operation==='hide_management_card'){
  if(!ADMIN_ROLES.has(authz.actor.activeRole)||!before||before.workflowType!=='endorsement_request'||!text(before.polizaId,180))
    throw new HttpsError('permission-denied','OPS_BOARD_HIDE_NOT_ELIGIBLE');
  const ps=await tx.get(dataRef(authz.tenantId,'polizas',id(before.polizaId,'policyId'))),policy=ps.exists?ps.data()||{}:null;
  if(!policy||policy.tenantId&&policy.tenantId!==authz.tenantId||
     text(policy.clienteId,180)!==text(before.clienteId,180)||
     text(policy.asesorId,180)!==text(before.asesorId,180)||
     text(policy.pais,8).toUpperCase()!==text(before.pais,8).toUpperCase())
    throw new HttpsError('permission-denied','OPS_BOARD_HIDE_POLICY_SCOPE_MISMATCH');
  if(!protectedEndorsementLink(before,policy,entityId))
    throw new HttpsError('failed-precondition','OPS_BOARD_HIDE_ONLY_APPLIED_OR_REFERENCED_ENDORSEMENT');
  if(before.opsBoardHidden===true)
    throw new HttpsError('already-exists','OPS_BOARD_CARD_ALREADY_HIDDEN');
  const why=text(payload.opsBoardHiddenReason,600);
  if(payload.opsBoardHidden!==true||why.length<5||payload.deleted===true||payload.archivado===true)
    throw new HttpsError('invalid-argument','OPS_BOARD_HIDE_AUDIT_REQUIRED');
  after.opsBoardHidden=true;
  after.opsBoardHiddenReason=why;
  after.opsBoardHiddenAt=now();
  after.opsBoardHiddenByRole=authz.actor.activeRole;
  after.opsBoardHiddenByUid=authz.actor.uid;
  after.opsBoardHiddenByName=authz.actor.name;
}
else if(operation==='resolve_management'){copyAllowed(after,payload,MANAGEMENT_MUTABLE_FIELDS.filter(k=>k!=='estado'));copyWorkflowManagementFields(after,payload,before);after.estado='Resuelta';after.resultado=text(payload.resultado||payload.result||after.resultado,3000);after.resolvedAt=now();}
else if(operation==='reopen_management'){copyAllowed(after,payload,MANAGEMENT_MUTABLE_FIELDS.filter(k=>k!=='estado'));copyWorkflowManagementFields(after,payload,before);after.estado='Pendiente';after.reopenedAt=now();}
else if(operation==='archive_management'){after.archivado=true;copyAllowed(after,payload,DELETE_AUDIT_FIELDS);}
const resolution=entityType==='gestiones'?await verifyManagementResolution(tx,{authz,entityId,before,after,payload,rid,previewOnly}):null;
if(!prepared&&entityType==='gestiones'&&after.workflowType==='endorsement_request'&&operation!=='hide_management_card')
  await validateEndorsementMutation(tx,{tenantId:authz.tenantId,authz,operation,entityId,payload,before,after,previewOnly});
if(!advisorAllowed(authz.member,after.asesorId||payload.asesorId||payload.advisorId,authorizationDomain,authz.actor.activeRole,authz.accessConfig))throw new HttpsError('permission-denied','El asesor está fuera de su alcance activo.');
if(previewOnly===true){after.previewWrite=true;after.previewSource='hosting-preview-uat';after.previewWriteAt=now();}
after.tenantId=authz.tenantId;after.schemaVersion=VERSION;after.updatedAt=now();after.updatedByUid=authz.actor.uid;if(!before){after.createdAt=now();after.createdByUid=authz.actor.uid;}
if(resolution)tx.set(dataRef(authz.tenantId,'actividades',resolution.activityId),{
  id:resolution.activityId,tenantId:authz.tenantId,clienteId:text(after.clienteId,180),
  polizaId:resolution.policyId||text(after.polizaId,180),gestionId:entityId,negocioId:text(after.negocioId,180),
  asesorId:text(after.asesorId,180),pais:text(after.pais,8),tipo:'sistema',icon:'✅',fecha:localDate(),
  titulo:resolution.policyMutationClaimed?'Operación de póliza vinculada a Ops':'Resultado de gestión registrado',
  detalle:after.resultado,resolutionKind:resolution.kind,policyMutationClaimed:resolution.policyMutationClaimed,
  operationManagementId:resolution.operationManagementId,operationId:rid,previewWrite:previewOnly===true,
  ...(previewOnly?{previewSource:'hosting-preview-uat',__syntheticQa:true}:after.__syntheticQa===true?{__syntheticQa:true}:{}),
  createdAt:now(),createdByUid:authz.actor.uid
},{merge:false});
// The Ops write owner publishes the Client 360 event inside the SAME
// Firestore transaction as the canonical management record. The browser
// must never optimistically report a second, non-durable activity write.
if(['create_management','portal_request'].includes(operation)&&after.clienteId&&after.workflowType!=='endorsement_request'){
  const activityId=(previewOnly?'b4003qa_act_ops_':'act_ops_')+sha(authz.tenantId+'|'+entityId).slice(0,24);
  after.actividadCliente360Id=activityId;
  tx.set(dataRef(authz.tenantId,'actividades',activityId),{
    id:activityId,tenantId:authz.tenantId,clienteId:after.clienteId,
    polizaId:text(after.polizaId,180),asesorId:text(after.asesorId,180),
    pais:text(after.pais,8),gestionId:entityId,reclamoId:text(after.reclamoId,180),origen:'ops',
    tipo:'sistema',icon:'🗂',fecha:localDate(),
    titulo:'Gestión creada: '+text(after.tipo,180),
    detalle:'Confirmada en Ops ('+text(after.lista,120)+')',
    previewWrite:previewOnly===true,createdAt:now(),createdByUid:authz.actor.uid,
    operationId:rid
  },{merge:false});
}
tx.set(entity,after,{merge:true});tx.set(eventRef(authz.tenantId,eventId,previewOnly),{schemaVersion:VERSION,tenantId:authz.tenantId,operation,entityType,entityId:entityId,requestId:rid,actor:authz.actor,reason:motivo,beforeDigest:before?digest(before):'',afterDigest:digest(after),previewWrite:previewOnly===true,createdAt:now()},{merge:false});const comments=[].concat(after.comentarios||[]),collab=comments.length?comments[comments.length-1]:null;let collabDirection=entityType==='negocios'?collaborationWriteDirection(before,after):'';if(entityType==='gestiones'&&operation==='update_management')collabDirection=collaborationWriteDirection(before,after);const targets=[];if(ingressContext)targets.push({type:'role',id:'operations'});
    if(collabDirection==='advisor'&&after.asesorId)targets.push({type:'advisor',id:after.asesorId});
    else if(collabDirection==='operations')targets.push({type:'role',id:'operations'});
    else if(after.asesorId&&operation!=='hide_management_card')targets.push({type:'advisor',id:after.asesorId});const portalManagement=entityType==='gestiones'&&(operation==='portal_request'||['solicitud_del_cliente','portal_del_cliente'].includes(norm(after.origen)));if(entityType==='gestiones'&&!portalManagement&&operation!=='hide_management_card'&&!targets.some(t=>t.type==='role'&&t.id==='operations'))targets.push({type:'role',id:'operations'});if(cfg.portalResponseEnabled&&portalManagement&&after.clienteId&&['resolve_management','create_management','portal_request','assign_management'].includes(operation))targets.push({type:'client',id:after.clienteId});if(targets.length)tx.set(outboxRef(authz.tenantId,eventId,previewOnly),{schemaVersion:VERSION,tenantId:authz.tenantId,eventId:collabDirection&&collab&&collab.eventId?text(collab.eventId,180):eventId,operation,entityType,entityId,targets,channels:ingressContext?['in_app','topbar']:cfg.notificationChannels,status:'pending_provider',previewWrite:previewOnly===true,actorUid:authz.actor.uid,actorName:authz.actor.name,direction:collabDirection,targetSurface:collabDirection==='advisor'?'leads':collabDirection==='operations'?'ops':'',payload:{title:text(payload.notificationTitle||(collabDirection?(text(collab&&collab.tipo,160)||'Colaboración comercial-operativa'):(after.titulo||after.nombre||'Actualización')),220),message:text(payload.notificationMessage||(collabDirection?(text(collab&&collab.texto,1200)||text(collab&&collab.txt,1200)||motivo):motivo),1200)},createdAt:now()},{merge:false});const result={ok:true,operation,entityType,entityId,requestId:rid,eventId,previewWrite:previewOnly===true,notificationSuppressed:operation==='hide_management_card',notificationPreview:previewOnly===true,storageMode:'productCanonicalDataV1',writePath:'tenants/{tenant}/data/{collection}/items',projection:{leadsVisible:entityType==='negocios'?!!(cfg.stages[after.etapa]&&cfg.stages[after.etapa].leads):false,opsVisible:entityType==='gestiones'?!after.archivado&&!after.opsBoardHidden:!!(cfg.stages[after.etapa]&&cfg.stages[after.etapa].ops),advisorVisible:!!after.asesorId,clientId:text(after.clienteIdCreado||after.clienteId),policyId:text(after.polizaId),vehicleId:text(after.vehiculoId)}};if(ingressContext){Object.assign(result,{ingressIdentityKey:ingressContext.identityKey,ingressMessageKey:ingressContext.messageKey,canonicalLeadWrites:1,canonicalAuditWrites:4});ingressSupport.recordNew(tx,{db,ctx:ingressContext,result,now});}
tx.set(req,{status:'committed',operation,entityType,entityId,eventId,result,committedAt:now()},{merge:true});return result;});
if(ingressContext)ingressContext.commitOutcome=committed;
const confirmed=await entity.get();if(!confirmed.exists)throw new HttpsError('internal','Canonical workflow readback missing.');const confirmedRow=confirmed.data()||{};const readAction=(operation==='create_management'||operation==='create_business'||operation==='portal_request')?'insert':'update';const response={canonicalReadback:true,canonicalReadbackCount:1,readback:[{collection:entityType,id:entityId,action:readAction,exists:true}],collaborationReadback:[].concat(confirmedRow.comentarios||[]).slice(-1)[0]||null};
if(entityType==='gestiones'&&norm(confirmedRow.estado)==='resuelta'&&confirmedRow.resolution){
  const proof=confirmedRow.resolution,activity=await dataRef(authz.tenantId,'actividades',id(proof.activityId,'resolutionActivityId')).get();
  if(proof.verified!==true||!activity.exists||text(activity.data().gestionId,180)!==entityId||
     text(activity.data().operationId,180)!==text(proof.requestId,180))
    throw new HttpsError('internal','OPS_RESOLUTION_DURABLE_READBACK_REQUIRED');
  response.resolutionReadback={...proof,managementId:entityId,clienteId:text(confirmedRow.clienteId,180),
    estado:confirmedRow.estado,resultado:confirmedRow.resultado,proximaAccion:text(confirmedRow.proximaAccion,300),bitacora:confirmedRow.bitacora,
    policyCreatedId:text(confirmedRow.policyCreatedId,180),policyUpdatedId:text(confirmedRow.policyUpdatedId,180),
    nuevaPolizaId:text(confirmedRow.nuevaPolizaId,180),directRenewalPolicyId:text(confirmedRow.directRenewalPolicyId,180),
    emissionStage:text(confirmedRow.emissionStage,80),endorsementStage:text(confirmedRow.endorsementStage,80),activityExists:true};
}
if(['create_management','portal_request'].includes(operation)&&confirmedRow.clienteId&&confirmedRow.workflowType!=='endorsement_request'){
  const activityId=text(confirmedRow.actividadCliente360Id,180);
  const activitySnap=activityId?await dataRef(authz.tenantId,'actividades',activityId).get():null;
  if(!activitySnap||!activitySnap.exists||text((activitySnap.data()||{}).gestionId,180)!==entityId||
     text((activitySnap.data()||{}).reclamoId,180)!==text(confirmedRow.reclamoId,180))
    throw new HttpsError('internal','OPS_CLIENT360_ACTIVITY_READBACK_MISSING');
  response.managementActivityReadback={activityId,clienteId:confirmedRow.clienteId,gestionId:entityId,reclamoId:text(confirmedRow.reclamoId,180),exists:true,transactional:true};
}
if(entityType==='gestiones'){const docKey=x=>{if(!x||typeof x!=='object')return text(x,1000);return text(x.documentRef||x.fileId||x.archivoRef||x.driveUrl||x.externalUrl||x.url,1000);};response.managementDocumentReadback={documentRefs:[].concat(confirmedRow.adjuntos||[]).map(docKey).filter(Boolean).sort(),documentoCargaPendiente:confirmedRow.documentoCargaPendiente===true,documentoCargaFallidaCount:[].concat(confirmedRow.documentoCargaFallida||[]).filter(Boolean).length};}if(operation==='hide_management_card')response.opsBoardHideReadback={opsBoardHidden:confirmedRow.opsBoardHidden===true,opsBoardHiddenReason:text(confirmedRow.opsBoardHiddenReason,600),opsBoardHiddenByRole:text(confirmedRow.opsBoardHiddenByRole,120),opsBoardHiddenAtPresent:!!confirmedRow.opsBoardHiddenAt,deletedPreserved:confirmedRow.deleted!==true,archivedPreserved:confirmedRow.archivado!==true,policyId:text(confirmedRow.polizaId,180)};if(operation==='transition_business'&&norm(confirmedRow.etapa)==='emitido'){
  const clientId=text(confirmedRow.clienteId,180),policyId=text(confirmedRow.polizaId,180),vehicleId=text(confirmedRow.vehiculoId,180);
  const [clientReadback,policyReadback,vehicleReadback]=await Promise.all([
    clientId?dataRef(authz.tenantId,'clientes',clientId).get():Promise.resolve(null),
    policyId?dataRef(authz.tenantId,'polizas',policyId).get():Promise.resolve(null),
    vehicleId?dataRef(authz.tenantId,'vehiculos',vehicleId).get():Promise.resolve(null)
  ]);
  if(!clientReadback||!clientReadback.exists||!policyReadback||!policyReadback.exists)throw new HttpsError('internal','EMISSION_INTEGRATED_READBACK_MISSING');
  response.emissionReadback={clientId,clientExists:true,policyId,policyExists:true,vehicleId,vehicleExists:vehicleId?!!(vehicleReadback&&vehicleReadback.exists):false,transactional:true};
}
if(['archive_business','archive_management'].includes(operation)){response.deleteAuditReadback={deleted:confirmedRow.deleted===true,eliminado:confirmedRow.eliminado===true,archivado:confirmedRow.archivado===true,deleteReason:text(confirmedRow.deleteReason||confirmedRow.motivoEliminacion,600),deletedAt:text(confirmedRow.deletedAt||confirmedRow.eliminadoAt,120),deletedByRole:text(confirmedRow.deletedByRole,120),estadoEliminacion:text(confirmedRow.estadoEliminacion,120)};}
if(entityType==='gestiones'&&confirmedRow.workflowType==='endorsement_request'){
  response.endorsementReadback={workflowType:confirmedRow.workflowType,endorsementKey:confirmedRow.endorsementKey,
    endorsementType:confirmedRow.endorsementType,endorsementStage:confirmedRow.endorsementStage,
    policyId:confirmedRow.polizaId,documentRef:confirmedRow.documentRef||'',
    referenciaAseguradora:confirmedRow.referenciaAseguradora||'',fechaEfectiva:confirmedRow.fechaEfectiva||'',
    policyUpdatedId:confirmedRow.policyUpdatedId||'',proposalDigest:digest(confirmedRow.propuestaCambios)};
}
if(ingressContext)response.ingressReadback=await ingressSupport.readback({db,dataRef,requestRef,eventRef,outboxRef,ctx:ingressContext,result:committed});
return Object.assign({},committed,response);}


// Internal entry only. Firebase callable data can never manufacture the local
// Symbol capability or impersonate an assigned human. Provider verification and
// the server-owned grant are mandatory before using this shared transaction.
async function ingestVerifiedLead({event,packet,previewOnly=false,nowMs=Date.now()}){
 const support=require('./product-lead-ingress-owner-support');
 const ctx=await support.prepare({db,event,packet,previewOnly,nowMs});
 ctx.capability=INGRESS_CAPABILITY;ctx.authz.member[INGRESS_CAPABILITY]=true;
 try{
  return await execute({data:{tenantId:ctx.authz.tenantId,operation:'create_business',entityId:ctx.businessId,
   requestId:ctx.workflowRequestId,reason:'Ingreso autenticado de anuncio AyS; asignación pendiente de Operaciones',payload:ctx.payload}},previewOnly,ctx);
 }catch(error){
  // A failed post-commit read must never be represented as zero writes. The
  // deterministic message ledger lets an eventual retry prove the result.
  if(ctx.commitOutcome)error.ingressCommitOutcome={committed:true,entityId:ctx.businessId,
   canonicalLeadWrites:ctx.commitOutcome.canonicalLeadWrites,canonicalAuditWrites:ctx.commitOutcome.canonicalAuditWrites};
  throw error;
 }
}

function localDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guatemala',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
function plusDays(dateText,days){const d=new Date(String(dateText||localDate())+'T12:00:00Z');return new Date(d.getTime()+Number(days||0)*86400000).toISOString().slice(0,10);}
async function runCadenceBusiness(tenantId,businessId,preview){
 const bRef=dataRef(tenantId,'negocios',businessId),today=localDate(),cfg=await config(tenantId);
 if(!cfg.cadenceEnabled)return{ok:true,due:false,reason:'TENANT_CADENCE_DISABLED'};
 return db.runTransaction(async tx=>{
  const snap=await tx.get(bRef);if(!snap.exists)return{ok:false,missing:true};
  const before=snap.data()||{};if(preview&&before.previewWrite!==true)throw new Error('R20_CADENCE_PREVIEW_SYNTHETIC_ONLY');
  if(!preview&&before.previewWrite===true)return{ok:true,due:false,reason:'PREVIEW_NEVER_SCHEDULED_IN_LIVE'};
  if(before.archivado===true||before.cadenciaActiva!==true||!text(before.proximoToque,40)||text(before.proximoToque,40)>today)return{ok:true,due:false};
  const steps=cfg.cadenceSteps||DEFAULT_CADENCE_STEPS;
  const step=Math.max(1,Math.min(steps.length,Number(before.cadenciaPaso)||1)),def=steps[step-1];
  if(!def)return{ok:true,due:false,reason:'TENANT_CADENCE_EMPTY'};
  const label=`Día ${def.day} · ${def.label}`;
  const taskId=(preview?'b4003qa_cad_':'cad_')+sha(tenantId+'|'+businessId+'|'+step).slice(0,24),taskRef=dataRef(tenantId,'gestiones',taskId);
  const eventId='evt_'+sha(tenantId+'|cadence|'+businessId+'|'+step).slice(0,28),eRef=eventRef(tenantId,eventId,preview),oRef=outboxRef(tenantId,eventId,preview);
  const taskSnap=await tx.get(taskRef);if(!taskSnap.exists)tx.set(taskRef,{id:taskId,tenantId,tipo:'Seguimiento de cadencia',titulo:label,negocioId:businessId,clienteId:text(before.clienteId,180),asesorId:text(before.asesorId,180),pais:text(before.pais,8),producto:text(before.producto,180),ramo:text(before.ramo,140),estado:'Pendiente',prioridad:'Media',vence:today,proximaAccion:label,origen:'Cadencia automática',previewWrite:preview===true,createdAt:now(),updatedAt:now()},{merge:false});
  const nextStep=step+1,created=validDate(before.cadenciaInicio)?before.cadenciaInicio:(validDate(before.creado)?before.creado:today),delay=Math.max(0,Math.min(30,Number(before.cadenciaRetrasoDias)||0)),next=nextStep<=steps.length?plusDays(created,Number(steps[nextStep-1].day)+delay):'';
  const bit=[].concat(before.bitacora||[]).concat([{ts:new Date().toISOString(),user:'Sistema',campo:'Cadencia',de:text(before.proximoToque,40),a:label,origen:'auto'}]).slice(-100);
  tx.set(bRef,{cadenciaPaso:nextStep,cadenciaUltimaAccionAt:now(),cadenciaUltimaAccion:def.label,proximoToque:next,cadenciaActiva:!!next,bitacora:bit,updatedAt:now()},{merge:true});
  tx.set(eRef,{schemaVersion:VERSION,tenantId,operation:'cadence_due',entityType:'negocios',entityId:businessId,requestId:'cadence_'+taskId,actor:{uid:'system',advisorId:text(before.asesorId,180),activeRole:'system'},reason:label,previewWrite:preview===true,createdAt:now()},{merge:false});
  tx.set(oRef,{schemaVersion:VERSION,tenantId,eventId,operation:'cadence_due',entityType:'negocios',entityId:businessId,targets:before.asesorId?[{type:'advisor',id:text(before.asesorId,180)}]:[{type:'role',id:'operations'}],channels:['in_app','topbar','tarea',def.channel],status:'pending_provider',previewWrite:preview===true,providerConfirmed:false,templateId:def.templateId,templateSnapshot:{channel:def.channel,subject:text(def.subject,240),body:text(def.body,1500)},payload:{title:'Seguimiento de cadencia pendiente',message:label},createdAt:now()},{merge:false});
  return{ok:true,due:true,businessId,taskId,eventId,step,nextStep,nextDate:next,previewWrite:preview===true};
 });
}
async function cadenceSweep(){
 const tenants=await db.collection('tenants').get(),summary={tenants:0,due:0,errors:[]};
 for(const td of tenants.docs){summary.tenants++;try{
   const collection=dataRef(td.id,'negocios','_').parent;
   let last=null;
   for(let page=0;page<40;page++){
     let query=collection.where('cadenciaActiva','==',true).orderBy(FieldPath.documentId()).limit(250);
     if(last)query=query.startAfter(last);
     const snap=await query.get();
     for(const doc of snap.docs){const row=doc.data()||{};
       if(row.previewWrite===true||row.archivado===true||!text(row.proximoToque,40)||text(row.proximoToque,40)>localDate())continue;
       const out=await runCadenceBusiness(td.id,doc.id,false);if(out&&out.due)summary.due++;
     }
     if(snap.docs.length<250){last=null;break;}
     last=snap.docs[snap.docs.length-1];
     if(page===39)summary.errors.push({tenantId:td.id,error:'CADENCE_PAGINATION_LIMIT_REACHED'});
   }
  }catch(error){summary.errors.push({tenantId:td.id,error:text(error&&error.message||error,500)});}}
 return summary;
}
async function cadencePreview(request){
 const authz=await authorize(request,'update_business'),businessId=id(request.data&&request.data.entityId,'businessId'),snap=await dataRef(authz.tenantId,'negocios',businessId).get();
 if(!snap.exists||snap.data().previewWrite!==true)throw new HttpsError('permission-denied','PREVIEW_TEST_RECORD_ONLY');
 if(!advisorAllowed(authz.member,snap.data().asesorId,'leads',authz.actor.activeRole,authz.accessConfig))throw new HttpsError('permission-denied','El negocio está fuera de su alcance.');
 return runCadenceBusiness(authz.tenantId,businessId,true);
}

exports.orbit360OpsLeadsCommand=onCall({region:REGION,cors:true,timeoutSeconds:60,memory:'256MiB'},request=>execute(request,false));
exports.orbit360OpsLeadsCommandPreview=onCall({region:PREVIEW_REGION,cors:true,timeoutSeconds:60,memory:'256MiB'},request=>execute(request,true));
exports.orbit360RunOpsLeadsCadencePreview=onCall({region:PREVIEW_REGION,cors:true,timeoutSeconds:60,memory:'256MiB'},cadencePreview);
exports.orbit360OpsLeadsCadenceScheduler=onSchedule({region:REGION,schedule:'every 60 minutes',timeZone:'America/Guatemala',timeoutSeconds:300,memory:'256MiB'},cadenceSweep);
exports.__opsLeadsProductDomain=Object.freeze({VERSION,DEFAULT_STAGES,OPERATIONS,storageMode:'productCanonicalDataV1',authorize,advisorAllowed,dataRef,text,runCadenceBusiness,cadenceSweep,ingestVerifiedLead});
