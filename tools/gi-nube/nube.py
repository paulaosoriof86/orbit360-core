#!/usr/bin/env python3
"""Gravicentra Insurance: publicar desde la nube, siempre con la aprobación de Paula.

Lo ejecuta el activador gravicentra-nube dentro de Cloud Build, desde una copia
exacta de la rama canónica. Repite los pasos que antes salían de la computadora
con las mismas herramientas y los mismos controles; solo cambian la identidad,
el lugar donde se guarda el estado y que aquí nunca se tocan permisos.

  nube.py solicitud.json   ENSAYO | PRUEBA | PREVIA | PUBLICAR
  nube.py --cerrar HUELLA  lo lanza PUBLICAR: espera el resultado y cierra

El repositorio es público: la salida es solo un resumen. El detalle queda en el
depósito privado, en i66/nube-estado/.
"""
import contextlib
import datetime as dt
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import traceback

AQUI = Path(__file__).resolve().parents[1]
REPO = AQUI.parent
RAMA = 'recovery/fase-a-clean-20260831'
PROYECTO, NUMERO = 'ays-orbit-360-lab', '646761409743'
COMPUTE = NUMERO + '-compute@developer.gserviceaccount.com'
DEPOSITO = 'ays-orbit360-firestore-private-backup-' + NUMERO
ESTADO = 'i66/nube-estado/'
ACTIVADOR = 'gravicentra-nube'
SOLICITUD = '.github/control/GRAVICENTRA_NUBE_REQUEST.json'
API = f'https://cloudbuild.googleapis.com/v1/projects/{PROYECTO}/locations/'
FIN = {'SUCCESS', 'FAILURE', 'CANCELLED', 'TIMEOUT', 'INTERNAL_ERROR', 'EXPIRED'}
CAMPOS = {'ENSAYO': set(), 'PRUEBA': set(), 'PREVIA': set(), 'PUBLICAR': {'requestDigest', 'previewVersion', 'authorization'}}
FORMA = {'head': r'[0-9a-f]{40}', 'requestDigest': r'[0-9a-f]{64}', 'previewVersion': r'[a-z0-9]{16}', 'authorization': r'cmsg_[A-Za-z0-9]{40,60}',
         'requestId': r'GI-NUBE-20\d{6}-[A-Z0-9-]{2,40}'}
TMP = Path(os.environ.get('GI_NUBE_TMP', '/workspace/nube'))


class Alto(RuntimeError): pass


def need(ok, msg):
    if not ok: raise Alto(msg)


def cargar(nombre, archivo):
    s = importlib.util.spec_from_file_location(nombre, AQUI / archivo); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


R = cargar('gi_release', 'gravicentra-cd01-release-publish-prepare.py')
Q = cargar('gi_qa', 'gravicentra-i66-role-qa-identities-20270101.py')
B, V = R.b, R.server


def publico(x):
    """A GitHub solo salen códigos de error propios (CON_GUION_BAJO), nunca textos
    de gcloud, trazas, nombres ni cifras. El texto completo queda en el depósito."""
    vistos = list(dict.fromkeys(re.findall(r'(?<![A-Za-z0-9_])[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+(?![A-Za-z0-9_])', str(x))))
    return ' '.join(c for c in vistos if not re.search(r'\d{5,}', c))[:200] or 'SIN_CODIGO_VER_REGISTRO_PRIVADO'


def donde(e):
    """Tipo de error y línea de este programa, sin el texto del error."""
    lineas = [t.lineno for t in traceback.extract_tb(e.__traceback__) if Path(t.filename).name == 'nube.py']
    return {'tipo': type(e).__name__, 'lineas': lineas[-3:]}


def di(nombre, **x): print('GI_NUBE_' + nombre + ' ' + json.dumps(x, ensure_ascii=False, sort_keys=True), file=sys.__stdout__, flush=True)
def uri(n): return f'gs://{DEPOSITO}/{n}'
def leer(n): return B.gc('storage', 'cat', uri(n), raw=True)
def nodo(*a): return correr(['node', *a], 900)


