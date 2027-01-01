#!/usr/bin/env python3
"""GI CD01: single publication window of the pending screens (focal release 5).
Same steps and controls as the insurer editor release, whose tested functions it
reuses; only the release facts, the launcher literals and the admission change.
  --comprobar | --preparar | --admitir ID | --retirar | --self-test
  --hechos FILE  provider facts of this release: package and Preview builds,
                 artifact, Hosting version and the canonical head to install over
"""
import argparse
import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import unittest

_s = importlib.util.spec_from_file_location('gi_cd01_publish', Path(__file__).resolve().with_name('gravicentra-cd01-editor-publish-prepare-20270101.py'))
b = importlib.util.module_from_spec(_s); _s.loader.exec_module(b)
need, Hold = b.need, b.Hold
AUTH = 'cmsg_017tCAakCUdcxaXVjwtF4svrSrqwjAvRtijAm4VEzc7FQd'
SITE = 'sites/ays-orbit-360-lab/versions/'
QA_SCOPE = 'READ_ONLY_SCREEN_BATCH'
# Literals of the launcher as installed today -> fixed values of this release.
TRUST = {
    'authorityHead': ('53b431cb018b19e1d8e21829183a5bf0ba4b6cac', '414e8d32f95b194055cb81e7080b69f5ee0c148a'),
    'authorityTree': ('9bd703abf0d5671f70d56b69846df7e2668dd7fb', 'e467874dd9402b75b696b35273aa4b34013db5f3'),
    'transportBlob': ('a9a826eba3ac81410a862ca0937fb12ee234f26b', 'd56b65d3ff3a92100dbb50daf83a0d758ad799ad'),
    'requestDigest': ('a04f3f676ababc78d2040c54c3c51f8e4f1aa5094a0d7760e8aa820b14b35880', 'cbde3b0e923786618a9628e72fbcb2027a10d7dd782a2b1c4e75be0889bb6470'),
    'source': ('70f5ea6ad1bfae7eec113e6bf9ad38c6a025b271', '360f9def33cbf6436cf2af29fcf641c6419f20bb'),
    'qaBuild': ('8bace2f5-9ebe-4dd1-9a5b-36c11fa151d8', 'f189a884-7e7b-44f2-9be1-35a8a6a2b637'),
    'scope': ('INSURER_EDITOR_STATE_PRESERVATION', 'PAYMENTS_POLICIES_AND_CLIENT_SCREENS'),
    'liveVersion': ('332999a55b189108', 'af417d7dfa2e9358')}
OLD_FACTS = {'packageBuild': b.PACKAGE, 'previewBuild': b.PREVIEW, 'generation': '1795982546619032', 'previewVersion': 'af417d7dfa2e9358'}
OWNER_BLOB = (b.OWNER_BLOB[0], '14bf7d53756ca11ac5c3e81697a65f5823ec0b54')
FACTS = {}


def use(facts):
    u = r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}'
    shape = {'head': r'[0-9a-f]{40}', 'tree': r'[0-9a-f]{40}', 'packageBuild': u, 'previewBuild': u, 'artifactSha256': r'[0-9a-f]{64}', 'generation': r'[1-9]\d{10,20}', 'size': r'[1-9]\d{4,8}', 'previewVersion': r'[0-9a-f]{16}'}
    need(set(facts) == set(shape) and all(re.fullmatch(v, str(facts[k])) for k, v in shape.items()), 'HECHOS')
    need(facts['previewVersion'] != TRUST['liveVersion'][1], 'PREVIEW_ES_LIVE')
    FACTS.clear(); FACTS.update(facts)
    b.AUTHORITY = [AUTH]; b.DIGEST = TRUST['requestDigest'][1]; b.PACKAGE, b.PREVIEW = facts['packageBuild'], facts['previewBuild']
    b.ARTIFACT, b.VERSION, b.LIVE = 'sha256:' + facts['artifactSha256'], SITE + facts['previewVersion'], SITE + TRUST['liveVersion'][1]
    b.AUTHORITY_HEAD, b.HEAD, b.TREE = TRUST['authorityHead'][1], facts['head'], facts['tree']
    b.EVIDENCE = f'i66/source-checkpoints/focal-hosting-package/{b.DIGEST}/'; b.ADMISSIONS = f'i66/cd01-admissions/{b.DIGEST}/'
    b.ROOT = Path.home() / '.gi-cd01-screens-20270101'
    b.publish_mode, b.bindings = publish_mode, bindings


