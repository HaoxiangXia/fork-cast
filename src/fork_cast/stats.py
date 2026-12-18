import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from fork_cast.config import DATA_DIR

BEIJING_TZ = timezone(timedelta(hours=8))
STATS_FILE = DATA_DIR / "stats.json"
DEFAULT_RETENTION_DAYS = 90


def get_beijing_today() -> str:
    """Returns today's date in Beijing time (UTC+8) as YYYYMMDD string."""
    return datetime.now(BEIJING_TZ).strftime("%Y%m%d")


def _empty_day() -> Dict[str, Any]:
    return {
        "page_views": 0,
        "share_views": 0,
        "mobile_views": 0,
        "desktop_views": 0,
        "decide_total": 0,
        "decide_byok": 0,
        "decide_public": 0,
        "decide_plugin": 0,
        "decide_web": 0,
        "quota_429": 0,
        "upstream_fallback": 0,
        "blind_box_calls": 0,
        "latency_ms_sum": 0.0,
        "latency_samples": 0,
        "verdicts": {},
        "models": {},
    }


class StatsManager:
    """
    Thread-safe aggregate-only usage & ops metrics manager.
    Stores purely numeric daily counters (no IPs, device IDs, dishes, or cravings).
    """

    def __init__(
        self,
        file_path: Optional[Path] = None,
        retention_days: int = DEFAULT_RETENTION_DAYS,
    ):
        self.file_path = file_path if file_path is not None else STATS_FILE
        self.retention_days = retention_days
        self._lock = threading.Lock()
        self._data: Dict[str, Dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if self.file_path and self.file_path.exists():
            try:
                with open(self.file_path, "r", encoding="utf-8") as f:
                    raw = json.load(f)
                    if isinstance(raw, dict):
                        self._data = raw
            except Exception:
                self._data = {}

    def _save(self) -> None:
        if not self.file_path:
            return
        try:
            self.file_path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.file_path, "w", encoding="utf-8") as f:
                json.dump(self._data, f, ensure_ascii=False, indent=2)
        except Exception:
            pass

    def _cleanup_old_days(self, today_str: str) -> None:
        cutoff_dt = datetime.strptime(today_str, "%Y%m%d") - timedelta(days=self.retention_days)
        cutoff_str = cutoff_dt.strftime("%Y%m%d")
        for day in [d for d in list(self._data.keys()) if d < cutoff_str]:
            del self._data[day]

    def _ensure_day(self, day: Optional[str] = None) -> Dict[str, Any]:
        today_str = day or get_beijing_today()
        self._cleanup_old_days(today_str)
        if today_str not in self._data or not isinstance(self._data[today_str], dict):
            self._data[today_str] = _empty_day()
        else:
            base = _empty_day()
            base.update(self._data[today_str])
            self._data[today_str] = base
        return self._data[today_str]

    def record_page_view(self, is_share: bool = False, is_mobile: bool = False) -> None:
        with self._lock:
            day = self._ensure_day()
            day["page_views"] += 1
            if is_share:
                day["share_views"] += 1
            if is_mobile:
                day["mobile_views"] += 1
            else:
                day["desktop_views"] += 1
            self._save()

    def record_decision(
        self,
        *,
        byok: bool,
        model: Optional[str],
        verdict: str,
        latency_ms: float,
        fallback: bool = False,
        is_plugin: bool = False,
    ) -> None:
        with self._lock:
            day = self._ensure_day()
            day["decide_total"] += 1
            if byok:
                day["decide_byok"] += 1
            else:
                day["decide_public"] += 1
            if is_plugin:
                day["decide_plugin"] += 1
            else:
                day["decide_web"] += 1
            if fallback:
                day["upstream_fallback"] += 1
            day["latency_ms_sum"] = round(float(day["latency_ms_sum"]) + max(0.0, latency_ms), 2)
            day["latency_samples"] += 1

            verdicts = day["verdicts"]
            verdicts[verdict] = int(verdicts.get(verdict, 0)) + 1

            model_key = (model or "unknown").strip() or "unknown"
            models = day["models"]
            models[model_key] = int(models.get(model_key, 0)) + 1
            self._save()

    def record_quota_429(self) -> None:
        with self._lock:
            day = self._ensure_day()
            day["quota_429"] += 1
            self._save()

    def record_blind_box(self) -> None:
        with self._lock:
            day = self._ensure_day()
            day["blind_box_calls"] += 1
            self._save()

    def get_summary(self, days: int = 14) -> Dict[str, Any]:
        days = max(1, min(90, int(days)))
        today_dt = datetime.now(BEIJING_TZ)
        today_str = today_dt.strftime("%Y%m%d")

        with self._lock:
            today_raw = dict(self._data.get(today_str, _empty_day()))
            series: List[Dict[str, Any]] = []
            totals = _empty_day()

            for offset in range(days - 1, -1, -1):
                d_dt = today_dt - timedelta(days=offset)
                d_key = d_dt.strftime("%Y%m%d")
                raw = dict(_empty_day())
                if d_key in self._data and isinstance(self._data[d_key], dict):
                    raw.update(self._data[d_key])
                avg_ms = (
                    round(raw["latency_ms_sum"] / raw["latency_samples"], 1)
                    if raw["latency_samples"] > 0
                    else 0.0
                )
                series.append({
                    "date": d_dt.strftime("%Y-%m-%d"),
                    "key": d_key,
                    **raw,
                    "avg_latency_ms": avg_ms,
                })
                for k in (
                    "page_views",
                    "share_views",
                    "mobile_views",
                    "desktop_views",
                    "decide_total",
                    "decide_byok",
                    "decide_public",
                    "decide_plugin",
                    "decide_web",
                    "quota_429",
                    "upstream_fallback",
                    "blind_box_calls",
                    "latency_samples",
                ):
                    totals[k] += int(raw[k])
                totals["latency_ms_sum"] += float(raw["latency_ms_sum"])
                for vk, vv in (raw.get("verdicts") or {}).items():
                    totals["verdicts"][vk] = int(totals["verdicts"].get(vk, 0)) + int(vv)
                for mk, mv in (raw.get("models") or {}).items():
                    totals["models"][mk] = int(totals["models"].get(mk, 0)) + int(mv)

        today_avg_ms = (
            round(today_raw["latency_ms_sum"] / today_raw["latency_samples"], 1)
            if today_raw["latency_samples"] > 0
            else 0.0
        )
        totals_avg_ms = (
            round(totals["latency_ms_sum"] / totals["latency_samples"], 1)
            if totals["latency_samples"] > 0
            else 0.0
        )

        return {
            "timezone": "Asia/Shanghai (UTC+8)",
            "updated_at": today_dt.isoformat(),
            "days": days,
            "today": {
                "date": today_dt.strftime("%Y-%m-%d"),
                **today_raw,
                "avg_latency_ms": today_avg_ms,
            },
            "totals": {
                **totals,
                "avg_latency_ms": totals_avg_ms,
            },
            "series": series,
        }


stats_manager = StatsManager()
