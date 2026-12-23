// All-in-One Onboarding, Interactive Tour Guide & What's New data (local-first).
// Focused on detailed Czech explanations for developers and security architects.

export type TourTabId = 'ai' | 'files' | 'architecture' | 'brain' | 'auth' | 'deploy' | 'overview';

export type TourTrackId = 'all' | 'developer' | 'media' | 'security' | 'whatsnew';

export interface TourStep {
  id: string;
  targetTab: TourTabId;
  selector?: string;
  badge: string;
  title: string;
  whatItIs: string;
  whatItDoes: string;
  howToUse: string;
  securityNote: string;
  tracks: TourTrackId[];
  isNew?: boolean;
}

export interface TourTrackMeta {
  id: TourTrackId;
  label: string;
  subtitle: string;
  audience: string;
}

export interface ReleaseNoteItem {
  title: string;
  detail: string;
  tag: 'Video' | '3D' | 'Bezpečnost' | 'UX' | 'AI';
  targetTab?: TourTabId;
}

export interface ReleaseNoteEntry {
  version: string;
  date: string;
  headline: string;
  summary: string;
  items: ReleaseNoteItem[];
}

export interface TourPreferences {
  autoLaunchFirstVisit: boolean;
  autoShowWhatsNew: boolean;
  spotlightEnabled: boolean;
  showContextualHelpBar: boolean;
}

export interface TourPersistedState {
  hasSeenInitialTour: boolean;
  seenReleaseVersion: string | null;
  completedStepIds: string[];
  activeTrackId: TourTrackId;
  preferences: TourPreferences;
  lastOpenedAt: string | null;
}

export const TOUR_RELEASE_VERSION = '2026.12.23-v10.4';
export const TOUR_STORAGE_KEY = 'nexus-v10-tour-state-v1';

export const DEFAULT_TOUR_STATE: TourPersistedState = {
  hasSeenInitialTour: false,
  seenReleaseVersion: null,
  completedStepIds: [],
  activeTrackId: 'all',
  preferences: {
    autoLaunchFirstVisit: true,
    autoShowWhatsNew: true,
    spotlightEnabled: true,
    showContextualHelpBar: true,
  },
  lastOpenedAt: null,
};

