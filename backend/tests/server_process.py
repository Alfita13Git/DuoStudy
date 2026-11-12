"""Real HTTP server for the two-process test, stopped gracefully through stdin."""

import json
from pathlib import Path
import socket
import sys
import threading

import uvicorn


def main():
    server = uvicorn.Server(uvicorn.Config("app.main:app", log_level="warning"))
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(128)
        Path(sys.argv[1]).write_text(json.dumps({"port": listener.getsockname()[1]}), encoding="utf-8")

        def stop_on_input():
            sys.stdin.readline()
            server.should_exit = True

        threading.Thread(target=stop_on_input, daemon=True).start()
        server.run(sockets=[listener])


if __name__ == "__main__":
    main()
