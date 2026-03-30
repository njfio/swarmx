import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Skill } from '../api/client';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { getErrorMessage } from '../utils/errors';

// --- Constants ---

const TRIGGER_TYPES = [
  'code_changed',
  'new_file_created',
  'test_failure',
  'dependency_added',
  'api_changed',
  'schema_changed',
  'security_finding',
  'pr_ready',
] as const;

type TriggerType = (typeof TRIGGER_TYPES)[number];

/** Map known skill names to their mandatory trigger types. */
const SKILL_TRIGGERS: Record<string, TriggerType[]> = {
  'code-change-verification': ['code_changed'],
  'changeset-validation': ['pr_ready'],
  'implementation-strategy': ['api_changed'],
  'integration-test-runner': ['test_failure'],
  'pr-draft-summary': ['pr_ready'],
  'release-review': ['pr_ready'],
  'docs-sync': ['code_changed'],
  'test-coverage-improver': ['test_failure'],
  'dependency-audit': ['dependency_added'],
  'external-api-knowledge': ['api_changed'],
};

const TRIGGER_COLORS: Record<TriggerType, string> = {
  code_changed: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  new_file_created: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  test_failure: 'bg-red-500/15 text-red-400 border-red-500/30',
  dependency_added: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  api_changed: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
  schema_changed: 'bg-pink-500/15 text-pink-400 border-pink-500/30',
  security_finding: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  pr_ready: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
};

const TRIGGER_LABELS: Record<TriggerType, string> = {
  code_changed: 'Code Changed',
  new_file_created: 'New File',
  test_failure: 'Test Failure',
  dependency_added: 'Dep Added',
  api_changed: 'API Changed',
  schema_changed: 'Schema Changed',
  security_finding: 'Security',
  pr_ready: 'PR Ready',
};

/** Agent pool classification — mirrors the tier definitions in agents.md. */
const AGENT_POOL: Record<string, string> = {
  conductor: 'orchestration',
  merger: 'delivery',
  resolver: 'delivery',
  spec: 'planning',
  architect: 'planning',
  planner: 'planning',
  frontend: 'execution',
  backend: 'execution',
  data: 'execution',
  api: 'execution',
  infra: 'execution',
  integrator: 'execution',
  tester: 'assurance',
  reviewer: 'assurance',
  security: 'assurance',
  perf: 'assurance',
  docs: 'assurance',
  refactor: 'specialist',
  debug: 'specialist',
  migrate: 'specialist',
  a11y: 'specialist',
  i18n: 'specialist',
};

const POOL_COLORS: Record<string, { border: string; bg: string; text: string; badge: string }> = {
  orchestration: {
    border: 'border-amber-500/30',
    bg: 'bg-amber-500/5',
    text: 'text-amber-400',
    badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  },
  planning: {
    border: 'border-blue-500/30',
    bg: 'bg-blue-500/5',
    text: 'text-blue-400',
    badge: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  },
  execution: {
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/5',
    text: 'text-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  specialist: {
    border: 'border-purple-500/30',
    bg: 'bg-purple-500/5',
    text: 'text-purple-400',
    badge: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
  },
  assurance: {
    border: 'border-cyan-500/30',
    bg: 'bg-cyan-500/5',
    text: 'text-cyan-400',
    badge: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
  },
  delivery: {
    border: 'border-orange-500/30',
    bg: 'bg-orange-500/5',
    text: 'text-orange-400',
    badge: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
  },
};

const DEFAULT_POOL = {
  border: 'border-zinc-500/30',
  bg: 'bg-zinc-500/5',
  text: 'text-zinc-400',
  badge: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
};

// --- Helpers ---

function getPool(owner: string): string {
  return AGENT_POOL[owner] ?? 'unknown';
}

function getPoolColors(owner: string) {
  return POOL_COLORS[getPool(owner)] ?? DEFAULT_POOL;
}

function getTriggers(skillName: string): TriggerType[] {
  return SKILL_TRIGGERS[skillName] ?? [];
}

/** Return a human-readable invocation intensity label. */
function invocationIntensity(count: number): { label: string; color: string; width: string } {
  if (count === 0) return { label: 'Never invoked', color: 'bg-zinc-700', width: 'w-0' };
  if (count < 5) return { label: 'Low activity', color: 'bg-zinc-500', width: 'w-1/6' };
  if (count < 20) return { label: 'Moderate', color: 'bg-blue-500', width: 'w-2/6' };
  if (count < 50) return { label: 'Active', color: 'bg-emerald-500', width: 'w-3/6' };
  if (count < 100) return { label: 'High activity', color: 'bg-amber-500', width: 'w-4/6' };
  return { label: 'Very high', color: 'bg-orange-500', width: 'w-5/6' };
}

