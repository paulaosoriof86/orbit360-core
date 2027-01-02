#!/usr/bin/env python3
"""Instala una sola vez la publicación desde la nube de Gravicentra Insurance.

  instalar.py           crea lo autorizado por Paula el 2027-01-02 y nada más
  instalar.py retirar   apaga el activador y quita exactamente lo agregado aquí

Autorización: cmsg_017tCAakCUdcxaXVjwtF4svrWd2X5WhMfNHpproY1dWUU6. No publica, no
lee secretos ni datos, y no escribe en la carpeta personal: usa /tmp.
"""
import copy
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from urllib import error, request

P, N = 'ays-orbit-360-lab', '646761409743'
CUENTA = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
B = 'ays-orbit360-firestore-private-backup-' + N
COMPUTE = N + '-compute@developer.gserviceaccount.com'
HOSTING = f'serviceAccount:gi-cd01-hosting@{P}.iam.gserviceaccount.com'
PRUEBAS = f'gi-editor-role-qa@{P}.iam.gserviceaccount.com'
MQA = 'serviceAccount:' + PRUEBAS
ESCRITOR, NOMBRE, VIEJO = 'gi-cd01-github-writer', 'gravicentra-nube', 'cecfc017-3cfd-4f0c-9e92-0526d23a4bb4'
SOLICITUD = '.github/control/GRAVICENTRA_NUBE_REQUEST.json'
LEE, LISTA, PUBLICA = (f'projects/{P}/roles/' + x for x in ('giCd01ArtifactRead', 'giCd01EvidenceList', 'giCd01HostingPublisher'))
PROPIOS = {LEE: ['storage.objects.get'], LISTA: ['storage.objects.list'], PUBLICA: ['cloudbuild.builds.get']}
CARPETAS = ['i66/packages/focal-hosting/', 'i66/preview/focal-hosting/', 'i66/package-locks/focal-hosting/', 'i66/preview-locks/focal-hosting/',
            'i66/source-checkpoints/focal-hosting-package/', 'i66/cd01-admissions/', 'i66/cloud-build-logs/log-']
EVIDENCIA = 'i66/source-checkpoints/focal-hosting-package/'
PASOS = json.loads(r'''[
 {
  "id": "copia",
  "name": "node:22-bookworm",
  "entrypoint": "bash",
  "args": [
   "-c",
   "set -euo pipefail\nR=recovery/fase-a-clean-20260831\nH=$$(node -p \"require('/workspace/.github/control/GRAVICENTRA_NUBE_REQUEST.json').head\")\n[[ \"$$H\" =~ ^[0-9a-f]{40}$$ ]]\nmkdir -p /workspace/bin && cp \"$$(command -v node)\" /workspace/bin/node\ngit clone -q --no-checkout --filter=blob:none --single-branch --branch \"$$R\" https://github.com/paulaosoriof86/orbit360-core.git /workspace/canonica\ncd /workspace/canonica\ntest \"$$(git rev-parse origin/$$R)\" = \"$$H\"\ngit checkout -q --detach \"$$H\"\n"
  ]
 },
 {
  "id": "ejecutar",
  "name": "gcr.io/google.com/cloudsdktool/google-cloud-cli@sha256:2a3cecc8739d1dfc4eecab9f13a89bd935cbbbdb430f11a0ecfd2f05f5840141",
  "entrypoint": "bash",
  "args": [
   "-c",
   "set -euo pipefail\nexport PATH=/workspace/bin:$$PATH\ngit config --global --add safe.directory /workspace/canonica\ncd /workspace/canonica && exec /usr/lib/google-cloud-sdk/platform/bundledpythonunix/bin/python3 -B tools/gi-nube/nube.py \"$$@\"\n",
   "--",
   "/workspace/.github/control/GRAVICENTRA_NUBE_REQUEST.json"
  ],
  "env": [
   "BUILD_ID=$BUILD_ID"
  ]
 }
]''')
cuenta = ''


def alto(m): print('\nALTO: ' + m + '\nNo sigas. Manda esta captura.'); sys.exit(1)


def g(*a, entrada=None, ok=False, proyecto=True):
    p = subprocess.run(['gcloud', *a, *(['--project=' + P] if proyecto else []), *(['--account=' + cuenta] if cuenta else []), '--format=json', '--quiet'],
                       capture_output=True, text=True, timeout=180, env={**os.environ, 'CLOUDSDK_CORE_DISABLE_FILE_LOGGING': '1'})
    if p.returncode:
        if ok: return None
        alto(' '.join(a[:4]) + '\n' + p.stderr.strip()[-400:])
    return json.loads(p.stdout) if p.stdout.strip() else None


