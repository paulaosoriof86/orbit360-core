#!/usr/bin/env python3
"""One authorized Preview reattachment; operator Cloud Shell only.
Successor of GI_PREVIEW_REACTIVATE_20261209.py: new authorized window, 7-day
channel, account pinned by hash, read-only report of prior state.
No build, LIVE, IAM, rules, backend, claims or Git writes. No auto retry.
Run --self-test without cloud access. Run --apply only under owner exclusivity
and after confirming accumulated budget including this operation <= USD 1.
"""
import argparse, concurrent.futures, datetime as dt, hashlib, io, json, os, pathlib, re, shutil, subprocess, sys, tarfile, tempfile, unittest, uuid
from unittest import mock
from urllib import request, error, parse

SITE='ays-orbit-360-lab'
ACCOUNT_SHA256='01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
TTL=7*86400
CHANNEL='gi-i66-rc-e4-a04f3f676aba'
BASE='sites/'+SITE
TARGET=BASE+'/channels/'+CHANNEL
VERSION=BASE+'/versions/af417d7dfa2e9358'
LIVE=BASE+'/versions/332999a55b189108'
ORIGIN='https://ays-orbit-360-lab--gi-i66-rc-e4-a04f3f676aba-i84fu30n.web.app'
SOURCE='70f5ea6ad1bfae7eec113e6bf9ad38c6a025b271'
BUILD='gi-i66-70f5ea6ad1bf-f84889ce0c14'
HEAD='09e297ec24109a4016190a75de934c2c34add4ad'
BRANCH='recovery/fase-a-clean-20260831'
REQUEST_DIGEST='a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880'
BUCKET='gs://ays-orbit360-firestore-private-backup-646761409743/'
PACKAGE_BUILD='6bc7eaf7-d93c-4d89-a57e-40c651d1c196'
PREVIEW_BUILD='12ab0ca9-fe32-47ea-b047-c87e5337ccee'
TAR_URI=BUCKET+'i66/packages/focal-hosting/'+REQUEST_DIGEST+'/'+SOURCE+'/'+PACKAGE_BUILD+'/gi-i66-exact-package.tar.gz#1795982546619032'
PREFIX=BUCKET+'i66/preview/focal-hosting/'+REQUEST_DIGEST+'/'+PACKAGE_BUILD+'/'+PREVIEW_BUILD+'/'
PROOF_URI=PREFIX+'gi-i66-cloud-preview-proof.json#1795982768423474'
READBACK_URI=PREFIX+'gi-i66-preview-package-readback.json#1795982768828439'
AFTER_URI=PREFIX+'gi-i66-cloud-preview-after.json#1795982768689387'
TAR_HASH='042fdc0cfdf3813b91f779e36719171fc966da54cc39250ac63d0b7283912939'
MANIFEST_HASH='358aa9894165db0b00bf93724514e26d2504882338f8420195826d8b9ca93ffe'
HIST_RELEASE=TARGET+'/releases/1795982755272000'
EXPIRY=dt.datetime(2027,1,5,6,0,0,tzinfo=dt.timezone.utc)
BACKENDS=[('us-central1','orbit360productoperationalcommand'),('us-central1','orbit360cobrosreconciliationcommand'),('us-east1','orbit360scopedpolicyread'),('us-central1','orbit360opsleadscommand')]
RESERVE=5*1024*1024
HOST='https://firebasehosting.googleapis.com/v1beta1/'

class Hold(RuntimeError): pass
class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
OPENER=request.build_opener(NoRedirect())

def need(ok,code):
    if not ok: raise Hold(code)