def correr(a, limite=300):
    p = subprocess.run(a, cwd=REPO, capture_output=True, timeout=limite)
    if p.returncode:
        hechos = re.findall(r'^OK ([A-Z_]+)', p.stdout.decode('utf-8', 'replace'), re.M); error = p.stderr.decode('utf-8', 'replace').strip()
        sistema = re.findall(r'\b(?:code: \'|Error: \S+ )(E[A-Z]{3,14})\b', error)
        raise Alto('COMANDO ' + Path(a[1] if len(a) > 1 else a[0]).name[:60] + (' DESPUES_DE_' + hechos[-1] if hechos else '') + (' SISTEMA_' + sistema[0] if sistema else '') + ' ' + error[:6000])
    return p.stdout.decode('utf-8', 'replace').strip()


# --- Identidad: la cuenta que ya compila. Los permisos los dejó la instalación.
def identidad():
    os.environ.update(CLOUDSDK_CORE_DISABLE_FILE_LOGGING='1', CLOUDSDK_CORE_ACCOUNT=COMPUTE)
    for m in (B, V, Q): m.ACCOUNT = COMPUTE
    B.writer = lambda: 'LO_USA_SOLO_EL_PUBLICADOR'
    B.set_ours = lambda *a: None          # permisos fijos: aquí no se cambian
    B.list_role = lambda *a: True
    Q.set_binding = lambda *a: None
    creada = []; gc, api = Q.gc, Q.api

    def sin_cuentas(*a):
        if a[:2] == ('iam', 'service-accounts'): creada.append(a[2]); return None
        return gc(*a)

    def sin_permisos(metodo, url, body=None, missing=False):
        if url.endswith(':setIamPolicy'): return {}
        return api(metodo, url, body, missing)
    Q.gc, Q.api, Q.account = sin_cuentas, sin_permisos, lambda: creada[-1:] == ['create']
    Q.END = B.stamp(B.utcnow() + dt.timedelta(hours=4))


def estado(huella):
    """Carpeta local con copia en el depósito antes de cada cambio en Google."""
    raiz = TMP / 'estado'; raiz.mkdir(parents=True, exist_ok=True)
    V.ROOT, Q.ROOT, B.ROOT = raiz / 'servidor', raiz / 'qa', raiz / 'ventana'
    for x in (V.ROOT, Q.ROOT, B.ROOT): x.mkdir(exist_ok=True)

    def guardar():
        for a in sorted(raiz.rglob('*')):
            if a.is_file() and not a.name.startswith('policy-') and a.suffix != '.tmp':
                B.gc('storage', 'cp', str(a), uri(f'{ESTADO}{huella}/{a.relative_to(raiz).as_posix()}'), raw=True)
    if not getattr(V, '_nube', False):
        v, q, s = V.store, Q.store, B.save
        V.store = lambda k, x: (v(k, x), guardar())
        Q.store = lambda x: (q(x), guardar())
        B.save = lambda n, x: (s(n, x), guardar())
        V._nube = True
    return raiz, guardar


def recuperar(huella, raiz):
    for x in B.gc('storage', 'objects', 'list', uri(ESTADO + huella + '/**')) or []:
        u = uri(x['name'])
        if u.endswith('/') or '/intentos/' in u: continue
        a = raiz / u[len(uri(ESTADO + huella + '/')):]; need(raiz in a.resolve().parents, 'RUTA_DE_ESTADO'); a.parent.mkdir(parents=True, exist_ok=True)
        a.write_bytes(B.gc('storage', 'cat', u, raw=True))


# --- Compilaciones
def http(metodo, url, cuerpo=None):
    t = B.gc('auth', 'print-access-token', raw=True).decode().strip()
    for i in range(4):  # solo se repite una lectura; un envío se hace una vez
        try: codigo, datos = B.http(url, cuerpo, {'Authorization': 'Bearer ' + t, 'X-Goog-User-Project': PROYECTO}, metodo)
        except OSError:
            if metodo != 'GET' or i == 3: raise
            codigo = 0
        if metodo != 'GET' or i == 3 or codigo not in (0, 429, 500, 502, 503, 504): break
        time.sleep(5)
    need(codigo == 200, f'{metodo}_HTTP_{codigo} ' + datos.decode('utf-8', 'replace')[:200]); return json.loads(datos)


