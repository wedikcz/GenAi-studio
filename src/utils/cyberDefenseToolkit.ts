// Defensive CyberNetworking, Passive Posture Grader & Project Self-Reflection Audit Toolkit
// 100% browser-local defensive utilities (no offensive scanning or exploitation).

import JSZip from 'jszip';
import type { ProjectFile } from '../data/types';

export interface CidrResult {
  valid: boolean;
  error?: string;
  input: string;
  normalizedCidr: string;
  prefix: number;
  networkAddress: string;
  broadcastAddress: string;
  netmask: string;
  wildcardMask: string;
  firstUsableHost: string;
  lastUsableHost: string;
  totalAddresses: number;
  usableHosts: number;
  classification: 'RFC1918 Private' | 'Loopback' | 'Link-Local' | 'CGNAT' | 'Public / Routable';
  caddyAllowRule: string;
  ufwRule: string;
  nftablesRule: string;
}

export interface PostureCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  points: number;
  maxPoints: number;
  detail: string;
}

export interface PostureGradeReport {
  title: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  checks: PostureCheckItem[];
  summary: string;
}

export interface JwtOfflineReport extends PostureGradeReport {
  validFormat: boolean;
  header?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

export interface SelfReflectionFinding {
  id: string;
  category: 'containers' | 'edge-tls' | 'secrets' | 'auth-crypto' | 'mcp-isolation';
  filePath: string;
  status: 'pass' | 'warn' | 'fail';
  title: string;
  rationale: string;
  recommendation: string;
}

export interface SelfReflectionReport {
  timestamp: string;
  filesScanned: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  passed: number;
  warnings: number;
  failed: number;
  findings: SelfReflectionFinding[];
}

function scoreToGrade(score: number): 'A' | 'B' | 'C' | 'D' | 'F' {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

function intToIpv4(n: number): string {
  return [
    (n >>> 24) & 255,
    (n >>> 16) & 255,
    (n >>> 8) & 255,
    n & 255,
  ].join('.');
}

function parseIpv4(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const val = Number(part);
    if (val < 0 || val > 255) return null;
    num = ((num << 8) | val) >>> 0;
  }
  return num;
}

function classifyIpv4(networkInt: number): CidrResult['classification'] {
  const a = (networkInt >>> 24) & 255;
  const b = (networkInt >>> 16) & 255;
  if (a === 127) return 'Loopback';
  if (a === 10) return 'RFC1918 Private';
  if (a === 172 && b >= 16 && b <= 31) return 'RFC1918 Private';
  if (a === 192 && b === 168) return 'RFC1918 Private';
  if (a === 169 && b === 254) return 'Link-Local';
  if (a === 100 && b >= 64 && b <= 127) return 'CGNAT';
  return 'Public / Routable';
}

export function calculateCidrSubnet(rawInput: string, allowPort = 443): CidrResult {
  const input = rawInput.trim();
  const port = Math.max(1, Math.min(65535, Math.round(allowPort || 443)));
  const match = input.match(/^([0-9.]+)\/(\d{1,2})$/);
  if (!match) {
    return {
      valid: false,
      error: 'Zadejte platný IPv4 CIDR formát, např. 10.10.0.0/24.',
      input,
      normalizedCidr: '',
      prefix: 0,
      networkAddress: '',
      broadcastAddress: '',
      netmask: '',
      wildcardMask: '',
      firstUsableHost: '',
      lastUsableHost: '',
      totalAddresses: 0,
      usableHosts: 0,
      classification: 'RFC1918 Private',
      caddyAllowRule: '',
      ufwRule: '',
      nftablesRule: '',
    };
  }

  const ipInt = parseIpv4(match[1]);
  const prefix = Number(match[2]);
  if (ipInt === null || prefix < 0 || prefix > 32) {
    return {
      valid: false,
      error: 'Neplatná IPv4 adresa nebo délka masky (0–32).',
      input,
      normalizedCidr: '',
      prefix: 0,
      networkAddress: '',
      broadcastAddress: '',
      netmask: '',
      wildcardMask: '',
      firstUsableHost: '',
      lastUsableHost: '',
      totalAddresses: 0,
      usableHosts: 0,
      classification: 'RFC1918 Private',
      caddyAllowRule: '',
      ufwRule: '',
      nftablesRule: '',
    };
  }

  const maskInt = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  const wildcardInt = (~maskInt) >>> 0;
  const networkInt = (ipInt & maskInt) >>> 0;
  const broadcastInt = (networkInt | wildcardInt) >>> 0;
  const totalAddresses = Math.pow(2, 32 - prefix);
  const usableHosts = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, totalAddresses - 2);
  const firstUsable = prefix >= 31 ? networkInt : (networkInt + 1) >>> 0;
  const lastUsable = prefix >= 31 ? broadcastInt : (broadcastInt - 1) >>> 0;
  const normalizedCidr = `${intToIpv4(networkInt)}/${prefix}`;