def now(): return dt.datetime.now(dt.timezone.utc)
def sha(b): return hashlib.sha256(b).hexdigest()
def canonical(o): return json.dumps(o,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def version(c): return ((c or {}).get('release') or {}).get('version',{}).get('name')
def timestamp(x): return dt.datetime.fromisoformat(re.sub(r'(\.\d{6})\d+Z$',r'\1Z',x).replace('Z','+00:00'))
def command(args,windows=None,which=shutil.which):
    # On Windows gcloud is a .cmd; call its Python entry point so cmd.exe never reparses arguments.
    if not (os.name=='nt' if windows is None else windows):return list(args)
    exe=which(args[0]);need(exe,'COMMAND_ABSENT_'+args[0])
    if args[0]!='gcloud':return [exe,*args[1:]]
    root=pathlib.Path(exe).resolve().parent.parent;entry=root/'lib'/'gcloud.py';need(entry.is_file(),'GCLOUD_ENTRY_ABSENT')
    bundled=root/'platform'/'bundledpython'/'python.exe'
    return [str(bundled) if bundled.is_file() else sys.executable,str(entry),*args[1:]]
def run(*args,timeout=90):
    p=subprocess.run(command(args),capture_output=True,timeout=timeout,check=False)
    need(p.returncode==0,'COMMAND_FAILED_'+args[0]+'_'+args[1]); return p.stdout

def origin_ok(s):
    return bool(re.fullmatch(r'https://'+re.escape(SITE+'--'+CHANNEL)+r'-[a-z0-9]+\.web\.app',s or ''))
def channel_identity(c):
    if c is None:return None
    return {k:c.get(k) for k in ('name','url','createTime','expireTime')} | {'version':version(c),'releaseName':(c.get('release') or {}).get('name')}
def choose(c):
    if c is None:return 'CREATE_AND_LINK'
    need(c.get('name')==TARGET,'TARGET_NAME')
    need(version(c)==VERSION,'TARGET_EXISTS_WRONG_OR_PARTIAL_VERSION')
    need(origin_ok(c.get('url')),'TARGET_ORIGIN')
    return 'READBACK_ONLY'
def protected(rows):
    names=[r.get('name') for r in rows]
    need(len(set(names))==len(names) and all(isinstance(x,str) and x.startswith(BASE+'/channels/') for x in names),'INVENTORY_NAMES')
    result={r['name']:r for r in rows if r['name']!=TARGET}
    need(version(result.get(BASE+'/channels/live'))==LIVE,'LIVE_PREIMAGE_MISMATCH')
    return result

def parse_archive(raw):
    need(len(raw)==1562193 and sha(raw)==TAR_HASH,'TAR_BYTES_OR_HASH')
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as t:
        members={}; total=0
        for m in t.getmembers():
            p=m.name.rstrip('/')
            need(re.fullmatch(r'(bundle|evidence)(/[A-Za-z0-9_.-]+)*',p) and not any(s in ('.','..') for s in p.split('/')),'TAR_PATH')
            need(p not in members and (m.isfile() or m.isdir()),'TAR_DUPLICATE_OR_LINK')
            members[p]=m; total+=m.size
        need(224<len(members)<2500 and total<100*1024*1024,'TAR_LIMIT')
        def data(p):
            need(p in members and members[p].isfile(),'TAR_MEMBER_ABSENT'); return t.extractfile(members[p]).read()
        man=data('evidence/site-manifest.sha256'); need(sha(man)==MANIFEST_HASH,'MANIFEST_HASH')
        rows={}
        for line in man.decode('utf-8').splitlines():
            m=re.fullmatch(r'([a-f0-9]{64}) [ *]([A-Za-z0-9_.\-/]+)',line)
            need(m is not None,'MANIFEST_FORMAT'); h,p=m.groups()
            need(not p.startswith('/') and not any(x in ('.','..','') for x in p.split('/')) and p not in rows,'MANIFEST_PATH'); rows[p]=h
        need(len(rows)==224,'MANIFEST_COUNT')
        site={p[len('bundle/site/'):]:m for p,m in members.items() if p.startswith('bundle/site/') and m.isfile()}
        need(set(site)==set(rows),'MANIFEST_COVERAGE')
        for p,h in rows.items():need(sha(data('bundle/site/'+p))==h,'LOCAL_FILE_HASH')
        marker=json.loads(data('bundle/site/__recovery__/build.json'))
        need(marker.get('sourceSha')==SOURCE and marker.get('buildId')==BUILD,'BUILD_MARKER')
        return rows,marker

def get_json_blob(uri, dest):
    run('gcloud','storage','cp',uri,str(dest),'--project='+SITE,timeout=120)
    raw=dest.read_bytes(); return json.loads(raw),sha(raw)

class Client:
    def __init__(self,token):self.token=token
    def call(self,method,path,body=None,allow404=False):
        # Closed write allowlist; no caller-controlled resource names.
        create=BASE+'/channels?'+parse.urlencode({'channelId':CHANNEL})
        release=TARGET+'/releases?'+parse.urlencode({'versionName':VERSION})
        if method=='POST':
            need((path==create and body=={'ttl':str(TTL)+'s'}) or (path==release and body=={'message':'GI authorized retained version recovery 2026-12-31'}),'WRITE_DESTINATION')
        else:need(method=='GET' and path.startswith(BASE+'/'),'GET_DESTINATION')
        try:
            q=request.Request(HOST+path,data=None if body is None else canonical(body),headers={'Authorization':'Bearer '+self.token,'X-Goog-User-Project':SITE,'Accept':'application/json','Content-Type':'application/json'},method=method)
            with OPENER.open(q,timeout=45) as r:
                raw=r.read(5000001);need(len(raw)<=5000000,'API_SIZE');return json.loads(raw)
        except error.HTTPError as e:
            if method=='GET' and allow404 and e.code==404:return None
            raise Hold(method+'_HTTP_'+str(e.code)) from None
        except (TimeoutError,error.URLError) as e:raise Hold(method+'_OUTCOME_UNCERTAIN' if method=='POST' else 'READ_UNAVAILABLE') from None
    def channels(self):
        out=[]; token=None; seen=set()
        while True:
            q={'pageSize':100}
            if token:q['pageToken']=token
            d=self.call('GET',BASE+'/channels?'+parse.urlencode(q)); need(isinstance(d.get('channels'),list),'CHANNEL_INVENTORY')
            out.extend(d['channels']); token=d.get('nextPageToken')
            if not token: return out
            need(token not in seen and len(seen)<20,'PAGINATION');seen.add(token)
    def target(self):return self.call('GET',TARGET,allow404=True)
    def retained(self):
        d=self.call('GET',VERSION);need(d.get('name')==VERSION and d.get('status')=='FINALIZED' and int(d.get('fileCount',-1))==226,'VERSION_NOT_EXACT');return d
    def create(self):return self.call('POST',BASE+'/channels?'+parse.urlencode({'channelId':CHANNEL}),{'ttl':str(TTL)+'s'})
    def link(self):return self.call('POST',TARGET+'/releases?'+parse.urlencode({'versionName':VERSION}),{'message':'GI authorized retained version recovery 2026-12-31'})

def head_check():
    v=run('git','ls-remote','--exit-code','https://github.com/paulaosoriof86/orbit360-core.git','refs/heads/'+BRANCH).decode().strip().split()
    need(v==[HEAD,'refs/heads/'+BRANCH],'BRANCH_MOVED')
def inactive():
    for region in ('global','us-central1','us-east1'):
        a=json.loads(run('gcloud','builds','list','--region='+region,'--project='+SITE,'--filter=status=(PENDING QUEUED WORKING)','--limit=10','--format=json(id,status)'))
        need(not a,'ACTIVE_BUILD_'+region)
def prior_state():
    # Read-only reconciliation of earlier operator scripts and CD01 builds.
    home=pathlib.Path.home()
    files=[p.name for d in ('.gi-preview-recovery-20261231','.gi-preview-recovery-20261209','.gi-cd01-succession-20261212') if (home/d).is_dir() for p in sorted((home/d).iterdir())]
    rows=json.loads(run('gcloud','builds','list','--region=global','--project='+SITE,'--filter=buildTriggerId=cecfc017-3cfd-4f0c-9e92-0526d23a4bb4','--limit=5','--format=json(id,status,createTime)'))
    return {'earlierOperatorFiles':files,'cd01Builds':rows}
def backends():
    out={}
    for region,name in BACKENDS:
        d=json.loads(run('gcloud','run','services','describe',name,'--region='+region,'--project='+SITE,'--format=json(status.latestReadyRevisionName,status.traffic,status.conditions)'))['status']
        need(any(x.get('type')=='Ready' and x.get('status')=='True' for x in d.get('conditions',[])),'BACKEND_NOT_READY')
        out[name]={'revision':d['latestReadyRevisionName'],'traffic':d['traffic']}
    return out

def served(origin,rows):
    need(origin_ok(origin),'SERVED_ORIGIN')
    def one(pair):
        p,h=pair;url=origin+'/'+parse.quote(p,safe='/')+'?__gi_i66_provider='+uuid.uuid4().hex
        q=request.Request(url,headers={'Cache-Control':'no-cache','Accept-Encoding':'identity'})
        with OPENER.open(q,timeout=30) as r:
            need(r.status==200,'SERVED_HTTP'); b=r.read(12*1024*1024+1);need(len(b)<=12*1024*1024 and sha(b)==h,'SERVED_HASH_'+p)
        return p,h
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:return dict(ex.map(one,sorted(rows.items())))

def persist(folder,name,value):
    # O_EXCL: historical or uncertain receipts are never overwritten.
    p=folder/name
    with p.open('xb') as f:
        os.chmod(p,0o600);f.write(json.dumps(value,indent=2,sort_keys=True).encode()+b'\n');f.flush();os.fsync(f.fileno())
    return p

def reserve(folder):
    # Proves real writable room for receipts before any cloud write.
    p=folder/('.space-check-'+uuid.uuid4().hex)
    try:
        with p.open('xb') as f:f.write(os.urandom(RESERVE));f.flush();os.fsync(f.fileno())
    except OSError:raise Hold('HOME_DISK_FULL_NO_CLOUD_WRITE') from None
    finally:
        try:p.unlink()
        except OSError:pass
def disk_report(home):
    # Read-only: sizes of the largest home entries, nothing is deleted.
    try:
        u=shutil.disk_usage(home)
        rows=subprocess.run(['du','-xk','--max-depth=2','-a',str(home)],capture_output=True,timeout=120,check=False).stdout.decode('utf-8','replace').splitlines()
        top=sorted(((int(k),n) for k,n in (x.split('\t',1) for x in rows)),reverse=True)[:20]
        return {'freeBytes':u.free,'totalBytes':u.total,'largestKiB':top}
    except Exception as e:return {'unavailable':type(e).__name__}
def persist_after(folder,name,value,rec):
    # After a cloud write a full disk must not leave the channel half done.
    try:return persist(folder,name,value)
    except OSError as e:
        rec.setdefault('receiptFallbacks',[]).append({'name':name,'error':type(e).__name__,'sha256':sha(canonical(value))})
        try:
            alt=pathlib.Path(tempfile.mkdtemp(prefix='gi-preview-receipts-'));return persist(alt,name,value)
        except OSError:return None

def main(apply=False,operational_check=False,account=None):
    need(apply and operational_check,'OPERATOR_MUST_CONFIRM_EXCLUSIVITY_AND_BUDGET')
    need(now()+dt.timedelta(minutes=10)<EXPIRY,'WINDOW_TOO_SHORT_OR_EXPIRED')
    os.environ['CLOUDSDK_CORE_DISABLE_FILE_LOGGING']='1'
    if account:
        # Process-only selection: the machine's active gcloud account is not changed.
        need(sha(account.encode())==ACCOUNT_SHA256,'ACCOUNT_MISMATCH');os.environ['CLOUDSDK_CORE_ACCOUNT']=account
    folder=pathlib.Path.home()/'.gi-preview-recovery-20261231'
    try:
        try:folder.mkdir(mode=0o700,exist_ok=True)
        except OSError:raise Hold('HOME_DISK_FULL_NO_CLOUD_WRITE') from None
        reserve(folder)
    except Hold:
        print(json.dumps({'disk':disk_report(pathlib.Path.home())},indent=2));raise
    account=run('gcloud','auth','list','--filter=status:ACTIVE','--format=value(account)').decode().strip()
    need(sha(account.encode())==ACCOUNT_SHA256,'ACCOUNT_MISMATCH')
    token=run('gcloud','auth','print-access-token','--account='+account).decode().strip();need(bool(token),'AUTH_UNAVAILABLE')
    client=Client(token)
    attempt=folder/'write-intent.json'; rid=uuid.uuid4().hex
    rec={'kind':'GI_RETAINED_PREVIEW_RECOVERY_V1','authority':'Direction decision card 2026-12-31T21:03:45Z: transfer writer and reattach Preview once, 7 days, no LIVE','startedAt':now().isoformat(),'requestDigest':REQUEST_DIGEST,'target':TARGET,'version':VERSION,'expectedLive':LIVE,'historicalRelease':HIST_RELEASE,'archive':TAR_URI,'archiveSha256':TAR_HASH,'historicalProof':PROOF_URI,'historicalReadback':READBACK_URI,'historicalAfter':AFTER_URI,'buildsDispatched':0,'liveWrites':0,'status':'HOLD','operations':[]}
    try:
        head_check();inactive();rec['priorState']=prior_state();version_before=client.retained();live_before=client.call('GET',BASE+'/channels/live');need(version(live_before)==LIVE,'LIVE_PREIMAGE')
        inv_before=client.channels();base=protected(inv_before);current=client.target();need(channel_identity(next((x for x in inv_before if x['name']==TARGET),None))==channel_identity(current),'INVENTORY_TARGET_CHANGED')
        action=choose(current);backend_before=backends()
        with tempfile.TemporaryDirectory(prefix='gi-preview-') as tmp:
            tmp=pathlib.Path(tmp);proof,ph=get_json_blob(PROOF_URI,tmp/'proof.json');old,oh=get_json_blob(READBACK_URI,tmp/'readback.json');after,ah=get_json_blob(AFTER_URI,tmp/'after.json')
            need(proof.get('hostingVersion')==VERSION and proof.get('origin')==ORIGIN and proof.get('requestDigest')==REQUEST_DIGEST and proof.get('siteManifestSha256')==MANIFEST_HASH and proof.get('executionBuildId')==PREVIEW_BUILD,'HISTORICAL_PROOF')
            need(proof.get('packageArtifact')=={'uri':TAR_URI.split('#')[0],'generation':'1795982546619032','sha256':TAR_HASH,'bytes':1562193},'HISTORICAL_PACKAGE')
            need(old.get('origin')==ORIGIN and old.get('files')==224 and old.get('manifestSha256')==MANIFEST_HASH,'HISTORICAL_READBACK')
            historic=next((x for x in after['channels'] if x.get('name')==TARGET),None);need(historic and version(historic)==VERSION and historic.get('release',{}).get('name')==HIST_RELEASE,'HISTORICAL_RELEASE')
            need(version_before.get('config')==historic['release']['version'].get('config'),'VERSION_CONFIG_CHANGED')
            tar=tmp/'archive.tar.gz';run('gcloud','storage','cp',TAR_URI,str(tar),'--project='+SITE,timeout=120);rows,marker=parse_archive(tar.read_bytes());need(marker==old.get('marker'),'HISTORICAL_MARKER')
            persist(folder,'inventory-before-'+rid+'.json',inv_before);persist(folder,'version-before-'+rid+'.json',version_before)
            rec.update(historicalHashes={'proof':ph,'readback':oh,'after':ah},manifestSha256=MANIFEST_HASH,providerFiles=226,manifestFiles=224,buildId=BUILD,oldOrigin=ORIGIN,protectedBeforeSha256=sha(canonical(base)),backendBefore=backend_before,versionConfigSha256=sha(canonical(version_before['config'])))
            if action=='CREATE_AND_LINK':
                need(not attempt.exists(),'PRIOR_WRITE_INTENT_RECONCILE_NO_RETRY')
                head_check();inactive();need(client.retained()==version_before,'VERSION_MOVED');need(client.target() is None and protected(client.channels())==base,'PREWRITE_FENCE')
                need(client.call('GET',BASE+'/channels/live')==live_before and backends()==backend_before,'PROTECTED_PREWRITE_FENCE');need(now()+dt.timedelta(minutes=10)<EXPIRY,'WINDOW_PREWRITE')
                reserve(folder);persist(folder,'write-intent.json',dict(rec,action=action,attemptId=rid));rec['operations'].append('CHANNEL_CREATE_ATTEMPTED')
                created=client.create();rec['operations'].append('CHANNEL_CREATE_ACK');persist_after(folder,'channel-created-'+rid+'.json',created,rec)
                need(created.get('name')==TARGET and origin_ok(created.get('url')),'CREATED_TARGET');need(version(created) is None,'CREATE_UNEXPECTED_RELEASE')
                current=client.target();need(channel_identity(current)==channel_identity(created),'CREATE_READBACK');need(protected(client.channels())==base,'PROTECTED_AFTER_CREATE')
                need(abs((timestamp(current['expireTime'])-timestamp(current['createTime'])).total_seconds()-TTL)<120,'TTL_NOT_7D')
                head_check();inactive();need(client.target() is not None and channel_identity(client.target())==channel_identity(current),'TARGET_FENCE_BEFORE_LINK');need(protected(client.channels())==base and client.call('GET',BASE+'/channels/live')==live_before,'LIVE_FENCE_BEFORE_LINK');need(now()+dt.timedelta(minutes=5)<EXPIRY,'WINDOW_BEFORE_LINK');rec['operations'].append('LINK_ATTEMPTED')
                released=client.link();rec['operations'].append('LINK_ACK');persist_after(folder,'release-created-'+rid+'.json',released,rec);need(released.get('version',{}).get('name')==VERSION,'RELEASE_VERSION')
            # Existing exact target: readback only, no duplicate POST.
            target=client.target();need(choose(target)=='READBACK_ONLY','POST_TARGET');need(timestamp(target['expireTime'])>now()+dt.timedelta(minutes=5),'TARGET_EXPIRES_TOO_SOON');need(abs((timestamp(target['expireTime'])-timestamp(target['createTime'])).total_seconds()-TTL)<120,'TARGET_TTL_NOT_7D')
            new_origin=target['url'];rec.update(newOrigin=new_origin,newRelease=target['release']['name'],releaseTime=target['release'].get('releaseTime'),expireTime=target['expireTime'],action=action)
            need(client.retained()==version_before,'POST_VERSION_CHANGED')
            got=served(new_origin,rows);need(got==rows,'SERVED_MANIFEST')
            inv_after=client.channels();persist_after(folder,'inventory-after-'+rid+'.json',inv_after,rec);persist_after(folder,'served-readback-'+rid+'.json',{'origin':new_origin,'files':got,'manifestSha256':MANIFEST_HASH,'marker':marker},rec);need(protected(inv_after)==base,'OTHER_CHANNELS_CHANGED');need(client.target()==target,'TARGET_CHANGED_AFTER_READBACK');need(client.call('GET',BASE+'/channels/live')==live_before,'LIVE_CHANGED');need(backends()==backend_before,'BACKEND_CHANGED');head_check()
            rec.update(servedFileCount=len(got),servedManifestRowsSha256=sha(canonical(got)),protectedAfterSha256=sha(canonical(protected(inv_after))),backendAfter=backend_before,liveMatch=True,originMatch=new_origin==ORIGIN,readback={'origin':new_origin,'files':len(got),'manifestSha256':MANIFEST_HASH,'marker':marker},status='PREVIEW_REATTACHMENT_READBACK_PASS' if new_origin==ORIGIN else 'PREVIEW_REATTACHMENT_READBACK_PASS_SUCCESSOR_ADMISSION_REQUIRED',certificationAccepted=False,productionAccepted=False,finishedAt=now().isoformat())
    except Exception as e:
        rec.update(status='HOLD_RECONCILE_NO_RETRY',reason=str(e) if isinstance(e,Hold) else type(e).__name__,finishedAt=now().isoformat())
    print(json.dumps(rec,indent=2),flush=True);path=persist_after(folder,'receipt-'+rid+'.json',rec,rec);print('RECEIPT_FILE='+str(path));return 0 if rec['status'].startswith('PREVIEW_REATTACHMENT_READBACK_PASS') else 1

class Tests(unittest.TestCase):
    def target(self,v=VERSION):return {'name':TARGET,'url':ORIGIN,'release':{'version':{'name':v}}}
    def live(self):return {'name':BASE+'/channels/live','release':{'version':{'name':LIVE}}}
    def test_missing(self):self.assertEqual(choose(None),'CREATE_AND_LINK')
    def test_same(self):self.assertEqual(choose(self.target()),'READBACK_ONLY')
    def test_channel_identity_ignores_unrelated_response_fields(self):
        a=self.target();b=dict(a,extra='metadata');self.assertEqual(channel_identity(a),channel_identity(b))
    def test_wrong(self):
        with self.assertRaises(Hold):choose(self.target(LIVE))
    def test_blank(self):
        with self.assertRaises(Hold):choose({'name':TARGET,'url':ORIGIN})
    def test_wrong_origin(self):
        t=self.target();t['url']='https://app.aysseguros.com'
        with self.assertRaises(Hold):choose(t)
    def test_inventory_exclusion(self):self.assertEqual(protected([self.live(),self.target()]),protected([self.live()]))
    def test_wrong_live(self):
        t=self.live();t['release']['version']['name']=VERSION
        with self.assertRaises(Hold):protected([t])
    def test_duplicate_inventory(self):
        with self.assertRaises(Hold):protected([self.live(),self.live()])
    def test_no_arbitrary_write(self):
        with self.assertRaises(Hold):Client('fixture').call('POST',BASE+'/channels/live/releases',{})
    def test_bad_tar(self):
        with self.assertRaises(Hold):parse_archive(b'wrong')
    def test_receipt_immutable(self):
        with tempfile.TemporaryDirectory() as d:
            persist(pathlib.Path(d),'x.json',{'a':1})
            with self.assertRaises(FileExistsError):persist(pathlib.Path(d),'x.json',{'a':2})
    def test_reserve_ok_and_clean(self):
        with tempfile.TemporaryDirectory() as d:
            reserve(pathlib.Path(d));self.assertEqual(os.listdir(d),[])
    def test_full_disk_before_write_holds(self):
        with tempfile.TemporaryDirectory() as d, mock.patch('os.fsync',side_effect=OSError(28,'full')):
            with self.assertRaises(Hold):reserve(pathlib.Path(d))
            self.assertEqual(os.listdir(d),[])
    def test_full_disk_after_write_continues(self):
        rec={}
        with mock.patch(__name__+'.persist',side_effect=OSError(28,'full')):
            self.assertIsNone(persist_after(pathlib.Path('/x'),'a.json',{'a':1},rec))
        self.assertEqual(rec['receiptFallbacks'][0]['name'],'a.json')
    def test_windows_gcloud_entry_point(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d).resolve();(root/'bin').mkdir();(root/'lib').mkdir();(root/'lib'/'gcloud.py').touch();(root/'bin'/'gcloud.cmd').touch()
            c=command(('gcloud','x','--format=json(id,status)'),True,lambda n:str(root/'bin'/'gcloud.cmd'))
            self.assertEqual(c[1:],[str(root/'lib'/'gcloud.py'),'x','--format=json(id,status)'])
    def test_other_account_rejected(self):
        with self.assertRaises(Hold):main(True,True,'other@example.com')
    def test_hosting_calls_name_quota_project(self):
        seen=[]
        def fake(q,timeout):seen.append(q);return io.BytesIO(b'{}')
        with mock.patch.object(OPENER,'open',side_effect=fake):Client('fixture').target()
        self.assertEqual(seen[0].get_header('X-goog-user-project'),SITE);self.assertEqual(seen[0].get_method(),'GET')

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--self-test',action='store_true');p.add_argument('--apply',action='store_true');p.add_argument('--owner-exclusive-budget-checked',action='store_true');p.add_argument('--account');a=p.parse_args()
    if a.self_test:unittest.main(argv=[sys.argv[0]],verbosity=2)
    else:
        try:sys.exit(main(a.apply,a.owner_exclusive_budget_checked,a.account))
        except Exception as e:print(json.dumps({'status':'HOLD_NO_WRITE_BEFORE_RECEIPT','reason':str(e) if isinstance(e,Hold) else type(e).__name__}));sys.exit(1)