def enviar(config, region, revision=None):
    c = dict(config)
    if revision: c['source'] = {'gitSource': {'url': f'https://github.com/{B.REPO}.git', 'revision': revision}}
    return http('POST', f'{API}{region}/builds', c)['metadata']['build']['id']


def describir(i, region): return http('GET', f'{API}{region}/builds/{i}')


def esperar(i, region, segundos, hasta=FIN):
    fin = time.time() + segundos
    while time.time() < fin:
        b = describir(i, region)
        if b['status'] in hasta or b['status'] in FIN: return b
        time.sleep(20)
    raise Alto('SIGUE_EN_CURSO ' + i)


def motivo(i):
    """Códigos de error de una compilación propia; el registro entero sigue privado."""
    try: t = leer(f'i66/cloud-build-logs/log-{i}.txt').decode('utf-8', 'replace').splitlines()
    except B.Hold: return ['REGISTRO_NO_LEGIBLE']
    filas = [publico(x) for x in t if re.search(r'not ok |Error|I66_\w*(FAILED|HOLD|DRIFT|REQUIRED)|HOLD', x)]
    return [x for x in dict.fromkeys(filas) if not x.startswith('SIN_CODIGO')][:12] or ['SIN_CODIGO_VER_REGISTRO_PRIVADO']


def exito(b, paso):
    if b['status'] != 'SUCCESS': di('FALLO', paso=paso, compilacion=b['id'], estado=b['status'], motivo=motivo(b['id'])); raise Alto(paso + '_' + b['status'])


def manifiesto(b):
    # Cloud Build no siempre añade «#generación»: entonces se lee la del objeto y se usa esa exacta.
    u, _, g = b['results']['artifactManifest'].partition('#'); need(u.startswith(uri('i66/')) and '/' + b['id'] + '/' in u, 'MANIFIESTO')
    if not g: g = str(B.gc('storage', 'objects', 'describe', u)['generation'])
    need(g.isdigit(), 'MANIFIESTO')
    d = B.gc('storage', 'cat', u + '#' + g, raw=True); return u, g, d


def piezas(datos):
    """Objeto y generación de cada archivo retenido por la compilación."""
    s = datos.decode('utf-8')
    try: filas = json.loads(s)
    except ValueError: filas = [json.loads(x) for x in s.splitlines() if x.strip()]
    filas = filas if isinstance(filas, list) else filas.get('artifacts', [filas])
    return {f['location'].split('#')[0].rsplit('/', 1)[1]: f['location'].split('#') for f in filas}


# --- Solicitud y aprobación
def validar(s):
    need(isinstance(s, dict) and s.get('schema') == 'gravicentra.nube.request.v1', 'SOLICITUD_ESQUEMA')
    op = s.get('operation'); need(op in CAMPOS, 'SOLICITUD_OPERACION')
    need(set(s) == {'schema', 'requestId', 'operation', 'head'} | CAMPOS[op], 'SOLICITUD_CAMPOS')
    for k, v in s.items():
        if k in FORMA: need(isinstance(v, str) and re.fullmatch(FORMA[k], v), 'SOLICITUD_' + k)
    return op


def aprobada(i):
    b = describir(i, 'global'); a = b.get('approval') or {}
    need(a.get('state') == 'APPROVED' and (a.get('config') or {}).get('approvalRequired') is True and (a.get('result') or {}).get('decision') == 'APPROVED', 'SIN_APROBACION_DE_GOOGLE')
    t = http('GET', f"{API}global/triggers/{b.get('buildTriggerId')}"); need(t.get('name') == ACTIVADOR and (t.get('approvalConfig') or {}).get('approvalRequired') is True, 'OTRO_ACTIVADOR')
    need(b.get('serviceAccount', '').endswith('/' + COMPUTE), 'OTRA_CUENTA')


