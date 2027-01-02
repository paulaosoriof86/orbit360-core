'use strict';
// Copia en CommonJS del motor de agentes común a las plataformas (agent-engine, c89d05e4).
// Un cambio aquí se lleva también allí: es un solo diseño para todas las plataformas.
// Motor de agentes común a las plataformas. Un agente lee datos ya autorizados y prepara borradores; una persona decide.
// El motor no conoce ninguna plataforma, no envía nada y no usa IA: eso lo aporta quien lo monta.
//
// Un agente es {id, roles?:{prepare:[...],decide:[...],see:[...],use:[...]}, prepare({input, now}) -> propuestas}. Sin roles decide el alcance de quien llama.
// Una propuesta es {key, area, title, reason, text, cases:[texto], audience:{type, ...}, basis, expiresAt?}
// key   de qué trata (una sola propuesta abierta por key)   area  el alcance que debe tener quien la ve (país, sede, empresa…)
// basis los hechos que la sostienen: si cambian, la propuesta anterior se retira y se prepara otra.
//
// meta  datos para la pantalla que no cambian la identidad del borrador (opcional)
// expiresAt instante ISO desde el que ya no se puede aprobar ni usar.
// Estados: draft, approved, used (una persona ya lo envió), rejected, expired (se calcula al leer) y superseded (los datos cambiaron; no se lista).
// Nace apagado: sin enabled:true, toda llamada termina en AGENTS_OFF.
//
// El almacén es {transaction(scope, fn)}; fn recibe {rows, put(id,row), log(id,event)} y se aplica completa o no se aplica.
const {createHash} = require('node:crypto');
const str=v=>String(v??'').trim();
const agentError=(code,status=400)=>Object.assign(new Error(code),{code,statusCode:status});
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const digest=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
const MAX_TEXT=2000,MAX_PER_RUN=60;
const clip=(v,n)=>str(v).slice(0,n);

