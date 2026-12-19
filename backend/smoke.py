"""Integration check for a built frontend and the local demo. Run from project root."""
import http.cookiejar
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

base = "http://127.0.0.1:4310"
env = dict(os.environ, YB_DEMO="1")
manage = [sys.executable, "backend/manage.py"]
subprocess.run([*manage, "migrate", "--noinput"], env=env, check=True)
subprocess.run([*manage, "seed_demo"], env=env, check=True)
processes = []
try:
    processes.append(subprocess.Popen([*manage, "runserver", "127.0.0.1:8000", "--noreload"], env=env))
    processes.append(subprocess.Popen(["node", "frontend/node_modules/next/dist/bin/next", "start",
                                       "frontend", "-H", "127.0.0.1", "-p", "4310"]))
    client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    for attempt in range(30):
        if any(p.poll() is not None for p in processes):
            raise RuntimeError("Server failed to start")
        try:
            with client.open(base+"/api/workspace", timeout=5) as resp:
                data = json.load(resp)
            break
        except OSError:
            time.sleep(.5)
    else:
        raise RuntimeError("Workspace unavailable")
    assert data["demo"]
    request = urllib.request.Request(base+"/api/customers", json.dumps({
        "name": data["customers"][0]["name"]}).encode(), {
        "Content-Type": "application/json", "Origin": base, "X-CSRFToken": data["csrf"]})
    try:
        client.open(request)
        raise AssertionError("Duplicate customer accepted")
    except urllib.error.HTTPError as error:
        assert error.code == 409, error.code
    print("Next.js proxy, CSRF and duplicate validation OK")
    edge = Path(os.getenv("ProgramFiles(x86)", "")) / "Microsoft/Edge/Application/msedge.exe"
    if edge.exists():
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
            result = subprocess.run([str(edge), "--headless", "--disable-gpu", "--no-first-run",
                                     "--user-data-dir="+profile, "--virtual-time-budget=8000",
                                     "--dump-dom", base+"/#billing"], capture_output=True, timeout=40)
            assert b"INV-0001" in result.stdout and b"Demo workspace" in result.stdout, result.stdout[:200]
            print("Edge rendered billing rows", result.stdout.count(b"<tr>")-1)
finally:
    for child in processes:
        child.terminate()
        child.wait()