def libre(propia):
    filas = [x for r in ('global', 'us-central1') for x in B.gc('builds', 'list', '--region=' + r, '--filter=status=(PENDING QUEUED WORKING)', '--limit=50') or []]
    otras = [x['id'] for x in filas if x['id'] != propia and x.get('status') != 'PENDING']; need(not otras, 'HAY_OTRA_COMPILACION_EN_CURSO ' + ' '.join(otras[:3]))


def canonica(head):
    need(correr(['git', 'rev-parse', 'HEAD']) == head, 'COPIA_DE_OTRO_COMMIT')
    need(correr(['git', 'ls-remote', '--exit-code', f'https://github.com/{B.REPO}.git', 'refs/heads/' + RAMA]).split()[0] == head, 'LA_RAMA_CANONICA_CAMBIO')
    need(correr(['git', 'status', '--porcelain', '--untracked-files=no']) == '', 'COPIA_CON_CAMBIOS')


# --- Operaciones
PIDE = ['cloudbuild.builds.create', 'cloudbuild.builds.get', 'cloudbuild.builds.list', 'cloudbuild.builds.update', 'cloudfunctions.functions.get', 'cloudfunctions.functions.update',
        'cloudfunctions.functions.sourceCodeSet', 'cloudfunctions.operations.get', 'datastore.entities.create', 'datastore.entities.delete', 'datastore.entities.get', 'datastore.entities.list',
        'firebaseauth.users.create', 'firebaseauth.users.delete', 'firebaseauth.users.get', 'firebasehosting.sites.get', 'iam.serviceAccounts.actAs', 'run.services.get',
        'run.services.update', 'secretmanager.secrets.create', 'secretmanager.secrets.delete', 'secretmanager.secrets.get', 'secretmanager.versions.add', 'serviceusage.services.use']


def ensayo(s):
    """No cambia nada: confirma identidad, permisos, herramientas y estado actual."""
    tiene = http('POST', f'https://cloudresourcemanager.googleapis.com/v1/projects/{PROYECTO}:testIamPermissions', {'permissions': PIDE}).get('permissions', [])
    faltan = sorted(set(PIDE) - set(tiene))
    prueba = f"{ESTADO}ensayo/{s['requestId']}.txt"; a = TMP / 'ensayo.txt'; a.write_text('ensayo'); B.gc('storage', 'cp', str(a), uri(prueba), raw=True)
    need(leer(prueba) == b'ensayo', 'DEPOSITO_LECTURA'); B.gc('storage', 'rm', uri(prueba), raw=True)
    lanzador = B.launcher(B.google('GET', B.TRIGGER_URL)); funciones = {}
    for k, t in V.TARGETS.items():
        f = V.function(t); h = V.files(V.source(f['buildConfig']['source']['storageSource']))
        v = {'nuevo' if h.get(n) == d else 'anterior' if h.get(n) == x else 'distinto' for n, x, d in t['files']}
        funciones[k] = [f['serviceConfig']['revision'][-9:], f['state'], sorted(v)]
    di('ENSAYO', permisosQueFaltan=faltan, node=nodo('--version'), lanzador=lanzador, live=B.live().rsplit('/', 1)[1], funciones=funciones, cambios=0)
    need(not faltan, 'FALTAN_PERMISOS'); need(lanzador == 'CERTIFICAR', 'LANZADOR_ABIERTO')


def prueba(s):
    d = TMP / 'prueba'; nodo('tools/gravicentra-i6-6-cloud-build-source-admission.cjs', 'prepare', s['head'], str(d))
    i = enviar(json.loads((d / 'cloudbuild.json').read_text('utf-8')), 'us-central1', s['head']); di('ENVIADA', paso='PRUEBA', compilacion=i)
    b = esperar(i, 'us-central1', 7000); exito(b, 'PRUEBA'); _, g, datos = manifiesto(b)
    di('PRUEBA', commit=s['head'], qa={'buildId': i, 'generation': g, 'sha256': hashlib.sha256(datos).hexdigest()})


