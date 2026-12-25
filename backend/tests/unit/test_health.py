from app.application.health import liveness


def test_liveness_reports_process_only() -> None:
    assert liveness() == "ok"
