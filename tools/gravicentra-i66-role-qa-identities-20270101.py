#!/usr/bin/env python3
"""GI I6.6: temporary identities for the role test of the pending screens (focal 5).
Creates one Cloud Build identity that only reads the test secret and adds
evidence, and two disposable accounts (Direccion, Operativo). They open the real
lists of clients, policies and payments of Guatemala to read them; the test that
uses them stops every call that is not a read. --retirar deletes all of it.
No LIVE publication, role change or change to a real record.
"""
import argparse
import copy
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from urllib import error, parse, request

PROJECT = 'ays-orbit-360-lab'
TENANT = 'alianzas-soluciones'
ACCOUNT_SHA256 = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
ACCOUNT = ''
SA = 'gi-editor-role-qa@ays-orbit-360-lab.iam.gserviceaccount.com'
MEMBER = 'serviceAccount:' + SA
SECRET = 'gi-editor-role-qa-accounts'
BUCKET = 'ays-orbit360-firestore-private-backup-646761409743'
END = '2027-01-07T06:00:00Z'
DIGEST = PREVIEW = ''  # set from the command line, see release()
def prefixes(): return ('i66/role-qa/' + DIGEST + '/', 'i66/source-checkpoints/focal-hosting-package/' + DIGEST + '/runtime/' + PREVIEW + '/')
ROLES = {'direccion': 'Dirección', 'operativo': 'Operativo'}
CLOSED = ['aseguradoras', 'gestiones', 'finanzas', 'comisiones', 'siniestros', 'conciliaciones', 'equipo', 'reportes', 'cotizador', 'comparativo']
ROOT = Path.home() / '.gi-screens-role-qa'
IDT = f'https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts'
FS = f'https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/tenants/{TENANT}/'
SM = f'https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets'

class Hold(RuntimeError): pass

def need(ok, msg):
    if not ok:
        raise Hold(msg)


def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')


def digest(x):
    return hashlib.sha256(x).hexdigest()


def command(args,windows=None,which=shutil.which):
    if not (os.name=='nt' if windows is None else windows): return list(args)
    exe=which(args[0]); need(exe,'COMMAND_ABSENT_'+args[0])
    if args[0]!='gcloud': return [exe,*args[1:]]
    sdk=Path(exe).resolve().parent.parent; entry=sdk/'lib'/'gcloud.py'; need(entry.is_file(),'GCLOUD_ENTRY_ABSENT')
    py=sdk/'platform'/'bundledpython'/'python.exe'
    return [str(py) if py.is_file() else sys.executable,str(entry),*args[1:]]


def select_account(account):
    # Process-only selection; the machine's active account is not changed.
    global ACCOUNT
    need(digest(account.encode())==ACCOUNT_SHA256,'CUENTA_ADMINISTRATIVA_INCORRECTA'); ACCOUNT=account
    os.environ['CLOUDSDK_CORE_ACCOUNT']=account; os.environ['CLOUDSDK_CORE_DISABLE_FILE_LOGGING']='1'