def previa(s):
    d = TMP / 'paquete'; nodo('tools/gravicentra-i6-6-cloud-build-package.cjs', 'prepare-focal', str(d)); plan = json.loads((d / 'plan.json').read_text('utf-8'))
    pb = enviar(json.loads((d / 'cloudbuild.json').read_text('utf-8')), 'us-central1', s['head']); di('ENVIADA', paso='PAQUETE', compilacion=pb)
    b = esperar(pb, 'us-central1', 2400); exito(b, 'PAQUETE')
    u, g = piezas(manifiesto(b)[2])['gi-i66-exact-package.tar.gz']; datos = B.gc('storage', 'cat', u + '#' + g, raw=True); sha = hashlib.sha256(datos).hexdigest()
    o = TMP / 'previa'; nodo('tools/gravicentra-i66-focal-release-files.cjs', 'preview', str(d / 'plan.json'), pb, g, sha, str(len(datos)), str(o))
    vb = enviar(json.loads((o / 'cloudbuild.json').read_text('utf-8')), 'us-central1', s['head']); di('ENVIADA', paso='PREVIA', compilacion=vb)
    b = esperar(vb, 'us-central1', 2400); exito(b, 'PREVIA'); u, g2 = piezas(manifiesto(b)[2])['gi-i66-cloud-preview-proof.json']
    p = json.loads(B.gc('storage', 'cat', u + '#' + g2, raw=True))
    hechos = {'bytes': len(datos), 'generation': g, 'packageBuild': pb, 'previewBuild': vb, 'previewUrl': p['origin'], 'previewVersion': p['hostingVersion'].rsplit('/', 1)[1], 'sha256': sha}
    h = plan['requestDigest']; raiz, guardar = estado(h); (raiz / 'previa.json').write_text(json.dumps({'head': s['head'], 'hechos': hechos}), 'utf-8'); guardar()
    di('PREVIA', commit=s['head'], requestDigest=h, hechos=hechos)


def deshacer(paso):
    """Vuelve al estado anterior lo que esta ejecución haya cambiado."""
    di('DESHACER', desde=paso); malo = []
    for k in reversed(list(V.TARGETS)):
        st = V.load(k)
        if st and st['status'] != 'REVERTED':
            try: V.revert(k)
            except BaseException as e: malo.append(f'FUNCION_{k} {e}')
    return malo + cerrar_ventana()


def cerrar_ventana():
    malo = []
    for nombre, hecho, f in (('VENTANA', (B.ROOT / 'disparador-anterior.json').is_file(), B.retire), ('USUARIOS', Q.load() is not None, Q.remove)):
        if not hecho: continue
        try: f()
        except BaseException as e: malo.append(f'{nombre} {e}')
    return malo


