#!/usr/bin/env python3
"""GI CD01: prepare the read-only certification of the retained insurer editor.
Successor of GI_CD01_SUCESION_ACCESS04.py. The six ACCESS04 bindings are now
absent, so they are created again with a new deadline; then the installed
trigger is re-pinned (head, tree, verifier blob, window) and the successor
Preview host is authorized for sign-in. No build dispatch, Hosting write, role
change, secret or data access. Exact preimages; any drift is a HOLD.
"""
import argparse
import collections
import copy
import datetime as dt
import hashlib
import json
import shutil
from urllib import request, error
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest

PROJECT = 'ays-orbit-360-lab'
ACCOUNT_SHA256 = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
ACCOUNT = ''
SA = 'serviceAccount:gi-cd01-hosting@ays-orbit-360-lab.iam.gserviceaccount.com'
BUCKET = 'ays-orbit360-firestore-private-backup-646761409743'
TRIGGER_URL = 'https://cloudbuild.googleapis.com/v1/projects/ays-orbit-360-lab/locations/global/triggers/cecfc017-3cfd-4f0c-9e92-0526d23a4bb4'
AUTH_URL = 'https://identitytoolkit.googleapis.com/admin/v2/projects/ays-orbit-360-lab/config'
TRIGGER = 'cecfc017-3cfd-4f0c-9e92-0526d23a4bb4'
OLD = '2026-12-10T19:04:10Z'
START = '2026-12-31T21:45:00Z'
END = '2027-01-03T06:00:00Z'
DECISION = 'DIRECTION-CARD-20261231-GI-CERTIFY'
D = 'a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880'
S = '70f5ea6ad1bfae7eec113e6bf9ad38c6a025b271'
PB = '6bc7eaf7-d93c-4d89-a57e-40c651d1c196'
VB = '12ab0ca9-fe32-47ea-b047-c87e5337ccee'
P = f'i66/packages/focal-hosting/{D}/{S}/{PB}/'
V = f'i66/preview/focal-hosting/{D}/{PB}/{VB}/'
OBJECTS = {
    P + f'artifacts-{PB}.json': '1795982547055689',
    P + 'gi-i66-exact-package.tar.gz': '1795982546619032',
    P + 'gi-i66-exact-package.sha256': '1795982546761368',
    P + 'gi-i66-cloud-build-worker-proof.json': '1795982546912849',
    V + f'artifacts-{VB}.json': '1795982768965003',
    V + 'gi-i66-cloud-preview-proof.json': '1795982768423474',
    V + 'gi-i66-cloud-preview-before.json': '1795982768558480',
    V + 'gi-i66-cloud-preview-after.json': '1795982768689387',
    V + 'gi-i66-preview-package-readback.json': '1795982768828439',
    'i66/github-artifact-staging/14873426438/7cb782848a45083047c4899bc30c13bf5be46429607e42597d09342becfc9acc/archive.zip': '1795598973795028',
    f'i66/package-locks/focal-hosting/{D}.json': '1795982546069680',
    f'i66/preview-locks/focal-hosting/{D}/gi-i66-rc-e4-a04f3f676aba.json': '1795982708602091',
    f'i66/cloud-build-logs/log-{PB}.txt': '1795982547484724',
    f'i66/cloud-build-logs/log-{VB}.txt': '1795982769449140',
}
ROLES = ['roles/logging.logWriter', f'projects/{PROJECT}/roles/giCd01HostingPublisher', 'roles/firebasehosting.viewer']
OBJECT_ROLE = f'projects/{PROJECT}/roles/giCd01ArtifactRead'
ROOT = Path.home() / '.gi-cd01-certify-20261231'
ORIGIN_HOST = 'ays-orbit-360-lab--gi-i66-rc-e4-a04f3f676aba-pzihsfoo.web.app'
PREVIEW_TOOL = 'tools/gravicentra-i6-6-cloud-build-preview.cjs'
OLD_HEAD, OLD_TREE = '4ba40b2a1a25df1f51fdd771aac2fb89e21d563c', '30de37da7aba3ca5ced01742a197e1c87382489b'
OLD_BLOB = '1329d3a6ebd98546acc17a6b98ada2e221fde8f1'
OLD_WINDOW = "notBefore:'2026-12-09T22:05:38Z',expiresAt:'2026-12-10T19:04:10Z'"
ARGS_SHA = ['ecb54b52af2c218f','8e3c081d66fbfdb7','0c3603e13e24a40b','6bbeddf736661e70','13cda25ba0c5144f','edd4a042676d6492','51045813cadc6715','bcc10cae03ae2bbf']
SCOPES = ('bucket', 'project')

