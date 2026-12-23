import { ArrowRight, CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ARCHITECTURE_SERVICES, CEL_RULES } from '../data/projectManifest';
import type { ArchitectureService, NetworkZone, ProjectFile } from '../data/types';
import { BUILTIN_MCP_TOOLS, evaluateCelPolicy } from '../utils/workbench';

interface ArchitectureViewProps {
  customFiles?: ProjectFile[];
  onOpenFile: (path: string) => void;
}

const LAYERS: Array<{ id: ArchitectureService['layer']; label: string; subtitle: string }> = [
  { id: 'edge', label: '1. Rozhraní & Edge vrstva', subtitle: 'Veřejný HTTPS vstup a WebGPU inference' },
  { id: 'gateway', label: '2. Adaptivní brány & Routing', subtitle: 'Zero-Trust CEL MCP federace a LLM proxy' },
  { id: 'core', label: '3. Agentní jádro & Lokální model', subtitle: 'Auth RS256, LangGraph 1.2, Watchdog a Ollama' },
  { id: 'mcp', label: '4. Specializované MCP servery', subtitle: 'Neprivilegované read_only kontejnery' },
  { id: 'data', label: '5. Sjednocená paměť, S3 a testnet', subtitle: 'Interní sítě bez přístupu zvenku' },
];

const NETWORK_INFO: Array<{ zone: NetworkZone; exposure: string; purpose: string }> = [
  { zone: 'net_edge', exposure: 'Veřejný vstup', purpose: 'Pouze Caddy (:80/:443) a agent-core (/api/v10/*).' },
  { zone: 'net_core', exposure: 'internal: true', purpose: 'Interní komunikace databází, Valkey, S3, BiFrostu, AgentGateway a MCP.' },
  { zone: 'net_vault', exposure: 'internal: true', purpose: 'Izolovaná zóna pro web3-broker a lokální Foundry Anvil.' },
  { zone: 'net_egress', exposure: 'Řízený odchod', purpose: 'Stahování modelů, pasivní OSINT dotazy a veřejné Web3 RPC.' },
];

const AVAILABLE_SCOPES = [
  { id: 'osint:run', label: 'osint:run' },
  { id: 'chat:write', label: 'chat:write' },
  { id: 'web3:read', label: 'web3:read' },
  { id: 'web3:sign', label: 'web3:sign' },
] as const;

