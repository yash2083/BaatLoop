import re
from dataclasses import dataclass


@dataclass(frozen=True)
class ChunkDraft:
    text: str
    chunk_index: int
    page_number: int | None = None
    timestamp_start: float | None = None
    timestamp_end: float | None = None


def chunk_text(
    text: str,
    *,
    max_chars: int = 900,
    overlap_chars: int = 120,
    page_number: int | None = None,
    start_index: int = 0,
) -> list[ChunkDraft]:
    """Document-aware chunking that keeps short recipes/memories intact as one chunk."""
    cleaned = text.strip()
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [ChunkDraft(text=cleaned, chunk_index=start_index, page_number=page_number)]

    paragraphs = [p.strip() for p in re.split(r"\n{2,}", cleaned) if p.strip()]
    chunks: list[ChunkDraft] = []
    current = ""
    idx = start_index

    for para in paragraphs:
        candidate = f"{current}\n\n{para}".strip() if current else para
        if len(candidate) <= max_chars:
            current = candidate
            continue
        if current:
            chunks.append(ChunkDraft(text=current, chunk_index=idx, page_number=page_number))
            idx += 1
            tail = current[-overlap_chars:].strip() if overlap_chars > 0 else ""
            current = f"{tail}\n\n{para}".strip() if tail and len(tail) + len(para) + 2 <= max_chars else ""
        if not current:
            if len(para) <= max_chars:
                current = para
            else:
                # Split oversized paragraph on sentence boundaries.
                sentences = re.split(r"(?<=[.!?।])\s+", para)
                buf = ""
                for sent in sentences:
                    scand = f"{buf} {sent}".strip() if buf else sent
                    if len(scand) <= max_chars:
                        buf = scand
                    else:
                        if buf:
                            chunks.append(ChunkDraft(text=buf, chunk_index=idx, page_number=page_number))
                            idx += 1
                        buf = sent[:max_chars]
                current = buf

    if current:
        chunks.append(ChunkDraft(text=current, chunk_index=idx, page_number=page_number))
    return chunks


def chunk_pages(
    pages: list[tuple[int, str]],
    *,
    max_chars: int = 900,
    overlap_chars: int = 100,
) -> list[ChunkDraft]:
    """Chunk parsed document pages while preserving exact page_number citations."""
    out: list[ChunkDraft] = []
    idx = 0
    for page_num, text in pages:
        drafts = chunk_text(
            text,
            max_chars=max_chars,
            overlap_chars=overlap_chars,
            page_number=page_num,
            start_index=idx,
        )
        out.extend(drafts)
        idx += len(drafts)
    return out
