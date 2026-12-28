import json
from app.api.v1.chat import get_chat_embedder, get_chat_llm, get_chat_stt, get_chat_tts
from app.api.v1.documents import get_doc_ai_service, get_doc_chat, get_doc_embedder, get_doc_extractor
from app.api.v1.memories import get_memory_embedder, get_memory_extractor
from app.services.memory.chunking import chunk_pages, chunk_text
from app.services.memory.extractor import ExtractedMemoryDraft
from app.services.sarvam.chat import ChatResult, ChatToolResult, ToolCallItem
from app.services.sarvam.document_ai import DocumentParseResult, ParsedPage
from app.services.sarvam.embeddings import EmbeddingResult
from app.services.sarvam.speech_to_text import TranscriptResult
from app.services.sarvam.text_to_speech import TtsResult
from tests.conftest import auth


def _vec_for_topic(text: str) -> list[float]:
    t = text.lower()
    if any(k in t for k in ("litti", "chokha", "mustard", "recipe", "coal", "लिट्टी")):
        return [0.95, 0.1, 0.05]
    if any(k in t for k in ("dasara", "doll", "mysuru", "ದಸರಾ")):
        return [0.1, 0.95, 0.05]
    if any(k in t for k in ("chhath", "festival", "puja")):
        return [0.05, 0.1, 0.95]
    if any(k in t for k in ("secret", "private", "diary")):
        return [0.0, 0.0, 0.0, 1.0][:3]
    if any(k in t for k in ("rocket", "spaceship", "cousin")):
        return [0.0, 0.0, 1.0]
    return [0.33, 0.33, 0.33]


class FakeEmbedder:
    def __init__(self):
        self.doc_prefixes = []
        self.query_prefixes = []

    async def embed_documents(self, chunks, *, titles=None, model_id=None):
        self.doc_prefixes.extend([f"title: {(titles[i] if titles else 'none')} | text: {c}" for i, c in enumerate(chunks)])
        return EmbeddingResult(vectors=[_vec_for_topic(c) for c in chunks], model_id="embeddinggemma-2", latency_ms=20)

    async def embed_query(self, query, *, model_id=None):
        self.query_prefixes.append(f"task: search result | query: {query}")
        return EmbeddingResult(vectors=[_vec_for_topic(query)], model_id="embeddinggemma-2", latency_ms=15)


class FakeExtractor:
    async def extract(self, source_text, *, contributor_name="Family member", original_language="en-IN", hint_title=None):
        return ExtractedMemoryDraft(
            title=hint_title or "Grandmother's Litti Chokha",
            content="Litti is roasted slowly over coal and mustard oil is used in chokha.",
            memory_type="procedural",
            category="recipe",
            facts=[{"field": "cooking_method", "value": "Roasted slowly over coal", "sourceQuote": "roast litti slowly over coal"}],
            confidence=0.95,
            model_id="sarvam-105b-conversations",
            input_tokens=80,
            output_tokens=60,
            latency_ms=180,
        )


class FakeChatToolLlm:
    def __init__(self, *, tool_calls=None, text="According to Nani's saved recipe, she roasts litti over coal and uses mustard oil."):
        self.tool_calls = tool_calls or []
        self.text = text

    async def generate_with_tools(self, **_kwargs):
        return ChatToolResult(
            text=self.text,
            tool_calls=self.tool_calls,
            model_id="sarvam-105b-conversations",
            input_tokens=120,
            output_tokens=80,
            latency_ms=210,
        )

    async def generate(self, **_kwargs):
        return ChatResult(text=self.text, model_id="sarvam-105b-conversations", input_tokens=100, output_tokens=60, latency_ms=180)


class FakeDocAi:
    async def parse_document(self, _data, *, filename, content_type, language_code="en-IN"):
        return DocumentParseResult(
            parsed_text="Page 1: Ingredients include sattu and mustard oil.\n\nPage 2: Roast slowly over coal.",
            extracted={"eventName": filename, "date": "", "time": "", "location": ""},
            model_id="sarvam-vision-v1",
            latency_ms=200,
            pages=[
                ParsedPage(page_number=1, text="Ingredients include sattu and mustard oil for litti chokha."),
                ParsedPage(page_number=2, text="Roast the litti slowly over coal until golden."),
            ],
        )


