from app.api.v1.documents import get_doc_ai_service
from app.services.sarvam.document_ai import DocumentParseResult
from tests.conftest import auth


class FakeDocAI:
    async def parse_document(self, _data: bytes, **_kwargs) -> DocumentParseResult:
        return DocumentParseResult(
            parsed_text="Housewarming invitation on Sunday 10 AM at Indiranagar",
            extracted={"eventName": "Housewarming", "date": "2027-01-10", "time": "10:00", "location": "Indiranagar"},
            model_id="sarvam-vision-v1",
            latency_ms=210,
        )


async def test_challenge_lifecycle(client):
    ac, _ = client
    circle_id = (await ac.post("/api/v1/circles", headers=auth("asha"), json={"name": "Home"})).json()["id"]

    ch = (await ac.get(f"/api/v1/challenge?circleId={circle_id}", headers=auth("asha"))).json()
    assert ch["status"] == "active"
    enrolment_id = ch["enrolmentId"]
    assert ch["days"][0]["status"] == "today"

    after_complete = (
        await ac.post(f"/api/v1/challenge/{enrolment_id}/complete", headers=auth("asha"), json={"day": 1})
    ).json()
    assert after_complete["days"][0]["status"] == "completed"
    assert after_complete["days"][1]["status"] == "today"
    assert after_complete["circleMoments"] == 1

    after_skip = (
        await ac.post(f"/api/v1/challenge/{enrolment_id}/skip", headers=auth("asha"), json={"day": 2})
    ).json()
    assert after_skip["days"][1]["status"] == "skipped"

    paused = (await ac.patch(f"/api/v1/challenge/{enrolment_id}", headers=auth("asha"), json={"paused": True})).json()
    assert paused["status"] == "paused"

    restarted = (await ac.post("/api/v1/challenge", headers=auth("asha"), json={"enrolmentId": enrolment_id})).json()
    assert restarted["status"] == "active"
    assert restarted["enrolmentId"] == enrolment_id
    assert restarted["days"][0]["status"] == "today"


async def test_document_upload_parse_review_delete(client):
    ac, app = client
    app.dependency_overrides[get_doc_ai_service] = lambda: FakeDocAI()
    circle_id = (await ac.post("/api/v1/circles", headers=auth("asha"), json={"name": "Home"})).json()["id"]

    up = await ac.post(
        "/api/v1/documents",
        headers=auth("asha"),
        files={"file": ("invite.txt", b"Housewarming Sunday", "text/plain")},
        data={"circleId": circle_id},
    )
    assert up.status_code == 201
    doc_id = up.json()["id"]

    doc = (await ac.get(f"/api/v1/documents/{doc_id}", headers=auth("asha"))).json()
    assert doc["status"] == "ready"
    assert doc["extracted"]["eventName"] == "Housewarming"

    saved = (
        await ac.patch(
            f"/api/v1/documents/{doc_id}",
            headers=auth("asha"),
            json={"eventName": "Griha Pravesh", "date": "2027-01-10", "time": "10:00", "location": "Bengaluru"},
        )
    ).json()
    assert saved["reviewed"] is True
    assert saved["extracted"]["eventName"] == "Griha Pravesh"

    assert (await ac.delete(f"/api/v1/documents/{doc_id}", headers=auth("asha"))).status_code == 204


async def test_voice_agent_requires_consent(client):
    ac, _ = client
    blocked = await ac.post(
        "/api/v1/voice-agent/schedule",
        headers=auth("asha"),
        json={"scheduledFor": "2027-01-03T10:00:00Z", "languageCode": "kn-IN"},
    )
    assert blocked.status_code == 403