def release(request_digest, preview):
    global DIGEST, PREVIEW
    need(re.fullmatch(r'[0-9a-f]{64}', request_digest or '') and re.fullmatch(r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', preview or ''), 'FALTA_LA_VERSION')
    DIGEST, PREVIEW = request_digest, preview


def utcnow(): return dt.datetime.now(dt.timezone.utc)

def gc(*args):
    p = subprocess.run(command(['gcloud', *args, '--project=' + PROJECT, '--account=' + ACCOUNT, '--format=json', '--quiet']), capture_output=True, text=True, encoding='utf-8', timeout=180)
    if p.returncode: raise Hold('GCLOUD_FAILED ' + ' '.join(args[:3]) + ' ' + p.stderr.strip()[-300:])
    return json.loads(p.stdout) if p.stdout.strip() else None

def allowed(method, url):
    # Only the test users, their two memberships, fictional insurers and the test secret.
    uid = r'i66qa-(direccion|operativo)-[a-z0-9]{8}'
    rules = [('POST', re.escape(IDT)), ('POST', re.escape(IDT) + ':(lookup|delete)'),
             ('(GET|PATCH|DELETE)', re.escape(FS) + 'members/' + uid + r'(\?currentDocument\.exists=false)?'),
             ('GET', re.escape(FS) + r'data/aseguradoras/items\?pageSize=300(&pageToken=[^&]+)?&mask\.fieldPaths=__syntheticQa&mask\.fieldPaths=createdByUid'),
             ('DELETE', re.escape(FS) + r'data/aseguradoras/items/i66qa_asg_[a-z0-9_]{4,100}'),
             ('POST', re.escape(SM) + r'\?secretId=' + SECRET), ('(GET|DELETE)', re.escape(SM + '/' + SECRET)),
             ('POST', re.escape(SM + '/' + SECRET) + ':(addVersion|setIamPolicy)')]
    return any(re.fullmatch(m, method) and re.fullmatch(u, url) for m, u in rules)

def api(method, url, body=None, missing=False):
    need(allowed(method, url), 'API_DESTINATION')
    p = subprocess.run(command(['gcloud', 'auth', 'print-access-token', '--account=' + ACCOUNT]), capture_output=True, text=True, timeout=60)
    need(p.returncode == 0, 'AUTH_UNAVAILABLE')
    q = request.Request(url, data=None if body is None else canonical(body), method=method, headers={'Authorization': 'Bearer ' + p.stdout.strip(), 'X-Goog-User-Project': PROJECT, 'Content-Type': 'application/json'})
    try:
        with request.urlopen(q, timeout=60) as r: return json.loads(r.read() or b'{}')
    except error.HTTPError as e:
        if e.code == 404 and missing: return None
        raise Hold(method + '_HTTP_' + str(e.code) + '_' + url.split('?')[0].rsplit('/', 1)[-1][:40]) from None

def value(x):
    if isinstance(x, bool): return {'booleanValue': x}
    if isinstance(x, list): return {'arrayValue': {'values': [value(v) for v in x]}}
    if isinstance(x, dict): return {'mapValue': {'fields': {k: value(v) for k, v in x.items()}}}
    return {'stringValue': x}

def membership(uid, email, role):
    label = ROLES[role]
    return dict(uid=uid, tenantId=TENANT, email=email, nombre='PRUEBA I66 ' + label, status='active', roles=[label], activeRole=label, defaultRole=label,
                countries=['GT'], dataScopes={'default': 'todos', 'modules': {}}, modulesRestricted=CLOSED, modulesVisible=[], modulesExtra=[], teamAdvisorIds=[], syntheticQa=True, expiresAt=END)

def bindings():
    te = f'request.time < timestamp("{END}")'
    names = ' || '.join(f'resource.name.startsWith("projects/_/buckets/{BUCKET}/objects/{p}")' for p in prefixes())
    return {'project': dict(role='roles/logging.logWriter', members=[MEMBER], condition=dict(title='GI_EDITOR_ROLE_QA_LOGS', description='Temporary role test logs', expression=te)),
            'bucket': dict(role='roles/storage.objectCreator', members=[MEMBER], condition=dict(title='GI_EDITOR_ROLE_QA_EVIDENCE', description='Add role test evidence only', expression=te + ' && (' + names + ')'))}

def policy(scope):
    return gc('projects', 'get-iam-policy', PROJECT) if scope == 'project' else gc('storage', 'buckets', 'get-iam-policy', 'gs://' + BUCKET)

def rest(p): return sorted(canonical({**b, 'members': sorted(b['members'])}) for b in p.get('bindings', []) if MEMBER not in b.get('members', []))
def mine(p): return [b for b in p.get('bindings', []) if MEMBER in b.get('members', [])]

def set_binding(scope, present):
    p = policy(scope); want = [bindings()[scope]] if present else []
    if sorted(map(canonical, mine(p))) == sorted(map(canonical, want)): return
    need(not present or not mine(p), 'BINDING_DRIFT_' + scope)
    need(all(b['members'] == [MEMBER] for b in mine(p)), 'SHARED_BINDING_' + scope)
    q = copy.deepcopy(p); q['bindings'] = [b for b in p['bindings'] if MEMBER not in b.get('members', [])] + want; q['version'] = 3
    need(q.get('etag') and rest(p) == rest(q), 'UNRELATED_BINDING_' + scope)
    fd, name = tempfile.mkstemp(prefix='policy-', dir=ROOT)
    try:
        with os.fdopen(fd, 'wb') as f: f.write(canonical(q))
        if scope == 'project': gc('projects', 'set-iam-policy', PROJECT, name)
        else: gc('storage', 'buckets', 'set-iam-policy', 'gs://' + BUCKET, name, '--etag=' + p['etag'])
    finally: os.unlink(name)
    a = policy(scope)
    need(rest(a) == rest(p) and sorted(map(canonical, mine(a))) == sorted(map(canonical, want)), 'BINDING_READBACK_' + scope)

def account():
    rows = gc('iam', 'service-accounts', 'list', '--filter=email=' + SA) or []
    return bool(rows)

def state_file(): return ROOT / 'state.json'
def load(): return json.loads(state_file().read_text('utf-8')) if state_file().is_file() else None
def store(x):
    t = state_file().with_suffix('.tmp'); t.write_text(json.dumps(x, indent=1), 'utf-8'); os.replace(t, state_file())

def prepare():
    ROOT.mkdir(mode=0o700, exist_ok=True)
    need(load() is None, 'YA_PREPARADO_USA_VERIFICAR_O_RETIRAR'); need(not account(), 'CUENTA_DE_SERVICIO_YA_EXISTE')
    need(api('GET', SM + '/' + SECRET, missing=True) is None, 'SECRETO_YA_EXISTE')
    run = secrets.token_hex(4); st = {'run': run, 'release': [DIGEST, PREVIEW], 'status': 'PREPARING', 'users': {r: f'i66qa-{r}-{run}' for r in ROLES}}
    # The state is written before the first change so --retirar can always finish.
    store(st)
    try:
        gc('iam', 'service-accounts', 'create', SA.split('@')[0], '--display-name=GI editor role test (temporary)')
        for _ in range(20):
            if account(): break
            time.sleep(3)
        time.sleep(10)
        for scope in ('project', 'bucket'): set_binding(scope, True)
        creds = {}
        for role, uid in st['users'].items():
            email, password = uid + '@example.invalid', secrets.token_urlsafe(30) + 'aA1!'
            made = api('POST', IDT, {'localId': uid, 'email': email, 'password': password, 'emailVerified': True, 'displayName': 'PRUEBA I66 ' + ROLES[role]})
            need(made.get('localId') == uid, 'USER_READBACK_' + role)
            api('PATCH', FS + 'members/' + uid + '?currentDocument.exists=false', {'fields': value(membership(uid, email, role))['mapValue']['fields']})
            creds[role] = {'email': email, 'password': password}
        api('POST', SM + '?secretId=' + SECRET, {'replication': {'automatic': {}}, 'expireTime': END, 'labels': {'purpose': 'gi-role-qa'}})
        import base64
        api('POST', SM + '/' + SECRET + ':addVersion', {'payload': {'data': base64.b64encode(canonical(creds)).decode()}})
        api('POST', SM + '/' + SECRET + ':setIamPolicy', {'policy': {'bindings': [{'role': 'roles/secretmanager.secretAccessor', 'members': [MEMBER]}]}})
        st['status'] = 'READY'; store(st)
        print(json.dumps({'status': 'ROLE_QA_IDENTITIES_READY', 'expiresAt': END, 'users': st['users'], 'closedModules': len(CLOSED), 'liveChanged': False}, indent=1))
    except BaseException as e:
        print('HOLD:', str(e)); print('Se retira lo creado.'); remove(); raise Hold('PREPARACION_REVERTIDA') from e

def fixtures():
    out, token = [], ''
    while True:
        r = api('GET', FS + 'data/aseguradoras/items?pageSize=300' + ('&pageToken=' + parse.quote(token, safe='') if token else '') + '&mask.fieldPaths=__syntheticQa&mask.fieldPaths=createdByUid')
        out += r.get('documents', []); token = r.get('nextPageToken', '')
        if not token: return out

def remove():
    st = load(); need(st, 'SIN_ESTADO')
    uids = list(st['users'].values()); left = []
    for d in fixtures():
        f = d.get('fields', {}); name = d['name'].rsplit('/', 1)[-1]
        if f.get('createdByUid', {}).get('stringValue') in uids:
            need(f.get('__syntheticQa', {}).get('booleanValue') is True and name.startswith('i66qa_asg_'), 'FICHA_NO_SINTETICA')
            api('DELETE', FS + 'data/aseguradoras/items/' + name)
    for uid in uids:
        api('DELETE', FS + 'members/' + uid)
        if (api('POST', IDT + ':lookup', {'localId': [uid]}) or {}).get('users'): api('POST', IDT + ':delete', {'localId': uid})
        if api('GET', FS + 'members/' + uid, missing=True) or (api('POST', IDT + ':lookup', {'localId': [uid]}) or {}).get('users'): left.append(uid)
    if api('GET', SM + '/' + SECRET, missing=True): api('DELETE', SM + '/' + SECRET)
    for scope in ('bucket', 'project'): set_binding(scope, False)
    if account(): gc('iam', 'service-accounts', 'delete', SA)
    need(not left and not any(d.get('fields', {}).get('createdByUid', {}).get('stringValue') in uids for d in fixtures()), 'RETIRO_INCOMPLETO')
    os.replace(state_file(), ROOT / ('retirado-' + st['run'] + '.json'))
    print(json.dumps({'status': 'ROLE_QA_IDENTITIES_REMOVED', 'users': uids}, indent=1))

def verify():
    st = load(); print(json.dumps({'state': st, 'serviceAccount': account(), 'bindings': {s: len(mine(policy(s))) for s in ('project', 'bucket')}}, indent=1))

def submit(config):
    st = load(); need(st and st['status'] == 'READY', 'IDENTIDADES_NO_LISTAS'); need(utcnow() < dt.datetime.fromisoformat(END.replace('Z', '+00:00')), 'VENCIDO')
    c = json.loads(Path(config).read_text('utf-8')); need(c.get('serviceAccount') == f'projects/{PROJECT}/serviceAccounts/{SA}', 'CONFIG_IDENTIDAD')
    need(f'\\"requestDigest\\":\\"{DIGEST}' in json.dumps(c) and PREVIEW in json.dumps(c), 'CONFIG_DE_OTRA_VERSION')
    need(c['availableSecrets']['secretManager'] == [{'versionName': f'projects/{PROJECT}/secrets/{SECRET}/versions/1', 'env': 'GI_ROLE_QA_ACCOUNTS'}], 'CONFIG_SECRETO')
    rows = gc('builds', 'list', '--region=global', '--filter=status=(PENDING QUEUED WORKING) AND tags=gi-editor-role-qa', '--limit=5'); need(rows == [], 'PRUEBA_EN_CURSO')
    b = gc('builds', 'submit', '--no-source', '--config=' + config, '--region=global', '--async')
    print(json.dumps({'status': 'ROLE_QA_SUBMITTED', 'buildId': b['id']}))

class Tests(unittest.TestCase):
    def test_destinations(self):
        uid = 'i66qa-direccion-0a1b2c3d'
        for m, u in [('POST', IDT), ('POST', IDT + ':delete'), ('PATCH', FS + 'members/' + uid + '?currentDocument.exists=false'), ('DELETE', FS + 'members/' + uid), ('DELETE', FS + 'data/aseguradoras/items/i66qa_asg_b4003qa_direccion_x1'), ('DELETE', SM + '/' + SECRET), ('POST', SM + '?secretId=' + SECRET)]: self.assertTrue(allowed(m, u), u)
        for m, u in [('DELETE', FS + 'members/abc'), ('PATCH', FS + 'data/aseguradoras/items/asg_real'), ('DELETE', FS + 'data/aseguradoras/items/asg_real'), ('DELETE', FS + 'data/polizas/items/i66qa_asg_x111'), ('DELETE', SM + '/gi-cd01-github-writer'), ('GET', SM + '/' + SECRET + '/versions/1:access')]: self.assertFalse(allowed(m, u), u)
    def test_release(self):
        d, p = 'a' * 64, '12345678-1234-4234-8234-123456789abc'
        for x in (('', p), (d, ''), (d + '/', p), (d, '../' + p)): self.assertRaises(Hold, release, *x)
        release(d, p); self.assertIn(d, bindings()['bucket']['condition']['expression']); self.assertIn(p, bindings()['bucket']['condition']['expression'])
    def test_membership_closed(self):
        m = membership('i66qa-operativo-0a1b2c3d', 'x@example.invalid', 'operativo')
        for k in ('finanzas', 'comisiones', 'equipo', 'aseguradoras'): self.assertIn(k, m['modulesRestricted'])
        self.assertNotIn('cobros', m['modulesRestricted']); self.assertEqual(m['countries'], ['GT'])
    def test_bindings(self):
        for b in bindings().values(): self.assertIn(END, b['condition']['expression']); self.assertEqual(b['members'], [MEMBER])
    def test_other_account(self): self.assertRaises(Hold, select_account, 'other@example.com')

if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for f in ('--preparar', '--verificar', '--retirar', '--self-test'): m.add_argument(f, action='store_true')
    m.add_argument('--enviar', default=''); a.add_argument('--version', default=''); a.add_argument('--preview', default=''); a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        select_account(args.account)
        if args.preparar or args.enviar: release(args.version, args.preview)
        elif load(): release(*load()['release'])
        if args.enviar: submit(args.enviar)
        elif args.preparar: prepare()
        elif args.verificar: verify()
        else: remove()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
