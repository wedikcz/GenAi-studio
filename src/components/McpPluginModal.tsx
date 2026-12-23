import { Check, Copy, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { generateMcpPluginCode, type McpTemplateType } from '../utils/workbench';

interface McpPluginModalProps {
  existingPaths: string[];
  onClose: () => void;
  onCreatePlugin: (plugin: { path: string; content: string; description: string }) => void;
}

export function McpPluginModal({ existingPaths, onClose, onCreatePlugin }: McpPluginModalProps) {
  const [pluginName, setPluginName] = useState('dmarc-audit');
  const [toolName, setToolName] = useState('check_dmarc_record');
  const [description, setDescription] = useState('Pasivní kontrola DMARC a TXT záznamů domény.');
  const [template, setTemplate] = useState<McpTemplateType>('dns-check');
  const [port, setPort] = useState(8101);
  const [paramName, setParamName] = useState('domain');
  const [paramType, setParamType] = useState<'str' | 'int' | 'bool'>('str');
  const [endpointUrl, setEndpointUrl] = useState('https://api.example.org/lookup');
  const [copiedHint, setCopiedHint] = useState(false);

  const generated = useMemo(
    () =>
      generateMcpPluginCode({
        pluginName,
        toolName,
        description,
        template,
        port,
        paramName,
        paramType,
        endpointUrl,
      }),
    [pluginName, toolName, description, template, port, paramName, paramType, endpointUrl]
  );

  const alreadyExists = existingPaths.includes(generated.path);

  const handleCopyHint = async () => {
    try {
      await navigator.clipboard.writeText(generated.gatewayHint);
      setCopiedHint(true);
      window.setTimeout(() => setCopiedHint(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreatePlugin({
      path: generated.path,
      content: generated.content,
      description: generated.description,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcp-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h2 id="mcp-modal-title" className="text-sm font-semibold text-slate-900">
              Generátor vlastního MCP pluginu (mcp-runner)
            </h2>
            <p className="text-[11px] text-slate-500">
              Vytvoří soubor <code className="font-mono text-slate-800">{generated.path}</code> připravený pro přidání do ZIP archivu.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít generátor pluginu"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-200/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 overflow-y-auto flex-1">
          {/* Left config */}
          <div className="lg:col-span-5 p-4 space-y-3 border-b lg:border-b-0 lg:border-r border-slate-200">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="plugin-name" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Název souboru
                </label>
                <input
                  id="plugin-name"
                  type="text"
                  value={pluginName}
                  onChange={(e) => setPluginName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="plugin-port" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Port (8100–8199)
                </label>
                <input
                  id="plugin-port"
                  type="number"
                  min={8100}
                  max={8199}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value) || 8101)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="plugin-tool" className="block text-[11px] font-medium text-slate-700 mb-1">
                Název MCP funkce
              </label>
              <input
                id="plugin-tool"
                type="text"
                value={toolName}
                onChange={(e) => setToolName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="plugin-desc" className="block text-[11px] font-medium text-slate-700 mb-1">
                Popis nástroje
              </label>
              <input
                id="plugin-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="plugin-template" className="block text-[11px] font-medium text-slate-700 mb-1">
                Šablona logiky
              </label>
              <select
                id="plugin-template"
                value={template}
                onChange={(e) => setTemplate(e.target.value as McpTemplateType)}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="dns-check">Pasivní DNS / TXT / MX kontrola</option>
                <option value="http-json">HTTP GET klient s SSRF ochranou</option>
                <option value="data-transform">Zpracování a transformace dat</option>
                <option value="blank">Prázdný @mcp.tool() základ</option>
              </select>
            </div>

            {template === 'http-json' && (
              <div>
                <label htmlFor="plugin-url" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Cílové HTTPS API URL
                </label>
                <input
                  id="plugin-url"
                  type="url"
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="plugin-param" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Vstupní parametr
                </label>
                <input
                  id="plugin-param"
                  type="text"
                  value={paramName}
                  onChange={(e) => setParamName(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="plugin-type" className="block text-[11px] font-medium text-slate-700 mb-1">
                  Datový typ
                </label>
                <select
                  id="plugin-type"
                  value={paramType}
                  onChange={(e) => setParamType(e.target.value as 'str' | 'int' | 'bool')}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="str">str</option>
                  <option value="int">int</option>
                  <option value="bool">bool</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-600">Registrace do AgentGateway</span>
                <button
                  type="button"
                  onClick={handleCopyHint}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900"
                >
                  {copiedHint ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedHint ? 'Zkopírováno' : 'Kopírovat YAML'}
                </button>
              </div>
              <pre className="p-2.5 bg-slate-950 text-slate-200 font-mono text-[10px] leading-4 rounded-md overflow-x-auto">
                <code>{generated.gatewayHint}</code>
              </pre>
            </div>
          </div>

          {/* Right live preview */}
          <div className="lg:col-span-7 flex flex-col bg-slate-950 text-slate-100 min-h-[280px]">
            <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span>{generated.path}</span>
              <span>streamable-http · :{port}</span>
            </div>
            <pre className="p-3.5 font-mono text-[11px] leading-5 overflow-auto workbench-scroll flex-1">
              <code>{generated.content}</code>
            </pre>
          </div>
        </form>

        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            {alreadyExists
              ? 'Soubor s tímto názvem již existuje — potvrzením jej přepíšete.'
              : 'Plugin bude uložen do plugins/ a automaticky zařazen do ZIP archivu.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
            >
              Zrušit
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md"
            >
              <Plus className="w-3.5 h-3.5" />
              {alreadyExists ? 'Aktualizovat plugin' : 'Přidat do projektu'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