export function ArchitectureView({ customFiles = [], onOpenFile }: ArchitectureViewProps) {
  const [selectedId, setSelectedId] = useState<string>('agentgateway');
  const [zoneFilter, setZoneFilter] = useState<NetworkZone | 'all'>('all');

  // Interactive CEL RBAC simulator state
  const [simRole, setSimRole] = useState<'user' | 'admin'>('user');
  const [simScopes, setSimScopes] = useState<string[]>(['chat:write', 'osint:run']);
  const [simTool, setSimTool] = useState<string>('web3_sign_and_send_policy_checked');

  const selected = ARCHITECTURE_SERVICES.find((s) => s.id === selectedId) ?? ARCHITECTURE_SERVICES[0];

  const customToolOptions = useMemo(
    () =>
      customFiles
        .filter((f) => f.path.startsWith('plugins/') && f.path.endsWith('.py'))
        .map((f) => {
          const match = f.content.match(/async def ([a-zA-Z0-9_]+)\(/);
          return {
            name: match ? match[1] : f.path.split('/').pop()?.replace('.py', '') || 'custom_tool',
            service: 'mcp-runner',
            category: 'Vlastní plugin',
          };
        }),
    [customFiles]
  );

  const allSimTools = useMemo(() => [...BUILTIN_MCP_TOOLS, ...customToolOptions], [customToolOptions]);

  const simResult = useMemo(
    () => evaluateCelPolicy(simTool, simScopes, simRole),
    [simTool, simScopes, simRole]
  );

  const toggleScope = (scope: string) => {
    setSimScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Zero-Trust topologie & CEL simulátor
          </h1>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl">
            Filtrujte služby podle Docker sítě, prozkoumejte hardening uzlů a otestujte oprávnění RS256 JWT tokenů proti pravidlům AgentGateway.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-0.5 p-0.5 bg-slate-100 border border-slate-200/80 rounded-lg w-fit">
          {(['all', 'net_edge', 'net_core', 'net_vault', 'net_egress'] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoneFilter(z)}
              className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded-md transition-colors whitespace-nowrap ${
                zoneFilter === z ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {z === 'all' ? 'Všechny sítě' : z}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive JWT & CEL RBAC Simulator */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Simulátor JWT oprávnění a CEL RBAC (AgentGateway)
            </h2>
            <p className="text-[11px] text-slate-500">
              Nastavte roli a scope v tokenu a ověřte, zda AgentGateway propustí volání vybraného MCP nástroje.
            </p>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(['user', 'admin'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setSimRole(r)}
                className={`px-2.5 py-1 text-[11px] font-mono font-medium rounded ${
                  simRole === r ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                role: {r}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-6 space-y-3">
            <div>
              <div className="text-[11px] font-medium text-slate-600 mb-1.5">Aktivní JWT scopes</div>
              <div className="flex flex-wrap gap-2">
                {AVAILABLE_SCOPES.map((sc) => {
                  const active = simScopes.includes(sc.id);
                  const isDanger = sc.id === 'web3:sign';
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => toggleScope(sc.id)}
                      className={`px-2.5 py-1.5 text-[11px] font-mono rounded-md border transition-colors ${
                        active
                          ? isDanger
                            ? 'bg-red-50 text-red-800 border-red-300 font-semibold'
                            : 'bg-blue-50 text-blue-800 border-blue-300 font-semibold'
                          : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {sc.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="sim-tool-select" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Vybrat existující MCP nástroj
                </label>
                <select
                  id="sim-tool-select"
                  value={allSimTools.some((t) => t.name === simTool) ? simTool : ''}
                  onChange={(e) => {
                    if (e.target.value) setSimTool(e.target.value);
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">— vlastní název —</option>
                  {allSimTools.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} ({t.service})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="sim-tool-input" className="block text-[11px] font-medium text-slate-600 mb-1">
                  Nebo zadat libovolný název
                </label>
                <input
                  id="sim-tool-input"
                  type="text"
                  value={simTool}
                  onChange={(e) => setSimTool(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Evaluation output */}
          <div
            className={`lg:col-span-6 rounded-lg border p-3.5 space-y-2 ${
              simResult.allowed
                ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                : 'bg-red-50/60 border-red-200 text-red-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold">
                {simResult.allowed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                ) : (
                  <XCircle className="w-4 h-4 text-red-700" />
                )}
                <span>{simResult.allowed ? 'POVOLENO' : 'ZAMÍTNUTO'}</span>
                <span className="font-mono font-normal opacity-80">· {simResult.ruleGroup}</span>
              </div>
              <span className="font-mono text-[11px] opacity-80">
                cíl: {simResult.targetService}
              </span>
            </div>
            <p className="text-xs leading-relaxed flex items-start gap-1.5">
              {simTool === 'web3_sign_and_send_policy_checked' && simResult.allowed && (
                <ShieldAlert className="w-3.5 h-3.5 text-red-700 shrink-0 mt-0.5" />
              )}
              <span>{simResult.reason}</span>
            </p>
            <pre className="p-2 bg-slate-950 text-slate-200 font-mono text-[10px] leading-4 rounded overflow-x-auto">
              <code>{simResult.expression}</code>
            </pre>
            <div className="text-[11px] font-mono opacity-80">
              Síťová cesta: {simResult.networkPath.join(' -> ')}
            </div>
          </div>
        </div>
      </section>

      {/* Interactive layered diagram + sticky detail panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 space-y-3">
          {LAYERS.map((layer) => {
            const nodes = ARCHITECTURE_SERVICES.filter((s) => s.layer === layer.id);
            return (
              <section key={layer.id} className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
                  <h2 className="text-xs font-semibold text-slate-900">{layer.label}</h2>
                  <span className="text-[11px] text-slate-500">{layer.subtitle}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {nodes.map((node) => {
                    const isSelected = node.id === selected.id;
                    const matchesZone = zoneFilter === 'all' || node.networks.includes(zoneFilter);
                    const isSimTarget = simResult.targetService === node.id || (simResult.targetService === 'mcp-runner' && node.id === 'mcp-runner');
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => setSelectedId(node.id)}
                        className={`text-left p-2.5 rounded-md border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                          isSelected
                            ? 'border-blue-600 bg-blue-50/60'
                            : isSimTarget
                              ? simResult.allowed
                                ? 'border-emerald-400 bg-emerald-50/40'
                                : 'border-red-300 bg-red-50/30'
                              : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50 hover:border-slate-300'
                        } ${matchesZone ? 'opacity-100' : 'opacity-35'}`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold text-slate-900 truncate">{node.name}</span>
                          {isSimTarget && (
                            <span className={`font-mono text-[9px] font-semibold ${simResult.allowed ? 'text-emerald-700' : 'text-red-700'}`}>
                              SIM
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">{node.role}</div>
                        <div className="font-mono text-[10px] text-slate-500 mt-1.5 truncate tabular-nums">
                          {node.ports}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>

        {/* Sticky detail panel */}
        <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-4 space-y-4 xl:sticky xl:top-16">
          <div>
            <div className="text-[11px] font-medium text-slate-500">Vybraná komponenta</div>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5">{selected.name}</h2>
            <p className="text-xs text-slate-600 mt-0.5">{selected.role}</p>
          </div>

          <p className="text-xs text-slate-700 leading-relaxed border-t border-slate-100 pt-3">
            {selected.summary}
          </p>

          <dl className="space-y-2.5 text-xs border-t border-slate-100 pt-3">
            <div>
              <dt className="text-slate-500 text-[11px]">Image / build cesta</dt>
              <dd className="font-mono text-slate-900 mt-0.5 break-all">{selected.imageOrBuild}</dd>
            </div>
            <div>
              <dt className="text-slate-500 text-[11px]">Porty</dt>
              <dd className="font-mono text-slate-900 mt-0.5 tabular-nums">{selected.ports}</dd>
            </div>
            <div>
              <dt className="text-slate-500 text-[11px]">Síťové zóny</dt>
              <dd className="font-mono text-slate-900 mt-0.5">{selected.networks.join(' · ')}</dd>
            </div>
            <div>
              <dt className="text-slate-500 text-[11px] inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                Bezpečnostní opatření
              </dt>
              <dd className="text-slate-800 mt-0.5 leading-relaxed">{selected.hardening}</dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => onOpenFile(selected.defaultFilePath)}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
          >
            Otevřít {selected.defaultFilePath.split('/').pop()}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </aside>
      </div>

      {/* Networks overview */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {NETWORK_INFO.map((net) => (
          <div key={net.zone} className="bg-white border border-slate-200 rounded-lg p-3 space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono font-semibold text-slate-900">{net.zone}</span>
              <span className="text-slate-500">{net.exposure}</span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">{net.purpose}</p>
          </div>
        ))}
      </section>

      {/* CEL RBAC matrix */}
      <section className="space-y-2.5">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900">
            Per-tool CEL autorizační pravidla (AgentGateway)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Vynucováno kryptograficky nad RS256 JWKS tokeny přímo v souboru{' '}
            <code className="font-mono text-[11px] text-slate-800">config/agentgateway/config.yaml</code>.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2 px-3 whitespace-nowrap">Skupina</th>
                  <th className="py-2 px-3 whitespace-nowrap">Nástroje</th>
                  <th className="py-2 px-3">CEL výraz</th>
                  <th className="py-2 px-3">Poznámka</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {CEL_RULES.map((rule) => (
                  <tr key={rule.scopeGroup} className="hover:bg-slate-50 align-top">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{rule.scopeGroup}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">{rule.tools}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-800 break-all max-w-md">{rule.expression}</td>
                    <td className="py-2.5 px-3 text-slate-600 min-w-[200px]">{rule.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