  return {
    valid: true,
    input,
    normalizedCidr,
    prefix,
    networkAddress: intToIpv4(networkInt),
    broadcastAddress: intToIpv4(broadcastInt),
    netmask: intToIpv4(maskInt),
    wildcardMask: intToIpv4(wildcardInt),
    firstUsableHost: intToIpv4(firstUsable),
    lastUsableHost: intToIpv4(lastUsable),
    totalAddresses,
    usableHosts,
    classification: classifyIpv4(networkInt),
    caddyAllowRule: `@allowed remote_ip ${normalizedCidr}\nhandle @allowed {\n  reverse_proxy agent-core:8080\n}\nrespond 403`,
    ufwRule: `sudo ufw allow from ${normalizedCidr} to any port ${port} proto tcp comment "NEXUS allow"`,
    nftablesRule: `nft add rule inet filter input ip saddr ${normalizedCidr} tcp dport ${port} accept`,
  };
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=');
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function gradeJwtOffline(rawToken: string): JwtOfflineReport {
  const token = rawToken.trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return {
      title: 'Offline JWT Audit',
      validFormat: false,
      score: 0,
      grade: 'F',
      summary: 'Token nemá 3 části oddělené tečkou (header.payload.signature).',
      checks: [
        {
          id: 'jwt-format',
          label: 'Struktura JWT',
          status: 'fail',
          points: 0,
          maxPoints: 100,
          detail: 'Očekává se formát base64url(header).base64url(payload).signature.',
        },
      ],
    };
  }

  const header = decodeBase64UrlJson(parts[0]);
  const payload = decodeBase64UrlJson(parts[1]);
  if (!header || !payload) {
    return {
      title: 'Offline JWT Audit',
      validFormat: false,
      score: 0,
      grade: 'F',
      summary: 'Hlavičku nebo payload nelze dekódovat jako platný JSON.',
      checks: [
        {
          id: 'jwt-json',
          label: 'Dekódování Base64URL',
          status: 'fail',
          points: 0,
          maxPoints: 100,
          detail: 'Zkontrolujte, zda jde o standardní JWT token.',
        },
      ],
    };
  }

  const checks: PostureCheckItem[] = [];
  const alg = String(header.alg || '').toUpperCase();
  const asymmetric = ['RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512', 'EDDSA', 'PS256'].includes(alg);
  checks.push({
    id: 'jwt-alg',
    label: 'Algoritmus podpisu',
    status: alg === 'NONE' || !alg ? 'fail' : asymmetric ? 'pass' : 'warn',
    points: alg === 'NONE' || !alg ? 0 : asymmetric ? 30 : 18,
    maxPoints: 30,
    detail:
      alg === 'NONE'
        ? 'Kritické: alg=none je nebezpečný a nesmí být akceptován.'
        : asymmetric
          ? `Asymetrický algoritmus ${alg} vhodný pro JWKS.`
          : `Symetrický/jiný algoritmus (${alg}) — zvažte RS256/ES256.`,
  });

  const hasKid = typeof header.kid === 'string' && header.kid.trim().length > 0;
  checks.push({
    id: 'jwt-kid',
    label: 'Key ID (kid) pro rotaci',
    status: hasKid ? 'pass' : 'warn',
    points: hasKid ? 15 : 5,
    maxPoints: 15,
    detail: hasKid ? `kid=${header.kid}` : 'Chybí kid hlavička — ztěžuje bezpečnou rotaci klíčů.',
  });

