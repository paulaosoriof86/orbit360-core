#!/usr/bin/env python3
"""GI CD01: open, feed and close the single publication window of the insurer editor.
  --comprobar   read only: writer token scope, retained plan, LIVE and trigger state
  --ensayo-live LIVE server check with the two test accounts on a fictional insurer
  --preparar    temporary permissions for gi-cd01-hosting and trigger in publish mode
  --admitir ID  admission that binds the waiting observer build and its Preview proof
  --retirar     remove exactly the permissions added here
It never publishes: that takes the versioned request in the canonical branch and
the trigger. Secrets are used in memory only and are never printed.
"""
import argparse
import base64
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
import unittest
from urllib import error, parse, request

PROJECT, TENANT = 'ays-orbit-360-lab', 'alianzas-soluciones'
ACCOUNT_SHA256 = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
ACCOUNT = ''
SA = 'gi-cd01-hosting@ays-orbit-360-lab.iam.gserviceaccount.com'
MEMBER = 'serviceAccount:' + SA
OBSERVER = 'gi-editor-role-qa@ays-orbit-360-lab.iam.gserviceaccount.com'
BUCKET = 'ays-orbit360-firestore-private-backup-646761409743'
TOKEN, QA_SECRET = 'gi-cd01-github-writer', 'gi-editor-role-qa-accounts'
REPO, WRITER = 'paulaosoriof86/orbit360-core', ['paulaosoriof86', '285500409']
TRIGGER = 'cecfc017-3cfd-4f0c-9e92-0526d23a4bb4'
TRIGGER_URL = f'https://cloudbuild.googleapis.com/v1/projects/{PROJECT}/locations/global/triggers/{TRIGGER}'
END = '2027-01-07T06:00:00Z'
AUTHORITY = ['cmsg_017tCAakCUdcxaXVjwtF4svr6VpVpArk7inDiqT2fkRkbH']
DIGEST = 'a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880'
PACKAGE, PREVIEW = '6bc7eaf7-d93c-4d89-a57e-40c651d1c196', '12ab0ca9-fe32-47ea-b047-c87e5337ccee'
ARTIFACT = 'sha256:042fdc0cfdf3813b91f779e36719171fc966da54cc39250ac63d0b7283912939'
VERSION = 'sites/ays-orbit-360-lab/versions/af417d7dfa2e9358'
LIVE = 'sites/ays-orbit-360-lab/versions/332999a55b189108'
AUTHORITY_HEAD = '53b431cb018b19e1d8e21829183a5bf0ba4b6cac'
EVIDENCE = f'i66/source-checkpoints/focal-hosting-package/{DIGEST}/'
ADMISSIONS = f'i66/cd01-admissions/{DIGEST}/'
LIST_ROLE = 'giCd01EvidenceList'
ROOT = Path.home() / '.gi-cd01-publish-20270101'
# Canonical branch after PR 177; only the versioned request may follow it.
HEAD, TREE = '1a2ffa4051da15c9891c1bfaef812b77f34fb498', 'af3237c1a9c730fbd34653279ba5ded61ce9a3ab'
OLD = {'head': 'eec1cdc9755ff77a58d7a9be92385b8202ab3fab', 'tree': '92d8c2822dd8850eb2bdd23f24bfea024e386508', 'window': "notBefore:'2026-12-31T21:45:00Z',expiresAt:'2027-01-03T06:00:00Z'"}
OWNER_BLOB = ('3d209ae31f2a227605d7f0cef49e1a881bd6332c', '86cb1f4bb3d26ad22964659746b6a8b2b9aa0558')
CONTROL_BLOB = ('d9f3729141f6389362acb97dff1dc00dd4317d22', '6f80027f6ce679049bebe3a22679b1a6bf829b9b')
OPERATION = ("eq(c.operation,'CERTIFY_RETAINED_EDITOR','CD01_CERTIFICATION_WINDOW_ONLY');", "eq(c.operation,'PUBLISH_RETAINED_EDITOR','CD01_PUBLICATION_WINDOW_ONLY');")
SCOPE = ("eq(c.scope,{buildProduct:false,deploy:false,production:false,businessDataWrites:false,externalCommunications:false,iamChanges:false,releaseAuthorityMutation:false,consumeClaim:false},'CD01_CERTIFICATION_SCOPE_ONLY');",
         "eq(c.scope,{buildProduct:false,deploy:true,production:true,businessDataWrites:false,externalCommunications:false,iamChanges:false,releaseAuthorityMutation:true,consumeClaim:true},'CD01_PUBLICATION_SCOPE_ONLY');")
