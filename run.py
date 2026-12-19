"""Run both local services. Ctrl+C stops both."""
import os
import socket
import subprocess
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parent
os.chdir(root)
for port in (4310, 8000):
    with socket.socket() as probe:
        if probe.connect_ex(("127.0.0.1", port)) == 0:
            sys.exit(f"Port {port} is busy. Stop the previous workspace before starting another.")
demo = "--demo" in sys.argv
os.environ["YB_DEMO"] = "1" if demo else "0"
manage = [sys.executable, "backend/manage.py"]
next_bin = "frontend/node_modules/next/dist/bin/next"
subprocess.run([*manage, "migrate", "--noinput"], check=True)
if demo:
    subprocess.run([*manage, "seed_demo"], check=True)
if not Path("frontend/.next/BUILD_ID").exists():
    subprocess.run(["node", next_bin, "build", "frontend", "--webpack"], check=True)

children = []
try:
    children.append(subprocess.Popen([*manage, "runserver", "127.0.0.1:8000", "--noreload"]))
    children.append(subprocess.Popen(["node", next_bin, "start", "frontend", "-H", "127.0.0.1", "-p", "4310"]))
    print("Demo" if demo else "Neon", "workspace at http://127.0.0.1:4310", flush=True)
    while all(p.poll() is None for p in children):
        time.sleep(0.4)
    sys.exit("One service stopped. Check ports 8000 and 4310.")
except KeyboardInterrupt:
    pass
finally:
    for process in children:
        if process.poll() is None:
            process.terminate()
        process.wait()
