'use strict';
// Runs in the page: reads every open window and returns what makes it unusable
// (off centre, oversized or missing header, hidden side scroll, unreadable text).
// It reads the screen only; it clicks and writes nothing.
module.exports=()=>{const W=innerWidth,H=innerHeight,out=[];document.querySelectorAll('.drawer-back,.modal-back').forEach(b=>{const r0=b.getBoundingClientRect();if(!r0.width||getComputedStyle(b).opacity==='0'||getComputedStyle(b).visibility==='hidden')return;const k=[...b.children].find(x=>x.getBoundingClientRect().width>40);if(!k)return;const r=k.getBoundingClientRect(),bad=[];
   const full=r.width>=W*.94,cen=Math.abs((r.left+r.right)/2-W/2)<30||r.right>W-4&&r.height>H*.9;if(!full&&!cen)bad.push('descentrada x='+Math.round(r.left)+' w='+Math.round(r.width));
   const hd=k.querySelector(':scope>.cp-hd,:scope>.ciclo-h');if(hd&&hd.getBoundingClientRect().height>230)bad.push('encabezado alto '+Math.round(hd.getBoundingClientRect().height));
   if(!hd&&k.classList.contains('cp-full'))bad.push('sin encabezado');
   k.querySelectorAll('*').forEach(x=>{if(bad.length>5)return;const q=x.getBoundingClientRect();if(!q.width||!q.height)return;const cs=getComputedStyle(x);if(x.scrollWidth>x.clientWidth+12&&/(auto|scroll)/.test(cs.overflowX)&&x.clientWidth>300&&!x.querySelector('table')&&!x.matches('.ciclo-stepper'))bad.push('barra horizontal '+x.className);
     if([...x.childNodes].some(n=>n.nodeType==3&&n.textContent.trim().length>2)){const lum=v=>{const srgb=/^color\(/.test(v),m=(v.replace(/^color\([a-z0-9-]+/,'').match(/[\d.]+/g)||[]).map((x,i)=>srgb&&i<3?x*255:+x);if(m.length>3&&+m[3]<.5)return null;return(.299*m[0]+.587*m[1]+.114*m[2])};let p=x,bg=null;while(p&&bg===null){const s=getComputedStyle(p);if(s.backgroundImage!=='none'){bg=-1;break}bg=lum(s.backgroundColor);p=p.parentElement}const fg=lum(cs.color);if(bg>=0&&bg!==null&&fg!==null&&Math.abs(fg-bg)<38)bad.push('texto ilegible "'+x.textContent.trim().slice(0,25)+'"')}});
   out.push({id:b.id||k.className.slice(0,30),bad:[...new Set(bad)]})});return out};
