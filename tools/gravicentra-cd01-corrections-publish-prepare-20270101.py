#!/usr/bin/env python3
"""GI CD01: single publication window of the corrections release (focal release 6).
Same steps, launcher and controls as the pending screens release. It adds two
things learned or required since: the exact package and Preview files that
gi-cd01-hosting must read are granted from the start, and --admitir refuses
unless both functions of this release are already serving their new source.
  --comprobar | --preparar | --admitir ID | --retirar | --self-test
  --hechos FILE  every fixed value of this release, see FIELDS
"""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys
import unittest

HERE = Path(__file__).resolve().parent


def module(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE / file); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


s = module('gi_screens', 'gravicentra-cd01-screens-publish-prepare-20270101.py')
f = module('gi_functions', 'gravicentra-i66-corrections-functions-update-20270101.py')
b, need, Hold = s.b, s.need, s.Hold
AUTH = 'cmsg_017tCAakCUdcxaXVjwtF4svrQvA3k374VRBmuiZjZxHT6L'
LIVE = '7821984fe7fb08cb'
BASELINE = 'i66/packages/focal-hosting/cbde3b0e923786618a9628e72fbcb2027a10d7dd782a2b1c4e75be0889bb6470/360f9def33cbf6436cf2af29fcf641c6419f20bb/3127328b-bbc6-472e-8acc-123f2f5ee67f/gi-i66-exact-package.tar.gz'
RELEASE = ['authorityHead', 'authorityTree', 'transportBlob', 'requestDigest', 'source', 'qaBuild']
FIELDS = RELEASE + ['ownerBlob', 'head', 'tree', 'packageBuild', 'previewBuild', 'artifactSha256', 'generation', 'size', 'previewVersion']
_bindings = s.bindings


def objects():
    d, k, v, src = b.DIGEST, b.PACKAGE, b.PREVIEW, s.TRUST['source'][1]
    p, q = f'i66/packages/focal-hosting/{d}/{src}/{k}/', f'i66/preview/focal-hosting/{d}/{k}/{v}/'
    return [[p + f'artifacts-{k}.json', p + 'gi-i66-exact-package.tar.gz', p + 'gi-i66-exact-package.sha256', p + 'gi-i66-cloud-build-worker-proof.json'],
            [q + x for x in (f'artifacts-{v}.json', 'gi-i66-cloud-preview-proof.json', 'gi-i66-cloud-preview-before.json', 'gi-i66-cloud-preview-after.json', 'gi-i66-preview-package-readback.json')],
            [f'i66/package-locks/focal-hosting/{d}.json', f'i66/preview-locks/focal-hosting/{d}/gi-i66-rc-e6-{d[:12]}.json', f'i66/cloud-build-logs/log-{k}.txt', f'i66/cloud-build-logs/log-{v}.txt', BASELINE]]


def bindings():
    out = _bindings()
    for i, rows in enumerate(objects(), 1):
        names = ' || '.join(f'resource.name == "projects/_/buckets/{b.BUCKET}/objects/{n}"' for n in rows)
        out['bucket'].append(dict(role=f'projects/{b.PROJECT}/roles/giCd01ArtifactRead', members=[b.MEMBER], condition=dict(
            title=f'GI_CD01_SCREENS_OBJECTS_{i}', description='Read exact files of this release', expression=f'request.time < timestamp("{b.END}") && resource.type == "storage.googleapis.com/Object" && ({names})')))
    return out


def use(facts):
    need(sorted(facts) == sorted(FIELDS), 'HECHOS')
    for k in RELEASE: need(re.fullmatch(r'[0-9a-f]{40}|[0-9a-f]{64}|[0-9a-f-]{36}', facts[k]), 'HECHOS_' + k); s.TRUST[k] = (s.TRUST[k][0], facts[k])
    need(re.fullmatch(r'[0-9a-f]{40}', facts['ownerBlob']), 'HECHOS_ownerBlob'); s.OWNER_BLOB = (b.OWNER_BLOB[0], facts['ownerBlob'])
    s.TRUST['scope'] = (s.TRUST['scope'][0], 'APPLIED_PAYMENT_AND_PLAN_CORRECTION'); s.TRUST['liveVersion'] = (s.TRUST['liveVersion'][0], LIVE); s.AUTH = AUTH
    s.use({k: facts[k] for k in FIELDS if k not in RELEASE and k != 'ownerBlob'})
    b.ROOT = Path.home() / '.gi-cd01-corrections-20270101'; b.bindings = bindings


