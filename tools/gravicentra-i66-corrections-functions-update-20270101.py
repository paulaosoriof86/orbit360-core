#!/usr/bin/env python3
"""GI I6.6: server side of the corrections with applied payments and tax by line.
Takes the source each function is serving now, replaces the one file that
changed (pinned before and after) and deploys that. Runtime, identity,
variables, secrets, limits and every other file stay as they are. No stored
data is read or changed. If a check fails the previous revision comes back.
  --estado     read only: served source, revision and whether it can be updated
  --live       update the two functions, one after the other, once
  --revertir   return both to the previous version
New files are read from this repository: run it from a checkout of the release.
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
from urllib import error, request
import zipfile

PROJECT, REGION = 'ays-orbit-360-lab', 'us-central1'
ACCOUNT_SHA256 = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
ACCOUNT = ''
TARGETS = {
    'pagos': dict(name='orbit360CobrosReconciliationCommand', file='cobros-reconciliation-domain.js',
                  before='5c53e31a1daf933a3e8cddacfe1af90c1e866f567c6b58491bf9a6a7c6c99e3c', after='3719b56496954ecf46c75a804b85a8f959d6be6c2ed7d25b78a5b00ea1feef98'),
    'configuracion': dict(name='orbit360TenantDomainConfig', file='tenant-domain-config.js',
                          before='b9dbd2db95a8a8c8b256ca3d60b9b0f4ed95779271fcb2abb097676ee8bb1d28', after='d3de1a2a3af09dd369a4ba4c7c1372f9349a30de39454ecfe1cb041b3f2c1372'),
}
FUNCTIONS = Path(__file__).resolve().parents[1] / 'functions'
SOURCES = 'gcf-v2-sources-646761409743-us-central1'
ROOT = Path.home() / '.gi-correcciones-20270101'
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
    # No session and no data: the function must refuse it exactly as before.
    q = request.Request(f['serviceConfig']['uri'], data=b'{"data":{}}', method='POST', headers={'Content-Type': 'application/json'})
    try:
        with request.urlopen(q, timeout=90) as r: return [r.status, '']
    except error.HTTPError as e:
        try: return [e.code, (json.loads(e.read()).get('error') or {}).get('status', '')]
        except (ValueError, AttributeError): return [e.code, '']


def files(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z: return {i.filename: digest(z.read(i)) for i in z.infolist() if not i.is_dir()}


def new_file(t):
    # A Windows checkout may hold CRLF; the pin is over the committed LF bytes.
    b = (FUNCTIONS / t['file']).read_bytes().replace(b'\r\n', b'\n'); need(digest(b) == t['after'], 'NEW_FILE_DRIFT_' + t['file']); return b


def replaced(data, t):
    new = new_file(t); need(files(data).get(t['file']) == t['before'], 'SERVED_FILE_DRIFT_' + t['file'])
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as z, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as w:
        for i in z.infolist(): w.writestr(i, new if i.filename == t['file'] else z.read(i), zipfile.ZIP_DEFLATED)
    need(files(out.getvalue()) == {**files(data), t['file']: t['after']}, 'PACKAGE_DIFF'); return out.getvalue()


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
    return f


def update(k):
    t = TARGETS[k]; ROOT.mkdir(mode=0o700, exist_ok=True); need(load(k) is None, 'YA_DESPACHADO_USA_ESTADO')
    f = function(t); rev = f['serviceConfig']['revision']
    need(f['state'] == 'ACTIVE' and traffic(t) == {rev: 100}, 'BASE_STATE')
    old = source(f['buildConfig']['source']['storageSource']); data = replaced(old, t)
    (ROOT / (k + '-anterior.zip')).write_bytes(old)
    st = dict(status='DISPATCHING', function=t['name'], oldRevision=rev, oldZip=digest(old), settings=settings(f), probe=probe(f))
    need(st['probe'][0] in (400, 401, 403), 'BASE_PROBE'); store(k, st)
    try:
        push(t, f, data, st, k); g = check(t, st, files(data), rev)
    except BaseException as e:
        print('HOLD:', str(e))
        if 'STILL_RUNNING' in str(e): raise
        print('Se restituye la versión anterior.'); revert(k); raise Hold('ACTUALIZACION_REVERTIDA') from e
    st.update(status='UPDATED', newRevision=g['serviceConfig']['revision'], updatedAt=g['updateTime']); store(k, st)
    print(json.dumps({'status': 'FUNCTION_UPDATED', 'function': t['name'], 'previous': rev, 'revision': st['newRevision'], 'updatedAt': st['updatedAt'], 'changedFiles': [t['file']], 'probe': st['probe']}, indent=1))


def revert(k):
    t = TARGETS[k]; st = load(k); need(st, 'SIN_ESTADO'); f = function(t); old_rev = st['oldRevision']
    if f['serviceConfig']['revision'] != old_rev:
        # First the traffic, which is immediate; then the source, so later deploys start from it.
        gc('run', 'services', 'update-traffic', t['name'].lower(), '--region=' + REGION, '--to-revisions=' + old_rev + '=100')
        need(traffic(t) == {old_rev: 100}, 'REVERT_TRAFFIC'); print('El tráfico volvió a', old_rev)
        old = (ROOT / (k + '-anterior.zip')).read_bytes(); need(digest(old) == st['oldZip'], 'REVERT_ZIP')
        push(t, f, old, st, k); f = check(t, st, files(old), f['serviceConfig']['revision'])
    st.update(status='REVERTED', newRevision=f['serviceConfig']['revision']); store(k, st)
    print(json.dumps({'status': 'FUNCTION_REVERTED', 'function': t['name'], 'revision': st['newRevision']}, indent=1))


def live():
    done = []
    for k in TARGETS: need(load(k) is None, 'YA_DESPACHADO_USA_ESTADO')
    for k in TARGETS:
        try: update(k); done.append(k)
        except BaseException as e:
            if 'STILL_RUNNING' not in str(e):
                for x in reversed(done): revert(x)
            raise


def status():
    for k, t in TARGETS.items():
        f = function(t); src = f['buildConfig']['source']['storageSource']; st = load(k); data = source(src); h = files(data).get(t['file'])
        print(json.dumps({'function': t['name'], 'state': f['state'], 'updateTime': f['updateTime'], 'revision': f['serviceConfig']['revision'], 'traffic': traffic(t), 'generation': src['generation'], 'zipSha256': digest(data),
                          'file': {t['before']: 'anterior', t['after']: 'nuevo'}.get(h, 'otro ' + str(h)), 'canUpdate': h == t['before'], 'probe': probe(f), 'record': st and st['status']}, indent=1))


class Tests(unittest.TestCase):
    def run_case(self, probes, root):
        me = sys.modules[__name__]; targets = {}; cloud = {}; new = {}; up = {}
        for k, t in TARGETS.items():
            b, a = (k + ' old').encode(), (k + ' new').encode(); o = io.BytesIO()
            with zipfile.ZipFile(o, 'w') as z: z.writestr(t['file'], b); z.writestr('index.js', b'x')
            targets[k] = {**t, 'before': digest(b), 'after': digest(a)}; new[t['file']] = a
            cloud[t['name']] = dict(rev='r0', gen='g0', zips={'g0': o.getvalue()}, traffic={'r0': 100}, patches=0)
        def fake_api(m, u, body=None):
            self.assertTrue(allowed(m, u), u)
            if u.endswith('generateUploadUrl'): return {'uploadUrl': 'u', 'storageSource': {'bucket': 'b', 'object': 'o'}}
            if '/operations/' in u: return {'done': True}
            n = u.split('/functions/')[1].split('?')[0]; c = cloud[n]
            if m == 'PATCH':
                c['patches'] += 1; i = c['patches']; c['zips']['g%d' % i] = up['d']; c.update(gen='g%d' % i, rev='r%d' % i, traffic={'r%d' % i: 100})
                return {'name': PARENT + '/operations/op1'}
            return {'state': 'ACTIVE', 'updateTime': 'x', 'buildConfig': {'runtime': 'nodejs22', 'source': {'storageSource': {'bucket': SOURCES, 'object': n, 'generation': c['gen']}}}, 'serviceConfig': {'uri': 'x', 'revision': c['rev']}}
        def fake_gc(*a, raw=False):
            n = next(x for x in cloud if x.lower() == a[3]); cloud[n]['traffic'] = {a[-1].split('=')[1]: 100}
        with mock.patch.multiple(me, TARGETS=targets, ROOT=root, api=fake_api, gc=fake_gc, put=lambda u, d: up.update(d=d), new_file=lambda t: new[t['file']], source=lambda s: cloud[s['object']]['zips'][s['generation']],
                                 traffic=lambda t: cloud[t['name']]['traffic'], probe=mock.Mock(side_effect=probes)):
            out = []
            for _ in range(2):
                try: live(); out.append('')
                except Hold as e: out.append(str(e))
            return out, [files(cloud[t['name']]['zips'][cloud[t['name']]['gen']])[t['file']] == t['after'] for t in targets.values()], [load(k)['status'] for k in targets]

    def test_update_and_revert(self):
        import tempfile
        ok = [401, 'UNAUTHENTICATED']
        with tempfile.TemporaryDirectory() as d: self.assertEqual(self.run_case([ok] * 4, Path(d)), (['', 'YA_DESPACHADO_USA_ESTADO'], [True, True], ['UPDATED'] * 2))
        # The second one fails: both return.
        with tempfile.TemporaryDirectory() as d: self.assertEqual(self.run_case([ok, ok, ok, [500, ''], ok, ok], Path(d)), (['ACTUALIZACION_REVERTIDA', 'YA_DESPACHADO_USA_ESTADO'], [False, False], ['REVERTED'] * 2))

    def test_destinations(self):
        f = API + PARENT + '/functions/orbit360CobrosReconciliationCommand'
        self.assertTrue(allowed('PATCH', f + '?updateMask=buildConfig.source'))
        for m, u in [('PATCH', f), ('PATCH', f + '?updateMask=serviceConfig'), ('PATCH', f + 'Preview?updateMask=buildConfig.source'), ('DELETE', f)]: self.assertFalse(allowed(m, u), u)

    def test_repository_files_are_the_pinned_ones(self):
        for t in TARGETS.values(): self.assertTrue(new_file(t))

    def test_other_served_file_stops(self):
        t = TARGETS['pagos']; o = io.BytesIO()
        with zipfile.ZipFile(o, 'w') as z: z.writestr(t['file'], b'other')
        self.assertRaises(Hold, replaced, o.getvalue(), t)

    def test_other_account(self): self.assertRaises(Hold, select_account, 'other@example.com')


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--live', '--estado', '--revertir', '--self-test'): m.add_argument(x, action='store_true')
    a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        select_account(args.account)
        if args.live: live()
        elif args.revertir:
            for k in reversed(list(TARGETS)):
                if load(k): revert(k)
        else: status()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