def api(metodo, ruta='', cuerpo=None):
    t = subprocess.run(['gcloud', 'auth', 'print-access-token', '--account=' + cuenta], capture_output=True, text=True).stdout.strip()
    q = request.Request(f'https://cloudbuild.googleapis.com/v1/projects/{P}/locations/global/triggers' + ruta, method=metodo, data=None if cuerpo is None else json.dumps(cuerpo).encode(),
                        headers={'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json', 'X-Goog-User-Project': P})
    try:
        with request.urlopen(q, timeout=60) as r: return json.loads(r.read() or b'{}')
    except error.HTTPError as e: alto(f'activador {metodo} {e.code}\n' + e.read()[:300].decode('utf-8', 'replace'))


def regla(rol, quien, titulo='', expresion=''):
    return {'role': rol, 'members': [quien], **({'condition': {'title': titulo, 'description': 'Publicacion desde la nube', 'expression': expresion}} if titulo else {})}


def en(carpetas): return ' || '.join(f'resource.name.startsWith("projects/_/buckets/{B}/objects/{c}")' for c in carpetas)


REGLAS = {
    'project': [regla('roles/firebasehosting.admin', HOSTING), regla('roles/firebasehosting.viewer', HOSTING), regla('roles/logging.logWriter', HOSTING), regla(PUBLICA, HOSTING),
                regla('roles/logging.logWriter', MQA),
                regla('roles/secretmanager.secretAccessor', MQA, 'GI_NUBE_SECRETO_DE_PRUEBAS', f'resource.name.startsWith("projects/{N}/secrets/gi-editor-role-qa-accounts/")')],
    'bucket': [regla(LISTA, HOSTING), regla(LEE, HOSTING, 'GI_NUBE_LEER_PUBLICACION', en(CARPETAS)), regla('roles/storage.objectCreator', HOSTING, 'GI_NUBE_ANADIR_EVIDENCIA', en([EVIDENCIA])),
               regla('roles/storage.objectCreator', MQA, 'GI_NUBE_EVIDENCIA_DE_PRUEBAS', en(['i66/role-qa/', EVIDENCIA]))],
    'secret': [regla('roles/secretmanager.secretAccessor', HOSTING)]}
DONDE = {'project': (('projects',), P), 'bucket': (('storage', 'buckets'), 'gs://' + B), 'secret': (('secrets',), ESCRITOR)}


def politica(d):
    a, n = DONDE[d]; return g(*a, 'get-iam-policy', n, proyecto=d != 'project') or {}


def misma(b, r): return b['role'] == r['role'] and b.get('condition') == r.get('condition')
def esta(p, r): return any(misma(b, r) and r['members'][0] in b.get('members', []) for b in p.get('bindings', []))
def forma(p): return sorted((b['role'], json.dumps(b.get('condition'), sort_keys=True), m) for b in p.get('bindings', []) for m in b.get('members', []))


def con(p, reglas, poner):
    """La política con las reglas puestas o quitadas; todo lo demás queda igual."""
    q = copy.deepcopy(p); q['version'] = 3; q.setdefault('bindings', [])
    for r in reglas:
        b = next((b for b in q['bindings'] if misma(b, r)), None); quien = r['members'][0]
        if poner and b is None: q['bindings'].append(copy.deepcopy(r))
        elif poner and quien not in b['members']: b['members'].append(quien)
        elif not poner and b and quien in b['members']: b['members'].remove(quien)
    q['bindings'] = [b for b in q['bindings'] if b.get('members')]; return q


def fijar(d, poner):
    a, n = DONDE[d]
    for i in range(7):
        p = politica(d); reglas = REGLAS[d] if poner else [r for r in REGLAS[d] if esta(p, r)]; q = con(p, reglas, poner)
        if forma(p) == forma(q): return
        if p.get('bindings') and not p.get('etag'): alto('la política de ' + d + ' llegó sin etag')
        with tempfile.NamedTemporaryFile('w', dir='/tmp', suffix='.json') as f:
            json.dump(q, f); f.flush()
            ultimo = i == 6; g(*a, 'set-iam-policy', n, f.name, *(['--etag=' + p['etag']] if d == 'bucket' else []), ok=not ultimo, proyecto=d != 'project')
        time.sleep(ESPERA)
        if forma(politica(d)) == forma(q): return
    alto('no quedó como debía la política de ' + d)


