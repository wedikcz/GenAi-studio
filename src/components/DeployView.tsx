import { AlertTriangle, Check, Copy, Download, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FREE_TIER_OPTIONS } from '../data/projectManifest';
import { buildGeneratedEnv, buildKaggleTunnelSnippet, randomHex } from '../utils/archive';
import {
  applyComposeProfile,
  DEPLOYMENT_PROFILES,
  type DeployProfileId,
  type ValidationIssue,
} from '../utils/workbench';
import { EdgeGatewayView } from './EdgeGatewayView';

interface DeployViewProps {
  envTemplate: string;
  composeOriginal: string;
  includeEnvInZip: boolean;
  issues: ValidationIssue[];
  onSaveEnvToZip: (envContent: string, include: boolean) => void;
  onApplyComposeOverride: (composeContent: string) => void;
  onOpenFile?: (path: string) => void;
}

const FREE_HOST_GUIDES: Array<{
  id: string;
  title: string;
  subtitle: string;
  steps: string[];
  commands: string;
}> = [
  {
    id: 'local-pc',
    title: 'Lokální PC / Linux / Mac',
    subtitle: '0 Kč · 100 % soukromí · Ollama + Docker',
    steps: [
      'Nainstalujte Docker Desktop (nebo Docker Engine + Compose plugin).',
      'Rozbalte stažený ZIP archiv do pracovní složky.',
      'Spusťte bootstrap (vygeneruje .env, 2048-bit RS256 klíče a jwks.json).',
      'Stáhněte lokální modely qwen3.5:latest a bge-m3 a spusťte stack.',
    ],
    commands: `unzip autonomous-ship.zip && cd autonomous-ship
make bootstrap
make pull-models
make up
curl -s http://localhost/health`,
  },
  {
    id: 'oracle-arm',
    title: 'Oracle Cloud Always Free ARM',
    subtitle: '4 OCPU · 24 GB RAM · 200 GB disk · 24/7',
    steps: [
      'Vytvořte VM Ampere A1.Flex (4 OCPU, 24 GB RAM, Ubuntu 24.04).',
      'Aktivujte profil „Oracle Cloud Always Free“ výše a stáhněte ZIP.',
      'V bezpečnostních pravidlech povolte jen TCP 80 a 443 (Caddy TLS).',
      'Spusťte make bootstrap && make pull-models && make up.',
    ],
    commands: `sudo apt update && sudo apt install -y docker.io docker-compose-v2 unzip openssl
unzip autonomous-ship.zip && cd autonomous-ship
make bootstrap
make up
# Volitelne: overeni aktivnich kontejneru
docker compose ps`,
  },
  {
    id: 'kaggle-t4',
    title: 'Kaggle 2× T4 + Cloudflare Tunnel',
    subtitle: '32 GB VRAM · 0 API klíčů · ~30 hod/týden',
    steps: [
      'V Kaggle Notebook zapněte Accelerator: GPU T4 x2 a Internet: On.',
      'V buňce nainstalujte Ollamu + cloudflared a stáhněte model.',
      'Vypsanou URL https://xxxx.trycloudflare.com/v1 vložte do Architekta AI nebo do .env.',
      'Přepněte AI_PROVIDER_MODE=free_tier a spusťte make up.',
    ],
    commands: `curl -fsSL https://ollama.com/install.sh | sh
nohup ollama serve > /tmp/ollama.log 2>&1 &
sleep 3 && ollama pull qwen3.5:14b
wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -O /usr/local/bin/cloudflared
chmod +x /usr/local/bin/cloudflared
cloudflared tunnel --url http://localhost:11434`,
  },
  {
    id: 'cf-worker',
    title: 'Cloudflare Worker Edge Gateway',
    subtitle: '100 000 req/den zdarma · RS256 JWKS na edge',
    steps: [
      'Vystavte běžící stack přes cloudflared tunnel na vlastní HTTPS adresu.',
      'Upravte BACKEND_ORIGIN a ALLOWED_ORIGINS v edge/cloudflare-worker/wrangler.toml.',
      'Přihlaste se do Wrangleru a nasaďte edge bránu.',
      'Ověřte, že neznámé cesty vrací 404 (fail-closed) a X-Trace-Id hlavičku.',
    ],
    commands: `cd edge/cloudflare-worker
npx wrangler login
npx wrangler deploy
curl -i https://<vase-domena>.workers.dev/health`,
  },
];

