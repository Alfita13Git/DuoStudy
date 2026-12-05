import base64
import json
import os
import stat
from pathlib import Path
from tempfile import TemporaryDirectory
from secrets import token_hex
from fastapi.testclient import TestClient
from app.db.migrations import upgrade_database
from app.main import create_app

assert os.name == 'posix' and os.geteuid() != 0
with TemporaryDirectory() as scratch:
    root = Path(scratch)
    db = root / 'prueba.sqlite3'
    store = root / 'adjuntos'
    store.mkdir(mode=0o700)
    os.environ.update(DUOSTUDY_DB_PATH=str(db), DUOSTUDY_MATERIALS_PATH=str(store),
                      DUOSTUDY_MATERIAL_SESSION=token_hex(32))
    os.environ.pop('DUOSTUDY_LEGACY_MATERIALS_PATH', None)
    upgrade_database(db)
    app = create_app(db)
    with TestClient(app) as client:
        client.headers['Authorization'] = f'Bearer {app.state.material_session}'
        def created(path, body):
            response = client.post(path, json=body)
            assert response.status_code == 201, response.text
            return response.json()['id']
        subject = created('/asignaturas', {'nombre': 'Sintética'})
        topic = created(f'/asignaturas/{subject}/temas', {'nombre': 'Tema sintético'})
        exercises = f'/asignaturas/{subject}/temas/{topic}/ejercicios'
        exercise = created(exercises, {'titulo': 'Ejercicio sintético', 'enunciado': 'Calcula 1 + 1.'})
        endpoint = f'{exercises}/{exercise}/material'
        payload = {'nombre': 'prueba.txt', 'referencia': 'Sintética',
                   'contenido_base64': base64.b64encode(b'adjunto sintetico').decode('ascii')}
        previous = os.umask(0o400)
        try:
            upload = client.post(endpoint, json=payload)
        finally:
            os.umask(previous)
        copy, = store.iterdir()
        report = {'sistema': 'Ubuntu WSL', 'uid_no_privilegiado': True, 'umask_alta': '0400',
                  'modo_copia': f'{stat.S_IMODE(copy.stat().st_mode):04o}', 'alta': upload.status_code,
                  'metadatos_persisten': client.get(endpoint).json() == upload.json(),
                  'descarga': client.get(endpoint + '/archivo').status_code,
                  'segundo_envio': client.post(endpoint, json=payload).status_code}
        print(json.dumps(report, ensure_ascii=False))
        assert report['modo_copia'] == '0200'
        assert (report['alta'], report['descarga'], report['segundo_envio']) == (201, 500, 409)
        assert report['metadatos_persisten']