def publish_mode(trigger, start, end):
    t = copy.deepcopy(trigger); a = t['build']['steps'][1]['args']
    need(t.get('id') == b.TRIGGER and t.get('disabled') is not True and b.launcher(t) == 'CERTIFICAR', 'TRIGGER_PREIMAGE')
    field = lambda k, old, new: (f"{k}:'{old}'", f"{k}:'{new}'")
    pairs = [field('head', b.OLD['head'], b.HEAD), field('tree', b.OLD['tree'], b.TREE), (b.OLD['window'], f"notBefore:'{start}',expiresAt:'{end}'")]
    pairs += [field(k, old, new) for k, (old, new) in TRUST.items()] + [field(k, old, FACTS[k]) for k, old in OLD_FACTS.items()]
    pairs += [('size:1562193,', f"size:{FACTS['size']},"), OWNER_BLOB, b.CONTROL_BLOB, b.OPERATION, b.SCOPE, ("'SYNTHETIC_EDITOR_ONLY'", f"'{QA_SCOPE}'")]
    for old, new in pairs:
        need(sum(x.count(old) for x in a) == 1, 'TRIGGER_LITERAL ' + old[:60]); a[:] = [x.replace(old, new) for x in a]
    need(all(len(x) < 10000 for x in a), 'TRIGGER_ARG_LIMIT'); return t


_bindings = b.bindings


def bindings():
    out = _bindings()
    for rows in out.values():
        for r in rows: r['condition']['title'] = r['condition']['title'].replace('EDITOR', 'SCREENS'); r['condition']['description'] = r['condition']['description'].replace('insurer editor', 'pending screens')
    return out


def check():
    out = b.check(); c, data = b.http(f'https://api.github.com/repos/{b.REPO}/commits/{b.HEAD}', headers={'User-Agent': 'Gravicentra-CD01'})
    need(c == 200 and json.loads(data)['commit']['tree']['sha'] == b.TREE, 'ARBOL_CANONICO')
    c, data = b.http(f'https://api.github.com/repos/{b.REPO}/compare/{b.AUTHORITY_HEAD}...{b.HEAD}', headers={'User-Agent': 'Gravicentra-CD01'})
    need(c == 200 and json.loads(data)['status'] in ('ahead', 'identical'), 'AUTORIDAD_NO_ANCESTRO'); return out


def admit(build):
    # Same admission as the editor release, with the read-only scope of this test.
    need(re.fullmatch(r'[0-9a-f-]{36}', build), 'OBSERVADOR'); o = b.gc('builds', 'describe', build, '--region=global')
    need([o['status'], o['serviceAccount']] == ['WORKING', f'projects/{b.PROJECT}/serviceAccounts/{b.OBSERVER}'] and 'gi-editor-role-qa' in o.get('tags', []), 'OBSERVADOR_NO_ACTIVO')
    need(b.live() == b.LIVE and b.launcher(b.google('GET', b.TRIGGER_URL)) == 'PUBLICAR', 'VENTANA_NO_LISTA')
    pre = b.EVIDENCE + f'runtime/{b.PREVIEW}/preview/'; att = json.loads(b.gc('storage', 'cat', f'gs://{b.BUCKET}/{pre}attestation.json', raw=True))
    need([att['phase'], att['requestDigest'], att['artifactDigest'], att['hostingVersion'], att['result']] == ['preview', b.DIGEST, b.ARTIFACT, b.VERSION, 'PASS'], 'ATESTACION_PREVIEW')
    e = att['evidence']; raw = b.gc('storage', 'cat', f"{e['uri']}#{e['generation']}", raw=True)
    need(e['uri'] == f"gs://{b.BUCKET}/{pre}{e['sha256']}.json" and b.digest(raw) == e['sha256'] and json.loads(raw)['result'] == 'PASS', 'EVIDENCIA_PREVIEW')
    q = {'schema': 'GI_CD01_INDEPENDENT_ROLE_QA_ADMISSION_V1', 'requestDigest': b.DIGEST, 'packageBuildId': b.PACKAGE, 'previewBuildId': b.PREVIEW, 'artifactDigest': b.ARTIFACT, 'hostingVersion': b.VERSION, 'scope': QA_SCOPE,
         'authorized': True, 'revoked': False, 'authority': AUTH, 'expiresAt': b.stamp(b.utcnow() + b.dt.timedelta(hours=2)), 'previewEvidence': e,
         'liveObserver': {'buildId': build, 'region': 'global', 'serviceAccount': b.OBSERVER, 'inlineStepsSha256': b.step_digest(o['steps'])}}
    f = b.ROOT / 'admision.json'; f.write_bytes(b.canonical(q)); uri = f'gs://{b.BUCKET}/{b.ADMISSIONS}role-qa.json'
    b.gc('storage', 'cp', '--if-generation-match=0', '--content-type=application/json', str(f), uri)
    need(b.gc('storage', 'cat', uri, raw=True) == b.canonical(q), 'ADMISION_LECTURA'); print(json.dumps({'status': 'CD01_SCREENS_ADMITTED', 'observer': build, 'expiresAt': q['expiresAt']}, indent=1))