  const exp = typeof payload.exp === 'number' ? payload.exp : null;
  const iat = typeof payload.iat === 'number' ? payload.iat : null;
  const ttlSec = exp && iat ? exp - iat : null;
  checks.push({
    id: 'jwt-exp',
    label: 'Expirace a krátký TTL',
    status: exp === null ? 'fail' : ttlSec !== null && ttlSec <= 3600 ? 'pass' : 'warn',
    points: exp === null ? 0 : ttlSec !== null && ttlSec <= 3600 ? 25 : 14,
    maxPoints: 25,
    detail:
      exp === null
        ? 'Chybí claim exp — token nikdy nevyprší.'
        : ttlSec !== null
          ? `TTL je ${ttlSec} s (${ttlSec <= 3600 ? 'dobré' : 'doporučeno ≤ 3600 s'}).`
          : 'Expirace exp je nastavena (iat chybí).',
  });

  const hasIssAud = Boolean(payload.iss) && Boolean(payload.aud);
  checks.push({
    id: 'jwt-iss-aud',
    label: 'Issuer (iss) & Audience (aud)',
    status: hasIssAud ? 'pass' : 'warn',
    points: hasIssAud ? 15 : payload.iss || payload.aud ? 8 : 0,
    maxPoints: 15,
    detail: hasIssAud ? `iss=${payload.iss}, aud=${payload.aud}` : 'Chybí iss nebo aud pro ověření účelu tokenu.',
  });

  const sensitiveKeys = Object.keys(payload).filter((k) =>
    /password|secret|token|private|api_?key|ssn/i.test(k)
  );
  checks.push({
    id: 'jwt-pii',
    label: 'Bez citlivých údajů v payloadu',
    status: sensitiveKeys.length === 0 ? 'pass' : 'fail',
    points: sensitiveKeys.length === 0 ? 15 : 0,
    maxPoints: 15,
    detail:
      sensitiveKeys.length === 0
        ? 'Payload neobsahuje zjevná hesla nebo tajemství (JWT není šifrován).'
        : `Nalezeny citlivé klíče: ${sensitiveKeys.join(', ')}.`,
  });

  const score = checks.reduce((s, c) => s + c.points, 0);
  return {
    title: 'Offline JWT Audit (bez ověření podpisu)',
    validFormat: true,
    header,
    payload,
    score,
    grade: scoreToGrade(score),
    checks,
    summary: `Hodnocení ${score}/100 (známka ${scoreToGrade(score)}). Pozn.: offline analýza neověřuje kryptografický podpis.`,
  };
}

