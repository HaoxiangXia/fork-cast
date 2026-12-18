from fastapi.testclient import TestClient
from fork_cast.app import create_app
from fork_cast.quota import QuotaManager
from fork_cast.stats import StatsManager, get_beijing_today
from fork_cast.storage import CandidateStorage, HistoryStorage


def test_stats_manager_aggregates_and_evicts_old_days(tmp_path):
    stats_file = tmp_path / "stats.json"
    sm = StatsManager(file_path=stats_file, retention_days=7)

    # Seed expired day
    sm._data["20200101"] = {"page_views": 99}
    sm.record_page_view(is_share=True, is_mobile=True)
    sm.record_decision(
        byok=True,
        model="jev-latest",
        verdict="decisive_pick",
        latency_ms=120.5,
        fallback=False,
        is_plugin=True,
    )
    sm.record_quota_429()
    sm.record_blind_box()

    assert "20200101" not in sm._data

    summary = sm.get_summary(days=7)
    today = summary["today"]
    assert today["key"] if "key" in today else summary["series"][-1]["key"] == get_beijing_today()
    assert today["page_views"] == 1
    assert today["share_views"] == 1
    assert today["mobile_views"] == 1
    assert today["decide_total"] == 1
    assert today["decide_byok"] == 1
    assert today["decide_plugin"] == 1
    assert today["quota_429"] == 1
    assert today["blind_box_calls"] == 1
    assert today["verdicts"]["decisive_pick"] == 1
    assert today["models"]["jev-latest"] == 1
    assert today["avg_latency_ms"] == 120.5


def test_stats_routes_block_forwarded_requests_and_serve_direct(tmp_path):
    cs = CandidateStorage(file_path=tmp_path / "candidates.json")
    hs = HistoryStorage(file_path=tmp_path / "history.json")
    qm = QuotaManager(limit=10, file_path=tmp_path / "quota.json")
    sm = StatsManager(file_path=tmp_path / "stats.json")
    cs.save_candidates(["牛肉拉面", "黄焖鸡米饭"])

    app = create_app(
        candidate_storage=cs,
        history_storage=hs,
        quota_manager_instance=qm,
        stats_manager_instance=sm,
        mock=True,
    )
    client = TestClient(app)

    # Simulate page load and decision
    client.get("/?share=1&dish=牛肉拉面", headers={"User-Agent": "Mozilla/5.0 (iPhone)"})
    client.post(
        "/api/decide",
        json={"craving": "想吃面", "candidates": ["牛肉拉面", "黄焖鸡米饭"]},
    )

    # Public proxy requests must be rejected with 404
    for hdr in (
        {"X-Forwarded-For": "1.2.3.4"},
        {"X-Forwarded-Host": "eat.march7th.codes"},
        {"CF-Connecting-IP": "1.2.3.4"},
    ):
        assert client.get("/stats", headers=hdr).status_code == 404
        assert client.get("/api/stats", headers=hdr).status_code == 404

    # Direct internal access succeeds
    r_html = client.get("/stats")
    assert r_html.status_code == 200
    assert "Tailscale 内网运维看板" in r_html.text

    r_json = client.get("/api/stats?days=7")
    assert r_json.status_code == 200
    data = r_json.json()
    assert data["today"]["page_views"] == 1
    assert data["today"]["share_views"] == 1
    assert data["today"]["mobile_views"] == 1
    assert data["today"]["decide_total"] == 1