ESPERA = 6


def activador():
    v = api('GET', '/' + VIEJO); h = v.get('github') or {}
    if v.get('name') != 'gravicentra-cd01' or h.get('name', '').lower() != 'orbit360-core' or h.get('owner') != 'paulaosoriof86': alto('gravicentra-cd01 no es el esperado')
    return {'name': NOMBRE, 'description': 'Publica Insurance solo con la aprobacion de Paula', 'github': {'owner': h['owner'], 'name': h['name'], 'push': {'branch': '^claude/.*$'}},
            'includedFiles': [SOLICITUD], 'approvalConfig': {'approvalRequired': True}, 'includeBuildLogs': 'INCLUDE_BUILD_LOGS_WITH_STATUS', 'serviceAccount': f'projects/{P}/serviceAccounts/{COMPUTE}',
            'tags': [NOMBRE], 'build': {'steps': PASOS, 'timeout': '10800s', 'tags': [NOMBRE], 'options': {'logging': 'CLOUD_LOGGING_ONLY'}}}


def mio(): return next((t for t in api('GET', '?pageSize=100').get('triggers', []) if t.get('name') == NOMBRE), None)
def correcto(t, w): return t and not t.get('disabled') and all(t.get(k) == w[k] for k in ('github', 'includedFiles', 'approvalConfig', 'includeBuildLogs', 'serviceAccount')) and [s['args'] for s in t['build']['steps']] == [s['args'] for s in PASOS]


def entrar():
    global cuenta
    for c in g('auth', 'list', proyecto=False) or []:
        if hashlib.sha256(c['account'].encode()).hexdigest() == CUENTA: cuenta = c['account']; return
    alto('abre Cloud Shell con aysseguros2009')


def instalar():
    print('1/5 Comprobando...', flush=True)
    for r, quiere in PROPIOS.items():
        x = g('iam', 'roles', 'describe', r.rsplit('/', 1)[1], ok=True)
        if x is None and r == LISTA: g('iam', 'roles', 'create', 'giCd01EvidenceList', '--title=GI CD01 evidence names', '--permissions=storage.objects.list', '--stage=GA')
        elif x is None or x.get('deleted') or x.get('includedPermissions') != quiere: alto('cambió el rol ' + r.rsplit('/', 1)[1])
    if not any(b['role'] == 'roles/editor' and 'serviceAccount:' + COMPUTE in b['members'] and not b.get('condition') for b in politica('project').get('bindings', [])): alto('la cuenta que compila ya no es editora')
    w = activador()
    print('2/5 Cuenta de pruebas...', flush=True)
    if not [x for x in g('iam', 'service-accounts', 'list') or [] if x.get('email') == PRUEBAS]: g('iam', 'service-accounts', 'create', PRUEBAS.split('@')[0], '--display-name=Insurance: pruebas de pantallas'); time.sleep(ESPERA * 2)
    print('3/5 Permisos autorizados...', flush=True)
    for d in REGLAS: fijar(d, True)
    print('4/5 Activador con tu aprobación...', flush=True)
    t = mio()
    if not correcto(t, w): api('PATCH', '/' + t['id'], {**w, 'id': t['id']}) if t else api('POST', '', w)
    print('5/5 Comprobando...', flush=True)
    for d, rs in REGLAS.items():
        p = politica(d)
        if not all(esta(p, r) for r in rs): alto('falta un permiso en ' + d)
    if not correcto(mio(), w): alto('el activador no quedó como debía')
    print('\nLISTO. No se publicó nada.\nYa puedes cerrar y avisarle a Claude.')


def retirar():
    t = mio()
    if t: api('PATCH', '/' + t['id'], {**t, 'disabled': True})
    for d in REGLAS: fijar(d, False)
    if [x for x in g('iam', 'service-accounts', 'list') or [] if x.get('email') == PRUEBAS]: g('iam', 'service-accounts', 'disable', PRUEBAS)
    print('\nRETIRADO. La plataforma sigue funcionando.')


if __name__ == '__main__': entrar(); retirar() if sys.argv[1:] == ['retirar'] else instalar()