export function gradeHttpHeaders(rawHeaders: string): PostureGradeReport {
  const map: Record<string, string> = {};
  for (const line of rawHeaders.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key) map[key] = val;
  }

  const csp = map['content-security-policy'] || '';
  const cspUnsafe = /unsafe-eval|unsafe-inline/i.test(csp);
  const hsts = map['strict-transport-security'] || '';
  const maxAgeMatch = hsts.match(/max-age=(\d+)/i);
  const hstsOk = Boolean(maxAgeMatch && Number(maxAgeMatch[1]) >= 15768000);

  const checks: PostureCheckItem[] = [
    {
      id: 'hdr-csp',
      label: 'Content-Security-Policy',
      status: !csp ? 'fail' : cspUnsafe ? 'warn' : 'pass',
      points: !csp ? 0 : cspUnsafe ? 16 : 30,
      maxPoints: 30,
      detail: !csp
        ? 'Chybí CSP hlavička proti XSS.'
        : cspUnsafe
          ? 'CSP je přítomen, ale obsahuje unsafe-inline nebo unsafe-eval.'
          : 'Přísná CSP politika bez unsafe-eval/unsafe-inline.',
    },
    {
      id: 'hdr-hsts',
      label: 'Strict-Transport-Security (HSTS)',
      status: hstsOk ? 'pass' : hsts ? 'warn' : 'fail',
      points: hstsOk ? 25 : hsts ? 12 : 0,
      maxPoints: 25,
      detail: hstsOk
        ? `Silný HSTS (${hsts}).`
        : hsts
          ? 'HSTS má krátký max-age (doporučeno ≥ 15768000 s).'
          : 'Chybí HSTS ochrana proti downgrade na HTTP.',
    },
    {
      id: 'hdr-nosniff',
      label: 'X-Content-Type-Options',
      status: map['x-content-type-options']?.toLowerCase() === 'nosniff' ? 'pass' : 'fail',
      points: map['x-content-type-options']?.toLowerCase() === 'nosniff' ? 15 : 0,
      maxPoints: 15,
      detail:
        map['x-content-type-options']?.toLowerCase() === 'nosniff'
          ? 'nosniff je aktivní.'
          : 'Doporučeno nastavit X-Content-Type-Options: nosniff.',
    },
    {
      id: 'hdr-referrer',
      label: 'Referrer-Policy',
      status: map['referrer-policy'] ? 'pass' : 'warn',
      points: map['referrer-policy'] ? 15 : 0,
      maxPoints: 15,
      detail: map['referrer-policy'] ? `Nastaveno: ${map['referrer-policy']}.` : 'Chybí Referrer-Policy.',
    },
    {
      id: 'hdr-permissions',
      label: 'Permissions-Policy',
      status: map['permissions-policy'] ? 'pass' : 'warn',
      points: map['permissions-policy'] ? 15 : 0,
      maxPoints: 15,
      detail: map['permissions-policy'] ? `Nastaveno: ${map['permissions-policy']}.` : 'Chybí Permissions-Policy.',
    },
  ];

  const score = checks.reduce((s, c) => s + c.points, 0);
  return {
    title: 'HTTP Security Headers & CSP Audit',
    score,
    grade: scoreToGrade(score),
    checks,
    summary: `Hodnocení hlaviček ${score}/100 (známka ${scoreToGrade(score)}).`,
  };
}

export function gradeDmarcSpf(rawTxt: string): PostureGradeReport {
  const txt = rawTxt.trim();
  const hasDmarc = /v=DMARC1/i.test(txt);
  const pMatch = txt.match(/\bp=(reject|quarantine|none)\b/i);
  const policy = pMatch ? pMatch[1].toLowerCase() : '';
  const hasRua = /\brua=mailto:/i.test(txt);
  const hasSpf = /v=spf1/i.test(txt);
  const spfHard = /\s-all\b/i.test(txt);
  const spfSoft = /\s~all\b/i.test(txt);
  const spfDanger = /\s\+all\b/i.test(txt);

  const checks: PostureCheckItem[] = [
    {
      id: 'mail-dmarc',
      label: 'DMARC politika (v=DMARC1)',
      status: policy === 'reject' ? 'pass' : policy === 'quarantine' ? 'warn' : 'fail',
      points: policy === 'reject' ? 40 : policy === 'quarantine' ? 28 : hasDmarc ? 10 : 0,
      maxPoints: 40,
      detail:
        policy === 'reject'
          ? 'Nejsilnější ochrana p=reject.'
          : policy === 'quarantine'
            ? 'Střední ochrana p=quarantine (cíl: p=reject).'
            : hasDmarc
              ? 'p=none pouze monitoruje, neblokuje podvržené e-maily.'
              : 'Chybí DMARC záznam.',
    },
    {
      id: 'mail-rua',
      label: 'DMARC reporty (rua)',
      status: hasRua ? 'pass' : 'warn',
      points: hasRua ? 15 : 0,
      maxPoints: 15,
      detail: hasRua ? 'Nastavena agregační adresa rua.' : 'Doporučeno doplnit rua=mailto:dmarc@domena.tld.',
    },
    {
      id: 'mail-spf',
      label: 'SPF záznam (v=spf1)',
      status: spfDanger ? 'fail' : spfHard ? 'pass' : spfSoft ? 'warn' : 'fail',
      points: spfDanger ? 0 : spfHard ? 45 : spfSoft ? 30 : hasSpf ? 15 : 0,
      maxPoints: 45,
      detail: spfDanger
        ? 'Kritické: +all povoluje odesílání z libovolné IP!'
        : spfHard
          ? 'Silný SPF s -all (hard fail).'
          : spfSoft
            ? 'SPF používá ~all (softfail) — zvažte přechod na -all.'
            : 'Chybí SPF záznam v=spf1.',
    },
  ];

  const score = checks.reduce((s, c) => s + c.points, 0);
  return {
    title: 'DMARC & SPF E-mail Posture Audit',
    score,
    grade: scoreToGrade(score),
    checks,
    summary: `Hodnocení e-mailové autentizace ${score}/100 (známka ${scoreToGrade(score)}).`,
  };
}

