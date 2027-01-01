#!/usr/bin/env python3
"""GI B4-003: update the protected directory reader, one file, one function.
Takes the source each function is serving now, replaces only
b4-003-scoped-bootstrap-reader.js and deploys that. Runtime, identity,
variables, limits and every other file stay as they are. Stored data is not
touched. If a check fails the previous revision and source come back.
  --preview            update orbit360ScopedPolicyReadPreview
  --live --ensayo ID   update orbit360ScopedPolicyRead, only after role test ID
                       passed against the updated Preview
  --estado             read only
  --revertir preview|live
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import unittest
from unittest import mock
from urllib import error, parse, request
import zipfile

PROJECT, REGION = 'ays-orbit-360-lab', 'us-east1'
ACCOUNT_SHA256 = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
ACCOUNT = ''
FILE = 'b4-003-scoped-bootstrap-reader.js'
OLD = '7dbf87b8d8c991111923f8d7ffdfb51e7547193faf11ced65f42d5fb6d04fc7c'
NEW = 'd2b866be68e3a2f5167a36b9cc74e7c601b2a40135dc228ec6a8d6f4da0067b6'
NEW_URL = 'https://raw.githubusercontent.com/paulaosoriof86/orbit360-core/7085f1d74a0439041a5ea5c496b6cb2565c0375d/functions/' + FILE
TARGETS = {
    'preview': dict(name='orbit360ScopedPolicyReadPreview', revision='orbit360scopedpolicyreadpreview-00127-huy', generation='1795629260156648', zip='8a7aaeb2a4883cedd049685156f563f6eeff7ebfd08f65264678d51dc215e43d'),
    'live': dict(name='orbit360ScopedPolicyRead', revision='orbit360scopedpolicyread-00014-nec', generation='1795478167411933', zip='7c3c43b381310e94d6c9cb618c6016fae31965acc479b6c0e8902e8240431719')}
SOURCES = 'gcf-v2-sources-646761409743-us-east1'
EVIDENCE = 'gs://ays-orbit360-firestore-private-backup-646761409743/i66/role-qa/a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880/'
QA_SA = f'projects/{PROJECT}/serviceAccounts/gi-editor-role-qa@{PROJECT}.iam.gserviceaccount.com'
QA_SECRET = 'gi-editor-role-qa-accounts'
INIT = 'https://app.aysseguros.com/__/firebase/init.json'
BEFORE = {}
ROOT = Path.home() / '.gi-reader-update-20270101'
API = 'https://cloudfunctions.googleapis.com/v2/'
PARENT = f'projects/{PROJECT}/locations/{REGION}'


class Hold(RuntimeError): pass


def need(ok, msg):
    if not ok: raise Hold(msg)


def digest(x): return hashlib.sha256(x).hexdigest()


def command(args, windows=None, which=shutil.which):
    if not (os.name == 'nt' if windows is None else windows): return list(args)
    exe = which(args[0]); need(exe, 'COMMAND_ABSENT_' + args[0])
    sdk = Path(exe).resolve().parent.parent; entry = sdk / 'lib' / 'gcloud.py'; need(entry.is_file(), 'GCLOUD_ENTRY_ABSENT')
    py = sdk / 'platform' / 'bundledpython' / 'python.exe'
    return [str(py) if py.is_file() else sys.executable, str(entry), *args[1:]]


def select_account(account):
    # Process-only selection; the machine's active account is not changed.
    global ACCOUNT
    need(digest(account.encode()) == ACCOUNT_SHA256, 'CUENTA_ADMINISTRATIVA_INCORRECTA'); ACCOUNT = account
    os.environ['CLOUDSDK_CORE_ACCOUNT'] = account; os.environ['CLOUDSDK_CORE_DISABLE_FILE_LOGGING'] = '1'


def gc(*args, raw=False):
    p = subprocess.run(command(['gcloud', *args, '--project=' + PROJECT, '--account=' + ACCOUNT, *([] if raw else ['--format=json']), '--quiet']), capture_output=True, timeout=300)
    if p.returncode: raise Hold('GCLOUD_FAILED ' + ' '.join(args[:3]) + ' ' + p.stderr.decode('utf-8', 'replace').strip()[-300:])
    return p.stdout if raw else (json.loads(p.stdout) if p.stdout.strip() else None)


def allowed(method, url):
    names = '|'.join(t['name'] for t in TARGETS.values()); fn = re.escape(API + PARENT + '/functions')
    rules = [('GET', fn + f'/({names})'), ('PATCH', fn + f'/({names})' + r'\?updateMask=buildConfig\.source'),
             ('POST', fn + ':generateUploadUrl'), ('GET', re.escape(API + PARENT) + r'/operations/[A-Za-z0-9_-]+')]
    return any(m == method and re.fullmatch(u, url) for m, u in rules)


def api(method, url, body=None):
    need(allowed(method, url), 'API_DESTINATION')
    p = subprocess.run(command(['gcloud', 'auth', 'print-access-token', '--account=' + ACCOUNT]), capture_output=True, text=True, timeout=60)
    need(p.returncode == 0, 'AUTH_UNAVAILABLE')
    q = request.Request(url, data=None if body is None else json.dumps(body).encode(), method=method, headers={'Authorization': 'Bearer ' + p.stdout.strip(), 'X-Goog-User-Project': PROJECT, 'Content-Type': 'application/json'})
    try:
        with request.urlopen(q, timeout=60) as r: return json.loads(r.read() or b'{}')
    except error.HTTPError as e:
        raise Hold(f'{method}_HTTP_{e.code} ' + e.read().decode('utf-8', 'replace')[:400]) from None


def fetch(url):
    with request.urlopen(url, timeout=60) as r: return r.read()


def put(url, data):
    need(url.startswith('https://storage.googleapis.com/'), 'UPLOAD_DESTINATION')
    with request.urlopen(request.Request(url, data=data, method='PUT', headers={'Content-Type': 'application/zip'}), timeout=300) as r: need(r.status == 200, 'UPLOAD_HTTP')


def source(src):
    need(src['bucket'] == SOURCES, 'SOURCE_BUCKET')
    return gc('storage', 'cat', f"gs://{src['bucket']}/{src['object']}#{src['generation']}", raw=True)


def function(t): return api('GET', API + PARENT + '/functions/' + t['name'])


def traffic(t):
    s = gc('run', 'services', 'describe', t['name'].lower(), '--region=' + REGION)['status']
    return {x['revisionName']: x['percent'] for x in s['traffic'] if x.get('percent')}


def probe(f):
    # No session and no data: the reader must refuse it exactly as before.
    q = request.Request(f['serviceConfig']['uri'], data=b'{"data":{}}', method='POST', headers={'Content-Type': 'application/json'})
    try:
        with request.urlopen(q, timeout=90) as r: return [r.status, '']
    except error.HTTPError as e:
        try: return [e.code, (json.loads(e.read()).get('error') or {}).get('status', '')]
        except (ValueError, AttributeError): return [e.code, '']


def directory(f):
    # Reads the insurer directory as the disposable Operativo account; rows stay in memory.
    user = json.loads(gc('secrets', 'versions', 'access', '1', '--secret=' + QA_SECRET, raw=True))['operativo']
    need(re.fullmatch(r'i66qa-operativo-[a-z0-9]{8}@example\.invalid', user['email']), 'QA_ACCOUNT')
    key = json.loads(fetch(INIT))['apiKey']
    q = request.Request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + parse.quote(key), data=json.dumps({**user, 'returnSecureToken': True}).encode(), headers={'Content-Type': 'application/json', 'Referer': 'https://app.aysseguros.com/'})
    try:
        with request.urlopen(q, timeout=60) as r: token = json.loads(r.read())['idToken']
        body = {'data': {'tenantId': 'alianzas-soluciones', 'collection': 'aseguradoras', 'country': 'GT', 'activeRole': 'Operativo', 'mode': 'list', 'pageSize': 50}}
        q = request.Request(f['serviceConfig']['uri'], data=json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token})
        with request.urlopen(q, timeout=90) as r: out = json.loads(r.read())['result']
    except error.HTTPError as e: raise Hold('AUTHENTICATED_READ_HTTP_' + str(e.code)) from None
    need(out.get('ok') is True and out['rows'], 'AUTHENTICATED_READ'); return {x['id']: x for x in out['rows']}


def kept(before, after):
    # Nothing the screen received before may be missing now.
    if not set(before) <= set(after): return False
    for i, a in before.items():
        b = after[i]
        if not set(a) <= set(b): return False
        for k in ('contactos', 'portales', 'cuentas'):
            x, y = a.get(k) or [], b.get(k) or []
            if len(x) != len(y) or any(not set(m) <= set(n) for m, n in zip(x, y)): return False
    return True


def files(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z: return {i.filename: digest(z.read(i)) for i in z.infolist() if not i.is_dir()}


def replaced(data, new):
    need(files(data).get(FILE) == OLD, 'READER_BASE_DRIFT'); need(digest(new) == NEW, 'READER_NEW_DIGEST')
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as z, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as w:
        for i in z.infolist(): w.writestr(i, new if i.filename == FILE else z.read(i), zipfile.ZIP_DEFLATED)
    want = {**files(data), FILE: NEW}
    need(files(out.getvalue()) == want, 'PACKAGE_DIFF'); return out.getvalue()


def settings(f):
    b = {k: v for k, v in f['buildConfig'].items() if k not in ('source', 'sourceProvenance', 'build', 'sourceToken')}
    s = {k: v for k, v in f['serviceConfig'].items() if k != 'revision'}
    return {'build': b, 'service': s, 'labels': f.get('labels', {}), 'environment': f.get('environment')}


def state_file(k): return ROOT / (k + '.json')
def load(k): return json.loads(state_file(k).read_text('utf-8')) if state_file(k).is_file() else None
def store(k, x):
    t = state_file(k).with_suffix('.tmp'); t.write_text(json.dumps(x, indent=1), 'utf-8'); os.replace(t, state_file(k))


def push(t, f, data, st, k):
    up = api('POST', API + PARENT + '/functions:generateUploadUrl', {'environment': 'GEN_2'}); put(up['uploadUrl'], data)
    body = {'name': PARENT + '/functions/' + t['name'], 'environment': 'GEN_2', 'buildConfig': {**{x: y for x, y in f['buildConfig'].items() if x not in ('sourceProvenance', 'build')}, 'source': {'storageSource': up['storageSource']}}}
    op = api('PATCH', API + PARENT + '/functions/' + t['name'] + '?updateMask=buildConfig.source', body)
    st.setdefault('operations', []).append(op['name']); store(k, st); print('Operación:', op['name'])
    for _ in range(90):
        op = api('GET', API + op['name'])
        if op.get('done'): break
        time.sleep(10)
    need(op.get('done'), 'OPERATION_STILL_RUNNING_USE_ESTADO'); need('error' not in op, 'OPERATION_ERROR ' + json.dumps(op.get('error'))[:400])


def check(t, st, want, old_revision):
    f = function(t); rev = f['serviceConfig']['revision']
    need(f['state'] == 'ACTIVE', 'FUNCTION_STATE_' + f['state']); need(settings(f) == st['settings'], 'SETTINGS_CHANGED')
    need(files(source(f['buildConfig']['source']['storageSource'])) == want, 'SERVED_SOURCE'); need(rev != old_revision, 'REVISION_NOT_NEW')
    need(traffic(t) == {rev: 100}, 'TRAFFIC'); need(probe(f) == st['probe'], 'ANONYMOUS_PROBE_CHANGED')
    now = directory(f); need(kept(BEFORE.get('rows', {}), now), 'AUTHENTICATED_READ_LOST_FIELDS'); print('Lectura autenticada correcta, aseguradoras:', len(now))
    return f


def gate(build):
    need(re.fullmatch(r'[0-9a-f-]{36}', build or ''), 'FALTA_ENSAYO'); p = load('preview'); need(p and p['status'] == 'UPDATED', 'PREVIEW_NO_ACTUALIZADO')
    need(function(TARGETS['preview'])['serviceConfig']['revision'] == p['newRevision'], 'PREVIEW_CAMBIO')
    b = gc('builds', 'describe', build, '--region=global')
    need(b['status'] == 'SUCCESS' and b.get('serviceAccount') == QA_SA and 'gi-editor-role-qa' in b.get('tags', []), 'ENSAYO_NO_APROBADO')
    need(b['createTime'][:19] > p['updatedAt'][:19], 'ENSAYO_ANTERIOR_AL_LECTOR')
    need(json.loads(gc('storage', 'cat', EVIDENCE + build + '/preview.json', raw=True)).get('result') == 'PASS', 'ENSAYO_SIN_EVIDENCIA')


def update(k, build=''):
    t = TARGETS[k]; ROOT.mkdir(mode=0o700, exist_ok=True); need(load(k) is None, 'YA_DESPACHADO_USA_ESTADO')
    if k == 'live': gate(build)
    f = function(t); src = f['buildConfig']['source']['storageSource']
    need(f['state'] == 'ACTIVE' and f['serviceConfig']['revision'] == t['revision'] and src['generation'] == t['generation'], 'BASE_DRIFT'); need(traffic(t) == {t['revision']: 100}, 'BASE_TRAFFIC')
    old = source(src); need(digest(old) == t['zip'], 'BASE_ZIP'); data = replaced(old, fetch(NEW_URL))
    (ROOT / (k + '-anterior.zip')).write_bytes(old)
    st = dict(status='DISPATCHING', function=t['name'], oldRevision=t['revision'], settings=settings(f), probe=probe(f), rehearsal=build)
    need(st['probe'][0] in (400, 401, 403), 'BASE_PROBE'); BEFORE['rows'] = directory(f); store(k, st)
    try:
        push(t, f, data, st, k); g = check(t, st, files(data), t['revision'])
    except BaseException as e:
        print('HOLD:', str(e))
        if 'STILL_RUNNING' in str(e): raise
        print('Se restituye la versión anterior.'); revert(k); raise Hold('ACTUALIZACION_REVERTIDA') from e
    st.update(status='UPDATED', newRevision=g['serviceConfig']['revision'], updatedAt=g['updateTime']); store(k, st)
    print(json.dumps({'status': 'READER_UPDATED', 'function': t['name'], 'previous': t['revision'], 'revision': st['newRevision'], 'updatedAt': st['updatedAt'], 'changedFiles': [FILE], 'probe': st['probe']}, indent=1))


def revert(k):
    t = TARGETS[k]; st = load(k); need(st, 'SIN_ESTADO'); f = function(t)
    if f['serviceConfig']['revision'] != t['revision']:
        # First the traffic, which is immediate; then the source, so later deploys start from it.
        gc('run', 'services', 'update-traffic', t['name'].lower(), '--region=' + REGION, '--to-revisions=' + t['revision'] + '=100')
        need(traffic(t) == {t['revision']: 100}, 'REVERT_TRAFFIC'); print('El tráfico volvió a', t['revision'])
        old = (ROOT / (k + '-anterior.zip')).read_bytes(); need(digest(old) == t['zip'], 'REVERT_ZIP')
        BEFORE.clear(); push(t, f, old, st, k); f = check(t, st, files(old), f['serviceConfig']['revision'])
    st.update(status='REVERTED', newRevision=f['serviceConfig']['revision']); store(k, st)
    print(json.dumps({'status': 'READER_REVERTED', 'function': t['name'], 'revision': st['newRevision']}, indent=1))


def status():
    for k, t in TARGETS.items():
        f = function(t); s = f['buildConfig']['source']['storageSource']; st = load(k)
        print(json.dumps({'target': k, 'state': f['state'], 'revision': f['serviceConfig']['revision'], 'traffic': traffic(t), 'readerFile': {OLD: 'anterior', NEW: 'corregido'}.get(files(source(s)).get(FILE), 'otro'), 'record': st and st['status']}, indent=1))


class Tests(unittest.TestCase):
    def pack(self, body):
        o = io.BytesIO()
        with zipfile.ZipFile(o, 'w') as z: z.writestr(FILE, body); z.writestr('index.js', b'x')
        return o.getvalue()

    def run_case(self, probes, root):
        me = sys.modules[__name__]; old, new = self.pack(b'old'), b'new'; t = {**TARGETS['preview'], 'zip': digest(old)}
        cloud = dict(rev=t['revision'], gen=t['generation'], zips={t['generation']: old}, traffic={t['revision']: 100}, up=None, patches=0)
        def fake_api(m, u, body=None):
            self.assertTrue(allowed(m, u), u)
            if u.endswith('generateUploadUrl'): return {'uploadUrl': 'u', 'storageSource': {'bucket': 'b', 'object': 'o'}}
            if m == 'PATCH':
                cloud['patches'] += 1; g = 'g%d' % cloud['patches']; cloud['zips'][g] = cloud['up']; cloud.update(gen=g, rev='r%d' % cloud['patches'], traffic={'r%d' % cloud['patches']: 100})
                return {'name': PARENT + '/operations/op1'}
            if '/operations/' in u: return {'done': True}
            return {'state': 'ACTIVE', 'updateTime': '2027-01-01T16:00:00Z', 'buildConfig': {'runtime': 'nodejs22', 'source': {'storageSource': {'bucket': SOURCES, 'object': 'o', 'generation': cloud['gen']}}}, 'serviceConfig': {'uri': 'x', 'revision': cloud['rev']}}
        def fake_gc(*a, raw=False): cloud['traffic'] = {a[-1].split('=')[1]: 100}
        with mock.patch.multiple(me, ROOT=root, OLD=digest(b'old'), NEW=digest(new), TARGETS={**TARGETS, 'preview': t}, api=fake_api, gc=fake_gc, fetch=lambda u: new, put=lambda u, d: cloud.update(up=d),
                                 source=lambda s: cloud['zips'][s['generation']], traffic=lambda _: cloud['traffic'], probe=mock.Mock(side_effect=probes), directory=lambda f: {'a': {'id': 'a', 'contactos': [{'nombre': 'x'}]}}):
            try: update('preview'); err = ''
            except Hold as e: err = str(e)
            final = files(cloud['zips'][cloud['gen']])[FILE]
            again = ''
            try: update('preview')
            except Hold as e: again = str(e)
            return err, final, load('preview')['status'], cloud['patches'], again

    def test_update_and_revert(self):
        import tempfile
        ok = [401, 'UNAUTHENTICATED']
        with tempfile.TemporaryDirectory() as d: self.assertEqual(self.run_case([ok, ok], Path(d)), ('', digest(b'new'), 'UPDATED', 1, 'YA_DESPACHADO_USA_ESTADO'))
        with tempfile.TemporaryDirectory() as d: self.assertEqual(self.run_case([ok, [500, ''], ok], Path(d)), ('ACTUALIZACION_REVERTIDA', digest(b'old'), 'REVERTED', 2, 'YA_DESPACHADO_USA_ESTADO'))

    def test_destinations(self):
        f = API + PARENT + '/functions/'
        self.assertTrue(allowed('PATCH', f + 'orbit360ScopedPolicyRead?updateMask=buildConfig.source'))
        for m, u in [('PATCH', f + 'orbit360ScopedPolicyRead'), ('PATCH', f + 'orbit360ScopedPolicyRead?updateMask=serviceConfig'), ('PATCH', f + 'orbit360ProductOperationalCommand?updateMask=buildConfig.source'), ('DELETE', f + 'orbit360ScopedPolicyRead')]: self.assertFalse(allowed(m, u), u)

    def test_kept(self):
        a = {'a': {'id': 'a', 'contactos': [{'nombre': 'x'}]}}; b = {'a': {'id': 'a', 'contactos': [{'nombre': 'x', 'id': '1'}]}}
        self.assertTrue(kept(a, b)); self.assertFalse(kept(b, a)); self.assertFalse(kept(a, {}))

    def test_wrong_base(self): self.assertRaises(Hold, replaced, self.pack(b'other'), b'new')
    def test_live_needs_rehearsal(self): self.assertRaises(Hold, gate, '')
    def test_other_account(self): self.assertRaises(Hold, select_account, 'other@example.com')


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--preview', '--live', '--estado', '--self-test'): m.add_argument(x, action='store_true')
    m.add_argument('--revertir', choices=list(TARGETS)); a.add_argument('--ensayo', default=''); a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        select_account(args.account)
        if args.preview: update('preview')
        elif args.live: update('live', args.ensayo)
        elif args.revertir: revert(args.revertir)
        else: status()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
