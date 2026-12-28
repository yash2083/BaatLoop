from fastapi import APIRouter

from app.api.v1 import (
    auth,
    calls,
    chains,
    challenge,
    chat,
    circles,
    connection,
    conversations,
    dev,
    documents,
    dubbing,
    health,
    invites,
    learning,
    media,
    memories,
    messages,
    nudges,
    profile,
    quests,
    settings,
    three_generations,
    voice_agent,
    voice_calls,
    whatsapp,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(profile.router)
api_router.include_router(circles.router)
api_router.include_router(invites.router)
api_router.include_router(conversations.router)
api_router.include_router(chains.router)
api_router.include_router(calls.router)
api_router.include_router(nudges.router)
api_router.include_router(learning.router)
api_router.include_router(connection.router)
api_router.include_router(messages.router)
api_router.include_router(memories.router)
api_router.include_router(chat.router)
api_router.include_router(quests.router)
api_router.include_router(three_generations.router)
api_router.include_router(challenge.router)
api_router.include_router(documents.router)
api_router.include_router(dubbing.router)
api_router.include_router(media.router)
api_router.include_router(settings.router)
api_router.include_router(voice_agent.router)
api_router.include_router(voice_calls.router)
api_router.include_router(whatsapp.router)
api_router.include_router(dev.router)
