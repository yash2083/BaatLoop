from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ForbiddenError, NotFoundError
from app.models.entities import Conversation, FamilyCircle, FamilyMember, Message
from app.services.sarvam.client import ai_actor_circle_var


async def require_circle_member(db: AsyncSession, circle_id: str, user_id: str) -> FamilyMember:
    circle = await db.get(FamilyCircle, circle_id)
    if circle is None or circle.archived_at is not None:
        raise NotFoundError("Circle not found.")
    result = await db.execute(
        select(FamilyMember).where(
            FamilyMember.circle_id == circle_id,
            FamilyMember.user_id == user_id,
            FamilyMember.status == "active",
        )
    )
    member = result.scalar_one_or_none()
    if member is None:
        raise ForbiddenError("You are not a member of this family circle.")
    ai_actor_circle_var.set(circle_id)
    return member


async def require_circle_admin(db: AsyncSession, circle_id: str, user_id: str) -> FamilyMember:
    member = await require_circle_member(db, circle_id, user_id)
    if member.role not in ("owner", "admin"):
        raise ForbiddenError("Only circle admins can perform this action.")
    return member


async def require_conversation_member(
    db: AsyncSession, conversation_id: str, user_id: str
) -> tuple[Conversation, FamilyMember]:
    conv = await db.get(Conversation, conversation_id)
    if conv is None:
        raise NotFoundError("Conversation not found.")
    member = await require_circle_member(db, conv.circle_id, user_id)
    return conv, member


async def require_message_member(
    db: AsyncSession, message_id: str, user_id: str
) -> tuple[Message, Conversation, FamilyMember]:
    msg = await db.get(Message, message_id)
    if msg is None or msg.deleted_at is not None:
        raise NotFoundError("Message not found.")
    conv, member = await require_conversation_member(db, msg.conversation_id, user_id)
    return msg, conv, member