// --- Components ---

function SearchBar({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative">
      <svg
        className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
        />
      </svg>
      <input
        type="text"
        placeholder="Search skills by name or description..."
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full pl-10 pr-4 py-2 text-sm rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500 transition-colors"
      />
      {value && (
        <button
          onClick={() => onChange('')}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 text-sm"
        >
          &times;
        </button>
      )}
    </div>
  );
}

function TriggerBadge({ trigger }: { trigger: TriggerType }) {
  return (
    <span
      className={`inline-flex items-center text-xs px-1.5 py-0.5 rounded border ${TRIGGER_COLORS[trigger]}`}
    >
      {TRIGGER_LABELS[trigger]}
    </span>
  );
}

function SkillCard({ skill, maxInvocations }: { skill: Skill; maxInvocations: number }) {
  const pool = getPoolColors(skill.owner);
  const triggers = getTriggers(skill.name);
  const intensity = invocationIntensity(skill.invocation_count);
  const barPercent = maxInvocations > 0 ? (skill.invocation_count / maxInvocations) * 100 : 0;

  return (
    <div
      className={`p-4 rounded-lg border ${pool.border} ${pool.bg} transition-colors hover:brightness-110`}
    >
      {/* Header: name + version */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-zinc-100 truncate">{skill.name}</h3>
          <p className="text-xs text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
            {skill.description}
          </p>
        </div>
        <span className="flex-shrink-0 text-xs font-mono px-1.5 py-0.5 rounded bg-zinc-700/50 text-zinc-400 border border-zinc-600/50">
          v{skill.version}
        </span>
      </div>

      {/* Owner */}
      <div className="mt-3 flex items-center gap-2">
        <span className={`text-xs font-mono font-semibold ${pool.text}`}>@{skill.owner}</span>
        <span className="text-xs text-zinc-600">{getPool(skill.owner)}</span>
      </div>

      {/* Trigger badges */}
      {triggers.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {triggers.map((t) => (
            <TriggerBadge key={t} trigger={t} />
          ))}
        </div>
      )}

      {/* Invocation bar */}
      <div className="mt-3">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="text-zinc-500">{intensity.label}</span>
          <span className="font-mono text-zinc-300">
            {skill.invocation_count.toLocaleString()}
            <span className="text-zinc-600 ml-0.5">invocations</span>
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-zinc-700/50 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${intensity.color}`}
            style={{ width: `${Math.max(barPercent, skill.invocation_count > 0 ? 4 : 0)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-8 text-center">
      <div className="w-16 h-16 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center mb-4">
        <svg
          className="w-8 h-8 text-zinc-600"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"
          />
        </svg>
      </div>
      <h3 className="text-base font-semibold text-zinc-200 mb-2">No skills registered</h3>
      <p className="text-sm text-zinc-500 max-w-md leading-relaxed">
        Skills are reusable workflow packages that agents invoke automatically during task execution.
        They live in <code className="text-zinc-400 bg-zinc-800 px-1 rounded">.agents/skills/</code> and
        are triggered by events like code changes, test failures, or PR readiness.
      </p>
      <p className="text-sm text-zinc-600 mt-3 max-w-md leading-relaxed">
        Skills are registered when the daemon loads them from your project's skill directory.
        Each skill has a <code className="text-zinc-500 bg-zinc-800 px-1 rounded">SKILL.md</code> manifest
        that defines what it does and when it fires.
      </p>
    </div>
  );
}

function FilteredEmptyState({ query }: { query: string }) {
  return (
    <div className="py-12 text-center space-y-1">
      <PanelPlaceholder
        message={`No skills match "${query}"`}
        size="sm"
      />
      <PanelPlaceholder
        message="Try a different search term."
        size="xs"
      />
    </div>
  );
}

function SkillsLoadingShell() {
  return (
    <div className="p-4 space-y-4 animate-pulse" aria-label="Skills loading">
      <div className="h-6 w-24 bg-zinc-800 rounded" />
      <div className="h-10 bg-zinc-800 rounded-lg" />
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div key={i} className="h-40 bg-zinc-800 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

function GroupHeader({ pool, count }: { pool: string; count: number }) {
  const colors = POOL_COLORS[pool] ?? DEFAULT_POOL;
  return (
    <div className="flex items-center gap-2 mb-3 mt-6 first:mt-0">
      <h3 className={`text-xs font-semibold uppercase tracking-wider ${colors.text}`}>
        {pool}
      </h3>
      <span className="text-xs text-zinc-600">
        {count} skill{count !== 1 ? 's' : ''}
      </span>
      <div className="flex-1 border-t border-zinc-800" />
    </div>
  );
}

// --- Main view ---

export function SkillsView() {
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');

  const {
    data: skills,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['skills'],
    queryFn: api.listSkills,
    refetchInterval: 5000,
  });

  const query = searchQuery.toLowerCase().trim();

  const filtered = useMemo(() => {
    if (!skills) return [];
    if (!query) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        s.description.toLowerCase().includes(query) ||
        s.owner.toLowerCase().includes(query),
    );
  }, [skills, query]);

  const maxInvocations = useMemo(
    () => Math.max(1, ...filtered.map((s) => s.invocation_count)),
    [filtered],
  );

  const grouped = useMemo(() => {
    const groups: Record<string, Skill[]> = {};
    for (const skill of filtered) {
      const pool = getPool(skill.owner);
      if (!groups[pool]) groups[pool] = [];
      groups[pool].push(skill);
    }
    // Sort pools by the canonical tier order
    const poolOrder = ['orchestration', 'planning', 'execution', 'specialist', 'assurance', 'delivery'];
    const sorted: [string, Skill[]][] = [];
    for (const pool of poolOrder) {
      if (groups[pool]) sorted.push([pool, groups[pool]]);
    }
    // Append any remaining unknown pools
    for (const [pool, items] of Object.entries(groups)) {
      if (!poolOrder.includes(pool)) sorted.push([pool, items]);
    }
    return sorted;
  }, [filtered]);

  const totalCount = skills?.length ?? 0;
  const filteredCount = filtered.length;

  // Loading state
  if (isLoading) {
    return <SkillsLoadingShell />;
  }

  if (error) {
    return (
      <div className="p-4 space-y-4">
        <h2 className="text-lg font-semibold text-zinc-100">Skills</h2>
        <StatusNotice
          tone="error"
          message={`Failed to load skills: ${getErrorMessage(error, 'Unknown error')}`}
          size="sm"
        />
      </div>
    );
  }

  // No skills registered at all
  if (!skills || skills.length === 0) {
    return (
      <div className="p-4">
        <h2 className="text-lg font-semibold text-zinc-100 mb-4">Skills</h2>
        <EmptyState />
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold text-zinc-100">Skills</h2>
          <span className="text-xs text-zinc-500 tabular-nums">
            {query ? `${filteredCount} of ${totalCount}` : totalCount} registered
          </span>
        </div>

        {/* View toggle */}
        <div className="flex items-center bg-zinc-800 rounded-lg border border-zinc-700 p-0.5">
          <button
            onClick={() => setViewMode('grouped')}
            className={`px-3 py-1 text-xs rounded-md transition-colors ${
              viewMode === 'grouped'
                ? 'bg-zinc-700 text-zinc-200'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Grouped
          </button>
          <button
            onClick={() => setViewMode('flat')}
            className={`px-3 py-1 text-xs rounded-md transition-colors ${
              viewMode === 'flat'
                ? 'bg-zinc-700 text-zinc-200'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Flat
          </button>
        </div>
      </div>

      {/* Search bar */}
      <SearchBar value={searchQuery} onChange={setSearchQuery} />

      {/* No results for filter */}
      {filtered.length === 0 && query && <FilteredEmptyState query={searchQuery} />}

      {/* Grouped view */}
      {filtered.length > 0 && viewMode === 'grouped' && (
        <div>
          {grouped.map(([pool, poolSkills]) => (
            <div key={pool}>
              <GroupHeader pool={pool} count={poolSkills.length} />
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {poolSkills.map((skill) => (
                  <SkillCard key={skill.id} skill={skill} maxInvocations={maxInvocations} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Flat view */}
      {filtered.length > 0 && viewMode === 'flat' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((skill) => (
            <SkillCard key={skill.id} skill={skill} maxInvocations={maxInvocations} />
          ))}
        </div>
      )}
    </div>
  );
}