export const TOUR_TRACKS: TourTrackMeta[] = [
  {
    id: 'all',
    label: 'Kompletní trasa (All-in-One)',
    subtitle: 'Projde všechny moduly, architekturu, média i bezpečnost.',
    audience: 'Všichni uživatelé',
  },
  {
    id: 'developer',
    label: 'Vývojář & Architekt',
    subtitle: 'GenAI Studio, soubory/diff, architektura, Brain a deploy.',
    audience: 'Vývoj & DevOps',
  },
  {
    id: 'media',
    label: 'Tvorba Video & 3D',
    subtitle: 'WebCodecs H.264 + AAC MP4, titulky, GLB modely a GLSL shadery.',
    audience: 'Kreativa & Média',
  },
  {
    id: 'security',
    label: 'Bezpečnost & Audit',
    subtitle: 'RS256/JWKS, SSRF-safe sonda, CIDR, auto-fix audity a sandbox.',
    audience: 'SecOps & Audit',
  },
  {
    id: 'whatsnew',
    label: 'Novinky verze v10.4',
    subtitle: 'Pouze nejnovější funkce přidané v poslední aktualizaci.',
    audience: 'Rychlý přehled novinek',
  },
];

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    targetTab: 'ai',
    selector: '[data-tour="header-brand"]',
    badge: 'Úvod',
    title: 'Vítejte v Autonomous Ship v10 (Zero-Key Workbench)',
    whatItIs:
      'Integrované vývojové, mediální a bezpečnostně-auditní studio běžící local-first bez nutnosti placených API klíčů.',
    whatItDoes:
      'Sjednocuje 21 SuperAgentů, správu 70+ projektových souborů s ZIP exportem, přímý WebCodecs H.264 + AAC MP4 enkodér, Three.js 3D Vision renderer a defenzivní CyberNetworking nástroje.',
    howToUse:
      'Zvolte si trasu průvodce podle své role výše, nebo pokračujte kompletní trasou. Postup se ukládá automaticky v prohlížeči (localStorage) a kdykoliv jej obnovíte přes Nastavení.',
    securityNote:
      'Ve výchozím lokálním režimu se žádné klíče ani privátní data neodesílají externím třetím stranám. Serverový diagnostický SSE stream vystavuje pouze bezpečná metadata.',
    tracks: ['all', 'developer', 'media', 'security', 'whatsnew'],
    isNew: true,
  },
  {
    id: 'sidebar-nav',
    targetTab: 'ai',
    selector: '[data-tour="sidebar-toggle"]',
    badge: 'Navigace',
    title: 'Sbalitelný boční panel & kompaktní icon rail (⌘B)',
    whatItIs:
      'Hlavní navigační panel s rychlým spuštěním autonomních týmů, historií úkolů a přepínáním všech 7 workbench modulů.',
    whatItDoes:
      'Při sbalení se přepne do úzkého panelu ikon (w-14), takže získáte maximum místa pro editor kódu, diff, 3D scénu nebo Video Factory bez ztráty rychlé navigace jedním klikem.',
    howToUse:
      'Stiskněte Ctrl+B / Cmd+B nebo tlačítko vedle názvu. Stav panelu se automaticky pamatuje i po obnovení stránky.',
    securityNote:
      'Rychlé přepínače nikam neodesílají obsah editoru — změny zůstávají uloženy v lokálním úložišti prohlížeče, dokud nestáhnete ZIP nebo nezapnete synchronizaci.',
    tracks: ['all', 'developer', 'whatsnew'],
    isNew: true,
  },
  {
    id: 'command-palette',
    targetTab: 'ai',
    selector: '[data-tour="command-palette-btn"]',
    badge: 'Zkratka ⌘K',
    title: 'Globální paleta příkazů a fulltextové hledání (Ctrl+K)',
    whatItIs:
      'Centrální vyhledávač napříč celým workspace – soubory, nedávnými běhy, moduly, slash příkazy i průvodcem.',
    whatItDoes:
      'Okamžitě filtruje všech 70+ souborů projektu, nedávné běhy GenAI Studia, rychlé skoky do 3D Vision, Video Factory a CyberNetworking & Audit i ovládání tohoto průvodce.',
    howToUse:
      'Stiskněte kdykoliv Ctrl+K (nebo Cmd+K na macOS), napište část cesty souboru (např. Caddyfile), název funkce nebo „průvodce“ a potvrďte kliknutím.',
    securityNote:
      'Vyhledávání běží 100 % v paměti prohlížeče bez odesílání dotazů po síti.',
    tracks: ['all', 'developer', 'media', 'security', 'whatsnew'],
    isNew: true,
  },
  {
    id: 'genai-studio',
    targetTab: 'ai',
    selector: '[data-tour="main-workspace"]',
    badge: 'Modul 1/7',
    title: 'GenAI Studio: 21 SuperAgentů, SuperPowers a exporty',
    whatItIs:
      'Dvoupanelový pracovní prostor spojující sjednocený chat, syntézu vlastních SuperPowers a pravý panel Live Computer.',
    whatItDoes:
      'Umožňuje spouštět lokální zero-key workflow, validovat a injektovat vygenerované skilly do všech 21 SuperAgentů (s 1× auto-opravou, dry-run testem ve Web Workeru a rollbackem) a stahovat jednotlivé zprávy v Markdown/JSON nebo kompletní ZIP balíček s SHA256SUMS.txt.',
    howToUse:
      'V levém panelu zadejte úkol nebo klikněte na některý autonomní tým. Pod odpovědí najdete rozbalovací sekci „Historie zpráv — stažení po zprávě (MD / JSON)“ a v horní liště Univerzální menu.',
    securityNote:
      'Dynamický kód pro SuperPowers prochází statickým bezpečnostním skenem (blokuje eval/fetch/storage) a běží izolovaně v bezoprávňovém Web Worker sandboxu.',
    tracks: ['all', 'developer', 'media'],
  },
  {
    id: 'video-webcodecs',
    targetTab: 'ai',
    selector: '[data-tour="main-workspace"]',
    badge: 'Novinka v10.4',
    title: 'Video Factory: přímé WebCodecs H.264 + AAC MP4',
    whatItIs:
      'Klientský renderovací a transkódovací engine nad knihovnou mp4-muxer a nativním browser WebCodecs API.',
    whatItDoes:
      'Kóduje snímky přímo z HTML5 canvasu nebo nahraného WebM do standardního kontejneru MP4 (ftyp/moov/mdat) s H.264 videem a AAC (mp4a.40.2) zvukem. Podporuje živý záznam z canvasu (i s mikrofonem), vypalování .srt/.vtt titulků a automatické zachování audia při převodu WebM → MP4.',
    howToUse:
      'Otevřete v GenAI Studiu záložku Video Factory (nebo přes ⌘K). Zkontrolujte badge [avc1... + mp4a.40.2], volitelně nahrajte audio či .srt/.vtt titulky a klikněte na „Export H.264 + AAC MP4“ nebo „Živě MP4 + AAC“.',
    securityNote:
      'Veškeré kódování videa, audia i generování SHA-256 kontrolního součtu probíhá výhradně lokálně v prohlížeči – žádné soubory se nenahrávají na server.',
    tracks: ['all', 'media', 'whatsnew'],
    isNew: true,
  },
  {
    id: 'vision-3d',
    targetTab: 'ai',
    selector: '[data-tour="main-workspace"]',
    badge: 'Novinka v10.4',
    title: '3D Vision Studio: GLB/GLTF import, GLSL shadery a HTML export',
    whatItIs:
      'Interaktivní Three.js PBR studio s podporou živých textur z obrázku či webkamery a vlastních GLSL shaderů.',
    whatItDoes:
      'Načítá lokální .glb/.gltf modely s automatickým vycentrováním a škálováním na podstavec, přepíná real-time shadery (PBR Studio, Holo Scanline, Depth Thermal) a exportuje PNG, 4s H.264 MP4, scénu JSON i samostatný interaktivní 3D HTML soubor.',
    howToUse:
      'V Live Computer přejděte na záložku 3D Vision (Three.js), zvolte shader v roletce nebo klikněte na „Import GLB/GLTF“. Tlačítko „3D HTML“ vytvoří přenosný interaktivní soubor.',
    securityNote:
      'Exportované standalone HTML očišťuje název scény i hex barvu akcentu před vložením do šablony, aby nedošlo k HTML/JS injekci.',
    tracks: ['all', 'media', 'whatsnew'],
    isNew: true,
  },
  {
    id: 'files-diff',
    targetTab: 'files',
    selector: '[data-tour="main-workspace"]',
    badge: 'Modul 2/7',
    title: 'Soubory & Diff: živý editor a validátor projektu',
    whatItIs:
      'Vestavěný prohlížeč, editor a diff porovnávač všech 70+ konfiguračních a zdrojových souborů (docker-compose, Caddyfile, SQL, Python, TS).',
    whatItDoes:
      'Sleduje každou vaši úpravu (overrides) oproti původní šabloně, validuje JSON/YAML/env strukturu v reálném čase a promítá změny jak do bezpečnostního auditu, tak do staženého ZIP archivu.',
    howToUse:
      'Vyberte soubor v levém stromu (např. Caddyfile), upravte obsah nebo zobrazte diff. Kdykoliv lze soubor vrátit na výchozí verzi tlačítkem Obnovit.',
    securityNote:
      'Přidávané soubory do ZIP archivu procházejí kontrolou proti Zip Slip (path traversal) a absolutním cestám.',
    tracks: ['all', 'developer'],
  },
  {
    id: 'architecture',
    targetTab: 'architecture',
    selector: '[data-tour="main-workspace"]',
    badge: 'Modul 3/7',
    title: 'Architektura: síťové zóny a izolace služeb',
    whatItIs:
      'Interaktivní přehled oddělení síťových zón (net_edge, net_core, net_vault, net_egress) a komunikačních hranic.',
    whatItDoes:
      'Ukazuje, jak Caddy vystupuje jako jediný veřejný vstup, jak BiFrost/AgentGateway vynucují CEL pravidla a proč jsou mcp-runner (read_only, UID 10001) a web3-broker přísně oddělené.',
    howToUse:
      'Kliknutím na službu zobrazíte její porty, hardening opatření a otevřete odpovídající konfigurační soubor přímo v editoru.',
    securityNote:
      'Princip nejmenších oprávnění: databáze, trezor a interní MCP nástroje nejsou nikdy vystaveny přímo na veřejnou hranici.',
    tracks: ['all', 'developer', 'security'],
  },
  {
    id: 'brain',
    targetTab: 'brain',
    selector: '[data-tour="main-workspace"]',
    badge: 'Modul 4/7',
    title: 'Open-GenAI Brain: konfigurace BiFrost Gateway',
    whatItIs:
      'Nástroj pro správu lokální a free-tier směrovací vrstvy modelů (Ollama, vLLM, WebLLM) v config/bifrost/config.json.',
    whatItDoes:
      'Generuje validní JSON konfiguraci poskytovatelů, limitů a fallback pravidel a zapisuje ji přímo do projektového workspace s možností okamžité kontroly v diffu.',
    howToUse:
      'Zvolte provozní režim, upravte cílové endpointy a uložte konfiguraci do config/bifrost/config.json. Ověřte validitu JSON v editoru nebo v bezpečnostním auditu.',
    securityNote:
      'Do konfigurační šablony ukládejte pouze názvy env proměnných, nikdy skutečné API klíče.',
    tracks: ['all', 'developer'],
  },
  {
    id: 'auth-osint',
    targetTab: 'auth',
    selector: '[data-tour="main-workspace"]',
    badge: 'Modul 5/7',
    title: 'Auth & OSINT Lab: RS256 JWT, JWKS a pasivní MCP',
    whatItIs:
      'Testovací laboratoř kryptografické autentizace (RS256 + JWKS, rotace refresh tokenů, HMAC anti-replay) a pasivního OSINT runneru.',
    whatItDoes:
      'Umožňuje ověřovat tokeny proti živému JWKS endpointu, testovat detekci opakovaného použití (409 Conflict), prohlížet správu rolí a spouštět pasivní OSINT kontroly.',
    howToUse:
      'Přepínejte mezi podzáložkami Auth & JWT, OSINT & MCP Runner, CyberNetworking & Audit a Správa rolí & relací.',
    securityNote:
      'Access tokeny se drží pouze v paměti aplikace a podpisové privátní klíče nejsou nikdy zveřejňovány přes JWKS.',
    tracks: ['all', 'security'],
  },
  {
    id: 'cyber-defense',
    targetTab: 'auth',
    selector: '[data-tour="main-workspace"]',
    badge: 'Novinka v10.4',
    title: 'CyberNetworking & Audit: SSRF-safe sonda a auto-fix opravy',
    whatItIs:
      'Defenzivní multi-tool v záložce Auth & OSINT Lab → CyberNetworking & Audit (100 % lokální + volitelné pasivní serverové sondy).',
    whatItDoes:
      'Obsahuje CIDR/firewall generátor (Caddy/UFW/nftables), offline gradery JWT/CSP/HSTS/DMARC/SPF, sebereflexní audit živých souborů projektu s opravami „Opravit 1 klikem“, lokální historii skóre a SSRF-chráněnou kontrolu HTTP hlaviček & TLS.',
    howToUse:
      'V záložce Auth & OSINT Lab otevřete „CyberNetworking & Audit“. Zadejte veřejnou URL pro pasivní kontrolu hlaviček (jedním klikem je načtete do graderu) a klikněte na „Opravit 1 klikem“ u nálezů v Caddyfile.',
    securityNote:
      'Serverový endpoint /api/v10/diagnostics/passive-probe striktně blokuje loopback, RFC1918, link-local, metadata IP (169.254.169.254) i ne-HTTP(S) protokoly a je chráněn rate-limitem. Audit ignoruje zakomentované YAML řádky.',
    tracks: ['all', 'security', 'whatsnew'],
    isNew: true,
  },
  {
    id: 'deploy-zip',
    targetTab: 'deploy',
    selector: '[data-tour="download-zip-btn"]',
    badge: 'Modul 6/7',
    title: 'Nasazení, .env a kompletní export projektu (.zip)',
    whatItIs:
      'Finální příprava balíčku pro spuštění na vlastním serveru nebo v Dockeru se všemi vašimi úpravami.',
    whatItDoes:
      'Kontroluje proměnné prostředí, umožňuje zahrnout lokální .env do exportu a modrým tlačítkem „Stáhnout .zip“ vygeneruje archiv včetně všech úprav, pluginů a bezpečnostních auto-fixů.',
    howToUse:
      'Projdete kontrolu v záložce Nasazení & Env, a kdykoliv jste připraveni, klikněte vpravo nahoře na „Stáhnout .zip“. K přehledu statistik celého projektu slouží také záložka Technický přehled.',
    securityNote:
      'Šablona .env.example nesmí obsahovat reálná tajemství — sebereflexní audit to aktivně kontroluje a při nálezu označí stavem FAIL.',
    tracks: ['all', 'developer', 'security'],
  },
];

