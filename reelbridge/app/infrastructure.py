"""Optional Redis wakeups and a private MinIO backing store for local media."""

import hashlib
import os
import logging
import tempfile
from functools import lru_cache
from pathlib import Path

from sqlalchemy import event
from sqlalchemy.orm import Session


class ObjectStoreError(RuntimeError):
    pass


@lru_cache
def signals():
    url = os.getenv("REEL_REDIS_URL")
    if url:
        import redis

        return redis.Redis.from_url(url, socket_connect_timeout=0.4, socket_timeout=2)
    return None


@event.listens_for(Session, "after_commit")
def notify_worker(session):
    if not session.info.pop("jobs_submitted", False):
        return
    client = signals()
    if client is not None:
        from redis import RedisError

        try:
            with client.pipeline() as tx:
                tx.lpush("reelbridge:jobs", "1").ltrim("reelbridge:jobs", 0, 63).execute()
        except RedisError:
            pass  # The committed SQL job remains eligible on the next poll.


def wait_for_job(stop):
    client = signals()
    if client is not None:
        from redis import RedisError

        try:
            client.blpop("reelbridge:jobs", timeout=1)
            return
        except RedisError:
            pass
    stop.wait(0.55)


@lru_cache
def objects():
    endpoint = os.getenv("REEL_S3_ENDPOINT")
    if not endpoint:
        return None
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name="us-east-1",
        aws_access_key_id=os.environ["REEL_S3_ACCESS_KEY"],
        aws_secret_access_key=os.environ["REEL_S3_SECRET_KEY"],
        config=Config(
            connect_timeout=3,
            read_timeout=30,
            retries={"max_attempts": 2},
            s3={"addressing_style": "path"},
        ),
    )


def bucket():
    return os.getenv("REEL_S3_BUCKET", "reelbridge-media")


def prepare_store():
    client = objects()
    if client is None:
        return
    from botocore.exceptions import ClientError

    try:
        client.head_bucket(Bucket=bucket())
    except ClientError as exc:
        if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 404:
            raise
        client.create_bucket(Bucket=bucket())


def back_up(asset, path):
    client = objects()
    if client is not None:
        from boto3.exceptions import S3UploadFailedError
        from botocore.exceptions import BotoCoreError, ClientError

        key = f"{asset.org}/{asset.key}"
        try:
            client.upload_file(
                str(path),
                bucket(),
                key,
                ExtraArgs={"ContentType": asset.mime, "Metadata": {"sha256": asset.digest}},
            )
        except (OSError, BotoCoreError, ClientError, S3UploadFailedError) as exc:
            raise ObjectStoreError("对象存储写入失败，请检查连接后重试。") from exc
        return key


def discard_copy(key):
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        objects().delete_object(Bucket=bucket(), Key=key)
    except (BotoCoreError, ClientError):
        logging.getLogger(__name__).warning("Could not remove uncommitted media object %s", key)


def restore(asset, dest):
    client = objects()
    if client is None:
        return
    dest.parent.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as f:
        temp = Path(f.name)
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        client.download_file(bucket(), f"{asset.org}/{asset.key}", str(temp))
        with temp.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != asset.digest:
                raise ValueError("对象存储中的文件未通过 SHA-256 校验。")
        os.replace(temp, dest)
    except (BotoCoreError, ClientError) as exc:
        raise ObjectStoreError("对象存储读取失败，请检查连接后重试。") from exc
    finally:
        temp.unlink(missing_ok=True)