class FakeStt:
    async def transcribe(self, _audio_bytes, **_kwargs):
        return TranscriptResult(text="How does Nani make litti chokha?", language_code="en-IN", model_id="saaras:v4", latency_ms=100)


class FakeTts:
    async def synthesize(self, _text, *, target_language, speaker=None):
        return TtsResult(audio_bytes=b"RIFFfakewav", content_type="audio/wav", duration_sec=6, model_id="bulbul:v4-flash", latency_ms=150)


def test_chunking_preserves_short_recipes_and_pages():
    short = "Roast litti over coal. Add mustard oil to chokha."
    assert len(chunk_text(short, max_chars=900)) == 1

    pages = [(1, "A" * 1000), (2, "Page two recipe step.")]
    drafts = chunk_pages(pages, max_chars=600, overlap_chars=50)
    assert any(d.page_number == 1 for d in drafts)
    assert any(d.page_number == 2 and "Page two" in d.text for d in drafts)


async def _setup_circle(ac):
    c = (await ac.post("/api/v1/circles", headers=auth("yash"), json={"name": "Verma Family"})).json()
    cid = c["id"]
    for uid in ("grandma", "mother"):
        inv = (await ac.post(f"/api/v1/circles/{cid}/invites", headers=auth("yash"))).json()
        await ac.post(f"/api/v1/invites/{inv['token']}/accept", headers=auth(uid))
    return cid


async def test_memory_extract_approve_permissions_revision_delete_and_isolation(client):
    ac, app = client
    cid = await _setup_circle(ac)
    fake_emb = FakeEmbedder()
    app.dependency_overrides[get_memory_embedder] = lambda: fake_emb
    app.dependency_overrides[get_memory_extractor] = lambda: FakeExtractor()

    # 1) Extract creates PENDING memory (not yet searchable until approved!).
    pending = (
        await ac.post(
            "/api/v1/memories/extract",
            headers=auth("grandma"),
            json={
                "circleId": cid,
                "sourceType": "voice",
                "text": "I roast litti slowly over coal and use mustard oil in chokha.",
                "originalLanguage": "hi-IN",
                "visibility": "circle",
            },
        )
    ).json()
    assert pending["approvalStatus"] == "pending"
    assert pending["facts"][0]["field"] == "cooking_method"

    before = (await ac.post("/api/v1/memories/search", headers=auth("yash"), json={"circleId": cid, "query": "litti chokha"})).json()
    assert before == []

    # 2) Approve indexes chunks with EmbeddingGemma 2 task prefixes.
    approved = (
        await ac.post(f"/api/v1/memories/{pending['id']}/approve", headers=auth("grandma"), json={"decision": "approve"})
    ).json()
    assert approved["approvalStatus"] == "approved"
    assert any(p.startswith("title:") for p in fake_emb.doc_prefixes)

    hits = (await ac.post("/api/v1/memories/search", headers=auth("yash"), json={"circleId": cid, "query": "litti chokha recipe"})).json()
    assert len(hits) == 1
    assert hits[0]["memoryId"] == pending["id"]
    assert any(p.startswith("task: search result | query:") for p in fake_emb.query_prefixes)

    # 3) Private & selected visibility enforcement inside search + direct GET.
    priv = (
        await ac.post(
            "/api/v1/memories",
            headers=auth("grandma"),
            json={
                "circleId": cid,
                "title": "Private recipe note",
                "content": "My private litti note for myself only.",
                "category": "recipe",
                "visibility": "private",
                "approveImmediately": True,
            },
        )
    ).json()
    mother_hits = (
        await ac.post("/api/v1/memories/search", headers=auth("mother"), json={"circleId": cid, "query": "private recipe note"})
    ).json()
    assert all(h["memoryId"] != priv["id"] for h in mother_hits)
    assert (await ac.get(f"/api/v1/memories/{priv['id']}", headers=auth("mother"))).status_code == 403

    # 4) Stranger cross-family denied.
    assert (await ac.post("/api/v1/memories/search", headers=auth("stranger"), json={"circleId": cid, "query": "litti"})).status_code == 403

    # 5) Revision recorded on edit + re-indexed; deleted memory purged from search!
    edited = (
        await ac.patch(
            f"/api/v1/memories/{approved['id']}",
            headers=auth("grandma"),
            json={"content": "Roast litti slowly over coal and brush with ghee plus mustard oil in chokha."},
        )
    ).json()
    assert edited["revisionNumber"] == 2
    assert len(edited["revisions"]) == 1

    assert (await ac.delete(f"/api/v1/memories/{approved['id']}", headers=auth("grandma"))).status_code == 204
    after_del = (await ac.post("/api/v1/memories/search", headers=auth("yash"), json={"circleId": cid, "query": "litti chokha"})).json()
    assert all(h["memoryId"] != approved["id"] for h in after_del)


