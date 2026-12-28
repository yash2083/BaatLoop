"""Allowlisted native tool registry for Ask BaatLoop (Sarvam 105B Conversations /v2)."""

from typing import Any

ASK_BAATLOOP_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_family_memories",
            "description": (
                "Search approved family memories and indexed family documents inside the user's circle. "
                "Always call this before answering any family-specific question about recipes, traditions, stories, people, or past events."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Natural-language search query."},
                    "category": {
                        "type": "string",
                        "enum": ["recipe", "tradition", "story", "event", "person", "fact", "document", "other"],
                        "description": "Optional category filter.",
                    },
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "generate_family_quest",
            "description": (
                "Prepare a preview card for a new Family Quest grounded in retrieved family memories. "
                "Never creates the quest directly; the user confirms the preview first."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "description": {"type": "string"},
                    "category": {
                        "type": "string",
                        "enum": [
                            "childhood_stories",
                            "family_traditions",
                            "daily_connection",
                            "generational_learning",
                            "family_trivia",
                            "creativity_activities",
                        ],
                    },
                    "questType": {"type": "string", "enum": ["daily", "weekly", "group", "individual"]},
                    "difficulty": {"type": "string", "enum": ["easy", "medium", "deep"]},
                    "instructions": {"type": "array", "items": {"type": "string"}},
                    "sourceMemoryIds": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["title", "description", "category"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "propose_memory",
            "description": (
                "Propose saving a new structured family memory for explicit user review and approval. "
                "Use when the user explicitly asks to remember or save a family recipe, story, tradition, or fact. "
                "CRITICAL: Copy `content` strictly from the user's CURRENT message ONLY — never reuse text from earlier conversation turns."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "content": {"type": "string"},
                    "memoryType": {"type": "string", "enum": ["episodic", "semantic", "procedural"]},
                    "category": {
                        "type": "string",
                        "enum": ["recipe", "tradition", "story", "event", "person", "fact", "document", "other"],
                    },
                    "visibility": {"type": "string", "enum": ["private", "selected", "circle"]},
                },
                "required": ["title", "content"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_three_generations_activity",
            "description": (
                "Prepare a preview card for a Three Generations question activity across family members. "
                "The user confirms before creation."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "question": {"type": "string"},
                    "category": {
                        "type": "string",
                        "enum": [
                            "childhood_memories",
                            "love_relationships",
                            "career_ambitions",
                            "happiness_and_life",
                            "family_traditions",
                            "technology_society",
                            "parenting_education",
                            "festivals_celebrations",
                            "life_lessons",
                            "dreams_aspirations",
                            "custom",
                        ],
                    },
                },
                "required": ["question"],
            },
        },
    },
]

# Bulbul v4 Flash verified supported spoken languages.
BULBUL_SUPPORTED_LANGUAGES = frozenset(
    {"en-IN", "hi-IN", "bn-IN", "gu-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"}
)
