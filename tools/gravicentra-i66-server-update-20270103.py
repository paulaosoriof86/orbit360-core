#!/usr/bin/env python3
"""GI I6.6: server side of the accumulated release (2027-01-03).
Takes the source each function is serving now, replaces or adds only the files
listed here (pinned before and after) and deploys that. Runtime, identity,
variables, secrets, limits and every other file stay as they are. No stored
data is read or changed. If a check fails every updated function goes back.
  --estado     read only: served source, revision and whether it can be updated
  --live       update the functions, one after the other, once
  --revertir   return all of them to the previous version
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

PROJECT = 'ays-orbit-360-lab'
ACCOUNT_SHA256 = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
ACCOUNT = ''
TARGETS = {
    'gestiones': dict(name='orbit360OpsLeadsCommand', region='us-central1', files=(
        ('product-ops-leads-domain.js', '6135bf23f0e18eecd0a2252d275ba2c36fae1f876daea47386498d030314fc03',
         'd2d496583f0f2d4e126bf9d227915fc00c7b9ecfd31ce15508961fc324c1d839'),
        ('product-lead-ingress-contract.js', None,
         '3f99d83c56c8188bf795c37c8b53959ccdc269664c3ad2d2e9010349065cf205'),
        ('product-lead-ingress-owner-support.js', None,
         '089de8a1b1317113c7fc016c20993836a3236ef7b5575886b17b6eb34720bae5'),
    )),
    'configuracion': dict(name='orbit360TenantDomainConfig', region='us-central1', files=(
        ('tenant-domain-config.js', 'd3de1a2a3af09dd369a4ba4c7c1372f9349a30de39454ecfe1cb041b3f2c1372',
         '0e29c7725bab66f49430bf03a018522d712d28c83abe63613d2e6dde26e57819'),
    )),
    'operativo': dict(name='orbit360ProductOperationalCommand', region='us-central1', files=(
        ('product-operational-domain.js', 'fb8d4b0cc30905bf6b91f5e1cbfcf1d7f589c6635e7acd851b82613aadbe4939',
         'fda74134d55f5516cde8a548a5117e41f7f6f64f0fc40035ef83496c1913b595'),
        ('b4-003-scoped-bootstrap-reader.js', '7dbf87b8d8c991111923f8d7ffdfb51e7547193faf11ced65f42d5fb6d04fc7c',
         'd2b866be68e3a2f5167a36b9cc74e7c601b2a40135dc228ec6a8d6f4da0067b6'),
        ('commission-invoice-contract.js', None,
         'd181c9f67e398ee851b54d5d9198f8074feb2a6bf93af94c716f4a2338d133ec'),
        ('commission-invoice-command.js', None,
         '926ef1db86de84883f199f43d77098324adb555e960f2055c848049352bdf4ad'),
        ('gi-office-marker-boundary.js', None,
         '963fd8a6e80108b45d5072d870e0d9d08f4fe88e1adc765999233f94200951bd'),
        ('marketing-calendar-contract.js', None,
         'dd9e0998a93054155343fd1b3561dd755c3fa6beb00bd5c7293f4b2167db6bf5'),
        ('marketing-calendar-domain.js', None,
         '99168bbdff763dcc546c0706b2734f8f024f69abd07eef468ba22d452f4990fc'),
    )),
    'lectura': dict(name='orbit360ScopedPolicyRead', region='us-east1', files=(
        ('b4-003-scoped-related-reader.js', '26f09458f834d6464e9e858f1475b36ba61e7b626a884d0c158bae3bbc625a2e',
         '8b54711c1647a6075742b067ad1ee54ce772b3d31c6da7d3aea4abf56f2a7802'),
    )),
}
FUNCTIONS = Path(__file__).resolve().parents[1] / 'functions'
SOURCES = 'gcf-v2-sources-646761409743-'
ROOT = Path.home() / '.gi-servidor-20270103'
API = 'https://cloudfunctions.googleapis.com/v2/'


def parent(t): return f"projects/{PROJECT}/locations/{t['region']}"
def url_of(t): return API + parent(t) + '/functions/' + t['name']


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
    for t in TARGETS.values():
        fn = re.escape(url_of(t)); base = re.escape(API + parent(t))
        rules = [('GET', fn), ('PATCH', fn + r'\?updateMask=buildConfig\.source'),
                 ('POST', base + '/functions:generateUploadUrl'), ('GET', base + r'/operations/[A-Za-z0-9_-]+')]
        if any(m == method and re.fullmatch(u, url) for m, u in rules): return True
    return False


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
    need(src['bucket'] in {SOURCES + t['region'] for t in TARGETS.values()}, 'SOURCE_BUCKET')
    return gc('storage', 'cat', f"gs://{src['bucket']}/{src['object']}#{src['generation']}", raw=True)


def function(t): return api('GET', url_of(t))


def traffic(t):
    s = gc('run', 'services', 'describe', t['name'].lower(), '--region=' + t['region'])['status']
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


def new_file(name, after):
    # A Windows checkout may hold CRLF; the pin is over the committed LF bytes.
    b = (FUNCTIONS / name).read_bytes().replace(b'\r\n', b'\n'); need(digest(b) == after, 'NEW_FILE_DRIFT_' + name); return b


def missing_modules(data):
    # Every relative require of a shipped module must exist in the same package.
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = {i.filename for i in z.infolist()}; out = []
        for n in sorted(x for x in names if re.fullmatch(r'[^/]+\.c?js', x) and '.test.' not in x):
            for m in re.findall(r"require\('\./([^']+)'\)", z.read(n).decode('utf-8', 'replace')):
                if not {m, m + '.js', m + '.cjs', m + '.json'} & names: out.append(n + '>' + m)
        return out


def replaced(data, t):
    have = files(data); new = {n: new_file(n, after) for n, _, after in t['files']}
    for n, before, _ in t['files']: need(have.get(n) == before, 'SERVED_FILE_DRIFT_' + n)
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as z, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as w:
        for i in z.infolist(): w.writestr(i, new[i.filename] if i.filename in new else z.read(i), zipfile.ZIP_DEFLATED)
        for n in new:
            if n not in have: w.writestr(n, new[n], zipfile.ZIP_DEFLATED)
    data2 = out.getvalue(); need(files(data2) == {**have, **{n: a for n, _, a in t['files']}}, 'PACKAGE_DIFF')
    need(not set(missing_modules(data2)) - set(missing_modules(data)), 'MODULE_ABSENT ' + ' '.join(missing_modules(data2))); return data2


def settings(f):
    b = {k: v for k, v in f['buildConfig'].items() if k not in ('source', 'sourceProvenance', 'build', 'sourceToken')}
    s = {k: v for k, v in f['serviceConfig'].items() if k != 'revision'}
    return {'build': b, 'service': s, 'labels': f.get('labels', {}), 'environment': f.get('environment')}


def state_file(k): return ROOT / (k + '.json')
def load(k): return json.loads(state_file(k).read_text('utf-8')) if state_file(k).is_file() else None
def store(k, x):
    t = state_file(k).with_suffix('.tmp'); t.write_text(json.dumps(x, indent=1), 'utf-8'); os.replace(t, state_file(k))


def push(t, f, data, st, k):
    up = api('POST', API + parent(t) + '/functions:generateUploadUrl', {'environment': 'GEN_2'}); put(up['uploadUrl'], data)
    body = {'name': parent(t) + '/functions/' + t['name'], 'environment': 'GEN_2', 'buildConfig': {**{x: y for x, y in f['buildConfig'].items() if x not in ('sourceProvenance', 'build')}, 'source': {'storageSource': up['storageSource']}}}
    op = api('PATCH', url_of(t) + '?updateMask=buildConfig.source', body)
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
    print(json.dumps({'status': 'FUNCTION_UPDATED', 'function': t['name'], 'previous': rev, 'revision': st['newRevision'], 'updatedAt': st['updatedAt'], 'changedFiles': [n for n, _, _ in t['files']], 'probe': st['probe']}, indent=1))


def newest(t):
    # Naming a revision pins the traffic to it; the newest one must lead again or
    # the settings differ from the recorded ones and the next update cannot start.
    gc('run', 'services', 'update-traffic', t['name'].lower(), '--region=' + t['region'], '--to-latest')


def settle(k):
    """Finish a return that stopped after restoring the source: same code, newest revision."""
    t = TARGETS[k]; st = load(k); need(st, 'SIN_ESTADO'); f = function(t); rev = f['serviceConfig']['revision']
    old = (ROOT / (k + '-anterior.zip')).read_bytes(); need(digest(old) == st['oldZip'], 'REVERT_ZIP')
    need(f['state'] == 'ACTIVE' and files(source(f['buildConfig']['source']['storageSource'])) == files(old), 'FUENTE_SIN_RESTITUIR')
    now = traffic(t); need(now in ({st['oldRevision']: 100}, {rev: 100}), 'TRAFICO_AJENO')
    if now != {rev: 100} or settings(f) != st['settings']: newest(t)
    check(t, st, files(old), None); st.update(status='REVERTED', newRevision=rev); store(k, st); return rev


def revert(k):
    t = TARGETS[k]; st = load(k); need(st, 'SIN_ESTADO'); f = function(t); old_rev = st['oldRevision']
    if f['serviceConfig']['revision'] != old_rev:
        # First the traffic, which is immediate; then the source, so later deploys start from it.
        gc('run', 'services', 'update-traffic', t['name'].lower(), '--region=' + t['region'], '--to-revisions=' + old_rev + '=100')
        need(traffic(t) == {old_rev: 100}, 'REVERT_TRAFFIC'); print('El tráfico volvió a', old_rev)
        old = (ROOT / (k + '-anterior.zip')).read_bytes(); need(digest(old) == st['oldZip'], 'REVERT_ZIP')
        push(t, f, old, st, k); newest(t); f = check(t, st, files(old), f['serviceConfig']['revision'])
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
        f = function(t); src = f['buildConfig']['source']['storageSource']; st = load(k); data = source(src); h = files(data)
        seen = {n: 'nuevo' if h.get(n) == after else ('anterior' if h.get(n) == before else 'otro ' + str(h.get(n))) for n, before, after in t['files']}
        try: replaced(data, t); ready = True
        except Hold as e: ready = str(e)
        print(json.dumps({'function': t['name'], 'region': t['region'], 'state': f['state'], 'updateTime': f['updateTime'], 'revision': f['serviceConfig']['revision'], 'traffic': traffic(t), 'generation': src['generation'], 'zipSha256': digest(data),
                          'files': seen, 'canUpdate': ready, 'probe': probe(f), 'record': st and st['status']}, indent=1))


class Tests(unittest.TestCase):
    def run_case(self, fail_at, root, broken=False):
        me = sys.modules[__name__]; targets = {}; cloud = {}; new = {}; up = {}; calls = []
        for k, t in TARGETS.items():
            o = io.BytesIO(); fs = []
            with zipfile.ZipFile(o, 'w') as z:
                for n, before, _ in t['files']:
                    a = ('// new ' + n).encode(); b = ('// old ' + n).encode(); new[n] = a
                    fs.append((n, digest(b) if before else None, digest(a)))
                    if before: z.writestr(n, b)
                z.writestr('bootstrap.js', "require('./other')"); z.writestr('other.js', '')
            targets[k] = {**t, 'files': tuple(fs)}
            cloud[t['name']] = dict(rev='r0', gen='g0', zips={'g0': o.getvalue()}, traffic={'r0': 100}, latest=True, patches=0)
        def fake_api(m, u, body=None):
            self.assertTrue(allowed(m, u), u)
            if u.endswith('generateUploadUrl'): return {'uploadUrl': 'u', 'storageSource': {'bucket': 'b', 'object': 'o'}}
            if '/operations/' in u: return {'done': True}
            n = u.split('/functions/')[1].split('?')[0]; c = cloud[n]
            if m == 'PATCH':
                c['patches'] += 1; i = c['patches']; c['zips']['g%d' % i] = up['d']; c.update(gen='g%d' % i, rev='r%d' % i, traffic={'r%d' % i: 100} if c['latest'] else c['traffic'])
                return {'name': u.split(API)[1].split('/functions/')[0] + '/operations/op1'}
            return {'state': 'ACTIVE', 'updateTime': 'x', 'buildConfig': {'runtime': 'nodejs22', 'source': {'storageSource': {'bucket': SOURCES, 'object': n, 'generation': c['gen']}}}, 'serviceConfig': {'uri': n, 'revision': c['rev'], 'allTrafficOnLatestRevision': c['latest']}}
        def fake_gc(*a, raw=False):
            c = cloud[next(x for x in cloud if x.lower() == a[3])]; c['latest'] = a[-1] == '--to-latest' and not broken
            c['traffic'] = {c['rev'] if c['latest'] else c['traffic'].copy().popitem()[0] if a[-1] == '--to-latest' else a[-1].split('=')[1]: 100}
        def fake_probe(f):
            calls.append(1); return [500, ''] if len(calls) == fail_at else [401, 'UNAUTHENTICATED']
        with mock.patch.multiple(me, TARGETS=targets, ROOT=root, api=fake_api, gc=fake_gc, put=lambda u, d: up.update(d=d), new_file=lambda n, a: new[n], source=lambda s: cloud[s['object']]['zips'][s['generation']],
                                 traffic=lambda t: cloud[t['name']]['traffic'], probe=fake_probe):
            out = []
            for _ in range(2):
                try: live(); out.append('')
                except Hold as e: out.append(str(e))
            if broken:
                for k in targets: self.assertRaisesRegex(Hold, 'SETTINGS_CHANGED|SIN_ESTADO', revert, k)
                broken = False; out.append({settle(k) == cloud[targets[k]['name']]['rev'] for k in targets if load(k)}); out.append({c['latest'] for c in cloud.values()})
            served = [all(files(cloud[t['name']]['zips'][cloud[t['name']]['gen']]).get(n) == a for n, _, a in t['files']) for t in targets.values()]
            added = [n in files(cloud[t['name']]['zips'][cloud[t['name']]['gen']]) for t in targets.values() for n, b, _ in t['files'] if b is None]
            return out, served, added, [(load(k) or {}).get('status') for k in targets]

    def test_update_all(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            out, served, added, st = self.run_case(0, Path(d)); self.assertEqual((out, set(served), set(added), set(st)), (['', 'YA_DESPACHADO_USA_ESTADO'], {True}, {True}, {'UPDATED'}))

    def test_a_late_failure_returns_every_function(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            out, served, added, st = self.run_case(6, Path(d)); self.assertEqual((out[0], set(served), set(added), st), ('ACTUALIZACION_REVERTIDA', {False}, {False}, ['REVERTED'] * 3 + [None]))

    def test_a_return_left_halfway_is_settled(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            out, served, added, st = self.run_case(6, Path(d), True)
            self.assertEqual(out[2:], [{True}, {True}]); self.assertEqual((set(served), st), ({False}, ['REVERTED'] * 3 + [None]))

    def test_destinations(self):
        for t in TARGETS.values():
            f = url_of(t); self.assertTrue(allowed('PATCH', f + '?updateMask=buildConfig.source'))
            for m, u in [('PATCH', f), ('PATCH', f + '?updateMask=serviceConfig'), ('PATCH', f + 'Preview?updateMask=buildConfig.source'), ('DELETE', f)]: self.assertFalse(allowed(m, u), u)

    def test_repository_files_are_the_pinned_ones(self):
        for t in TARGETS.values():
            for n, _, after in t['files']: self.assertTrue(new_file(n, after))

    def test_other_served_file_or_missing_module_stops(self):
        t = TARGETS['lectura']; o = io.BytesIO()
        with zipfile.ZipFile(o, 'w') as z: z.writestr(t['files'][0][0], b'other')
        self.assertRaises(Hold, replaced, o.getvalue(), t)
        with zipfile.ZipFile(o, 'w') as z: z.writestr('a.js', "require('./b')")
        self.assertEqual(missing_modules(o.getvalue()), ['a.js>b'])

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
