"""One durable queue consumer; expensive steps run in bounded child processes."""

import subprocess
import sys
import tempfile
import time
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import func, select, update

from . import infrastructure, media, providers
from .db import (
    Asset,
    DATA,
    Episode,
    Job,
    Localization,
    Media,
    Org,
    Project,
    Revision,
    Session,
    Take,
    log,
    now,
    uid,
)
from .workflow import new_revision
from .ops_models import OpsSwitch

TIMEOUT = 570


def claim():
    with Session.begin() as db:
        stale = (Job.state == "running", Job.started < now() - TIMEOUT - 30)
        expired = db.execute(
            update(Job)
            .where(*stale, Job.attempts >= 3)
            .values(state="failed", error="任务多次中断，请检查素材后重新提交。", finished=now())
            .returning(Job.kind, Job.episode)
        ).all()
        for kind, episode in expired:
            if kind == "inspect":
                db.get(Episode, episode).state = "failed"
        db.execute(
            update(Job).where(*stale, Job.attempts < 3).values(state="queued", attempt_token=None)
        )
        candidate = (
            select(Job.id)
            .where(
                Job.state == "queued",
                select(Org.id).where(Org.id == Job.org, Org.active.is_(True)).exists(),
                ~select(OpsSwitch.key).where(
                    OpsSwitch.key == "provider:" + Job.kind, OpsSwitch.enabled.is_(False)
                ).exists(),
            )
            .order_by(Job.created, Job.id)
            .limit(1)
            .scalar_subquery()
        )
        token = uid()
        ident = db.scalar(
            update(Job)
            .where(Job.id == candidate, Job.state == "queued")
            .values(
                state="running",
                attempts=Job.attempts + 1,
                started=now(),
                finished=None,
                error="",
                attempt_token=token,
            )
            .returning(Job.id)
        )
        return (ident, token) if ident else None


def fail(ident, token, message):
    with Session.begin() as db:
        j = db.get(Job, ident)
        if j is None:
            return
        changed = db.execute(
            update(Job)
            .where(Job.id == ident, Job.attempt_token == token, Job.state == "running")
            .values(
                state="failed",
                error=message[:500],
                finished=now(),
                elapsed=max(0, now() - (j.started or now())),
            )
        ).rowcount
        if changed:
            if j.kind == "inspect":
                db.get(Episode, j.episode).state = "failed"
            log(db, j.org, j.actor, "任务失败", j.id, message[:500])


