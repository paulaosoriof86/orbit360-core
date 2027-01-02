#!/usr/bin/env python3
"""Gravicentra Insurance: lectura previa a publicar desde la nube.

Solo lee. No cambia permisos, versiones, activadores ni datos, no abre secretos
y no guarda archivos. Imprime un resumen corto, sin datos de clientes.
"""
import concurrent.futures as cf
import hashlib
import json
import os
import re
import subprocess
import sys
import textwrap

P, N = 'ays-orbit-360-lab', '646761409743'
CUENTA = '01d070ceb3c7376d0c87ab83b51a59561edcda540864ad38f75fce136a36eb02'
B = 'gs://ays-orbit360-firestore-private-backup-' + N
COMMIT = 'ee47457371014683d186129921b068e365068787'
FUNCIONES = [('orbit360OpsLeadsCommand', 'us-central1'), ('orbit360TenantDomainConfig', 'us-central1'),
             ('orbit360ProductOperationalCommand', 'us-central1'), ('orbit360ScopedPolicyRead', 'us-east1')]
COMPUTE = N + '-compute@developer.gserviceaccount.com'
SECRETOS = ['gi-cd01-github-writer', 'gi-editor-role-qa-accounts']
# Lo que necesitaría la identidad que hoy compila, para saber qué ya tiene.
PIDE = ['cloudbuild.builds.create', 'cloudbuild.builds.update', 'cloudfunctions.functions.update', 'cloudfunctions.functions.sourceCodeSet',
        'run.services.update', 'iam.serviceAccounts.actAs', 'firebasehosting.sites.update', 'firebaseauth.users.create', 'firebaseauth.users.delete',
        'datastore.entities.create', 'datastore.entities.delete', 'secretmanager.versions.add', 'secretmanager.versions.access',
        'storage.objects.create', 'storage.objects.get', 'logging.logEntries.list']
LEE = {('auth', 'list'), ('projects', 'get-iam-policy'), ('storage', 'buckets', 'get-iam-policy'), ('builds', 'list'), ('builds', 'triggers', 'list'),
       ('functions', 'describe'), ('secrets', 'get-iam-policy'), ('iam', 'roles', 'describe'), ('storage', 'cat')}
cuenta = ''
ANCHO = 42
FALLO = re.compile(r'not ok |AssertionError|I66_[A-Z_]+|Error:|FAIL|ERROR|Traceback|HOLD|exit (?:code|status)|Cannot find', re.I)


def gc(*a):
    assert any(a[:len(x)] == x for x in LEE), 'SOLO_LECTURA'
    extra = ['--project=' + P, '--account=' + cuenta] if cuenta else []
    p = subprocess.run(['gcloud', *a, *extra, '--format=json', '--quiet'], capture_output=True, text=True, timeout=150,
                       env={**os.environ, 'CLOUDSDK_CORE_DISABLE_FILE_LOGGING': '1'})
    if p.returncode: raise RuntimeError((p.stderr.strip().splitlines() or ['sin detalle'])[-1][:110])
    return json.loads(p.stdout or 'null')


def corto(x): return str(x or '-').split('/')[-1].replace(f'@{P}.iam.gserviceaccount.com', '').replace(COMPUTE, 'COMPUTE')


def permisos(politica, solo=('serviceAccount:',)):
    """Cuentas de servicio propias del proyecto y sus roles; los usuarios no se imprimen."""
    r = {}
    for b in (politica or {}).get('bindings', []):
        for m in b.get('members', []):
            if m.startswith(solo) and (m.endswith(f'@{P}.iam.gserviceaccount.com') or m.endswith(COMPUTE) or m.endswith(N + '@cloudbuild.gserviceaccount.com')):
                c = b.get('condition')
                r.setdefault(corto(m.split(':', 1)[1]), []).append(corto(b['role']) + ('*' if c else ''))
    return r


def lineas(r): return [f'  {k}: ' + ', '.join(f'{v.count(x)}x {x}' if v.count(x) > 1 else x for x in sorted(set(v))) for k, v in sorted(r.items())]


def proyecto():
    p = gc('projects', 'get-iam-policy', P); r = permisos(p); out = ['PERMISOS (* con vencimiento o límite)'] + lineas(r)
    tiene = set()
    for rol in {b['role'] for b in p.get('bindings', []) if 'serviceAccount:' + COMPUTE in b.get('members', []) and not b.get('condition')}:
        propio = rol.startswith('projects/')
        tiene |= set((gc if propio else gc_sin_proyecto)('iam', 'roles', 'describe', rol.split('/')[-1] if propio else rol).get('includedPermissions', []))
    return out + ['COMPUTE no tiene: ' + (', '.join(x for x in PIDE if x not in tiene) or 'nada, lo tiene todo')]


