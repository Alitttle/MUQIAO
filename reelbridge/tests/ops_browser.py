"""Run the internal-console browser suite against an isolated copy of the built application."""

import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request


def main():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        os.environ["REEL_DATA"] = temp
        os.environ.pop("REEL_DATABASE_URL", None)
        from app.auth import password_hash
        from app.db import Org, ROOT, Session, User, engine
        from app.ops_init import configure
        from app.schema import upgrade

        upgrade()
        password = secrets.token_urlsafe(26)
        customer_password = secrets.token_urlsafe(26)
        with Session.begin() as db:
            configure(db, "operator-qa", password)
            org = Org(name="验收专用制作组")
            db.add(org)
            db.flush()
            db.add(
                User(
                    org=org.id,
                    role="Owner",
                    name="验收用户",
                    login="customer-qa",
                    password=password_hash(customer_password),
                )
            )
        engine.dispose()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        server = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--log-level",
                "warning",
                "--no-access-log",
            ],
            cwd=ROOT,
        )
        try:
            for _ in range(100):
                try:
                    with urllib.request.urlopen(url + "/api/v1/health", timeout=0.3):
                        break
                except OSError:
                    if server.poll() is not None:
                        raise RuntimeError("QA service exited")
                    time.sleep(0.15)
            else:
                raise RuntimeError("QA service did not start")
            env = {
                **os.environ,
                "REEL_BASE_URL": url,
                "OPS_QA_PASSWORD": password,
                "OPS_QA_CUSTOMER_PASSWORD": customer_password,
            }
            node = os.getenv("REEL_NODE") or shutil.which("node") or "node"
            subprocess.run(
                [node, "tests/ops-browser.mjs"], cwd=ROOT, env=env, check=True
            )
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
