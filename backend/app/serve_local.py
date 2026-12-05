"""Run the built frontend and API on a single authenticated loopback origin."""

import argparse
from os import environ
from pathlib import Path
import sys
from threading import Thread

import uvicorn

from app.main import create_app


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--stop-on-eof", action="store_true")
    parser.add_argument("--frontend-dir", type=Path, default=Path(__file__).resolve().parents[2] / "frontend" / "dist")
    args = parser.parse_args()
    certificate = environ.get("DUOSTUDY_TLS_CERT")
    private_key = environ.get("DUOSTUDY_TLS_KEY")
    frontend = args.frontend_dir.resolve()
    if not certificate or not private_key:
        parser.error("Configura DUOSTUDY_TLS_CERT y DUOSTUDY_TLS_KEY con la identidad HTTPS local.")
    if not Path(certificate).is_absolute() or not Path(private_key).is_absolute():
        parser.error("La identidad HTTPS requiere rutas absolutas.")
    if Path(private_key).resolve().is_relative_to(frontend):
        parser.error("La clave HTTPS no puede estar bajo el directorio publicado.")
    if not (frontend / "index.html").is_file():
        parser.error("Ejecuta npm --prefix frontend run build antes de iniciar DuoStudy.")

    server = uvicorn.Server(uvicorn.Config(
        create_app(frontend=frontend), host="127.0.0.1", port=args.port,
        ssl_certfile=certificate, ssl_keyfile=private_key, proxy_headers=False,
        access_log=False,
        # A pending TLS handshake must not outlive the managed restart deadline.
        timeout_graceful_shutdown=2 if args.stop_on_eof else None,
    ))

    if args.stop_on_eof:
        def stop() -> None:
            sys.stdin.read()
            server.should_exit = True

        Thread(target=stop, daemon=True).start()

    server.run()


if __name__ == "__main__":
    main()