class Hold(RuntimeError): pass

def need(ok, msg):
    if not ok:
        raise Hold(msg)

def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')

def digest(x):
    return hashlib.sha256(x).hexdigest()

def key(b):
    return canonical({**b, 'members': sorted(b['members'])})

def counts(bs):
    return collections.Counter(key(b) for b in bs)

def body_equal(a, b):
    return (counts(a.get('bindings', [])) == counts(b.get('bindings', [])) and
            {k:v for k,v in a.items() if k not in ('etag','version','bindings')} ==
            {k:v for k,v in b.items() if k not in ('etag','version','bindings')})

def grants(expiry):
    te = f'request.time < timestamp("{expiry}")'
    project = [dict(role=r, members=[SA], condition=dict(title='GI_CD01_ACCESS04_CERTIFY', description='Order 07 ACCESS04 temporary read-only certification', expression=te)) for r in ROLES]
    names = list(OBJECTS)
    bucket = []
    for i, group in enumerate((names[:5], names[5:10], names[10:]), 1):
        expr = te + ' && resource.type == "storage.googleapis.com/Object" && (' + ' || '.join('resource.name == "projects/_/buckets/'+BUCKET+'/objects/'+n+'"' for n in group) + ')'
        need(len(expr)<2048 and expr.count('||')+expr.count('&&')<=12, 'CONDITION_LIMIT')
        bucket.append(dict(role=OBJECT_ROLE,members=[SA],condition=dict(title=f'GI_CD01_ACCESS04_OBJECTS_{i}',description='Only retained objects for Order 07 certification',expression=expr)))
    return {'project':project,'bucket':bucket}

BEFORE, AFTER = grants(OLD), grants(END)

def principal_bindings(p):
    return [b for b in p['bindings'] if SA in b.get('members', [])]

def state(scope,p):
    c=counts(principal_bindings(p))
    if c==counts(BEFORE[scope]): return 'EXPIRED_ORIGINAL'
    if c==counts(AFTER[scope]): return 'SUCCESSOR'
    if not c: return 'ABSENT'
    return 'DRIFT'

def transform(scope,p,mode):
    expected = [] if mode=='apply' else AFTER[scope]
    target = AFTER[scope] if mode=='apply' else []
    need(counts(principal_bindings(p)) == counts(expected), 'FOCAL_DRIFT_'+scope)
    titles={b['condition']['title'] for b in AFTER[scope]}
    need(not any(b.get('condition',{}).get('title') in titles and SA not in b.get('members',[]) for b in p['bindings']), 'TITLE_COLLISION_'+scope)
    q=copy.deepcopy(p); drop={key(b) for b in expected}
    q['bindings']=[b for b in q['bindings'] if key(b) not in drop]+copy.deepcopy(target)
    q['version']=3
    need(bool(q.get('etag')), 'ETAG_MISSING_'+scope)
    need(counts(principal_bindings(q))==counts(target), 'DELTA_INCORRECT_'+scope)
    need(counts([b for b in p['bindings'] if SA not in b.get('members',[])])==counts([b for b in q['bindings'] if SA not in b.get('members',[])]), 'UNRELATED_BINDING_CHANGED')
    return q

