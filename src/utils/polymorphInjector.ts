// Polymorph Hookcoded Multi-Inject Engine for all 21 SuperAgents
// Automatically injects validated open-source superpowers (WebGPU tensor primitives,
// P2P MCP Mesh connectors, Pareto evolution, 3D Vision Bridge, WebCodecs MP4 pipeline,
// and user-created adaptive SuperSkills) with static security audit and SHA-256 fingerprints.

import { NEXUS_X_16_AGENTS } from './nexusXEngine';
import { BUILTIN_AGENTS, type SuperAgentDef } from './superAgentEngine';
import {
  BUILTIN_SUPERPOWERS,
  validateSuperPowerCode,
  type SuperPowerDef,
  type SuperPowerValidationResult,
} from './superPowerEngine';

export interface PolymorphInjectionEntry {
  superPowerId: string;
  title: string;
  sha256: string;
  status: 'injected' | 'already_present' | 'warning' | 'blocked';
  validation: SuperPowerValidationResult;
  message: string;
}

export interface PolymorphInjectionResult {
  agentId: string;
  agentName: string;
  role: string;
  injectedSkills: string[];
  entries: PolymorphInjectionEntry[];
  validationStatus: 'success' | 'warning' | 'error';
  log: string;
}

export interface PolymorphBatchReport {
  results: PolymorphInjectionResult[];
  totalAgents: number;
  totalInjected: number;
  totalBlocked: number;
  totalWarnings: number;
  superPowerCount: number;
  timestamp: string;
  reportHash: string;
}

export function polymorphMultiInjectAllAgents(
  options?: {
    agents?: SuperAgentDef[];
    superPowers?: SuperPowerDef[];
    includeDisabled?: boolean;
  }
): PolymorphBatchReport {
  const allBaseAgents: SuperAgentDef[] = options?.agents?.length
    ? options.agents
    : [...BUILTIN_AGENTS, ...NEXUS_X_16_AGENTS];
  const powerSource = options?.superPowers?.length ? options.superPowers : BUILTIN_SUPERPOWERS;
  const activePowers = options?.includeDisabled
    ? powerSource
    : powerSource.filter((sp) => sp.enabled);

  // Pre-validate every SuperPower once so hashes and security checks are consistent across all agents
  const validatedPowers = activePowers.map((sp) => ({
    sp,
    validation: validateSuperPowerCode(sp),
  }));

  const results: PolymorphInjectionResult[] = [];
  let totalInjected = 0;
  let totalBlocked = 0;
  let totalWarnings = 0;

  for (const agent of allBaseAgents) {
    const newSkills: string[] = [...agent.skills];
    let status: 'success' | 'warning' | 'error' = 'success';
    const entries: PolymorphInjectionEntry[] = [];
    const logs: string[] = [];

    for (const { sp, validation } of validatedPowers) {
      if (!validation.syntaxValid || validation.securityStatus === 'blocked') {
        status = 'error';
        totalBlocked++;
        const reason =
          validation.error ||
          validation.findings.find((f) => f.severity === 'blocked')?.message ||
          'Blocked by static security audit';
        entries.push({
          superPowerId: sp.id,
          title: sp.title,
          sha256: validation.sha256,
          status: 'blocked',
          validation,
          message: `Přeskočeno (${reason})`,
        });
        logs.push(`[Polymorph] Blocked ${sp.id} for ${agent.name}: ${reason}`);
        continue;
      }

      const hasWarning = validation.securityStatus === 'warning';
      if (hasWarning) {
        if (status === 'success') status = 'warning';
        totalWarnings++;
      }

      if (!newSkills.includes(sp.id)) {
        newSkills.push(sp.id);
        totalInjected++;
        entries.push({
          superPowerId: sp.id,
          title: sp.title,
          sha256: validation.sha256,
          status: hasWarning ? 'warning' : 'injected',
          validation,
          message: hasWarning
            ? `Injektováno s varováním (${validation.findings[0]?.message ?? 'check'})`
            : `Injektováno a ověřeno (SHA ${validation.sha256.slice(0, 8)})`,
        });
        logs.push(`[Polymorph] Injected ${sp.id} into ${agent.name}`);
      } else {
        entries.push({
          superPowerId: sp.id,
          title: sp.title,
          sha256: validation.sha256,
          status: 'already_present',
          validation,
          message: 'Již aktivní na agentovi',
        });
        logs.push(`[Polymorph] Verified ${sp.id} on ${agent.name}`);
      }
    }

    results.push({
      agentId: agent.id,
      agentName: agent.name,
      role: agent.role,
      injectedSkills: newSkills,
      entries,
      validationStatus: status,
      log: logs.join(' | '),
    });
  }

  const fingerprintSeed = validatedPowers
    .map((p) => `${p.sp.id}:${p.validation.sha256}`)
    .join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < fingerprintSeed.length; i++) {
    h ^= fingerprintSeed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const reportHash = (h >>> 0).toString(16).padStart(8, '0');

  return {
    results,
    totalAgents: allBaseAgents.length,
    totalInjected,
    totalBlocked,
    totalWarnings,
    superPowerCount: validatedPowers.length,
    timestamp: new Date().toISOString(),
    reportHash,
  };
}
