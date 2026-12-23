import type { ProjectFile } from './types';

const DOCKERIGNORE = `.git
.venv
__pycache__
*.pyc
.ruff_cache
.env
.env.*
`;

export const MCP_SERVICES_FILES: ProjectFile[] = [
  // ================= MCP RUNNER =================
  {
    path: 'services/mcp-runner/pyproject.toml',
    category: 'mcp-runner',
    language: 'toml',
    description: 'Závislosti pro izolovaný supervisor dynamických MCP pluginů.',
    content: `[project]
name = "ship-mcp-runner"
version = "0.1.0"
requires-python = ">=3.13"
dependencies = [
    "fastapi>=0.115.0",
    "uvicorn[standard]>=0.34.0",
    "pydantic-settings>=2.7.0",
    "httpx>=0.28.0",
    "mcp>=2.3.0",
]
`,
  },
  {
    path: 'services/mcp-runner/.dockerignore',
    category: 'mcp-runner',
    language: 'text',
    description: 'Docker build ignore soubor.',
    content: DOCKERIGNORE,
  },
  {
    path: 'services/mcp-runner/Dockerfile',
    category: 'mcp-runner',
    language: 'dockerfile',
    description: 'Neprivilegovaný runtime image (UID 10001) pro MCP Runner.',
    content: `# syntax=docker/dockerfile:1
FROM python:3.13-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable

FROM python:3.13-slim AS runtime
RUN groupadd --gid 10001 mcpworker && \\
    useradd --uid 10001 --gid 10001 --shell /usr/sbin/nologin mcpworker && \\
    mkdir -p /opt/mcp-plugins /var/lib/mcp-runner && \\
    chown -R mcpworker:mcpworker /var/lib/mcp-runner
WORKDIR /app
COPY --from=builder --chown=mcpworker:mcpworker /app/.venv /app/.venv
COPY --from=builder --chown=mcpworker:mcpworker /app/app /app/app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER mcpworker
EXPOSE 8099
CMD ["uvicorn", "app.runner:app", "--host", "0.0.0.0", "--port", "8099"]
`,
  },
  {
    path: 'services/mcp-runner/app/__init__.py',
    category: 'mcp-runner',
    language: 'python',
    description: 'Inicializace balíčku app.',
    content: '',
  },
  {
    path: 'services/mcp-runner/app/runner.py',
    category: 'mcp-runner',
    language: 'python',
    description: 'Process supervisor s RLIMIT limity, čistým ENV a mapou portů 8100–8199.',
    content: `import asyncio
import json
import logging
import os
import re
import resource
import sys
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic_settings import BaseSettings

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ship.mcp_runner")

PLUGIN_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")


class RunnerSettings(BaseSettings):
    plugins_dir: Path = Path("/opt/mcp-plugins")
    state_dir: Path = Path("/var/lib/mcp-runner")
    port_range_start: int = 8100
    port_range_end: int = 8199
    max_restarts_in_window: int = 3
    restart_window_sec: int = 300
    plugin_rlimit_as_bytes: int = 1024 * 1024 * 1024
    plugin_rlimit_nofile: int = 256


settings = RunnerSettings()


@dataclass
class ManagedPlugin:
    name: str
    port: int
    path: Path
    process: asyncio.subprocess.Process | None = None
    status: str = "STOPPED"
    restart_timestamps: list[float] = field(default_factory=list)


def _apply_sandbox_limits() -> None:
    resource.setrlimit(
        resource.RLIMIT_AS,
        (settings.plugin_rlimit_as_bytes, settings.plugin_rlimit_as_bytes),
    )
    resource.setrlimit(
        resource.RLIMIT_NOFILE,
        (settings.plugin_rlimit_nofile, settings.plugin_rlimit_nofile),
    )


class PluginSupervisor:
    def __init__(self) -> None:
        self.plugins: dict[str, ManagedPlugin] = {}
        self.port_map_file = settings.state_dir / "ports.json"
        self.port_map: dict[str, int] = {}
        self._lock = asyncio.Lock()
        self._running = False

    def _load_ports(self) -> None:
        settings.state_dir.mkdir(parents=True, exist_ok=True)
        if self.port_map_file.exists():
            self.port_map = json.loads(self.port_map_file.read_text(encoding="utf-8"))

    def _save_ports(self) -> None:
        tmp = self.port_map_file.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(self.port_map, indent=2), encoding="utf-8")
        os.replace(tmp, self.port_map_file)

    def _allocate_port(self, name: str) -> int:
        if name in self.port_map:
            return self.port_map[name]
        used = set(self.port_map.values())
        for port in range(settings.port_range_start, settings.port_range_end + 1):
            if port not in used:
                self.port_map[name] = port
                self._save_ports()
                return port
        raise RuntimeError("Vycerpan rozsah portu pro MCP pluginy (8100-8199).")

    @staticmethod
    def _validate_name(name: str) -> str:
        if not PLUGIN_NAME_RE.match(name):
            raise ValueError(f"Neplatny nazev pluginu: {name}")
        return name

    async def _wait_for_port(self, port: int, proc: asyncio.subprocess.Process, timeout: float = 12.0) -> None:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if proc.returncode is not None:
                raise RuntimeError(f"Proces pluginu predcasne skoncil s kodem {proc.returncode}")
            try:
                _, writer = await asyncio.open_connection("127.0.0.1", port)
                writer.close()
                await writer.wait_closed()
                return
            except OSError:
                await asyncio.sleep(0.25)
        raise TimeoutError(f"Plugin nenabehl na portu {port} do {timeout}s.")

    async def _stop_process(self, plugin: ManagedPlugin) -> None:
        if plugin.process and plugin.process.returncode is None:
            plugin.process.terminate()
            try:
                await asyncio.wait_for(plugin.process.wait(), timeout=5.0)
            except asyncio.TimeoutError:
                plugin.process.kill()
                await plugin.process.wait()
        plugin.process = None
        plugin.status = "STOPPED"

    async def deploy_plugin(self, name: str) -> ManagedPlugin:
        name = self._validate_name(name)
        plugin_path = (settings.plugins_dir / f"{name}.py").resolve()
        if plugin_path.parent != settings.plugins_dir.resolve() or not plugin_path.exists():
            raise FileNotFoundError(f"Soubor pluginu nenalezen: {name}.py")

        async with self._lock:
            port = self._allocate_port(name)
            if name in self.plugins:
                await self._stop_process(self.plugins[name])

            clean_env = {
                "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
                "HOME": "/tmp",
                "TMPDIR": "/tmp",
                "MCP_PORT": str(port),
                "PYTHONUNBUFFERED": "1",
                "PYTHONDONTWRITEBYTECODE": "1",
            }
            proc = await asyncio.create_subprocess_exec(
                sys.executable,
                str(plugin_path),
                env=clean_env,
                preexec_fn=_apply_sandbox_limits,
            )
            plugin = ManagedPlugin(name=name, port=port, path=plugin_path, process=proc, status="STARTING")
            self.plugins[name] = plugin

        try:
            await self._wait_for_port(port, proc)
            plugin.status = "RUNNING"
            return plugin
        except Exception:
            await self._stop_process(plugin)
            plugin.status = "CRASHED"
            raise

    async def remove_plugin(self, name: str) -> None:
        name = self._validate_name(name)
        async with self._lock:
            if name in self.plugins:
                await self._stop_process(self.plugins[name])
                del self.plugins[name]

    async def bootstrap_existing(self) -> None:
        self._load_ports()
        if not settings.plugins_dir.exists():
            return
        for py_file in sorted(settings.plugins_dir.glob("*.py")):
            name = py_file.stem
            if PLUGIN_NAME_RE.match(name):
                try:
                    await self.deploy_plugin(name)
                except Exception as exc:
                    logger.error("Start pluginu '%s' selhal: %s", name, exc)

    async def supervise_forever(self, interval_sec: float = 5.0) -> None:
        self._running = True
        while self._running:
            now = time.monotonic()
            for name, plugin in list(self.plugins.items()):
                if plugin.status == "RUNNING" and plugin.process and plugin.process.returncode is not None:
                    plugin.restart_timestamps = [
                        t for t in plugin.restart_timestamps
                        if now - t < settings.restart_window_sec
                    ]
                    if len(plugin.restart_timestamps) >= settings.max_restarts_in_window:
                        plugin.status = "CRASHED"
                        continue
                    plugin.restart_timestamps.append(now)
                    try:
                        await self.deploy_plugin(name)
                    except Exception as exc:
                        logger.error("Restart '%s' selhal: %s", name, exc)
            await asyncio.sleep(interval_sec)

    async def shutdown(self) -> None:
        self._running = False
        async with self._lock:
            for plugin in self.plugins.values():
                await self._stop_process(plugin)


supervisor = PluginSupervisor()


@asynccontextmanager
async def lifespan(_: FastAPI):
    await supervisor.bootstrap_existing()
    task = asyncio.create_task(supervisor.supervise_forever())
    try:
        yield
    finally:
        task.cancel()
        await supervisor.shutdown()


app = FastAPI(title="Ship MCP Runner", lifespan=lifespan)


@app.post("/plugins/{name}/deploy")
async def deploy_plugin(name: str):
    try:
        plugin = await supervisor.deploy_plugin(name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Chyba startu pluginu: {exc}") from exc
    return {"name": plugin.name, "port": plugin.port, "status": plugin.status, "url": f"http://mcp-runner:{plugin.port}/mcp"}


@app.delete("/plugins/{name}")
async def stop_plugin(name: str):
    await supervisor.remove_plugin(name)
    return {"name": name, "status": "STOPPED"}


@app.get("/health")
async def health():
    return {"status": "ok", "plugins": {name: {"port": p.port, "status": p.status} for name, p in supervisor.plugins.items()}}
`,
  },

  // ================= MCP OSINT =================
  {
    path: 'services/mcp-osint/pyproject.toml',
    category: 'mcp-osint',
    language: 'toml',
    description: 'Závislosti pro bezklíčový pasivní OSINT server.',
    content: `[project]
name = "ship-mcp-osint"
version = "0.1.0"
requires-python = ">=3.13"
dependencies = [
    "mcp>=2.3.0",
    "httpx>=0.28.0",
    "dnspython>=2.7.0",
]
`,
  },
  {
    path: 'services/mcp-osint/.dockerignore',
    category: 'mcp-osint',
    language: 'text',
    description: 'Docker build ignore soubor.',
    content: DOCKERIGNORE,
  },
  {
    path: 'services/mcp-osint/Dockerfile',
    category: 'mcp-osint',
    language: 'dockerfile',
    description: 'Neprivilegovaný runtime image (UID 10003) pro OSINT MCP.',
    content: `# syntax=docker/dockerfile:1
FROM python:3.13-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable

FROM python:3.13-slim AS runtime
RUN groupadd --gid 10003 osintuser && useradd --uid 10003 --gid 10003 --shell /usr/sbin/nologin osintuser
WORKDIR /app
COPY --from=builder --chown=osintuser:osintuser /app/.venv /app/.venv
COPY --from=builder --chown=osintuser:osintuser /app/app /app/app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER osintuser
EXPOSE 8095
CMD ["python", "-m", "app.osint_server"]
`,
  },
  {
    path: 'services/mcp-osint/app/__init__.py',
    category: 'mcp-osint',
    language: 'python',
    description: 'Inicializace balíčku app.',
    content: '',
  },
  {
    path: 'services/mcp-osint/app/osint_server.py',
    category: 'mcp-osint',
    language: 'python',
    description: '13 pasivních OSINT nástrojů bez API klíče s přísnou SSRF ochranou a korelačním auditem.',
    content: `import ipaddress
import json
import socket
import ssl
from urllib.parse import urlparse

import dns.resolver
import dns.reversename
import httpx
from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings

mcp = MCPServer("ship-passive-osint")


def _assert_public_ip(ip_str: str) -> None:
    ip = ipaddress.ip_address(ip_str)
    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
        raise ValueError(f"SSRF ochrana: cilova IP {ip_str} neni verejna!")


def _assert_safe_domain(domain: str) -> str:
    clean = domain.strip().lower().rstrip(".")
    if not clean or "/" in clean or " " in clean:
        raise ValueError("Neplatny nazev domeny.")
    try:
        for info in socket.getaddrinfo(clean, None):
            _assert_public_ip(info[4][0])
    except socket.gaierror:
        pass
    return clean


@mcp.tool()
async def osint_dns_and_email_auth(domain: str) -> str:
    """Pasivne zjisti DNS zaznamy (A, AAAA, MX, NS, TXT) a zkontroluje SPF/DMARC."""
    clean = _assert_safe_domain(domain)
    result: dict = {"domain": clean, "records": {}, "email_security": {}}
    resolver = dns.resolver.Resolver()
    resolver.timeout = 4.0
    resolver.lifetime = 6.0

    for rtype in ("A", "AAAA", "MX", "NS", "TXT"):
        try:
            answers = resolver.resolve(clean, rtype)
            result["records"][rtype] = [r.to_text().strip('"') for r in answers]
        except Exception:
            result["records"][rtype] = []

    txts = result["records"].get("TXT", [])
    result["email_security"]["spf_present"] = any("v=spf1" in t.lower() for t in txts)
    try:
        dmarc = resolver.resolve(f"_dmarc.{clean}", "TXT")
        result["email_security"]["dmarc"] = [r.to_text().strip('"') for r in dmarc]
    except Exception:
        result["email_security"]["dmarc"] = []

    return json.dumps(result, ensure_ascii=False, indent=2)


@mcp.tool()
async def osint_rdap_lookup(target: str) -> str:
    """Zjisti verejne registracni udaje domeny nebo IP pres bezklicovy protokol RDAP."""
    clean = target.strip().lower()
    is_ip = False
    try:
        _assert_public_ip(clean)
        is_ip = True
    except ValueError as exc:
        if "SSRF" in str(exc):
            raise
        clean = _assert_safe_domain(clean)

    url = f"https://rdap.org/{'ip' if is_ip else 'domain'}/{clean}"
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
        resp = await client.get(url)
        if resp.status_code != 200:
            return f"RDAP dotaz vratil status {resp.status_code}"
        data = resp.json()
        summary = {
            "handle": data.get("handle"),
            "ldhName": data.get("ldhName"),
            "status": data.get("status"),
            "events": data.get("events", [])[:6],
            "nameservers": [n.get("ldhName") for n in data.get("nameservers", [])],
        }
        return json.dumps(summary, ensure_ascii=False, indent=2)


@mcp.tool()
async def osint_crtsh_subdomains(domain: str, limit: int = 40) -> str:
    """Pasivne vyhleda subdomeny z verejnych Certificate Transparency logu (crt.sh)."""
    clean = _assert_safe_domain(domain)
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(f"https://crt.sh/?q=%25.{clean}&output=json")
        if resp.status_code != 200:
            return f"crt.sh nedostupne (HTTP {resp.status_code})"
        rows = resp.json()
        names = sorted({
            name.strip().lower()
            for row in rows
            for name in str(row.get("name_value", "")).splitlines()
            if clean in name
        })
        return json.dumps({"domain": clean, "count": len(names), "subdomains": names[:limit]}, indent=2)


@mcp.tool()
async def osint_shodan_internetdb(ip_address: str) -> str:
    """Ziska verejne porty, CPE a znama CVE pro IP pres bezklicove Shodan InternetDB API."""
    _assert_public_ip(ip_address.strip())
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(f"https://internetdb.shodan.io/{ip_address.strip()}")
        if resp.status_code == 404:
            return f"Pro IP {ip_address} nejsou v InternetDB zadne zaznamy."
        resp.raise_for_status()
        return json.dumps(resp.json(), indent=2)


@mcp.tool()
async def osint_wayback_snapshots(domain_or_url: str, limit: int = 20) -> str:
    """Vrati seznam archivovanych URL z Wayback Machine CDX API."""
    parsed = urlparse(domain_or_url if "://" in domain_or_url else f"https://{domain_or_url}")
    _assert_safe_domain(parsed.hostname or "")
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            "https://web.archive.org/cdx/search/cdx",
            params={
                "url": f"{parsed.hostname}/*",
                "output": "json",
                "fl": "timestamp,original,statuscode,mimetype",
                "collapse": "urlkey",
                "limit": str(min(limit, 50)),
            },
        )
        resp.raise_for_status()
        return resp.text[:8000]


@mcp.tool()
async def osint_http_and_tls_audit(url: str) -> str:
    """Zkontroluje bezpecnostni HTTP hlavicky a platnost TLS certifikatu."""
    parsed = urlparse(url if "://" in url else f"https://{url}")
    host = _assert_safe_domain(parsed.hostname or "")
    port = parsed.port or (443 if parsed.scheme == "https" else 80)

    tls_info = {}
    if parsed.scheme == "https":
        ctx = ssl.create_default_context()
        with socket.create_connection((host, port), timeout=5.0) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert()
                tls_info = {
                    "subject": cert.get("subject"),
                    "issuer": cert.get("issuer"),
                    "notAfter": cert.get("notAfter"),
                }

    async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
        resp = await client.head(f"{parsed.scheme}://{host}:{port}{parsed.path or '/'}")
        sec_headers = {
            h: resp.headers.get(h)
            for h in (
                "strict-transport-security",
                "content-security-policy",
                "x-frame-options",
                "x-content-type-options",
                "server",
            )
        }
    return json.dumps({"status": resp.status_code, "headers": sec_headers, "tls": tls_info}, indent=2)


@mcp.tool()
async def osint_cve_lookup(cve_id: str) -> str:
    """Vyhleda detail zranitelnosti pres verejne CIRCL CVE API."""
    clean = cve_id.strip().upper()
    if not clean.startswith("CVE-"):
        raise ValueError("Zadej ID ve formatu CVE-YYYY-NNNN.")
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(f"https://cve.circl.lu/api/cve/{clean}")
        if resp.status_code != 200 or not resp.text:
            return f"CVE '{clean}' nenalezeno."
        return resp.text[:6000]


@mcp.tool()
async def osint_asn_bgp_lookup(ip_address: str) -> str:
    """Pasivne zjisti ASN, prefix a BGP routing pres verejne RIPEstat API (bez klice)."""
    clean = ip_address.strip()
    _assert_public_ip(clean)
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            "https://stat.ripe.net/data/prefix-overview/data.json",
            params={"resource": clean},
        )
        resp.raise_for_status()
        data = resp.json().get("data", {})
        return json.dumps({
            "resource": data.get("resource"),
            "announced": data.get("announced"),
            "asns": data.get("asns", []),
        }, indent=2)


@mcp.tool()
async def osint_security_headers_grade(url: str) -> str:
    """Oznamkuje bezpecnostni HTTP hlavicky (A-F) vcetne HSTS, CSP, COOP/CORP a Permissions-Policy."""
    parsed = urlparse(url if "://" in url else f"https://{url}")
    host = _assert_safe_domain(parsed.hostname or "")
    target = f"{parsed.scheme}://{host}{parsed.path or '/'}"
    checks = (
        "strict-transport-security",
        "content-security-policy",
        "x-content-type-options",
        "x-frame-options",
        "referrer-policy",
        "permissions-policy",
    )
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
        resp = await client.get(target)
        present = {h: bool(resp.headers.get(h)) for h in checks}
        score = sum(1 for v in present.values() if v)
        grade = "A" if score == 6 else "B" if score >= 5 else "C" if score >= 3 else "D" if score >= 2 else "F"
        return json.dumps({"url": target, "grade": grade, "score": f"{score}/6", "headers": present}, indent=2)


@mcp.tool()
async def osint_robots_and_security_txt(domain: str) -> str:
    """Pasivne stahne /robots.txt a /.well-known/security.txt s SSRF ochranou."""
    clean = _assert_safe_domain(domain)
    out: dict[str, str] = {}
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=False) as client:
        for path in ("/robots.txt", "/.well-known/security.txt"):
            try:
                resp = await client.get(f"https://{clean}{path}")
                out[path] = resp.text[:2500] if resp.status_code == 200 else f"HTTP {resp.status_code}"
            except Exception as exc:
                out[path] = f"CHYBA: {exc}"
    return json.dumps({"domain": clean, "files": out}, ensure_ascii=False, indent=2)


@mcp.tool()
async def osint_ip_reverse_ptr(ip_address: str) -> str:
    """Provede pasivni reverzni DNS (PTR) dotaz pro verejnou IP adresu."""
    clean = ip_address.strip()
    _assert_public_ip(clean)
    rev_name = dns.reversename.from_address(clean)
    resolver = dns.resolver.Resolver()
    resolver.timeout = 4.0
    resolver.lifetime = 6.0
    try:
        answers = resolver.resolve(rev_name, "PTR")
        ptrs = [r.to_text().rstrip(".") for r in answers]
    except Exception:
        ptrs = []
    return json.dumps({"ip": clean, "ptr": ptrs}, indent=2)


@mcp.tool()
async def osint_urlhaus_passive_check(host: str) -> str:
    """Pasivne overi host v verejne databazi abuse.ch URLhaus (bez API klice)."""
    clean = _assert_safe_domain(host)
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post("https://urlhaus-api.abuse.ch/v1/host/", data={"host": clean})
        if resp.status_code != 200:
            return f"URLhaus vratil status {resp.status_code}"
        data = resp.json()
        return json.dumps({
            "host": clean,
            "query_status": data.get("query_status"),
            "url_count": data.get("url_count"),
            "blacklists": data.get("blacklists"),
        }, indent=2)


@mcp.tool()
async def osint_domain_risk_correlate(domain: str) -> str:
    """Koreluje DNS/SPF/DMARC, znamku HTTP hlavicek a prvni verejnou IP do souhrnneho risk reportu."""
    clean = _assert_safe_domain(domain)
    dns_data = json.loads(await osint_dns_and_email_auth(clean))
    grade_data = json.loads(await osint_security_headers_grade(f"https://{clean}"))
    findings: list[str] = []
    if not dns_data["email_security"].get("spf_present"):
        findings.append("Chybi SPF zaznam (riziko spoofing emailu).")
    if not dns_data["email_security"].get("dmarc"):
        findings.append("Chybi _dmarc zaznam.")
    if grade_data.get("grade") in ("D", "F"):
        findings.append(f"Slabe bezpecnostni HTTP hlavicky (znamka {grade_data.get('grade')}).")
    shodan_summary = None
    a_records = dns_data["records"].get("A", [])
    if a_records:
        try:
            _assert_public_ip(a_records[0])
            raw_shodan = await osint_shodan_internetdb(a_records[0])
            if raw_shodan.startswith("{"):
                shodan_summary = json.loads(raw_shodan)
                if shodan_summary.get("vulns"):
                    findings.append(f"Shodan eviduje CVE: {', '.join(shodan_summary['vulns'][:5])}")
        except Exception:
            pass
    risk_level = "high" if len(findings) >= 3 else "medium" if len(findings) >= 1 else "low"
    return json.dumps({
        "domain": clean,
        "risk_level": risk_level,
        "header_grade": grade_data.get("grade"),
        "findings": findings,
        "primary_ip": a_records[0] if a_records else None,
        "open_ports": shodan_summary.get("ports") if isinstance(shodan_summary, dict) else [],
    }, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host="0.0.0.0",
        port=8095,
        stateless_http=True,
        transport_security=TransportSecuritySettings(
            allowed_hosts=["localhost:*", "127.0.0.1:*", "mcp-osint:*", "bifrost:*"]
        ),
    )
`,
  },

  // ================= MCP MEMORY =================
  {
    path: 'services/mcp-memory/pyproject.toml',
    category: 'mcp-memory',
    language: 'toml',
    description: 'Závislosti pro vektorovou paměť pgvectorscale a SeaweedFS S3.',
    content: `[project]
name = "ship-mcp-memory"
version = "0.1.0"
requires-python = ">=3.13"
dependencies = [
    "mcp>=2.3.0",
    "pydantic-settings>=2.7.0",
    "psycopg[binary,pool]>=3.2.0",
    "httpx>=0.28.0",
    "boto3>=1.35.0",
]
`,
  },
  {
    path: 'services/mcp-memory/.dockerignore',
    category: 'mcp-memory',
    language: 'text',
    description: 'Docker build ignore soubor.',
    content: DOCKERIGNORE,
  },
  {
    path: 'services/mcp-memory/Dockerfile',
    category: 'mcp-memory',
    language: 'dockerfile',
    description: 'Neprivilegovaný runtime image (UID 10005) pro Memory & S3 MCP.',
    content: `# syntax=docker/dockerfile:1
FROM python:3.13-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable

FROM python:3.13-slim AS runtime
RUN groupadd --gid 10005 memuser && useradd --uid 10005 --gid 10005 --shell /usr/sbin/nologin memuser
WORKDIR /app
COPY --from=builder --chown=memuser:memuser /app/.venv /app/.venv
COPY --from=builder --chown=memuser:memuser /app/app /app/app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER memuser
EXPOSE 8096
CMD ["python", "-m", "app.memory_server"]
`,
  },
  {
    path: 'services/mcp-memory/app/__init__.py',
    category: 'mcp-memory',
    language: 'python',
    description: 'Inicializace balíčku app.',
    content: '',
  },
  {
    path: 'services/mcp-memory/app/memory_server.py',
    category: 'mcp-memory',
    language: 'python',
    description: 'Nástroje memory_store, memory_search (bge-m3 DiskANN) a S3 artifact_* operace.',
    content: `import json

import boto3
import httpx
from botocore.exceptions import ClientError
from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from pydantic_settings import BaseSettings


class MemorySettings(BaseSettings):
    database_url: str
    embedding_base_url: str = "http://bifrost:8080/v1"
    embedding_model: str = "ollama/bge-m3"
    s3_endpoint: str = "http://seaweedfs:8333"
    s3_access_key: str
    s3_secret_key: str
    s3_bucket: str = "agent-artifacts"


settings = MemorySettings()
pool: AsyncConnectionPool | None = None

s3_client = boto3.client(
    "s3",
    endpoint_url=settings.s3_endpoint,
    aws_access_key_id=settings.s3_access_key,
    aws_secret_access_key=settings.s3_secret_key,
)


async def _get_pool() -> AsyncConnectionPool:
    global pool
    if pool is None:
        pool = AsyncConnectionPool(
            conninfo=settings.database_url,
            max_size=10,
            open=False,
            check=AsyncConnectionPool.check_connection,
            kwargs={"autocommit": True, "row_factory": dict_row},
        )
        await pool.open()
    return pool


async def _embed(text: str) -> list[float]:
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            f"{settings.embedding_base_url}/embeddings",
            headers={"Authorization": "Bearer no-key-local"},
            json={"model": settings.embedding_model, "input": text},
        )
        resp.raise_for_status()
        return resp.json()["data"][0]["embedding"]


def _ensure_bucket() -> None:
    try:
        s3_client.head_bucket(Bucket=settings.s3_bucket)
    except ClientError:
        s3_client.create_bucket(Bucket=settings.s3_bucket)


mcp = MCPServer("ship-memory-and-store")


@mcp.tool()
async def memory_store(content: str, namespace: str = "default", metadata_json: str = "{}") -> str:
    """Ulozi fakt, poznatek nebo vysledek analyzy do vektorove pameti (pgvectorscale)."""
    vec = await _embed(content)
    vec_literal = "[" + ",".join(str(x) for x in vec) + "]"
    meta = json.loads(metadata_json)
    db = await _get_pool()
    async with db.connection() as conn:
        row = await (
            await conn.execute(
                """
                INSERT INTO agent_memories (namespace, content, metadata, embedding)
                VALUES (%s, %s, %s::jsonb, %s::vector)
                RETURNING id, created_at
                """,
                (namespace, content, json.dumps(meta), vec_literal),
            )
        ).fetchone()
    return json.dumps({"stored_id": row["id"], "namespace": namespace}, default=str)


@mcp.tool()
async def memory_search(query: str, namespace: str = "default", top_k: int = 5) -> str:
    """Vyhleda semanticky nejpodobnejsi zaznamy pomoci DiskANN indexu."""
    vec = await _embed(query)
    vec_literal = "[" + ",".join(str(x) for x in vec) + "]"
    db = await _get_pool()
    async with db.connection() as conn:
        rows = await (
            await conn.execute(
                """
                SELECT id, content, metadata,
                       1 - (embedding <=> %s::vector) AS similarity,
                       created_at
                FROM agent_memories
                WHERE namespace = %s
                ORDER BY embedding <=> %s::vector
                LIMIT %s
                """,
                (vec_literal, namespace, vec_literal, min(max(top_k, 1), 20)),
            )
        ).fetchall()
    return json.dumps(rows, ensure_ascii=False, default=str, indent=2)


@mcp.tool()
async def artifact_put(object_key: str, content_text: str, content_type: str = "text/plain") -> str:
    """Ulozi textovy/JSON/kodovy artefakt do S3 uloziste (SeaweedFS)."""
    _ensure_bucket()
    s3_client.put_object(
        Bucket=settings.s3_bucket,
        Key=object_key.lstrip("/"),
        Body=content_text.encode("utf-8"),
        ContentType=content_type,
    )
    return json.dumps({"saved": True, "bucket": settings.s3_bucket, "key": object_key})


@mcp.tool()
async def artifact_get(object_key: str) -> str:
    """Nacte obsah artefaktu ze S3 uloziste (SeaweedFS)."""
    obj = s3_client.get_object(Bucket=settings.s3_bucket, Key=object_key.lstrip("/"))
    return obj["Body"].read().decode("utf-8", errors="replace")[:12000]


@mcp.tool()
async def artifact_list(prefix: str = "") -> str:
    """Vypise dostupne objekty v S3 ulozisti podle prefixu."""
    _ensure_bucket()
    resp = s3_client.list_objects_v2(Bucket=settings.s3_bucket, Prefix=prefix, MaxKeys=50)
    keys = [
        {"key": item["Key"], "size": item["Size"], "modified": str(item["LastModified"])}
        for item in resp.get("Contents", [])
    ]
    return json.dumps(keys, indent=2)


if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host="0.0.0.0",
        port=8096,
        stateless_http=True,
        transport_security=TransportSecuritySettings(
            allowed_hosts=["localhost:*", "127.0.0.1:*", "mcp-memory:*"]
        ),
    )
`,
  },

  // ================= WEB3 BROKER =================
  {
    path: 'services/web3-broker/pyproject.toml',
    category: 'web3-broker',
    language: 'toml',
    description: 'Závislosti pro izolovaný Web3 policy a simulační broker.',
    content: `[project]
name = "ship-web3-broker"
version = "0.1.0"
requires-python = ">=3.13"
dependencies = [
    "mcp>=2.3.0",
    "web3>=7.10.0",
    "pydantic-settings>=2.7.0",
]
`,
  },
  {
    path: 'services/web3-broker/.dockerignore',
    category: 'web3-broker',
    language: 'text',
    description: 'Docker build ignore soubor.',
    content: DOCKERIGNORE,
  },
  {
    path: 'services/web3-broker/Dockerfile',
    category: 'web3-broker',
    language: 'dockerfile',
    description: 'Neprivilegovaný runtime image (UID 10004) s vlastním ledger volume.',
    content: `# syntax=docker/dockerfile:1
FROM python:3.13-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-install-project
COPY app ./app
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable

FROM python:3.13-slim AS runtime
RUN groupadd --gid 10004 web3user && useradd --uid 10004 --gid 10004 --shell /usr/sbin/nologin web3user && \\
    mkdir -p /var/lib/web3-broker && chown -R web3user:web3user /var/lib/web3-broker
WORKDIR /app
COPY --from=builder --chown=web3user:web3user /app/.venv /app/.venv
COPY --from=builder --chown=web3user:web3user /app/app /app/app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
USER web3user
EXPOSE 8081
CMD ["python", "-m", "app.broker_server"]
`,
  },
  {
    path: 'services/web3-broker/app/__init__.py',
    category: 'web3-broker',
    language: 'python',
    description: 'Inicializace balíčku app.',
    content: '',
  },
  {
    path: 'services/web3-broker/app/broker_server.py',
    category: 'web3-broker',
    language: 'python',
    description: 'Read-only, eth_call simulace, whitelist kontraktů a atomický denní limit.',
    content: `import datetime
import json
import os
from pathlib import Path

from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from pydantic_settings import BaseSettings
from web3 import AsyncHTTPProvider, AsyncWeb3


class BrokerSettings(BaseSettings):
    rpc_url: str = "https://ethereum-rpc.publicnode.com"
    private_key_file: Path = Path("/run/secrets/web3_private_key")
    ledger_path: Path = Path("/var/lib/web3-broker/daily_ledger.json")
    max_tx_value_wei: int = 50_000_000_000_000_000
    max_daily_value_wei: int = 100_000_000_000_000_000
    allowed_contracts_csv: str = ""


settings = BrokerSettings()
w3 = AsyncWeb3(AsyncHTTPProvider(settings.rpc_url))
mcp = MCPServer("ship-web3-broker")


def _allowed_contracts() -> set[str]:
    return {c.strip().lower() for c in settings.allowed_contracts_csv.split(",") if c.strip()}


def _load_private_key() -> str | None:
    if settings.private_key_file.exists():
        key = settings.private_key_file.read_text(encoding="utf-8").strip()
        return key or None
    return None


def _check_and_add_daily_spend(amount_wei: int, commit: bool = False) -> tuple[bool, int]:
    today = datetime.datetime.now(datetime.UTC).strftime("%Y-%m-%d")
    settings.ledger_path.parent.mkdir(parents=True, exist_ok=True)
    data = {"date": today, "spent_wei": 0}
    if settings.ledger_path.exists():
        loaded = json.loads(settings.ledger_path.read_text(encoding="utf-8"))
        if loaded.get("date") == today:
            data = loaded

    new_total = int(data["spent_wei"]) + amount_wei
    if new_total > settings.max_daily_value_wei:
        return False, new_total

    if commit:
        data["spent_wei"] = new_total
        tmp = settings.ledger_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data), encoding="utf-8")
        os.replace(tmp, settings.ledger_path)
    return True, new_total


@mcp.tool()
async def web3_get_balance_and_gas(address: str) -> str:
    """Precte zustatek ETH a aktualni gas (ciste read-only)."""
    checksum = w3.to_checksum_address(address)
    bal_wei = await w3.eth.get_balance(checksum)
    gas_price = await w3.eth.gas_price
    return json.dumps({
        "address": checksum,
        "balance_eth": str(w3.from_wei(bal_wei, "ether")),
        "gas_price_gwei": str(w3.from_wei(gas_price, "gwei")),
        "signing_enabled": _load_private_key() is not None,
    }, indent=2)


@mcp.tool()
async def web3_simulate_eth_call(
    from_address: str, to_address: str, data_hex: str = "0x", value_wei: int = 0
) -> str:
    """Provede pre-flight simulaci transakce pres eth_call."""
    from_cs = w3.to_checksum_address(from_address)
    to_cs = w3.to_checksum_address(to_address)
    tx = {"from": from_cs, "to": to_cs, "data": data_hex, "value": value_wei}
    try:
        call_res = await w3.eth.call(tx)
        gas_est = await w3.eth.estimate_gas(tx)
        return json.dumps({
            "simulation_ok": True,
            "return_data_hex": call_res.hex(),
            "estimated_gas": gas_est,
        }, indent=2)
    except Exception as exc:
        return json.dumps({"simulation_ok": False, "revert_reason": str(exc)}, indent=2)


@mcp.tool()
async def web3_sign_and_send_policy_checked(
    to_address: str, data_hex: str = "0x", value_wei: int = 0
) -> str:
    """Podepise a odesle TX jen po splneni whitelistu, denniho limitu a eth_call simulace."""
    priv_key = _load_private_key()
    if not priv_key:
        return "BLOKOVANO: Broker bezi v bezpecnem Read-Only / Simulation rezimu (chybi Docker secret)."

    to_cs = w3.to_checksum_address(to_address)
    if to_cs.lower() not in _allowed_contracts():
        return f"POLICY_DENY: Adresa {to_cs} neni na whitelistu povolenych kontraktu!"

    if value_wei > settings.max_tx_value_wei:
        return f"POLICY_DENY: Hodnota {value_wei} wei prekracuje limit jedne TX."

    ok_daily, projected = _check_and_add_daily_spend(value_wei, commit=False)
    if not ok_daily:
        return f"POLICY_DENY: Denni utrata {projected} wei by prekrocila denni strop."

    acct = w3.eth.account.from_key(priv_key)
    call_tx = {"from": acct.address, "to": to_cs, "data": data_hex, "value": value_wei}
    await w3.eth.call(call_tx)

    tx = {
        **call_tx,
        "nonce": await w3.eth.get_transaction_count(acct.address),
        "chainId": await w3.eth.chain_id,
        "gas": await w3.eth.estimate_gas(call_tx),
        "gasPrice": await w3.eth.gas_price,
    }
    signed = acct.sign_transaction(tx)
    tx_hash = await w3.eth.send_raw_transaction(signed.raw_transaction)
    _check_and_add_daily_spend(value_wei, commit=True)
    return json.dumps({"sent": True, "tx_hash": tx_hash.hex()})


if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host="0.0.0.0",
        port=8081,
        stateless_http=True,
        transport_security=TransportSecuritySettings(
            allowed_hosts=["localhost:*", "127.0.0.1:*", "web3-broker:*"]
        ),
    )
`,
  },
];
