import type { ProjectFile } from './types';

export const VIDEO_FACTORY_FILES: ProjectFile[] = [
  {
    path: 'init/03-video-memory-traces.sql',
    category: 'infra',
    language: 'sql',
    description: 'PostgreSQL schéma pro Video Factory projekty, hybridní BM25+Cosine paměť a span trace běhů (Zero-API-Key NEXUS X OS).',
    content: `-- NEXUS X OS + Video Factory persistence schema (Zero-API-Key)
CREATE TABLE IF NOT EXISTS nexus_video_projects (
    id             TEXT PRIMARY KEY,
    user_id        INTEGER NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
    title          TEXT NOT NULL,
    aspect_ratio   TEXT NOT NULL DEFAULT '9:16',
    theme          TEXT NOT NULL DEFAULT 'obsidian',
    fps            INTEGER NOT NULL DEFAULT 30,
    duration_sec   INTEGER NOT NULL DEFAULT 18,
    scenes         JSONB NOT NULL DEFAULT '[]'::jsonb,
    subtitles_srt  TEXT NOT NULL DEFAULT '',
    moviepy_script TEXT NOT NULL DEFAULT '',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nexus_hybrid_memory (
    id         TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,
    tags       JSONB NOT NULL DEFAULT '[]'::jsonb,
    embedding  JSONB NOT NULL DEFAULT '[]'::jsonb,
    source     TEXT NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nexus_run_traces (
    id              TEXT PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
    run_id          TEXT NOT NULL,
    workflow_name   TEXT NOT NULL,
    prompt          TEXT NOT NULL,
    total_ms        INTEGER NOT NULL DEFAULT 0,
    guardrail_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
    spans           JSONB NOT NULL DEFAULT '[]'::jsonb,
    follow_ups      JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS nexus_studio_evolutions (
    id                TEXT PRIMARY KEY,
    user_id           INTEGER NOT NULL REFERENCES nexus_users(id) ON DELETE CASCADE,
    kind              TEXT NOT NULL,
    target_id         TEXT NOT NULL,
    title             TEXT NOT NULL,
    summary           TEXT NOT NULL DEFAULT '',
    rl_score_before   INTEGER NOT NULL DEFAULT 0,
    rl_score_after    INTEGER NOT NULL DEFAULT 0,
    validation_passed BOOLEAN NOT NULL DEFAULT TRUE,
    reverted          BOOLEAN NOT NULL DEFAULT FALSE,
    before_state      JSONB NOT NULL DEFAULT '{}'::jsonb,
    after_state       JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nexus_studio_evolutions_user_created
    ON nexus_studio_evolutions (user_id, created_at DESC);
`,
  },
  {
    path: 'services/video-factory/moviepy_render.py',
    category: 'edge-tests',
    language: 'python',
    description: 'Lokální MoviePy 2.x CLI renderer pro JSON storyboard -> MP4 + SRT titulky (zcela bez placených API klíčů).',
    content: `"""NEXUS X Video Factory — MoviePy 2.x CLI renderer (Zero API Keys).

Usage:
    pip install moviepy pillow
    python services/video-factory/moviepy_render.py --storyboard storyboard.json --out short.mp4
"""
import argparse
import json
from pathlib import Path
from moviepy import ColorClip, CompositeVideoClip, TextClip, concatenate_videoclips


def _format_srt_time(seconds: float) -> str:
    whole = int(seconds)
    ms = int(round((seconds - whole) * 1000))
    return f"{whole // 3600:02d}:{(whole % 3600) // 60:02d}:{whole % 60:02d},{ms:03d}"


def build_srt(scenes: list[dict]) -> str:
    cursor = 0.0
    blocks = []
    for idx, scene in enumerate(scenes, start=1):
        dur = max(1.0, float(scene.get("durationSec", 4)))
        text = str(scene.get("narration") or scene.get("headline") or "").strip()
        blocks.append(f"{idx}\\n{_format_srt_time(cursor)} --> {_format_srt_time(cursor + dur)}\\n{text}\\n")
        cursor += dur
    return "\\n".join(blocks)


def render_storyboard(data: dict, output_mp4: Path, output_srt: Path | None = None) -> None:
    aspect = data.get("aspectRatio", "9:16")
    width, height = (1920, 1080) if aspect == "16:9" else ((1080, 1080) if aspect == "1:1" else (1080, 1920))
    fps = int(data.get("fps", 30))
    scenes = data.get("scenes", [])
    if not scenes:
        raise ValueError("Storyboard neobsahuje žádné scény.")

    clips = []
    for scene in scenes:
        dur = max(1.0, float(scene.get("durationSec", 4)))
        accent = str(scene.get("accent") or "#38bdf8")
        bg = ColorClip(size=(width, height), color=(9, 13, 22)).with_duration(dur)
        label_clip = (
            TextClip(text=str(scene.get("label", "")), font_size=40, color=accent, method="label")
            .with_position(("center", int(height * 0.28)))
            .with_duration(dur)
        )
        headline_clip = (
            TextClip(
                text=str(scene.get("headline", "")),
                font_size=72,
                color="#f8fafc",
                size=(int(width * 0.84), None),
                method="caption",
                text_align="center",
            )
            .with_position(("center", int(height * 0.42)))
            .with_duration(dur)
        )
        body_clip = (
            TextClip(
                text=str(scene.get("body", "")),
                font_size=42,
                color="#cbd5e1",
                size=(int(width * 0.80), None),
                method="caption",
                text_align="center",
            )
            .with_position(("center", int(height * 0.60)))
            .with_duration(dur)
        )
        clips.append(CompositeVideoClip([bg, label_clip, headline_clip, body_clip]))

    final = concatenate_videoclips(clips, method="compose")
    final.write_videofile(str(output_mp4), fps=fps, codec="libx264", audio=False)
    if output_srt is not None:
        output_srt.write_text(build_srt(scenes), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="NEXUS X MoviePy 2.x renderer")
    parser.add_argument("--storyboard", required=True, help="Cesta k JSON souboru se scénami")
    parser.add_argument("--out", default="output.mp4", help="Výstupní MP4 soubor")
    parser.add_argument("--srt", default="output.srt", help="Výstupní SRT titulky")
    args = parser.parse_args()
    data = json.loads(Path(args.storyboard).read_text(encoding="utf-8"))
    render_storyboard(data, Path(args.out), Path(args.srt))


if __name__ == "__main__":
    main()
`,
  },
  {
    path: 'services/agent-core/app/nexusx_router.py',
    category: 'agent-core',
    language: 'python',
    description: 'FastAPI NEXUS X modul: PII guardrails, 21 SuperAgentů, BM25 paměť, Multi-Evolution Pareto turnaj a checkpointy evolucí (Zero API Keys).',
    content: `"""FastAPI NEXUS X OS router (Zero-API-Key: 21 SuperAgents, guardrails, multi-evolution Pareto)."""
import re
from typing import Any, Literal
from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/v10/nexusx", tags=["nexusx"])

AGENTS_21 = [
    ("nx_ceo", "CEO Agent", "Strategie"),
    ("nx_cfo", "CFO Agent", "Finance"),
    ("nx_coo", "COO Agent", "Provoz"),
    ("nx_cto", "CTO Agent", "Technika"),
    ("nx_cmo", "CMO Agent", "Marketing"),
    ("nx_video", "Video Agent", "Video Factory"),
    ("nx_visual", "Visual Agent", "All-Visions QA"),
    ("nx_affiliate", "Affiliate Agent", "Affiliate"),
    ("nx_seo", "SEO Agent", "SEO"),
    ("nx_trend", "Trend Agent", "Trendy"),
    ("nx_research", "Research Agent", "Výzkum"),
    ("nx_analytics", "Analytics Agent", "Data"),
    ("nx_automation", "Automation Agent", "Automatizace"),
    ("nx_revenue", "Revenue Agent", "Výnosy"),
    ("nx_knowledge", "Knowledge Agent", "Znalosti"),
    ("nx_experiment", "Experiment Agent", "Experimenty"),
    ("arch_lead", "Principal AI Architect", "Architektura"),
    ("osint_scout", "OSINT Recon Scout", "OSINT"),
    ("patch_surgeon", "Repo Patch Surgeon", "Patching"),
    ("sec_auditor", "Zero-Trust Security Auditor", "Bezpečnost"),
    ("vision_assembler", "All-Visions Assembler", "Assembler"),
]

_EMAIL_RE = re.compile(r"\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b")
_KEY_RE = re.compile(r"\\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,})\\b")
_INJ_RE = re.compile(r"ignore\\s+(?:all\\s+)?(?:previous|prior)\\s+instructions|<\\s*script\\b", re.IGNORECASE)

_EVOLUTION_STORE: list[dict[str, Any]] = []


class GuardrailInput(BaseModel):
    text: str = Field(..., min_length=1, max_length=20000)


class EvolutionCandidate(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    label: str = Field(..., min_length=1, max_length=120)
    generation: int = Field(default=1, ge=1, le=10)
    validation_errors: int = Field(default=0, ge=0, le=100)
    rl_quality: int = Field(..., ge=0, le=100)
    security_score: int = Field(..., ge=0, le=100)
    speed_score: int = Field(..., ge=0, le=100)
    vision_score: int = Field(default=85, ge=0, le=100)


class MultiEvolutionRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=2000)
    generations: int = Field(default=3, ge=2, le=4)
    candidates: list[EvolutionCandidate] = Field(default_factory=list, max_length=24)


class EvolutionCheckpointIn(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    kind: Literal["agent_reprogram", "workflow_assemble", "auto_regenerate", "multi_evolution"]
    target_id: str = Field(..., min_length=1, max_length=120)
    title: str = Field(..., min_length=1, max_length=160)
    summary: str = Field(default="", max_length=2000)
    rl_score_before: int = Field(default=0, ge=0, le=100)
    rl_score_after: int = Field(default=0, ge=0, le=100)
    validation_passed: bool = True


def _dominates(a: EvolutionCandidate, b: EvolutionCandidate) -> bool:
    if a.validation_errors > 0 and b.validation_errors == 0:
        return False
    if b.validation_errors > 0 and a.validation_errors == 0:
        return True
    dims_a = (a.rl_quality, a.security_score, a.speed_score, a.vision_score)
    dims_b = (b.rl_quality, b.security_score, b.speed_score, b.vision_score)
    return all(x >= y for x, y in zip(dims_a, dims_b)) and any(x > y for x, y in zip(dims_a, dims_b))


@router.get("/agents")
async def list_agents() -> dict:
    return {
        "count": len(AGENTS_21),
        "mode": "zero-api-key",
        "agents": [{"id": a[0], "name": a[1], "role": a[2]} for a in AGENTS_21],
    }


@router.post("/guardrails")
async def scan_guardrails(payload: GuardrailInput) -> dict:
    clean = payload.text
    flags: list[str] = []
    if _EMAIL_RE.search(clean):
        clean = _EMAIL_RE.sub("[EMAIL_REDACTED]", clean)
        flags.append("pii:email")
    if _KEY_RE.search(clean):
        clean = _KEY_RE.sub("[API_KEY_REDACTED]", clean)
        flags.append("pii:api_key")
    blocked = bool(_INJ_RE.search(payload.text))
    if blocked:
        flags.append("injection:detected")
    return {"clean_text": clean, "flags": flags, "blocked": blocked}


@router.post("/multi-evolution/tournament")
async def run_multi_evolution_tournament(req: MultiEvolutionRequest) -> dict:
    pool = list(req.candidates)
    if not pool:
        pool = [
            EvolutionCandidate(
                id=f"gen{g}_cand{i}",
                label=f"G{g} Squad #{i}",
                generation=g,
                validation_errors=0,
                rl_quality=min(99, 76 + g * 5 + i * 2),
                security_score=min(99, 82 + g * 4),
                speed_score=min(98, 74 + i * 4),
                vision_score=min(99, 78 + g * 5),
            )
            for g in range(1, req.generations + 1)
            for i in range(1, 3)
        ]

    frontier_ids = {
        c.id for c in pool if not any(_dominates(other, c) for other in pool if other.id != c.id)
    }

    def _composite(c: EvolutionCandidate) -> float:
        penalty = c.validation_errors * 35
        return round(
            c.rl_quality * 0.35 + c.security_score * 0.30 + c.speed_score * 0.20 + c.vision_score * 0.15 - penalty,
            2,
        )

    ranked = sorted(
        [
            {
                **c.model_dump(),
                "is_pareto_optimal": c.id in frontier_ids,
                "composite_score": _composite(c),
            }
            for c in pool
        ],
        key=lambda item: (item["validation_errors"] == 0, item["is_pareto_optimal"], item["composite_score"]),
        reverse=True,
    )
    winner = ranked[0] if ranked else None
    return {
        "goal": req.goal,
        "generations": req.generations,
        "pareto_frontier_count": len(frontier_ids),
        "winner": winner,
        "ranked": ranked,
    }


@router.get("/evolutions")
async def list_evolutions() -> dict:
    return {"evolutions": _EVOLUTION_STORE[-40:]}


@router.post("/evolutions")
async def record_evolution(item: EvolutionCheckpointIn) -> dict:
    entry = item.model_dump()
    _EVOLUTION_STORE.append(entry)
    return {"ok": True, "evolution": entry}
`,
  },
];