def perform(ident, token):
    clock = time.monotonic()
    with tempfile.TemporaryDirectory(dir=DATA) as tmp, Session.begin() as db:
        work = Path(tmp)
        j = db.get(Job, ident)
        if not j or j.state != "running" or j.attempt_token != token:
            return
        ep = db.get(Episode, j.episode)
        p = db.get(Project, ep.project)
        loc = db.get(Localization, j.loc) if j.loc else None
        original = db.get(Asset, ep.original)
        src = media.asset_path(original)
        spec = j.payload
        if p.archived:
            raise media.StudioError("项目已归档，请恢复后重试。")

        def guard():
            held = db.execute(
                update(Job)
                .where(Job.id == ident, Job.attempt_token == token, Job.state == "running")
                .values(attempt_token=token)
            ).rowcount
            if not held:
                raise media.StudioError("任务已取消或执行权已转移。")
            if db.get(Project, ep.project, populate_existing=True).archived:
                raise media.StudioError("项目已归档，制作结果未提交。")

        if j.kind == "inspect":
            info = media.probe(src)
            out = work / "poster.jpg"
            media.poster(src, out)
            guard()
            ep.poster = media.store_file(db, ep.org, p.id, out, "poster.jpg", "poster", "image/jpeg").id
            original.meta, ep.state = info, "ready"
            result, provider = {"metadata": info}, "FFprobe / FFmpeg"
        elif j.kind == "asr":
            cues, detection = providers.transcribe(src, original.meta["duration"])
            guard()
            ep.transcript, ep.detection = cues, detection
            result, provider = (
                {"segments": len(cues), "language": detection["language"]},
                detection["provider"],
            )
        elif j.kind == "translate":
            cues, provider = providers.translate(
                spec["segments"], spec["source"], loc.locale, spec["context"], spec["glossary"],
                spec.get("request", {}).get("translation_mode", "auto"),
            )
            guard()
            if db.get(Episode, ep.id, populate_existing=True).source != spec["source"]:
                raise media.StudioError("源语言已修改，请按最新语言重新提交翻译。")
            origin = " · ".join(filter(None, [spec.get("translation_origin"), provider]))
            rev = new_revision(db, loc, ep, cues, spec["base"], j.actor, origin[:80])
            result = {"revision": rev.id, "version": rev.number, "segments": len(cues)}
        elif j.kind == "tts":
            rev = db.get(Revision, spec["revision"])
            generated = []
            for cue in rev.segments:
                key = cue["key"]
                if key in spec["cues"]:
                    path = work / f"{key}.wav"
                    provider = providers.synthesize(
                        cue["target"], loc.locale, spec["voices"][key], path, spec.get("speed", 1.0)
                    )
                    generated.append((key, path, provider, media.probe(path, "audio")))
            guard()
            for key, path, provider, meta in generated:
                a = media.store_file(db, ep.org, p.id, path, path.name, "voice", "audio/wav", meta)
                db.add(
                    Take(
                        org=ep.org,
                        revision=rev.id,
                        cue=key,
                        asset=a.id,
                        mode="synthetic",
                        voice=provider,
                    )
                )
            result = {
                "segments": len(generated),
                "characters": sum(len(c["target"]) for c in rev.segments if c["key"] in spec["cues"]),
            }
        elif j.kind == "render":
            rev = db.get(Revision, spec["revision"])
            from .workflow import obsolete_japanese_take
            providers.validate_translation(rev.segments, loc.locale)
            if any(obsolete_japanese_take(db.get(Take, tid)) for tid in spec["takes"].values()):
                raise media.StudioError("检测到旧版日语录音，请重新配音后再合成。")
            clips = [
                media.asset_path(db.get(Asset, db.get(Take, spec["takes"][c["key"]]).asset))
                for c in rev.segments
            ]
            bg = media.asset_path(db.get(Asset, spec["background"])) if spec["background"] else None
            dest = work / "master.mp4"
            quality = spec.get("quality", "standard")
            qc = media.compose(src, original.meta, rev.segments, clips, bg, dest, work, quality, locale=loc.locale)
            guard()
            num = (db.scalar(select(func.max(Media.number)).where(Media.loc == loc.id)) or 0) + 1
            asset = media.store_file(
                db,
                ep.org,
                p.id,
                dest,
                f"EP{ep.number:02}-{loc.locale}-V{num}.mp4",
                "master",
                "video/mp4",
                qc,
            )
            version = Media(
                org=ep.org,
                loc=loc.id,
                job=j.id,
                revision=rev.id,
                asset=asset.id,
                number=num,
                manifest={
                    "original": ep.original,
                    "source_sha256": original.digest,
                    "subtitle_version": rev.number,
                    "takes": spec["takes"],
                    "background": spec["background"],
                    "quality": quality,
                    "qc": qc,
                },
            )
            db.add(version)
            db.flush()
            result, provider = (
                {"media": version.id, "version": num, "duration": qc["duration"]},
                "FFmpeg / libx264",
            )
        else:
            raise media.StudioError("未知任务类型。")
        j.state, j.finished, j.elapsed = "succeeded", now(), round(time.monotonic() - clock, 3)
        usage = {"elapsed_seconds": j.elapsed, "local_api_fee_usd": 0}
        if j.kind in {"inspect", "asr", "render"}:
            usage["media_seconds"] = (
                result.get("duration") or (original.meta or {}).get("duration") or 0
            ) / 1000
        if j.kind == "translate":
            usage["input_characters"] = sum(len(c["source"]) for c in spec["segments"])
        elif j.kind == "tts":
            usage["input_characters"] = result["characters"]
        j.result, j.provider = {**result, "usage": usage}, provider
        log(db, ep.org, j.actor, "任务完成", j.id, provider)


def run_one(ident, token):
    try:
        perform(ident, token)
    except HTTPException as exc:
        fail(ident, token, str(exc.detail))
    except (media.StudioError, infrastructure.ObjectStoreError) as exc:
        fail(ident, token, str(exc))
    except (ImportError, FileNotFoundError):
        fail(ident, token, "本地模型文件或依赖缺失，请检查服务设置并重试。")
    except Exception as exc:
        fail(ident, token, f"制作中断（{type(exc).__name__}），请检查本机媒体或模型文件后重试。")


def serve(stop):
    while not stop.is_set():
        work = claim()
        if work is None:
            infrastructure.wait_for_job(stop)
            continue
        try:
            result = subprocess.run(
                [sys.executable, "-m", "app.worker", *work],
                timeout=TIMEOUT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if result.returncode:
                fail(*work, f"工作进程退出（{result.returncode}），请检查模型和内存后重试。")
        except subprocess.TimeoutExpired:
            fail(*work, "任务超时，请减少片段数量或降低输入视频分辨率。")


if __name__ == "__main__":
    run_one(*sys.argv[1:3])
