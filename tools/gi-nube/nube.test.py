import contextlib, importlib.util, io, json, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

def cargar(n):
    s = importlib.util.spec_from_file_location('gi_nube_' + n, Path(__file__).with_name(n + '.py')); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m

H, D, PB, VB, OBS = 'a' * 40, 'd' * 64, '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'
HECHOS = {'bytes': 1570000, 'generation': '1798849999999999', 'packageBuild': PB, 'previewBuild': VB, 'previewUrl': 'https://x.web.app', 'previewVersion': '0123456789abcdef', 'sha256': 'c' * 64}
SOL = {'schema': 'gravicentra.nube.request.v1', 'requestId': 'GI-NUBE-20270102-P1', 'operation': 'PUBLICAR', 'head': H, 'requestDigest': D, 'previewVersion': '0123456789abcdef', 'authorization': 'cmsg_' + 'a' * 48}


class Nube(unittest.TestCase):
    def setUp(self):
        self.n = n = cargar('nube'); self.t = tempfile.TemporaryDirectory(); n.TMP = Path(self.t.name); self.dep = {}; self.hecho = []; self.live = None; self.lanz = 'CERTIFICAR'; self.avisos = []
        n.identidad(); n.di = lambda k, **x: self.avisos.append((k, x))
        def gc(*a, raw=False):
            if a[:2] == ('storage', 'cp'): self.dep[a[3]] = Path(a[2]).read_bytes(); return b''
            if a[:2] == ('storage', 'cat'): return self.dep[a[2].split('#')[0]]
            if a[:3] == ('storage', 'objects', 'list'): return [{'name': u[len(n.uri('')):]} for u in self.dep if (u.startswith(a[3][:-2]) if a[3].endswith('**') else u == a[3])]
            if a[:2] == ('storage', 'rm'): del self.dep[a[2]]; return b''
            if a[:2] == ('builds', 'list'): return self.filas
            if a[:3] == ('storage', 'objects', 'describe'): return {'generation': '77'}
            raise AssertionError(a)
        n.B.gc = gc; self.filas = []
        def nodo(*a):
            if 'prepare-focal' in a: Path(a[2]).mkdir(parents=True); (Path(a[2]) / 'plan.json').write_text(json.dumps({'requestDigest': D}))
            elif 'publish' in a:
                o = Path(a[-1]); o.mkdir(); (o / 'hechos-publicar.json').write_text(json.dumps({**n.R.SAMPLE, 'release': 9, 'requestDigest': D, 'authorization': a[4], 'previewVersion': '0123456789abcdef'})); (o / 'publication-request.json').write_text('{"x":1}')
            return 'v22'
        def correr(a, limite=300):
            # La punta H desciende de la vista previa; cualquier otra no.
            if a[:3] == ['git', 'merge-base', '--is-ancestor']: n.need(a[3] in (H, 'c' * 40) and a[4] == H, 'NO_DESCIENDE'); return ''
            raise AssertionError(a)
        n.correr_real = n.correr; n.correr = correr
        n.nodo = nodo; n.B.google = lambda *a: {}; n.B.launcher = lambda t: self.lanz; n.B.live = lambda: self.live or n.R.b.LIVE
        def hace(x, falla=None):
            def f(*a, **k):
                self.hecho.append(x)
                if self.falla == x: raise n.B.Hold('NO ' + x)
            return f
        self.falla = None
        n.Q.prepare = lambda: (n.Q.store({'run': 'r'}), hace('usuarios')())[0]; n.Q.remove = hace('quitar-usuarios')
        def live():
            for k in n.V.TARGETS: n.V.store(k, {'status': 'UPDATED'}); self.hecho.append('f-' + k)
            hace('funciones')()
        n.V.live = live; n.V.revert = lambda k: (self.hecho.append('r-' + k), n.V.store(k, {'status': 'REVERTED'}))
        n.pendientes = lambda: list(n.V.TARGETS); n.R.functions_ready = lambda: {}
        n.R.s.check = lambda: {}; n.B.prepare = lambda a: (n.B.save('disparador-anterior.json', {}), hace('ventana')()); n.B.retire = hace('retirar-ventana'); n.R.s.admit = hace('admitir')
        # La constancia aparece un rato después de que el observador empieza.
        self.vueltas = 0; self.estado_obs = 'WORKING'; self.cancelados = []
        def describir(i, r):
            if i != OBS: return {'status': 'FAILURE'}
            self.vueltas += 1
            if self.vueltas == 3: self.dep[n.uri(f'{n.B.EVIDENCE}runtime/{n.B.PREVIEW}/preview/attestation.json')] = b'{}'
            return {'status': self.estado_obs}
        self.reales = n.describir, n.http; n.describir = describir; n.http = lambda m, u, c=None: self.cancelados.append(u)
        n.V.settle = lambda k: self.hecho.append('s-' + k) or 'r'
        n.observador = lambda f: OBS; n.esperar = lambda i, r, s, hasta=n.FIN: {'status': 'WORKING' if hasta == {'WORKING'} else self.rol}; self.rol = 'SUCCESS'
        n.enviar = lambda c, r, v=None: self.hecho.append('cierre') or VB
        self.dep[n.uri(f'{n.ESTADO}{D}/previa.json')] = json.dumps({'head': H, 'hechos': HECHOS}).encode()
        n.time = mock.Mock(time=mock.Mock(side_effect=range(0, 10**7, 60)), sleep=lambda s: None)
    def tearDown(self): self.t.cleanup()

    def test_solicitud(self):
        v = self.n.validar; self.assertEqual(v(SOL), 'PUBLICAR')
        for malo in ({**SOL, 'head': 'main'}, {**SOL, 'otro': 1}, {**SOL, 'operation': 'BORRAR'}, {k: x for k, x in SOL.items() if k != 'authorization'}, {**SOL, 'operation': 'PRUEBA'}): self.assertRaises(self.n.Alto, v, malo)

    def test_aprobacion(self):
        n = self.n; b = {'buildTriggerId': 't', 'serviceAccount': 'x/' + n.COMPUTE, 'approval': {'state': 'APPROVED', 'config': {'approvalRequired': True}, 'result': {'decision': 'APPROVED'}}}
        t = {'name': n.ACTIVADOR, 'approvalConfig': {'approvalRequired': True}}
        n.describir = self.reales[0]
        def con(b, t): n.http = lambda m, u, c=None: t if '/triggers/' in u else b; n.aprobada('i')
        con(b, t)
        for x, y in (({**b, 'approval': {}}, t), (b, {**t, 'name': 'otro'}), (b, {**t, 'approvalConfig': {}}), ({**b, 'serviceAccount': 'x/otra'}, t)): self.assertRaises(n.Alto, con, x, y)

    def test_sin_permisos_ni_cuentas(self):
        n = self.n; vistas = []; self.assertIs(n.Q.account(), False); n.Q.gc('iam', 'service-accounts', 'create', 'x'); self.assertIs(n.Q.account(), True); n.Q.gc('iam', 'service-accounts', 'delete', 'x'); self.assertIs(n.Q.account(), False)
        self.assertEqual(n.Q.api('POST', n.Q.SM + '/x:setIamPolicy', {}), {}); self.assertIsNone(n.B.set_ours('project', True))

    def test_publica(self):
        self.n.publicar(SOL, VB); self.assertEqual(self.hecho[0], 'usuarios'); self.assertEqual(self.hecho[-3:], ['ventana', 'admitir', 'cierre']); self.assertEqual(self.avisos[-1][0], 'LISTA')
        self.assertTrue(any(k.endswith('servidor/lectura.json') for k in self.dep)); self.assertEqual(self.vueltas, 3)
        self.n.TMP = self.n.TMP / 'dos'; self.n.TMP.mkdir()
        with self.assertRaisesRegex(self.n.Alto, 'HACE_FALTA_OTRA_VISTA_PREVIA'): self.n.publicar(SOL, VB)

    def test_segundo_intento(self):
        n = self.n; self.falla = 'admitir'; self.assertRaises(n.Alto, n.publicar, SOL, VB); self.assertEqual(len(self.cancelados), 1); viejo = n.TMP; n.Q.state_file().unlink()
        for k in [k for k in self.dep if k.endswith('qa/state.json')]: del self.dep[k]
        otra = 'e' * 8 + PB[8:]; self.dep[n.uri(f'{n.ESTADO}{D}/previa.json')] = json.dumps({'head': H, 'hechos': {**HECHOS, 'previewBuild': otra}}).encode(); self.falla = None
        # Otra ejecución: disco vacío; solo queda el depósito.
        n.TMP = viejo / 'dos'; n.TMP.mkdir(); self.hecho.clear(); nodo = n.nodo
        def con(*a):
            out = nodo(*a)
            if 'publish' in a: x = Path(a[-1]) / 'hechos-publicar.json'; x.write_text(json.dumps({**json.loads(x.read_text()), 'previewBuild': otra}))
            return out
        n.nodo = con; self.vueltas = 0; n.publicar(SOL, VB); self.assertEqual(self.avisos[-1][0], 'LISTA')
        self.assertEqual(self.hecho[:5], ['s-' + k for k in n.V.TARGETS] + ['usuarios']); self.assertTrue(any(f'/intentos/{VB}/publicar.json' in k for k in self.dep))
        self.assertEqual(json.loads(self.dep[n.uri(f'{n.ESTADO}{D}/publicar.json')])['hechos']['previewBuild'], otra)

    def test_no_repite_si_el_anterior_publico(self):
        n = self.n; n.publicar(SOL, VB); self.dep[n.uri(f'{n.ESTADO}{D}/cierre.json')] = b'{"resultado": "PUBLICADA"}'
        n.TMP = n.TMP / 'dos'; n.TMP.mkdir(); self.hecho.clear()
        with self.assertRaisesRegex(n.Alto, 'SI_PUBLICO'): n.publicar(SOL, VB)
        self.assertEqual(self.hecho, [])

    def test_observador_sin_constancia(self):
        n = self.n; self.estado_obs = 'FAILURE'
        with self.assertRaisesRegex(n.Alto, 'EN_OBSERVADOR'): n.publicar(SOL, VB)
        self.assertNotIn('admitir', self.hecho); self.assertEqual(sum(x.startswith('r-') for x in self.hecho), 4)

    def test_rama_avanzo_solo_en_herramientas(self):
        n = self.n; self.dep[n.uri(f'{n.ESTADO}{D}/previa.json')] = json.dumps({'head': 'c' * 40, 'hechos': HECHOS}).encode()
        n.publicar(SOL, VB); self.assertEqual(self.avisos[-1][0], 'LISTA')
        self.tearDown(); self.setUp(); n = self.n; nodo = n.nodo
        def otro(*a):
            out = nodo(*a)
            if 'prepare-focal' in a: (Path(a[2]) / 'plan.json').write_text(json.dumps({'requestDigest': 'e' * 64}))
            return out
        n.nodo = otro; self.assertRaises(n.Alto, n.publicar, SOL, VB); self.assertEqual(self.hecho, [])

    def test_error_completo(self):
        n = self.n; guion = "console.log('OK PLANES\\nOK PREVIEW');console.error('HOLD Error: FOCAL_CLAIM_READBACK\\n'+'    at x\\n'.repeat(80));process.exit(1)"
        with self.assertRaises(n.Alto) as c: n.correr_real(['node', '-e', guion])
        self.assertEqual(n.publico(c.exception), 'DESPUES_DE_PREVIEW FOCAL_CLAIM_READBACK')

    def test_deshace(self):
        for falla, vuelven, ventana in (('usuarios', 0, 0), ('funciones', 4, 0), ('ventana', 4, 1), ('admitir', 4, 1)):
            with self.subTest(falla): 
                self.tearDown(); self.setUp(); self.falla = falla; self.assertRaises(self.n.Alto, self.n.publicar, SOL, VB)
                self.assertEqual(sum(x.startswith('r-') for x in self.hecho), vuelven); self.assertEqual(self.hecho.count('retirar-ventana'), ventana); self.assertIn('quitar-usuarios', self.hecho); self.assertNotIn('cierre', self.hecho)
        self.tearDown(); self.setUp(); self.rol = 'FAILURE'; self.assertRaises(self.n.Alto, self.n.publicar, SOL, VB); self.assertNotIn('ventana', self.hecho); self.assertFalse(any(x.startswith('f-') for x in self.hecho))

    def test_no_empieza(self):
        for cambia in ({'head': 'b' * 40}, {'previewVersion': 'f' * 16}): self.assertRaises(self.n.Alto, self.n.publicar, {**SOL, **cambia}, VB)
        self.lanz = 'PUBLICAR'; self.assertRaises(self.n.Alto, self.n.publicar, SOL, VB); self.assertEqual(self.hecho, [])

    def test_cierre(self):
        for live, estado, r, vuelven in (('nueva', 'SUCCESS', 'PUBLICADA', 0), ('vieja', 'FAILURE', 'NO_PUBLICADA_SE_DESHIZO', 4), ('vieja', None, 'NO_PUBLICADA_SE_DESHIZO', 4), ('otra', 'SUCCESS', 'LIVE_INESPERADO_REVISAR', 0)):
            with self.subTest(r):
                self.tearDown(); self.setUp(); n = self.n; n.publicar(SOL, VB); self.hecho.clear(); n.describir = lambda *a: {'status': 'SUCCESS'}
                self.filas = [{'buildTriggerId': n.B.TRIGGER, 'status': estado, 'createTime': '2099'}] if estado else []
                self.live = {'nueva': n.B.VERSION, 'vieja': n.B.LIVE, 'otra': 'z'}[live]
                n.cerrar(D, OBS) if live != 'otra' else self.assertRaises(n.Alto, n.cerrar, D, OBS)
                self.assertEqual(self.avisos[-1][1]['resultado'], r); self.assertEqual(sum(x.startswith('r-') for x in self.hecho), vuelven)
                self.assertEqual([self.hecho.count('retirar-ventana'), self.hecho.count('quitar-usuarios')], [1, 1])

    def test_previa(self):
        n = self.n; g = 'gs://' + n.DEPOSITO + '/i66/x/'; man = lambda f: '\n'.join(json.dumps({'location': g + x + '#12'}) for x in (f, 'otro.txt')).encode()
        self.dep.update({g + 'm1': man('gi-i66-exact-package.tar.gz'), g + 'm2': man('gi-i66-cloud-preview-proof.json'), g + 'gi-i66-exact-package.tar.gz': b'zip', g + 'gi-i66-cloud-preview-proof.json': json.dumps({'origin': 'https://x.web.app', 'hostingVersion': 'sites/p/versions/0123456789abcdef'}).encode()})
        nodo = n.nodo
        def con(*a):
            if 'preview' in a: Path(a[-1]).mkdir(); (Path(a[-1]) / 'cloudbuild.json').write_text('{}'); self.assertEqual(a[3:7], (PB, '12', n.hashlib.sha256(b'zip').hexdigest(), '3')); return ''
            nodo(*a); (Path(a[2]) / 'cloudbuild.json').write_text('{}')
        n.nodo = con; ids = [PB, VB]; n.enviar = lambda c, r, v: ids.pop(0); m = [{'id': 'x', 'status': 'SUCCESS', 'results': {'artifactManifest': g + x + c}} for x, c in (('m1', '#9'), ('m2', ''))]; n.esperar = lambda *a: m.pop(0)
        n.previa({'head': H}); k, x = self.avisos[-1]; self.assertEqual(k, 'PREVIA'); self.assertEqual(set(x['hechos']), set(HECHOS)); self.assertEqual([x['hechos']['previewUrl'], x['hechos']['previewVersion']], ['https://x.web.app', '0123456789abcdef'])

    def test_lecturas_se_repiten(self):
        n = self.n; gc = n.B.gc; n.B.gc = lambda *a, **k: b't' if a[0] == 'auth' else gc(*a, **k); veces = []
        def red(u, c=None, h=None, m=None):
            veces.append(m)
            if len(veces) == 1: raise OSError('corte')
            return (503, b'') if len(veces) == 2 else (200, b'{"a": 1}')
        n.http = self.reales[1]; n.B.http = red; self.assertEqual(n.http('GET', 'x'), {'a': 1}); self.assertEqual(len(veces), 3)
        veces.clear(); self.assertRaises(OSError, n.http, 'POST', 'x', {}); self.assertEqual(len(veces), 1)

    def test_manifiesto_ajeno(self):
        n = self.n
        for u in ('gs://otro/i66/x/m1', n.uri('i66/y/m1')): self.assertRaises(n.Alto, n.manifiesto, {'id': 'x', 'results': {'artifactManifest': u}})

    def test_salida_publica(self):
        n = self.n; sucio = 'GCLOUD_FAILED storage cat ERROR: PERMISSION_DENIED persona@correo.com Juan MARIA LOPEZ póliza AUTO_1234567890 Traceback /home/x'
        self.assertEqual(n.publico(sucio), 'GCLOUD_FAILED PERMISSION_DENIED'); self.assertEqual(n.publico('Juan 123'), 'SIN_CODIGO_VER_REGISTRO_PRIVADO')
        # La salida real del proceso cuando algo falla: una sola línea con códigos.
        m = cargar('nube'); m.TMP = n.TMP; m.identidad = lambda: None; guardado = []; m.B.gc = lambda *a, **k: guardado.append(Path(a[2]).read_text())
        m.aprobada = lambda i: (print('dato privado'), print('dato privado', file=sys.stderr), (_ for _ in ()).throw(m.B.Hold(sucio)))
        f = n.TMP / 's.json'; f.write_text(json.dumps(SOL)); salida = io.StringIO()
        with mock.patch.object(sys, '__stdout__', salida), contextlib.redirect_stderr(salida): self.assertEqual(m.main([str(f)]), 1)
        self.assertEqual(salida.getvalue(), 'GI_NUBE_ALTO {"lineas": [' + salida.getvalue().split('[')[1].split(']')[0] + '], "motivo": "GCLOUD_FAILED PERMISSION_DENIED", "tipo": "Hold"}\n'); self.assertIn('dato privado', guardado[0]); self.assertIn('Traceback', guardado[0])

    def test_motivo(self):
        n = self.n; n.leer = lambda x: b'Step #0: not ok 3 - Juan Perez\nStep #0: Error: I66_CLOUD_BUILD_CHECK_FAILED {"a":1}\ndato de cliente\n'; self.assertEqual(n.motivo('i'), ['I66_CLOUD_BUILD_CHECK_FAILED'])


