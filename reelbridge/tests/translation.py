"""Independent conversion, save, legacy dubbing and permission regression suite."""

import uuid
from pathlib import Path

import sys

# Embedded Python does not add the script directory to its search path.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from isolated_runtime import ROOT, temp
from fastapi.testclient import TestClient
from app.main import app
from app.db import Session, Take, engine
from app.schema import upgrade
from app.worker import claim, run_one
from app.ops_models import OpsSwitch
from app import media

upgrade()
headers = {"X-Reel-Request": "studio"}
client = TestClient(app, headers=headers)
peer = TestClient(app, headers=headers)
prefix = "/api/v1"


def call(path, body=None, expected=200, method=None, owner=client, **kwargs):
    response = owner.request(
        method or ("GET" if body is None else "POST"), prefix + path, json=body, **kwargs
    )
    assert response.status_code == expected, (path, response.status_code, response.text[:180], expected)
    return response


def snapshot():
    return call("/workspace").json()


def info(loc):
    return call("/localizations/" + loc).json()


def submit(loc, req, expected=202):
    return call("/localizations/" + loc + "/jobs", req, expected).json()


def revision(loc, base, cues):
    return call("/localizations/" + loc + "/revisions", {"base": base, "segments": cues}, 201).json()["id"]


def run(job):
    work = claim()
    assert work and work[0] == job
    run_one(*work)
    return next(j for j in snapshot()["jobs"] if j["id"] == job)


def command(kind, **extra):
    return {"key": uuid.uuid4().hex, "kind": kind, **extra}


def check(name):
    print("PASS", name, flush=True)


