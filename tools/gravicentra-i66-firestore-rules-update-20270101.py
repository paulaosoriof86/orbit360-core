#!/usr/bin/env python3
"""GI I6.6: close direct browser access to the tenant data in Firestore.
Publishes firestore.b4-003-scoped-candidate.rules over the exact rules that are
active now: a signed-in person may read only their own active membership and
everything else goes through the functions, which already check role, country
and status. No stored data is read or changed. Returns to the previous rules if
the check fails.
  --estado     read only: active rules and whether they can be updated
  --live       publish the rules, once
  --revertir   return to the previous rules
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest
from unittest import mock
from urllib import error, request

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('gi_functions', HERE / 'gravicentra-i66-corrections-functions-update-20270101.py')
base = importlib.util.module_from_spec(spec); spec.loader.exec_module(base)
Hold, need, digest = base.Hold, base.need, base.digest
PROJECT = base.PROJECT
RULES = HERE.parent / 'firestore.b4-003-scoped-candidate.rules'
NEW = '4a00680ba973f40e916b376d2b717b0853efd1dd929fd86df33268f4f13d2103'
OLD = '105f13e095d021a32d49c9b30400e7b509756f8bb45ea958c7483c7a2316bae3'
API = 'https://firebaserules.googleapis.com/v1/projects/' + PROJECT
RELEASE = f'projects/{PROJECT}/releases/cloud.firestore'
STATE = Path.home() / '.gi-reglas-20270101' / 'live.json'


def allowed(method, url):
    r = re.escape(API)
    return any(m == method and re.fullmatch(u, url) for m, u in [
        ('GET', r + '/releases/cloud\\.firestore'), ('GET', r + '/rulesets/[A-Za-z0-9-]+'), ('POST', r + '/rulesets'),
        ('PATCH', r + '/releases/cloud\\.firestore'), ('POST', r + ':test')])


def api(method, url, body=None):
    need(allowed(method, url), 'API_DESTINATION')
    p = subprocess.run(base.command(['gcloud', 'auth', 'print-access-token', '--account=' + base.ACCOUNT]), capture_output=True, text=True, timeout=60)
    need(p.returncode == 0, 'AUTH_UNAVAILABLE')
    q = request.Request(url, data=None if body is None else json.dumps(body).encode(), method=method, headers={'Authorization': 'Bearer ' + p.stdout.strip(), 'X-Goog-User-Project': PROJECT, 'Content-Type': 'application/json'})
    try:
        with request.urlopen(q, timeout=60) as r: return json.loads(r.read() or b'{}')
    except error.HTTPError as e:
        raise Hold(f'{method}_HTTP_{e.code} ' + e.read().decode('utf-8', 'replace')[:400]) from None


def norm(t): return t.replace('\r\n', '\n')
def load(): return json.loads(STATE.read_text('utf-8')) if STATE.is_file() else None
def store(x): STATE.parent.mkdir(mode=0o700, exist_ok=True); STATE.write_text(json.dumps(x, indent=1), 'utf-8')


def active():
    r = api('GET', API + '/releases/cloud.firestore'); s = api('GET', API + '/rulesets/' + r['rulesetName'].split('/')[-1])
    fs = s['source']['files']; need(len(fs) == 1, 'RULESET_FILES'); return r, fs[0]['content']


def verdicts(content):
    # Evaluated by Google on invented documents: nothing stored is read.
    doc = '/databases/(default)/documents/tenants/alianzas-soluciones/'
    me = {'uid': 'u1', 'tenantId': 'alianzas-soluciones', 'status': 'active', 'roles': ['Operativo']}
    def case(method, path, data, uid='u1'):
        req = {'method': method, 'path': doc + path, 'auth': {'uid': uid, 'token': {}}}
        c = {'expectation': 'ALLOW', 'request': req, 'resource': {'data': data}, 'functionMocks': [{'function': 'exists', 'args': [{'anyValue': {}}], 'result': {'value': True}}]}
        return c
    names = ['leerFichaPropia', 'leerFichaAjena', 'leerCliente', 'escribirPago']
    cases = [case('get', 'members/u1', me), case('get', 'members/u1', me, 'u2'), case('get', 'data/clientes/items/c1', {}), case('update', 'data/cobros/items/p1', {})]
    r = api('POST', API + ':test', {'source': {'files': [{'name': 'firestore.rules', 'content': content}]}, 'testSuite': {'testCases': cases}})
    need(not r.get('issues') and len(r.get('testResults', [])) == 4, 'RULES_TEST_' + json.dumps(r.get('issues'))[:200])
    return dict(zip(names, [x['state'] == 'SUCCESS' for x in r['testResults']]))


CLOSED = {'leerFichaPropia': True, 'leerFichaAjena': False, 'leerCliente': False, 'escribirPago': False}


def status():
    r, text = active(); h = digest(text.encode()); h2 = digest(norm(text).encode()); st = load()
    print(json.dumps({'ruleset': r['rulesetName'], 'updateTime': r.get('updateTime'), 'sha256': h, 'rules': {OLD: 'anterior', NEW: 'nuevas'}.get(h2, 'otras'), 'canUpdate': h2 == OLD, 'verdicts': verdicts(text), 'record': st and st['status']}, indent=1))


def point(ruleset):
    api('PATCH', API + '/releases/cloud.firestore', {'release': {'name': RELEASE, 'rulesetName': ruleset}})


def update():
    need(load() is None, 'YA_DESPACHADO_USA_ESTADO'); new = norm(RULES.read_bytes().decode()); need(digest(new.encode()) == NEW, 'NEW_RULES_DRIFT')
    r, text = active(); need(digest(norm(text).encode()) == OLD, 'ACTIVE_RULES_DRIFT'); need(verdicts(new) == CLOSED, 'NEW_RULES_VERDICTS')
    st = {'status': 'DISPATCHING', 'oldRuleset': r['rulesetName'], 'before': verdicts(text)}; store(st)
    made = api('POST', API + '/rulesets', {'source': {'files': [{'name': 'firestore.rules', 'content': new}]}})['name']; st['newRuleset'] = made; store(st)
    try:
        point(made); g, now = active(); need(g['rulesetName'] == made and now == new and verdicts(now) == CLOSED, 'READBACK')
    except BaseException as e:
        print('HOLD:', str(e), '- vuelven las reglas anteriores.'); revert(); raise Hold('REGLAS_REVERTIDAS') from e
    st.update(status='UPDATED', updatedAt=g.get('updateTime')); store(st); print(json.dumps({**st, 'after': CLOSED}, indent=1))


def revert():
    st = load(); need(st, 'SIN_ESTADO'); point(st['oldRuleset']); r, text = active()
    need(r['rulesetName'] == st['oldRuleset'] and digest(norm(text).encode()) == OLD, 'REVERT_READBACK')
    st['status'] = 'REVERTED'; store(st); print(json.dumps({'status': 'REVERTED', 'ruleset': r['rulesetName']}, indent=1))


class Tests(unittest.TestCase):
    def run_case(self, root, broken=False, text=None):
        me = sys.modules[__name__]; old = text or (HERE.parent / 'firestore.rules').read_bytes().decode().replace('\r\n', '\n'); cloud = {'rel': 'projects/x/rulesets/a', 'sets': {'a': old}}
        def fake(m, u, body=None):
            self.assertTrue(allowed(m, u), u)
            if u.endswith(':test'):
                shut = 'server-owned' in body['source']['files'][0]['content']; return {'testResults': [{'state': 'SUCCESS' if x else 'FAILURE'} for x in ([1, 0, 0, 0] if shut else [1, 0, 1, 1])]}
            if m == 'POST': cloud['sets']['b'] = body['source']['files'][0]['content'] + (' ' if broken else ''); return {'name': 'projects/x/rulesets/b'}
            if m == 'PATCH': cloud['rel'] = body['release']['rulesetName']; return {}
            return {'rulesetName': cloud['rel']} if '/releases/' in u else {'source': {'files': [{'content': cloud['sets'][u.split('/')[-1]]}]}}
        with mock.patch.multiple(me, api=fake, STATE=root / 'x' / 'live.json'):
            try: update(); out = ''
            except Hold as e: out = str(e)
            return out, cloud['rel'][-1]

    def test_cases(self):
        import tempfile
        for kw, want in [({}, ('', 'b')), ({'broken': True}, ('REGLAS_REVERTIDAS', 'a')), ({'text': 'other'}, ('ACTIVE_RULES_DRIFT', 'a'))]:
            with tempfile.TemporaryDirectory() as d: self.assertEqual(self.run_case(Path(d), **kw), want)

    def test_destinations(self):
        for m, u in [('DELETE', API + '/releases/cloud.firestore'), ('PATCH', API + '/releases/firebase.storage'), ('GET', API.replace(PROJECT, 'other') + '/releases/cloud.firestore')]: self.assertFalse(allowed(m, u))


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--live', '--estado', '--revertir', '--self-test'): m.add_argument(x, action='store_true')
    a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        base.select_account(args.account)
        if args.live: update()
        elif args.revertir: revert()
        else: status()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