def command(args,windows=None,which=shutil.which):
    if not (os.name=='nt' if windows is None else windows): return list(args)
    exe=which(args[0]); need(exe,'COMMAND_ABSENT_'+args[0])
    if args[0]!='gcloud': return [exe,*args[1:]]
    sdk=Path(exe).resolve().parent.parent; entry=sdk/'lib'/'gcloud.py'; need(entry.is_file(),'GCLOUD_ENTRY_ABSENT')
    py=sdk/'platform'/'bundledpython'/'python.exe'
    return [str(py) if py.is_file() else sys.executable,str(entry),*args[1:]]

def gc(*args):
    p=subprocess.run(command(['gcloud', *args, '--project='+PROJECT, '--account='+ACCOUNT, '--format=json', '--quiet']), capture_output=True, text=True, timeout=180)
    if p.returncode: raise Hold('GCLOUD_FAILED '+ ' '.join(args[:3])+' '+p.stderr.strip()[-350:])
    return json.loads(p.stdout) if p.stdout.strip() else None

def policy(scope):
    if scope=='project': return gc('projects','get-iam-policy',PROJECT)
    return gc('storage','buckets','get-iam-policy','gs://'+BUCKET)

def select_account(account):
    # Process-only selection; the machine's active account is not changed.
    global ACCOUNT
    need(digest(account.encode())==ACCOUNT_SHA256,'CUENTA_ADMINISTRATIVA_INCORRECTA'); ACCOUNT=account
    os.environ['CLOUDSDK_CORE_ACCOUNT']=account; os.environ['CLOUDSDK_CORE_DISABLE_FILE_LOGGING']='1'

def api(method,url,body=None):
    fixed={TRIGGER_URL:('GET',),TRIGGER_URL+'?updateMask=build':('PATCH',),AUTH_URL:('GET',),AUTH_URL+'?updateMask=authorizedDomains':('PATCH',)}
    need(method in fixed.get(url,()),'API_DESTINATION')
    p=subprocess.run(command(['gcloud','auth','print-access-token','--account='+ACCOUNT]),capture_output=True,text=True,timeout=60)
    need(p.returncode==0,'AUTH_UNAVAILABLE')
    q=request.Request(url,data=None if body is None else canonical(body),method=method,headers={'Authorization':'Bearer '+p.stdout.strip(),'X-Goog-User-Project':PROJECT,'Content-Type':'application/json'})
    try:
        with request.urlopen(q,timeout=60) as r: return json.loads(r.read())
    except error.HTTPError as e: raise Hold(method+'_HTTP_'+str(e.code)) from None

def utcnow(): return dt.datetime.now(dt.timezone.utc)
def parse_time(s): return dt.datetime.fromisoformat(s.replace('Z','+00:00'))

def window():
    n=utcnow(); need(parse_time(START)<=n<parse_time(END),'VENTANA_VENCIDA_O_NO_VIGENTE')
    need(parse_time(END)-n>dt.timedelta(minutes=15),'VENTANA_INSUFICIENTE')

def inactive():
    for region in ('global','us-central1','us-east1'):
        rows=gc('builds','list','--region='+region,'--filter=status=(PENDING QUEUED WORKING)','--limit=100')
        need(isinstance(rows,list) and len(rows)<100,'INVENTARIO_ACTIVO_INCOMPLETO')
        need(not any(x.get('buildTriggerId')==TRIGGER or str(x.get('serviceAccount','')).endswith('/'+SA.split(':',1)[1]) or x.get('serviceAccount')==SA.split(':',1)[1] for x in rows),'CD01_ACTIVO')

def verify_scope():
    for role, permissions in [('giCd01ArtifactRead',{'storage.objects.get'}),('giCd01HostingPublisher',{'cloudbuild.builds.get'})]:
        x=gc('iam','roles','describe',role)
        need(set(x.get('includedPermissions',[]))==permissions and not x.get('deleted'),'ROL_CUSTOM_CAMBIO_'+role)
    b=gc('storage','buckets','describe','gs://'+BUCKET,'--raw')
    c=b.get('iamConfiguration',{})
    need(b.get('name')==BUCKET and c.get('uniformBucketLevelAccess',{}).get('enabled') is True and c.get('publicAccessPrevention')=='enforced','PROTECCION_BUCKET_NO_ACREDITADA')
    rows=gc('storage','objects','list',*('gs://'+BUCKET+'/'+p for p in OBJECTS))
    need(isinstance(rows,list) and len(rows)==14 and {r.get('name'):str(r.get('generation')) for r in rows}==OBJECTS,'GENERACIONES_14_OBJETOS_NO_COINCIDEN')

