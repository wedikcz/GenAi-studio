export type FileCategory =
  | 'infra'
  | 'agent-core'
  | 'mcp-runner'
  | 'mcp-osint'
  | 'mcp-memory'
  | 'web3-broker'
  | 'edge-tests';

export interface ProjectFile {
  path: string;
  category: FileCategory;
  language: 'python' | 'yaml' | 'json' | 'dockerfile' | 'bash' | 'sql' | 'html' | 'makefile' | 'toml' | 'markdown' | 'env' | 'caddyfile' | 'typescript' | 'text';
  description: string;
  executable?: boolean;
  content: string;
}

export interface CategoryMeta {
  id: FileCategory | 'all';
  label: string;
  shortLabel: string;
}

export type NetworkZone = 'net_edge' | 'net_core' | 'net_vault' | 'net_egress';

export interface ArchitectureService {
  id: string;
  name: string;
  role: string;
  imageOrBuild: string;
  ports: string;
  networks: NetworkZone[];
  hardening: string;
  category: FileCategory | 'infra';
  defaultFilePath: string;
  summary: string;
  layer: 'edge' | 'gateway' | 'core' | 'mcp' | 'data';
}

export interface FreeTierOption {
  id: string;
  name: string;
  type: 'host' | 'inference';
  limits: string;
  apiKeyRequired: string;
  trainsOnData: string;
  bestUse: string;
  notes: string;
}

export interface CelRule {
  scopeGroup: string;
  tools: string;
  expression: string;
  note: string;
}
