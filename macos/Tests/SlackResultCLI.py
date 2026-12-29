#!/usr/bin/env python3
"""Offline check: one approved result reaches its original Slack thread at most once."""
import base64
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

FAKE = r'''
import json, os, sys, time
args, body, env = sys.argv[1:], sys.stdin.read(), os.environ
with open(env["FAKE_LOG"], "a") as log:
    log.write(json.dumps([args, body]) + "\n")
def arrived():
    with open(env["FAKE_LOG"]) as log:
        return sum(line.startswith('[["bot", "chats"') for line in log)
if args[:2] == ["bot", "chats"]:
    stop = time.time() + 15
    while arrived() < int(env["FAKE_BARRIER"]):  # hold racers until both are verified
        if time.time() > stop: sys.exit(3)
        time.sleep(0.01)
    result = {"chats": [{"id": chat, "self": chat == env["FAKE_CALLER"], "closed": False}
                        for chat in env["FAKE_CHATS"].split(",")]}
elif args[:2] == ["slack", "post"]:
    time.sleep(float(env["FAKE_DELAY"]))
    if env["FAKE_MODE"] == "crash": sys.exit(1)  # delivered, but the receipt is lost
    queued = env["FAKE_MODE"] == "queued"
    result = {"queued": True} if queued else {"target": {"ref": env["FAKE_REPLY"]}}
else:
    sys.exit(2)
print(json.dumps({"ok": True, "result": result}))
'''

def digest(text):
    return base64.b64encode(hashlib.sha256(text.encode()).digest()).decode()

def expect(ok, label):
    if not ok:
        raise SystemExit("FAIL: " + label)

NOW = int(time.time())
CHAT, OTHER = str(uuid.uuid4()), str(uuid.uuid4())
REQUEST = ["job:42", "decision.1", "3"]
DM = "slack:T0SYNTH:D0SYNTH"
THREAD = f"{DM}:{NOW - 120}.000100"
ORIGIN = f"{THREAD}:{NOW - 60}.000200"
REPLY = f"{NOW - 30}.000300"
KEY = digest("|".join(REQUEST[:2]))
BINDING = digest("|".join([CHAT.lower(), *REQUEST, KEY, ORIGIN]))
BODY = "Synthetic outcome 7f3a: nightly export verified."
LOCAL = ["--environment", "local", "--json"]
CHATS = ["bot", "chats", *LOCAL]
POST = ["slack", "post", THREAD, "--text-file", "-", *LOCAL]

class Bot:
    def __init__(self, root, name):
        self.root, self.dir, self.log = root, root / name, root / (name + ".log")
        self.dir.mkdir(mode=0o700)
        self.log.touch()
        self.exe, self.routes = self.dir / "record", self.dir / "routes.json"
        shutil.copy(sys.argv[1], self.exe)
        self.exe.chmod(0o700)
        (self.dir / "enabled").write_text("v6")
        expect(self.run("link", *REQUEST[:2], ORIGIN).returncode == 0, name + ": link")
        expect(self.records() == [{"key": KEY, "reference": ORIGIN}], name + ": linked record")

    def records(self):
        return json.loads(self.routes.read_text())["records"]

    def arm(self):
        record, = self.records()
        record["result"] = {"binding": BINDING, "state": "requested"}
        self.routes.write_text(json.dumps({"records": [record]}))

    def run(self, *args, body="", caller=CHAT, mode="ok", barrier=1, delay=0):
        env = {"PATH": "/usr/bin:/bin", "HOME": str(self.root), "CFFIXED_USER_HOME": str(self.root),
               "ORCA_CLI_COMMAND": str(self.root / "orca"), "FAKE_LOG": str(self.log),
               "FAKE_CHATS": f"{OTHER},{CHAT}", "FAKE_CALLER": caller, "FAKE_MODE": mode,
               "FAKE_BARRIER": str(barrier), "FAKE_DELAY": str(delay),
               "FAKE_REPLY": f"{DM if mode == 'stray' else THREAD}:{REPLY}"}
        return subprocess.run([str(self.exe), *args], input=body, text=True,
                              capture_output=True, env=env, timeout=60)

    def result(self, **fake):
        return self.run("result", *REQUEST, body=BODY + "\n", **fake)

    def verify(self, label, done, said, state, posts):
        if said:
            ok = done.returncode == 0 and f"Result: {said}." in done.stdout
        else:
            ok = done.returncode == 1 and "Never resend" in done.stderr
        expect(ok, f"{label}: exit {done.returncode} {done.stdout}{done.stderr}")
        record, = self.records()
        expect(record.get("result", {}).get("state") == state, label + ": permit state")
        expect(all(BODY.encode() not in p.read_bytes() for p in self.dir.iterdir()),
               label + ": result body stored on disk")
        calls = [json.loads(line) for line in self.log.read_text().splitlines()]
        expect(all(call in ([CHATS, ""], [POST, BODY]) for call in calls),
               label + ": call outside the original thread")
        expect(sum(args == POST for args, _ in calls) == posts, label + ": post count")
        print("ok:", label)

expect(len(sys.argv) == 2, "usage: SlackResultCLI.py /path/to/record")
with tempfile.TemporaryDirectory(prefix="stillflow-result-") as tmp:
    base = Path(tmp).resolve()
    (base / "orca").write_text(f"#!{sys.executable} -I" + FAKE)
    (base / "orca").chmod(0o700)
    bot = Bot(base, "single")
    bot.verify("unarmed", bot.result(), None, None, 0)
    bot.arm()
    bot.verify("wrong caller", bot.result(caller=OTHER), None, "requested", 0)
    bot.verify("approved", bot.result(), "posted", "posted", 1)
    bot.verify("duplicate", bot.result(), None, "posted", 1)
    late = Bot(base, "late")
    binding = digest("|".join([CHAT.lower(), *REQUEST, KEY, "owner-dm"]))
    late.routes.write_text(json.dumps({"records": [], "awaiting": {
        KEY: {"binding": binding, "created": NOW * 1000}
    }}))
    expect(late.run("link", *REQUEST[:2], ORIGIN).returncode == 0, "late link")
    late.verify("late link from wrong chat", late.result(caller=OTHER), None, None, 0)
    late.verify("late link after acceptance", late.result(), "posted", "posted", 1)
    late.verify("late duplicate", late.result(), None, "posted", 1)
    for mode, state in (("crash", "uncertain"), ("stray", "uncertain"), ("queued", "queued")):
        bot = Bot(base, mode)
        bot.arm()
        bot.verify(mode, bot.result(mode=mode), state, state, 1)
        bot.verify(mode + " retry", bot.result(), None, state, 1)
    bot = Bot(base, "race")
    bot.arm()
    with ThreadPoolExecutor(2) as pool:
        pair = list(pool.map(lambda _: bot.result(barrier=2, delay=1), range(2)))
    won, lost = sorted(pair, key=lambda done: done.returncode)
    bot.verify("race winner", won, "posted", "posted", 1)
    bot.verify("race loser", lost, None, "posted", 1)