function shape(agent,p){
  const row={agent:agent.id,key:clip(p.key,200),area:clip(p.area,80),title:clip(p.title,160),reason:clip(p.reason,400),text:clip(p.text,MAX_TEXT),
    cases:(p.cases||[]).slice(0,60).map(c=>clip(c,200)),audience:p.audience||{type:'team'},...(p.meta?{meta:p.meta}:{}),basis:digest(p.basis),...(p.expiresAt?{expiresAt:new Date(p.expiresAt).toISOString()}:{})};
  if(!row.key||!row.area||!row.title||!row.text||p.basis===undefined)throw agentError('AGENT_PROPOSAL_INVALID',500);
  return row;
}
function createAgentEngine({agents,store,clock=()=>new Date(),writer=null,enabled=false}){
  const byId=new Map(agents.map(a=>[a.id,a]));
  const can=(actor,row)=>actor?.areas==='*'||(Array.isArray(actor?.areas)&&actor.areas.includes(row.area));
  const allowed=(actor,id,action)=>{const roles=byId.get(id)?.roles?.[action];return !roles||roles.includes(actor?.role);};
  const demand=(actor,id,action)=>{if(!allowed(actor,id,action))throw agentError('AGENT_ROLE_DENIED',403);};
  const expired=(r,at)=>Boolean(r.expiresAt)&&['draft','approved'].includes(r.state)&&r.expiresAt<=at;
  const who=actor=>{if(enabled!==true)throw agentError('AGENTS_OFF',409);const uid=str(actor?.uid);if(!uid)throw agentError('AGENT_ACTOR_REQUIRED',403);return uid;};
  return {
    writesWithAI:Boolean(writer),
    async list({scope,actor}){
      who(actor);const at=clock().toISOString();
      return store.transaction(scope,async tx=>tx.rows.filter(r=>r.state!=='superseded'&&can(actor,r)&&allowed(actor,r.agent,'see')).map(r=>expired(r,at)?{...r,state:'expired'}:r).sort((a,b)=>str(b.updatedAt).localeCompare(str(a.updatedAt))));
    },
    // Repetir una preparación con los mismos datos no cambia nada, y lo ya decidido no se vuelve a proponer.
    async prepare({scope,actor,agentId,input}){
      const agent=byId.get(agentId),uid=who(actor),now=clock(),at=now.toISOString();
      if(!agent)throw agentError('AGENT_UNKNOWN',404);
      demand(actor,agentId,'prepare');
      const all=agent.prepare({input,now}).map(p=>shape(agent,p)).filter(p=>can(actor,p)),next=all.slice(0,MAX_PER_RUN);
      if(new Set(all.map(p=>p.key)).size!==all.length)throw agentError('AGENT_PROPOSAL_DUPLICATED',500);
      return store.transaction(scope,async tx=>{
        const rows=new Map(tx.rows.map(r=>[r.id,r])),live=new Set();
        const out={created:0,kept:0,retired:0,left:all.length-next.length};
        for(const p of next){
          const id=digest([p.agent,p.key,p.basis]).slice(0,40),old=rows.get(id);live.add(id);
          if(old&&old.state!=='superseded'){out.kept++;continue;}
          const row={...p,id,state:'draft',version:(old?.version||0)+1,createdAt:old?.createdAt||at,createdBy:old?.createdBy||uid,updatedAt:at};
          tx.put(id,row);tx.log(id,{action:'prepared',by:uid,at,version:row.version,basis:p.basis});out.created++;
        }
        const pending=new Set(all.map(p=>digest([p.agent,p.key,p.basis]).slice(0,40)));
        for(const r of tx.rows)if(r.agent===agent.id&&r.state==='draft'&&can(actor,r)&&!live.has(r.id)&&!pending.has(r.id)){
          const row={...r,state:'superseded',version:r.version+1,updatedAt:at};
          tx.put(r.id,row);tx.log(r.id,{action:'retired',by:uid,at,version:row.version});out.retired++;
        }
        return out;
      });
    },
    // Aprobar deja el texto listo para que una persona lo use. No envía ni ejecuta.
    async decide({scope,actor,id,decision,text,note,version}){
      const uid=who(actor),at=clock().toISOString();
      if(!['approve','reject'].includes(decision))throw agentError('AGENT_DECISION_INVALID');
      return store.transaction(scope,async tx=>{
        const old=tx.rows.find(r=>r.id===id);
        if(!old||!can(actor,old))throw agentError('AGENT_DRAFT_NOT_FOUND',404);
        demand(actor,old.agent,'decide');
        const state=decision==='approve'?'approved':'rejected',final=text===undefined?old.text:str(text);
        if(old.state===state&&old.decidedBy===uid&&(state==='rejected'||old.text===final))return old;
        if(old.state!=='draft'||old.version!==version)throw agentError('AGENT_DRAFT_CHANGED',409);
        if(state==='approved'&&expired(old,at))throw agentError('AGENT_DRAFT_EXPIRED',409);
        if(state==='approved'&&(!final||final.length>MAX_TEXT))throw agentError('AGENT_TEXT_INVALID');
        const row={...old,state,version:old.version+1,updatedAt:at,decidedAt:at,decidedBy:uid,
          ...(state==='approved'?{text:final,edited:final!==old.text}:{note:clip(note,400)})};
        tx.put(id,row);
        tx.log(id,{action:state,by:uid,at,version:row.version,...(state==='approved'?{text:final,edited:row.edited}:{note:row.note})});
        return row;
      });
    },
    // Una persona declara que ya lo envió. El motor no lo comprueba: queda con su nombre y su hora.
    async use({scope,actor,id,version}){
      const uid=who(actor),at=clock().toISOString();
      return store.transaction(scope,async tx=>{
        const old=tx.rows.find(r=>r.id===id);
        if(!old||!can(actor,old))throw agentError('AGENT_DRAFT_NOT_FOUND',404);
        demand(actor,old.agent,'use');
        if(old.state==='used')return old;
        if(old.state!=='approved'||old.version!==version)throw agentError('AGENT_DRAFT_CHANGED',409);
        const row={...old,state:'used',version:old.version+1,updatedAt:at,usedAt:at,usedBy:uid};
        tx.put(id,row);tx.log(id,{action:'used',by:uid,at,version:row.version});
        return row;
      });
    },
    // Propone otra redacción. No guarda nada: la persona la ve y decide.
    async rewrite({scope,actor,id}){
      who(actor);
      if(!writer)throw agentError('AGENT_AI_OFF',409);
      const row=await store.transaction(scope,async tx=>tx.rows.find(r=>r.id===id&&r.state==='draft'));
      if(!row||!can(actor,row))throw agentError('AGENT_DRAFT_NOT_FOUND',404);
      demand(actor,row.agent,'decide');
      return writer.rewrite({text:row.text,audience:row.audience.type});
    }
  };
}
module.exports = Object.freeze({agentError, digest, MAX_TEXT, MAX_PER_RUN, createAgentEngine});