export const RELEASE_HISTORY: ReleaseNoteEntry[] = [
  {
    version: TOUR_RELEASE_VERSION,
    date: '2026-12-23',
    headline: 'All-in-One Tour Guide, živé MP4 + AAC, 3D GLB/Shadery & SSRF-safe Audit',
    summary:
      'Velká aktualizace zaměřená na srozumitelné zaškolení, produkční WebCodecs video/audio export, bohatší 3D studio a aktivní bezpečnostní auto-fixy.',
    items: [
      {
        title: 'Chytrý Tour Guide & Nastavení průvodce',
        detail:
          'Hybridní průvodce se živým zvýrazněním prvků, 5 trasami podle role, kontextovou nápovědou „Učit se víc“, historií novinek a ukládáním postupu.',
        tag: 'UX',
        targetTab: 'overview',
      },
      {
        title: 'Přímý živý záznam WebCodecs H.264 + AAC MP4',
        detail:
          'Tlačítko „Živě MP4 + AAC“ nahrává canvas + volitelný mikrofon/Web Audio rovnou do MP4 (bez WebM), zachovává zvuk při převodu WebM → MP4 a vypaluje .srt/.vtt titulky.',
        tag: 'Video',
        targetTab: 'ai',
      },
      {
        title: '3D Vision: Import GLB/GLTF & GLSL shadery',
        detail:
          'Načítání vlastních 3D modelů s automatickým vycentrováním, real-time shadery Holo Scanline a Depth Thermal i export samostatného interaktivního 3D HTML.',
        tag: '3D',
        targetTab: 'ai',
      },
      {
        title: 'Pasivní SSRF-safe sonda & auto-fix audity',
        detail:
          'Nový endpoint /api/v10/diagnostics/passive-probe kontroluje hlavičky a TLS bez přístupu k interním sítím. Audit nabízí opravy „Opravit 1 klikem“ a historii skóre.',
        tag: 'Bezpečnost',
        targetTab: 'auth',
      },
      {
        title: 'Kompaktní icon rail & rozšířená paleta ⌘K',
        detail:
          'Sbalitelný panel si pamatuje stav (⌘B) a Ctrl+K prohledává všechny soubory, běhy i rychlé akce.',
        tag: 'UX',
      },
    ],
  },
  {
    version: '2026.12.23-v10.3',
    date: '2026-12-23',
    headline: 'Defenzivní CyberNetworking, SSE diagnostika a export zpráv',
    summary:
      'Přidána záložka CyberNetworking & Audit v Auth Labu, real-time SSE diagnostický stream a stahování jednotlivých zpráv z chatu.',
    items: [
      {
        title: 'CIDR kalkulačka a offline JWT / CSP / HSTS / DMARC gradery',
        detail: 'Generování allowlist pravidel pro Caddyfile, UFW a nftables s 100% lokálním hodnocením.',
        tag: 'Bezpečnost',
        targetTab: 'auth',
      },
      {
        title: 'Živý diagnostický SSE stream',
        detail: 'Endpoint /api/v10/diagnostics/sse streamuje bezpečná systémová a JWKS metadata s rate-limitem.',
        tag: 'Bezpečnost',
        targetTab: 'auth',
      },
    ],
  },
  {
    version: '2026.12.22-v10.2',
    date: '2026-12-22',
    headline: 'Zero-Key SuperPower Syntetizér & WebCodecs základ',
    summary:
      'Lokální syntéza a bezpečná validace SuperPowers pro všech 21 SuperAgentů s rollbackem a úvodním WebCodecs H.264 exportem.',
    items: [
      {
        title: 'Web Worker sandbox & 1× auto-repair',
        detail: 'Syntetizované dovednosti jsou testovány izolovaně před schválením a distribucí do všech 21 agentů.',
        tag: 'AI',
        targetTab: 'ai',
      },
    ],
  },
];

