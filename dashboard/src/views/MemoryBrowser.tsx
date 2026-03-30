import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { BrowseEpisode, Agent } from '../api/client';
import {
  dashboardPollIntervals,
  dashboardQueryKeys,
  dashboardStaleTimes,
} from '../hooks/dashboardQueryConfig';
import { useAgents } from '../hooks/useDashboardData';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { getErrorMessage } from '../utils/errors';

// ── Pool colors (matches AgentView) ────────────────────────────────────
const POOL_COLORS: Record<string, string> = {
  orchestration: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  planning: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  execution: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  specialist: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
  assurance: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
  delivery: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
};

const OUTCOME_COLORS: Record<string, string> = {
  pass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
  fail: 'bg-red-500/15 text-red-400 border-red-500/40',
  unknown: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/40',
};

type ViewMode = 'cards' | 'timeline';

// ── Helpers ────────────────────────────────────────────────────────────

function outcomeLabel(outcome: string): 'pass' | 'fail' | 'unknown' {
  if (outcome.toLowerCase().includes('pass')) return 'pass';
  if (outcome.toLowerCase().includes('fail')) return 'fail';
  return 'unknown';
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

function formatTokens(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ── Summary Cards ──────────────────────────────────────────────────────

function SummaryCards({
  episodes,
  total,
  agentPool,
}: {
  episodes: BrowseEpisode[];
  total: number;
  agentPool: Map<string, string>;
}) {
  const stats = useMemo(() => {
    let passCount = 0;
    let failCount = 0;
    let totalTokens = 0;
    const agentCounts: Record<string, number> = {};

    for (const ep of episodes) {
      const oc = outcomeLabel(ep.outcome);
      if (oc === 'pass') passCount++;
      else if (oc === 'fail') failCount++;
      totalTokens += ep.tokens_used;
      agentCounts[ep.agent_id] = (agentCounts[ep.agent_id] || 0) + 1;
    }

    const topAgents = Object.entries(agentCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    return { passCount, failCount, totalTokens, topAgents };
  }, [episodes]);

  const passRate =
    stats.passCount + stats.failCount > 0
      ? Math.round(
          (stats.passCount / (stats.passCount + stats.failCount)) * 100,
        )
      : 0;
  const barWidth = stats.passCount + stats.failCount > 0 ? passRate : 0;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
      {/* Total episodes */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
        <div className="text-xs text-zinc-500 mb-1">Total Episodes</div>
        <div className="text-2xl font-semibold text-zinc-100">
          {total.toLocaleString()}
        </div>
        <div className="text-xs text-zinc-600 mt-1">
          {episodes.length} loaded
        </div>
      </div>

      {/* Pass/fail ratio */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
        <div className="text-xs text-zinc-500 mb-1">Pass / Fail</div>
        <div className="flex items-baseline gap-2">
          <span className="text-lg font-semibold text-emerald-400">
            {stats.passCount}
          </span>
          <span className="text-zinc-600">/</span>
          <span className="text-lg font-semibold text-red-400">
            {stats.failCount}
          </span>
          <span className="text-xs text-zinc-500 ml-auto">{passRate}%</span>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-400 transition-all duration-500"
            style={{ width: `${barWidth}%` }}
          />
        </div>
      </div>

      {/* Most active agents */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
        <div className="text-xs text-zinc-500 mb-1.5">Most Active Agents</div>
        {stats.topAgents.length === 0 ? (
          <div className="text-xs text-zinc-600">No data</div>
        ) : (
          <div className="space-y-1">
            {stats.topAgents.map(([agentId, count]) => {
              const pool = agentPool.get(agentId) || '';
              const poolCls =
                POOL_COLORS[pool] ||
                'bg-zinc-700/30 text-zinc-400 border-zinc-600/30';
              return (
                <div key={agentId} className="flex items-center gap-1.5">
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded border font-mono ${poolCls}`}
                  >
                    @{agentId}
                  </span>
                  <span className="text-xs text-zinc-500">{count}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Total tokens */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
        <div className="text-xs text-zinc-500 mb-1">Tokens Spent</div>
        <div className="text-2xl font-semibold text-zinc-100">
          {formatTokens(stats.totalTokens)}
        </div>
        <div className="text-xs text-zinc-600 mt-1">
          across loaded episodes
        </div>
      </div>
    </div>
  );
}

// ── Episode Card ───────────────────────────────────────────────────────

function EpisodeCard({
  ep,
  agentPool,
  isExpanded,
  onToggle,
}: {
  ep: BrowseEpisode;
  agentPool: Map<string, string>;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const outcome = outcomeLabel(ep.outcome);
  const outcomeCls = OUTCOME_COLORS[outcome];
  const pool = agentPool.get(ep.agent_id) || '';
  const poolCls =
    POOL_COLORS[pool] || 'bg-zinc-700/30 text-zinc-400 border-zinc-600/30';

  return (
    <div
      className={`rounded-lg border transition-colors ${
        isExpanded
          ? 'border-zinc-700 bg-zinc-900/60'
          : 'border-zinc-800 bg-zinc-900/30 hover:border-zinc-700/70'
      }`}
    >
      <button
        onClick={onToggle}
        className="w-full text-left p-3.5 focus:outline-none"
      >
        <div className="flex items-start gap-3">
          {/* Outcome badge */}
          <span
            className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded border shrink-0 mt-0.5 ${outcomeCls}`}
          >
            {outcome === 'pass' ? 'PASS' : outcome === 'fail' ? 'FAIL' : '---'}
          </span>

          {/* Main content */}
          <div className="flex-1 min-w-0">
            {/* Lesson = primary text */}
            <div className="text-sm text-zinc-200 leading-snug">
              {ep.generalizable_lesson || (
                <span className="text-zinc-500 italic">
                  No generalizable lesson recorded
                </span>
              )}
            </div>

            {/* Metadata row */}
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {/* Agent badge */}
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border font-mono ${poolCls}`}
              >
                @{ep.agent_id}
              </span>

              {/* Tool badges */}
              {ep.tools_used.slice(0, 4).map((tool, i) => (
                <span
                  key={i}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500 border border-zinc-700/50"
                >
                  {tool}
                </span>
              ))}
              {ep.tools_used.length > 4 && (
                <span className="text-[10px] text-zinc-600">
                  +{ep.tools_used.length - 4}
                </span>
              )}

              {/* Spacer */}
              <span className="flex-1" />

              {/* Subtle metrics */}
              <span
                className="text-[10px] text-zinc-600"
                title={`${ep.tokens_used.toLocaleString()} tokens`}
              >
                {formatTokens(ep.tokens_used)} tok
              </span>
              <span className="text-[10px] text-zinc-700">|</span>
              <span
                className="text-[10px] text-zinc-600"
                title={`${ep.duration_ms.toLocaleString()}ms`}
              >
                {formatDuration(ep.duration_ms)}
              </span>
              <span className="text-[10px] text-zinc-700">|</span>
              <span className="text-[10px] text-zinc-600">
                {relativeTime(ep.created_at)}
              </span>
              {ep.consolidated && (
                <>
                  <span className="text-[10px] text-zinc-700">|</span>
                  <span className="text-[10px] text-violet-500">
                    consolidated
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Expand indicator */}
          <span className="text-xs text-zinc-600 shrink-0 mt-1">
            {isExpanded ? '\u25B2' : '\u25BC'}
          </span>
        </div>
      </button>

      {/* Expanded detail */}
      {isExpanded && (
        <div className="border-t border-zinc-800 p-4 space-y-3">
          {/* IDs row */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
            <div>
              <span className="text-zinc-500">Task</span>{' '}
              <span className="text-zinc-400 font-mono">
                {ep.task_id.slice(0, 16)}
              </span>
            </div>
            <div>
              <span className="text-zinc-500">Project</span>{' '}
              <span className="text-zinc-400 font-mono">
                {ep.project_id.slice(0, 16)}
              </span>
            </div>
          </div>

          {/* What worked */}
          {ep.what_worked.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-emerald-400 mb-1">
                What worked
              </div>
              <ul className="space-y-0.5">
                {ep.what_worked.map((w, i) => (
                  <li
                    key={i}
                    className="text-xs text-zinc-400 pl-2.5 border-l-2 border-emerald-500/30"
                  >
                    {w}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* What failed */}
          {ep.what_failed.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-red-400 mb-1">
                What failed
              </div>
              <ul className="space-y-0.5">
                {ep.what_failed.map((f, i) => (
                  <li
                    key={i}
                    className="text-xs text-zinc-400 pl-2.5 border-l-2 border-red-500/30"
                  >
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Root cause */}
          {ep.root_cause && (
            <div>
              <div className="text-xs font-semibold text-amber-400 mb-1">
                Root cause
              </div>
              <div className="text-xs text-zinc-400">{ep.root_cause}</div>
            </div>
          )}

          {/* Strategy */}
          {ep.strategy_for_next && (
            <div>
              <div className="text-xs font-semibold text-blue-400 mb-1">
                Strategy for next time
              </div>
              <div className="text-xs text-zinc-400">
                {ep.strategy_for_next}
              </div>
            </div>
          )}

          {/* Skills invoked */}
          {ep.skills_invoked.length > 0 && (
            <div>
              <div className="text-xs text-zinc-500 mb-1">Skills invoked</div>
              <div className="flex flex-wrap gap-1.5">
                {ep.skills_invoked.map((skill, i) => (
                  <span
                    key={i}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-400 border border-violet-500/20"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* All tools (when more than shown in summary) */}
          {ep.tools_used.length > 4 && (
            <div>
              <div className="text-xs text-zinc-500 mb-1">All tools used</div>
              <div className="flex flex-wrap gap-1.5">
                {ep.tools_used.map((tool, i) => (
                  <span
                    key={i}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500 border border-zinc-700/50"
                  >
                    {tool}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Timeline View ──────────────────────────────────────────────────────

function TimelineView({
  episodes,
  agentPool,
  expanded,
  onToggle,
}: {
  episodes: BrowseEpisode[];
  agentPool: Map<string, string>;
  expanded: string | null;
  onToggle: (id: string) => void;
}) {
  // Group by date
  const grouped = useMemo(() => {
    const sorted = [...episodes].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    const groups: { date: string; items: BrowseEpisode[] }[] = [];
    let currentDate = '';
    for (const ep of sorted) {
      const d = new Date(ep.created_at).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      if (d !== currentDate) {
        currentDate = d;
        groups.push({ date: d, items: [] });
      }
      groups[groups.length - 1].items.push(ep);
    }
    return groups;
  }, [episodes]);

  return (
    <div className="relative">
      {grouped.map((group) => (
        <div key={group.date} className="mb-6">
          {/* Date header */}
          <div className="sticky top-0 z-10 bg-zinc-950/90 backdrop-blur-sm pb-2 mb-3">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              {group.date}
            </div>
          </div>

          {/* Timeline entries */}
          <div className="relative pl-6">
            {/* Vertical line */}
            <div className="absolute left-2 top-0 bottom-0 w-px bg-zinc-800" />

            <div className="space-y-3">
              {group.items.map((ep) => {
                const outcome = outcomeLabel(ep.outcome);
                return (
                  <div key={ep.id} className="relative">
                    {/* Dot on timeline */}
                    <div
                      className={`absolute -left-[17px] top-4 w-2.5 h-2.5 rounded-full border-2 ${
                        outcome === 'pass'
                          ? 'bg-emerald-500 border-emerald-400'
                          : outcome === 'fail'
                            ? 'bg-red-500 border-red-400'
                            : 'bg-zinc-500 border-zinc-400'
                      }`}
                    />

                    {/* Timestamp */}
                    <div className="text-[10px] text-zinc-600 mb-1">
                      {new Date(ep.created_at).toLocaleTimeString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>

                    {/* Card */}
                    <EpisodeCard
                      ep={ep}
                      agentPool={agentPool}
                      isExpanded={expanded === ep.id}
                      onToggle={() => onToggle(ep.id)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Empty State ────────────────────────────────────────────────────────

function EmptyState({ hasFilters }: { hasFilters: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-12 h-12 rounded-full bg-zinc-800 flex items-center justify-center mb-4">
        <svg
          className="w-6 h-6 text-zinc-600"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25"
          />
        </svg>
      </div>
      {hasFilters ? (
        <>
          <PanelPlaceholder
            message="No episodes match your filters"
            size="sm"
            className="mb-1"
          />
          <PanelPlaceholder
            message="Try broadening your search or removing some filters."
            size="xs"
            className="max-w-sm"
          />
        </>
      ) : (
        <>
          <PanelPlaceholder
            message="No memory episodes yet"
            size="sm"
            className="mb-1"
          />
          <div className="text-xs text-zinc-600 max-w-md leading-relaxed">
            Memory episodes are created when agents complete tasks. Each episode
            captures what worked, what failed, root causes, and generalizable
            lessons. Over time, similar episodes are consolidated into reusable
            patterns that help agents avoid past mistakes and replicate
            successes.
          </div>
        </>
      )}
    </div>
  );
}

function MemoryLoadingShell() {
  return (
    <div className="py-16" aria-label="Memory browser loading">
      <PanelPlaceholder
        message="Loading episodes..."
        centered
        animated
        size="sm"
        className="min-h-20"
      />
    </div>
  );
}

// ── Main Component ─────────────────────────────────────────────────────

export function MemoryBrowser({ taskId }: { taskId?: string | null }) {
  const [agentFilter, setAgentFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const pageSize = 20;

  // Debounce search input
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(0);
    }, 350);
    return () => clearTimeout(searchTimer.current);
  }, [searchQuery]);

  // Fetch agents for dropdown and pool coloring
  const { data: agents } = useAgents({ staleTime: dashboardStaleTimes.directory });

  const agentPool = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of agents || []) {
      m.set(a.agent_id, a.pool);
    }
    return m;
  }, [agents]);

  const isSearchMode = debouncedSearch.length > 0;

  // Browse query (used when not searching)
  const browseQuery = useQuery({
    queryKey: dashboardQueryKeys.memoryBrowse(agentFilter, projectFilter, outcomeFilter, page),
    queryFn: () =>
      api.browseMemory({
        agent_id: agentFilter || undefined,
        project_id: projectFilter || undefined,
        outcome: outcomeFilter || undefined,
        limit: pageSize,
        offset: page * pageSize,
      }),
    enabled: !isSearchMode,
    refetchInterval: dashboardPollIntervals.memory,
  });

  // Search query (used when searching)
  const searchQueryResult = useQuery({
    queryKey: dashboardQueryKeys.memorySearch(debouncedSearch),
    queryFn: () => api.searchMemory(debouncedSearch),
    enabled: isSearchMode,
    refetchInterval: dashboardPollIntervals.memory,
  });

  const activeQuery = isSearchMode ? searchQueryResult : browseQuery;
  const allEpisodes = activeQuery.data?.episodes || [];
  const episodes = taskId ? allEpisodes.filter((ep) => ep.task_id === taskId) : allEpisodes;
  const total = taskId ? episodes.length : (activeQuery.data?.total || 0);
  const isLoading = activeQuery.isLoading;
  const error = activeQuery.error;
  const totalPages = Math.ceil(total / pageSize);

  const hasFilters =
    !!agentFilter || !!projectFilter || !!outcomeFilter || isSearchMode;

  const handleToggle = useCallback(
    (id: string) => {
      setExpanded((prev) => (prev === id ? null : id));
    },
    [],
  );

  const resetFilters = useCallback(() => {
    setAgentFilter('');
    setProjectFilter('');
    setOutcomeFilter('');
    setSearchQuery('');
    setDebouncedSearch('');
    setPage(0);
  }, []);

  return (
    <div className="p-4 overflow-auto h-full">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-zinc-100">
          Memory Browser
          {taskId && <span className="text-xs text-zinc-500 font-normal ml-2">filtered by task</span>}
        </h2>
        <div className="flex items-center gap-2">
          {/* View mode toggle */}
          <div className="flex rounded-md border border-zinc-700 overflow-hidden">
            <button
              onClick={() => setViewMode('cards')}
              className={`px-2.5 py-1 text-xs transition-colors ${
                viewMode === 'cards'
                  ? 'bg-zinc-700 text-zinc-200'
                  : 'bg-zinc-800 text-zinc-500 hover:text-zinc-400'
              }`}
              title="Card view"
            >
              Cards
            </button>
            <button
              onClick={() => setViewMode('timeline')}
              className={`px-2.5 py-1 text-xs transition-colors ${
                viewMode === 'timeline'
                  ? 'bg-zinc-700 text-zinc-200'
                  : 'bg-zinc-800 text-zinc-500 hover:text-zinc-400'
              }`}
              title="Timeline view"
            >
              Timeline
            </button>
          </div>
          {/* Auto-refresh indicator */}
          <span
            className="text-[10px] text-zinc-600"
            title="Auto-refreshes every 15 seconds"
          >
            auto-refresh
          </span>
        </div>
      </div>

      {/* Search bar */}
      <div className="mb-4">
        <div className="relative">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
            />
          </svg>
          <input
            type="text"
            placeholder="Search lessons, reflections, root causes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 text-sm rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-500/30 transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                setDebouncedSearch('');
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          )}
        </div>
        {isSearchMode && (
          <div className="text-xs text-zinc-500 mt-1.5">
            Searching for &quot;{debouncedSearch}&quot;
            {!isLoading && ` \u2014 ${total} result${total !== 1 ? 's' : ''}`}
          </div>
        )}
      </div>

      {/* Filters row (hidden during search) */}
      {!isSearchMode && (
        <div className="flex flex-wrap items-center gap-3 mb-4">
          {/* Agent dropdown */}
          <select
            value={agentFilter}
            onChange={(e) => {
              setAgentFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-zinc-500"
          >
            <option value="">All agents</option>
            {(agents || []).map((a: Agent) => (
              <option key={a.agent_id} value={a.agent_id}>
                @{a.agent_id} ({a.pool})
              </option>
            ))}
          </select>

          {/* Project filter */}
          <input
            type="text"
            placeholder="Filter by project..."
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500"
          />

          {/* Outcome filter */}
          <select
            value={outcomeFilter}
            onChange={(e) => {
              setOutcomeFilter(e.target.value);
              setPage(0);
            }}
            className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-zinc-500"
          >
            <option value="">All outcomes</option>
            <option value="pass">Pass</option>
            <option value="fail">Fail</option>
          </select>

          {/* Clear filters */}
          {hasFilters && (
            <button
              onClick={resetFilters}
              className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              Clear filters
            </button>
          )}

          <span className="text-xs text-zinc-500 ml-auto">
            {total} episode{total !== 1 ? 's' : ''}
          </span>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <StatusNotice
            tone="error"
            message={`Failed to load memory episodes: ${getErrorMessage(error, 'Unknown error')}`}
            size="sm"
          />
        </div>
      )}

      {/* Summary cards */}
      {!isLoading && !error && episodes.length > 0 && (
        <SummaryCards episodes={episodes} total={total} agentPool={agentPool} />
      )}

      {/* Loading */}
      {isLoading && (
        <MemoryLoadingShell />
      )}

      {/* Empty state */}
      {!isLoading && !error && episodes.length === 0 && (
        <EmptyState hasFilters={hasFilters} />
      )}

      {/* Episodes */}
      {!isLoading && !error && episodes.length > 0 && (
        <>
          {viewMode === 'cards' ? (
            <div className="space-y-2">
              {episodes.map((ep: BrowseEpisode) => (
                <EpisodeCard
                  key={ep.id}
                  ep={ep}
                  agentPool={agentPool}
                  isExpanded={expanded === ep.id}
                  onToggle={() => handleToggle(ep.id)}
                />
              ))}
            </div>
          ) : (
            <TimelineView
              episodes={episodes}
              agentPool={agentPool}
              expanded={expanded}
              onToggle={handleToggle}
            />
          )}

          {/* Pagination (browse mode only) */}
          {!isSearchMode && totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 mt-5 pb-4">
              <button
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
                className="px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                Previous
              </button>
              <div className="flex items-center gap-1.5">
                {/* Show page numbers with ellipsis */}
                {Array.from({ length: totalPages }, (_, i) => i)
                  .filter((i) => {
                    // Show first, last, and pages near current
                    return (
                      i === 0 ||
                      i === totalPages - 1 ||
                      Math.abs(i - page) <= 1
                    );
                  })
                  .reduce<(number | 'ellipsis')[]>((acc, i) => {
                    if (
                      acc.length > 0 &&
                      typeof acc[acc.length - 1] === 'number' &&
                      i - (acc[acc.length - 1] as number) > 1
                    ) {
                      acc.push('ellipsis');
                    }
                    acc.push(i);
                    return acc;
                  }, [])
                  .map((item, idx) =>
                    item === 'ellipsis' ? (
                      <span
                        key={`e-${idx}`}
                        className="text-xs text-zinc-600 px-1"
                      >
                        ...
                      </span>
                    ) : (
                      <button
                        key={item}
                        onClick={() => setPage(item)}
                        className={`w-7 h-7 text-xs rounded transition-colors ${
                          page === item
                            ? 'bg-zinc-700 text-zinc-200 border border-zinc-600'
                            : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'
                        }`}
                      >
                        {item + 1}
                      </button>
                    ),
                  )}
              </div>
              <button
                disabled={page >= totalPages - 1}
                onClick={() => setPage(page + 1)}
                className="px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
