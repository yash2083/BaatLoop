from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthUser, get_current_user
from app.db.session import get_db
from app.models.entities import Conversation, ConversationMember, FamilyMember, Message, Profile
from app.schemas.api import ConversationCreateIn, ConversationOut, LastMessageOut
from app.services.access import require_circle_member, require_conversation_member

router = APIRouter(tags=["conversations"])


async def _serialize_conversation(db: AsyncSession, conv: Conversation) -> ConversationOut:
    member_ids = list(
        (
            await db.execute(
                select(FamilyMember.user_id).where(
                    FamilyMember.circle_id == conv.circle_id,
                    FamilyMember.status == "active",
                )
            )
        )
        .scalars()
        .all()
    )
    last = (
        await db.execute(
            select(Message, Profile)
            .join(Profile, Profile.id == Message.sender_id)
            .where(Message.conversation_id == conv.id, Message.deleted_at.is_(None))
            .order_by(Message.created_at.desc())
            .limit(1)
        )
    ).first()
    last_out: LastMessageOut | None = None
    if last is not None:
        m, prof = last
        snippet = (
            f"Voice message · {m.duration_sec or 0}s"
            if m.message_type == "voice"
            else (m.text_body or "")[:120]
        )
        last_out = LastMessageOut(
            sender_name=prof.display_name or "Member",
            snippet=snippet,
            type="voice" if m.message_type == "voice" else "text",
            created_at=m.created_at.isoformat(),
        )
    return ConversationOut(
        id=conv.id,
        circle_id=conv.circle_id,
        title=conv.title,
        member_ids=member_ids,
        last_message=last_out,
        unread_count=0,
    )


@router.get("/circles/{circle_id}/conversations", response_model=list[ConversationOut])
async def list_conversations(
    circle_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ConversationOut]:
    await require_circle_member(db, circle_id, user.id)
    rows = (
        await db.execute(
            select(Conversation)
            .where(Conversation.circle_id == circle_id)
            .order_by(Conversation.updated_at.desc())
        )
    ).scalars().all()
    return [await _serialize_conversation(db, c) for c in rows]


@router.post("/circles/{circle_id}/conversations", response_model=ConversationOut, status_code=201)
async def create_conversation(
    circle_id: str,
    body: ConversationCreateIn,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    await require_circle_member(db, circle_id, user.id)
    conv = Conversation(circle_id=circle_id, title=body.title.strip(), created_by=user.id)
    db.add(conv)
    await db.flush()
    db.add(ConversationMember(conversation_id=conv.id, user_id=user.id))
    await db.commit()
    return await _serialize_conversation(db, conv)


@router.get("/conversations/{conversation_id}", response_model=ConversationOut)
async def get_conversation(
    conversation_id: str,
    user: AuthUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConversationOut:
    conv, _ = await require_conversation_member(db, conversation_id, user.id)
    return await _serialize_conversation(db, conv)
