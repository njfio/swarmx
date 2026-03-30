import { useState, useMemo } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import { dashboardPollIntervals } from '../hooks/dashboardQueryConfig';
import { useDashboardInvalidation } from '../hooks/useDashboardInvalidation';
import { useEvolutions } from '../hooks/useDashboardData';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import type { Evolution } from '../api/client';

// --- Status badge colors ---
const STATUS_STYLES: Record<string, { bg: string; text: string; border: string; label: string }> = {
  proposed:    { bg: 'bg-amber-500/10',   text: 'text-amber-400',   border: 'border-amber-500/30', label: 'Proposed' },
  testing:     { bg: 'bg-blue-500/10',    text: 'text-blue-400',    border: 'border-blue-500/30',  label: 'Testing' },
  applied:     { bg: 'bg-emerald-500/10', text: 'text-emerald-400', border: 'border-emerald-500/30', label: 'Applied' },
  rejected:    { bg: 'bg-red-500/10',     text: 'text-red-400',     border: 'border-red-500/30',   label: 'Rejected' },
  rolled_back: { bg: 'bg-zinc-500/10',    text: 'text-zinc-400',    border: 'border-zinc-500/30',  label: 'Rolled Back' },
};

// --- Safety tier config ---
const TIER_CONFIG: Record<string, { icon: string; color: string; label: string; description: string }> = {
  AutoApply:       { icon: '\u26A1', color: 'text-emerald-400', label: 'Auto-Apply',       description: 'Prompt tweaks, applied automatically' },
  ProposeTest:     { icon: '\u2697\uFE0F',  color: 'text-blue-400',    label: 'Propose & Test',  description: 'New tools/workflows, tested then applied' },
  ArbiterApproval: { icon: '\uD83D\uDD12', color: 'text-red-400',     label: 'Arbiter Approval', description: 'Spec changes, requires human approval' },
};

// --- Kind labels ---
const KIND_LABELS: Record<string, { label: string; icon: string }> = {
  SkillEdit:    { label: 'Skill Edit',    icon: '\uD83D\uDEE0' },
  ScaffoldEdit: { label: 'Scaffold Edit', icon: '\uD83C\uDFD7' },
};

// --- Filter tabs ---
type StatusFilter = 'all' | 'proposed' | 'testing' | 'applied' | 'rejected' | 'rolled_back';

const FILTER_TABS: { key: StatusFilter; label: string }[] = [
  { key: 'all',         label: 'All' },
  { key: 'proposed',    label: 'Proposed' },
  { key: 'testing',     label: 'Testing' },
  { key: 'applied',     label: 'Applied' },
  { key: 'rejected',    label: 'Rejected' },
  { key: 'rolled_back', label: 'Rolled Back' },
];