export function DeployView({
  envTemplate,
  composeOriginal,
  includeEnvInZip,
  issues,
  onSaveEnvToZip,
  onApplyComposeOverride,
  onOpenFile,
}: DeployViewProps) {
  const [subTab, setSubTab] = useState<'profiles' | 'edge'>('profiles');
  const [activeProfileId, setActiveProfileId] = useState<DeployProfileId>('local-gpu');
  const [filterType, setFilterType] = useState<'all' | 'host' | 'inference'>('all');
  const [siteAddress, setSiteAddress] = useState(':80');
  const [cookieSecure, setCookieSecure] = useState(false);
  const [providerMode, setProviderMode] = useState<'bifrost' | 'ollama' | 'vllm' | 'llamacpp' | 'free_tier'>('bifrost');
  const [defaultModel, setDefaultModel] = useState('ollama/qwen3.5:latest');
  const [freeTierBaseUrl, setFreeTierBaseUrl] = useState('');
  const [freeTierModel, setFreeTierModel] = useState('qwen3.5:14b');
  const [web3RpcUrl, setWeb3RpcUrl] = useState('https://ethereum-rpc.publicnode.com');
  const [adminUser, setAdminUser] = useState('captain');

  const [secrets, setSecrets] = useState(() => ({
    jwtSecret: randomHex(32),
    webhookSecret: randomHex(32),
    agwSessionKey: randomHex(32),
    bifrostSetupToken: randomHex(16),
    bifrostAdminPass: randomHex(12),
    adminPass: randomHex(12),
    pgPass: randomHex(16),
    valkeyPass: randomHex(16),
    s3Secret: randomHex(16),
    s3AdminPass: randomHex(16),
  }));

  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedKaggle, setCopiedKaggle] = useState(false);
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [activeGuideId, setActiveGuideId] = useState('local-pc');
  const [savedNotice, setSavedNotice] = useState(false);
  const [profilePatchedNotice, setProfilePatchedNotice] = useState<string | null>(null);

  const generatedEnv = useMemo(
    () =>
      buildGeneratedEnv(
        envTemplate,
        {
          siteAddress,
          cookieSecure,
          providerMode,
          defaultModel,
          freeTierBaseUrl,
          freeTierModel,
          web3RpcUrl,
          adminUser,
        },
        secrets
      ),
    [envTemplate, siteAddress, cookieSecure, providerMode, defaultModel, freeTierBaseUrl, freeTierModel, web3RpcUrl, adminUser, secrets]
  );

  const kaggleSnippet = useMemo(
    () => buildKaggleTunnelSnippet(freeTierModel || 'qwen3.5:14b'),
    [freeTierModel]
  );

  const visibleOptions = FREE_TIER_OPTIONS.filter(
    (opt) => filterType === 'all' || opt.type === filterType
  );

  const envIssues = issues.filter((i) => i.path === '.env' || i.path === '.env.example');

  const applyProfilePreset = (profileId: DeployProfileId, patchCompose: boolean) => {
    const profile = DEPLOYMENT_PROFILES.find((p) => p.id === profileId);
    if (!profile) return;
    setActiveProfileId(profileId);
    setSiteAddress(profile.siteAddress);
    setCookieSecure(profile.cookieSecure);
    setProviderMode(profile.providerMode);
    setDefaultModel(profile.defaultModel);
    setFreeTierModel(profile.freeTierModel);
    setFreeTierBaseUrl(profile.freeTierBaseUrl);
    setWeb3RpcUrl(profile.web3RpcUrl);

    if (patchCompose) {
      const patched = applyComposeProfile(composeOriginal, profileId);
      onApplyComposeOverride(patched);
      setProfilePatchedNotice(`Profil „${profile.name}“ aplikován do docker-compose.yml i .env.`);
      window.setTimeout(() => setProfilePatchedNotice(null), 3200);
    }
  };

  const regenerateSecrets = () => {
    setSecrets({
      jwtSecret: randomHex(32),
      webhookSecret: randomHex(32),
      agwSessionKey: randomHex(32),
      bifrostSetupToken: randomHex(16),
      bifrostAdminPass: randomHex(12),
      adminPass: randomHex(12),
      pgPass: randomHex(16),
      valkeyPass: randomHex(16),
      s3Secret: randomHex(16),
      s3AdminPass: randomHex(16),
    });
  };

  const handleCopy = async (text: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      window.setTimeout(() => setter(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadEnv = () => {
    const blob = new Blob([generatedEnv], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '.env';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleAttachToZip = () => {
    onSaveEnvToZip(generatedEnv, true);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  return (
    <div className="space-y-5 min-w-0 max-w-full">
      {/* Sub-mode switcher inside Nasazení */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit max-w-full">
        <button
          type="button"
          onClick={() => setSubTab('profiles')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'profiles'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Profily &amp; návody zdarma
        </button>
        <button
          type="button"
          onClick={() => setSubTab('edge')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'edge'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Cloudflare Edge Gateway Lab
        </button>
      </div>

      {subTab === 'edge' ? (
        <EdgeGatewayView onOpenFile={onOpenFile} />
      ) : (
      <div className="space-y-6">
      {/* Deployment profile presets */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Profily nasazení a generátor .env
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Vyberte cílové prostředí pro automatické přednastavení <code className="font-mono text-[11px] px-1 py-0.5 bg-slate-100 rounded">.env</code> a volitelnou úpravu limitů v <code className="font-mono text-[11px] px-1 py-0.5 bg-slate-100 rounded">docker-compose.yml</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={regenerateSecrets}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Přegenerovat sekrety
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {DEPLOYMENT_PROFILES.map((profile) => {
            const isSelected = activeProfileId === profile.id;
            return (
              <div
                key={profile.id}
                className={`bg-white border rounded-lg p-3 flex flex-col justify-between gap-2.5 ${
                  isSelected ? 'border-blue-600 bg-blue-50/30' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold text-slate-900">{profile.name}</div>
                  <div className="font-mono text-[10px] text-slate-500 mt-0.5">{profile.subtitle}</div>
                  <p className="text-[11px] text-slate-600 mt-1.5 leading-snug">{profile.composeNotes}</p>
                </div>
                <button
                  type="button"
                  onClick={() => applyProfilePreset(profile.id, true)}
                  className={`w-full px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors ${
                    isSelected
                      ? 'bg-blue-700 text-white border-blue-700 hover:bg-blue-800'
                      : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {isSelected ? 'Použít profil i do compose' : 'Aktivovat profil'}
                </button>
              </div>
            );
          })}
        </div>

        {profilePatchedNotice && (
          <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-md text-xs text-emerald-900">
            {profilePatchedNotice} Změnu si můžete hned prohlédnout v záložce Soubory -&gt; Diff.
          </div>
        )}
      </section>

      {/* Interactive .env generator */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <h2 className="text-xs font-semibold text-slate-900">Parametry prostředí</h2>

          <div className="space-y-2.5">
            <div>
              <label htmlFor="env-site" className="block text-[11px] font-medium text-slate-700 mb-1">
                Adresa webu (SITE_ADDRESS)
              </label>
              <input
                id="env-site"
                type="text"
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="env-provider" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Výchozí provider
                </label>
                <select
                  id="env-provider"
                  value={providerMode}
                  onChange={(e) => setProviderMode(e.target.value as typeof providerMode)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="bifrost">bifrost</option>
                  <option value="ollama">ollama</option>
                  <option value="vllm">vllm</option>
                  <option value="llamacpp">llamacpp</option>
                  <option value="free_tier">free_tier</option>
                </select>
              </div>
              <div>
                <label htmlFor="env-admin" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Admin účet
                </label>
                <input
                  id="env-admin"
                  type="text"
                  value={adminUser}
                  onChange={(e) => setAdminUser(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="env-model" className="block text-[11px] font-medium text-slate-700 mb-1">
                Výchozí lokální model
              </label>
              <input
                id="env-model"
                type="text"
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="env-free-url" className="block text-[11px] font-medium text-slate-700 mb-1">
                Volitelný tunel / Free-tier URL
              </label>
              <input
                id="env-free-url"
                type="url"
                value={freeTierBaseUrl}
                onChange={(e) => setFreeTierBaseUrl(e.target.value)}
                placeholder="https://xxxx.trycloudflare.com/v1"
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="env-free-model" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Model v tunelu
                </label>
                <input
                  id="env-free-model"
                  type="text"
                  value={freeTierModel}
                  onChange={(e) => setFreeTierModel(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="env-rpc" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Web3 RPC URL
                </label>
                <input
                  id="env-rpc"
                  type="text"
                  value={web3RpcUrl}
                  onChange={(e) => setWeb3RpcUrl(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 pt-1 text-[11px] text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cookieSecure}
                onChange={(e) => setCookieSecure(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Zapnout COOKIE_SECURE=true (vyžaduje HTTPS)</span>
            </label>
          </div>

          {envIssues.length > 0 && includeEnvInZip && (
            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-md text-[11px] text-amber-900 space-y-1">
              {envIssues.map((iss) => (
                <div key={iss.id} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                  <span>{iss.message}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleAttachToZip}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
            >
              {savedNotice ? 'Uloženo do ZIP' : includeEnvInZip ? 'Aktualizovat .env v ZIP' : 'Přidat .env do ZIP'}
            </button>
            <button
              type="button"
              onClick={handleDownloadEnv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Stáhnout .env
            </button>
            {includeEnvInZip && (
              <span className="text-[11px] font-medium text-emerald-700">
                Připraveno k zahrnutí do ZIP archivu
              </span>
            )}
          </div>
        </div>

        {/* Preview */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-slate-900">.env (lokálně vygenerovaný náhled)</span>
            <button
              type="button"
              onClick={() => handleCopy(generatedEnv, setCopiedEnv)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
            >
              {copiedEnv ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
              {copiedEnv ? 'Zkopírováno' : 'Kopírovat'}
            </button>
          </div>
          <pre className="p-3.5 bg-slate-950 text-slate-100 font-mono text-[11px] leading-5 overflow-auto workbench-scroll flex-1 min-h-[340px] max-h-[500px]">
            <code>{generatedEnv}</code>
          </pre>
        </div>
      </section>

      {/* Step-by-step free-tier deployment guides & command generator */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Návody krok za krokem a generátor příkazů zdarma
            </h2>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Vyberte cílového bezplatného hostitele a zkopírujte připravenou sekvenci příkazů.
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            {FREE_HOST_GUIDES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setActiveGuideId(g.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                  activeGuideId === g.id
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {g.title}
              </button>
            ))}
          </div>
        </div>
        {(() => {
          const guide = FREE_HOST_GUIDES.find((g) => g.id === activeGuideId) ?? FREE_HOST_GUIDES[0];
          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start pt-1">
              <div className="lg:col-span-5 space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">{guide.title}</div>
                <div className="text-[11px] font-mono text-slate-500">{guide.subtitle}</div>
                <ol className="list-decimal list-inside space-y-1 text-xs text-slate-700 pt-1">
                  {guide.steps.map((step, i) => (
                    <li key={i} className="leading-snug">{step}</li>
                  ))}
                </ol>
              </div>
              <div className="lg:col-span-7 bg-slate-950 rounded-md border border-slate-800 overflow-hidden">
                <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-300">
                  <span>bash · {guide.id}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(guide.commands, setCopiedGuide)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] bg-slate-800 hover:bg-slate-700 rounded text-slate-100"
                  >
                    {copiedGuide ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    {copiedGuide ? 'Zkopírováno' : 'Kopírovat příkazy'}
                  </button>
                </div>
                <pre className="p-3 text-[11px] font-mono text-slate-100 overflow-x-auto leading-5">
                  <code>{guide.commands}</code>
                </pre>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Kaggle 2x T4 tunnel snippet */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Bezklíčový Kaggle 2× T4 / Colab GPU tunel
            </h2>
            <p className="text-[11px] text-slate-600 mt-0.5">
              Vložte do buňky notebooku se zapnutým GPU a internetem. Vypsanou adresu <code className="font-mono text-[11px] px-1 py-0.5 bg-slate-100 rounded text-slate-800">trycloudflare.com/v1</code> zkopírujte do pole výše.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCopy(kaggleSnippet, setCopiedKaggle)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap"
          >
            {copiedKaggle ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
            {copiedKaggle ? 'Zkopírováno' : 'Kopírovat skript'}
          </button>
        </div>
        <pre className="p-3 bg-slate-950 text-slate-100 font-mono text-[11px] leading-5 rounded-md overflow-x-auto workbench-scroll">
          <code>{kaggleSnippet}</code>
        </pre>
      </section>

      {/* Free-tier matrix */}
      <section className="space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold tracking-tight text-slate-900">
              Dostupné možnosti hostingu a inference za 0 Kč (konec 2026)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Bez kreditní karty a bez závislosti na vypnutých službách (GitHub Models byly ukončeny 30. 7. 2026).
            </p>
          </div>
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 border border-slate-200/80 rounded-lg w-fit">
            {([
              { id: 'all', label: 'Vše' },
              { id: 'host', label: 'Hosting stacku' },
              { id: 'inference', label: 'GPU & Inference' },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilterType(t.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  filterType === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2 px-3 whitespace-nowrap">Služba</th>
                  <th className="py-2 px-3">Limity zdarma</th>
                  <th className="py-2 px-3 whitespace-nowrap">API klíč</th>
                  <th className="py-2 px-3 whitespace-nowrap">Trénuje na datech</th>
                  <th className="py-2 px-3">Doporučené využití</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {visibleOptions.map((opt) => (
                  <tr key={opt.id} className="hover:bg-slate-50 align-top">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{opt.name}</div>
                      <div className="text-slate-500 mt-0.5 max-w-[260px]">{opt.notes}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700 min-w-[180px]">{opt.limits}</td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{opt.apiKeyRequired}</td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{opt.trainsOnData}</td>
                    <td className="py-2.5 px-3 text-slate-600 min-w-[180px]">{opt.bestUse}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      </div>
      )}
    </div>
  );
}