export function getStepsForTrack(trackId: TourTrackId): TourStep[] {
  if (trackId === 'all') return TOUR_STEPS;
  return TOUR_STEPS.filter((s) => s.tracks.includes(trackId));
}

export function getDefaultStepForTab(tabId: TourTabId): TourStep {
  if (tabId === 'overview') {
    return TOUR_STEPS.find((s) => s.id === 'welcome') ?? TOUR_STEPS[0];
  }
  return TOUR_STEPS.find((s) => s.targetTab === tabId) ?? TOUR_STEPS[0];
}

export function computeTourProgress(
  completedStepIds: string[],
  trackId: TourTrackId = 'all'
): { completed: number; total: number; percent: number } {
  const steps = getStepsForTrack(trackId);
  const doneSet = new Set(completedStepIds);
  const completed = steps.filter((s) => doneSet.has(s.id)).length;
  const total = steps.length;
  return {
    completed,
    total,
    percent: total === 0 ? 0 : Math.round((completed / total) * 100),
  };
}

export function loadTourState(): TourPersistedState {
  try {
    const raw = window.localStorage.getItem(TOUR_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TOUR_STATE, preferences: { ...DEFAULT_TOUR_STATE.preferences } };
    const parsed = JSON.parse(raw) as Partial<TourPersistedState>;
    return {
      hasSeenInitialTour: Boolean(parsed.hasSeenInitialTour),
      seenReleaseVersion:
        typeof parsed.seenReleaseVersion === 'string' ? parsed.seenReleaseVersion : null,
      completedStepIds: Array.isArray(parsed.completedStepIds)
        ? parsed.completedStepIds.filter((id): id is string => typeof id === 'string')
        : [],
      activeTrackId:
        parsed.activeTrackId &&
        ['all', 'developer', 'media', 'security', 'whatsnew'].includes(parsed.activeTrackId)
          ? parsed.activeTrackId
          : 'all',
      preferences: {
        autoLaunchFirstVisit:
          parsed.preferences?.autoLaunchFirstVisit ?? DEFAULT_TOUR_STATE.preferences.autoLaunchFirstVisit,
        autoShowWhatsNew:
          parsed.preferences?.autoShowWhatsNew ?? DEFAULT_TOUR_STATE.preferences.autoShowWhatsNew,
        spotlightEnabled:
          parsed.preferences?.spotlightEnabled ?? DEFAULT_TOUR_STATE.preferences.spotlightEnabled,
        showContextualHelpBar:
          parsed.preferences?.showContextualHelpBar ??
          DEFAULT_TOUR_STATE.preferences.showContextualHelpBar,
      },
      lastOpenedAt: typeof parsed.lastOpenedAt === 'string' ? parsed.lastOpenedAt : null,
    };
  } catch {
    return { ...DEFAULT_TOUR_STATE, preferences: { ...DEFAULT_TOUR_STATE.preferences } };
  }
}

export function saveTourState(state: TourPersistedState): void {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage disabled or full
  }
}

export function resetTourState(): TourPersistedState {
  const fresh: TourPersistedState = {
    ...DEFAULT_TOUR_STATE,
    preferences: { ...DEFAULT_TOUR_STATE.preferences },
  };
  saveTourState(fresh);
  return fresh;
}