def gc_sin_proyecto(*a):
    assert a[:3] == ('iam', 'roles', 'describe')
    p = subprocess.run(['gcloud', *a, '--account=' + cuenta, '--format=json', '--quiet'], capture_output=True, text=True, timeout=150)
    if p.returncode: raise RuntimeError((p.stderr.strip().splitlines() or ['sin detalle'])[-1][:110])
    return json.loads(p.stdout)


def deposito(): return ['DEPOSITO'] + lineas(permisos(gc('storage', 'buckets', 'get-iam-policy', B)))


def funcion(n, region):
    f = gc('functions', 'describe', n, '--region=' + region); s, b = f.get('serviceConfig', {}), f.get('buildConfig', {})
    return [f"FUNCION {n.replace('orbit360', '')}: {f.get('state')} {corto(s.get('revision')).split('-')[-2:]} corre={corto(s.get('serviceAccountEmail'))} compila={corto(b.get('serviceAccount'))}"]


def pruebas():
    r = gc('builds', 'list', '--region=us-central1', '--limit=40')
    def rev(b): return ((b.get('source') or {}).get('gitSource') or {}).get('revision') or (b.get('sourceProvenance') or {}).get('resolvedGitSource', {}).get('revision') or ''
    def ver(b): return f"  {b['id'][:8]} {b['status']} {b.get('createTime', '')[5:16]} {rev(b)[:7] or '-'}"
    mias = [b for b in r if COMMIT in json.dumps(b)]
    return [f'PRUEBA OFICIAL {COMMIT[:7]}: ' + ('' if mias else 'NO SE ENVIO')] + [ver(b) for b in mias] + ['ULTIMAS us-central1'] + [ver(b) for b in r[:3]]


def activadores():
    t = gc('builds', 'triggers', 'list', '--region=global'); a = gc('builds', 'list', '--region=global', '--filter=status=(PENDING QUEUED WORKING)', '--limit=20')
    return ['ACTIVADORES'] + [f"  {x.get('name')}: {'apagado' if x.get('disabled') else 'activo'} aprueba={'si' if (x.get('approvalConfig') or {}).get('approvalRequired') else 'no'} cuenta={corto(x.get('serviceAccount'))}" for x in t or []] + [f'EN CURSO global: {len(a or [])}']


def registro():
    """Por qué falló la prueba oficial: solo líneas de error, sin correos ni cifras largas."""
    r = [b for b in gc('builds', 'list', '--region=us-central1', '--limit=40') if COMMIT in json.dumps(b) and b['status'] != 'SUCCESS']
    if not r: return ['FALLO: ninguno']
    b = r[0]; out = ['FALLO ' + b['id'][:8] + ': ' + str((b.get('failureInfo') or {}).get('type') or b.get('statusDetail') or '-')]
    p = subprocess.run(['gcloud', 'storage', 'cat', f"{B}/i66/cloud-build-logs/log-{b['id']}.txt", '--account=' + cuenta, '--quiet'], capture_output=True, timeout=150)
    if p.returncode: return out + ['  registro no legible: ' + p.stderr.decode('utf-8', 'replace').strip()[-110:]]
    t = [re.sub(r'\x1b\[[0-9;]*m', '', x).strip() for x in p.stdout.decode('utf-8', 'replace').splitlines()]
    limpia = lambda x: re.sub(r'\d{7,}', '#', re.sub(r'\S+@\S+', '(correo)', re.sub(r'^Step #\d+( - "[^"]*")?: ?', '', x)))[:170]
    vistas = []
    for x in map(limpia, t):
        if FALLO.search(x) and not re.search(r'# fail 0|^ok ', x) and x not in vistas: vistas.append(x)
    return out + ['  ' + x for x in vistas[:9]] + ['  ...'] + ['  ' + limpia(x) for x in t[-4:]]


def secreto(n): return [f'SECRETO {n}:'] + (lineas(permisos(gc('secrets', 'get-iam-policy', n))) or ['  nadie aparte'])


def main():
    global cuenta
    for c in gc('auth', 'list') or []:
        if hashlib.sha256(c['account'].encode()).hexdigest() == CUENTA: hallada = c['account']; break
    else: sys.exit('DETENIDO: abre Cloud Shell con la cuenta administrativa de A&S (aysseguros2009).')
    cuenta = hallada
    print('Leyendo Google, unos 30 segundos. No cambia nada.', flush=True)
    tareas = [registro, proyecto] + [lambda n=n, r=r: funcion(n, r) for n, r in FUNCIONES]
    with cf.ThreadPoolExecutor(5) as ex:
        for f in [ex.submit(t) for t in tareas]:
            try: print('\n'.join(textwrap.fill(x, ANCHO, subsequent_indent='    ' if x.startswith(' ') else '  ') for x in f.result()))
            except Exception as e: print(textwrap.fill('SIN LEER: ' + str(e)[:150], ANCHO, subsequent_indent='  '))
    print('LISTO. Envía la captura completa.')


if __name__ == '__main__': main()