def functions_ready():
    out = {}
    for k, t in f.TARGETS.items():
        x = f.function(t); rev = x['serviceConfig']['revision']
        need(x['state'] == 'ACTIVE' and f.traffic(t) == {rev: 100}, 'FUNCION_NO_ACTIVA_' + k)
        need(f.files(f.source(x['buildConfig']['source']['storageSource'])).get(t['file']) == t['after'], 'FUNCION_SIN_ACTUALIZAR_' + k); out[t['name']] = rev
    return out


SAMPLE = {**s.SAMPLE, 'previewVersion': 'fedcba9876543210', **{k: c * 40 for k, c in zip(RELEASE, '123456')}, 'requestDigest': '4' * 64, 'qaBuild': '33333333-3333-4333-8333-333333333333', 'ownerBlob': '7' * 40}


class Tests(unittest.TestCase):
    def setUp(self): use(SAMPLE)
    def test_trigger(self):
        import os
        g = os.environ.get('GI_LAUNCHER_TEXTS')
        if not g: self.skipTest('launcher texts not supplied')
        t = {'id': b.TRIGGER, 'build': {'steps': [{}, {'args': json.loads(Path(g).read_text('utf-8'))}]}}
        q = s.publish_mode(t, 'A', 'B'); text = ''.join(q['build']['steps'][1]['args']); self.assertEqual(b.launcher(q), 'PUBLICAR')
        for k in RELEASE + ['head', 'tree', 'packageBuild', 'previewBuild', 'generation', 'previewVersion', 'ownerBlob']: self.assertIn(str(SAMPLE[k]), text, k)
        self.assertIn(f"liveVersion:'{LIVE}'", text); self.assertIn("scope:'APPLIED_PAYMENT_AND_PLAN_CORRECTION'", text); self.assertNotIn('af417d7dfa2e9358', text); self.assertRaises(Hold, s.publish_mode, q, 'A', 'B')
        Path(g + '.corrections.out').write_text(''.join(q['build']['steps'][1]['args'][5:]), 'utf-8')
    def test_bindings(self):
        rows = b.bindings(); exact = rows['bucket'][-3:]; self.assertEqual(len({r['condition']['title'] for r in rows['bucket']}), 6)
        self.assertEqual(sum(r['condition']['expression'].count('resource.name ==') for r in exact), 14)
        for r in sum(rows.values(), []): self.assertIn(b.END, r['condition']['expression']); self.assertEqual(r['members'], [b.MEMBER]); self.assertLess(len(r['condition']['expression']), 2900)
    def test_facts(self):
        self.assertRaises(Hold, use, {**SAMPLE, 'previewVersion': LIVE}); self.assertRaises(Hold, use, {**SAMPLE, 'source': 'main'}); self.assertRaises(Hold, use, s.SAMPLE)
    def test_functions_gate(self):
        from unittest import mock
        x = {'state': 'ACTIVE', 'serviceConfig': {'revision': 'r'}, 'buildConfig': {'source': {'storageSource': {}}}}
        for new in (True, False):
            with mock.patch.multiple(f, function=lambda t: x, traffic=lambda t: {'r': 100}, source=lambda q: q, files=lambda d: {t['file']: t['after' if new else 'before'] for t in f.TARGETS.values()}):
                if new: self.assertEqual(len(functions_ready()), 2)
                else: self.assertRaises(Hold, functions_ready)


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--comprobar', '--preparar', '--retirar', '--self-test'): m.add_argument(x, action='store_true')
    m.add_argument('--admitir', default=''); a.add_argument('--hechos', default=''); a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        use(json.loads(Path(args.hechos).read_text('utf-8'))); b.select_account(args.account); f.select_account(args.account)
        if args.comprobar: s.check()
        elif args.preparar: s.check(); b.prepare(AUTH)
        elif args.admitir: print(json.dumps({'functions': functions_ready()}, indent=1)); s.admit(args.admitir)
        else: b.retire()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