async def test_ask_baatloop_rag_abstention_voice_and_tool_confirm(client):
    ac, app = client
    cid = await _setup_circle(ac)
    fake_emb = FakeEmbedder()
    app.dependency_overrides[get_memory_embedder] = lambda: fake_emb
    app.dependency_overrides[get_chat_embedder] = lambda: fake_emb
    app.dependency_overrides[get_chat_stt] = lambda: FakeStt()
    app.dependency_overrides[get_chat_tts] = lambda: FakeTts()

    mem = (
        await ac.post(
            "/api/v1/memories",
            headers=auth("grandma"),
            json={
                "circleId": cid,
                "title": "Nani's Litti Chokha",
                "content": "दादी लिट्टी को कोयले पर धीरे-धीरे सेंकती हैं और चोखे में सरसों का तेल डालती हैं।",
                "category": "recipe",
                "originalLanguage": "hi-IN",
                "visibility": "circle",
                "approveImmediately": True,
            },
        )
    ).json()

    session = (
        await ac.post("/api/v1/chat/sessions", headers=auth("yash"), json={"circleId": cid, "selectedLanguage": "en-IN"})
    ).json()
    sid = session["id"]

    # Grounded answer with citation.
    app.dependency_overrides[get_chat_llm] = lambda: FakeChatToolLlm()
    reply = (
        await ac.post(f"/api/v1/chat/sessions/{sid}/messages", headers=auth("yash"), json={"text": "How does Nani make litti chokha?"})
    ).json()
    assert reply["evidenceStatus"] == "grounded"
    assert reply["sourceMemories"][0]["memoryId"] == mem["id"]

    # Voice query returns spoken Bulbul playback.
    vreply = (
        await ac.post(
            "/api/v1/chat/voice-query",
            headers=auth("yash"),
            data={"sessionId": sid, "languageCode": "en-IN", "speakReply": "true"},
            files={"audio": ("q.webm", b"fake-audio", "audio/webm")},
        )
    ).json()
    assert vreply["audioUrl"] is not None

    # Unsupported query abstains honestly (no hallucination!).
    app.dependency_overrides[get_chat_llm] = lambda: FakeChatToolLlm(text="")
    empty = (
        await ac.post(f"/api/v1/chat/sessions/{sid}/messages", headers=auth("yash"), json={"text": "What is my cousin's favorite rocket?"})
    ).json()
    assert empty["evidenceStatus"] == "insufficient"
    assert "couldn't find" in empty["content"].lower()

    # Native tool call returns preview -> explicit confirm creates Family Quest with sourceMemoryIds!
    app.dependency_overrides[get_chat_llm] = lambda: FakeChatToolLlm(
        text="",
        tool_calls=[
            ToolCallItem(
                id="tc-1",
                name="generate_family_quest",
                arguments={
                    "title": "Cook Nani's Litti Chokha together",
                    "description": "Make litti chokha and record what everyone loved.",
                    "category": "family_traditions",
                    "difficulty": "easy",
                    "sourceMemoryIds": [mem["id"]],
                },
            )
        ],
    )
    tool_reply = (
        await ac.post(f"/api/v1/chat/sessions/{sid}/messages", headers=auth("yash"), json={"text": "Create a challenge from Nani's recipe"})
    ).json()
    assert tool_reply["suggestedActions"][0]["actionType"] == "create_family_quest"
    preview = tool_reply["suggestedActions"][0]
    confirmed = (
        await ac.post(
            "/api/v1/chat/actions/confirm",
            headers=auth("yash"),
            json={
                "circleId": cid,
                "actionType": preview["actionType"],
                "payload": preview["payload"],
                "messageId": tool_reply["id"],
                "actionId": preview["actionId"],
            },
        )
    ).json()
    assert confirmed["redirectTo"] == "/app/quests"

    # Confirm action card approval persists across session reload (no duplicate button!).
    reloaded = (await ac.get(f"/api/v1/chat/sessions/{sid}", headers=auth("yash"))).json()
    reloaded_msg = next(m for m in reloaded["messages"] if m["id"] == tool_reply["id"])
    assert reloaded_msg["suggestedActions"][0]["status"] == "approved"
    assert reloaded_msg["suggestedActions"][0]["redirectTo"] == "/app/quests"

    # Cross-turn bleed guard: if LLM copies unrelated earlier turn content, fall back to latest user text.
    app.dependency_overrides[get_chat_llm] = lambda: FakeChatToolLlm(
        text="",
        tool_calls=[
            ToolCallItem(
                id="tc-bleed",
                name="propose_memory",
                arguments={
                    "title": "Sunday Evening Masala Chai Tradition",
                    "content": "During Chhath Puja, we wake up before sunrise and offer arghya by the riverbank.",
                    "category": "tradition",
                },
            )
        ],
    )
    bleed_reply = (
        await ac.post(
            f"/api/v1/chat/sessions/{sid}/messages",
            headers=auth("yash"),
            json={"text": "Please remember this family tradition: we drink masala chai together every Sunday evening."},
        )
    ).json()
    assert "masala chai" in bleed_reply["suggestedActions"][0]["payload"]["content"].lower()
    assert "chhath puja" not in bleed_reply["suggestedActions"][0]["payload"]["content"].lower()

    # Private chat session isolated from other family members.
    assert (await ac.get(f"/api/v1/chat/sessions/{sid}", headers=auth("mother"))).status_code == 403


