"""Initialize an isolated data directory before an executable test imports app.db."""

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
temp = tempfile.TemporaryDirectory(prefix="muqiao-" + Path(sys.argv[0]).stem + "-")
os.environ["REEL_DATA"] = temp.name
for key in (
    "REEL_DATABASE_URL",
    "REEL_OLLAMA_MODEL",
    "REEL_REDIS_URL",
    "REEL_S3_ENDPOINT",
    "REEL_ACCOUNT_ORIGIN",
    "REEL_TEST_TICKET",
):
    os.environ.pop(key, None)
