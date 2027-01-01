"""Atomically copy a finished, non-private artifact to its delivery directory."""

import shutil
import uuid
from pathlib import Path


def publish_file(source: Path, destination: Path):
    """Have Windows inherit access from the destination, not a private TemporaryDirectory.

    A rename across directories on the same NTFS volume keeps the old ACL. Creating the
    staging file beside its destination also makes the last replace atomic across volumes.
    """
    stage = destination.with_name(f".publish-{uuid.uuid4().hex}.tmp")
    try:
        with source.open("rb") as src, stage.open("xb") as dst:
            shutil.copyfileobj(src, dst, length=1024 * 1024)
        if source.stat().st_size != stage.stat().st_size:
            raise OSError(f"Incomplete artifact: {source.name}")
        stage.replace(destination)
    finally:
        stage.unlink(missing_ok=True)
