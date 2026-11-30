"""The Steam/GOG/Epic import jobs are run from their own integration pages, the
Fill in player counts job from the Game Details Settings page, and the ITAD,
PlatPrices, and Nintendo sale-price refresh jobs from their own Integrations
sections — not the Settings -> Jobs page. So they must stay out of the jobs list
while remaining triggerable, schedulable, and status-readable by id."""

import time
from dataclasses import replace

import pytest

from app.services import job_registry

INTEGRATION_JOB_IDS = (
    "steam_import",
    "gog_import",
    "epic_import",
    "players_fill",
    "itad_refresh",
    "platprices_refresh",
    "nintendo_refresh",
)


def _wait_for_completion(client, job_id: str, timeout: float = 5.0) -> dict:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        body = client.get(f"/api/jobs/{job_id}/status").json()
        if body["run"]["status"] != "running":
            return body
        time.sleep(0.02)
    raise AssertionError("Job did not finish within the test timeout")


@pytest.mark.parametrize("job_id", INTEGRATION_JOB_IDS)
def test_integration_job_definition_is_unlisted(job_id):
    definition = next(d for d in job_registry.list_jobs() if d.id == job_id)

    assert definition.listed is False


def test_list_jobs_excludes_unlisted_jobs(auth_client):
    response = auth_client.get("/api/jobs")

    assert response.status_code == 200
    ids = {job["id"] for job in response.json()}
    for job_id in INTEGRATION_JOB_IDS:
        assert job_id not in ids


@pytest.mark.parametrize("job_id", INTEGRATION_JOB_IDS)
def test_integration_job_status_still_readable(auth_client, job_id):
    response = auth_client.get(f"/api/jobs/{job_id}/status")

    assert response.status_code == 200
    assert response.json()["id"] == job_id
    assert response.json()["run"]["status"] == "idle"


@pytest.mark.parametrize("job_id", INTEGRATION_JOB_IDS)
def test_integration_job_run_still_works(auth_client, monkeypatch, job_id):
    # Swap in a no-op run so the test never touches Steam/GOG/Epic or the
    # ITAD/PlatPrices/Nintendo price APIs — the route and registry plumbing is
    # what's under test here, not the import or refresh itself.
    definition = next(d for d in job_registry.list_jobs() if d.id == job_id)

    def fake_run(session_factory, report_progress=None):
        return {"total": 0, "succeeded": 0, "failed": 0, "failures": []}

    monkeypatch.setitem(
        job_registry._definitions, job_id, replace(definition, run=fake_run)  # noqa: SLF001
    )

    response = auth_client.post(f"/api/jobs/{job_id}/run")
    assert response.status_code == 202

    final = _wait_for_completion(auth_client, job_id)
    assert final["run"]["status"] == "completed"
    assert final["run"]["result"]["total"] == 0


@pytest.mark.parametrize("job_id", INTEGRATION_JOB_IDS)
def test_integration_job_schedule_still_accepted(auth_client, job_id):
    response = auth_client.put(
        f"/api/jobs/{job_id}/schedule", json={"enabled": True, "cronExpression": "0 3 * * *"}
    )

    assert response.status_code == 200
    schedule = response.json()["schedule"]
    assert schedule["enabled"] is True
    assert schedule["cronExpression"] == "0 3 * * *"
    assert schedule["nextRunAt"] is not None

    auth_client.put(f"/api/jobs/{job_id}/schedule", json={"enabled": False, "cronExpression": None})
