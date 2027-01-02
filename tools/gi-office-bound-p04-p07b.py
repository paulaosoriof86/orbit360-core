#!/usr/bin/env python3
"""Native P09b deterministic provider adapter; returns scope-bound proposals, never raw values."""
from pathlib import Path
from hashlib import sha1, sha256
import importlib.util, json, sys, re, contextlib, io, zipfile

ROOT=Path(__file__).resolve().parent
OWNERS={
 'pdf':('orbit360-extract-pdf-manifest-p07b.py','613bf4f56d54b21e422539c3ee7afd56d47717f9'),
 'excel':('orbit360-inspect-excel-p04.py','6de2999c733b070a80e15efe84be41a8cc0a2fd0'),
 'rules':('orbit360-extract-excel-rule-facts-p06b.py','2f1b5061bb644c6e5313036fd332408a0d120ccf')
}
IDENTITY='gi-office-p04-p07b-bound-20261225.1'
SCOPE=('tenantId','pais','aseguradoraId','documentId','sourceHash','fileRef')
def check(condition,code):
 if not condition: raise ValueError(code)
def owner(k):
 name,expected=OWNERS[k]
 p=ROOT/name; data=p.read_bytes()
 check(sha1(b'blob %d\0'%len(data)+data).hexdigest()==expected,'PARSER_SOURCE_DRIFT')
 spec=importlib.util.spec_from_file_location('gi_original_'+k,p)
 mod=importlib.util.module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod)
 return mod
def digest(p): return sha256(p.read_bytes()).hexdigest()
def exact_scope(ref):
 check(isinstance(ref,dict) and all(isinstance(ref.get(k),str) and ref[k] and ref[k]==ref[k].strip() for k in SCOPE),'SCOPE_REQUIRED')
 check(ref['pais'] in ('GT','CO') and re.fullmatch(r'[a-f0-9]{64}',ref['sourceHash']) and re.fullmatch(r'[A-Za-z0-9_-]{20,}',ref['fileRef']),'SCOPE_INVALID')
 check(ref['documentId']=='office_'+ref['sourceHash'],'DOCUMENT_ID_DRIFT')
 return {k:ref[k] for k in SCOPE}
