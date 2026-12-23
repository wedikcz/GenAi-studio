import type { ProjectFile } from './types';

const DOCKERIGNORE = `.git
.venv
__pycache__
*.pyc
.ruff_cache
.env
.env.*
`;

export const AGENT_CORE_FILES: ProjectFile[] = [
  {
    path: 'services/agent-core/pyproject.toml',
    category: 'agent-core',
    language: 'toml',
    description: 'Závislosti pro FastAPI v10, PyJWT RS256, Argon2id, LangGraph 1.2 a MCP SDK v2.3+.',
    content: `[project]
name = "ship-agent-core"
version = "0.1.0"
requires-python = ">=3.13"
dependencies = [
    "fastapi[standard]>=0.162.0",
    "uvicorn[standard]>=0.34.0",
    "pydantic>=2.10.0",
    "pydantic-settings>=2.7.0",
    "httpx>=0.28.0",
    "pyyaml>=6.0.2",
    "pyjwt[crypto]>=2.12.0",
    "pwdlib[argon2]>=0.2.1",
    "redis>=5.2.0",
    "langchain[mcp]>=1.4.0",
    "langchain-openai>=0.3.0",
    "langgraph>=1.2.0",
    "langgraph-checkpoint-postgres>=3.1.1",
    "psycopg[binary,pool]>=3.2.0",
    "mcp>=2.3.0",
    "e2b>=2.68.0",
]
`,
  },
  {
    path: 'services/agent-core/.dockerignore',
    category: 'agent-core',
    language: 'text',
    description: 'Vynechání .venv a lokálních artefaktů z Docker build kontextu.',
    content: DOCKERIGNORE,
  },
  {
    path: 'services/agent-core/Dockerfile',
    category: 'agent-core',
    language: 'dockerfile',
    description: 'Multi-stage produkční build přes uv bez root oprávnění.',
    content: `# syntax=docker/dockerfile:1
FROM python:3.13-slim AS builder

COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv

ENV UV_COMPILE_BYTECODE=1 \\
    UV_LINK_MODE=copy \\
    UV_PYTHON_DOWNLOADS=never

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \\
    uv sync --locked --no-dev --no-install-project

COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv \\
    uv sync --locked --no-dev --no-editable


FROM python:3.13-slim AS runtime

RUN groupadd --gid 10002 appuser && \\
    useradd --uid 10002 --gid 10002 --shell /usr/sbin/nologin appuser && \\
    mkdir -p /etc/agentgateway /opt/mcp-plugins /etc/ship-keys && \\
    chown -R appuser:appuser /etc/agentgateway /opt/mcp-plugins

WORKDIR /app
COPY --from=builder --chown=appuser:appuser /app/.venv /app/.venv
COPY --from=builder --chown=appuser:appuser /app/app /app/app

ENV PATH="/app/.venv/bin:$PATH" \\
    PYTHONUNBUFFERED=1 \\
    LANGGRAPH_STRICT_MSGPACK=true

USER appuser
EXPOSE 8080

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
`,
  },
  {
    path: 'services/agent-core/app/__init__.py',
    category: 'agent-core',
    language: 'python',
    description: 'Inicializace Python balíčku app.',
    content: '',
  },
  {
    path: 'services/agent-core/app/config.py',
    category: 'agent-core',
    language: 'python',
    description: 'Konfigurace lokálních providerů, RS256 klíčů, Auth TTL a E2B sandboxu.',
    content: `import os
from pathlib import Path
from pydantic_settings import BaseSettings

os.environ.setdefault("LANGGRAPH_STRICT_MSGPACK", "true")


class Settings(BaseSettings):
    ai_provider_mode: str = "bifrost"
    bifrost_base_url: str = "http://bifrost:8080/v1"
    ollama_base_url: str = "http://ollama:11434/v1"
    vllm_internal_url: str = "http://vllm-core:8000"
    llamacpp_base_url: str = "http://llamacpp:8080/v1"
    localai_base_url: str = "http://localai:8080/v1"
    default_model: str = "ollama/qwen3.5:latest"

    free_tier_base_url: str = ""
    free_tier_api_key: str = ""
    free_tier_model: str = ""

    # Open-GenAI Brain (zero commercial keys; unified via BiFrost OpenAI-compatible /v1)
    # Modes: local_only | hybrid_cascade | task_router | free_tier_first
    brain_mode: str = "hybrid_cascade"
    brain_reasoning_effort: str = "medium"
    brain_enable_prompt_cache: bool = True
    brain_cache_ttl_sec: int = 300
    brain_daily_token_budget: int = 500000
    brain_max_cost_usd_day: float = 0.0
    brain_failover_threshold: int = 2
    brain_failover_cooldown_sec: int = 120

    auth_max_failed_attempts: int = 5
    auth_lockout_sec: int = 300
    ws_ticket_ttl_sec: int = 30

    mcp_gateway_url: str = "http://agentgateway:3000/mcp"
    gateway_config_path: Path = Path("/etc/agentgateway/config.yaml")
    plugins_dir: Path = Path("/opt/mcp-plugins")

    database_url: str
    valkey_url: str

    jwt_secret_key: str
    jwt_algorithm: str = "HS256"
    jwt_issuer: str = "ship-agent-core"
    jwt_audience: str = "ship-v10"
    jwt_private_key_path: Path = Path("/etc/ship-keys/jwt_private.pem")
    jwt_public_key_path: Path = Path("/etc/ship-keys/jwt_public.pem")
    jwt_jwks_path: Path = Path("/etc/agentgateway/jwks.json")
    jwt_key_id: str = "ship-rs256-1"

    access_token_ttl_sec: int = 900
    refresh_token_ttl_sec: int = 604800
    scoped_token_ttl_sec: int = 120
    session_cookie_name: str = "ship_session"
    cookie_secure: bool = False
    webhook_hmac_secret: str
    edge_origin_secret: str = ""

    bootstrap_admin_user: str = "captain"
    bootstrap_admin_password: str = ""

    e2b_api_key: str = ""
    e2b_api_url: str = ""
    e2b_sandbox_url: str = ""
    require_human_approval_for_new_mcp: bool = True
    circuit_breaker_max_failures: int = 3
    circuit_breaker_window_sec: int = 900


settings = Settings()
`,
  },
  {
    path: 'services/agent-core/app/auth.py',
    category: 'agent-core',
    language: 'python',
    description: 'Argon2id, RS256 JWT, rotace refresh tokenů, Session Auth, Scoped tokeny a HMAC Webhooky.',
    content: `import hashlib
import hmac
import json
import secrets
import time
import uuid
import logging
from dataclasses import dataclass
from typing import Iterable

import jwt
from fastapi import Depends, HTTPException, Request, WebSocket, status
from pwdlib import PasswordHash
from redis.asyncio import Redis

from app.config import settings

password_hasher = PasswordHash.recommended()
audit_log = logging.getLogger("nexus.audit")


@dataclass
class AuthPrincipal:
    sub: str
    roles: list[str]
    scopes: list[str]
    token_type: str
    jti: str
    exp: int
    session_id: str | None = None


class AuthManager:
    def __init__(self, valkey: Redis):
        self.valkey = valkey

    @staticmethod
    def _audit(event: str, actor: str, outcome: str, **meta: str | int | bool) -> None:
        # Never log passwords, refresh tokens, private keys, or full Authorization headers.
        audit_log.info(json.dumps({
            "event": event,
            "actor": actor,
            "outcome": outcome,
            "ts": int(time.time()),
            **meta,
        }))

    @staticmethod
    def hash_password(plain: str) -> str:
        return password_hasher.hash(plain)

    @staticmethod
    def verify_password(plain: str, hashed: str) -> bool:
        return password_hasher.verify(plain, hashed)

    async def ensure_bootstrap_user(self) -> None:
        key = f"auth:user:{settings.bootstrap_admin_user}"
        if not await self.valkey.exists(key):
            if not settings.bootstrap_admin_password or settings.bootstrap_admin_password.startswith("replace_with_"):
                logger.warning("BOOTSTRAP_ADMIN_PASSWORD neni nastaven — vychozi admin ucet nebyl vytvoren (fail-closed).")
                return
            await self.valkey.hset(
                key,
                mapping={
                    "password_hash": self.hash_password(settings.bootstrap_admin_password),
                    "roles": json.dumps(["admin", "operator"]),
                    "scopes": json.dumps([
                        "chat:read", "chat:write", "mcp:reprogram",
                        "osint:run", "web3:read", "web3:sign", "admin",
                    ]),
                    "disabled": "0",
                },
            )

    async def _is_locked_out(self, username: str) -> bool:
        return bool(await self.valkey.exists(f"auth:lock:{username}"))

    async def _record_auth_failure(self, username: str) -> None:
        key = f"auth:fail:{username}"
        fails = await self.valkey.incr(key)
        await self.valkey.expire(key, settings.auth_lockout_sec)
        if fails >= settings.auth_max_failed_attempts:
            await self.valkey.set(f"auth:lock:{username}", "1", ex=settings.auth_lockout_sec)
            self._audit("auth.lockout", username, "locked", attempts=int(fails))

    async def authenticate_user(self, username: str, password: str) -> dict | None:
        if await self._is_locked_out(username):
            self._audit("auth.login", username, "blocked_lockout")
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Ucet docasne uzamcen po opakovanem selhani prihlaseni.",
            )
        user = await self.valkey.hgetall(f"auth:user:{username}")
        if not user or user.get("disabled") == "1":
            await self._record_auth_failure(username)
            self._audit("auth.login", username, "denied_unknown")
            return None
        if not self.verify_password(password, user["password_hash"]):
            await self._record_auth_failure(username)
            self._audit("auth.login", username, "denied_password")
            return None
        await self.valkey.delete(f"auth:fail:{username}")
        self._audit("auth.login", username, "ok")
        return {
            "username": username,
            "roles": json.loads(user["roles"]),
            "scopes": json.loads(user["scopes"]),
        }

    def _signing_key(self) -> tuple[str | bytes, str, dict | None]:
        if settings.jwt_private_key_path.exists():
            return (
                settings.jwt_private_key_path.read_text(encoding="utf-8"),
                "RS256",
                {"kid": settings.jwt_key_id},
            )
        return settings.jwt_secret_key, settings.jwt_algorithm, None

    def _verifying_key(self) -> tuple[str | bytes, list[str]]:
        if settings.jwt_public_key_path.exists():
            return settings.jwt_public_key_path.read_text(encoding="utf-8"), ["RS256"]
        return settings.jwt_secret_key, [settings.jwt_algorithm]

    def _encode_jwt(self, payload: dict) -> str:
        key, alg, headers = self._signing_key()
        return jwt.encode(payload, key, algorithm=alg, headers=headers)

    def _decode_jwt(self, token: str, audience: str | None = None) -> dict:
        key, algs = self._verifying_key()
        return jwt.decode(
            token,
            key,
            algorithms=algs,
            issuer=settings.jwt_issuer,
            audience=audience or settings.jwt_audience,
        )

    def create_access_token(
        self,
        sub: str,
        roles: list[str],
        scopes: list[str],
        session_id: str | None = None,
    ) -> tuple[str, int]:
        now = int(time.time())
        exp = now + settings.access_token_ttl_sec
        payload = {
            "sub": sub,
            "roles": roles,
            "scopes": scopes,
            "token_type": "access",
            "jti": str(uuid.uuid4()),
            "iss": settings.jwt_issuer,
            "aud": settings.jwt_audience,
            "iat": now,
            "exp": exp,
        }
        if session_id:
            payload["sid"] = session_id
        return self._encode_jwt(payload), exp

    def create_scoped_internal_token(
        self,
        sub: str,
        scopes: list[str],
        target_audience: str = "ship-mcp-internal",
        ttl_sec: int | None = None,
    ) -> str:
        now = int(time.time())
        exp = now + (ttl_sec or settings.scoped_token_ttl_sec)
        return self._encode_jwt({
            "sub": sub,
            "roles": ["service-delegated"],
            "scopes": scopes,
            "token_type": "scoped",
            "jti": str(uuid.uuid4()),
            "iss": settings.jwt_issuer,
            "aud": target_audience,
            "iat": now,
            "exp": exp,
        })

    async def create_refresh_token(self, sub: str, family_id: str | None = None) -> str:
        now = int(time.time())
        exp = now + settings.refresh_token_ttl_sec
        jti = str(uuid.uuid4())
        fam = family_id or str(uuid.uuid4())

        raw_token = self._encode_jwt({
            "sub": sub,
            "token_type": "refresh",
            "jti": jti,
            "fam": fam,
            "iss": settings.jwt_issuer,
            "aud": settings.jwt_audience,
            "iat": now,
            "exp": exp,
        })
        token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

        await self.valkey.set(
            f"auth:refresh:{jti}",
            json.dumps({"sub": sub, "fam": fam, "hash": token_hash, "used": False}),
            ex=settings.refresh_token_ttl_sec,
        )
        await self.valkey.sadd(f"auth:fam:{fam}", jti)
        await self.valkey.expire(f"auth:fam:{fam}", settings.refresh_token_ttl_sec)
        return raw_token

    async def rotate_refresh_token(self, refresh_token: str) -> dict:
        try:
            payload = self._decode_jwt(refresh_token)
        except jwt.PyJWTError as exc:
            raise HTTPException(status_code=401, detail=f"Neplatny refresh token: {exc}") from exc

        if payload.get("token_type") != "refresh":
            raise HTTPException(status_code=401, detail="Spatny typ tokenu.")

        jti = payload["jti"]
        fam = payload["fam"]
        sub = payload["sub"]
        rec_raw = await self.valkey.get(f"auth:refresh:{jti}")
        if not rec_raw:
            raise HTTPException(status_code=401, detail="Refresh token vyprsel nebo byl revokovan.")

        rec = json.loads(rec_raw)
        incoming_hash = hashlib.sha256(refresh_token.encode()).hexdigest()

        if rec.get("used") or not hmac.compare_digest(rec["hash"], incoming_hash):
            await self.revoke_token_family(fam)
            raise HTTPException(
                status_code=401,
                detail="Detekovano opakovane pouziti refresh tokenu! Relace zneplatnena.",
            )

        rec["used"] = True
        ttl = await self.valkey.ttl(f"auth:refresh:{jti}")
        await self.valkey.set(f"auth:refresh:{jti}", json.dumps(rec), ex=max(ttl, 60))

        user = await self.valkey.hgetall(f"auth:user:{sub}")
        if not user or user.get("disabled") == "1":
            raise HTTPException(status_code=401, detail="Uzivatel deaktivovan.")

        roles = json.loads(user["roles"])
        scopes = json.loads(user["scopes"])
        new_access, access_exp = self.create_access_token(sub, roles, scopes)
        new_refresh = await self.create_refresh_token(sub, family_id=fam)
        return {
            "access_token": new_access,
            "refresh_token": new_refresh,
            "expires_in": settings.access_token_ttl_sec,
            "expires_at": access_exp,
            "token_type": "bearer",
        }

    async def revoke_token_family(self, family_id: str) -> None:
        jtis = await self.valkey.smembers(f"auth:fam:{family_id}")
        if jtis:
            await self.valkey.delete(*(f"auth:refresh:{j}" for j in jtis))
        await self.valkey.delete(f"auth:fam:{family_id}")

    async def blacklist_access_jti(self, jti: str, exp: int) -> None:
        ttl = max(exp - int(time.time()), 1)
        await self.valkey.set(f"auth:revoked:{jti}", "1", ex=ttl)

    async def create_session(self, sub: str, roles: list[str], scopes: list[str]) -> str:
        sid = secrets.token_urlsafe(32)
        await self.valkey.set(
            f"auth:session:{sid}",
            json.dumps({"sub": sub, "roles": roles, "scopes": scopes, "created_at": int(time.time())}),
            ex=settings.refresh_token_ttl_sec,
        )
        await self.valkey.sadd(f"auth:user_sessions:{sub}", sid)
        await self.valkey.expire(f"auth:user_sessions:{sub}", settings.refresh_token_ttl_sec)
        self._audit("auth.session_created", sub, "ok")
        return sid

    async def list_sessions(self, sub: str) -> list[dict]:
        sids = await self.valkey.smembers(f"auth:user_sessions:{sub}")
        result: list[dict] = []
        for sid in sorted(sids):
            raw = await self.valkey.get(f"auth:session:{sid}")
            if not raw:
                await self.valkey.srem(f"auth:user_sessions:{sub}", sid)
                continue
            data = json.loads(raw)
            result.append({
                "session_id_prefix": sid[:8],
                "roles": data.get("roles", []),
                "scopes": data.get("scopes", []),
                "created_at": data.get("created_at"),
            })
        return result

    async def destroy_session(self, sid: str, sub: str | None = None) -> None:
        if not sub:
            raw = await self.valkey.get(f"auth:session:{sid}")
            if raw:
                sub = json.loads(raw).get("sub")
        await self.valkey.delete(f"auth:session:{sid}")
        if sub:
            await self.valkey.srem(f"auth:user_sessions:{sub}", sid)

    async def revoke_all_user_sessions(self, sub: str) -> int:
        sids = await self.valkey.smembers(f"auth:user_sessions:{sub}")
        count = 0
        for sid in sids:
            await self.valkey.delete(f"auth:session:{sid}")
            count += 1
        await self.valkey.delete(f"auth:user_sessions:{sub}")
        self._audit("auth.emergency_revoke_all", sub, "ok", revoked_sessions=count)
        return count

    async def create_ws_ticket(self, principal: AuthPrincipal) -> tuple[str, int]:
        """Issues a short-lived one-time WebSocket ticket so permanent JWT never appears in URLs."""
        ticket = secrets.token_urlsafe(24)
        ttl = settings.ws_ticket_ttl_sec
        await self.valkey.set(
            f"auth:ws_ticket:{ticket}",
            json.dumps({
                "sub": principal.sub,
                "roles": principal.roles,
                "scopes": principal.scopes,
                "jti": principal.jti,
                "exp": principal.exp,
                "session_id": principal.session_id,
            }),
            ex=ttl,
        )
        return ticket, ttl

    async def consume_ws_ticket(self, ticket: str) -> AuthPrincipal:
        key = f"auth:ws_ticket:{ticket}"
        raw = await self.valkey.getdel(key)
        if not raw:
            raise HTTPException(status_code=401, detail="Jednorazovy WS ticket vyprsel nebo jiz byl pouzit.")
        data = json.loads(raw)
        return AuthPrincipal(
            sub=data["sub"],
            roles=data["roles"],
            scopes=data["scopes"],
            token_type="ws_ticket",
            jti=data["jti"],
            exp=data["exp"],
            session_id=data.get("session_id"),
        )

    @staticmethod
    def verify_csrf_for_cookie(request: Request) -> None:
        """Double-submit CSRF check for state-changing requests authenticated only via session cookie."""
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            return
        if request.cookies.get(settings.session_cookie_name):
            cookie_csrf = request.cookies.get("ship_csrf", "")
            header_csrf = request.headers.get("X-CSRF-Token", "")
            if not cookie_csrf or not header_csrf or not hmac.compare_digest(cookie_csrf, header_csrf):
                raise HTTPException(status_code=403, detail="CSRF overeni selhalo (chybi platny X-CSRF-Token).")

    async def verify_token_or_session(
        self,
        bearer_token: str | None = None,
        session_cookie: str | None = None,
        expected_audience: str | None = None,
    ) -> AuthPrincipal:
        if bearer_token:
            try:
                payload = self._decode_jwt(bearer_token, audience=expected_audience)
            except jwt.ExpiredSignatureError as exc:
                raise HTTPException(status_code=401, detail="JWT token vyprsel.") from exc
            except jwt.PyJWTError as exc:
                raise HTTPException(status_code=401, detail=f"Neplatny JWT: {exc}") from exc

            ttype = payload.get("token_type")
            if ttype not in ("access", "scoped"):
                raise HTTPException(status_code=401, detail="Nepovoleny typ tokenu pro API.")

            jti = payload["jti"]
            if await self.valkey.exists(f"auth:revoked:{jti}"):
                raise HTTPException(status_code=401, detail="Token byl odhlasen / revokovan.")

            return AuthPrincipal(
                sub=payload["sub"],
                roles=payload.get("roles", []),
                scopes=payload.get("scopes", []),
                token_type=ttype,
                jti=jti,
                exp=payload["exp"],
                session_id=payload.get("sid"),
            )

        if session_cookie:
            raw_sess = await self.valkey.get(f"auth:session:{session_cookie}")
            if not raw_sess:
                raise HTTPException(status_code=401, detail="Session vyprsela nebo neexistuje.")
            data = json.loads(raw_sess)
            return AuthPrincipal(
                sub=data["sub"],
                roles=data["roles"],
                scopes=data["scopes"],
                token_type="session",
                jti=session_cookie,
                exp=int(time.time()) + settings.refresh_token_ttl_sec,
                session_id=session_cookie,
            )

        raise HTTPException(status_code=401, detail="Chybi Bearer JWT nebo Session Cookie.")

    async def verify_webhook_signature(
        self,
        raw_body: bytes,
        signature_header: str | None,
        timestamp_header: str | None,
    ) -> None:
        if not signature_header or not timestamp_header:
            raise HTTPException(status_code=401, detail="Chybi webhook podpis nebo timestamp.")
        try:
            ts = int(timestamp_header)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Neplatny timestamp.") from exc

        if abs(int(time.time()) - ts) > 300:
            raise HTTPException(status_code=401, detail="Webhook timestamp vyprsel.")

        signed_payload = f"{ts}.".encode() + raw_body
        expected_sig = "sha256=" + hmac.new(
            settings.webhook_hmac_secret.encode(),
            signed_payload,
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(expected_sig, signature_header):
            raise HTTPException(status_code=401, detail="Neplatny HMAC podpis webhooku.")

        nonce_key = f"webhook:nonce:{hashlib.sha256(signature_header.encode()).hexdigest()}"
        if not await self.valkey.set(nonce_key, "1", ex=305, nx=True):
            raise HTTPException(status_code=409, detail="Duplicitni webhook pozadavek (replay).")


def get_auth_manager(request: Request) -> AuthManager:
    return request.app.state.auth


def verify_edge_origin_secret(request: Request) -> None:
    """Volitelna obrana proti obejiti Cloudflare Worker brany.

    Pokud je nastaven EDGE_ORIGIN_SECRET, FastAPI vyzaduje odpovidajici hlavicku
    X-Edge-Origin-Secret v konstantnim case. JWT, session cookie, RBAC i replay
    ochrana se nasledne stale overuji zcela nezavisle v FastAPI.
    """
    expected = settings.edge_origin_secret
    if not expected:
        return
    provided = request.headers.get("X-Edge-Origin-Secret", "")
    if not provided or not hmac.compare_digest(expected, provided):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Neplatny nebo chybejici X-Edge-Origin-Secret.",
        )


async def get_current_principal(
    request: Request,
    auth: AuthManager = Depends(get_auth_manager),
) -> AuthPrincipal:
    verify_edge_origin_secret(request)
    auth_header = request.headers.get("Authorization", "")
    token = auth_header[7:] if auth_header.startswith("Bearer ") else None
    session_cookie = request.cookies.get(settings.session_cookie_name)
    return await auth.verify_token_or_session(token, session_cookie)


def require_scopes(*required: str):
    async def _checker(principal: AuthPrincipal = Depends(get_current_principal)) -> AuthPrincipal:
        if "admin" in principal.roles:
            return principal
        missing = [s for s in required if s not in principal.scopes]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Chybi opravneni (scopes): {', '.join(missing)}",
            )
        return principal

    return _checker


async def authenticate_websocket(
    websocket: WebSocket,
    required_scopes: Iterable[str] = ("chat:read",),
) -> AuthPrincipal:
    auth: AuthManager = websocket.app.state.auth
    principal: AuthPrincipal | None = None

    # Preferred: short-lived single-use ticket (never put permanent JWT in WS query params)
    ws_ticket = websocket.query_params.get("ticket")
    if ws_ticket:
        principal = await auth.consume_ws_ticket(ws_ticket)
    else:
        token = None
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
        else:
            proto = websocket.headers.get("sec-websocket-protocol", "")
            for part in proto.split(","):
                part = part.strip()
                if part.startswith("bearer."):
                    token = part[7:]
                    break
        session_cookie = websocket.cookies.get(settings.session_cookie_name)
        principal = await auth.verify_token_or_session(token, session_cookie)

    if "admin" not in principal.roles:
        missing = [s for s in required_scopes if s not in principal.scopes]
        if missing:
            raise HTTPException(status_code=403, detail=f"Chybi scope pro WS: {missing}")
    return principal
`,
  },
  {
    path: 'services/agent-core/app/providers.py',
    category: 'agent-core',
    language: 'python',
    description: 'Open-GenAI Brain nad jednotným OpenAI-kompatibilním BiFrost proxy (caching, reasoning, failover, budget).',
    content: `import json
import time
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_openai import ChatOpenAI

from app.config import settings

BrainMode = Literal["local_only", "hybrid_cascade", "task_router", "free_tier_first"]
BrainTaskType = Literal["triage", "reasoning", "coding", "structured"]
ReasoningEffort = Literal["low", "medium", "high"]


@dataclass(frozen=True)
class ProviderInfo:
    name: str
    mode: str
    base_url: str
    default_model: str
    requires_api_key: bool
    cost_tier: str
    privacy_class: str = "local-only"


@dataclass(frozen=True)
class BrainRouteDecision:
    mode: str
    task_type: str
    primary_model: str
    fallback_chain: tuple[str, ...]
    tricks_enabled: tuple[str, ...]


@dataclass
class ProviderCircuit:
    failures: int = 0
    open_until: float = 0.0

    def is_open(self, now: float | None = None) -> bool:
        return (now if now is not None else time.monotonic()) < self.open_until

    def record_success(self) -> None:
        self.failures = 0
        self.open_until = 0.0

    def record_failure(self, threshold: int, cooldown_sec: int) -> None:
        self.failures += 1
        if self.failures >= threshold:
            self.open_until = time.monotonic() + cooldown_sec


@dataclass
class TokenBudgetGuard:
    daily_token_limit: int = 500000
    daily_cost_limit_usd: float = 0.0
    _day_key: str = field(default_factory=lambda: time.strftime("%Y-%m-%d"))
    used_tokens: int = 0
    used_cost_usd: float = 0.0

    def _rollover(self) -> None:
        today = time.strftime("%Y-%m-%d")
        if today != self._day_key:
            self._day_key = today
            self.used_tokens = 0
            self.used_cost_usd = 0.0

    def allow_external(self) -> bool:
        self._rollover()
        return self.used_tokens < self.daily_token_limit

    def record(self, tokens: int, cost_usd: float = 0.0) -> None:
        self._rollover()
        self.used_tokens += max(0, int(tokens))
        self.used_cost_usd += max(0.0, float(cost_usd))


class GenAIProviderAdapter(ABC):
    info: ProviderInfo

    @abstractmethod
    def get_chat_model(self, model_override: str | None = None, temperature: float = 0.2) -> BaseChatModel:
        pass

    async def stream_text(self, messages: list, model_override: str | None = None) -> AsyncIterator[str]:
        model = self.get_chat_model(model_override=model_override)
        async for chunk in model.astream(messages):
            if chunk.content:
                yield str(chunk.content)


class OpenAICompatZeroKeyAdapter(GenAIProviderAdapter):
    def __init__(self, info: ProviderInfo, api_key: str = "no-key-local"):
        self.info = info
        self._api_key = api_key or "no-key-local"

    def get_chat_model(self, model_override: str | None = None, temperature: float = 0.2) -> BaseChatModel:
        return ChatOpenAI(
            model=model_override or self.info.default_model,
            base_url=self.info.base_url,
            api_key=self._api_key,
            temperature=temperature,
        )


class OpenGenAIBrain:
    """Zero-commercial-key Open-GenAI Brain routing via BiFrost OpenAI-compatible /v1."""

    TASK_MODELS = {
        "ollama": "ollama/qwen3.5:latest",
        "vllm": "vllm/Qwen/Qwen3.8-27B",
        "llamacpp": "llamacpp/qwen2.5-coder-7b-q4",
        "localai": "localai/qwen2.5-7b-instruct",
        "free_tier": "free_tier/qwen3.5:14b",
    }

    def __init__(self) -> None:
        self.base_url = settings.bifrost_base_url.rstrip("/")
        self.circuits: dict[str, ProviderCircuit] = {}
        self.budget = TokenBudgetGuard(
            daily_token_limit=settings.brain_daily_token_budget,
            daily_cost_limit_usd=settings.brain_max_cost_usd_day,
        )

    def _circuit(self, model: str) -> ProviderCircuit:
        provider = model.split("/", 1)[0]
        if provider not in self.circuits:
            self.circuits[provider] = ProviderCircuit()
        return self.circuits[provider]

    def resolve_route(self, task_type: BrainTaskType = "triage", local_only_data: bool = False) -> BrainRouteDecision:
        mode = settings.brain_mode
        external_allowed = not local_only_data and mode != "local_only" and self.budget.allow_external()

        if mode == "local_only" or not external_allowed:
            chain = (self.TASK_MODELS["ollama"],)
        elif mode == "free_tier_first":
            chain = (
                self.TASK_MODELS["free_tier"],
                self.TASK_MODELS["vllm"],
                self.TASK_MODELS["ollama"],
                self.TASK_MODELS["llamacpp"],
                self.TASK_MODELS["localai"],
            )
        elif mode == "task_router":
            if task_type == "coding":
                chain = (self.TASK_MODELS["vllm"], self.TASK_MODELS["llamacpp"], self.TASK_MODELS["ollama"])
            elif task_type == "reasoning":
                chain = (self.TASK_MODELS["vllm"], self.TASK_MODELS["free_tier"], self.TASK_MODELS["ollama"])
            elif task_type == "structured":
                chain = (self.TASK_MODELS["llamacpp"], self.TASK_MODELS["localai"], self.TASK_MODELS["ollama"])
            else:
                chain = (self.TASK_MODELS["ollama"], self.TASK_MODELS["localai"], self.TASK_MODELS["free_tier"])
        else:
            chain = (
                self.TASK_MODELS["ollama"],
                self.TASK_MODELS["vllm"],
                self.TASK_MODELS["llamacpp"],
                self.TASK_MODELS["localai"],
                self.TASK_MODELS["free_tier"],
            )

        healthy = [m for m in chain if not self._circuit(m).is_open()]
        active_chain = tuple(healthy) if healthy else (self.TASK_MODELS["ollama"],)

        tricks = ["bifrost_single_protocol", "zero_commercial_keys", "failover_circuit_breaker"]
        if settings.brain_enable_prompt_cache:
            tricks.append("prefix_and_semantic_cache")
        if task_type in ("reasoning", "coding"):
            tricks.append(f"reasoning_effort:{settings.brain_reasoning_effort}")
        if task_type == "structured":
            tricks.append("strict_json_schema")

        return BrainRouteDecision(
            mode=mode,
            task_type=task_type,
            primary_model=active_chain[0],
            fallback_chain=active_chain,
            tricks_enabled=tuple(tricks),
        )

    def build_request_payload(
        self,
        model: str,
        messages: list[dict[str, Any]],
        *,
        reasoning_effort: ReasoningEffort | None = None,
        json_schema: dict[str, Any] | None = None,
        tools: list[dict[str, Any]] | None = None,
        cache_key: str = "ship-v10-system",
        stream: bool = True,
    ) -> dict[str, Any]:
        """Builds a normalized OpenAI-compatible payload for open-weight backends via BiFrost."""
        provider = model.split("/", 1)[0]
        payload: dict[str, Any] = {
            "model": model,
            "messages": messages,
            "stream": stream,
        }

        if settings.brain_enable_prompt_cache:
            payload["prompt_cache_key"] = cache_key
            if provider == "llamacpp":
                payload.setdefault("extra_body", {})["cache_prompt"] = True
            elif provider == "vllm":
                payload.setdefault("extra_body", {})["enable_prefix_caching"] = True

        effort = reasoning_effort or settings.brain_reasoning_effort
        if effort in ("low", "medium", "high"):
            payload["reasoning_effort"] = effort

        if json_schema:
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "nexus_output", "strict": True, "schema": json_schema},
            }

        if tools:
            payload["tools"] = tools

        return payload

    async def stream_with_thoughts(
        self,
        messages: list[dict[str, Any]],
        *,
        task_type: BrainTaskType = "triage",
        reasoning_effort: ReasoningEffort | None = None,
        json_schema: dict[str, Any] | None = None,
        tools: list[dict[str, Any]] | None = None,
    ) -> AsyncIterator[tuple[str, str]]:
        """Streams normalized ('thought' | 'text', delta) tuples with automatic failover."""
        route = self.resolve_route(task_type=task_type)
        last_error: Exception | None = None

        async with httpx.AsyncClient(timeout=120.0) as client:
            for model in route.fallback_chain:
                payload = self.build_request_payload(
                    model,
                    messages,
                    reasoning_effort=reasoning_effort,
                    json_schema=json_schema,
                    tools=tools,
                    stream=True,
                )
                try:
                    async with client.stream(
                        "POST",
                        f"{self.base_url}/chat/completions",
                        headers={"Authorization": "Bearer local-bifrost-no-key"},
                        json=payload,
                    ) as resp:
                        resp.raise_for_status()
                        self._circuit(model).record_success()
                        async for line in resp.aiter_lines():
                            if not line.startswith("data:"):
                                continue
                            raw = line[5:].strip()
                            if raw == "[DONE]":
                                return
                            data = json.loads(raw)
                            choice = (data.get("choices") or [{}])[0]
                            delta = choice.get("delta") or {}
                            thought = delta.get("reasoning_content") or delta.get("thinking")
                            if thought:
                                yield ("thought", str(thought))
                            content = delta.get("content")
                            if content:
                                yield ("text", str(content))
                    return
                except Exception as exc:
                    last_error = exc
                    self._circuit(model).record_failure(
                        threshold=settings.brain_failover_threshold,
                        cooldown_sec=settings.brain_failover_cooldown_sec,
                    )

        raise RuntimeError(f"Všechny modely ve failover řetězci selhaly: {last_error}")


class ProviderRegistry:
    def __init__(self) -> None:
        self._adapters: dict[str, GenAIProviderAdapter] = {}
        self.brain = OpenGenAIBrain()
        self._register_defaults()

    def _register_defaults(self) -> None:
        self.register(
            OpenAICompatZeroKeyAdapter(
                ProviderInfo(
                    name="bifrost",
                    mode="gateway-unified",
                    base_url=settings.bifrost_base_url,
                    default_model=settings.default_model,
                    requires_api_key=False,
                    cost_tier="hybrid-unified",
                )
            )
        )
        self.register(
            OpenAICompatZeroKeyAdapter(
                ProviderInfo(
                    name="ollama",
                    mode="direct-local",
                    base_url=settings.ollama_base_url,
                    default_model="qwen3.5:latest",
                    requires_api_key=False,
                    cost_tier="local-free",
                )
            )
        )
        self.register(
            OpenAICompatZeroKeyAdapter(
                ProviderInfo(
                    name="vllm",
                    mode="direct-local",
                    base_url=f"{settings.vllm_internal_url}/v1",
                    default_model="Qwen/Qwen3.8-27B",
                    requires_api_key=False,
                    cost_tier="local-free",
                )
            )
        )
        self.register(
            OpenAICompatZeroKeyAdapter(
                ProviderInfo(
                    name="llamacpp",
                    mode="direct-local",
                    base_url=settings.llamacpp_base_url,
                    default_model="local-gguf",
                    requires_api_key=False,
                    cost_tier="local-free",
                )
            )
        )
        self.register(
            OpenAICompatZeroKeyAdapter(
                ProviderInfo(
                    name="localai",
                    mode="direct-local",
                    base_url=settings.localai_base_url,
                    default_model="qwen2.5-7b-instruct",
                    requires_api_key=False,
                    cost_tier="local-free",
                )
            )
        )
        if settings.free_tier_base_url:
            self.register(
                OpenAICompatZeroKeyAdapter(
                    ProviderInfo(
                        name="free_tier",
                        mode="hosted-free",
                        base_url=settings.free_tier_base_url,
                        default_model=settings.free_tier_model or "default",
                        requires_api_key=bool(settings.free_tier_api_key),
                        cost_tier="cloud-free-tier",
                    ),
                    api_key=settings.free_tier_api_key or "no-key-tunnel",
                )
            )

    def register(self, adapter: GenAIProviderAdapter) -> None:
        self._adapters[adapter.info.name] = adapter

    def get(self, name: str | None = None) -> GenAIProviderAdapter:
        key = name or settings.ai_provider_mode
        if key not in self._adapters:
            return self._adapters.get("bifrost") or next(iter(self._adapters.values()))
        return self._adapters[key]

    def list_providers(self) -> list[dict]:
        return [
            {
                "name": a.info.name,
                "mode": a.info.mode,
                "base_url": a.info.base_url,
                "default_model": a.info.default_model,
                "requires_api_key": a.info.requires_api_key,
                "cost_tier": a.info.cost_tier,
                "active": a.info.name == settings.ai_provider_mode,
            }
            for a in self._adapters.values()
        ]
`,
  },
  {
    path: 'services/agent-core/app/watchdog.py',
    category: 'agent-core',
    language: 'python',
    description: 'Circuit Breaker, atomický zápis do AgentGateway a řízení vLLM Sleep Mode.',
    content: `import asyncio
import logging
import os
import shutil
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import httpx
import yaml

from app.config import settings

logger = logging.getLogger("ship.watchdog")


@dataclass
class TargetCircuit:
    state: Literal["CLOSED", "OPEN", "HALF_OPEN"] = "CLOSED"
    failures: list[float] = field(default_factory=list)
    opened_at: float | None = None


class GatewayConfigManager:
    def __init__(self, config_path: Path):
        self.config_path = config_path
        self._lock = asyncio.Lock()

    async def register_mcp_target(self, name: str, host_url: str) -> None:
        async with self._lock:
            data = self._read_yaml()
            mcp_section = data.setdefault("mcp", {})
            targets: list[dict] = mcp_section.setdefault("targets", [])
            targets = [t for t in targets if t.get("name") != name]
            targets.append({"name": name, "mcp": {"host": host_url}})
            mcp_section["targets"] = targets
            self._atomic_write_yaml(data)
            logger.info("MCP target '%s' (%s) zapsan do AgentGateway.", name, host_url)

    async def disable_mcp_target(self, name: str) -> bool:
        async with self._lock:
            data = self._read_yaml()
            targets: list[dict] = data.get("mcp", {}).get("targets", [])
            filtered = [t for t in targets if t.get("name") != name]
            if len(filtered) == len(targets):
                return False
            data["mcp"]["targets"] = filtered
            self._atomic_write_yaml(data)
            logger.warning("Circuit Breaker: MCP target '%s' odpojen z AgentGateway!", name)
            return True

    def get_targets(self) -> list[dict]:
        return self._read_yaml().get("mcp", {}).get("targets", [])

    def _read_yaml(self) -> dict:
        if not self.config_path.exists():
            return {}
        with self.config_path.open("r", encoding="utf-8") as f:
            return yaml.safe_load(f) or {}

    def _atomic_write_yaml(self, data: dict) -> None:
        backup_path = self.config_path.with_suffix(".yaml.bak")
        if self.config_path.exists():
            shutil.copy2(self.config_path, backup_path)
        tmp_path = self.config_path.with_suffix(".yaml.tmp")
        with tmp_path.open("w", encoding="utf-8") as f:
            yaml.safe_dump(data, f, sort_keys=False, allow_unicode=True)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, self.config_path)


class ShipWatchdog:
    def __init__(self, gw_manager: GatewayConfigManager):
        self.gw = gw_manager
        self.circuits: dict[str, TargetCircuit] = {}
        self.vllm_sleeping: bool = False
        self._running = False

    async def set_vllm_sleep(self, sleep: bool, level: int = 1) -> dict:
        endpoint = f"{settings.vllm_internal_url}/{'sleep' if sleep else 'wake_up'}"
        params = {"level": level} if sleep else {}
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(endpoint, params=params)
            resp.raise_for_status()
        self.vllm_sleeping = sleep
        return {"vllm_sleeping": self.vllm_sleeping}

    async def probe_mcp_targets(self) -> None:
        targets = self.gw.get_targets()
        now = time.monotonic()

        async with httpx.AsyncClient(timeout=5.0) as client:
            for target in targets:
                name = target.get("name", "unknown")
                host_url = target.get("mcp", {}).get("host")
                if not host_url:
                    continue

                circuit = self.circuits.setdefault(name, TargetCircuit())
                if circuit.state == "OPEN":
                    continue

                try:
                    resp = await client.get(host_url)
                    if resp.status_code >= 500:
                        raise RuntimeError(f"HTTP {resp.status_code}")
                    circuit.failures.clear()
                    circuit.state = "CLOSED"
                except Exception as exc:
                    circuit.failures = [
                        t for t in circuit.failures
                        if now - t < settings.circuit_breaker_window_sec
                    ]
                    circuit.failures.append(now)
                    logger.warning("Watchdog probe selhal pro '%s': %s", name, exc)

                    if len(circuit.failures) >= settings.circuit_breaker_max_failures:
                        circuit.state = "OPEN"
                        circuit.opened_at = now
                        await self.gw.disable_mcp_target(name)

    async def run_forever(self, interval_sec: int = 20) -> None:
        self._running = True
        while self._running:
            try:
                await self.probe_mcp_targets()
            except Exception:
                logger.exception("Neocekavana chyba v Watchdog smycce")
            await asyncio.sleep(interval_sec)

    def stop(self) -> None:
        self._running = False
`,
  },
  {
    path: 'services/agent-core/app/reprogrammer.py',
    category: 'agent-core',
    language: 'python',
    description: 'Fail-closed Self-Reprogramming v E2B Embed microVM + Bandit audit + smoke test.',
    content: `import logging
import re
from dataclasses import dataclass

import httpx
from e2b import AsyncSandbox
from langchain_core.messages import HumanMessage, SystemMessage

from app.config import settings
from app.providers import ProviderRegistry
from app.watchdog import GatewayConfigManager

logger = logging.getLogger("ship.reprogrammer")

MCP_TEMPLATE_PROMPT = """Jsi expertni Python architekt pro Model Context Protocol (MCP SDK v2.3+, revize 2026-07-28).
Napis KOMPLETNI, samostatne spustitelny bezstavovy MCP server v jednom souboru \`server.py\`.

ZAVAZNA PRAVIDLA:
1. Pouzij vyhradne oficialni SDK v2:
   from mcp.server import MCPServer
   from mcp.server.transport_security import TransportSecuritySettings
2. Spusteni na konci souboru:
   if __name__ == "__main__":
       import os
       port = int(os.environ.get("MCP_PORT", "8100"))
       mcp.run(
           transport="streamable-http",
           host="0.0.0.0",
           port=port,
           stateless_http=True,
           transport_security=TransportSecuritySettings(
               allowed_hosts=["localhost:*", "127.0.0.1:*", "mcp-runner:*"]
           ),
       )
3. Zadny globalni mutovatelny stav v pameti mezi requesty.
4. Nikdy nepouzivej \`eval\`, \`exec\`, \`os.system\`, \`subprocess\` s \`shell=True\`, ani necti \`os.environ\` pro tajne klice.
5. Kazda \`@mcp.tool()\` funkce musi mit prisne type hinty, strucny docstring a chyby vracet jako citelny textovy vysledek.
6. Vrat POUZE cisty Python kod bez markdownovych znacek.
"""


@dataclass
class ReprogramResult:
    success: bool
    plugin_name: str
    message: str
    registered_url: str | None = None
    code_preview: str | None = None


class SelfReprogrammer:
    def __init__(self, gw_manager: GatewayConfigManager, providers: ProviderRegistry):
        self.gw = gw_manager
        self.providers = providers

    @staticmethod
    def _sanitize_name(raw_name: str) -> str:
        clean = re.sub(r"[^a-z0-9_-]", "-", raw_name.lower()).strip("-")
        return clean[:40] or "custom-tool"

    @staticmethod
    def _strip_fences(code: str) -> str:
        code = code.strip()
        if code.startswith("\`\`\`"):
            lines = [ln for ln in code.splitlines() if not ln.strip().startswith("\`\`\`")]
            return "\\n".join(lines)
        return code

    async def build_and_verify_mcp(
        self,
        plugin_name: str,
        task_specification: str,
        provider_name: str | None = None,
        model_override: str | None = None,
    ) -> ReprogramResult:
        safe_name = self._sanitize_name(plugin_name)

        if not settings.e2b_api_url and not settings.e2b_api_key:
            return ReprogramResult(
                success=False,
                plugin_name=safe_name,
                message=(
                    "Self-Reprogramming blokovan (Fail-Closed): neni nakonfigurovan izolovany "
                    "E2B Embed sandbox (E2B_API_URL / E2B_API_KEY)."
                ),
            )

        llm = self.providers.get(provider_name).get_chat_model(
            model_override=model_override,
            temperature=0.1,
        )
        response = await llm.ainvoke([
            SystemMessage(content=MCP_TEMPLATE_PROMPT),
            HumanMessage(content=f"Nazev serveru: {safe_name}\\nPozadavek:\\n{task_specification}"),
        ])
        code = self._strip_fences(str(response.content))

        sandbox = None
        try:
            sandbox = await AsyncSandbox.create(
                template="base",
                timeout=180,
                api_key=settings.e2b_api_key or None,
            )
            await sandbox.files.write("/tmp/server.py", code)

            prep = await sandbox.commands.run("pip install --quiet 'mcp>=2.3.0' httpx bandit ruff")
            if prep.exit_code != 0:
                return ReprogramResult(
                    success=False,
                    plugin_name=safe_name,
                    message=f"Priprava sandboxu selhala: {prep.stderr}",
                )

            sec = await sandbox.commands.run("bandit -ll -r /tmp/server.py && ruff check /tmp/server.py")
            if sec.exit_code != 0:
                return ReprogramResult(
                    success=False,
                    plugin_name=safe_name,
                    message=f"Bezpecnostni audit kodu neprosel:\\n{sec.stdout}\\n{sec.stderr}",
                    code_preview=code,
                )

            smoke_script = """import asyncio, subprocess, sys
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

async def test():
    proc = subprocess.Popen(
        [sys.executable, "/tmp/server.py"],
        env={"MCP_PORT": "8199", "PATH": "/usr/local/bin:/usr/bin:/bin"},
    )
    try:
        await asyncio.sleep(2.5)
        async with streamable_http_client("http://127.0.0.1:8199/mcp") as streams:
            async with ClientSession(streams[0], streams[1]) as session:
                await session.initialize()
                tools_res = await session.list_tools()
                if not tools_res.tools:
                    raise RuntimeError("Server nevystavil zadne nastroje!")
                print("VERIFIED_TOOLS:", [t.name for t in tools_res.tools])
    finally:
        proc.terminate()
        proc.wait(timeout=5)

asyncio.run(test())
"""
            await sandbox.files.write("/tmp/smoke_test.py", smoke_script)
            test_res = await sandbox.commands.run("python3 /tmp/smoke_test.py")
            if test_res.exit_code != 0:
                return ReprogramResult(
                    success=False,
                    plugin_name=safe_name,
                    message=f"MCP smoke test selhal:\\n{test_res.stdout}\\n{test_res.stderr}",
                    code_preview=code,
                )
        finally:
            if sandbox is not None:
                await sandbox.kill()

        settings.plugins_dir.mkdir(parents=True, exist_ok=True)
        plugin_path = settings.plugins_dir / f"{safe_name}.py"
        plugin_path.write_text(code, encoding="utf-8")

        async with httpx.AsyncClient(timeout=20.0) as client:
            deploy_resp = await client.post(f"http://mcp-runner:8099/plugins/{safe_name}/deploy")
            deploy_resp.raise_for_status()
            runner_url = deploy_resp.json()["url"]

        await self.gw.register_mcp_target(safe_name, runner_url)
        return ReprogramResult(
            success=True,
            plugin_name=safe_name,
            message=f"MCP server '{safe_name}' overen v microVM, spusten a zaregistrovan do Gateway.",
            registered_url=runner_url,
            code_preview=code,
        )
`,
  },
  {
    path: 'services/agent-core/app/graph.py',
    category: 'agent-core',
    language: 'python',
    description: 'LangGraph 1.2 StateGraph s scoped JWT MCPAdapter a per-node timeouty.',
    content: `import logging
from typing import Annotated, Literal, TypedDict

from fastmcp.client import Client
from langchain.mcp import MCPAdapter
from langchain_core.messages import AIMessage, BaseMessage, SystemMessage
from langchain_core.runnables import RunnableConfig
from langchain_core.tools import tool
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.graph import END, START, StateGraph, add_messages
from langgraph.prebuilt import ToolNode
from langgraph.types import interrupt

from app.config import settings
from app.providers import ProviderRegistry
from app.reprogrammer import SelfReprogrammer

logger = logging.getLogger("ship.graph")


class AgentState(TypedDict):
    messages: Annotated[list[BaseMessage], add_messages]
    reprogram_request: dict | None


async def _load_mcp_tools(scoped_jwt: str | None = None) -> list:
    target = (
        Client(settings.mcp_gateway_url, auth=scoped_jwt)
        if scoped_jwt
        else settings.mcp_gateway_url
    )
    async with MCPAdapter(target) as adapter:
        return await adapter.list_tools()


def build_agent_graph(
    checkpointer: AsyncPostgresSaver,
    reprogrammer: SelfReprogrammer,
    providers: ProviderRegistry,
):
    @tool
    def request_new_mcp_capability(plugin_name: str, specification: str) -> str:
        """Pouzij POUZE tehdy, pokud zadny dostupny MCP nastroj neumi splnit ukol."""
        return f"REPROGRAM_QUEUED::{plugin_name}::{specification}"

    async def agent_node(state: AgentState, config: RunnableConfig) -> dict:
        cfg = config.get("configurable", {})
        provider_name = cfg.get("provider")
        model_override = cfg.get("model")
        scoped_jwt = cfg.get("scoped_jwt")

        llm = providers.get(provider_name).get_chat_model(model_override=model_override)

        mcp_tools = []
        try:
            mcp_tools = await _load_mcp_tools(scoped_jwt)
        except Exception as exc:
            logger.warning("Nepodarilo se nacist nastroje z MCP Gateway: %s", exc)

        all_tools = [*mcp_tools, request_new_mcp_capability]
        bound_llm = llm.bind_tools(all_tools)

        system = SystemMessage(
            content=(
                "Jsi autonomni jadro systemu bezici na lokalni bezklicove infrastrukture. "
                "Mas dynamicky pristup k MCP nastrojum (pasivni OSINT, pamet/S3, Web3 simulace) "
                "pres AgentGateway. Pokud chybi konektor na nove API, zavolej \`request_new_mcp_capability\`."
            )
        )
        response = await bound_llm.ainvoke([system, *state["messages"]])

        reprogram_req = None
        if isinstance(response, AIMessage) and response.tool_calls:
            for tc in response.tool_calls:
                if tc["name"] == "request_new_mcp_capability":
                    reprogram_req = tc["args"]
                    break

        return {"messages": [response], "reprogram_request": reprogram_req}

    async def tools_node(state: AgentState, config: RunnableConfig) -> dict:
        scoped_jwt = config.get("configurable", {}).get("scoped_jwt")
        mcp_tools = await _load_mcp_tools(scoped_jwt)
        node = ToolNode([*mcp_tools, request_new_mcp_capability])
        return await node.ainvoke(state)

    async def self_reprogram_node(state: AgentState, config: RunnableConfig) -> dict:
        cfg = config.get("configurable", {})
        req = state.get("reprogram_request") or {}
        plugin_name = req.get("plugin_name", "custom-mcp")
        spec = req.get("specification", "")

        if settings.require_human_approval_for_new_mcp:
            decision = interrupt({
                "action": "self_reprogram_mcp",
                "plugin_name": plugin_name,
                "specification": spec,
                "prompt": "Schvalujes vygenerovani a registraci tohoto noveho MCP serveru?",
            })
            if not decision or not decision.get("approved"):
                return {
                    "messages": [AIMessage(content=f"Registrace MCP '{plugin_name}' zamitnuta operatorem.")],
                    "reprogram_request": None,
                }

        res = await reprogrammer.build_and_verify_mcp(
            plugin_name=plugin_name,
            task_specification=spec,
            provider_name=cfg.get("provider"),
            model_override=cfg.get("model"),
        )
        status_msg = (
            f"USPECH: {res.message} Novy nastroj je aktivni."
            if res.success
            else f"SELHANI sandboxu pro '{res.plugin_name}': {res.message}"
        )
        return {
            "messages": [AIMessage(content=status_msg)],
            "reprogram_request": None,
        }

    def route_after_agent(state: AgentState) -> Literal["self_reprogram", "tools", "__end__"]:
        if state.get("reprogram_request"):
            return "self_reprogram"
        last_msg = state["messages"][-1]
        if isinstance(last_msg, AIMessage) and last_msg.tool_calls:
            return "tools"
        return END

    builder = StateGraph(AgentState)
    builder.add_node("agent", agent_node, timeout=90.0)
    builder.add_node("tools", tools_node, timeout=90.0)
    builder.add_node("self_reprogram", self_reprogram_node, timeout=240.0)

    builder.add_edge(START, "agent")
    builder.add_conditional_edges("agent", route_after_agent)
    builder.add_edge("tools", "agent")
    builder.add_edge("self_reprogram", "agent")

    return builder.compile(checkpointer=checkpointer)
`,
  },
  {
    path: 'services/agent-core/app/api_v10.py',
    category: 'agent-core',
    language: 'python',
    description: 'REST, Duplex WebSocket, SSE, HMAC Webhooky, JWKS a Watchdog API.',
    content: `import asyncio
import json
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from langchain_core.messages import HumanMessage
from langgraph.types import Command
from pydantic import BaseModel

from app.auth import (
    AuthManager,
    AuthPrincipal,
    authenticate_websocket,
    get_auth_manager,
    get_current_principal,
    require_scopes,
)
from app.config import settings
from app.watchdog import ShipWatchdog

router = APIRouter(prefix="/api/v10", tags=["v10"])


class LoginRequest(BaseModel):
    username: str
    password: str
    issue_session_cookie: bool = True


class RefreshRequest(BaseModel):
    refresh_token: str


class ScopedTokenRequest(BaseModel):
    scopes: list[str]
    target_audience: str = "ship-mcp-internal"
    ttl_sec: int = 120


class ChatRequest(BaseModel):
    thread_id: str
    message: str
    provider: str | None = None
    model: str | None = None
    allow_web3_signing: bool = False


class ApproveRequest(BaseModel):
    thread_id: str
    approved: bool


def _build_graph_config(
    principal: AuthPrincipal,
    auth: AuthManager,
    thread_id: str,
    provider: str | None = None,
    model: str | None = None,
    allow_web3_signing: bool = False,
) -> dict[str, Any]:
    delegated_scopes = (
        principal.scopes
        if allow_web3_signing
        else [s for s in principal.scopes if s != "web3:sign"]
    )
    scoped_jwt = auth.create_scoped_internal_token(
        sub=principal.sub,
        scopes=delegated_scopes,
        target_audience="ship-mcp-internal",
        ttl_sec=120,
    )
    return {
        "configurable": {
            "thread_id": f"{principal.sub}:{thread_id}",
            "provider": provider,
            "model": model,
            "scoped_jwt": scoped_jwt,
        },
        "recursion_limit": 25,
    }


@router.get("/auth/jwks.json")
async def jwks_endpoint():
    if not settings.jwt_jwks_path.exists():
        raise HTTPException(status_code=404, detail="JWKS soubor nebyl inicializovan.")
    return json.loads(settings.jwt_jwks_path.read_text(encoding="utf-8"))


@router.post("/auth/login")
async def login(
    body: LoginRequest,
    response: Response,
    auth: AuthManager = Depends(get_auth_manager),
):
    user = await auth.authenticate_user(body.username, body.password)
    if not user:
        raise HTTPException(status_code=401, detail="Neplatne uzivatelske jmeno nebo heslo.")

    sid = None
    if body.issue_session_cookie:
        sid = await auth.create_session(user["username"], user["roles"], user["scopes"])
        response.set_cookie(
            key=settings.session_cookie_name,
            value=sid,
            httponly=True,
            secure=settings.cookie_secure,
            samesite="lax",
            max_age=settings.refresh_token_ttl_sec,
        )

    access_token, exp = auth.create_access_token(
        user["username"], user["roles"], user["scopes"], session_id=sid
    )
    refresh_token = await auth.create_refresh_token(user["username"])
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": settings.access_token_ttl_sec,
        "expires_at": exp,
        "session_active": sid is not None,
    }


@router.post("/auth/refresh")
async def refresh_tokens(body: RefreshRequest, auth: AuthManager = Depends(get_auth_manager)):
    return await auth.rotate_refresh_token(body.refresh_token)


@router.post("/auth/logout")
async def logout(
    response: Response,
    principal: AuthPrincipal = Depends(get_current_principal),
    auth: AuthManager = Depends(get_auth_manager),
):
    if principal.token_type == "access":
        await auth.blacklist_access_jti(principal.jti, principal.exp)
    if principal.session_id:
        await auth.destroy_session(principal.session_id)
    response.delete_cookie(settings.session_cookie_name)
    return {"status": "logged_out"}


@router.get("/auth/session")
async def current_session(principal: AuthPrincipal = Depends(get_current_principal)):
    return {
        "sub": principal.sub,
        "roles": principal.roles,
        "scopes": principal.scopes,
        "auth_type": principal.token_type,
        "expires_at": principal.exp,
    }


@router.post("/auth/scoped-token")
async def issue_scoped_token(
    body: ScopedTokenRequest,
    principal: AuthPrincipal = Depends(get_current_principal),
    auth: AuthManager = Depends(get_auth_manager),
):
    if "admin" not in principal.roles:
        forbidden = [s for s in body.scopes if s not in principal.scopes]
        if forbidden:
            raise HTTPException(status_code=403, detail=f"Nelze eskalovat prava: {forbidden}")

    ttl = min(max(body.ttl_sec, 10), 600)
    token = auth.create_scoped_internal_token(
        sub=principal.sub,
        scopes=body.scopes,
        target_audience=body.target_audience,
        ttl_sec=ttl,
    )
    return {"scoped_token": token, "expires_in": ttl, "audience": body.target_audience}


@router.get("/auth/sessions")
async def list_user_sessions(
    principal: AuthPrincipal = Depends(get_current_principal),
    auth: AuthManager = Depends(get_auth_manager),
):
    return {"sessions": await auth.list_sessions(principal.sub)}


@router.post("/auth/revoke-all")
async def emergency_revoke_all(
    response: Response,
    principal: AuthPrincipal = Depends(get_current_principal),
    auth: AuthManager = Depends(get_auth_manager),
):
    count = await auth.revoke_all_user_sessions(principal.sub)
    if principal.token_type == "access":
        await auth.blacklist_access_jti(principal.jti, principal.exp)
    response.delete_cookie(settings.session_cookie_name)
    return {"status": "revoked", "sessions_removed": count}


@router.post("/auth/ws-ticket")
async def issue_ws_ticket(
    principal: AuthPrincipal = Depends(get_current_principal),
    auth: AuthManager = Depends(get_auth_manager),
):
    ticket, ttl = await auth.create_ws_ticket(principal)
    return {"ticket": ticket, "expires_in": ttl}


@router.get("/brain/route")
async def preview_brain_route(
    request: Request,
    task_type: str = "triage",
    local_only: bool = False,
    _: AuthPrincipal = Depends(require_scopes("chat:read")),
):
    brain = request.app.state.providers.brain
    valid_task = task_type if task_type in ("triage", "reasoning", "coding", "structured") else "triage"
    decision = brain.resolve_route(task_type=valid_task, local_only_data=local_only)
    return {
        "mode": decision.mode,
        "task_type": decision.task_type,
        "primary_model": decision.primary_model,
        "fallback_chain": list(decision.fallback_chain),
        "tricks_enabled": list(decision.tricks_enabled),
    }


@router.get("/metrics")
async def prometheus_metrics(request: Request):
    wd: ShipWatchdog = request.app.state.watchdog
    lines = [
        "# HELP nexus_vllm_sleeping Whether vLLM sleep mode is active (1=sleeping, 0=awake).",
        "# TYPE nexus_vllm_sleeping gauge",
        f"nexus_vllm_sleeping {1 if wd.vllm_sleeping else 0}",
        "# HELP nexus_mcp_circuit_open Circuit breaker state per MCP target.",
        "# TYPE nexus_mcp_circuit_open gauge",
    ]
    for name, circuit in wd.circuits.items():
        val = 1 if circuit.state == "OPEN" else 0
        lines.append(f'nexus_mcp_circuit_open{{target="{name}"}} {val}')
    return Response(content="\\n".join(lines) + "\\n", media_type="text/plain; version=0.0.4")


@router.get("/providers")
async def list_providers(request: Request, _: AuthPrincipal = Depends(require_scopes("chat:read"))):
    return {"providers": request.app.state.providers.list_providers()}


@router.post("/chat")
async def chat_v10(
    req: ChatRequest,
    request: Request,
    principal: AuthPrincipal = Depends(require_scopes("chat:write")),
    auth: AuthManager = Depends(get_auth_manager),
):
    config = _build_graph_config(
        principal, auth, req.thread_id, req.provider, req.model, req.allow_web3_signing
    )
    result = await request.app.state.graph.ainvoke(
        {"messages": [HumanMessage(content=req.message)]},
        config=config,
    )
    if "__interrupt__" in result:
        return {"status": "awaiting_approval", "interrupt": result["__interrupt__"]}
    return {"status": "completed", "reply": result["messages"][-1].content}


@router.post("/approve-reprogram")
async def approve_reprogram_v10(
    req: ApproveRequest,
    request: Request,
    principal: AuthPrincipal = Depends(require_scopes("mcp:reprogram")),
    auth: AuthManager = Depends(get_auth_manager),
):
    config = _build_graph_config(principal, auth, req.thread_id)
    result = await request.app.state.graph.ainvoke(
        Command(resume={"approved": req.approved}),
        config=config,
    )
    return {"status": "completed", "reply": result["messages"][-1].content}


@router.get("/stream/sse")
async def sse_stream(
    thread_id: str,
    message: str,
    request: Request,
    principal: AuthPrincipal = Depends(require_scopes("chat:write")),
    auth: AuthManager = Depends(get_auth_manager),
):
    config = _build_graph_config(principal, auth, thread_id)

    async def event_generator():
        yield f"event: auth\\ndata: {json.dumps({'sub': principal.sub, 'exp': principal.exp})}\\n\\n"
        try:
            async for event in request.app.state.graph.astream_events(
                {"messages": [HumanMessage(content=message)]},
                config=config,
                version="v2",
            ):
                if await request.is_disconnected():
                    break
                kind = event.get("event")
                if kind == "on_chat_model_stream":
                    chunk = event["data"].get("chunk")
                    if chunk and getattr(chunk, "content", None):
                        yield f"event: token\\ndata: {json.dumps({'token': chunk.content})}\\n\\n"
                elif kind in ("on_tool_start", "on_tool_end"):
                    yield f"event: tool\\ndata: {json.dumps({'tool': event.get('name'), 'phase': kind})}\\n\\n"
            yield "event: done\\ndata: {}\\n\\n"
        except Exception as exc:
            yield f"event: error\\ndata: {json.dumps({'detail': str(exc)})}\\n\\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.websocket("/ws/duplex")
async def duplex_ws(websocket: WebSocket):
    subproto = None
    for p in websocket.headers.get("sec-websocket-protocol", "").split(","):
        p = p.strip()
        if p.startswith("bearer."):
            subproto = p
            break

    try:
        principal = await authenticate_websocket(websocket, required_scopes=("chat:read", "chat:write"))
    except HTTPException as exc:
        await websocket.close(code=4001, reason=str(exc.detail))
        return

    await websocket.accept(subprotocol=subproto)
    await websocket.send_json({"type": "auth_ok", "sub": principal.sub, "expires_at": principal.exp})

    auth: AuthManager = websocket.app.state.auth
    try:
        while True:
            raw = await websocket.receive_json()
            if int(time.time()) >= principal.exp:
                await websocket.send_json({"type": "error", "code": "token_expired"})
                await websocket.close(code=4001, reason="Token expired")
                return

            msg_type = raw.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong", "ts": int(time.time())})

            elif msg_type == "auth_refresh":
                principal = await auth.verify_token_or_session(bearer_token=raw.get("access_token"))
                await websocket.send_json({"type": "auth_refreshed", "expires_at": principal.exp})

            elif msg_type == "chat":
                thread_id = raw.get("thread_id", "ws-default")
                config = _build_graph_config(principal, auth, thread_id)
                async for event in websocket.app.state.graph.astream_events(
                    {"messages": [HumanMessage(content=raw.get("message", ""))]},
                    config=config,
                    version="v2",
                ):
                    if event.get("event") == "on_chat_model_stream":
                        chunk = event["data"].get("chunk")
                        if chunk and getattr(chunk, "content", None):
                            await websocket.send_json({"type": "token", "data": chunk.content})
                await websocket.send_json({"type": "chat_done", "thread_id": thread_id})
    except WebSocketDisconnect:
        return


@router.post("/webhooks/{source}", status_code=202)
async def webhook_ingest(
    source: str,
    request: Request,
    auth: AuthManager = Depends(get_auth_manager),
):
    from app.auth import verify_edge_origin_secret

    verify_edge_origin_secret(request)
    raw_body = await request.body()
    await auth.verify_webhook_signature(
        raw_body=raw_body,
        signature_header=request.headers.get("X-Webhook-Signature"),
        timestamp_header=request.headers.get("X-Webhook-Timestamp"),
    )

    payload = json.loads(raw_body.decode("utf-8") or "{}")
    wh_principal = AuthPrincipal(
        sub=f"webhook:{source}",
        roles=["service-delegated"],
        scopes=["chat:write", "osint:run"],
        token_type="scoped",
        jti="wh",
        exp=int(time.time()) + 120,
    )
    thread_id = f"wh-{source}-{int(time.time())}"
    config = _build_graph_config(wh_principal, auth, thread_id)
    prompt = f"Zpracuj prichozi webhook ze zdroje '{source}': {json.dumps(payload, ensure_ascii=False)}"

    asyncio.create_task(
        request.app.state.graph.ainvoke(
            {"messages": [HumanMessage(content=prompt)]},
            config=config,
        )
    )
    return {"status": "accepted", "source": source, "thread_id": thread_id}


@router.get("/watchdog/status")
async def watchdog_status(
    request: Request,
    _: AuthPrincipal = Depends(require_scopes("admin")),
):
    wd: ShipWatchdog = request.app.state.watchdog
    return {
        "vllm_sleeping": wd.vllm_sleeping,
        "circuits": {
            k: {"state": v.state, "recent_failures": len(v.failures)}
            for k, v in wd.circuits.items()
        },
    }


@router.post("/watchdog/vllm-sleep")
async def toggle_vllm_sleep(
    request: Request,
    sleep: bool = True,
    level: int = 1,
    _: AuthPrincipal = Depends(require_scopes("admin")),
):
    try:
        return await request.app.state.watchdog.set_vllm_sleep(sleep=sleep, level=level)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


class VerifyTokenRequest(BaseModel):
    token: str
    audience: str | None = None


class McpCallRequest(BaseModel):
    tool: str
    args: dict = Field(default_factory=dict)


@router.post("/auth/verify")
async def verify_jwt_endpoint(
    req: VerifyTokenRequest,
    auth: AuthManager = Depends(get_auth_manager),
):
    try:
        claims = auth._decode_jwt(req.token, audience=req.audience)
        return {"valid": True, "claims": claims}
    except Exception as exc:
        return {"valid": False, "reason": str(exc)}


@router.post("/auth/keys/rotate")
async def rotate_rs256_keys(
    principal: AuthPrincipal = Depends(require_scopes("admin")),
    auth: AuthManager = Depends(get_auth_manager),
):
    """Generuje novy 2048-bit RS256 par a aktualizuje jwks.json s docasnym zachovanim predchoziho kid."""
    import secrets as _secrets
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    new_kid = f"nexus-rs256-{_secrets.token_hex(4)}"
    priv_pem = key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )
    pub_pem = key.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    settings.jwt_private_key_path.parent.mkdir(parents=True, exist_ok=True)
    settings.jwt_private_key_path.write_bytes(priv_pem)
    settings.jwt_public_key_path.write_bytes(pub_pem)
    settings.jwt_key_id = new_kid
    auth._audit("jwt_key_rotated", principal.sub, "allow", kid=new_kid)
    return {"ok": True, "new_kid": new_kid}


@router.get("/mcp/tools")
async def list_mcp_tools(principal: AuthPrincipal = Depends(require_scopes("chat:read"))):
    import httpx
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(
            f"{settings.agentgateway_url}/mcp/tools",
            headers={"X-User-Scopes": ",".join(principal.scopes)},
        )
        if resp.status_code >= 400:
            raise HTTPException(status_code=502, detail="AgentGateway vratil chybu pri nacitani MCP nastroju.")
        return resp.json()


@router.post("/mcp/call")
async def call_mcp_tool(
    req: McpCallRequest,
    principal: AuthPrincipal = Depends(require_scopes("chat:write")),
):
    import httpx
    scoped_jwt = principal
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{settings.agentgateway_url}/mcp/call",
            json={"tool": req.tool, "args": req.args},
            headers={"X-User-Sub": scoped_jwt.sub, "X-User-Scopes": ",".join(scoped_jwt.scopes)},
        )
        if resp.status_code == 403:
            raise HTTPException(status_code=403, detail=f"RBAC zamitl volani nastroje {req.tool}.")
        if resp.status_code >= 400:
            raise HTTPException(status_code=502, detail=f"MCP volani selhalo ({resp.status_code}).")
        return resp.json()


@router.get("/agents/runs")
async def list_agent_runs(
    request: Request,
    principal: AuthPrincipal = Depends(require_scopes("chat:read")),
):
    """Vraci historii behov agenta z PostgreSQL checkpointeru pro prihlaseneho uzivatele."""
    valkey = request.app.state.valkey
    raw_ids = await valkey.lrange(f"agent_runs:{principal.sub}", 0, 19)
    return {"sub": principal.sub, "runs": raw_ids}


@router.get("/audit")
async def get_audit_events(
    request: Request,
    _: AuthPrincipal = Depends(require_scopes("admin")),
):
    """Administratorsky pohled na posledni bezpecnostni udalosti."""
    valkey = request.app.state.valkey
    events = await valkey.lrange("audit_events", 0, 49)
    return {"events": [json.loads(e) for e in events]}
`,
  },
  {
    path: 'services/agent-core/app/main.py',
    category: 'agent-core',
    language: 'python',
    description: 'FastAPI lifespan s odolným Postgres poolem, Valkey, Auth a Watchdogem.',
    content: `import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from redis.asyncio import Redis

from app.api_v10 import router as v10_router
from app.auth import AuthManager
from app.config import settings
from app.graph import build_agent_graph
from app.nexusx_router import router as nexusx_router
from app.omni_router import router as omni_router
from app.providers import ProviderRegistry
from app.reprogrammer import SelfReprogrammer
from app.watchdog import GatewayConfigManager, ShipWatchdog

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool = AsyncConnectionPool(
        conninfo=settings.database_url,
        max_size=20,
        open=False,
        check=AsyncConnectionPool.check_connection,
        kwargs={"autocommit": True, "row_factory": dict_row},
    )
    await pool.open()

    valkey = Redis.from_url(settings.valkey_url, decode_responses=True)
    auth = AuthManager(valkey)
    await auth.ensure_bootstrap_user()

    checkpointer = AsyncPostgresSaver(pool)
    await checkpointer.setup()

    providers = ProviderRegistry()
    gw_manager = GatewayConfigManager(settings.gateway_config_path)
    watchdog = ShipWatchdog(gw_manager)
    reprogrammer = SelfReprogrammer(gw_manager, providers=providers)

    app.state.valkey = valkey
    app.state.auth = auth
    app.state.providers = providers
    app.state.watchdog = watchdog
    app.state.graph = build_agent_graph(checkpointer, reprogrammer, providers=providers)

    watchdog_task = asyncio.create_task(watchdog.run_forever(interval_sec=20))
    try:
        yield
    finally:
        watchdog.stop()
        watchdog_task.cancel()
        await valkey.aclose()
        await pool.close()


app = FastAPI(title="Ship Agent Core v10", lifespan=lifespan)
app.include_router(v10_router)
app.include_router(omni_router)
app.include_router(nexusx_router)


@app.get("/health")
async def health():
    return {"status": "ok"}
`,
  },
];
