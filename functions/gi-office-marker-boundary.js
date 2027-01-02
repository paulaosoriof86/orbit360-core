'use strict';
// Preserve exact, existing officeSource markers through the general insurer
// editor. Only the bound Drive finalizer may create or replace a marker.
const {isDeepStrictEqual}=require('node:util');
const own=(o,k)=>!!o&&Object.prototype.hasOwnProperty.call(o,k);
function markers(rows){
  if(!Array.isArray(rows))return null;
  const out=new Map();
  for(const d of rows){
    if(!own(d,'officeSource'))continue;
    const file=d.fileId;
    if(!/^[A-Za-z0-9_-]{20,}$/.test(file||'')||d.documentRef!==file||
       !d.officeSource||typeof d.officeSource!=='object'||Array.isArray(d.officeSource)||
       out.has(file)||rows.filter(r=>r&&(r.fileId===file||r.documentRef===file)).length!==1)return null;
    out.set(file,d.officeSource);
  }
  return out;
}
function preservesOfficeMarkers(before,payload,action){
  if(!payload||typeof payload!=='object')return false;
  if(Object.keys(payload).some(k=>/^documentos\.|^officeSource(?:\.|$)/.test(k)))return false;
  if(!own(payload,'documentos'))return action!=='insert'||!before?.documentos?.some?.(d=>own(d,'officeSource'));
  const prev=markers(before?.documentos===undefined?[]:before.documentos);
  const next=markers(payload.documentos);
  // Existing legacy non-array metadata is unrelated unless a writer tries to
  // introduce an office marker; leave that validation to its original owner.
  if(!prev||!next){
    const hasMarker=v=>Array.isArray(v)?v.some(d=>own(d,'officeSource')):own(v,'officeSource');
    return !hasMarker(before?.documentos)&&!hasMarker(payload.documentos);
  }
  return prev.size===next.size&&[...prev].every(([id,marker])=>next.has(id)&&isDeepStrictEqual(next.get(id),marker));
}
module.exports={preservesOfficeMarkers};
