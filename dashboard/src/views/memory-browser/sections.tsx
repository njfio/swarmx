import { useMemo } from 'react';
import type { Agent, BrowseEpisode } from '../../api/client';
import { PanelPlaceholder } from '../../components/PanelPlaceholder';
import {
  formatDuration,
  formatTokens,
  OUTCOME_COLORS,
  outcomeLabel,
  POOL_COLORS,
  relativeTime,
  type ViewMode,
} from './state';

export function MemoryBrowserHeader({
  taskId,
  viewMode,
  onViewModeChange,
}: {
  taskId?: string | null;
  viewMode: ViewMode;
  onViewModeChange: (viewMode: ViewMode) => void;
}) {
  return (
    <div className="flex items-center justify-between mb-4">
      <h2 className="text-lg font-semibold text-zinc-100">
        Memory Browser
        {taskId && (
          <span className="text-xs text-zinc-500 font-normal ml-2">
            filtered by task
          </span>
        )}
      </h2>
      <div className="flex items-center gap-2">
        <div className="flex rounded-md border border-zinc-700 overflow-hidden">
          <button
            onClick={() => onViewModeChange('cards')}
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
            onClick={() => onViewModeChange('timeline')}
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
        <span
          className="text-[10px] text-zinc-600"
          title="Auto-refreshes every 15 seconds"
        >
          auto-refresh
        </span>
      </div>
    </div>
  );
}