// --- Helpers ---
function formatTimestamp(ts: string | null): string {
  if (!ts) return '\u2014';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
    ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function relativeTime(ts: string): string {
  const now = Date.now();
  const then = new Date(ts).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function ScoreBar({ pre, post }: { pre: number; post: number | null }) {
  const delta = post != null ? post - pre : null;
  const maxScore = Math.max(pre, post ?? 0, 1);
  const preWidth = Math.min((pre / maxScore) * 100, 100);
  const postWidth = post != null ? Math.min((post / maxScore) * 100, 100) : 0;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-zinc-500 w-8">Pre</span>
        <div className="flex-1 h-2 bg-zinc-700/50 rounded-full overflow-hidden">
          <div
            className="h-full bg-zinc-500 rounded-full transition-all"
            style={{ width: `${preWidth}%` }}
          />
        </div>
        <span className="text-zinc-400 font-mono w-10 text-right">{pre.toFixed(2)}</span>
      </div>
      <div className="flex items-center gap-2 text-xs">
        <span className="text-zinc-500 w-8">Post</span>
        <div className="flex-1 h-2 bg-zinc-700/50 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              delta != null && delta > 0
                ? 'bg-emerald-500'
                : delta != null && delta < 0
                  ? 'bg-red-500'
                  : 'bg-zinc-600'
            }`}
            style={{ width: post != null ? `${postWidth}%` : '0%' }}
          />
        </div>
        <span className="text-zinc-400 font-mono w-10 text-right">
          {post != null ? post.toFixed(2) : '\u2014'}
        </span>
      </div>
      {delta != null && (
        <div className="text-right">
          <span
            className={`text-xs font-semibold font-mono ${
              delta > 0 ? 'text-emerald-400' : delta < 0 ? 'text-red-400' : 'text-zinc-500'
            }`}
          >
            {delta > 0 ? '+' : ''}{delta.toFixed(2)} ({delta !== 0 ? ((delta / pre) * 100).toFixed(1) : '0.0'}%)
          </span>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.proposed;
  return (
    <span className={`inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-full border ${style.bg} ${style.text} ${style.border}`}>
      {style.label}
    </span>
  );
}

function TierIndicator({ tier }: { tier: string }) {
  const config = TIER_CONFIG[tier] ?? { icon: '?', color: 'text-zinc-400', label: tier, description: '' };
  return (
    <span className="group relative inline-flex items-center gap-1">
      <span className={`text-sm ${config.color}`}>{config.icon}</span>
      <span className={`text-xs ${config.color}`}>{config.label}</span>
      <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1 text-xs bg-zinc-900 border border-zinc-700 rounded shadow-lg text-zinc-300 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10">
        {config.description}
      </span>
    </span>
  );
}

function KindBadge({ kind }: { kind: string }) {
  const config = KIND_LABELS[kind] ?? { label: kind, icon: '\uD83D\uDD27' };
  return (
    <span className="inline-flex items-center gap-1 text-xs text-zinc-400 bg-zinc-800 px-1.5 py-0.5 rounded">
      <span>{config.icon}</span>
      <span>{config.label}</span>
    </span>
  );
}

function DisabledButton({ label }: { label: string }) {
  return (
    <span className="group relative">
      <button
        disabled
        className="px-2.5 py-1 text-xs rounded bg-zinc-700/50 text-zinc-500 cursor-not-allowed"
      >
        {label}
      </button>
      <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 px-2 py-1 text-xs bg-zinc-900 border border-zinc-700 rounded shadow-lg text-zinc-400 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10">
        Coming soon
      </span>
    </span>
  );
}

// --- Main component ---

export function EvolutionView() {
  const { invalidateEvolutions } = useDashboardInvalidation();
  const [activeFilter, setActiveFilter] = useState<StatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: evolutions, isLoading } = useEvolutions({ refetchInterval: dashboardPollIntervals.detail });

  const approveMutation = useMutation({
    mutationFn: (id: string) => api.approveEvolution(id),
    onSuccess: () => {
      void invalidateEvolutions();
    },
  });

  // Counts per status
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0, proposed: 0, testing: 0, applied: 0, rejected: 0, rolled_back: 0 };
    for (const evo of evolutions ?? []) {
      c.all++;
      c[evo.status] = (c[evo.status] ?? 0) + 1;
    }
    return c;
  }, [evolutions]);

  // Filtered list
  const filtered = useMemo(() => {
    if (!evolutions) return [];
    if (activeFilter === 'all') return evolutions;
    return evolutions.filter((e) => e.status === activeFilter);
  }, [evolutions, activeFilter]);

  // Sort: proposed first, then by created_at descending
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      // proposed items float to top
      if (a.status === 'proposed' && b.status !== 'proposed') return -1;
      if (b.status === 'proposed' && a.status !== 'proposed') return 1;
      // then by created_at descending
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [filtered]);

  return (
    <div className="p-4 overflow-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold text-zinc-100">Evolutions</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Self-improvement proposals from the swarm
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Auto-refreshing
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1 mb-4 overflow-x-auto pb-1">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveFilter(tab.key)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
              activeFilter === tab.key
                ? 'bg-zinc-700 text-zinc-100'
                : 'bg-zinc-800/50 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            <span>{tab.label}</span>
            <span className={`font-mono px-1 py-0.5 rounded text-[10px] leading-none ${
              activeFilter === tab.key
                ? 'bg-zinc-600 text-zinc-200'
                : 'bg-zinc-800 text-zinc-600'
            }`}>
              {counts[tab.key] ?? 0}
            </span>
          </button>
        ))}
      </div>

      {/* Loading */}
      {isLoading && (
        <PanelPlaceholder
          message="Loading evolutions..."
          centered
          animated
          className="py-12"
        />
      )}

      {/* Empty state */}
      {!isLoading && (evolutions?.length === 0) && (
        <div className="py-16 text-center">
          <div className="text-3xl mb-3">{'\uD83E\uDDEC'}</div>
          <h3 className="text-sm font-medium text-zinc-300 mb-2">No evolutions yet</h3>
          <p className="text-xs text-zinc-500 max-w-sm mx-auto leading-relaxed">
            The swarm evolves itself over time. As agents complete tasks, they reflect on what worked
            and what didn't. The evolution system proposes improvements to skills and scaffolds
            based on these patterns. Evolutions will appear here as they are generated.
          </p>
          <div className="mt-4 flex justify-center gap-6 text-xs text-zinc-600">
            <span>{'\u26A1'} Auto-Apply: prompt tweaks</span>
            <span>{'\u2697\uFE0F'} Propose & Test: new workflows</span>
            <span>{'\uD83D\uDD12'} Arbiter: spec changes</span>
          </div>
        </div>
      )}

      {/* Filtered-empty state */}
      {!isLoading && evolutions && evolutions.length > 0 && sorted.length === 0 && (
        <PanelPlaceholder
          message={`No ${FILTER_TABS.find((t) => t.key === activeFilter)?.label.toLowerCase()} evolutions`}
          centered
          className="py-12"
        />
      )}

      {/* Evolution cards */}
      <div className="space-y-2">
        {sorted.map((evo) => (
          <EvolutionCard
            key={evo.id}
            evo={evo}
            isExpanded={expandedId === evo.id}
            onToggle={() => setExpandedId(expandedId === evo.id ? null : evo.id)}
            onApprove={() => approveMutation.mutate(evo.id)}
            isApproving={approveMutation.isPending && approveMutation.variables === evo.id}
          />
        ))}
      </div>
    </div>
  );
}

// --- Evolution Card ---

function EvolutionCard({
  evo,
  isExpanded,
  onToggle,
  onApprove,
  isApproving,
}: {
  evo: Evolution;
  isExpanded: boolean;
  onToggle: () => void;
  onApprove: () => void;
  isApproving: boolean;
}) {
  const needsApproval = evo.status === 'proposed' && evo.safety_tier === 'ArbiterApproval';
  const canApprove = evo.status === 'proposed';
  const canRollback = evo.status === 'applied';

  return (
    <div className={`rounded-lg border transition-colors ${
      isExpanded ? 'border-zinc-600 bg-zinc-800/80' : 'border-zinc-800 bg-zinc-800/40 hover:border-zinc-700'
    } ${needsApproval ? 'ring-1 ring-amber-500/20' : ''}`}>
      {/* Card header - clickable */}
      <button
        onClick={onToggle}
        className="w-full text-left p-3 focus:outline-none"
      >
        {/* Top row: status, tier, kind, timestamp */}
        <div className="flex items-center gap-2 flex-wrap">
          <StatusBadge status={evo.status} />
          <TierIndicator tier={evo.safety_tier} />
          <KindBadge kind={evo.kind} />
          <span className="flex-1" />
          <span className="text-xs text-zinc-600 font-mono" title={formatTimestamp(evo.created_at)}>
            {relativeTime(evo.created_at)}
          </span>
          <span className="text-xs text-zinc-600 select-none">
            {isExpanded ? '\u25B2' : '\u25BC'}
          </span>
        </div>

        {/* Target */}
        <div className="mt-2 flex items-center gap-2">
          <span className="text-xs text-zinc-500">Target:</span>
          <span className="text-sm font-mono text-zinc-200">{evo.target}</span>
        </div>

        {/* Reason (truncated) */}
        <p className={`mt-1 text-xs text-zinc-400 leading-relaxed ${isExpanded ? '' : 'line-clamp-2'}`}>
          {evo.reason}
        </p>

        {/* Score bar (compact) */}
        <div className="mt-2">
          <ScoreBar pre={evo.pre_score} post={evo.post_score} />
        </div>
      </button>

      {/* Expanded detail section */}
      {isExpanded && (
        <div className="border-t border-zinc-700/50 px-3 pb-3 pt-2 space-y-3">
          {/* Full details grid */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
            <div>
              <span className="text-zinc-500">ID</span>
              <div className="text-zinc-300 font-mono mt-0.5">{evo.id}</div>
            </div>
            <div>
              <span className="text-zinc-500">Kind</span>
              <div className="text-zinc-300 mt-0.5">{KIND_LABELS[evo.kind]?.label ?? evo.kind}</div>
            </div>
            <div>
              <span className="text-zinc-500">Created</span>
              <div className="text-zinc-300 mt-0.5">{formatTimestamp(evo.created_at)}</div>
            </div>
            <div>
              <span className="text-zinc-500">Applied</span>
              <div className="text-zinc-300 mt-0.5">{formatTimestamp(evo.applied_at)}</div>
            </div>
            <div>
              <span className="text-zinc-500">Safety Tier</span>
              <div className="mt-0.5"><TierIndicator tier={evo.safety_tier} /></div>
            </div>
            <div>
              <span className="text-zinc-500">Target</span>
              <div className="text-zinc-300 font-mono mt-0.5">{evo.target}</div>
            </div>
          </div>

          {/* Full reason */}
          <div>
            <div className="text-xs text-zinc-500 mb-1">Reason</div>
            <div className="text-xs text-zinc-300 leading-relaxed bg-zinc-900/50 rounded p-2 border border-zinc-700/50">
              {evo.reason}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 pt-1">
            {canApprove && (
              <button
                onClick={(e) => { e.stopPropagation(); onApprove(); }}
                disabled={isApproving}
                className="px-3 py-1.5 text-xs font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isApproving ? 'Approving...' : 'Approve'}
              </button>
            )}
            {canApprove && (
              <DisabledButton label="Reject" />
            )}
            {canRollback && (
              <DisabledButton label="Rollback" />
            )}
            {!canApprove && !canRollback && (
              <span className="text-xs text-zinc-600 italic">No actions available</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
