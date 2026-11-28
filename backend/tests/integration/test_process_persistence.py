from contextlib import contextmanager
from base64 import b64encode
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
                client.headers["Authorization"] = f"Bearer {environment['DUOSTUDY_MATERIAL_SESSION']}"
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
    answer_a = "  Solución A\r\n"
    answer_b = "\tSolución B\n  "
    material_bytes = b"%PDF-sintetico\r\n\x00\xff\n"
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
        first_exercises = f"{first_topics}/{first_topic.json()['id']}/ejercicios"
        second_exercises = f"{second_topics}/{second_topic.json()['id']}/ejercicios"
        first_input = {"titulo": "Determinantes", "enunciado": "  Calcula:\r\n\t|a|\n "}
        second_input = {"titulo": "Fechas", "enunciado": "  Ordena las épocas.\n\n"}
        first_response = client.post(first_exercises, json=first_input)
        second_response = client.post(second_exercises, json=second_input)
        assert first_response.status_code == second_response.status_code == 201
        first_saved_exercise = first_response.json()
        second_saved_exercise = second_response.json()
        assert first_saved_exercise["enunciado"] == first_input["enunciado"]
        assert second_saved_exercise["enunciado"] == second_input["enunciado"]
        exercise_url = f"{first_exercises}/{first_saved_exercise['id']}"
        answer_url = exercise_url + "/respuesta"
        timer_url = exercise_url + "/cronometro"
        assert client.get(answer_url).json() == {"borrador": None, "confirmada": None, "revision": 0}
        first_confirmation = client.put(
            f"{answer_url}/confirmada", json={"texto": answer_a, "revision": 0}
        )
        assert first_confirmation.status_code == 200
        assert first_confirmation.json() == {"borrador": None, "confirmada": answer_a, "revision": 1}
        recovered_draft = client.put(f"{answer_url}/borrador", json={"texto": answer_b, "revision": 1})
        assert recovered_draft.status_code == 200
        assert recovered_draft.json() == {"borrador": answer_b, "confirmada": answer_a, "revision": 2}
        initial_time = client.put(timer_url, json={"acumulado_ms": 2300, "revision": 0})
        assert initial_time.status_code == 200
        assert initial_time.json() == {"acumulado_ms": 2300, "revision": 1}
        progress_url = exercise_url + "/progreso"
        first_rating = client.put(f"{progress_url}/autoevaluacion", json={"dominio": "lo_domino"})
        assert first_rating.status_code == 200
        assert first_rating.json() == {
            "completado": False, "dominio": "lo_domino", "procedencia": "autoevaluacion",
        }
        completed = client.put(f"{progress_url}/completado")
        assert completed.status_code == 200
        assert completed.json() == {**first_rating.json(), "completado": True}
        material_url = exercise_url + "/material"
        material = client.post(material_url, json={
            "nombre": "Referencia técnica.pdf",
            "referencia": "Sección 2 · Ejemplo sintético",
            "contenido_base64": b64encode(material_bytes).decode("ascii"),
        })
        assert material.status_code == 201
        assert client.get(material_url).json() == material.json()
        download = client.get(material_url + "/archivo")
        assert download.status_code == 200
        assert download.content == material_bytes
        assert client.get(answer_url).json() == recovered_draft.json()
        assert client.get(timer_url).json() == initial_time.json()
        assert client.get(progress_url).json() == completed.json()

        paper_path = (
            f"/{second_subject['id']}/temas/{second_topic.json()['id']}"
            f"/ejercicios/{second_saved_exercise['id']}"
        )
        paper = client.put(f"{url}{paper_path}/progreso/completado")
        assert paper.status_code == 200
        assert paper.json() == {"completado": True, "dominio": None, "procedencia": None}
        assert client.get(f"{url}{paper_path}/respuesta").json() == {
            "borrador": None, "confirmada": None, "revision": 0,
        }

    # Context exit waits for the first process to finish before starting another.
    with running_server(tmp_path, "segundo", environment) as (client, url, second_pid):
        assert first_pid != second_pid
        response = client.get(url)
        assert response.status_code == 200
        assert response.json() == [saved, second_subject]
        assert client.get(f"{url}/{saved['id']}/temas").json() == [first_topic.json()]
        assert client.get(f"{url}/{second_subject['id']}/temas").json() == [second_topic.json()]
        # These paths must use the new process's port as well as the original IDs.
        for subject, topic, exercise in (
            (saved, first_topic.json(), first_saved_exercise),
            (second_subject, second_topic.json(), second_saved_exercise),
        ):
            collection = f"{url}/{subject['id']}/temas/{topic['id']}/ejercicios"
            assert client.get(collection).json() == [
                {"id": exercise["id"], "tema_id": topic["id"], "titulo": exercise["titulo"]}
            ]
            detail = client.get(f"{collection}/{exercise['id']}")
            assert detail.status_code == 200
            assert detail.json() == exercise
        exercise_path = f"/{saved['id']}/temas/{first_topic.json()['id']}/ejercicios/{first_saved_exercise['id']}"
        answer_path = exercise_path + "/respuesta"
        timer_path = exercise_path + "/cronometro"
        progress_path = exercise_path + "/progreso"
        material_path = exercise_path + "/material"
        assert client.get(url + material_path).json() == material.json()
        download = client.get(url + material_path + "/archivo")
        assert download.status_code == 200
        assert download.content == material_bytes
        assert client.get(f"{url}{paper_path}/material").json() is None
        assert client.get(url + progress_path).json() == completed.json()
        assert client.get(f"{url}{paper_path}/progreso").json() == paper.json()
        assert client.get(url + answer_path).json() == recovered_draft.json()
        assert client.get(url + timer_path).json() == initial_time.json()
        other_timer = (
            f"{url}/{second_subject['id']}/temas/{second_topic.json()['id']}"
            f"/ejercicios/{second_saved_exercise['id']}/cronometro"
        )
        assert client.get(other_timer).json() == {"acumulado_ms": 0, "revision": 0}
        final_time = client.put(url + timer_path, json={"acumulado_ms": 4700, "revision": 1})
        assert final_time.status_code == 200
        assert final_time.json() == {"acumulado_ms": 4700, "revision": 2}
        final_rating = client.put(
            url + progress_path + "/autoevaluacion", json={"dominio": "aun_no_lo_domino"},
        )
        assert final_rating.status_code == 200
        assert final_rating.json() == {
            "completado": True, "dominio": "aun_no_lo_domino", "procedencia": "autoevaluacion",
        }
        assert client.get(url + answer_path).json() == recovered_draft.json()
        assert client.get(url + timer_path).json() == final_time.json()
        final_confirmation = client.put(
            url + answer_path + "/confirmada", json={"texto": answer_b, "revision": 2}
        )
        assert final_confirmation.status_code == 200
        assert final_confirmation.json() == {"borrador": None, "confirmada": answer_b, "revision": 3}

    with running_server(tmp_path, "tercero", environment) as (client, url, third_pid):
        assert third_pid not in (first_pid, second_pid)
        assert client.get(url + answer_path).json() == final_confirmation.json()
        assert client.get(url + timer_path).json() == final_time.json()
        assert client.get(url + progress_path).json() == final_rating.json()
        assert client.get(f"{url}{paper_path}/progreso").json() == paper.json()

    with sqlite3.connect(path) as connection:
        assert connection.execute("SELECT id, nombre FROM usuarios").fetchall() == [(1, "Perfil local")]
        assert connection.execute("PRAGMA integrity_check").fetchone() == ("ok",)
    record_property("first_pid", first_pid)
    record_property("second_pid", second_pid)
    record_property("third_pid", third_pid)
    print(f"Persistencia HTTP: procesos {first_pid} -> {second_pid} -> {third_pid}; registro {saved!r}; "
          f"temas separados {first_topic.json()!r}, {second_topic.json()!r}; "
          "ejercicios separados con enunciados íntegros y respuesta A/borrador B, "
          "después respuesta B confirmada con cronómetro aislado de 2300 a 4700 ms; "
          "completado y autoevaluación conservados, con otro ejercicio completado sin respuesta ni valoración; "
          f"metadatos y {len(material_bytes)} bytes idénticos del adjunto tras reiniciar")
