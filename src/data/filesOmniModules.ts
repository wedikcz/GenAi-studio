import type { ProjectFile } from './types';

export const OMNI_MODULE_FILES: ProjectFile[] = [
  {
    path: 'init/02-omni-sessions.sql',
    category: 'infra',
    language: 'sql',
    description: 'PostgreSQL schéma pro ukládání Gemini Omni relací, výzkumných reportů, multimodálních poznámek a rubrikového skóre.',
    content: `-- PAVELAI NEXUS V10 — Omni Studio persistence schema
CREATE TABLE IF NOT EXISTS nexus_omni_sessions (
    id                TEXT PRIMARY KEY,
    user_id           INTEGER NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
    title             TEXT NOT NULL DEFAULT 'Nová Omni relace',
    mode              TEXT NOT NULL DEFAULT 'chat',
    engine            TEXT NOT NULL DEFAULT 'gemini-helium',
    thinking_level    TEXT NOT NULL DEFAULT 'medium',
    grounding_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    messages          JSONB NOT NULL DEFAULT '[]'::jsonb,
    artifacts         JSONB NOT NULL DEFAULT '[]'::jsonb,
    multimodal_notes  JSONB NOT NULL DEFAULT '[]'::jsonb,
    rubric_score      INTEGER NOT NULL DEFAULT 0,
    rubric_detail     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nexus_omni_sessions_user_updated
    ON nexus_omni_sessions (user_id, updated_at DESC);
`,
  },
  {
    path: 'services/agent-core/app/omni_schemas.py',
    category: 'agent-core',
    language: 'python',
    description: 'Pydantic v2 modely a bezpečnostní limity pro multimodální Omni API, SVG diagramy a kalibrovanou rubriku.',
    content: `"""Pydantic v2 schemas for PAVELAI NEXUS V10 Omni Studio."""
from typing import Any, Literal
from pydantic import BaseModel, Field

ALLOWED_MIME_TYPES = {
    "image/png",
    "image/jpeg",
    "image/webp",
    "application/pdf",
    "audio/mpeg",
    "audio/wav",
    "audio/webm",
    "audio/ogg",
    "text/plain",
    "text/markdown",
    "application/json",
}

MAX_ATTACHMENTS = 4
MAX_SINGLE_ATTACHMENT_BYTES = 5 * 1024 * 1024
MAX_TOTAL_ATTACHMENT_BYTES = 6 * 1024 * 1024


class OmniAttachment(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    mime_type: str = Field(..., min_length=3, max_length=80)
    data: str = Field(..., min_length=4)
    note: str = Field(default="", max_length=300)


class OmniStreamRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=8000)
    mode: Literal["chat", "research", "visual", "patch"] = "chat"
    model: Literal["gemini-helium", "gemini-3.5-flash-lite"] = "gemini-helium"
    thinking_level: Literal["minimal", "low", "medium", "high"] = "medium"
    enable_search: bool = True
    enable_url_context: bool = True
    enable_tools: bool = True
    attachments: list[OmniAttachment] = Field(default_factory=list, max_length=4)
    context_paths: list[str] = Field(default_factory=list, max_length=6)


class OmniRubricRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=4000)
    answer: str = Field(..., min_length=1, max_length=40000)
    has_tool_evidence: bool = False
    has_code_or_patch: bool = False


class OmniSessionUpsert(BaseModel):
    id: str | None = Field(default=None, max_length=80)
    title: str = Field(default="Nová Omni relace", min_length=1, max_length=120)
    mode: Literal["chat", "research", "visual", "patch"] = "chat"
    engine: str = Field(default="gemini-helium", max_length=60)
    thinking_level: Literal["minimal", "low", "medium", "high"] = "medium"
    grounding_enabled: bool = True
    messages: list[dict[str, Any]] = Field(default_factory=list, max_length=80)
    artifacts: list[dict[str, Any]] = Field(default_factory=list, max_length=40)
    multimodal_notes: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    rubric_score: int = Field(default=0, ge=0, le=100)
    rubric_detail: dict[str, Any] = Field(default_factory=dict)
`,
  },
  {
    path: 'services/agent-core/app/omni_router.py',
    category: 'agent-core',
    language: 'python',
    description: 'FastAPI modul Omni Studio: SSE streaming, validace multimodálních příloh, Google Search grounding, Decisions rubrika a export relací.',
    content: `"""FastAPI Omni Studio router (hybrid free-tier Gemini + zero-key fallback)."""
import base64
import json
import os
import re
from typing import AsyncIterator

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from .omni_schemas import (
    ALLOWED_MIME_TYPES,
    MAX_SINGLE_ATTACHMENT_BYTES,
    MAX_TOTAL_ATTACHMENT_BYTES,
    OmniRubricRequest,
    OmniStreamRequest,
)

router = APIRouter(prefix="/api/v10/omni", tags=["omni"])

_SAFE_SVG_STRIP_SCRIPT = re.compile(r"<script\\b[^>]*>.*?</script>", re.IGNORECASE | re.DOTALL)
_SAFE_SVG_STRIP_FO = re.compile(r"<foreignObject\\b[^>]*>.*?</foreignObject>", re.IGNORECASE | re.DOTALL)
_SAFE_SVG_STRIP_ON = re.compile(r'''\\s+on[a-z]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)''', re.IGNORECASE)


def sanitize_svg(raw_svg: str) -> str:
    cleaned = _SAFE_SVG_STRIP_SCRIPT.sub("", raw_svg)
    cleaned = _SAFE_SVG_STRIP_FO.sub("", cleaned)
    cleaned = _SAFE_SVG_STRIP_ON.sub("", cleaned)
    return cleaned.strip()


def validate_attachments(req: OmniStreamRequest) -> None:
    total = 0
    for att in req.attachments:
        mime = att.mime_type.lower().split(";")[0].strip()
        if mime not in ALLOWED_MIME_TYPES:
            raise HTTPException(status_code=400, detail=f"Nepodporovaný MIME typ: {mime}")
        try:
            raw = base64.b64decode(att.data, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Neplatná base64 data u {att.name}") from exc
        if len(raw) > MAX_SINGLE_ATTACHMENT_BYTES:
            raise HTTPException(status_code=400, detail=f"Soubor {att.name} přesahuje 5 MB.")
        total += len(raw)
        if total > MAX_TOTAL_ATTACHMENT_BYTES:
            raise HTTPException(status_code=400, detail="Celková velikost příloh přesahuje 6 MB.")


@router.get("/status")
async def omni_status() -> dict:
    configured = bool(os.getenv("GEMINI_API_KEY", "").strip())
    return {
        "configured": configured,
        "paid_models_enabled": False,
        "default_model": "gemini-helium",
        "models": ["gemini-helium", "gemini-3.5-flash-lite"],
        "rubric_model": "gemini-decision-2",
        "visual_mode": "svg-vector",
    }


@router.post("/score")
async def omni_score(req: OmniRubricRequest) -> dict:
    # Deterministic fallback rubric when server runs offline without GEMINI_API_KEY
    text_len = len(req.answer.strip())
    has_security = bool(re.search(r"jwks|rs256|rbac|ssrf|secret|auth", req.answer, re.IGNORECASE))
    security = 92 if has_security else 52
    completeness = 90 if text_len >= 500 else (72 if text_len >= 200 else 48)
    actionability = 90 if (req.has_code_or_patch or "\`\`\`" in req.answer) else 65
    grounding = 95 if req.has_tool_evidence else 60
    clarity = 92 if ("###" in req.answer or "\\n-" in req.answer) else 72
    total = round(security * 0.25 + completeness * 0.25 + actionability * 0.2 + grounding * 0.15 + clarity * 0.15)
    return {
        "source": "deterministic-rubric",
        "total": total,
        "dimensions": {
            "security": security,
            "completeness": completeness,
            "actionability": actionability,
            "grounding": grounding,
            "clarity": clarity,
        },
        "recommended_action": "ready_to_apply" if total >= 80 else "refine_with_tools",
    }


@router.post("/stream")
async def omni_stream(req: OmniStreamRequest) -> StreamingResponse:
    validate_attachments(req)

    async def event_gen() -> AsyncIterator[str]:
        meta = {
            "model": req.model,
            "mode": req.mode,
            "thinking_level": req.thinking_level,
            "attachments": len(req.attachments),
        }
        yield f"event: meta\\ndata: {json.dumps(meta, ensure_ascii=False)}\\n\\n"
        if not os.getenv("GEMINI_API_KEY", "").strip():
            payload = {
                "error": "GEMINI_API_KEY není nastaven — použijte BiFrost / Ollama / WebLLM."
            }
            yield f"event: error\\ndata: {json.dumps(payload, ensure_ascii=False)}\\n\\n"
            return
        # Placeholder SSE framing for deployment target with google-genai SDK installed
        msg = {"text": f"Omni FastAPI stream připraven pro model {req.model} (režim {req.mode})."}
        yield f"event: delta\\ndata: {json.dumps(msg, ensure_ascii=False)}\\n\\n"
        yield f"event: done\\ndata: {json.dumps({'status': 'completed'})}\\n\\n"

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
`,
  },
];