def publicar(s, propia):
    h = s['requestDigest']; raiz, guardar = estado(h); recuperar(h, raiz); x = json.loads((raiz / 'previa.json').read_text('utf-8')); f = x['hechos']
    need(f['previewVersion'] == s['previewVersion'], 'LA_VISTA_PREVIA_ES_DE_OTRA_VERSION')
    # La rama puede haber avanzado solo en herramientas: el plan se recalcula
    # desde la punta y debe ser el mismo de la vista previa, salvo el commit.
    correr(['git', 'merge-base', '--is-ancestor', x['head'], s['head']]); di('PASO', hecho='VISTA_PREVIA_RECUPERADA')
    d = TMP / 'paquete'; nodo('tools/gravicentra-i6-6-cloud-build-package.cjs', 'prepare-focal', str(d)); need(json.loads((d / 'plan.json').read_text('utf-8'))['requestDigest'] == h, 'SOLICITUD_FOCAL_DISTINTA'); di('PASO', hecho='SOLICITUD_FOCAL_IGUAL')
    (TMP / 'hechos.json').write_text(json.dumps(f), 'utf-8'); o = TMP / 'publicar'
    nodo('tools/gravicentra-i66-focal-release-files.cjs', 'publish', str(d / 'plan.json'), str(TMP / 'hechos.json'), s['authorization'], str(o))
    hechos = json.loads((o / 'hechos-publicar.json').read_text('utf-8')); ventana = B.ROOT; R.use(hechos); B.ROOT = ventana; di('PASO', hecho='HECHOS_LISTOS')
    nodo('tools/gravicentra-i66-focal-release-dry-check.cjs', str(o / 'hechos-publicar.json'), str(TMP / 'seco')); di('PASO', hecho='ENSAYO_EN_SECO')
    need(B.live() == B.LIVE, 'LIVE_CAMBIO'); need(B.launcher(B.google('GET', B.TRIGGER_URL)) == 'CERTIFICAR', 'LANZADOR_ABIERTO')
    if (raiz / 'publicar.json').exists(): saldar(h, raiz, f)
    (raiz / 'publicar.json').write_text(json.dumps({'hechos': hechos, 'inicio': B.stamp(B.utcnow()), 'solicitud': propia}), 'utf-8'); guardar(); paso = 'USUARIOS'
    try:
        Q.release(h, f['previewBuild']); Q.prepare(); di('PASO', hecho='USUARIOS_FICTICIOS_CREADOS')
        paso = 'PRUEBA_POR_ROL'; r = observador(o / 'observer-rehearsal.cloudbuild.json'); b = esperar(r, 'global', 2100); need(b['status'] == 'SUCCESS', 'PRUEBA_POR_ROL_' + b['status']); di('PASO', hecho='PRUEBA_POR_ROL_EN_VISTA_PREVIA', compilacion=r)
        paso = 'FUNCIONES'
        if pendientes(): V.live()
        di('PASO', hecho='FUNCIONES', revisiones=R.functions_ready())
        paso = 'VENTANA'; R.s.check(); B.prepare(R.c.AUTH); di('PASO', hecho='VENTANA_ABIERTA')
        paso = 'OBSERVADOR'; r = None; r = observador(o / 'observer-release.cloudbuild.json'); b = esperar(r, 'global', 600, {'WORKING'}); need(b['status'] == 'WORKING', 'OBSERVADOR_' + b['status']); atestada(r); R.s.admit(r); guardar()
        paso = 'CIERRE'; c = enviar(cierre(h, s['head'], r), 'global'); di('LISTA', commit=s['head'], cierre=c, observador=r, minutos=80, integrar=json.loads((o / 'publication-request.json').read_text('utf-8')))
    except BaseException as e:
        malo = deshacer(paso) + (detener(r) if paso in ('OBSERVADOR', 'CIERRE') else []); di('SIN_PUBLICAR', paso=paso, motivo=publico(e), sinDeshacer=[publico(m) for m in malo]); raise Alto('PUBLICACION_DETENIDA_EN_' + paso) from e


def atestada(obs, segundos=900):
    """El observador abre primero la vista previa con los dos roles y deja su constancia;
    solo entonces se puede admitir. Estar en marcha no basta."""
    nombre = uri(f'{B.EVIDENCE}runtime/{B.PREVIEW}/preview/attestation.json'); fin = time.time() + segundos
    while time.time() < fin:
        if B.gc('storage', 'objects', 'list', nombre): di('PASO', hecho='VISTA_PREVIA_ATESTADA'); return
        e = describir(obs, 'global')['status']; need(e == 'WORKING', 'OBSERVADOR_' + e); time.sleep(15)
    raise Alto('OBSERVADOR_SIN_CONSTANCIA')


def detener(obs):
    try:
        if obs and describir(obs, 'global')['status'] not in FIN: http('POST', f'{API}global/builds/{obs}:cancel', {})
    except BaseException as e: return [f'OBSERVADOR_SIGUE {e}']
    return []