def root(create=False):
    if create: ROOT.mkdir(mode=0o700,exist_ok=True)
    s=ROOT.lstat(); need(stat.S_ISDIR(s.st_mode) and (os.name=='nt' or s.st_uid==os.getuid() and not s.st_mode&0o077),'DIRECTORIO_EVIDENCIA_INSEGURO')
    return ROOT

def save(name,obj):
    d=root(); path=d/name
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_BINARY',0),0o600)
    with os.fdopen(fd,'wb') as f:
        f.write(canonical(obj)+b'\n'); f.flush(); os.fsync(f.fileno())
    if os.name!='nt':
        dfd=os.open(d,os.O_RDONLY|os.O_DIRECTORY)
        try: os.fsync(dfd)
        finally: os.close(dfd)
    return path

def change(scope, before, candidate, label):
    fresh=policy(scope)
    need(fresh.get('etag')==before.get('etag') and body_equal(fresh,before),'ETAG_CONCURRENTE_'+scope)
    save(label+'-'+scope+'-intent.json',{'before':before,'candidate':candidate,'timestamp':utcnow().isoformat()})
    fd,name=tempfile.mkstemp(prefix='policy-',dir=root())
    err=None
    try:
        with os.fdopen(fd,'wb') as f:
            f.write(canonical(candidate)+b'\n');f.flush();os.fsync(f.fileno())
        try:
            if scope=='project': gc('projects','set-iam-policy',PROJECT,name)
            else: gc('storage','buckets','set-iam-policy','gs://'+BUCKET,name,'--etag='+before['etag'])
        except Exception as e: err=str(e)
    finally: os.unlink(name)
    # Reconcile uncertain acknowledgments with native policy, never repeat write.
    after=policy(scope)
    save(label+'-'+scope+'-readback.json',{'policy':after,'cli_error':err})
    need(body_equal(after,candidate),'READBACK_NO_COINCIDE_'+scope)
    return after

def repin(trigger,head,tree,blob):
    # Only five literals change inside the installed launcher.
    t=copy.deepcopy(trigger); step=t['build']['steps'][1]; args=step['args']
    need(t.get('id')==TRIGGER and t.get('disabled') is not True and [digest(a.encode())[:16] for a in args]==ARGS_SHA,'TRIGGER_PREIMAGE')
    window="notBefore:'%s',expiresAt:'%s'"%(START,END)
    for old,new in ((OLD_HEAD,head),(OLD_TREE,tree),(OLD_BLOB,blob),(OLD_WINDOW,window)):
        need(sum(a.count(old) for a in args)==1,'TRIGGER_LITERAL'); args[:]=[a.replace(old,new) for a in args]
    need(all(len(a)<10000 for a in args),'TRIGGER_ARG_LIMIT')
    return t

def git_state(head):
    def git(*a):
        p=subprocess.run(command(['git',*a]),capture_output=True,text=True,timeout=300); need(p.returncode==0,'GIT_'+a[0]); return p.stdout.strip()
    url='https://github.com/paulaosoriof86/orbit360-core.git'; ref='refs/heads/recovery/fase-a-clean-20260831'
    need(git('ls-remote','--exit-code',url,ref).split()==[head,ref],'BRANCH_MOVED')
    with tempfile.TemporaryDirectory() as d:
        git('clone','--quiet','--bare','--filter=blob:none','--single-branch','--branch',ref.split('heads/')[1],url,d)
        return git('-C',d,'rev-parse',head+'^{tree}'),git('-C',d,'rev-parse',head+':'+PREVIEW_TOOL)

