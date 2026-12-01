"""설치한 프로그램을 임시 사용자 폴더에서 켜고 같은 HTTP 화면과 API를 검사한다."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import Request, urlopen


def wait_for(check, seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = check()
        if result:
            return result
        time.sleep(0.25)
    raise TimeoutError("설치본 검사 시간 초과")


@contextmanager
def launch(executable, home, data, env):
    run_file = data / "run.json"
    run_file.unlink(missing_ok=True)
    process = subprocess.Popen([str(executable), "--no-window"], cwd=home, env=env, stdout=subprocess.DEVNULL)
    try:
        def connection():
            if process.poll() is not None:
                raise RuntimeError(f"설치본이 먼저 끝났어요: {process.returncode}")
            try:
                info = json.loads(run_file.read_text(encoding="utf-8"))
            except (FileNotFoundError, json.JSONDecodeError):
                return None

            url = f"http://127.0.0.1:{info['port']}"

            def request(path, body=None, *, headers=None):
                if body is not None and not isinstance(body, bytes):
                    body = json.dumps(body).encode("utf-8")
                req = Request(url + path, data=body,
                              headers={"X-Token": info["token"], **(headers or {})})
                with urlopen(req, timeout=10) as response:
                    data = response.read()
                    return json.loads(data) if response.headers.get_content_type() == "application/json" else data

            try:
                return request if request("/api/ping") == {"ok": True} else None
            except (URLError, ConnectionError, TimeoutError):
                return None

        yield wait_for(connection, 45)
    finally:
        process.terminate()
        process.wait(timeout=15)


def transcribe(request, source):
    def ready():
        status = request("/api/state")
        for step in ("download", "engine"):
            if status[step]["state"] == "error":
                raise RuntimeError(status[step]["message"])
        return status["engine"]["state"] == "ready"

    wait_for(ready, 600)
    job = request("/api/transcribe", {**source, "glossary": "자동차부품-기본"})

    def finished():
        status = request(f"/api/jobs/{job['jobId']}")
        if status["state"] == "error":
            raise RuntimeError(status["error"])
        return status["result"] if status["state"] == "done" else None

    result = wait_for(finished, 300)
    note_path = f"/api/notes/{result['noteId']}"
    note = request(note_path)
    assert any(segment["words"] for segment in note["segments"])
    assert request(note_path + "/audio", headers={"Range": "bytes=0-3"}) == b"RIFF"
    assert b" --> " in request(note_path + "/export?fmt=srt")
    return note_path


def check_app(executable, version, run_transcription, model_dir):
    with tempfile.TemporaryDirectory(prefix="acha-smoke-") as root:
        home = Path(root)
        data = home / "AchaLocal"
        if sys.platform == "darwin":
            data = home / "Library" / "Application Support" / "AchaLocal"
        env = {
            **os.environ, "HOME": root, "LOCALAPPDATA": root, "HF_HOME": str(home / "hf"),
            "HF_HUB_OFFLINE": "0" if run_transcription and not model_dir else "1",
            "HF_HUB_DISABLE_TELEMETRY": "1",
        }
        glossary = quote("가짜-검증-단어장")
        with launch(executable, home, data, env) as request:
            assert '<title>아차(로컬)</title>' in request("/").decode()
            assert request("/web/app.js")
            state = request("/api/state")
            assert state["version"] == version
            assert Path(state["dataDir"]) == data
            assert state["settings"]["glossary"] == "자동차부품-기본"
            assert len(request("/api/glossaries")) == 3
            assert request("/api/glossary?name=" + quote("자동차부품-기본"))["entries"]
            assert "가짜-부품주문-전화" in state["samples"]
            imported = request(f"/api/glossary/import?name={glossary}", "테스트 부품\n가짜 차종\n".encode())
            assert imported["count"] == 2
            assert "테스트 부품" in request(f"/api/glossary/export?name={glossary}").decode("utf-8-sig")
            if not run_transcription:
                return
            request("/api/settings", {"model": str(model_dir) if model_dir else "small", "device": "cpu"})
            if not model_dir:
                request("/api/model/download", {"model": "small"})
            previous = transcribe(request, {"sample": "가짜-부품주문-전화"})

        env["HF_HUB_OFFLINE"] = "1"
        with launch(executable, home, data, env) as request:
            assert request(previous)["segments"]
            assert len(request(f"/api/glossary?name={glossary}")["entries"]) == 2
            audio = request(previous + "/audio")
            upload = request("/api/upload?name=" + quote("가짜 주문.wav"), audio)
            assert transcribe(request, {"uploadId": upload["uploadId"]}) != previous


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("executable", type=Path)
    parser.add_argument("version")
    parser.add_argument("--transcribe", action="store_true")
    parser.add_argument("--model-dir", type=Path)
    args = parser.parse_args()
    check_app(args.executable.resolve(), args.version, args.transcribe or args.model_dir,
              args.model_dir.resolve() if args.model_dir else None)
    print("Packaged app smoke test passed.")
