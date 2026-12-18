#!/usr/bin/env python3
"""Push Windows Task Scheduler AGY-* / Codex* tasks and HANDOFF_LEDGER.md to TCC /api/state/ingest.

Runs every 30 minutes via Task Scheduler (TCC-BgTasks-Push), mirroring TCC-Quota-Push.
Only task names, schedules, run statuses, timestamps, and handoff ledger rows leave this PC.
No tokens, prompts, emails, or secrets are ever sent or logged.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

APPROVED = ("https://cloud-local-task-dashboard.pages.dev",)
UTC = dt.timezone.utc
JST = dt.timezone(dt.timedelta(hours=9))
DEFAULT_LEDGER = Path(r"C:\AI-Agent\agy_jobs\HANDOFF_LEDGER.md")
DEFAULT_TASKS_JSON = Path(r"C:\AI-Agent\agy_jobs\tasks.json")

# Map shorthand task names written in HANDOFF_LEDGER.md to actual Windows Scheduled Task names.
LEDGER_TASK_ALIASES: dict[str, list[str]] = {
    "AGY-bukken-best10": ["AGY-bukken-top10"],
    "AGY-bukken-request": ["AGY-bukken-docreq-collect"],
    "AGY-rakumachi": ["AGY-rakumachi-docreq"],
    "AGY-kanashin": ["AGY-kanashin-pipeline"],
    "AGY-nishinari": ["AGY-nishinari-hunter"],
    "AGY-kaitsuke-follow": ["AGY-offer-followup"],
    "AGY-shinki": ["AGY-new-outreach-drafts"],
    "AGY-jobs-meetings": ["AGY-meeting-remote-jobs"],
    "AGY-bank-terms": ["AGY-bank-research"],
    "AGY-hojokin": ["AGY-subsidy-research"],
    "AGY-earnlab": ["AGY-earnlab-1-collect", "AGY-earnlab-2-build", "AGY-earnlab-3-evaluate"],
    "AGY-gut": ["AGY-gut-briefing"],
}

WIN_PS = r"""
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Get-ScheduledTask | Where-Object { $_.TaskName -like 'AGY-*' -or $_.TaskName -like 'Codex*' } | ForEach-Object {
  $i = $_ | Get-ScheduledTaskInfo
  $trigs = @($_.Triggers | ForEach-Object {
    $k = $_.CimClass.CimClassName -replace 'MSFT_Task','' -replace 'Trigger',''
    $sb = [string]$_.StartBoundary
    $rep = if ($_.Repetition -and $_.Repetition.Interval) { [string]$_.Repetition.Interval } else { '' }
    $dow = if ($_.PSObject.Properties['DaysOfWeek']) { [int]$_.DaysOfWeek } else { 0 }
    [pscustomobject]@{ kind=$k; start=$sb; rep=$rep; dow=$dow }
  })
  [pscustomobject]@{
    name = [string]$_.TaskName
    path = [string]$_.TaskPath
    state = [string]$_.State
    last = if ($i.LastRunTime -and $i.LastRunTime.Year -gt 2000) { $i.LastRunTime.ToUniversalTime().ToString('o') } else { $null }
    next = if ($i.NextRunTime -and $i.NextRunTime.Year -gt 2000) { $i.NextRunTime.ToUniversalTime().ToString('o') } else { $null }
    result = [int64]$i.LastTaskResult
    triggers = $trigs
  }
} | ConvertTo-Json -Depth 4 -Compress
"""

DOW_BITS = ((1, "日"), (2, "月"), (4, "火"), (8, "水"), (16, "木"), (32, "金"), (64, "土"))
DOW_PRESETS = {
    127: "毎日",
    63: "日〜金（土休）",
    126: "月〜土（日休）",
    62: "平日（月〜金）",
    42: "月水金",
    2: "毎週月曜",
}


def format_dow(mask: int) -> str:
    if mask in DOW_PRESETS:
        return DOW_PRESETS[mask]
    chars = "".join(ch for bit, ch in DOW_BITS if mask & bit)
    return f"毎週{chars}" if chars else "毎週"


def format_iso_interval(rep: str) -> str:
    m = re.match(r"P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?", rep or "")
    if not m or not any(m.groups()):
        return ""
    d, h, mi = (int(x or 0) for x in m.groups())
    if d:
        return f"{d}日ごと"
    if h and not mi:
        return f"{h}時間ごと"
    return f"{h * 60 + mi}分ごと"


def format_triggers_jst(triggers: list[dict]) -> str:
    if not triggers:
        return "スケジュール未設定"
    times: list[str] = []
    kinds: list[str] = []
    dows: list[int] = []
    reps: list[str] = []
    for t in triggers:
        kind = str(t.get("kind") or "")
        if kind:
            kinds.append(kind)
        rep = format_iso_interval(str(t.get("rep") or ""))
        if rep and rep not in reps:
            reps.append(rep)
        dow = int(t.get("dow") or 0)
        if dow and dow not in dows:
            dows.append(dow)
        start = str(t.get("start") or "")
        m = re.search(r"T(\d{2}:\d{2})", start)
        if m and m.group(1) not in times:
            times.append(m.group(1))
    times.sort()
    if reps:
        return reps[0]
    if kinds and all(k == "Logon" for k in kinds):
        return "ログオン時"
    if kinds and all(k == "Boot" for k in kinds):
        return "PC起動時"
    time_str = "・".join(times)
    if dows:
        prefix = format_dow(dows[0])
        return f"{prefix} {time_str}".strip()
    if "Daily" in kinds:
        return f"毎日 {time_str}".strip()
    if "Weekly" in kinds:
        return f"毎週 {time_str}".strip()
    return f"{kinds[0] if kinds else ''} {time_str}".strip() or "随時"


def classify_win_status(state: str, result: int, last_run: str | None) -> tuple[str, str]:
    """Return (job_status, human_result_note)."""
    u32 = result & 0xFFFFFFFF
    if state == "Running" or result == 267009:
        return "running", "実行中"
    if state == "Disabled":
        if last_run:
            res_text = "成功" if result == 0 else f"失敗(0x{u32:X})"
            return "paused", f"Windows無効｜前回 {res_text}"
        return "paused", "Windows無効｜未実行"
    if result == 267011 or not last_run:
        return "scheduled", "未実行"
    if result == 0:
        return "success", "成功(0)"
    return "failed", f"失敗(結果コード {result} / 0x{u32:X})"


def load_tasks_meta(path: Path) -> dict[str, dict]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    out: dict[str, dict] = {}
    for t in data.get("tasks") or []:
        tn = str(t.get("task_name") or "").strip()
        if tn:
            out[tn] = t
    return out


def collect_windows_tasks(now: dt.datetime, tasks_meta: dict[str, dict], raw_rows: list[dict] | None = None) -> dict:
    if raw_rows is None:
        if os.name != "nt":
            raw_rows = []
        else:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command", WIN_PS],
                capture_output=True, text=True, timeout=90, encoding="utf-8", errors="replace",
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            txt = proc.stdout.strip()
            parsed = json.loads(txt) if txt else []
            raw_rows = [parsed] if isinstance(parsed, dict) else parsed

    items: list[dict] = []
    for r in raw_rows:
        task_name = str(r.get("name") or "").strip()
        if not task_name:
            continue
        state = str(r.get("state") or "")
        result = int(r.get("result") or 0)
        last_run = r.get("last") or None
        next_run = r.get("next") or None
        triggers = r.get("triggers") or []
        if isinstance(triggers, dict):
            triggers = [triggers]

        status, res_note = classify_win_status(state, result, last_run)
        meta = tasks_meta.get(task_name) or {}
        is_agy = task_name.upper().startswith("AGY-")
        platform = "antigravity" if is_agy else "codex"
        display_name = str(meta.get("name") or task_name)[:140]
        sched_label = str(meta.get("schedule_desc") or format_triggers_jst(triggers))[:60]
        claude_trig = str(meta.get("claude_trigger") or "")

        note_parts = [f"win={task_name}", f"state={state}", f"res={result}", res_note]
        if claude_trig:
            note_parts.append(f"trig={claude_trig}")
        if task_name == "AGY-handoff-monitor":
            note_parts.append("fu=Codex-Queue-Runnerが24h監視")
        elif task_name == "Codex-Queue-Runner":
            note_parts.append("fu=AGY-handoff-monitorを24h監視")
        note = "｜".join(note_parts)[:160]

        is_standby = task_name.startswith("CodexTakeover-") and state == "Disabled"
        category = "codex-standby" if is_standby else ("antigravity" if is_agy else "codex")

        items.append({
            "id": task_name[:80],
            "name": display_name,
            "platform": platform,
            "schedule": task_name[:80],
            "scheduleLabel": sched_label,
            "enabled": state != "Disabled",
            "oneShot": False,
            "status": status,
            "lastRunAt": last_run,
            "nextRunAt": next_run if state != "Disabled" else None,
            "category": category,
            "note": note,
        })

    return {
        "source": "pc-bg-tasks",
        "label": "PC裏方タスク（AGY / Codex）",
        "observedAt": now.isoformat(),
        "items": items[:200],
    }


def _owner_from_target(target: str) -> tuple[str, str]:
    t = target.strip()
    if "廃止" in t:
        return "other", "廃止"
    if "Dots" in t or "dots" in t:
        return "dots", "Dots"
    if "Antigravity" in t:
        return "antigravity", "Antigravity"
    if "Codex" in t:
        return "codex", "Codex"
    if "Claude" in t:
        return "claude", "Claude"
    return "other", t[:30] or "その他"


def resolve_win_names(win_cell: str) -> list[str]:
    cell = win_cell.strip()
    if not cell or cell in ("なし", "—", "-"):
        return []
    if cell in LEDGER_TASK_ALIASES:
        return LEDGER_TASK_ALIASES[cell]
    if "earnlab" in cell.lower():
        return LEDGER_TASK_ALIASES["AGY-earnlab"]
    found = re.findall(r"(?:AGY|CodexTakeover|Codex)[A-Za-z0-9_-]+", cell)
    if found:
        out: list[str] = []
        for f in found:
            for mapped in LEDGER_TASK_ALIASES.get(f, [f]):
                if mapped not in out:
                    out.append(mapped)
        return out
    return [cell[:60]]


def parse_handoff_ledger(path: Path, now: dt.datetime, tasks_meta: dict[str, dict]) -> dict | None:
    if not path.exists():
        return None
    text = path.read_text(encoding="utf-8-sig")
    items: list[dict] = []
    idx = 0
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line.startswith("|") or not line.endswith("|"):
            continue
        cells = [c.strip() for c in line.strip("|").split("|")]
        if len(cells) < 5:
            continue
        claude_name, target, win_name, claude_state, check_result = cells[:5]
        followup_owner = cells[5] if len(cells) >= 6 else ""
        if claude_name.startswith("---") or claude_name == "Claude側の定期タスク":
            continue
        idx += 1
        platform, owner_cat = _owner_from_target(target)
        resolved_wins = resolve_win_names(win_name)

        if resolved_wins:
            for w in resolved_wins:
                meta = tasks_meta.get(w) or {}
                trig = str(meta.get("claude_trigger") or "")
                sched = str(meta.get("schedule_desc") or "")[:60] or None
                display = str(meta.get("name") or claude_name)[:140]
                # Keep machine-parsed fields (win, trig, to, fu) first so 160-char cap never truncates them.
                head = [f"win={w}", f"to={target[:24]}"]
                if trig:
                    head.append(f"trig={trig}")
                if followup_owner and followup_owner != "—":
                    head.append(f"fu={followup_owner[:44]}")
                head.append(f"cstate={claude_state[:20]}")
                head.append(f"check={check_result[:30]}")
                note = "｜".join(head)[:160]
                items.append({
                    "id": f"ledger:{w}"[:80],
                    "name": display,
                    "platform": platform,
                    "schedule": w[:80],
                    "scheduleLabel": sched,
                    "enabled": False,
                    "oneShot": False,
                    "status": "ended",
                    "category": owner_cat,
                    "note": note,
                })
        else:
            head = ["win=なし", f"to={target[:24]}"]
            if followup_owner and followup_owner != "—":
                head.append(f"fu={followup_owner[:44]}")
            head.append(f"cstate={claude_state[:24]}")
            head.append(f"check={check_result[:30]}")
            note = "｜".join(head)[:160]
            items.append({
                "id": f"ledger:row-{idx:02d}",
                "name": claude_name[:140],
                "platform": platform,
                "schedule": win_name[:80],
                "scheduleLabel": None,
                "enabled": False,
                "oneShot": False,
                "status": "ended",
                "category": owner_cat,
                "note": note,
            })
    return {
        "source": "handoff-ledger",
        "label": "引き継ぎ台帳（HANDOFF_LEDGER）",
        "observedAt": now.isoformat(),
        "items": items[:200],
    }


def post(api: str, token: str, payload: dict) -> dict:
    req = urllib.request.Request(
        api + "/api/state/ingest",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "TCC-BgTasksPush/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:200]
        raise SystemExit(f"ingest HTTP {e.code}: {body}")
    except (urllib.error.URLError, TimeoutError) as e:
        raise SystemExit("ingest network error") from e


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--api-base", default=APPROVED[0], choices=APPROVED)
    ap.add_argument("--ledger", type=Path, default=DEFAULT_LEDGER)
    ap.add_argument("--tasks-json", type=Path, default=DEFAULT_TASKS_JSON)
    ap.add_argument("--apply", action="store_true", help="POST to /api/state/ingest (default: dry-run)")
    ap.add_argument("--log", type=Path, help="append one summary line here")
    args = ap.parse_args()

    now = dt.datetime.now(UTC)
    tasks_meta = load_tasks_meta(args.tasks_json)
    jobs = [collect_windows_tasks(now, tasks_meta)]
    ledger = parse_handoff_ledger(args.ledger, now, tasks_meta)
    if ledger:
        jobs.append(ledger)

    payload = {"actor": "pc-bgtasks-push", "jobs": jobs}
    summary = ", ".join(f"{j['source']}:{len(j['items'])}" for j in jobs)
    line = f"{dt.datetime.now(JST).isoformat(timespec='seconds')} | jobs={summary}"

    if not args.apply:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        print("DRY RUN " + line)
        return 0

    token = os.environ.get("TCC_ACCESS_TOKEN") or os.environ.get("TCC_AGENT_TOKEN") or ""
    if not token:
        raise SystemExit("TCC_ACCESS_TOKEN/TCC_AGENT_TOKEN missing from environment")
    result = post(args.api_base, token, payload)
    applied = ",".join(result.get("applied", {}).get("jobs", []))
    line += f" | applied={applied} updatedAt={result.get('updatedAt')}"
    print(line)
    if args.log:
        args.log.parent.mkdir(parents=True, exist_ok=True)
        with args.log.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