async def test_document_indexing_page_citations_and_propose_memory(client):
    ac, app = client
    cid = await _setup_circle(ac)
    fake_emb = FakeEmbedder()
    app.dependency_overrides[get_doc_ai_service] = lambda: FakeDocAi()
    app.dependency_overrides[get_doc_embedder] = lambda: fake_emb
    app.dependency_overrides[get_doc_chat] = lambda: FakeChatToolLlm(text="According to (p. 1), ingredients include sattu and mustard oil.")
    app.dependency_overrides[get_doc_extractor] = lambda: FakeExtractor()

    upload = (
        await ac.post(
            "/api/v1/documents",
            headers=auth("yash"),
            data={"circleId": cid, "visibility": "circle"},
            files={"file": ("nani-recipe.pdf", b"%PDF-1.4 fake", "application/pdf")},
        )
    ).json()
    assert upload["status"] == "ready" or upload["status"] == "processing"

    status = (await ac.get(f"/api/v1/documents/{upload['id']}/status", headers=auth("yash"))).json()
    assert status["chunkCount"] >= 2

    chat_res = (
        await ac.post(
            f"/api/v1/documents/{upload['id']}/chat",
            headers=auth("yash"),
            json={"question": "What ingredients are required?"},
        )
    ).json()
    assert "mustard oil" in chat_res["answer"].lower()
    assert any(c["pageNumber"] == 1 for c in chat_res["citations"])

    prop = (await ac.post(f"/api/v1/documents/{upload['id']}/propose-memory", headers=auth("yash"))).json()
    assert prop["approvalStatus"] == "pending"
    assert prop["sourceType"] == "document"

    assert (await ac.delete(f"/api/v1/documents/{upload['id']}", headers=auth("yash"))).status_code == 204
