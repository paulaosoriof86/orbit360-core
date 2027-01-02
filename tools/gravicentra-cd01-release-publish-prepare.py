#!/usr/bin/env python3
"""GI CD01: single publication window of any later focal release (8 onwards).
Same steps, launcher and controls as the premium release. What used to be a
constant per release is now a fact: its number, the version LIVE serves and the
exact package that version came from.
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

spec = importlib.util.spec_from_file_location('gi_premium', Path(__file__).resolve().parent / 'gravicentra-cd01-premium-publish-prepare-20270102.py')
p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
c, s, b, f, need, Hold = p.c, p.s, p.b, p.f, p.need, p.Hold
spec = importlib.util.spec_from_file_location('gi_server', Path(__file__).resolve().parent / 'gravicentra-i66-server-update-20270103.py')
server = importlib.util.module_from_spec(spec); spec.loader.exec_module(server)
SCOPE = 'WINDOWS_AND_ACCUMULATED_SCREENS'
FIELDS = p.FIELDS + ['release', 'liveVersion', 'baselineObject']
_objects, NUMBER = p._objects, [0]


def objects(): return [[n.replace('/gi-i66-rc-e6-', f'/gi-i66-rc-e{NUMBER[0]}-') for n in rows] for rows in _objects()]


def use(facts):
    need(sorted(facts) == sorted(FIELDS), 'HECHOS')
    need(type(facts['release']) is int and 8 <= facts['release'] < 1000, 'HECHOS_release')
    need(re.fullmatch(r'[a-z0-9]{16}', facts['liveVersion']) and facts['liveVersion'] not in ('7821984fe7fb08cb', '2553fe2b86c16b34', facts['previewVersion']), 'HECHOS_liveVersion')
    need(re.fullmatch(r'i66/packages/focal-hosting/[0-9a-f]{64}/[0-9a-f]{40}/[0-9a-f-]{36}/gi-i66-exact-package\.tar\.gz', facts['baselineObject']), 'HECHOS_baselineObject')
    NUMBER[0] = facts['release']; c.LIVE, c.BASELINE = facts['liveVersion'], facts['baselineObject']
    p.SCOPE, p.objects = SCOPE, objects
    p.use({k: facts[k] for k in p.FIELDS}); b.ROOT = Path.home() / f".gi-cd01-release-{facts['release']}"


def functions_ready(read=None):
    # From release 9 on, the screens need the functions updated with them: each
    # one must be active, take all the traffic and serve its exact new files.
    if NUMBER[0] < 9: return {}
    read = read or (lambda t: (lambda x: (x, server.traffic(t), server.files(server.source(x['buildConfig']['source']['storageSource']))))(server.function(t))); out = {}
    for k, t in server.TARGETS.items():
        x, share, served = read(t); rev = x['serviceConfig']['revision']
        need(x['state'] == 'ACTIVE' and share == {rev: 100}, 'FUNCION_NO_ACTIVA_' + k)
        for n, _, after in t['files']: need(served.get(n) == after, 'FUNCION_SIN_ACTUALIZAR_' + k + '_' + n)
        out[t['name']] = rev
    return out


SAMPLE = {**p.SAMPLE, 'release': 8, 'liveVersion': '3ce628a578a47a72',
          'baselineObject': 'i66/packages/focal-hosting/' + 'a' * 64 + '/' + 'b' * 40 + '/44444444-4444-4444-8444-444444444444/gi-i66-exact-package.tar.gz'}


class Tests(unittest.TestCase):
    def setUp(self): use(SAMPLE)
    def test_trigger(self):
        import os
        g = os.environ.get('GI_LAUNCHER_TEXTS')
        if not g: self.skipTest('launcher texts not supplied')
        t = {'id': b.TRIGGER, 'build': {'steps': [{}, {'args': json.loads(Path(g).read_text('utf-8'))}]}}
        q = b.publish_mode(t, 'A', 'B'); text = ''.join(q['build']['steps'][1]['args']); self.assertEqual(b.launcher(q), 'PUBLICAR')
        self.assertIn(f"liveVersion:'{SAMPLE['liveVersion']}'", text); self.assertIn(f"scope:'{SCOPE}'", text); self.assertNotIn('2553fe2b86c16b34', text)
        Path(g + '.release.out').write_text(''.join(q['build']['steps'][1]['args'][5:]), 'utf-8')
    def test_bindings(self):
        rows = b.bindings(); names = ' '.join(r['condition']['expression'] for r in rows['bucket'][-3:])
        self.assertEqual(names.count('resource.name =='), 14); self.assertIn(SAMPLE['baselineObject'], names); self.assertIn('gi-i66-rc-e8-', names); self.assertNotIn('gi-i66-rc-e7-', names)
        for r in sum(rows.values(), []): self.assertIn(b.END, r['condition']['expression']); self.assertLess(len(r['condition']['expression']), 2900)
    def test_functions(self):
        self.assertEqual(functions_ready(lambda t: self.fail('read')), {}); use({**SAMPLE, 'release': 9})
        ok = lambda t: ({'state': 'ACTIVE', 'serviceConfig': {'revision': 'r1'}}, {'r1': 100}, {n: a for n, _, a in t['files']})
        self.assertEqual(len(functions_ready(ok)), 4)
        self.assertRaises(Hold, functions_ready, lambda t: (*ok(t)[:2], {}))
        self.assertRaises(Hold, functions_ready, lambda t: (ok(t)[0], {'r0': 100}, ok(t)[2]))
    def test_facts(self):
        for bad in ({'release': 7}, {'release': '8'}, {'liveVersion': SAMPLE['previewVersion']}, {'liveVersion': '2553fe2b86c16b34'}, {'baselineObject': 'x'}): self.assertRaises(Hold, use, {**SAMPLE, **bad})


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
        elif args.admitir: server.select_account(args.account); print(json.dumps({'functions': functions_ready()}, indent=1)); s.admit(args.admitir)
        else: b.retire()
    except Exception as e:
        print('HOLD:', str(e)); sys.exit(1)
