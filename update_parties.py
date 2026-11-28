#!/usr/bin/env python3
"""Fetch upcoming parties and maintain website/data/YYYY-MM.json files."""

from collections import defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from urllib.request import urlopen


SOURCE_URL = "https://wcs-calendar.vercel.app/api/events"
DATA_DIR = Path(__file__).parent / "website" / "data"
ELMARAD = re.compile(r"^ELMARAD\s*", re.MULTILINE)


def previous_month(year: int, month: int, count: int) -> tuple[int, int]:
    index = year * 12 + month - 1 - count
    return index // 12, index % 12 + 1


def main() -> None:
    now = datetime.now(timezone.utc)
    with urlopen(SOURCE_URL, timeout=30) as response:
        source = json.load(response)

    by_month: dict[str, list[dict[str, object]]] = defaultdict(list)
    for events in source.values():
        for event in events:
            if event.get("id") != 0:
                continue
            start = datetime.fromisoformat(event["start"])
            if start.tzinfo is None:
                start = start.replace(tzinfo=timezone.utc)
            if start.astimezone(timezone.utc) <= now:
                continue

            title = str(event.get("title", ""))
            cancelled = ELMARAD.search(title) is not None
            if cancelled:
                title = ELMARAD.sub("", title).strip()
            party: dict[str, object] = {
                "title": title,
                "start": event["start"],
                "end": event["end"],
                "location": event.get("location", ""),
                "description": event.get("type", ""),
            }
            if cancelled:
                party["cancelled"] = True
            by_month[start.strftime("%Y-%m")].append(party)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for month, parties in by_month.items():
        parties.sort(key=lambda party: str(party["start"]))
        (DATA_DIR / f"{month}.json").write_text(
            json.dumps(parties, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

    cutoff_year, cutoff_month = previous_month(now.year, now.month, 3)
    cutoff = f"{cutoff_year:04d}-{cutoff_month:02d}"
    for path in DATA_DIR.glob("????-??.json"):
        if path.stem < cutoff:
            path.unlink()


if __name__ == "__main__":
    main()