export function runProjectSelfReflectionAudit(
  files: ProjectFile[],
  overrides: Record<string, string> = {}
): SelfReflectionReport {
  const getContent = (path: string) => {
    const file = files.find((f) => f.path === path);
    return overrides[path] ?? file?.content ?? '';
  };

  const findings: SelfReflectionFinding[] = [];
  const compose = getContent('docker-compose.yml');
  const caddy = getContent('Caddyfile');
  const envExample = getContent('.env.example');
  const bifrost = getContent('config/bifrost/config.json');

  if (compose) {
    const composeActive = compose
      .split(/\r?\n/)
      .filter((ln) => !ln.trim().startsWith('#'))
      .join('\n');
    findings.push({
      id: 'sr-read-only',
      category: 'containers',
      filePath: 'docker-compose.yml',
      status: /read_only:\s*true/.test(composeActive) ? 'pass' : 'warn',
      title: 'Read-only kořenové souborové systémy kontejnerů',
      rationale: 'Omezuje možnost zápisu při případném narušení služby.',
      recommendation: 'Udržujte `read_only: true` u bezstavových služeb a runnerů.',
    });
    findings.push({
      id: 'sr-no-new-priv',
      category: 'containers',
      filePath: 'docker-compose.yml',
      status: /no-new-privileges:true/.test(composeActive) ? 'pass' : 'warn',
      title: 'Ochrana no-new-privileges',
      rationale: 'Brání eskalaci oprávnění uvnitř kontejneru.',
      recommendation: 'Nastavte `security_opt: ["no-new-privileges:true"]` u všech aplikačních služeb.',
    });
    findings.push({
      id: 'sr-mem-limits',
      category: 'containers',
      filePath: 'docker-compose.yml',
      status: /mem_limit:|memory:/.test(composeActive) ? 'pass' : 'warn',
      title: 'Paměťové limity služeb',
      rationale: 'Chrání hostitelský uzel před vyčerpáním RAM.',
      recommendation: 'Definujte explicitní limity paměti u workerů a databáze.',
    });
  }

  if (caddy) {
    findings.push({
      id: 'sr-caddy-hsts',
      category: 'edge-tls',
      filePath: 'Caddyfile',
      status: /Strict-Transport-Security/i.test(caddy) ? 'pass' : 'warn',
      title: 'HSTS hlavička na reverse proxy',
      rationale: 'Zajišťuje šifrované spojení HTTPS.',
      recommendation: 'Doplňte `Strict-Transport-Security "max-age=31536000; includeSubDomains"`.',
    });
    findings.push({
      id: 'sr-caddy-nosniff',
      category: 'edge-tls',
      filePath: 'Caddyfile',
      status: /X-Content-Type-Options/i.test(caddy) ? 'pass' : 'warn',
      title: 'MIME sniffing ochrana',
      rationale: 'Brání interpretaci dat jako spustitelných skriptů.',
      recommendation: 'Přidejte `X-Content-Type-Options "nosniff"`.',
    });
  }

  if (envExample) {
    const suspiciousLine = envExample
      .split(/\r?\n/)
      .find((ln) => /=(AIza|sk-|ghp_|xoxb-|[A-Za-z0-9+/]{36,})/.test(ln));
    findings.push({
      id: 'sr-env-secrets',
      category: 'secrets',
      filePath: '.env.example',
      status: suspiciousLine ? 'fail' : 'pass',
      title: 'Šablona .env.example bez reálných tajemství',
      rationale: 'Klientské ani šablonové soubory nesmí obsahovat skutečné API klíče.',
      recommendation: suspiciousLine
        ? 'Odstraňte reálnou hodnotu ze šablony a nahraďte ji prázdnou proměnnou.'
        : 'Všechny proměnné v .env.example jsou bez hardcoded tajemství.',
    });
  }

  if (bifrost) {
    let validJson = false;
    try {
      JSON.parse(bifrost);
      validJson = true;
    } catch {
      validJson = false;
    }
    findings.push({
      id: 'sr-bifrost-json',
      category: 'mcp-isolation',
      filePath: 'config/bifrost/config.json',
      status: validJson ? 'pass' : 'fail',
      title: 'Validita konfigurace BiFrost gateway',
      rationale: 'Neplatný JSON způsobí pád brány při startu.',
      recommendation: validJson
        ? 'JSON konfigurace je syntakticky v pořádku.'
        : 'Opravte syntaktickou chybu v config/bifrost/config.json.',
    });
  }

  const allTextConcat = files.slice(0, 40).map((f) => overrides[f.path] ?? f.content).join('\n');
  findings.push({
    id: 'sr-ssrf-mention',
    category: 'mcp-isolation',
    filePath: 'src/server',
    status: /ssrf|169\.254\.169\.254|127\.0\.0\.1/i.test(allTextConcat) ? 'pass' : 'warn',
    title: 'Ochrana pasivních síťových kontrol před SSRF',
    rationale: 'Brání přístupu k interním nebo link-local adresám.',
    recommendation: 'Vždy blokujte privátní rozsahy RFC1918, loopback a metadata IP.',
  });
  findings.push({
    id: 'sr-rs256-jwks',
    category: 'auth-crypto',
    filePath: 'src/server/jwtService.ts',
    status: /RS256|JWKS/i.test(allTextConcat) ? 'pass' : 'warn',
    title: 'Asymetrické podepisování RS256 + JWKS',
    rationale: 'Odděluje podpisový privátní klíč od veřejného ověřování.',
    recommendation: 'Udržujte pravidelnou rotaci podpisových klíčů přes JWKS.',
  });

  const passed = findings.filter((f) => f.status === 'pass').length;
  const warnings = findings.filter((f) => f.status === 'warn').length;
  const failed = findings.filter((f) => f.status === 'fail').length;
  const total = Math.max(1, findings.length);
  const score = Math.round(((passed * 1 + warnings * 0.5) / total) * 100);

  return {
    timestamp: new Date().toISOString(),
    filesScanned: files.length,
    score,
    grade: scoreToGrade(score),
    passed,
    warnings,
    failed,
    findings,
  };
}

