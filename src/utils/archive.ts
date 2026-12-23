import JSZip from 'jszip';
import { PROJECT_ROOT_NAME } from '../data/projectManifest';
import type { FileCategory, ProjectFile } from '../data/types';

export function filterProjectFiles(
  files: ProjectFile[],
  category: FileCategory | 'all',
  query: string
): ProjectFile[] {
  const q = query.trim().toLowerCase();
  return files.filter((f) => {
    const matchesCategory = category === 'all' || f.category === category;
    if (!matchesCategory) return false;
    if (!q) return true;
    return (
      f.path.toLowerCase().includes(q) ||
      f.description.toLowerCase().includes(q) ||
      f.content.toLowerCase().includes(q)
    );
  });
}

export function getEffectiveContent(
  file: ProjectFile,
  overrides: Record<string, string>
): string {
  return Object.prototype.hasOwnProperty.call(overrides, file.path)
    ? overrides[file.path]
    : file.content;
}

export function computeArchiveStats(
  files: ProjectFile[],
  overrides: Record<string, string> = {}
): { fileCount: number; totalLines: number; totalBytes: number; modifiedCount: number } {
  let totalLines = 0;
  let totalBytes = 0;
  let modifiedCount = 0;

  for (const file of files) {
    const content = getEffectiveContent(file, overrides);
    if (content !== file.content) modifiedCount += 1;
    totalLines += content.length === 0 ? 0 : content.split('\n').length;
    totalBytes += new TextEncoder().encode(content).length;
  }

  return { fileCount: files.length, totalLines, totalBytes, modifiedCount };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function countLines(text: string): number {
  if (text.length === 0) return 0;
  return text.split('\n').length;
}

export function buildGeneratedEnv(
  templateContent: string,
  options: {
    siteAddress: string;
    cookieSecure: boolean;
    providerMode: string;
    defaultModel: string;
    freeTierBaseUrl: string;
    freeTierModel: string;
    web3RpcUrl: string;
    adminUser: string;
  },
  secrets: {
    jwtSecret: string;
    webhookSecret: string;
    agwSessionKey: string;
    bifrostSetupToken: string;
    bifrostAdminPass: string;
    adminPass: string;
    pgPass: string;
    valkeyPass: string;
    s3Secret: string;
    s3AdminPass: string;
  }
): string {
  const lines = templateContent.split('\n');
  const map: Record<string, string> = {
    SITE_ADDRESS: options.siteAddress.trim() || ':80',
    COOKIE_SECURE: options.cookieSecure ? 'true' : 'false',
    AI_PROVIDER_MODE: options.providerMode,
    DEFAULT_MODEL: options.defaultModel.trim() || 'ollama/qwen3.5:latest',
    FREE_TIER_BASE_URL: options.freeTierBaseUrl.trim(),
    FREE_TIER_MODEL: options.freeTierModel.trim(),
    JWT_SECRET_KEY: secrets.jwtSecret,
    WEBHOOK_HMAC_SECRET: secrets.webhookSecret,
    AGW_SESSION_KEY: secrets.agwSessionKey,
    BOOTSTRAP_ADMIN_USER: options.adminUser.trim() || 'captain',
    BOOTSTRAP_ADMIN_PASSWORD: secrets.adminPass,
    BIFROST_ADMIN_PASSWORD: secrets.bifrostAdminPass,
    BIFROST_SETUP_TOKEN: secrets.bifrostSetupToken,
    PG_PASSWORD: secrets.pgPass,
    VALKEY_PASSWORD: secrets.valkeyPass,
    S3_SECRET_KEY: secrets.s3Secret,
    S3_ADMIN_PASSWORD: secrets.s3AdminPass,
    WEB3_RPC_URL: options.web3RpcUrl.trim() || 'https://ethereum-rpc.publicnode.com',
  };

  return lines
    .map((line) => {
      const idx = line.indexOf('=');
      if (idx === -1 || line.trimStart().startsWith('#')) return line;
      const key = line.slice(0, idx).trim();
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        return `${key}=${map[key]}`;
      }
      return line;
    })
    .join('\n');
}

export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildKaggleTunnelSnippet(model: string): string {
  const safeModel = model.trim() || 'qwen3.5:14b';
  return `curl -fsSL https://ollama.com/install.sh | sh
OLLAMA_HOST=0.0.0.0:11434 ollama serve &
sleep 5 && ollama pull ${safeModel}
wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O cloudflared && chmod +x cloudflared
./cloudflared tunnel --url http://localhost:11434`;
}

export function assertSafeArchivePath(entryPath: string): string {
  const trimmed = entryPath.trim();
  if (!trimmed) {
    throw new Error('Prázdná cesta souboru v archivu není povolena.');
  }
  if (trimmed.includes('\0')) {
    throw new Error('Neplatný znak (null byte) v cestě souboru.');
  }
  if (trimmed.includes('\\')) {
    throw new Error(`Zpětné lomítko v cestě souboru není povoleno: ${trimmed}`);
  }
  if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error(`Absolutní cesta souboru není v ZIP archivu povolena: ${trimmed}`);
  }
  const segments = trimmed.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new Error(`Nebezpečná relativní cesta (Zip Slip) v ZIP archivu: ${trimmed}`);
  }
  return trimmed;
}

export async function buildZipBlob(
  files: ProjectFile[],
  overrides: Record<string, string> = {},
  extraFiles: Array<{ path: string; content: string; executable?: boolean }> = []
): Promise<Blob> {
  const zip = new JSZip();
  const rootFolder = zip.folder(PROJECT_ROOT_NAME);
  if (!rootFolder) throw new Error('Nepodařilo se vytvořit kořenovou složku ZIP archivu.');

  for (const overridePath of Object.keys(overrides)) {
    assertSafeArchivePath(overridePath);
  }

  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of sorted) {
    const safePath = assertSafeArchivePath(file.path);
    const content = getEffectiveContent(file, overrides);
    rootFolder.file(safePath, content, {
      unixPermissions: file.executable ? '755' : '644',
    });
  }

  for (const extra of extraFiles) {
    const safePath = assertSafeArchivePath(extra.path);
    rootFolder.file(safePath, extra.content, {
      unixPermissions: extra.executable ? '755' : '644',
    });
  }

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });
}

export async function buildZipBuffer(
  files: ProjectFile[],
  overrides: Record<string, string> = {},
  extraFiles: Array<{ path: string; content: string; executable?: boolean }> = []
): Promise<Uint8Array> {
  const zip = new JSZip();
  const rootFolder = zip.folder(PROJECT_ROOT_NAME);
  if (!rootFolder) throw new Error('Nepodařilo se vytvořit kořenovou složku ZIP archivu.');

  for (const overridePath of Object.keys(overrides)) {
    assertSafeArchivePath(overridePath);
  }

  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of sorted) {
    const safePath = assertSafeArchivePath(file.path);
    const content = getEffectiveContent(file, overrides);
    rootFolder.file(safePath, content, {
      unixPermissions: file.executable ? '755' : '644',
    });
  }

  for (const extra of extraFiles) {
    const safePath = assertSafeArchivePath(extra.path);
    rootFolder.file(safePath, extra.content, {
      unixPermissions: extra.executable ? '755' : '644',
    });
  }

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  });
}