# sha256 (16) of every launcher argument as it is installed today.
ARGS = ['ecb54b52af2c218f', '8e3c081d66fbfdb7', '0c3603e13e24a40b', '6bbeddf736661e70', '13cda25ba0c5144f', '41b26e794b034388', '51045813cadc6715', 'bcc10cae03ae2bbf']


class Hold(RuntimeError): pass


def need(ok, msg):
    if not ok: raise Hold(msg)


def canonical(x): return json.dumps(x, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
def digest(x): return hashlib.sha256(x).hexdigest()
def utcnow(): return dt.datetime.now(dt.timezone.utc)
def stamp(t): return t.strftime('%Y-%m-%dT%H:%M:%SZ')


def command(args, windows=None, which=shutil.which):
    if not (os.name == 'nt' if windows is None else windows): return list(args)
    exe = which(args[0]); need(exe, 'COMMAND_ABSENT_' + args[0])
    if args[0] != 'gcloud': return [exe, *args[1:]]
    sdk = Path(exe).resolve().parent.parent; entry = sdk / 'lib' / 'gcloud.py'; need(entry.is_file(), 'GCLOUD_ENTRY_ABSENT')
    py = sdk / 'platform' / 'bundledpython' / 'python.exe'
    return [str(py) if py.is_file() else sys.executable, str(entry), *args[1:]]


def select_account(account):
    # Process-only selection; the machine's active account is not changed.
    global ACCOUNT
    need(digest(account.encode()) == ACCOUNT_SHA256, 'CUENTA_ADMINISTRATIVA_INCORRECTA'); ACCOUNT = account
    os.environ['CLOUDSDK_CORE_ACCOUNT'] = account; os.environ['CLOUDSDK_CORE_DISABLE_FILE_LOGGING'] = '1'


def gc(*args, raw=False):
    p = subprocess.run(command(['gcloud', *args, '--project=' + PROJECT, '--account=' + ACCOUNT, *([] if raw else ['--format=json']), '--quiet']), capture_output=True, timeout=180)
    if p.returncode: raise Hold('GCLOUD_FAILED ' + ' '.join(args[:3]) + ' ' + p.stderr.decode('utf-8', 'replace').strip()[-300:])
    return p.stdout if raw else (json.loads(p.stdout) if p.stdout.strip() else None)


def http(url, body=None, headers=None, method=None):
    q = request.Request(url, data=None if body is None else canonical(body), method=method, headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        with request.urlopen(q, timeout=90) as r: return r.status, r.read()
    except error.HTTPError as e: return e.code, e.read()


def google(method, url, body=None):
    need((method, url) in {('GET', TRIGGER_URL), ('PATCH', TRIGGER_URL + '?updateMask=build'), ('GET', f'https://firebasehosting.googleapis.com/v1beta1/sites/{PROJECT}/channels/live/releases?pageSize=1')}, 'API_DESTINATION')
    t = gc('auth', 'print-access-token', raw=True).decode().strip()
    code, data = http(url, body, {'Authorization': 'Bearer ' + t, 'X-Goog-User-Project': PROJECT}, method)
    need(code == 200, f'{method}_HTTP_{code}'); return json.loads(data)


def live(): return google('GET', f'https://firebasehosting.googleapis.com/v1beta1/sites/{PROJECT}/channels/live/releases?pageSize=1')['releases'][0]['version']['name']


def writer():
    # The token only travels to GitHub. Write access is read from the push handshake; nothing is pushed.
    t = gc('secrets', 'versions', 'access', 'latest', '--secret=' + TOKEN, raw=True).decode('utf-8').strip(); need(len(t) > 20, 'TOKEN_VACIO')
    h = {'Authorization': 'Bearer ' + t, 'User-Agent': 'Gravicentra-CD01', 'Accept': 'application/vnd.github+json'}
    code, data = http('https://api.github.com/user', headers=h); need(code == 200, f'TOKEN_USUARIO_HTTP_{code}'); u = json.loads(data)
    need([u['login'], str(u['id'])] == WRITER, 'TOKEN_DE_OTRA_CUENTA')
    code, data = http('https://api.github.com/repos/' + REPO, headers=h); need(code == 200 and json.loads(data)['permissions'].get('push') is True, f'TOKEN_REPOSITORIO_HTTP_{code}')
    basic = base64.b64encode(('x-access-token:' + t).encode()).decode()
    code, _ = http(f'https://github.com/{REPO}.git/info/refs?service=git-receive-pack', headers={'Authorization': 'Basic ' + basic, 'User-Agent': 'git/2.45'})
    need(code == 200, f'TOKEN_SIN_ESCRITURA_HTTP_{code}')
    return {'login': u['login'], 'contentsWrite': True}


def plan():
    b = gc('builds', 'describe', PREVIEW, '--region=us-central1'); p = json.loads(''.join(b['steps'][0]['args'][2:])); h = p['mechanismSha']
    code, data = http(f'https://api.github.com/repos/{REPO}/compare/{h}...{AUTHORITY_HEAD}', headers={'User-Agent': 'Gravicentra-CD01'}); c = json.loads(data)
    code2, data = http(f'https://api.github.com/repos/{REPO}/commits/{h}', headers={'User-Agent': 'Gravicentra-CD01'}); v = json.loads(data)
    return {'mechanismSha': h, 'ancestorOfAuthority': code == 200 and c.get('status') in ('ahead', 'identical'), 'githubVerified': code2 == 200 and v['commit']['verification']['verified']}


def launcher(trigger):
    a = trigger['build']['steps'][1]['args']
    return 'CERTIFICAR' if [digest(x.encode())[:16] for x in a] == ARGS else 'PUBLICAR' if any(OPERATION[1] in x for x in a) else 'OTRO'


def publish_mode(trigger, start, end):
    t = copy.deepcopy(trigger); a = t['build']['steps'][1]['args']
    need(t.get('id') == TRIGGER and t.get('disabled') is not True and launcher(t) == 'CERTIFICAR', 'TRIGGER_PREIMAGE')
    for old, new in ((OLD['head'], HEAD), (OLD['tree'], TREE), (OLD['window'], f"notBefore:'{start}',expiresAt:'{end}'"), OWNER_BLOB, CONTROL_BLOB, OPERATION, SCOPE):
        need(sum(x.count(old) for x in a) == 1, 'TRIGGER_LITERAL ' + old[:40]); a[:] = [x.replace(old, new) for x in a]
    need(all(len(x) < 10000 for x in a), 'TRIGGER_ARG_LIMIT'); return t


def bindings():
    te = f'request.time < timestamp("{END}")'; name = lambda p: f'resource.name.startsWith("projects/_/buckets/{BUCKET}/objects/{p}")'
    b = lambda role, title, text, expr=te: dict(role=role, members=[MEMBER], condition=dict(title=title, description=text, expression=expr))
    return {'project': [b('roles/firebasehosting.admin', 'GI_CD01_EDITOR_PUBLISH', 'Publish the certified insurer editor')],
            'bucket': [b('roles/storage.objectCreator', 'GI_CD01_EDITOR_EVIDENCE_ADD', 'Add evidence of this release', f'{te} && {name(EVIDENCE)}'),
                       b(f'projects/{PROJECT}/roles/giCd01ArtifactRead', 'GI_CD01_EDITOR_EVIDENCE_READ', 'Read evidence and admission of this release', f'{te} && ({name(EVIDENCE)} || {name(ADMISSIONS)})'),
                       b(f'projects/{PROJECT}/roles/{LIST_ROLE}', 'GI_CD01_EDITOR_NAMES', 'List names only')],
            'secret': [b('roles/secretmanager.secretAccessor', 'GI_CD01_EDITOR_WRITER', 'Use the repository writer token')]}


def target(scope): return {'project': ['projects'], 'bucket': ['storage', 'buckets'], 'secret': ['secrets']}[scope], {'project': PROJECT, 'bucket': 'gs://' + BUCKET, 'secret': TOKEN}[scope]
def policy(scope): g, n = target(scope); return gc(*g, 'get-iam-policy', n) or {}
def ours(scope): return {canonical(b) for b in bindings()[scope]}


def set_ours(scope, present):
    p = policy(scope); rows = p.get('bindings', []); held = [b for b in rows if canonical(b) in ours(scope)]
    need(len(held) in (0, len(ours(scope))), 'PERMISO_PARCIAL_' + scope)
    if bool(held) == present: return
    titles = {b['condition']['title'] for b in bindings()[scope]}
    need(len(held) > 0 or not any(b.get('condition', {}).get('title') in titles for b in rows), 'TITULO_EXISTENTE_' + scope)
    q = copy.deepcopy(p); q['bindings'] = [b for b in rows if canonical(b) not in ours(scope)] + (bindings()[scope] if present else []); q['version'] = 3
    need(q.get('etag'), 'ETAG_' + scope)
    fd, name = tempfile.mkstemp(prefix='policy-', dir=ROOT)
    try:
        with os.fdopen(fd, 'wb') as f: f.write(canonical(q))
        g, n = target(scope); gc(*g, 'set-iam-policy', n, name, *(['--etag=' + p['etag']] if scope == 'bucket' else []))
    finally: os.unlink(name)
    key = lambda x: sorted(canonical({**b, 'members': sorted(b['members'])}) for b in x.get('bindings', []))
    need(key(policy(scope)) == key(q), 'PERMISO_LECTURA_' + scope)


def list_role(create):
    rows = [r for r in gc('iam', 'roles', 'list') if r['name'].endswith('/' + LIST_ROLE)]
    if not rows and create: gc('iam', 'roles', 'create', LIST_ROLE, '--title=GI CD01 evidence names', '--permissions=storage.objects.list', '--stage=GA')
    r = gc('iam', 'roles', 'describe', LIST_ROLE) if rows or create else None
    need(r is None or r.get('includedPermissions') == ['storage.objects.list'], 'ROL_LISTA_DISTINTO'); return r is not None


def save(name, x):
    ROOT.mkdir(mode=0o700, exist_ok=True); fd = os.open(ROOT / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'wb') as f: f.write(canonical(x))


def check():
    out = {'token': writer(), 'plan': plan(), 'live': live(), 'trigger': launcher(google('GET', TRIGGER_URL))}
    print(json.dumps(out, indent=1)); return out


def prepare(read_authority):
    # Reading evidence was authorized apart from the other permissions.
    need(re.fullmatch(r'cmsg_[A-Za-z0-9]{20,80}', read_authority or ''), 'FALTA_AUTORIZACION_DE_LECTURA')
    c = check(); need(c['live'] == LIVE and c['trigger'] == 'CERTIFICAR' and c['plan']['ancestorOfAuthority'] and c['plan']['githubVerified'], 'PREIMAGEN')
    rows = gc('builds', 'list', '--region=global', '--filter=status=(PENDING QUEUED WORKING)', '--limit=100'); need(not any(x.get('buildTriggerId') == TRIGGER for x in rows), 'CD01_ACTIVO')
    p = subprocess.run(command(['git', 'ls-remote', '--exit-code', f'https://github.com/{REPO}.git', 'refs/heads/recovery/fase-a-clean-20260831']), capture_output=True, text=True, timeout=120)
    need(p.stdout.split()[:1] == [HEAD], 'BRANCH_MOVED')
    before = google('GET', TRIGGER_URL); start = utcnow() - dt.timedelta(minutes=2); end = start + dt.timedelta(hours=23)
    want = publish_mode(before, stamp(start), stamp(end)); save('disparador-anterior.json', before)
    try:
        list_role(True)
        for s in ('project', 'bucket', 'secret'): set_ours(s, True)
        google('PATCH', TRIGGER_URL + '?updateMask=build', want); after = google('GET', TRIGGER_URL)
        need(after['build'] == want['build'] and {k: v for k, v in after.items() if k != 'build'} == {k: v for k, v in before.items() if k != 'build'}, 'TRIGGER_READBACK')
    except BaseException as e:
        print('HOLD:', str(e)); print('Se retiran los permisos y se restituye el disparador.'); retire(); raise Hold('PREPARACION_REVERTIDA') from e
    out = {'status': 'CD01_PUBLISH_WINDOW_READY', 'head': HEAD, 'window': [stamp(start), stamp(end)], 'permissionsUntil': END, 'authority': AUTHORITY + [read_authority], 'published': False}
    save('recibo-preparacion.json', out); print(json.dumps(out, indent=1))


def retire():
    for s in ('secret', 'bucket', 'project'): set_ours(s, False)
    f = ROOT / 'disparador-anterior.json'
    if f.is_file():
        before, now = json.loads(f.read_text('utf-8')), google('GET', TRIGGER_URL)
        if now['build'] != before['build']: need(launcher(now) == 'PUBLICAR', 'TRIGGER_AJENO'); google('PATCH', TRIGGER_URL + '?updateMask=build', {**now, 'build': before['build']})
        need(google('GET', TRIGGER_URL)['build'] == before['build'], 'TRIGGER_RESTITUCION')
    print(json.dumps({'status': 'CD01_PUBLISH_PERMISSIONS_REMOVED', 'trigger': launcher(google('GET', TRIGGER_URL))}))


def step_digest(steps): return digest(canonical([{k: v for k, v in s.items() if k not in ('status', 'timing', 'pullTiming', 'exitCode')} for s in steps]))


def admit(build):
    need(re.fullmatch(r'[0-9a-f-]{36}', build), 'OBSERVADOR'); b = gc('builds', 'describe', build, '--region=global')
    need([b['status'], b['serviceAccount']] == ['WORKING', f'projects/{PROJECT}/serviceAccounts/{OBSERVER}'] and 'gi-editor-role-qa' in b.get('tags', []), 'OBSERVADOR_NO_ACTIVO')
    need(live() == LIVE and launcher(google('GET', TRIGGER_URL)) == 'PUBLICAR', 'VENTANA_NO_LISTA')
    pre = EVIDENCE + f'runtime/{PREVIEW}/preview/'; att = json.loads(gc('storage', 'cat', f'gs://{BUCKET}/{pre}attestation.json', raw=True))
    need([att['phase'], att['requestDigest'], att['artifactDigest'], att['hostingVersion'], att['result']] == ['preview', DIGEST, ARTIFACT, VERSION, 'PASS'], 'ATESTACION_PREVIEW')
    e = att['evidence']; raw = gc('storage', 'cat', f"{e['uri']}#{e['generation']}", raw=True)
    need(e['uri'] == f"gs://{BUCKET}/{pre}{e['sha256']}.json" and digest(raw) == e['sha256'] and json.loads(raw)['result'] == 'PASS', 'EVIDENCIA_PREVIEW')
    q = {'schema': 'GI_CD01_INDEPENDENT_ROLE_QA_ADMISSION_V1', 'requestDigest': DIGEST, 'packageBuildId': PACKAGE, 'previewBuildId': PREVIEW, 'artifactDigest': ARTIFACT, 'hostingVersion': VERSION, 'scope': 'SYNTHETIC_EDITOR_ONLY',
         'authorized': True, 'revoked': False, 'authority': AUTHORITY[0], 'expiresAt': stamp(utcnow() + dt.timedelta(hours=2)), 'previewEvidence': e,
         'liveObserver': {'buildId': build, 'region': 'global', 'serviceAccount': OBSERVER, 'inlineStepsSha256': step_digest(b['steps'])}}
    f = ROOT / 'admision.json'; f.write_bytes(canonical(q)); uri = f'gs://{BUCKET}/{ADMISSIONS}role-qa.json'
    gc('storage', 'cp', '--if-generation-match=0', '--content-type=application/json', str(f), uri)
    need(gc('storage', 'cat', uri, raw=True) == canonical(q), 'ADMISION_LECTURA'); print(json.dumps({'status': 'CD01_EDITOR_ADMITTED', 'observer': build, 'expiresAt': q['expiresAt']}, indent=1))


def rehearse_live():
    users = json.loads(gc('secrets', 'versions', 'access', '1', '--secret=' + QA_SECRET, raw=True)); key = json.loads(http('https://app.aysseguros.com/__/firebase/init.json')[1])['apiKey']
    run = secrets.token_hex(4); out = {}
    for role, label in (('direccion', 'Dirección'), ('operativo', 'Operativo')):
        need(re.fullmatch(rf'i66qa-{role}-[a-z0-9]{{8}}@example\.invalid', users[role]['email']), 'QA_ACCOUNT')
        code, data = http('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + parse.quote(key), {**users[role], 'returnSecureToken': True}, {'Referer': 'https://app.aysseguros.com/'}); need(code == 200, f'QA_SIGN_IN_{code}')
        h = {'Authorization': 'Bearer ' + json.loads(data)['idToken'], 'Origin': 'https://app.aysseguros.com'}
        def call(region, name, body): code, data = http(f'https://{region}-{PROJECT}.cloudfunctions.net/{name}', {'data': body}, h); x = json.loads(data); return x.get('result') or {'error': (x.get('error') or {}).get('status', str(code)), 'detail': str((x.get('error') or {}).get('message', ''))[:120]}
        iid = f'i66qa_asg_b4003qa_{role}_{run}'
        def command_(op, action, payload, active=label, target_id=iid): return call('us-central1', 'orbit360ProductOperationalCommand', {'tenantId': TENANT, 'activeRole': active, 'requestId': f'i66qa_asg_{op}_{role}_{run}', 'mutations': [{'action': action, 'collection': 'aseguradoras', 'id': target_id, 'payload': payload, 'auditReason': 'Prueba sintética I66'}]})
        def read():
            cursor = None
            for _ in range(20):
                r = call('us-east1', 'orbit360ScopedPolicyRead', {'tenantId': TENANT, 'collection': 'aseguradoras', 'country': 'GT', 'activeRole': label, 'mode': 'list', 'pageSize': 50, **({'cursor': cursor} if cursor else {})}); need(r.get('ok'), 'QA_READ ' + json.dumps(r)[:200])
                hit = [x for x in r['rows'] if x['id'] == iid]
                if hit: return hit[0]
                cursor = r.get('nextCursor')
                if not cursor: return None
        contact = {'id': 'i66qa_contact_a', 'nombre': 'Contacto ficticio', 'area': 'Comercial', 'tel': '000', 'pais': 'GT', 'principal': True, 'sourceRowId': 'i66qa_row_a', 'provenance': {'sourceId': 'i66qa_source'}}
        row = {'id': iid, 'tenantId': TENANT, 'pais': 'GT', 'moneda': 'GTQ', 'nombre': 'PRUEBA I66 ' + label, 'canonicalName': 'PRUEBA I66 ' + label, 'activo': True, 'vinculada': True, 'estado': 'Activa', 'ramos': ['Auto'], 'observaciones': 'Antes', 'contactos': [contact], 'portales': [], 'cuentas': [], 'docsRequeridos': [], '__syntheticQa': True}
        r = {'create': command_('create', 'insert', row)}
        try:
            r['update'] = command_('update', 'update', {'observaciones': 'Después', 'contactos': [{**contact, 'tel': '999'}], '__syntheticQa': True}); got = read() or {}
            r['saved'] = got.get('observaciones') == 'Después' and (got.get('contactos') or [None])[0] == {**contact, 'tel': '999'}
            r['deniedRole'] = command_('role', 'update', {'observaciones': 'NO', '__syntheticQa': True}, 'Asesor').get('error')
            r['deniedCountry'] = command_('country', 'insert', {**row, 'id': iid + '_co', 'pais': 'CO'}, label, iid + '_co').get('error')
        finally: r['remove'] = command_('remove', 'remove', None); r['gone'] = read() is None
        out[role] = {k: (v.get('ok') or v) if isinstance(v, dict) else v for k, v in r.items()}
    good = all(x['create'] is True and x['update'] is True and x['saved'] and x['deniedRole'] == x['deniedCountry'] == 'PERMISSION_DENIED' and x['gone'] for x in out.values())
    print(json.dumps({'status': 'LIVE_SERVER_REHEARSAL_' + ('PASS' if good else 'FAIL'), 'roles': out}, indent=1, ensure_ascii=False)); need(good, 'ENSAYO_LIVE')


class Tests(unittest.TestCase):
    def test_trigger(self):
        f = os.environ.get('GI_LAUNCHER_TEXTS')
        if not f: self.skipTest('launcher texts not supplied')
        args = json.loads(Path(f).read_text('utf-8')); t = {'id': TRIGGER, 'build': {'steps': [{}, {'args': args}]}}
        self.assertEqual(launcher(t), 'CERTIFICAR'); q = publish_mode(t, 'A', 'B'); self.assertEqual(launcher(q), 'PUBLICAR')
        self.assertEqual([a == b for a, b in zip(args, q['build']['steps'][1]['args'])], [True] * 5 + [False, True, True]); self.assertRaises(Hold, publish_mode, q, 'A', 'B')
        Path(f + '.out').write_text(q['build']['steps'][1]['args'][5] + q['build']['steps'][1]['args'][6] + q['build']['steps'][1]['args'][7], 'utf-8')
    def test_bindings(self):
        for rows in bindings().values():
            for b in rows: self.assertIn(END, b['condition']['expression']); self.assertEqual(b['members'], [MEMBER])
        for b in bindings()['bucket'][:2]: self.assertIn(DIGEST, b['condition']['expression'])
        self.assertEqual(len(bindings()['secret']), 1)
    def test_needs_read_authority(self): self.assertRaises(Hold, prepare, '')
    def test_destinations(self): self.assertRaises(Hold, google, 'DELETE', TRIGGER_URL); self.assertRaises(Hold, google, 'POST', 'https://firebasehosting.googleapis.com/')
    def test_step_digest(self): self.assertEqual(step_digest([{'id': 'a', 'status': 'WORKING', 'args': ['é/"']}]), digest('[{"args":["é/\\""],"id":"a"}]'.encode()))
    def test_other_account(self): self.assertRaises(Hold, select_account, 'other@example.com')


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--comprobar', '--ensayo-live', '--preparar', '--retirar', '--self-test'): m.add_argument(x, action='store_true')
    m.add_argument('--admitir', default=''); a.add_argument('--autorizacion-lectura', default=''); a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        select_account(args.account)
        if args.comprobar: check()
        elif args.ensayo_live: rehearse_live()
        elif args.preparar: prepare(args.autorizacion_lectura)
        elif args.admitir: admit(args.admitir)
        else: retire()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