SAMPLE = {'head': 'a' * 40, 'tree': 'b' * 40, 'packageBuild': '11111111-1111-4111-8111-111111111111', 'previewBuild': '22222222-2222-4222-8222-222222222222', 'artifactSha256': 'c' * 64, 'generation': '1798849999999999', 'size': 1570000, 'previewVersion': '0123456789abcdef'}


class Tests(unittest.TestCase):
    def setUp(self): use(SAMPLE)
    def test_trigger(self):
        f = os.environ.get('GI_LAUNCHER_TEXTS')
        if not f: self.skipTest('launcher texts not supplied')
        args = json.loads(Path(f).read_text('utf-8')); t = {'id': b.TRIGGER, 'build': {'steps': [{}, {'args': args}]}}
        q = publish_mode(t, 'A', 'B'); text = ''.join(q['build']['steps'][1]['args']); self.assertEqual(b.launcher(q), 'PUBLICAR')
        # Nothing of the editor release is left, except LIVE, which is its version.
        for k, (old, _) in TRUST.items(): self.assertNotIn(old, text, k)
        for k, old in OLD_FACTS.items(): self.assertEqual(text.count(old), 1 if k == 'previewVersion' else 0, k)
        self.assertIn("liveVersion:'af417d7dfa2e9358'", text); self.assertIn("previewVersion:'0123456789abcdef'", text); self.assertRaises(Hold, publish_mode, q, 'A', 'B')
        Path(f + '.screens.out').write_text(''.join(q['build']['steps'][1]['args'][5:]), 'utf-8')
    def test_facts(self):
        for k, v in (('head', 'main'), ('size', 0), ('previewVersion', 'af417d7dfa2e9358'), ('packageBuild', 'x')): self.assertRaises(Hold, use, {**SAMPLE, k: v})
        self.assertRaises(Hold, use, {**SAMPLE, 'extra': 1})
    def test_bindings(self):
        for rows in b.bindings().values():
            for r in rows: self.assertIn(b.END, r['condition']['expression']); self.assertEqual(r['members'], [b.MEMBER]); self.assertIn('SCREENS', r['condition']['title'])
        for r in b.bindings()['bucket'][:2]: self.assertIn(TRUST['requestDigest'][1], r['condition']['expression'])
    def test_needs_read_authority(self): self.assertRaises(Hold, b.prepare, '')


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--comprobar', '--preparar', '--retirar', '--self-test'): m.add_argument(x, action='store_true')
    m.add_argument('--admitir', default=''); a.add_argument('--hechos', default=''); a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        use(json.loads(Path(args.hechos).read_text('utf-8'))); b.select_account(args.account)
        if args.comprobar: check()
        elif args.preparar: check(); b.prepare(AUTH)
        elif args.admitir: admit(args.admitir)
        else: b.retire()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
