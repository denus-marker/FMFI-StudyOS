"""Run both dev processes, stop both groups on Ctrl-C or if either process fails."""

import os
import signal
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.core.config import Settings  # noqa: E402


def main():
    settings = Settings()
    env = {**os.environ, "VITE_API_TARGET": f"http://127.0.0.1:{settings.app_port}"}
    processes = []
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        processes.append(
            subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "app.main:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    str(settings.app_port),
                    "--reload",
                ],
                cwd=ROOT / "backend",
                env=env,
                start_new_session=True,
            )
        )
        processes.append(
            subprocess.Popen(
                ["npm", "run", "dev"],
                cwd=ROOT / "frontend",
                env=env,
                start_new_session=True,
            )
        )
        while all(p.poll() is None for p in processes):
            time.sleep(0.2)
        return next(p.returncode for p in processes if p.returncode is not None)
    except KeyboardInterrupt:
        return 0
    finally:
        for process in processes:
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        for process in processes:
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()


if __name__ == "__main__":
    sys.exit(main())
