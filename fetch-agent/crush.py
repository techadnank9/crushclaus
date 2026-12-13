"""
Crush Claus specialist task for the ASI:One agent.

One sentence in ("I want to meet MKBHD"), one real job done:
the Crush Claus server looks the person up live, adds the wish to the shared
wish list, and returns where the fan stands. This module only calls that server
and formats the answer as a short card.
"""

from __future__ import annotations

import json
import os
import time
import urllib.request

AGENT_LABEL = "Crush Claus"


def _post(text: str, sender: str, timeout: float) -> dict:
    base = os.getenv("CRUSH_API_URL", "").rstrip("/")
    key = os.getenv("AGENT_KEY", "")
    if not base or not key:
        raise RuntimeError("CRUSH_API_URL and AGENT_KEY must be set")
    req = urllib.request.Request(
        f"{base}/agent/ask",
        data=json.dumps({"text": text, "sender": sender}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    req.add_unredirected_header("X-Agent-Key", key)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _fans(n: int) -> str:
    return f"{n} fan" if n == 1 else f"{n} fans"


def format_card(data: dict, latency_ms: int) -> str:
    app = os.getenv("CRUSH_APP_URL", os.getenv("CRUSH_API_URL", "")).rstrip("/")
    kind = data.get("kind")
    lines: list[str] = []

    if kind == "wish":
        name = data["name"]
        lines.append(f"### {AGENT_LABEL}: wish received")
        lines.append("")
        if data.get("duplicate"):
            lines.append(f"You already wished for **{name}**. You are fan #{data['position']} on that list.")
        else:
            lines.append(f"You are fan #{data['position']} wishing for **{name}**.")
        lines.append("")
        if data.get("followers"):
            handle = f" (@{data['handle']})" if data.get("handle") else ""
            lines.append(f"- {data['followers']} on {str(data.get('platform') or '').title()}{handle}, looked up live")
        lines.append(f"- {_fans(data['wishes'])} wishing for {name} so far")
        if data.get("joined"):
            slots = ", ".join(data.get("slots") or [])
            lines.append(f"- {name} said yes. Open slots: {slots}")
        else:
            lines.append(f"- {name} has not joined yet. Santa's elves find the official channel and draft the invite")
        for e in data.get("elves") or []:
            lines.append(f"- {e['agent']}: {e['text']}")
        lines.append("")
        lines.append("**Next:**")
        lines.append("1. Name another person to add a wish.")
        lines.append('2. Say "top" to see who fans wish for most.')
        if app:
            lines.append(f"3. Pick a call slot when they say yes: {app}")
    elif kind == "top":
        lines.append(f"### {AGENT_LABEL}: most wished right now")
        lines.append("")
        top = data.get("top") or []
        if top:
            for i, t in enumerate(top, start=1):
                lines.append(f"{i}. **{t['name']}**: {_fans(t['wishes'])}")
        else:
            lines.append("No wishes yet. Be the first: name someone you want to meet.")
        lines.append("")
        lines.append("**Next:** name a person to add your wish.")
    elif kind == "mine":
        lines.append(f"### {AGENT_LABEL}: your wishes")
        lines.append("")
        wishes = data.get("wishes") or []
        if wishes:
            for w in wishes:
                state = "said yes" if w.get("joined") else "not joined yet"
                lines.append(f"- **{w['name']}**: {state}, {_fans(w['wishes'])} wishing")
        else:
            lines.append("You have no wishes yet. Name someone you want to meet.")
    else:
        lines.append(f"### {AGENT_LABEL}: who do you want to meet?")
        lines.append("")
        lines.append("Name one famous person and I add your wish for a 3-minute video call with them.")
        lines.append("")
        lines.append('Try: "I want to meet Marques Brownlee"')
        top = data.get("top") or []
        if top:
            lines.append("")
            lines.append("Most wished right now: " + ", ".join(t["name"] for t in top[:3]))

    lines.append("")
    lines.append(f"`{AGENT_LABEL} | status: completed | {latency_ms} ms`")
    return "\n".join(lines)


def ask(text: str, sender: str, timeout: float = 12.0) -> str:
    started = time.perf_counter()
    data = _post(text, sender, timeout)
    return format_card(data, int((time.perf_counter() - started) * 1000))
