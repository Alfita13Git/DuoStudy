from contextlib import contextmanager
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import time

import httpx2 as httpx

BACKEND_DIR = Path(__file__).resolve().parents[2]


@contextmanager
def running_server(tmp_path, name, environment):
    ready = tmp_path / f"{name}.json"
    log_path = tmp_path / f"{name}.log"
    with log_path.open("w", encoding="utf-8") as log:
        process = subprocess.Popen(
            [sys.executable, "-m", "tests.server_process", str(ready)],
            cwd=BACKEND_DIR,
            env=environment,
            stdin=subprocess.PIPE,
            stdout=log,
            stderr=subprocess.STDOUT,
            text=True,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        try:
            deadline = time.monotonic() + 15
            with httpx.Client(trust_env=False, timeout=0.5) as client:
                while time.monotonic() < deadline:
                    assert process.poll() is None, log_path.read_text(encoding="utf-8")
                    try:
                        port = json.loads(ready.read_text(encoding="utf-8"))["port"]
                        url = f"http://127.0.0.1:{port}/asignaturas"
                        if client.get(url).status_code == 200:
                            break
                    except (FileNotFoundError, json.JSONDecodeError, httpx.TransportError):
                        pass
                    time.sleep(0.05)
                else:
                    raise AssertionError(f"El servidor no arrancó: {log_path.read_text(encoding='utf-8')}")
                yield client, url, process.pid
        finally:
            try:
                process.communicate("stop\n", timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
                raise AssertionError("El backend no terminó limpiamente")
            assert process.returncode == 0, log_path.read_text(encoding="utf-8")


def test_http_persistence_between_two_distinct_processes(tmp_path, record_property):
    path = tmp_path / "persistencia" / "catálogo.sqlite3"
    environment = {**os.environ, "DUOSTUDY_DB_PATH": str(path)}
    migration = subprocess.run(
        [sys.executable, "-m", "app.migrate"],
        cwd=BACKEND_DIR,
        env=environment,
        capture_output=True,
        text=True,
        timeout=20,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    )
    assert migration.returncode == 0, migration.stdout + migration.stderr
    with running_server(tmp_path, "primero", environment) as (client, url, first_pid):
        assert client.get(url).json() == []
        response = client.post(url, json={"nombre": "Álgebra"})
        assert response.status_code == 201
        saved = response.json()
        assert saved == {"id": 1, "nombre": "Álgebra"}
        assert client.get(url).json() == [saved]
        assert client.post(url, json={"nombre": "   "}).status_code == 422
        assert client.get(url).json() == [saved]
        second_subject = client.post(url, json={"nombre": "Historia"}).json()
        first_topics = f"{url}/{saved['id']}/temas"
        second_topics = f"{url}/{second_subject['id']}/temas"
        first_topic = client.post(first_topics, json={"nombre": "Matrices"})
        second_topic = client.post(second_topics, json={"nombre": "Edad Media"})
        assert first_topic.status_code == second_topic.status_code == 201
        assert client.post(first_topics, json={"nombre": "   "}).status_code == 422
        assert client.get(first_topics).json() == [first_topic.json()]
        assert client.get(second_topics).json() == [second_topic.json()]

    # Context exit waits for the first process to finish before starting another.
    with running_server(tmp_path, "segundo", environment) as (client, url, second_pid):
        assert first_pid != second_pid
        response = client.get(url)
        assert response.status_code == 200
        assert response.json() == [saved, second_subject]
        assert client.get(f"{url}/{saved['id']}/temas").json() == [first_topic.json()]
        assert client.get(f"{url}/{second_subject['id']}/temas").json() == [second_topic.json()]

    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT id, nombre FROM usuarios").fetchall() == [(1, "Perfil local")]
        assert connection.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    record_property("first_pid", first_pid)
    record_property("second_pid", second_pid)
    print(f"Persistencia HTTP: procesos {first_pid} -> {second_pid}; registro {saved!r}; "
          f"temas separados {first_topic.json()!r}, {second_topic.json()!r}")