export function MemorySearchBar({
  searchQuery,
  debouncedSearch,
  isSearchMode,
  total,
  isLoading,
  onSearchChange,
  onClearSearch,
}: {
  searchQuery: string;
  debouncedSearch: string;
  isSearchMode: boolean;
  total: number;
  isLoading: boolean;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
}) {
  return (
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
          onChange={(event) => onSearchChange(event.target.value)}
          className="w-full pl-10 pr-4 py-2 text-sm rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500 focus:ring-1 focus:ring-zinc-500/30 transition-colors"
        />
        {searchQuery && (
          <button
            onClick={onClearSearch}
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
  );
}

export function MemoryFilters({
  isSearchMode,
  agentFilter,
  projectFilter,
  outcomeFilter,
  hasFilters,
  total,
  agents,
  onAgentFilterChange,
  onProjectFilterChange,
  onOutcomeFilterChange,
  onResetFilters,
}: {
  isSearchMode: boolean;
  agentFilter: string;
  projectFilter: string;
  outcomeFilter: string;
  hasFilters: boolean;
  total: number;
  agents: Agent[];
  onAgentFilterChange: (value: string) => void;
  onProjectFilterChange: (value: string) => void;
  onOutcomeFilterChange: (value: string) => void;
  onResetFilters: () => void;
}) {
  if (isSearchMode) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-3 mb-4">
      <select
        value={agentFilter}
        onChange={(event) => onAgentFilterChange(event.target.value)}
        className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-zinc-500"
      >
        <option value="">All agents</option>
        {agents.map((agent) => (
          <option key={agent.agent_id} value={agent.agent_id}>
            @{agent.agent_id} ({agent.pool})
          </option>
        ))}
      </select>

      <input
        type="text"
        placeholder="Filter by project..."
        value={projectFilter}
        onChange={(event) => onProjectFilterChange(event.target.value)}
        className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500"
      />

      <select
        value={outcomeFilter}
        onChange={(event) => onOutcomeFilterChange(event.target.value)}
        className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-zinc-500"
      >
        <option value="">All outcomes</option>
        <option value="pass">Pass</option>
        <option value="fail">Fail</option>
      </select>

      {hasFilters && (
        <button
          onClick={onResetFilters}
          className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          Clear filters
        </button>
      )}

      <span className="text-xs text-zinc-500 ml-auto">
        {total} episode{total !== 1 ? 's' : ''}
      </span>
    </div>
  );
}

export function SummaryCards({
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

    for (const episode of episodes) {
      const outcome = outcomeLabel(episode.outcome);
      if (outcome === 'pass') passCount += 1;
      else if (outcome === 'fail') failCount += 1;
      totalTokens += episode.tokens_used;
      agentCounts[episode.agent_id] = (agentCounts[episode.agent_id] || 0) + 1;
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
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
        <div className="text-xs text-zinc-500 mb-1">Total Episodes</div>
        <div className="text-2xl font-semibold text-zinc-100">
          {total.toLocaleString()}
        </div>
        <div className="text-xs text-zinc-600 mt-1">
          {episodes.length} loaded
        </div>
      </div>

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

      <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
        <div className="text-xs text-zinc-500 mb-1.5">Most Active Agents</div>
        {stats.topAgents.length === 0 ? (
          <div className="text-xs text-zinc-600">No data</div>
        ) : (
          <div className="space-y-1">
            {stats.topAgents.map(([agentId, count]) => {
              const pool = agentPool.get(agentId) || '';
              const poolClass =
                POOL_COLORS[pool] ||
                'bg-zinc-700/30 text-zinc-400 border-zinc-600/30';
              return (
                <div key={agentId} className="flex items-center gap-1.5">
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded border font-mono ${poolClass}`}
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

function EpisodeCard({
  episode,
  agentPool,
  isExpanded,
  onToggle,
}: {
  episode: BrowseEpisode;
  agentPool: Map<string, string>;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const outcome = outcomeLabel(episode.outcome);
  const outcomeClass = OUTCOME_COLORS[outcome];
  const pool = agentPool.get(episode.agent_id) || '';
  const poolClass =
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
          <span
            className={`text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded border shrink-0 mt-0.5 ${outcomeClass}`}
          >
            {outcome === 'pass' ? 'PASS' : outcome === 'fail' ? 'FAIL' : '---'}
          </span>

          <div className="flex-1 min-w-0">
            <div className="text-sm text-zinc-200 leading-snug">
              {episode.generalizable_lesson || (
                <span className="text-zinc-500 italic">
                  No generalizable lesson recorded
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border font-mono ${poolClass}`}
              >
                @{episode.agent_id}
              </span>

              {episode.tools_used.slice(0, 4).map((tool, index) => (
                <span
                  key={index}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500 border border-zinc-700/50"
                >
                  {tool}
                </span>
              ))}
              {episode.tools_used.length > 4 && (
                <span className="text-[10px] text-zinc-600">
                  +{episode.tools_used.length - 4}
                </span>
              )}

              <span className="flex-1" />

              <span
                className="text-[10px] text-zinc-600"
                title={`${episode.tokens_used.toLocaleString()} tokens`}
              >
                {formatTokens(episode.tokens_used)} tok
              </span>
              <span className="text-[10px] text-zinc-700">|</span>
              <span
                className="text-[10px] text-zinc-600"
                title={`${episode.duration_ms.toLocaleString()}ms`}
              >
                {formatDuration(episode.duration_ms)}
              </span>
              <span className="text-[10px] text-zinc-700">|</span>
              <span className="text-[10px] text-zinc-600">
                {relativeTime(episode.created_at)}
              </span>
              {episode.consolidated && (
                <>
                  <span className="text-[10px] text-zinc-700">|</span>
                  <span className="text-[10px] text-violet-500">
                    consolidated
                  </span>
                </>
              )}
            </div>
          </div>

          <span className="text-xs text-zinc-600 shrink-0 mt-1">
            {isExpanded ? '\u25B2' : '\u25BC'}
          </span>
        </div>
      </button>

      {isExpanded && (
        <div className="border-t border-zinc-800 p-4 space-y-3">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
            <div>
              <span className="text-zinc-500">Task</span>{' '}
              <span className="text-zinc-400 font-mono">
                {episode.task_id.slice(0, 16)}
              </span>
            </div>
            <div>
              <span className="text-zinc-500">Project</span>{' '}
              <span className="text-zinc-400 font-mono">
                {episode.project_id.slice(0, 16)}
              </span>
            </div>
          </div>

          {episode.what_worked.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-emerald-400 mb-1">
                What worked
              </div>
              <ul className="space-y-0.5">
                {episode.what_worked.map((item, index) => (
                  <li
                    key={index}
                    className="text-xs text-zinc-400 pl-2.5 border-l-2 border-emerald-500/30"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {episode.what_failed.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-red-400 mb-1">
                What failed
              </div>
              <ul className="space-y-0.5">
                {episode.what_failed.map((item, index) => (
                  <li
                    key={index}
                    className="text-xs text-zinc-400 pl-2.5 border-l-2 border-red-500/30"
                  >
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {episode.root_cause && (
            <div>
              <div className="text-xs font-semibold text-amber-400 mb-1">
                Root cause
              </div>
              <div className="text-xs text-zinc-400">{episode.root_cause}</div>
            </div>
          )}

          {episode.strategy_for_next && (
            <div>
              <div className="text-xs font-semibold text-blue-400 mb-1">
                Strategy for next time
              </div>
              <div className="text-xs text-zinc-400">
                {episode.strategy_for_next}
              </div>
            </div>
          )}

          {episode.skills_invoked.length > 0 && (
            <div>
              <div className="text-xs text-zinc-500 mb-1">Skills invoked</div>
              <div className="flex flex-wrap gap-1.5">
                {episode.skills_invoked.map((skill, index) => (
                  <span
                    key={index}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-400 border border-violet-500/20"
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          )}

          {episode.tools_used.length > 4 && (
            <div>
              <div className="text-xs text-zinc-500 mb-1">All tools used</div>
              <div className="flex flex-wrap gap-1.5">
                {episode.tools_used.map((tool, index) => (
                  <span
                    key={index}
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
  const grouped = useMemo(() => {
    const sorted = [...episodes].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
    const groups: { date: string; items: BrowseEpisode[] }[] = [];
    let currentDate = '';
    for (const episode of sorted) {
      const date = new Date(episode.created_at).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });
      if (date !== currentDate) {
        currentDate = date;
        groups.push({ date, items: [] });
      }
      groups[groups.length - 1].items.push(episode);
    }
    return groups;
  }, [episodes]);

  return (
    <div className="relative">
      {grouped.map((group) => (
        <div key={group.date} className="mb-6">
          <div className="sticky top-0 z-10 bg-zinc-950/90 backdrop-blur-sm pb-2 mb-3">
            <div className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              {group.date}
            </div>
          </div>

          <div className="relative pl-6">
            <div className="absolute left-2 top-0 bottom-0 w-px bg-zinc-800" />

            <div className="space-y-3">
              {group.items.map((episode) => {
                const outcome = outcomeLabel(episode.outcome);
                return (
                  <div key={episode.id} className="relative">
                    <div
                      className={`absolute -left-[17px] top-4 w-2.5 h-2.5 rounded-full border-2 ${
                        outcome === 'pass'
                          ? 'bg-emerald-500 border-emerald-400'
                          : outcome === 'fail'
                            ? 'bg-red-500 border-red-400'
                            : 'bg-zinc-500 border-zinc-400'
                      }`}
                    />

                    <div className="text-[10px] text-zinc-600 mb-1">
                      {new Date(episode.created_at).toLocaleTimeString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>

                    <EpisodeCard
                      episode={episode}
                      agentPool={agentPool}
                      isExpanded={expanded === episode.id}
                      onToggle={() => onToggle(episode.id)}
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

export function EmptyState({ hasFilters }: { hasFilters: boolean }) {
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

export function MemoryLoadingShell() {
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

export function MemoryEpisodeList({
  viewMode,
  episodes,
  agentPool,
  expanded,
  onToggle,
}: {
  viewMode: ViewMode;
  episodes: BrowseEpisode[];
  agentPool: Map<string, string>;
  expanded: string | null;
  onToggle: (id: string) => void;
}) {
  if (viewMode === 'cards') {
    return (
      <div className="space-y-2">
        {episodes.map((episode) => (
          <EpisodeCard
            key={episode.id}
            episode={episode}
            agentPool={agentPool}
            isExpanded={expanded === episode.id}
            onToggle={() => onToggle(episode.id)}
          />
        ))}
      </div>
    );
  }

  return (
    <TimelineView
      episodes={episodes}
      agentPool={agentPool}
      expanded={expanded}
      onToggle={onToggle}
    />
  );
}

export function MemoryPagination({
  isSearchMode,
  totalPages,
  page,
  onPageChange,
}: {
  isSearchMode: boolean;
  totalPages: number;
  page: number;
  onPageChange: (page: number) => void;
}) {
  if (isSearchMode || totalPages <= 1) {
    return null;
  }

  return (
    <div className="flex items-center justify-center gap-3 mt-5 pb-4">
      <button
        disabled={page === 0}
        onClick={() => onPageChange(page - 1)}
        className="px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        Previous
      </button>
      <div className="flex items-center gap-1.5">
        {Array.from({ length: totalPages }, (_, index) => index)
          .filter((index) => {
            return (
              index === 0 ||
              index === totalPages - 1 ||
              Math.abs(index - page) <= 1
            );
          })
          .reduce<(number | 'ellipsis')[]>((items, index) => {
            if (
              items.length > 0 &&
              typeof items[items.length - 1] === 'number' &&
              index - (items[items.length - 1] as number) > 1
            ) {
              items.push('ellipsis');
            }
            items.push(index);
            return items;
          }, [])
          .map((item, index) =>
            item === 'ellipsis' ? (
              <span
                key={`ellipsis-${index}`}
                className="text-xs text-zinc-600 px-1"
              >
                ...
              </span>
            ) : (
              <button
                key={item}
                onClick={() => onPageChange(item)}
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
        onClick={() => onPageChange(page + 1)}
        className="px-3 py-1.5 text-xs rounded bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
      >
        Next
      </button>
    </div>
  );
}