def parse(path,ref):
 sc=exact_scope(ref)
 check(path.is_file() and 0<path.stat().st_size<=15*1024*1024 and digest(path)==sc['sourceHash'],'FILE_HASH_OR_SIZE')
 ext=path.suffix.lower()
 base={**sc,'parserVersion':IDENTITY,'confidence':0,'dimensiones':{'pais':sc['pais']},
       'flags':{'containsRawPayload':False,'containsCustomerPayload':False,'containsSecrets':False,'containsBytes':False,'containsBase64':False,'embeddedContentExecuted':False,'macrosExecuted':False,'formulasExecuted':False,'externalLinksFollowed':False},
       'approved':False,'enabled':False,'writeAllowed':False,'requiresHumanValidation':True,'warnings':['CONOCIMIENTO_REQUIERE_VALIDACION']}
 hints={**sc,'moneda':'GTQ' if sc['pais']=='GT' else 'COP'}
 if ext=='.pdf':
  out=owner('pdf').inspect_pdf(path,'training',False,[],hints)
  check(out['sourceHash']==sc['sourceHash'] and out['documentId']==sc['documentId'] and out['file']['fileRef']==sc['fileRef'],'PDF_SOURCE_DRIFT')
  pages=out.get('pages') or []
  check(out.get('pageCount')==len(pages) and 0<len(pages)<=250,'PDF_PAGE_LIMIT_OR_INCOMPLETE')
  evidence=[{'number':p['number'],'blank':p['blank'],'contentChars':int(p['contentChars']),'tableCount':int(p['tableCount']),'blockCount':len(p.get('blocks') or [])} for p in pages]
  check(sum(p['contentChars'] for p in evidence if not p['blank'])>0,'PDF_OCR_REQUIRED')
  return {**base,'mediaKind':'pdf','pages':evidence,'pageCount':len(evidence),'contentPageCount':sum(not p['blank'] for p in evidence),'textChars':sum(p['contentChars'] for p in evidence),'sectionCount':len(out.get('sections') or []),'tableCount':sum(p['tableCount'] for p in evidence),'parser':{'ocrExecuted':False,'provider':'P07b','version':IDENTITY},'warnings':base['warnings']+(['OCR_PENDIENTE_PAGINAS_SIN_TEXTO'] if any(p['blank'] for p in evidence) else [])}
 if ext in ('.xlsx','.xlsm'):
  # The deployed Drive reader has a 512 MiB memory limit; cap the archive
  # before either original parser opens XML. Never extract to filesystem.
  with zipfile.ZipFile(path) as archive:
   entries=archive.infolist();names=[x.filename for x in entries]
   check(len(entries)<=5000 and len(names)==len(set(names)) and sum(x.file_size for x in entries)<=100*1024*1024 and
         all(not (x.flag_bits&1) and x.file_size<=20*1024*1024 and not '\\' in x.filename and not x.filename.startswith('/') and '..' not in x.filename.split('/') for x in entries),'EXCEL_ARCHIVE_LIMIT_OR_AMBIGUITY')
  inv=owner('excel').inspect_workbook(path); facts=owner('rules').inspect_workbook(path,'training',hints)
  check(inv.get('ok') is True and inv.get('sourceHash')==sc['sourceHash'] and facts.get('document',{}).get('sourceHash')==sc['sourceHash'] and facts['document'].get('id')==sc['documentId'] and facts['document'].get('tenantId')==sc['tenantId'] and facts['document'].get('aseguradoraId')==sc['aseguradoraId'],'EXCEL_SOURCE_DRIFT')
  check(inv.get('macrosExecuted') is False and inv.get('formulasExecuted') is False and inv.get('containsCellValues') is False,'EXCEL_UNSAFE')
  sheets=inv.get('worksheets') or []
  check(0<len(sheets)<=200 and len(sheets)==facts['workbook']['sheetCount'],'EXCEL_SHEET_LIMIT_OR_INCOMPLETE')
  check(all('rowCount' in s and 'columnCount' in s and 'HOJA_XML_NO_ENCONTRADA' not in s.get('warnings',[]) for s in sheets) and
        len(facts.get('sheets',[]))==len(sheets) and all(not any('NOT_FOUND' in w for w in s.get('warnings',[])) for s in facts['sheets']),'EXCEL_SHEET_CONTENT_NOT_READ')
  # Expose structural counts and references, no sheet labels, formulas, values or names.
  safe=[]
  for i,s in enumerate(sheets):
   columns={k:int(s.get(k) or 0) for k in ('rowCount','columnCount','formulaCount','numericConstantCount','textConstantCount','dataValidationCount')}
   safe.append({'name':'Hoja '+str(i+1),'index':i,'visibility':s.get('visibility','visible'),'usedRange':s.get('usedRange','') if re.fullmatch(r'[A-Z0-9:$]+',s.get('usedRange','')) else '',**columns})
  summary=facts['summary']
  wb={'format':ext[1:],'workbookFingerprint':inv['workbookFingerprint'],'dateSystem':inv.get('dateSystem','1900'),'calculationMode':inv.get('calculationMode','unknown'),'hasMacros':bool(inv.get('hasMacros')),'externalLinkCount':int(inv.get('externalLinkCount') or 0),'connectionCount':int(inv.get('connectionCount') or 0),'worksheets':safe,'parser':{'provider':'P04/P06b','version':IDENTITY}}
  return {**base,'mediaKind':'spreadsheet','workbook':wb,'sheetCount':len(safe),'factCount':int(summary['factCount']),'numericFactCount':int(summary['numericFactCount']),'formulaCount':int(summary['formulaCount']),'tableCount':int(summary['tableCount']),'parser':{'provider':'P04/P06b','version':IDENTITY,'ocrExecuted':False},'warnings':base['warnings']+(['MACROS_DETECTED_NOT_EXECUTED'] if wb['hasMacros'] else [])+(['EXTERNAL_LINKS_BLOCKED'] if wb['externalLinkCount'] else [])}
 raise ValueError('FORMAT_REQUIRES_AUTHORIZED_PARSER')
if __name__=='__main__':
 try:
  if sys.argv[1:]==['--probe']:
   with contextlib.redirect_stdout(io.StringIO()):
    for k in OWNERS:owner(k)
   print(json.dumps({'ok':True,'version':IDENTITY}));raise SystemExit(0)
  check(len(sys.argv)==3,'ARGUMENTS')
  # Existing parser libraries may log diagnostics: suppress them, never mix raw content with the JSON contract.
  with contextlib.redirect_stdout(io.StringIO()):
   result=parse(Path(sys.argv[1]),json.loads(sys.argv[2]))
  print(json.dumps(result,ensure_ascii=False,separators=(',',':')))
 except Exception as e:
  code=str(e)
  print(json.dumps({'ok':False,'code':code if re.fullmatch(r'[A-Z0-9_]{1,100}',code) else 'DETERMINISTIC_PARSER_FAILED','writeAllowed':False}),file=sys.stderr)
  raise SystemExit(2)