try:
    from app import terminology, providers
    glossary = "ja-JP | Lin = リン\n* | LIN = Lin\nes-MX | lin = Lina"
    assert terminology.for_market(glossary, "ja-JP") == {"Lin": "リン"}
    assert terminology.for_market(glossary, "pt-BR") == {"LIN": "Lin"}
    assert providers.glossary_translate("en", "ja", ["Lin!", "LIN"], glossary, "ja-JP") == ["リン!", "リン"]
    check("地区译法优先于全局译法，不依赖行序或专名大小写")
    file_path = "/subtitles/translate"
    preview_path = "/subtitles/audition"
    source = dict(
        key="s1", start=510, end=4300, source="Gracias por tu ayuda.", speaker="Nora", lang="en", target="old"
    )
    body = dict(source="es", target="ja-JP", segments=[source], translation_mode="fast")
    clip = dict(text="ここは駅です。電車は明日出発します。", target="ja-JP")
    call(file_path, body, 401)
    call("/session/start", {})
    call("/session/start", {}, owner=peer)
    w = snapshot()
    ep = next(e for e in w["episodes"] if e["number"] == 1)
    tracks = {loc["locale"]: loc for loc in w["localizations"] if loc["episode"] == ep["id"]}
    es, ja = tracks["es-MX"], tracks["ja-JP"]
    current_cast = call("/settings").json()["cast"]
    if current_cast:
        import io
        import os
        import wave
        from unittest.mock import patch
        from app import cast

        examples = {
            "ja-JP": "駅の時計がまだ動いてる。", "en-US": "The station clock is still running.",
            "es-MX": "El reloj de la estación todavía funciona.", "pt-BR": "O relógio da estação ainda funciona.",
        }
        for locale in current_cast:
            voices = []
            for preset in ("A", "B"):
                data = call(preview_path, {"text": examples[locale], "target": locale, "voice": preset})
                assert data.headers["content-language"] == locale
                with wave.open(io.BytesIO(data.content)) as audio:
                    assert audio.getframerate() == 24_000 and audio.getnframes() > 12_000
                voices.append(data.content)
            assert voices[0] != voices[1]
            a, b = cast.VOICES[locale]
            assert a != b and (cast._styles(a) != cast._styles(b)).any()
        with patch.dict(os.environ, {"REEL_PIPER_JA_JP_A": "custom.onnx"}):
            assert not providers.use_cast("ja-JP", "A")
        long_line = "a" * 620 + ". final words"
        assert "".join(cast._parts(long_line)).replace(" ", "") == long_line.replace(" ", "")
        check("按地区试听两套独立声线，保留自定义模型优先级与长台词末尾")
    base = info(es["id"])["revision"]
    jp = info(ja["id"])["revision"]
    call(file_path, {**body, "project": ep["project"]}, expected=404, owner=peer)
    providers.validate_translation([{"target":"電車が来る。"},{"target":"Lin Xia"},{"target":"2026"}],"ja-JP")
    for wrong in ("Thank you!", "Good morning.", "Gracias!", "안녕"):
        try:
            providers.validate_translation([{"target":"電車が来る。"},{"target":wrong}],"ja-JP")
        except Exception as exc:
            assert "第 2 段" in str(exc), exc
        else:
            raise AssertionError(wrong)
    check("单段译法建议隔离项目资料，日文中混入常用外语短句仍可定位，拉丁人名和数字保留")
    out = call(file_path, body).json()
    row = out["segments"][0]
    assert (row["start"], row["end"], row["speaker"], row["lang"], row["source"]) == (
        510,
        4300,
        "Nora",
        "es",
        source["source"],
    )
    assert row["target"] != "old" and any("\u3040" <= c <= "\u9fff" for c in row["target"])
    assert snapshot()["jobs"] == w["jobs"]
    for bad in [
        {"target": "es-MX"},
        {"segments": []},
        {"segments": [dict(source, end=1)]},
        {"segments": [dict(source, source="x" * 980, key=f"k{i}") for i in range(26)]},
    ]:
        call(file_path, {**body, **bad}, 422)
    call(preview_path, dict(clip, text="This is still English."), 422)
    for target, text in [
        ("ja-JP", clip["text"]),
        ("es-MX", "Gracias por tu ayuda."),
        ("pt-BR", "Muito obrigado pela sua ajuda."),
        ("en-US", "Thank you for your help."),
    ]:
        wav = call(preview_path, dict(text=text, target=target))
        assert wav.headers["content-language"] == target and "no-store" in wav.headers["cache-control"]
        assert wav.content[:4] == b"RIFF" and len(wav.content) > 10000
    assert info(ja["id"])["takes"] == []
    check("文件翻译保留毫秒、角色和原文，四语临时试听返回音频，未写入项目或正式录音")
    video_path = "/localizations/" + ja["id"] + "/dub-preview"
    draft = {"segments": [dict(jp["segments"][0], target="電車は明日出発します。"), *jp["segments"][1:]]}
    call(video_path, draft, 404, owner=peer)
    call(video_path, {"segments": [dict(source, target="It is still in English.")]}, 422)
    call(video_path, {"segments": [dict(row, start=10, end=99000)]}, 422)
    call(video_path, {"segments": [row, row]}, 422)
    call(video_path, {"segments": [row] * 121}, 422)
    movie = call(video_path, draft)
    assert movie.headers["content-language"] == "ja-JP" and "no-store" in movie.headers["cache-control"]
    assert movie.headers["content-type"] == "video/mp4"
    tmp = Path(temp.name) / "preview.mp4"
    tmp.write_bytes(movie.content)
    preview = media.probe(tmp)
    assert preview["duration"] == ep["meta"]["duration"] == 36_000 and preview["audio_languages"] == ["jpn"]
    assert info(ja["id"])["takes"] == [] and info(ja["id"])["revision"] == jp
    assert snapshot()["media"] == w["media"] and snapshot()["jobs"] == w["jobs"]
    check("当前译稿生成带日语音轨的临时试配，跨组织、英文、错误时间码和超限均拦截，未改字幕和正式成片")
    for provider, endpoint, request in [
        ("tts", preview_path, clip),
        ("translate", file_path, body),
        ("tts", video_path, draft),
        ("render", video_path, draft),
    ]:
        with Session.begin() as db:
            db.merge(OpsSwitch(key="provider:" + provider, enabled=False))
        call(endpoint, request, 409)
        with Session.begin() as db:
            db.get(OpsSwitch, "provider:" + provider).enabled = True
    call(file_path, {**body, "translation_mode": "unknown"}, 422)
    check("非法文件、同语种、超限、停用服务及英文伪装日语均被拦截")
    target_path = "/episodes/" + ep["id"] + "/translate/ja-JP"
    payload = command("translate", base=jp["id"], from_revision=base["id"], translation_mode="fast")
    call(target_path, payload, 404, owner=peer)
    call(target_path, {**payload, "base": None}, 409)
    call(target_path, {**payload, "from_revision": jp["id"]}, 422)
    other = next(loc for loc in w["localizations"] if loc["episode"] != ep["id"] and loc["latest"])
    call(target_path, {**payload, "from_revision": other["latest"]}, 422)
    submit(ja["id"], {**payload, "kind": "tts"}, 422)
    job = call(target_path, payload, 202).json()["id"]
    assert call(target_path, payload, 202).json()["id"] == job
    call(target_path, {**payload, "speed": 1.2}, 409)
    call("/jobs/" + job + "/cancel", {})
    assert claim() is None
    check("跨组织、跨剧集、同版本、过期基线和冲突编号拒绝，重复提交只建一个任务，取消后不执行")
    job = call(target_path, {**payload, "key": uuid.uuid4().hex}, 202).json()["id"]
    changed = revision(ja["id"], jp["id"], [{**source, "target": "こんばんは。"}])
    assert run(job)["state"] == "failed" and info(ja["id"])["revision"]["id"] == changed
    check("排队期间有人改稿，新稿不会被翻译任务覆盖")
    new_es = revision(es["id"], base["id"], [{**source, "target": "El tren sale mañana."}])
    payload = command("translate", base=changed, from_revision=new_es, translation_mode="fast")
    job = call(target_path, payload, 202).json()["id"]
    latest_es = revision(es["id"], new_es, [{**source, "target": ""}])
    call(target_path, {**payload, "from_revision": latest_es, "key": uuid.uuid4().hex}, 422)
    assert run(job)["state"] == "succeeded"
    new_jp = info(ja["id"])["revision"]
    assert (
        new_jp["segments"][0]["source"] == "El tren sale mañana."
        and "明日" in new_jp["segments"][0]["target"]
    )
    assert call(target_path, payload, 202).json()["id"] == job
    assert "El tren" in call("/revisions/" + new_jp["id"] + "/export?track=source").text
    assert "明日" in call("/revisions/" + new_jp["id"] + "/export?format=vtt").text
    check("提交时锁定西语稿，来源后续改动不影响译文，原文与日文分轨导出")
    badid = new_jp["id"]
    for text in ["", "The train leaves tomorrow."]:
        badid = revision(ja["id"], badid, [{**source, "target": text}])
        call("/revisions/" + badid + "/export", expected=422)
        call("/revisions/" + badid + "/approve", {}, 422 if text else 409)
        assert "Gracias" in call("/revisions/" + badid + "/export?track=source").text
    check("日语空稿与全英文稿不可导出成译文或审批，原文仍可取回")
    rid = new_jp["id"]
    call("/revisions/" + rid + "/approve", {})
    assert run(submit(ja["id"], command("tts", base=rid))["id"])["state"] == "succeeded"
    take = call("/localizations/" + ja["id"] + "?revision=" + rid).json()["takes"][0]
    assert take["voice"].startswith(("Open JTalk / ", "Piper / ", "Kokoro / "))
    assert "ja-JP" in take["voice"]
    old_asset = call("/assets/" + take["asset"]).content
    with Session.begin() as db:
        db.get(Take, take["id"]).voice = "eSpeak NG / ja-JP / A"
    detail = call("/localizations/" + ja["id"] + "?revision=" + rid).json()
    assert not detail["takes"] and detail["repair_cues"] == ["s1"]
    call("/takes/" + take["id"] + "/approve", {}, 422)
    submit(ja["id"], command("render", base=rid, takes={"s1": take["id"]}), 422)
    assert (
        run(submit(ja["id"], command("tts", base=rid, cues=detail["repair_cues"]))["id"])["state"]
        == "succeeded"
    )
    detail = call("/localizations/" + ja["id"] + "?revision=" + rid).json()
    assert not detail["repair_cues"] and len(detail["takes"]) == 1 and not detail["takes"][0]["approved"]
    assert call("/assets/" + take["asset"]).content == old_asset
    check("旧版日语模拟录音不能审批与合成，新声线重录仅替换待审核选项，旧资产逐字节保留")
    project = call("/projects", {"name": "保存验证", "locales": ["es-MX"]}, 201).json()["id"]
    for n in [1, 2]:
        f = ROOT / "samples" / f"ep{n}.mp4"
        response = call(
            "/projects/" + project + "/episodes",
            expected=202,
            method="POST",
            files={"file": (f.name, f.read_bytes(), "video/mp4")},
            data={"rights": "true"},
        ).json()
        if n == 1:
            eid = response["episode"]
        assert run(response["job"])["state"] == "succeeded"
    url = "/episodes/" + eid + "/subtitles/ja-JP"
    saved = dict(original_language="en", source="es", segments=out["segments"], base=None)
    call(url, saved, 404, owner=peer)
    call(url, {**saved, "segments": [dict(row, end=91000)]}, 422)
    assert not any(loc["episode"] == eid and loc["locale"] == "ja-JP" for loc in snapshot()["localizations"])
    assert next(e for e in snapshot()["episodes"] if e["id"] == eid)["source"] == ""
    created = call(url, saved, 201).json()
    assert created["number"] == 1 and info(created["loc"])["revision"]["segments"] == out["segments"]
    call(url, saved, 409)
    assert sum(loc["locale"] == "ja-JP" for loc in snapshot()["localizations"]) == 5
    call(url, dict(saved, original_language="zh", base=created["id"]), 409)
    assert info(created["loc"])["revision"]["id"] == created["id"]
    check("保存快译时为全项目补齐市场，仅本集生成新稿，校验失败同时回滚语言与市场")
    call("/members", dict(login="readonly-test", name="观察员", role="Viewer", password="isolated-qa-only"))
    call("/session/login", dict(login="readonly-test", password="isolated-qa-only"), owner=peer)
    for path, request in [
        (target_path, payload),
        (preview_path, clip),
        (file_path, body),
        (url, saved),
        (video_path, draft),
    ]:
        call(path, request, 403, owner=peer)
    check("只读成员无法生成新版本、处理字幕文件或调用语音模型")
finally:
    client.close()
    peer.close()
    engine.dispose()
    temp.cleanup()
