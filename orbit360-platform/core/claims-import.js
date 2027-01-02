/* ============================================================
   Gravicentra Insurance · Importación de siniestros
   Lee el reporte de reclamos de la aseguradora, muestra cada
   registro con su vínculo y sus diferencias, y guarda solo lo que
   la persona aprueba. Nunca adivina una columna, una fecha ni una
   póliza: lo que no es seguro queda por revisar.
   ============================================================ */
window.Orbit = window.Orbit || {};
Orbit.claimsImport = (function () {
  'use strict';
  const txt = v => String(v == null ? '' : v).replace(/\u00a0/g, ' ').trim();
  const norm = v => txt(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const alnum = v => txt(v).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, '');
  const noZeros = v => alnum(v).replace(/^0+(?=.)/, '');

  /* ---------- lectura del archivo ---------- */
  function decode(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'UTF-16' };
    let text, encoding = 'UTF-8';
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch (_) { text = new TextDecoder('windows-1252').decode(b); encoding = 'Windows-1252'; }
    return { text: text.replace(/^\ufeff/, ''), encoding };
  }
  // A file saved twice with the wrong encoding shows "DescripciÃ³n": undo it per
  // cell, and only when the bytes really are valid UTF-8.
  function unmojibake(s) {
    if (!/[ÃÂ][\u0080-\u00bf]/.test(s) || /[^\u0000-\u00ff]/.test(s)) return s;
    try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, c => c.charCodeAt(0))); } catch (_) { return s; }
  }
  function records(text, d) {
    const out = []; let row = [], cur = '', q = false;
    const end = () => { row.push(cur.trim()); cur = ''; if (row.some(Boolean)) out.push(row); row = []; };
    const s = text.replace(/\r\n?/g, '\n');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"' && !cur.trim()) { q = true; cur = ''; }
      else if (ch === d) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n') end();
      else cur += ch;
    }
    if (q) return null; // an unclosed quote would swallow the rest of the file
    if (cur || row.length) end();
    return out;
  }
  function table(matrix) {
    const rows = (matrix || []).map(r => r.map(c => unmojibake(txt(c)))).filter(r => r.some(Boolean));
    if (rows.length < 2) return null;
    // Titles and filters above the table are not headers.
    let at = -1, best = 1;
    rows.slice(0, 15).forEach((r, i) => { const n = Object.keys(mapColumns(r).map).length; if (n > best) { best = n; at = i; } });
    if (at < 0) at = 0;
    const width = rows[at].reduce((n, c, i) => c ? i + 1 : n, 0), seen = {};
    const headers = rows[at].slice(0, width).map((h, i) => {
      const base = h || 'Columna ' + (i + 1), key = norm(base); seen[key] = (seen[key] || 0) + 1;
      return seen[key] > 1 ? base + ' (' + seen[key] + ')' : base;
    });
    return { headers, duplicated: Object.keys(seen).filter(k => seen[k] > 1), rows: rows.slice(at + 1).map((cells, i) => ({ line: at + i + 2, cells })) };
  }
  function parse(text) {
    let best = null;
    [',', ';', '\t', '|'].forEach(d => {
      const recs = records(text, d); if (!recs || recs.length < 2) return;
      const t = table(recs); if (!t || t.headers.length < 2) return;
      const score = Object.keys(mapColumns(t.headers).map).length * 100 + t.headers.length;
      if (!best || score > best.score) best = { score, delimiter: d, table: t };
    });
    return best ? Object.assign({ delimiter: best.delimiter }, best.table) : null;
  }

  /* ---------- columnas ---------- */
  const FIELDS = [
    ['numero', 'Número de reclamo', ['reclamo', 'no reclamo', 'num reclamo', 'nro reclamo', 'numero reclamo', 'numero de reclamo', 'siniestro', 'no siniestro', 'num siniestro', 'nro siniestro', 'numero siniestro', 'numero de siniestro', 'expediente']],
    ['polizaNumero', 'Número de póliza', ['poliza', 'no poliza', 'num poliza', 'nro poliza', 'numero poliza', 'numero de poliza', 'n poliza']],
    ['ramoCodigo', 'Ramo de la aseguradora', ['ramo', 'cod ramo', 'codigo ramo', 'linea de negocio']],
    ['cliente', 'Cliente o asegurado', ['asegurado', 'nombre asegurado', 'nombre del asegurado', 'cliente', 'nombre cliente', 'contratante', 'tomador']],
    ['placa', 'Placa', ['placa', 'no placa', 'numero placa', 'placa vehiculo']],
    ['fechaSiniestro', 'Fecha del siniestro', ['fecha siniestro', 'fec siniestro', 'fecha de siniestro', 'fecha del siniestro', 'fecha ocurrencia', 'fecha de ocurrencia', 'fec ocurrencia', 'fecha accidente', 'fecha evento']],
    ['fechaReporte', 'Fecha de reporte', ['fec graba', 'fecha graba', 'fecha grabacion', 'fecha reporte', 'fecha de reporte', 'fec reporte', 'fecha aviso', 'fecha de aviso', 'fec aviso', 'fecha reclamo', 'fecha de reclamo']],
    ['tipo', 'Tipo de siniestro', ['cobertura', 'cobertura afectada', 'causa', 'causa siniestro', 'causa del siniestro', 'tipo siniestro', 'tipo de siniestro', 'tipo reclamo', 'tipo de reclamo']],
    ['estadoReportado', 'Estado según la aseguradora', ['estado', 'estado reclamo', 'estado siniestro', 'estado del siniestro', 'estatus', 'status', 'situacion']],
    ['reserva', 'Reserva', ['reserva', 'monto reserva', 'valor reserva', 'reserva pendiente', 'reserva actual']],
    ['montoReclamado', 'Monto reclamado', ['monto reclamado', 'valor reclamado', 'importe reclamado', 'reclamado']],
    ['montoIndemnizado', 'Indemnización', ['indemnizacion', 'monto indemnizado', 'valor indemnizado', 'monto pagado', 'valor pagado', 'monto aprobado']],
    ['descripcion', 'Descripción', ['descr siniestro', 'descripcion siniestro', 'descripcion del siniestro', 'descripcion', 'desc siniestro', 'narrativa', 'relato', 'detalle', 'observaciones', 'observacion']]
  ].map(([key, label, names]) => ({ key, label, names }));
  const DATES = ['fechaSiniestro', 'fechaReporte'], AMOUNTS = ['reserva', 'montoReclamado', 'montoIndemnizado'];
  // Only an exact heading is accepted. A column that merely resembles a field
  // ("TIPO" is the vehicle type) is listed for the person to decide.
  function mapColumns(headers) {
    const nh = headers.map(norm), map = {}, used = {};
    FIELDS.forEach(f => {
      for (const name of f.names) {
        const i = nh.findIndex((h, j) => h === name && !used[j]);
        if (i >= 0) { map[f.key] = i; used[i] = true; break; }
      }
    });
    return { map, unmapped: headers.filter((_, i) => !used[i]) };
  }

  /* ---------- valores ---------- */
  const MONTHS = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 };
  function iso(y, m, d) {
    y = +y; m = +m; d = +d; if (y < 100) y += 2000;
    const t = new Date(Date.UTC(y, m - 1, d));
    return y >= 1990 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
  }
  function dateParts(v) {
    const s = txt(v).replace(/[T ]\d{1,2}:\d{2}.*$/, ''); let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return { value: iso(m[1], m[2], m[3]) };
    if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return { value: iso(m[1], m[2], m[3]) };
    if ((m = s.match(/^(\d{1,2})[-/. ]([a-záéíóú]{3,})\.?[-/. ](\d{2}|\d{4})$/i))) return { value: iso(m[3], MONTHS[norm(m[2]).slice(0, 3)] || 0, m[1]) };
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) return { a: +m[1], b: +m[2], y: m[3] };
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 32000 && +s < 74000) return { value: new Date(Math.round((+s - 25569) * 86400000)).toISOString().slice(0, 10) };
    return { value: '' };
  }
  // Day/month order belongs to the whole column: one 13th day settles the rest.
  function dateOrder(values) {
    let dmy = 0, mdy = 0;
    values.forEach(v => { const p = dateParts(v); if (p.a > 12) dmy++; if (p.b > 12) mdy++; });
    return dmy && mdy ? 'mixto' : mdy ? 'mdy' : 'dmy';
  }
  function readDate(v, order) {
    const p = dateParts(v); if (p.y === undefined) return p.value;
    if (order === 'mixto' && p.a <= 12 && p.b <= 12) return '';
    return (order === 'mdy' || (order === 'mixto' && p.b > 12)) ? iso(p.y, p.a, p.b) : iso(p.y, p.b, p.a);
  }
  function readAmount(v) {
    let s = txt(v).replace(/^(q|gtq|cop|us\$|usd|\$)\.?\s*/i, '').replace(/\s/g, ''); if (!s) return null;
    if (!/^-?[\d.,]+$/.test(s)) return NaN;
    const c = s.lastIndexOf(','), p = s.lastIndexOf('.');
    if (c >= 0 && p >= 0) s = c > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (c >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(s) || /^-?\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }
  const typedOk = (cells, map) => DATES.every(k => map[k] === undefined || !cells[map[k]] || dateParts(cells[map[k]]).value !== '') &&
    AMOUNTS.every(k => map[k] === undefined || !Number.isNaN(readAmount(cells[map[k]])));
  // An unquoted comma inside the description pushes later cells to the right.
  // Put it back only when every typed column then reads correctly.
  function align(cells, headers, map, delimiter) {
    const extra = cells.length - headers.length;
    if (extra <= 0) {
      if (extra < 0 && Object.keys(map).some(k => map[k] >= cells.length)) return { cells, error: 'Faltan celdas en esta fila' };
      return { cells };
    }
    if (cells.slice(headers.length).every(c => !c)) return { cells: cells.slice(0, headers.length) };
    const at = map.descripcion; if (at === undefined) return { cells, error: 'La fila tiene más celdas que columnas' };
    const joined = cells.slice(0, at).concat(cells.slice(at, at + extra + 1).join(delimiter === ',' ? ', ' : delimiter), cells.slice(at + extra + 1));
    const proof = DATES.concat(AMOUNTS).some(k => map[k] > at && joined[map[k]]) || at === headers.length - 1;
    return proof && typedOk(joined, map) ? { cells: joined, repaired: true } : { cells, error: 'Las celdas de esta fila están desplazadas' };
  }

  /* ---------- vínculo con cliente y vigencia ---------- */
  const start = p => txt(p.vigenciaInicio || p.vigenciaIni).slice(0, 10), finish = p => txt(p.vigenciaFin).slice(0, 10);
  const core = v => { const g = txt(v).match(/\d+/g) || []; return g.map(x => x.replace(/^0+(?=.)/, '')).sort((a, b) => b.length - a.length)[0] || ''; };
  function policyCandidates(rec, ctx) {
    const pool = ctx.policies.filter(p => String(p.aseguradoraId) === String(ctx.insurerId) && txt(p.pais).toUpperCase() === ctx.country);
    const want = noZeros(rec.polizaNumero); if (!want) return { rows: [], exact: false };
    let rows = pool.filter(p => noZeros(p.numero) === want);
    if (!rows.length && rec.ramoCodigo) rows = pool.filter(p => alnum(p.numero) === alnum(rec.ramoCodigo + rec.polizaNumero) || (alnum(p.numero).startsWith(alnum(rec.ramoCodigo)) && noZeros(alnum(p.numero).slice(alnum(rec.ramoCodigo).length)) === want));
    if (rows.length) return { rows, exact: true };
    const c = core(rec.polizaNumero);
    return { rows: c.length >= 4 ? pool.filter(p => core(p.numero) === c) : [], exact: false };
  }
  const sameName = (a, b) => { const A = norm(a).split(' ').filter(x => x.length > 2), B = norm(b).split(' ').filter(x => x.length > 2); const n = A.filter(x => B.includes(x)).length; return !!A.length && !!B.length && n >= Math.min(2, A.length, B.length); };
  const covers = (p, date) => !!(date && start(p) && finish(p) && start(p) <= date && date <= finish(p));
  // Every check is made on the edition that will be stored. A hand-picked one is
  // checked from zero: what was true of another edition proves nothing about it.
  function link(rec, ctx, policyId) {
    const found = policyCandidates(rec, ctx), notes = [];
    const candidates = found.rows.slice().sort((a, b) => start(b).localeCompare(start(a)));
    if (!candidates.length) return { candidates, policy: null, notes: ['No hay una póliza con ese número en esta aseguradora y país'] };
    const covering = rec.fechaSiniestro ? candidates.filter(p => covers(p, rec.fechaSiniestro)) : [];
    const chosen = policyId ? candidates.find(p => String(p.id) === String(policyId)) || null : null;
    const outside = !!(chosen && rec.fechaSiniestro && !covers(chosen, rec.fechaSiniestro));
    if (!rec.fechaSiniestro) notes.push('Sin fecha del siniestro no se puede elegir la vigencia');
    else if (outside) notes.push(start(chosen) && finish(chosen) ? 'La vigencia elegida no cubre la fecha del siniestro. Elige otra, o registra primero la que corresponde' : 'La vigencia elegida no tiene fechas de inicio y fin: complétalas en la póliza');
    else if (!covering.length) notes.push('Ninguna vigencia registrada cubre la fecha del siniestro');
    else if (covering.length > 1 && !chosen) notes.push('Más de una vigencia cubre la fecha del siniestro');
    const policy = chosen || (covering.length === 1 ? covering[0] : null);
    const checked = policy || (new Set(candidates.map(p => String(p.clienteId))).size === 1 ? candidates[0] : null);
    if (checked) {
      const client = ctx.clients.find(c => String(c.id) === String(checked.clienteId));
      const plates = ctx.vehicles.filter(v => policy && String(policy.id) === String(v.polizaId)).map(v => alnum(v.placa)).filter(Boolean);
      const nameOk = rec.cliente && client ? sameName(rec.cliente, client.nombre) : null, plateOk = rec.placa && plates.length ? plates.includes(alnum(rec.placa)) : null;
      if (nameOk === false) notes.push('El asegurado del reporte no coincide con el cliente de la póliza');
      if (plateOk === false) notes.push('La placa del reporte no está en esta vigencia de la póliza');
      if (!found.exact && !nameOk && !plateOk) notes.push('El número de póliza coincide solo en parte');
    }
    return { candidates, policy, notes, outside };
  }

  /* ---------- revisión ---------- */
  const hash = s => { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619); b = Math.imul(b ^ s.charCodeAt(i), 2654435761); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  const claimKey = (rec, ctx) => [ctx.insurerId, ctx.country, alnum(rec.ramoCodigo), noZeros(rec.polizaNumero), noZeros(rec.numero)].join('|');
  const externalNumber = c => txt(c.numeroAseguradora || (/^SIN-/i.test(txt(c.numero)) ? '' : c.numero));
  const STATE = { reportado: 'Reportado', 'en analisis': 'En análisis', 'en tramite': 'En análisis', 'en proceso': 'En análisis', documentacion: 'Documentación', 'pendiente documentos': 'Documentación', aprobado: 'Aprobado', pagado: 'Pagado', indemnizado: 'Pagado', rechazado: 'Rechazado', declinado: 'Rechazado' };
  const COMPARED = [['estadoReportado', 'Estado según la aseguradora'], ['reserva', 'Reserva'], ['montoReclamado', 'Monto reclamado'], ['montoIndemnizado', 'Indemnización'], ['fechaSiniestro', 'Fecha del siniestro'], ['fechaReporte', 'Fecha de reporte'], ['descripcion', 'Descripción'], ['tipo', 'Tipo']];
  const FINAL = ['aprobado', 'pagado', 'rechazado'];
  /* ctx: {insurerId,country,policies,clients,vehicles,claims}; choices: {line:{policyId,claimId,approved,skip}} */
  function review(parsed, map, ctx, choices) {
    const order = {}; DATES.forEach(k => { order[k] = map[k] === undefined ? 'dmy' : dateOrder(parsed.rows.map(r => r.cells.length === parsed.headers.length ? r.cells[map[k]] : '')); });
    const seen = {};
    return parsed.rows.map(row => {
      const choice = (choices || {})[row.line] || {}, a = align(row.cells, parsed.headers, map, parsed.delimiter), errors = [], rec = {};
      const out = { line: row.line, rec, errors, notes: [], candidates: [], diffs: [], policy: null, client: null, claim: null, repaired: !!a.repaired };
      if (a.error) { errors.push(a.error); out.status = 'bloqueado'; return out; }
      FIELDS.forEach(f => {
        if (map[f.key] === undefined) return; const raw = txt(a.cells[map[f.key]]);
        if (DATES.includes(f.key)) { rec[f.key] = raw ? readDate(raw, order[f.key]) : ''; if (raw && !rec[f.key]) errors.push(f.label + ' no válida: ' + raw); }
        else if (AMOUNTS.includes(f.key)) { rec[f.key] = readAmount(raw); if (Number.isNaN(rec[f.key])) { errors.push(f.label + ' no es un monto: ' + raw); rec[f.key] = null; } }
        else rec[f.key] = raw;
      });
      if (!rec.numero) errors.push('Falta el número de reclamo');
      if (!rec.polizaNumero) errors.push('Falta el número de póliza');
      if (rec.numero && !/\d/.test(rec.numero)) errors.push('El número de reclamo no tiene dígitos: revisa la columna elegida');
      if (!rec.fechaSiniestro && !rec.fechaReporte && !errors.some(e => /no válida/.test(e))) errors.push('Falta la fecha del siniestro o la de reporte');
      if (rec.fechaSiniestro && rec.fechaReporte && rec.fechaReporte < rec.fechaSiniestro) errors.push('La fecha de reporte es anterior al siniestro');
      const key = claimKey(rec, ctx); out.key = key;
      if (rec.numero && seen[key]) errors.push('Repetido en el archivo: ya está en la fila ' + seen[key]); else if (rec.numero) seen[key] = row.line;
      if (errors.length) { out.status = 'bloqueado'; return out; }
      const l = link(rec, ctx, choice.policyId); out.candidates = l.candidates; out.notes.push(...l.notes);
      out.policy = l.policy;
      out.client = out.policy && ctx.clients.find(c => String(c.id) === String(out.policy.clienteId)) || null;
      if (out.policy && !out.client) out.notes.push('La póliza no tiene un cliente disponible');
      const familyIds = l.candidates.map(p => String(p.id));
      const same = ctx.claims.filter(c => noZeros(externalNumber(c)) === noZeros(rec.numero) && externalNumber(c) && (String(c.aseguradoraId) === String(ctx.insurerId)) && (!c.polizaId || familyIds.includes(String(c.polizaId)) || !familyIds.length));
      const near = same.length || !out.policy ? [] : ctx.claims.filter(c => !externalNumber(c) && familyIds.includes(String(c.polizaId)) && (!c.fechaSiniestro || !rec.fechaSiniestro || c.fechaSiniestro === rec.fechaSiniestro));
      out.nearby = near;
      if (same.length > 1) { errors.push('Hay más de un reclamo registrado con este número'); out.status = 'bloqueado'; return out; }
      out.claim = same[0] || near.find(c => String(c.id) === String(choice.claimId)) || null;
      if (near.length && !out.claim && choice.claimId !== 'nuevo') out.notes.push('La póliza ya tiene un reclamo sin número de la aseguradora: indica si es el mismo');
      if (out.claim) {
        out.diffs = COMPARED.filter(([k]) => rec[k] !== undefined && rec[k] !== null && rec[k] !== '').map(([k, label]) => ({ key: k, label, before: out.claim[k] === undefined || out.claim[k] === null ? '' : out.claim[k], after: rec[k] })).filter(d => String(d.before) !== String(d.after) && !(typeof d.after === 'number' && d.before !== '' && Number(d.before) === d.after));
        if (!externalNumber(out.claim)) out.diffs.unshift({ key: 'numeroAseguradora', label: 'Número de la aseguradora', before: '', after: rec.numero });
        if (out.policy && out.claim.polizaId && String(out.claim.polizaId) !== String(out.policy.id)) out.notes.push('El reclamo registrado está en otra vigencia; no se cambiará');
      }
      // Outside its dates a claim is never created, not even with approval.
      const pendingChoice = !out.policy || !out.client || (l.outside && !out.claim) || (near.length && !out.claim && choice.claimId !== 'nuevo');
      if (pendingChoice) out.status = 'revisar';
      else if (out.claim && !out.diffs.length) out.status = 'sin_cambios';
      else if (out.notes.length && !choice.approved) out.status = 'confirmar';
      else out.status = out.claim ? 'actualizar' : 'crear';
      return out;
    });
  }
  const savable = r => r.status === 'crear' || r.status === 'actualizar';

  function mutations(r, ctx, meta) {
    const rec = r.rec, now = meta.now, p = r.policy, stamp = now.slice(0, 16).replace('T', ' ');
    const source = { archivo: meta.file, fila: r.line, importadoEn: now };
    let claim;
    if (r.claim) {
      const payload = { actualizado: now.slice(0, 10), origenImportacion: source };
      r.diffs.forEach(d => { payload[d.key] = d.after; });
      payload.bitacora = (r.claim.bitacora || []).concat([{ ts: stamp, user: meta.user, t: 'Actualizado desde el reporte de la aseguradora', d: r.diffs.map(d => d.label).join(', ') }]);
      claim = { action: 'update', collection: 'reclamos', id: r.claim.id, payload };
    } else {
      const id = 'recimp_' + hash(r.key);
      const reported = STATE[norm(rec.estadoReportado)] || 'Reportado';
      claim = { action: 'insert', collection: 'reclamos', id, payload: {
        id, pais: ctx.country, polizaId: p.id, clienteId: p.clienteId, aseguradoraId: p.aseguradoraId, asesorId: p.asesorId, ramo: p.ramo || '',
        numero: rec.numero, numeroAseguradora: rec.numero, ramoAseguradora: rec.ramoCodigo || '', polizaReportada: rec.polizaNumero, tipo: rec.tipo || 'Reclamo',
        // A final status needs its reason and amount; it is recorded as reported
        // and a person closes the claim in its file.
        estado: FINAL.includes(norm(reported)) ? 'En análisis' : reported, estadoReportado: rec.estadoReportado || '',
        fecha: rec.fechaReporte || rec.fechaSiniestro, fechaReporte: rec.fechaReporte || '', fechaSiniestro: rec.fechaSiniestro || '',
        reserva: rec.reserva === undefined ? null : rec.reserva, montoReclamado: rec.montoReclamado === undefined ? null : rec.montoReclamado,
        montoIndemnizado: rec.montoIndemnizado === undefined ? null : rec.montoIndemnizado, montoAprobado: 0,
        descripcion: rec.descripcion || '', placaReportada: rec.placa || '', importado: true, origenImportacion: source,
        bitacora: [{ ts: stamp, user: meta.user, t: 'Reclamo importado', d: 'Reporte de la aseguradora, fila ' + r.line }], correos: [], docs: [], actualizado: now.slice(0, 10) } };
    }
    const claimRow = r.claim || claim.payload, aid = 'act_' + hash(claim.id + '|' + now);
    return [claim, { action: 'insert', collection: 'actividades', id: aid, payload: { id: aid, pais: claimRow.pais || ctx.country, clienteId: claimRow.clienteId, asesorId: claimRow.asesorId || p.asesorId, tipo: 'siniestro', icon: '🚨', fecha: now.slice(0, 10), titulo: (r.claim ? 'Siniestro actualizado: ' : 'Siniestro importado: ') + rec.numero, detalle: 'Reporte de la aseguradora', reclamoId: claim.id } }];
  }
  // One claim per command: a rejected record never hides or undoes another.
  async function save(rows, ctx, meta, store, progress) {
    const results = [];
    for (const r of rows.filter(savable)) {
      let error = '';
      try {
        const m = mutations(r, ctx, meta); await store.batchDurable(m);
        const back = store.get('reclamos', m[0].id);
        if (!back || txt(externalNumber(back)) !== txt(r.claim ? externalNumber(r.claim) || r.rec.numero : r.rec.numero)) error = 'El servidor no devolvió el registro guardado';
      } catch (e) { error = txt(e && e.message) || 'El servidor no confirmó el guardado'; }
      results.push({ line: r.line, numero: r.rec.numero, kind: r.claim ? 'actualizado' : 'creado', ok: !error, error });
      if (progress) progress(results.length);
    }
    return results;
  }

  /* ---------- pantalla ---------- */
  let state = null;
  const LABEL = { crear: ['Nuevo', 'ok'], actualizar: ['Con cambios', 'info'], sin_cambios: ['Sin cambios', ''], confirmar: ['Por confirmar', 'warn'], revisar: ['Por revisar', 'warn'], bloqueado: ['No se puede cargar', 'danger'] };
  function excel() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'; s.onload = () => window.XLSX ? ok(window.XLSX) : no(new Error('No se pudo abrir el lector de Excel')); s.onerror = () => no(new Error('No se pudo abrir el lector de Excel')); document.head.appendChild(s); });
  }
  async function readFile(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase(), buf = await file.arrayBuffer();
    if (['csv', 'tsv', 'txt'].includes(ext)) { const d = decode(new Uint8Array(buf)); return Object.assign({ encoding: d.encoding }, parse(d.text)); }
    if (!['xlsx', 'xls'].includes(ext)) throw new Error('Usa un archivo CSV o Excel');
    const X = await excel(), wb = X.read(buf, { type: 'array', cellDates: false }); let best = null;
    wb.SheetNames.forEach(n => { const t = table(X.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: false, raw: true, defval: '' })); if (!t) return; const score = Object.keys(mapColumns(t.headers).map).length; if (!best || score > best.score) best = { score, t }; });
    return best && best.t;
  }
  function context() {
    const S = Orbit.store, all = c => S.all(c) || [];
    return { insurerId: state.insurerId, country: state.country, policies: all('polizas'), clients: all('clientes'), vehicles: all('vehiculos'), claims: all('reclamos') };
  }
  // Without the confirmed lists a registered claim would look new.
  async function hydrated(names, limit) {
    const S = Orbit.store, status = () => S._productStatus() || {};
    if (!S || typeof S._productStatus !== 'function' || status().fullHydrationDeferred !== true) return true;
    try { S._ensureCollections(names); } catch (_) { return false; }
    for (const until = Date.now() + limit; Date.now() < until;) {
      const st = status(), failed = st.snapshotErrors || {};
      if (names.some(n => (st.deniedCollections || []).includes(n) || failed[n])) return false;
      if (names.every(n => (st.serverConfirmedCollections || []).includes(n))) return true;
      await new Promise(r => setTimeout(r, 150));
    }
    return false;
  }
  async function open(opts) {
    const country = ['GT', 'CO'].includes(Orbit.pais) ? Orbit.pais : 'GT';
    state = { onDone: opts && opts.onDone, country, insurerId: '', parsed: null, map: {}, choices: {}, file: '', busy: '', filter: 'todos', results: null };
    let back = document.getElementById('ci-back'); if (back) back.remove();
    back = document.createElement('div'); back.id = 'ci-back'; back.className = 'drawer-back open'; back.style.cssText = 'display:grid;place-items:center';
    document.body.appendChild(back); paint();
    const mine = state;
    state.busy = 'Cargando pólizas, clientes y reclamos…'; paint();
    const ok = await hydrated(['reclamos', 'polizas', 'clientes', 'vehiculos', 'aseguradoras'], 30000);
    if (state !== mine) return;
    mine.loadError = ok ? '' : 'No se cargaron todos los datos. Cierra e inténtalo de nuevo: sin ellos no se puede comprobar si un reclamo ya existe.';
    mine.busy = ''; paint();
  }
  function close() { const b = document.getElementById('ci-back'); if (b) b.remove(); const done = state && state.onDone; state = null; if (done) done(); }
  function paint() {
    const back = document.getElementById('ci-back'); if (!back || !state) return;
    const U = Orbit.ui, e = U.esc, S = Orbit.store, s = state, cur = s.country === 'CO' ? 'COP' : 'GTQ';
    const scroll = back.querySelector('[data-body]') ? back.querySelector('[data-body]').scrollTop : 0;
    const rows = s.parsed && s.insurerId && !s.results ? review(s.parsed, s.map, context(), s.choices) : []; s.rows = rows;
    const count = {}; rows.forEach(r => { count[r.status] = (count[r.status] || 0) + 1; });
    const ready = rows.filter(savable), show = s.filter === 'todos' ? rows : rows.filter(r => r.status === s.filter);
    const date = v => v ? U.fmtDate(v) : 'Sin dato', amount = v => v === null || v === undefined ? 'Sin dato' : U.money(v, cur);
    const insurers = (S.all('aseguradoras') || []).filter(a => !a.pais || String(a.pais).toUpperCase() === s.country || [].concat(a.paises || []).includes(s.country)).sort((a, b) => txt(a.nombre).localeCompare(txt(b.nombre)));
    const edition = p => [p.numero, p.ramo, 'vigencia ' + date(start(p)) + ' a ' + date(finish(p))].filter(Boolean).join(' · ');
    const head = `<div class="cgrid"><label class="ce-l">País<select class="o-sel" data-country>${['GT', 'CO'].map(c => `<option value="${c}" ${c === s.country ? 'selected' : ''}>${c === 'GT' ? 'Guatemala' : 'Colombia'}</option>`).join('')}</select></label>
      <label class="ce-l">Aseguradora del reporte<select class="o-sel" data-insurer><option value="">Elige la aseguradora</option>${insurers.map(a => `<option value="${e(a.id)}" ${String(a.id) === s.insurerId ? 'selected' : ''}>${e(a.nombre)}</option>`).join('')}</select></label></div>
      <label class="ce-l" style="margin-top:12px">Reporte de reclamos (CSV o Excel)<input class="o-sel" type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" data-file ${s.loadError || s.busy ? 'disabled' : ''}></label>${s.parsed ? `<p class="muted" style="font-size:12.5px;margin:6px 0 0">${e(s.file)} · ${s.parsed.rows.length} filas</p>` : ''}`;
    const mapping = s.parsed ? `<details ${s.mapOpen || !rows.length || s.map.numero === undefined || s.map.polizaNumero === undefined ? 'open' : ''} data-map-box style="margin-top:14px"><summary style="cursor:pointer;font-weight:700">Columnas reconocidas: ${Object.keys(s.map).length} de ${FIELDS.length} datos</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-top:10px">${FIELDS.map(f => `<label class="ce-l">${f.label}<select class="o-sel" data-map="${f.key}"><option value="-1">No viene en el archivo</option>${s.parsed.headers.map((h, i) => `<option value="${i}" ${s.map[f.key] === i ? 'selected' : ''}>${e(h)}</option>`).join('')}</select></label>`).join('')}</div>
      <p class="muted" style="font-size:12px;margin:10px 0 0">Solo se eligen columnas cuyo nombre es claro. ${s.parsed.duplicated.length ? 'El archivo repite nombres de columna; la segunda lleva (2). ' : ''}La reserva no se usa como monto reclamado.</p></details>` : '';
    const card = r => { const L = LABEL[r.status], choosing = r.candidates.length && r.status !== 'bloqueado' && (!r.policy || (s.choices[r.line] || {}).policyId);
      return `<div class="card" style="padding:13px 15px;display:grid;grid-template-columns:minmax(0,1fr);gap:7px" data-row="${r.line}" data-status="${r.status}">
        <div style="display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap"><b>Reclamo ${e(r.rec.numero || 'sin número')} <span class="muted" style="font-weight:400">· fila ${r.line}</span></b><span class="badge ${L[1]}">${L[0]}</span></div>
        ${r.status === 'bloqueado' ? '' : `<div style="font-size:13px">${r.client ? '<b>' + e(r.client.nombre) + '</b> · ' + e(edition(r.policy)) : 'Póliza reportada: ' + e(r.rec.polizaNumero) + (r.rec.cliente ? ' · ' + e(r.rec.cliente) : '')}</div>
        <div class="muted" style="font-size:12.5px">${e(r.rec.tipo || 'Sin tipo')} · Siniestro: ${date(r.rec.fechaSiniestro)} · Reporte: ${date(r.rec.fechaReporte)} · Reserva: ${amount(r.rec.reserva)} · Reclamado: ${amount(r.rec.montoReclamado)}</div>
        ${r.rec.descripcion ? `<div style="font-size:12.5px;overflow-wrap:anywhere">${e(r.rec.descripcion)}${r.repaired ? ' <span class="muted">(se unió una descripción con comas: compruébala)</span>' : ''}</div>` : ''}`}
        ${r.errors.concat(r.notes).map(n => `<div style="font-size:12.5px;color:var(--${r.errors.includes(n) ? 'danger' : 'warn'})">• ${e(n)}</div>`).join('')}
        ${r.diffs.length ? `<div style="font-size:12.5px">${r.diffs.map(d => `${d.label}: <s class="muted">${e(d.before === '' ? 'sin dato' : d.before)}</s> → <b>${e(d.after)}</b>`).join('<br>')}</div>` : ''}
        ${choosing ? `<label class="ce-l">Póliza y vigencia<select class="o-sel" data-policy="${r.line}"><option value="">Elige la vigencia correcta</option>${r.candidates.map(p => `<option value="${e(p.id)}" ${r.policy && r.policy.id === p.id ? 'selected' : ''}>${e(edition(p))}</option>`).join('')}</select></label>` : ''}
        ${(r.nearby || []).length ? `<label class="ce-l">¿Es un reclamo ya registrado?<select class="o-sel" data-claim="${r.line}"><option value="">Elige una opción</option><option value="nuevo" ${(s.choices[r.line] || {}).claimId === 'nuevo' ? 'selected' : ''}>No, es otro reclamo</option>${r.nearby.map(c => `<option value="${e(c.id)}" ${r.claim && r.claim.id === c.id ? 'selected' : ''}>Sí: ${e([c.numero, c.tipo, c.fecha].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>` : ''}
        ${r.status === 'confirmar' || ((s.choices[r.line] || {}).approved && savable(r)) ? `<label style="font-size:13px;display:flex;gap:8px;align-items:center"><input type="checkbox" data-approve="${r.line}" ${(s.choices[r.line] || {}).approved ? 'checked' : ''}> Lo revisé y es correcto</label>` : ''}
        ${savable(r) ? `<label style="font-size:13px;display:flex;gap:8px;align-items:center"><input type="checkbox" data-include="${r.line}" ${(s.choices[r.line] || {}).skip ? '' : 'checked'}> Incluir al guardar</label>` : ''}</div>`; };
    const selected = ready.filter(r => !(s.choices[r.line] || {}).skip);
    const list = rows.length ? `<div class="tabs" style="margin:16px 0 12px;overflow-x:auto">${[['todos', 'Todos', rows.length]].concat(Object.keys(LABEL).filter(k => count[k]).map(k => [k, LABEL[k][0], count[k]])).map(t => `<div class="tab ${s.filter === t[0] ? 'active' : ''}" data-tab="${t[0]}">${t[1]} (${t[2]})</div>`).join('')}</div><div style="display:grid;grid-template-columns:minmax(0,1fr);gap:10px">${show.slice(0, 200).map(card).join('')}${show.length > 200 ? `<p class="muted">Se muestran 200 de ${show.length}. Usa los filtros para ver los demás.</p>` : ''}</div>` : (s.parsed && !s.insurerId ? '<p class="muted" style="margin-top:14px">Elige la aseguradora para buscar las pólizas.</p>' : '');
    const ok = (s.results || []).filter(r => r.ok), bad = (s.results || []).filter(r => !r.ok);
    const result = s.results ? `<div data-result><h3 style="margin:0 0 8px">${ok.length} ${ok.length === 1 ? 'reclamo guardado y comprobado' : 'reclamos guardados y comprobados'}</h3><p class="muted">${ok.filter(r => r.kind === 'creado').length} nuevos y ${ok.filter(r => r.kind === 'actualizado').length} actualizados. ${s.left ? s.left + ' filas del archivo no se guardaron.' : ''}</p>${bad.map(r => `<div style="color:var(--danger);font-size:13px">• Fila ${r.line}, reclamo ${e(r.numero)}: ${e(r.error)}</div>`).join('')}</div>` : '';
    back.innerHTML = `<div class="card" role="dialog" aria-label="Importar siniestros" style="width:min(920px,96vw);max-height:92vh;padding:0;display:flex;flex-direction:column">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center"><b style="font-family:var(--f-display);font-size:17px">Importar siniestros</b><button class="imp-x" data-close aria-label="Cerrar" ${s.saving ? 'disabled' : ''}>✕</button></div>
      <div data-body style="padding:18px 20px;overflow:auto">${s.results ? result : head + (s.busy ? `<p class="muted" role="status">${e(s.busy)}</p>` : '') + (s.loadError || s.error ? `<p role="alert" style="color:var(--danger)">${e(s.loadError || s.error)}</p>` : '') + mapping + list}</div>
      <div style="padding:14px 20px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;align-items:center;flex-wrap:wrap">${s.results ? '<button class="btn primary" data-close>Ver siniestros</button>' : `<span class="muted" style="margin-right:auto;font-size:12.5px">${rows.length ? (rows.length - selected.length) + ' de ' + rows.length + ' filas no se guardarán' : 'Nada se guarda hasta que lo apruebes.'}</span><button class="btn ghost" data-close ${s.saving ? 'disabled' : ''}>Cancelar</button><button class="btn primary" data-save ${selected.length && !s.saving && !s.busy && !s.loadError ? '' : 'disabled'}>${s.saving ? 'Guardando ' + s.saving : 'Guardar ' + selected.length + (selected.length === 1 ? ' reclamo' : ' reclamos')}</button>`}</div></div>`;
    back.querySelector('[data-body]').scrollTop = scroll;
    const on = (q, ev, f) => back.querySelectorAll(q).forEach(x => x.addEventListener(ev, () => { f(x); }));
    const choose = (line, patch) => { s.choices[line] = Object.assign({}, s.choices[line], patch); paint(); };
    on('[data-close]', 'click', close);
    on('[data-country]', 'change', x => { s.country = x.value; s.insurerId = ''; s.choices = {}; paint(); });
    on('[data-insurer]', 'change', x => { s.insurerId = x.value; s.choices = {}; paint(); });
    on('[data-file]', 'change', async x => {
      const f = x.files[0]; if (!f) return; s.error = ''; s.parsed = null; s.choices = {}; s.busy = 'Leyendo el archivo…'; s.file = f.name; paint();
      try { const p = await readFile(f); if (!p || !p.headers) throw new Error('No se encontró una tabla en el archivo'); s.parsed = p; s.map = mapColumns(p.headers).map; } catch (err) { s.error = txt(err && err.message) || 'No se pudo leer el archivo'; }
      s.busy = ''; if (state === s) paint();
    });
    on('[data-map]', 'change', x => { if (+x.value < 0) delete s.map[x.dataset.map]; else s.map[x.dataset.map] = +x.value; s.choices = {}; s.mapOpen = true; paint(); });
    on('[data-tab]', 'click', x => { s.filter = x.dataset.tab; paint(); });
    on('[data-policy]', 'change', x => choose(x.dataset.policy, { policyId: x.value, approved: false }));
    on('[data-claim]', 'change', x => choose(x.dataset.claim, { claimId: x.value, approved: false }));
    on('[data-approve]', 'change', x => choose(x.dataset.approve, { approved: x.checked }));
    on('[data-include]', 'change', x => choose(x.dataset.include, { skip: !x.checked }));
    on('[data-save]', 'click', async () => {
      if (s.saving) return;
      s.saving = '0 de ' + selected.length; paint();
      const results = await save(selected, context(), { now: new Date().toISOString(), file: s.file, user: 'Equipo' }, S, n => { s.saving = n + ' de ' + selected.length; const b = back.querySelector('[data-save]'); if (b) b.textContent = 'Guardando ' + s.saving; });
      s.left = rows.length - selected.length; s.results = results; s.saving = ''; paint();
    });
  }

  return { open, decode, parse, table, mapColumns, align, readDate, readAmount, dateOrder, review, mutations, save, savable, FIELDS };
})();
