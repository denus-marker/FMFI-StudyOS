import os
import threading
import time
import urllib.request
import webbrowser

import uvicorn

from app.core.config import Settings


def main():
    settings = Settings()
    url = f"http://127.0.0.1:{settings.app_port}"
    print(f"FMFI StudyOS: {url}", flush=True)
    if os.environ.get("OPEN_BROWSER", "false").lower() == "true":

        def open_when_ready():
            for _ in range(100):
                try:
                    with urllib.request.urlopen(url + "/api/v1/health", timeout=0.3) as response:
                        if response.status == 200:
                            webbrowser.open(url)
                            return
                except OSError:
                    time.sleep(0.1)

        threading.Thread(target=open_when_ready, daemon=True).start()
    uvicorn.run("app.main:app", host=settings.app_host, port=settings.app_port)


if __name__ == "__main__":
    main()