class Instalador(unittest.TestCase):
    def setUp(self):
        self.i = i = cargar('instalar'); i.cuenta = 'x'; i.ESPERA = 0; C = 'serviceAccount:' + i.COMPUTE
        self.pol = {i.P: {'etag': 'e', 'version': 1, 'bindings': [{'role': 'roles/editor', 'members': [C]}, {'role': 'roles/logging.logWriter', 'members': [C]}, {'role': 'roles/owner', 'members': ['user:p']}]},
                    'gs://' + i.B: {'etag': 'e', 'bindings': [{'role': 'roles/storage.legacyBucketOwner', 'members': ['projectEditor:p']}]}, i.ESCRITOR: {'etag': 'ACAB'}}
        self.antes = json.loads(json.dumps(self.pol)); self.cuentas = []; self.trig = [{'id': i.VIEJO, 'name': 'gravicentra-cd01', 'github': {'owner': 'paulaosoriof86', 'name': 'orbit360-core', 'push': {'branch': 'x'}}}]; self.cambios = 0
        def g(*a, entrada=None, ok=False, proyecto=True):
            for p in (('projects',), ('storage', 'buckets'), ('secrets',)):
                if a[:len(p)] == p and a[len(p)] == 'get-iam-policy': return json.loads(json.dumps(self.pol[a[len(p) + 1]]))
                if a[:len(p)] == p and a[len(p)] == 'set-iam-policy': self.pol[a[len(p) + 1]] = json.loads(Path(a[len(p) + 2]).read_text()); self.cambios += 1; return {}
            if a[:3] == ('iam', 'roles', 'describe'): return {'includedPermissions': {k.rsplit('/', 1)[1]: v for k, v in i.PROPIOS.items()}[a[3]]}
            if a[:3] == ('iam', 'service-accounts', 'list'): return self.cuentas
            if a[:3] == ('iam', 'service-accounts', 'create'): self.cuentas.append({'email': i.PRUEBAS}); return {}
            if a[:3] == ('iam', 'service-accounts', 'disable'): return {}
            raise AssertionError(a)
        def api(m, r='', c=None):
            if m == 'GET' and r.startswith('?'): return {'triggers': self.trig}
            if m == 'GET': return self.trig[0]
            self.cambios += 1
            if m == 'POST': self.trig.append({**json.loads(json.dumps(c)), 'id': 'n'}); return c
            self.assertEqual(r, '/n'); self.trig[1] = json.loads(json.dumps(c)); return c
        i.g, i.api = g, api
    def corre(self, f):
        with contextlib.redirect_stdout(io.StringIO()) as t: f()
        return t.getvalue()
    def test_instala_repite_y_retira(self):
        i = self.i; self.assertIn('LISTO', self.corre(i.instalar)); n = self.cambios; self.assertEqual(n, 4); self.corre(i.instalar); self.assertEqual(self.cambios, n)
        t = self.trig[1]; self.assertIs(t['approvalConfig']['approvalRequired'], True); self.assertEqual(len(self.trig), 2); self.assertNotIn(i.VIEJO, json.dumps(t))
        nuevos = {k: set(i.forma(v)) - set(i.forma(self.antes[k])) for k, v in self.pol.items()}; self.assertEqual({k: len(v) for k, v in nuevos.items()}, {i.P: 6, 'gs://' + i.B: 4, i.ESCRITOR: 1})
        for v in nuevos.values():
            for r, c, m in v: self.assertIn(m, (i.HOSTING, i.MQA))
        for k, v in self.antes.items(): self.assertTrue(set(i.forma(v)) <= set(i.forma(self.pol[k])))
        self.corre(i.retirar); self.assertIs(self.trig[1]['disabled'], True)
        for k, v in self.antes.items(): self.assertEqual(i.forma(self.pol[k]), i.forma(v))
    def test_se_detiene(self):
        self.pol[self.i.P]['bindings'].pop(0)
        with self.assertRaises(SystemExit): self.corre(self.i.instalar)
        self.assertEqual(self.cambios, 0)
    def test_pasos_iguales(self): n = cargar('nube'); self.assertEqual(self.i.PASOS, n.pasos(None, '/workspace/' + n.SOLICITUD))


if __name__ == '__main__': unittest.main()
