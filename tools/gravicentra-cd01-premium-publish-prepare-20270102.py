#!/usr/bin/env python3
"""GI CD01: single publication window of the premium release (focal release 7).
Same steps, launcher and controls as the corrections release; only the fixed
values of this release change. The authorization is one more fact: the id of the
message in which Direction authorized this exact release.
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

spec = importlib.util.spec_from_file_location('gi_corrections', Path(__file__).resolve().parent / 'gravicentra-cd01-corrections-publish-prepare-20270101.py')
c = importlib.util.module_from_spec(spec); spec.loader.exec_module(c)
s, b, f, need, Hold = c.s, c.b, c.f, c.need, c.Hold
SCOPE = 'PREMIUM_DESIGN_AND_CLAIMS_IMPORT'
FIELDS = ['authorization'] + c.FIELDS
c.LIVE = '2553fe2b86c16b34'
c.BASELINE = 'i66/packages/focal-hosting/000f7b72155a07ba00ca8dccce6b3925c2005c66232b27f124dc7d7e13516ec4/187b4bdce7963af52042e2f149b96a14dcf6b881/4d311e85-ff92-40d9-8cc5-e5d8dbe14649/gi-i66-exact-package.tar.gz'
# This release splits its long plan over several arguments, and its package and
# Preview tools changed for that. Each literal appears once in the launcher.
LAUNCHER = [('JSON.parse(vb.steps[0].args[2])', "JSON.parse(vb.steps[0].args.slice(2).join(''))"),
            ('JSON.parse(pb.steps[0].args[2])', "JSON.parse(pb.steps[0].args.slice(2).join(''))"),
            ("'tools/gravicentra-i6-6-cloud-build-preview.cjs':'c5149a2a47161d85e76c68353e2abaaae8b67c04'", "'tools/gravicentra-i6-6-cloud-build-preview.cjs':'bd9297fd266e3a3fc170a3afb7dcc6a3edc36e33'"),
            ("'tools/gravicentra-i6-6-cloud-build-package.cjs':'69fe55deeee5d2191558e74a262da9ee85c420cf'", "'tools/gravicentra-i6-6-cloud-build-package.cjs':'438008b453dd42516057a148ce1122a09621527b'")]
_objects = c.objects


def objects():
    return [[name.replace('/gi-i66-rc-e6-', '/gi-i66-rc-e7-') for name in rows] for rows in _objects()]


def publish_mode(trigger, start, end):
    t = s.publish_mode(trigger, start, end); a = t['build']['steps'][1]['args']
    for old, new in LAUNCHER:
        need(sum(x.count(old) for x in a) == 1, 'TRIGGER_LITERAL ' + old[:60]); a[:] = [x.replace(old, new) for x in a]
    need(all(len(x) < 10000 for x in a), 'TRIGGER_ARG_LIMIT'); return t


def use(facts):
    need(sorted(facts) == sorted(FIELDS), 'HECHOS')
    need(re.fullmatch(r'cmsg_[A-Za-z0-9]{40,60}', facts['authorization']) and facts['authorization'] != c_auth, 'HECHOS_authorization')
    c.AUTH = facts['authorization']; c.objects = objects
    c.use({k: v for k, v in facts.items() if k != 'authorization'})
    s.TRUST['scope'] = (s.TRUST['scope'][0], SCOPE); b.ROOT = Path.home() / '.gi-cd01-premium-20270102'; b.publish_mode = publish_mode


c_auth = c.AUTH
SAMPLE = {**c.SAMPLE, 'authorization': 'cmsg_' + 'a' * 48}


class Tests(unittest.TestCase):
    def setUp(self): use(SAMPLE)
    def test_trigger(self):
        import os
        g = os.environ.get('GI_LAUNCHER_TEXTS')
        if not g: self.skipTest('launcher texts not supplied')
        t = {'id': b.TRIGGER, 'build': {'steps': [{}, {'args': json.loads(Path(g).read_text('utf-8'))}]}}
        q = b.publish_mode(t, 'A', 'B'); text = ''.join(q['build']['steps'][1]['args']); self.assertEqual(b.launcher(q), 'PUBLICAR')
        for old, new in LAUNCHER: self.assertNotIn(old, text); self.assertIn(new, text)
        Path(g + '.premium.out').write_text(''.join(q['build']['steps'][1]['args'][5:]), 'utf-8')
        for k in c.RELEASE + ['head', 'tree', 'packageBuild', 'previewBuild', 'generation', 'previewVersion', 'ownerBlob']: self.assertIn(str(SAMPLE[k]), text, k)
        self.assertIn(f"liveVersion:'{c.LIVE}'", text); self.assertIn(f"scope:'{SCOPE}'", text); self.assertNotIn('7821984fe7fb08cb', text)
    def test_bindings(self):
        rows = b.bindings(); exact = rows['bucket'][-3:]; names = ' '.join(r['condition']['expression'] for r in exact)
        self.assertEqual(names.count('resource.name =='), 14); self.assertIn(c.BASELINE, names); self.assertIn('gi-i66-rc-e7-', names); self.assertNotIn('gi-i66-rc-e6-', names)
        for r in sum(rows.values(), []): self.assertIn(b.END, r['condition']['expression']); self.assertEqual(r['members'], [b.MEMBER]); self.assertLess(len(r['condition']['expression']), 2900)
    def test_facts(self):
        for bad in ({'authorization': c_auth}, {'authorization': 'yes'}, {'previewVersion': c.LIVE}, {'source': 'main'}): self.assertRaises(Hold, use, {**SAMPLE, **bad})
        self.assertRaises(Hold, use, c.SAMPLE)


if __name__ == '__main__':
    a = argparse.ArgumentParser(); m = a.add_mutually_exclusive_group(required=True)
    for x in ('--comprobar', '--preparar', '--retirar', '--self-test'): m.add_argument(x, action='store_true')
    m.add_argument('--admitir', default=''); a.add_argument('--hechos', default=''); a.add_argument('--account', default=''); args = a.parse_args()
    if args.self_test:
        r = unittest.TextTestRunner().run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests)); sys.exit(not r.wasSuccessful())
    try:
        use(json.loads(Path(args.hechos).read_text('utf-8'))); b.select_account(args.account); f.select_account(args.account)
        if args.comprobar: s.check()
        elif args.preparar: s.check(); b.prepare(c.AUTH)
        elif args.admitir: print(json.dumps({'functions': c.functions_ready()}, indent=1)); s.admit(args.admitir)
        else: b.retire()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