def saldar(h, raiz, f):
    """Un intento anterior solo deja paso a otro si terminó sin publicar y todo volvió:
    cuentas retiradas, disparador cerrado, las cuatro funciones con su código anterior
    en la última revisión, y una vista previa nueva. Su registro se conserva aparte."""
    antes = json.loads((raiz / 'publicar.json').read_text('utf-8')); c = raiz / 'cierre.json'
    need(re.fullmatch(r'[0-9a-f-]{36}', antes['solicitud']) and describir(antes['solicitud'], 'global')['status'] in FIN, 'EL_INTENTO_ANTERIOR_SIGUE')
    need(not c.is_file() or json.loads(c.read_text('utf-8'))['resultado'] == 'NO_PUBLICADA_SE_DESHIZO', 'EL_INTENTO_ANTERIOR_SI_PUBLICO')
    need(antes['hechos']['previewBuild'] != f['previewBuild'], 'HACE_FALTA_OTRA_VISTA_PREVIA'); need(Q.load() is None, 'USUARIOS_SIN_RETIRAR')
    vuelven = {k: V.settle(k) for k in V.TARGETS if V.load(k)}; need(len(pendientes()) == len(V.TARGETS), 'FUNCIONES_SIN_RESTITUIR')
    previa_, archivo = raiz / 'previa.json', f"{h}/intentos/{antes['solicitud']}/"
    for a in sorted(x for x in raiz.rglob('*') if x.is_file() and x != previa_ and 'intentos' not in x.relative_to(raiz).parts):
        n = a.relative_to(raiz).as_posix(); B.gc('storage', 'cp', str(a), uri(ESTADO + archivo + n), raw=True); need(leer(ESTADO + archivo + n) == a.read_bytes(), 'ARCHIVO_DEL_INTENTO')
        if B.gc('storage', 'objects', 'list', uri(f'{ESTADO}{h}/{n}')): B.gc('storage', 'rm', uri(f'{ESTADO}{h}/{n}'), raw=True)
        a.unlink()
    di('PASO', hecho='INTENTO_ANTERIOR_SALDADO', revisiones=vuelven)


def pendientes():
    """Funciones cuyo código servido todavía no es el de esta versión."""
    out = []
    for k, t in V.TARGETS.items():
        h = V.files(V.source(V.function(t)['buildConfig']['source']['storageSource']))
        if any(h.get(n) != d for n, _, d in t['files']): out.append(k)
    need(len(out) in (0, len(V.TARGETS)), 'FUNCIONES_A_MEDIAS ' + ' '.join(out)); return out


def observador(archivo):
    with contextlib.redirect_stdout(io.StringIO()) as t: Q.submit(str(archivo))
    return json.loads(t.getvalue())['buildId']


PYTHON = '/usr/lib/google-cloud-sdk/platform/bundledpythonunix/bin/python3'


def pasos(head, *args):
    """Los dos pasos fijos: copia exacta de la rama canónica y ejecución.

    Sin head es el activador: lo lee de la solicitud y debe ser la punta de la
    rama. Con head es el cierre: debe estar dentro de la rama.
    """
    cual = f"H=$$(node -p \"require('/workspace/{SOLICITUD}').head\")" if head is None else 'H=' + head
    igual = 'test "$$(git rev-parse origin/$$R)" = "$$H"' if head is None else 'git merge-base --is-ancestor "$$H" "origin/$$R"'
    copia = ('set -euo pipefail\nR=' + RAMA + '\n' + cual + '\n[[ "$$H" =~ ^[0-9a-f]{40}$$ ]]\n'
             'mkdir -p /workspace/bin && cp "$$(command -v node)" /workspace/bin/node\n'
             'git clone -q --no-checkout --filter=blob:none --single-branch --branch "$$R" https://github.com/paulaosoriof86/orbit360-core.git /workspace/canonica\n'
             'cd /workspace/canonica\n' + igual + '\ngit checkout -q --detach "$$H"\n')
    lanza = ('set -euo pipefail\nexport PATH=/workspace/bin:$$PATH\ngit config --global --add safe.directory /workspace/canonica\n'
             'cd /workspace/canonica && exec ' + PYTHON + ' -B tools/gi-nube/nube.py "$$@"\n')
    return [{'id': 'copia', 'name': 'node:22-bookworm', 'entrypoint': 'bash', 'args': ['-c', copia]},
            {'id': 'ejecutar', 'name': IMAGEN, 'entrypoint': 'bash', 'args': ['-c', lanza, '--', *args], 'env': ['BUILD_ID=$BUILD_ID']}]