def service_state():
    return {'trigger':api('GET',TRIGGER_URL),'domains':api('GET',AUTH_URL).get('authorizedDomains')}

def services(before,candidate):
    fresh=service_state(); need(fresh==before,'SERVICE_DRIFT')
    save('services-intent.json',{'before':before,'candidate':candidate})
    api('PATCH',TRIGGER_URL+'?updateMask=build',candidate['trigger'])
    if candidate['domains']!=before['domains']: api('PATCH',AUTH_URL+'?updateMask=authorizedDomains',{'authorizedDomains':candidate['domains']})
    after=service_state(); save('services-readback.json',after)
    need(after['trigger']['build']==candidate['trigger']['build'] and after['domains']==candidate['domains'],'SERVICE_READBACK')
    need({k:v for k,v in after['trigger'].items() if k!='build'}=={k:v for k,v in before['trigger'].items() if k!='build'},'TRIGGER_OTHER_FIELDS')

def rollback(label):
    results={}
    for scope in reversed(SCOPES):
        try:
            p=policy(scope); s=state(scope,p)
            if s=='SUCCESSOR' and (ROOT/('renew-'+scope+'-intent.json')).is_file():
                after=change(scope,p,transform(scope,p,'rollback'),label)
                results[scope]={'state':state(scope,after),'etag':after['etag']}
            else:
                results[scope]={'state':s,'etag':p.get('etag')}
        except Exception as e: results[scope]={'state':'HOLD','reason':str(e)}
    return results

def apply(head):
    window();inactive();verify_scope()
    before={s:policy(s) for s in SCOPES}
    need(all(state(s,p)=='ABSENT' for s,p in before.items()),'POLITICA_FOCAL_NO_ES_PREIMAGEN')
    candidates={s:transform(s,p,'apply') for s,p in before.items()}
    tree,blob=git_state(head); sb=service_state(); need(isinstance(sb['domains'],list) and len(sb['domains'])>3,'AUTH_DOMAINS')
    sc={'trigger':repin(sb['trigger'],head,tree,blob),'domains':sb['domains']+([] if ORIGIN_HOST in sb['domains'] else [ORIGIN_HOST])}
    root(create=True)
    save('authorization-intent.json',{'decision':DECISION,'expiresAt':END,'preimages':before,'candidates':candidates,'status':'PREPARED','scope':'6 temporary bindings; 14 exact objects; trigger re-pin; one sign-in host','head':head})
    try:
        for s in SCOPES:
            window();inactive()
            change(s,before[s],candidates[s],'renew')
        window();inactive();services(sb,sc)
        final={s:policy(s) for s in SCOPES}
        need(all(state(s,p)=='SUCCESSOR' and body_equal(p,candidates[s]) for s,p in final.items()),'FINAL_SCOPE_DRIFT')
        receipt={'status':'CD01_CERTIFY_PREPARED_PASS','decision':DECISION,'expiresAt':END,'objects':14,'beforeEtags':{s:p['etag'] for s,p in before.items()},'afterEtags':{s:p['etag'] for s,p in final.items()},'head':head,'tree':tree,'previewToolBlob':blob,'signInHost':ORIGIN_HOST,'buildDispatched':False,'hostingModified':False,'triggerModified':True,'roleModified':False,'revocationPending':True}
        save('renewal-receipt.json',receipt);print(json.dumps(receipt,indent=2));print('RECIBO_PRIVADO:',ROOT/'renewal-receipt.json')
    except BaseException as e:
        result=rollback('rollback')
        rec={'status':'HOLD_RECONCILE_NO_RETRY','reason':str(e),'rollback':result}
        try: save('hold-receipt.json',rec)
        finally: print(json.dumps(rec,indent=2))
        raise Hold('CONCILIAR_RECIBO_ANTES_DE_REINTENTAR') from e

def verify():
    print(json.dumps({'decision':DECISION,'expiresAt':END,'expired':utcnow()>=parse_time(END),'policies':{s:{'state':state(s,p),'etag':p.get('etag')} for s in SCOPES for p in [policy(s)]}},indent=2))