export function buildDefenseAuditMarkdown(options: {
  cidr?: CidrResult | null;
  jwt?: JwtOfflineReport | null;
  headers?: PostureGradeReport | null;
  mail?: PostureGradeReport | null;
  selfReflection?: SelfReflectionReport | null;
}): string {
  const lines: string[] = [
    '# Autonomous Ship v10 — Defenzivní CyberNetworking & Self-Reflection Report',
    '',
    `- **Vygenerováno:** ${new Date().toISOString()}`,
    '- **Režim:** Pasivní defenzivní audit (lokální)',
    '',
  ];

  if (options.selfReflection) {
    lines.push(
      `## Sebereflexe konfigurace projektu (${options.selfReflection.score}/100 · ${options.selfReflection.grade})`,
      '',
      `Skenováno souborů: ${options.selfReflection.filesScanned} · PASS: ${options.selfReflection.passed} · WARN: ${options.selfReflection.warnings} · FAIL: ${options.selfReflection.failed}`,
      ''
    );
    for (const f of options.selfReflection.findings) {
      lines.push(`- **[${f.status.toUpperCase()}]** \`${f.filePath}\` — ${f.title}: ${f.recommendation}`);
    }
    lines.push('');
  }

  if (options.cidr?.valid) {
    lines.push(
      `## CIDR & Firewall (${options.cidr.normalizedCidr})`,
      '',
      `- Síť: \`${options.cidr.networkAddress}\` · Broadcast: \`${options.cidr.broadcastAddress}\` · Maska: \`${options.cidr.netmask}\``,
      `- Použitelné hosty: ${options.cidr.firstUsableHost} – ${options.cidr.lastUsableHost} (${options.cidr.usableHosts} adres) · ${options.cidr.classification}`,
      '',
      '```caddyfile',
      options.cidr.caddyAllowRule,
      '```',
      '',
      '```bash',
      options.cidr.ufwRule,
      options.cidr.nftablesRule,
      '```',
      ''
    );
  }

  for (const r of [options.jwt, options.headers, options.mail]) {
    if (!r) continue;
    lines.push(`## ${r.title} (${r.score}/100 · ${r.grade})`, '', r.summary, '');
    for (const c of r.checks) {
      lines.push(`- **[${c.status.toUpperCase()}]** ${c.label} (${c.points}/${c.maxPoints}): ${c.detail}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export async function downloadDefenseAuditZip(options: {
  cidr?: CidrResult | null;
  jwt?: JwtOfflineReport | null;
  headers?: PostureGradeReport | null;
  mail?: PostureGradeReport | null;
  selfReflection?: SelfReflectionReport | null;
}): Promise<string> {
  const zip = new JSZip();
  const md = buildDefenseAuditMarkdown(options);
  const json = JSON.stringify({ generatedAt: new Date().toISOString(), ...options }, null, 2);

  zip.file('defense-audit-report.md', md);
  zip.file('defense-audit-report.json', json);

  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const hMd = Array.from(
      new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(md)))
    )
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const hJson = Array.from(
      new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(json)))
    )
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    zip.file('SHA256SUMS.txt', `${hMd}  defense-audit-report.md\n${hJson}  defense-audit-report.json\n`);
  }

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `nexus-defense-audit-${Date.now().toString(36)}.zip`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

export interface AuditAutoFixPatch {
  findingId: string;
  filePath: string;
  description: string;
  patchedContent: string;
}

export function buildAuditAutoFixPatch(
  finding: SelfReflectionFinding,
  currentContent: string
): AuditAutoFixPatch | null {
  if (finding.status === 'pass') return null;

  if (finding.id === 'sr-caddy-hsts' && finding.filePath === 'Caddyfile') {
    const line = '    Strict-Transport-Security "max-age=31536000; includeSubDomains"';
    if (/Strict-Transport-Security/i.test(currentContent)) return null;
    const patched = /header\s*\{/.test(currentContent)
      ? currentContent.replace(/(header\s*\{)/, `$1\n${line}`)
      : `${currentContent.trimEnd()}\n\nheader {\n${line}\n}\n`;
    return {
      findingId: finding.id,
      filePath: finding.filePath,
      description: 'Doplněna hlavička HSTS do Caddyfile.',
      patchedContent: patched,
    };
  }

  if (finding.id === 'sr-caddy-nosniff' && finding.filePath === 'Caddyfile') {
    const line = '    X-Content-Type-Options "nosniff"';
    if (/X-Content-Type-Options/i.test(currentContent)) return null;
    const patched = /header\s*\{/.test(currentContent)
      ? currentContent.replace(/(header\s*\{)/, `$1\n${line}`)
      : `${currentContent.trimEnd()}\n\nheader {\n${line}\n}\n`;
    return {
      findingId: finding.id,
      filePath: finding.filePath,
      description: 'Doplněna ochrana X-Content-Type-Options: nosniff do Caddyfile.',
      patchedContent: patched,
    };
  }

  return null;
}

export interface AuditHistoryEntry {
  id: string;
  timestamp: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  passed: number;
  warnings: number;
  failed: number;
  note: string;
}

const AUDIT_HISTORY_KEY = 'nexus-v10-defense-audit-history-v1';

export function loadAuditHistory(): AuditHistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(AUDIT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuditHistoryEntry[]).slice(0, 15) : [];
  } catch {
    return [];
  }
}

export function saveAuditHistoryEntry(entry: AuditHistoryEntry): AuditHistoryEntry[] {
  const existing = loadAuditHistory();
  const next = [entry, ...existing].slice(0, 15);
  try {
    window.localStorage.setItem(AUDIT_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage disabled or full
  }
  return next;
}

