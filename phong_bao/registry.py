"""Declarative capability registry and safe provider selection."""

from __future__ import annotations

import tomllib
import re
from datetime import datetime
from pathlib import Path

CAPABILITIES = {"tim-kiem", "doc-bai", "bien-tap", "kiem-chung", "tao-anh", "dung-video", "giong-doc"}
KINDS = {"local-command": 0, "subscription-boat": 1, "mcp-plugin": 1, "paid-api": 2}
COSTS = {"free", "subscription", "paid"}
DEFAULT_REGISTRY = Path(__file__).resolve().parents[1] / "phong-bao" / "cong-cu"


def load_registry(directory=DEFAULT_REGISTRY):
    tools = []
    for path in sorted(Path(directory).glob("*.toml")):
        with path.open("rb") as handle:
            tool = tomllib.load(handle)
        required = {"id", "capabilities", "kind", "cost_class", "priority", "monthly_cap_usd", "detect"}
        if required - tool.keys() or tool["kind"] not in KINDS or tool["cost_class"] not in COSTS:
            raise ValueError(f"invalid tool profile: {path.name}")
        if not isinstance(tool["capabilities"], list) or not tool["capabilities"] or set(tool["capabilities"]) - CAPABILITIES:
            raise ValueError(f"invalid capabilities: {path.name}")
        if not isinstance(tool["priority"], int) or not isinstance(tool["monthly_cap_usd"], (int, float)) or tool["monthly_cap_usd"] < 0:
            raise ValueError(f"invalid cost settings: {path.name}")
        desk_priority = tool.get("desk_priority", {})
        if not isinstance(desk_priority, dict) or not all(
                isinstance(desk, str) and isinstance(value, int) for desk, value in desk_priority.items()):
            raise ValueError(f"invalid desk priority: {path.name}")
        calls = tool.get("max_concurrent_calls")
        if calls is not None and (not isinstance(calls, int) or isinstance(calls, bool) or calls < 1):
            raise ValueError(f"invalid max_concurrent_calls: {path.name}")
        if tool["kind"] == "paid-api" and not tool["monthly_cap_usd"]:
            raise ValueError(f"paid API requires a spending cap: {path.name}")
        if tool["kind"] != "paid-api" and tool["monthly_cap_usd"]:
            raise ValueError(f"non-API tool cannot spend: {path.name}")
        expires = tool.get("expires_at")
        if expires is not None and (not isinstance(expires, datetime) or expires.tzinfo is None):
            raise ValueError(f"invalid expires_at: {path.name}")
        if not isinstance(tool.get("fuel", ""), str):
            raise ValueError(f"invalid fuel: {path.name}")
        waived = tool.get("reserve_waived_until")
        if waived is not None and (not isinstance(waived, datetime) or waived.tzinfo is None):
            raise ValueError(f"invalid reserve_waived_until: {path.name}")
        until, before = tool.get("argv_until"), tool.get("argv_before")
        if (until is None) != (before is None) or (until is not None and (
                not isinstance(until, datetime) or until.tzinfo is None or not isinstance(before, list) or not before
                or not all(isinstance(piece, str) for piece in before))):
            raise ValueError(f"invalid dated argv: {path.name}")
        if not isinstance(tool["detect"], dict) or not set(tool["detect"]) <= {"command", "mcp_server", "env_key", "file"} or len(tool["detect"]) != 1:
            raise ValueError(f"invalid detection rule: {path.name}")
        tool["file"] = path.name
        tools.append(tool)
    ids = [tool["id"] for tool in tools]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate tool id")
    return tools


def unexpired(tools, now):
    """The lanes as they stand at `now`: drop one whose dated owner exception has ended, give one its
    `argv_before` while `argv_until` is still ahead, and mark one whose `reserve_waived_until` is still ahead as
    free to run past the Claude coordination reserve. The caller passes its own clock (the cycle's start), so one
    run never sees a lane change halfway."""
    current = []
    for tool in tools:
        if tool.get("expires_at") is not None and now >= tool["expires_at"]:
            continue
        if tool.get("argv_until") is not None and now < tool["argv_until"]:
            tool = {**tool, "argv": list(tool["argv_before"])}
        waived = tool.get("reserve_waived_until")
        current.append({**tool, "reserve_waived": True} if waived is not None and now < waived else tool)
    return current


def _fuel_name(tool):
    """The fuel line a lane reads: its own `fuel` when it shares another boat's pool, else its boat."""
    boat = tool.get("boat")
    return tool.get("fuel") or ("gemini" if boat == "agy" else boat)


def fuel_status(tool, discovery):
    fuel = discovery.get("fuel")
    boat = tool.get("boat")
    if not boat:
        return None
    if not isinstance(fuel, str):
        return "unmeasured"
    fuel_name = _fuel_name(tool)
    for line in fuel.splitlines():
        stripped = line.strip()
        if stripped.casefold().startswith((fuel_name + " ", fuel_name + ":")):
            verdict = stripped.partition(":")[2].strip().upper()
            if re.match(r"^(?:CẠN\b|CHẠM TRẦN\b)", verdict):
                return "dry"
            if "CHẠM DỰ TRỮ" in verdict:
                # The reserve keeps Claude for the coordinating session; a lane the owner waived runs through it.
                return "available" if tool.get("reserve_waived") else "dry"
            if verdict.startswith(("CÒN", "CON NHIEN LIEU", "ĐỦ", "DU ")):
                return "available"
            # Claude reports usage, not a verdict; a usage line without the reserve marker is below reserve.
            if verdict.startswith("ĐÃ DÙNG"):
                return "available"
    return "unmeasured"


def available(tool, discovery):
    method, name = next(iter(tool["detect"].items()))
    if name not in discovery.get({"command": "commands", "mcp_server": "mcp_servers", "env_key": "key_names", "file": "files"}[method], []):
        return False
    if tool["kind"] == "paid-api" and not discovery.get("paid_ready", False):
        return False
    status = fuel_status(tool, discovery)
    # Claude shares the coordinator's pool, so use it only when measured below
    # reserve. Codex and Gemini have separate pools; unknown fuel does not prove
    # they are exhausted and they remain available as fallback providers.
    if _fuel_name(tool) == "claude":
        return status == "available"
    return status != "dry"


def providers(capability, tools, discovery, *, exclude=(), boat_exclude=(), desk=None):
    """Eligible tools in lane order; a profile's [desk_priority] overrides its priority for one desk."""
    selected = [tool for tool in tools if capability in tool["capabilities"] and available(tool, discovery)
                and tool["id"] not in exclude and tool.get("boat") not in boat_exclude
                and tool.get("runner") != "disabled-until-budget-adapter"]
    return sorted(selected, key=lambda tool: (KINDS[tool["kind"]],
                                              tool.get("desk_priority", {}).get(desk, tool["priority"]), tool["id"]))