IMAGEN = 'gcr.io/google.com/cloudsdktool/google-cloud-cli@sha256:2a3cecc8739d1dfc4eecab9f13a89bd935cbbbdb430f11a0ecfd2f05f5840141'


def cierre(h, head, obs):
    return {'steps': pasos(head, '--cerrar', h, obs), 'serviceAccount': f'projects/{PROYECTO}/serviceAccounts/{COMPUTE}', 'timeout': '7200s', 'tags': ['gravicentra-nube-cierre'], 'options': {'logging': 'CLOUD_LOGGING_ONLY'}}


def cerrar(h, obs, espera=5700):
    need(re.fullmatch(FORMA['requestDigest'], h) and re.fullmatch(r'[0-9a-f-]{36}', obs), 'CIERRE_ARGUMENTOS')
    raiz, guardar = estado(h); recuperar(h, raiz); x = json.loads((raiz / 'publicar.json').read_text('utf-8')); ventana = B.ROOT; R.use(x['hechos']); B.ROOT = ventana
    fin, mias = time.time() + espera, []
    while time.time() < fin:
        mias = [b for b in B.gc('builds', 'list', '--region=global', '--limit=50') or [] if b.get('buildTriggerId') == B.TRIGGER and b.get('createTime', '') > x['inicio']]
        if mias and all(b['status'] in FIN for b in mias): break
        time.sleep(30)
    else: need(all(b['status'] in FIN for b in mias), 'EL_PUBLICADOR_SIGUE_EN_CURSO')
    live = B.live(); malo = []
    if live == B.VERSION: r = 'PUBLICADA'
    elif live == B.LIVE: r = 'NO_PUBLICADA_SE_DESHIZO'; malo = deshacer('CIERRE')
    else: r = 'LIVE_INESPERADO_REVISAR'
    malo += cerrar_ventana() if r != 'NO_PUBLICADA_SE_DESHIZO' else []
    if r != 'PUBLICADA': malo += detener(obs)
    (raiz / 'cierre.json').write_text(json.dumps({'resultado': r, 'pendiente': malo, 'fin': B.stamp(B.utcnow())}), 'utf-8'); guardar()
    di('CIERRE', resultado=r, pendiente=[publico(m) for m in malo]); need(not malo and r != 'LIVE_INESPERADO_REVISAR', 'CIERRE_INCOMPLETO')


def main(a):
    TMP.mkdir(parents=True, exist_ok=True); identidad(); propia = os.environ.get('BUILD_ID', ''); detalle = io.StringIO(); nombre = ''; codigo = 0
    try:
        with contextlib.redirect_stdout(detalle), contextlib.redirect_stderr(detalle):
            if a[:1] == ['--cerrar']: nombre = 'cierre-' + propia; cerrar(*a[1:])
            else:
                s = json.loads(Path(a[0]).read_text('utf-8')); op = validar(s); nombre = s['requestId']; aprobada(propia); libre(propia); canonica(s['head']); di('APROBADA', operacion=op, solicitud=nombre, commit=s['head'])
                {'ENSAYO': ensayo, 'PRUEBA': prueba, 'PREVIA': previa}[op](s) if op != 'PUBLICAR' else publicar(s, propia)
    except BaseException as e: di('ALTO', motivo=publico(e), **donde(e)); detalle.write('\n' + ''.join(traceback.format_exception(e))); codigo = 1
    try:
        f = TMP / 'registro.txt'; f.write_text(detalle.getvalue(), 'utf-8'); B.gc('storage', 'cp', str(f), uri(f'{ESTADO}registros/{nombre or "sin-nombre"}-{propia[:8]}.txt'), raw=True)
    except BaseException: pass
    return codigo


if __name__ == '__main__': sys.exit(main(sys.argv[1:]))