def revoke():
    inactive();root()
    initial={s:policy(s) for s in SCOPES}
    need(all(state(s,p) in ('SUCCESSOR','EXPIRED_ORIGINAL','ABSENT') for s,p in initial.items()),'POLITICA_FOCAL_MODIFICADA')
    label='revoke-'+utcnow().strftime('%Y%m%dT%H%M%S%fZ')
    for s in reversed(SCOPES):
        p=policy(s); x=state(s,p)
        need(x in ('SUCCESSOR','EXPIRED_ORIGINAL','ABSENT'),'REVOCATION_DRIFT_'+s)
        if x=='SUCCESSOR': change(s,p,transform(s,p,'revoke'),label)
    final={s:policy(s) for s in SCOPES}
    need(all(state(s,p) in ('EXPIRED_ORIGINAL','ABSENT') for s,p in final.items()),'REVOCATION_UNCONFIRMED')
    rec={'status':'ACCESS04_REVOCADO_PASS','decision':DECISION,'policies':{s:{'state':state(s,p),'etag':p.get('etag')} for s,p in final.items()},'revocationPending':False}
    save(label+'-receipt.json',rec);print(json.dumps(rec,indent=2))

class Tests(unittest.TestCase):
    def fixture(self,s): return {'etag':'old','version':3,'auditConfigs':[{'service':'allServices'}],'bindings':[{'role':'roles/viewer','members':['user:unrelated@example.com']}]}
    def test_exact_delta_and_revert(self):
        for s in SCOPES:
            p=self.fixture(s);q=transform(s,p,'apply');self.assertEqual(state(s,q),'SUCCESSOR');self.assertTrue(body_equal(transform(s,q,'rollback'),p));self.assertEqual(state(s,transform(s,q,'revoke')),'ABSENT')
    def test_existing_binding_hold(self):
        p=self.fixture('project');p['bindings'].append({'role':'roles/editor','members':[SA]});self.assertRaises(Hold,transform,'project',p,'apply')
    def test_duplicate_apply_hold(self):
        p=transform('bucket',self.fixture('bucket'),'apply');self.assertRaises(Hold,transform,'bucket',p,'apply')
    def test_title_collision_hold(self):
        p=self.fixture('bucket');p['bindings'].append({**copy.deepcopy(AFTER['bucket'][0]),'members':['user:other@example.com']});self.assertRaises(Hold,transform,'bucket',p,'apply')
    def test_scope(self):
        self.assertEqual(len(OBJECTS),14);self.assertEqual([len(AFTER[s]) for s in SCOPES],[3,3])
        for s in SCOPES:
            for b in AFTER[s]: self.assertIn(END,b['condition']['expression'])
    def test_other_account_hold(self): self.assertRaises(Hold,select_account,'other@example.com')
    def test_closed_destinations(self): self.assertRaises(Hold,api,'DELETE',TRIGGER_URL);self.assertRaises(Hold,api,'POST','https://firebasehosting.googleapis.com/')
    def test_trigger_drift_hold(self): self.assertRaises(Hold,repin,{'id':TRIGGER,'build':{'steps':[{},{'args':['x']}]}},'a','b','c')

if __name__=='__main__':
    a=argparse.ArgumentParser();m=a.add_mutually_exclusive_group(required=True)
    for f in ('--aplicar','--verificar','--revocar','--self-test'): m.add_argument(f,action='store_true')
    a.add_argument('--account',default='');a.add_argument('--head',default='');args=a.parse_args()
    if args.self_test: unittest.main(argv=[sys.argv[0]],verbosity=2)
    else:
        os.umask(0o077)
        try:
            select_account(args.account)
            if args.aplicar:
                need(len(args.head)==40,'HEAD_REQUIRED');apply(args.head)
            elif args.verificar: verify()
            else: revoke()
        except Exception as e:
            print('HOLD:',str(e));sys.exit(1)
