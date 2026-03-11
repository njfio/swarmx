import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import type { BrowseEpisode } from '../api/client';

const OUTCOME_COLORS: Record<string, string> = {
  pass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  fail: 'bg-red-500/10 text-red-400 border-red-500/30',
};

export function MemoryBrowser() {
  const [agentFilter, setAgentFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const pageSize = 20;

  const { data, isLoading } = useQuery({
    queryKey: ['memory-browse', agentFilter, projectFilter, outcomeFilter, page],
    queryFn: () =>
      api.browseMemory({
        agent_id: agentFilter || undefined,
        project_id: projectFilter || undefined,
        outcome: outcomeFilter || undefined,
        limit: pageSize,
        offset: page * pageSize,
      }),
  });

  const episodes = data?.episodes || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / pageSize);

  function outcomeLabel(outcome: string): string {
    if (outcome.includes('Pass')) return 'pass';
    if (outcome.includes('Fail')) return 'fail';
    return 'unknown';
  }

  return (
    <div className="p-4 overflow-auto">
      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4">
        <input
          type="text"
          placeholder="Filter by agent..."
          value={agentFilter}
          onChange={(e) => { setAgentFilter(e.target.value); setPage(0); }}
          className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500"
        />
        <input
          type="text"
          placeholder="Filter by project..."
          value={projectFilter}
          onChange={(e) => { setProjectFilter(e.target.value); setPage(0); }}
          className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-500"
        />
        <select
          value={outcomeFilter}
          onChange={(e) => { setOutcomeFilter(e.target.value); setPage(0); }}
          className="px-3 py-1.5 text-sm rounded bg-zinc-800 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-zinc-500"
        >
          <option value="">All outcomes</option>
          <option value="pass">Pass</option>
          <option value="fail">Fail</option>
        </select>
        <span className="self-center text-xs text-zinc-500">
          {total} episode{total !== 1 ? 's' : ''}
        </span>
      </div>

      {isLoading && (
        <div className="text-sm text-zinc-500 py-8 text-center">Loading episodes...</div>
      )}

      {!isLoading && episodes.length === 0 && (
        <div className="text-sm text-zinc-500 py-8 text-center">No episodes found</div>
      )}

      {/* Episode list */}
      <div className="space-y-2">
        {episodes.map((ep: BrowseEpisode) => {
          const outcome = outcomeLabel(ep.outcome);
          const isExpanded = expanded === ep.id;
          const colorCls = OUTCOME_COLORS[outcome] || 'bg-zinc-500/10 text-zinc-400 border-zinc-500/30';

          return (
            <div key={ep.id} className="border border-zinc-800 rounded-lg overflow-hidden">
              <button
                onClick={() => setExpanded(isExpanded ? null : ep.id)}
                className="w-full text-left p-3 flex items-center gap-3 hover:bg-zinc-900/50 transition-colors"
              >
                <span className={`text-xs px-2 py-0.5 rounded border ${colorCls}`}>
                  {outcome}
                </span>
                <span className="text-sm text-zinc-300 flex-1 truncate">
                  {ep.generalizable_lesson || ep.task_id}
                </span>
                <span className="text-xs text-zinc-500">@{ep.agent_id}</span>
                <span className="text-xs text-zinc-600">
                  {new Date(ep.created_at).toLocaleDateString()}
                </span>
                <span className="text-xs text-zinc-600">{isExpanded ? '\u25B2' : '\u25BC'}</span>
              </button>

              {isExpanded && (
                <div className="border-t border-zinc-800 p-4 bg-zinc-900/30 space-y-3">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-zinc-500">Task:</span>{' '}
                      <span className="text-zinc-300 font-mono">{ep.task_id.slice(0, 16)}</span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Project:</span>{' '}
                      <span className="text-zinc-300 font-mono">{ep.project_id.slice(0, 16)}</span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Tokens:</span>{' '}
                      <span className="text-zinc-300">{ep.tokens_used.toLocaleString()}</span>
                    </div>
                    <div>
                      <span className="text-zinc-500">Duration:</span>{' '}
                      <span className="text-zinc-300">{(ep.duration_ms / 1000).toFixed(1)}s</span>
                    </div>
                  </div>

                  {ep.what_worked.length > 0 && (
                    <div>
                      <div className="text-xs text-emerald-400 font-semibold mb-1">What worked</div>
                      <ul className="text-xs text-zinc-400 space-y-0.5">
                        {ep.what_worked.map((w, i) => (
                          <li key={i} className="pl-2 border-l border-emerald-500/30">{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {ep.what_failed.length > 0 && (
                    <div>
                      <div className="text-xs text-red-400 font-semibold mb-1">What failed</div>
                      <ul className="text-xs text-zinc-400 space-y-0.5">
                        {ep.what_failed.map((f, i) => (
                          <li key={i} className="pl-2 border-l border-red-500/30">{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {ep.root_cause && (
                    <div>
                      <div className="text-xs text-amber-400 font-semibold mb-1">Root cause</div>
                      <div className="text-xs text-zinc-400">{ep.root_cause}</div>
                    </div>
                  )}

                  {ep.strategy_for_next && (
                    <div>
                      <div className="text-xs text-blue-400 font-semibold mb-1">Strategy for next</div>
                      <div className="text-xs text-zinc-400">{ep.strategy_for_next}</div>
                    </div>
                  )}

                  {ep.tools_used.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {ep.tools_used.map((tool, i) => (
                        <span key={i} className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500">
                          {tool}
                        </span>
                      ))}
                    </div>
                  )}

                  {ep.consolidated && (
                    <div className="text-xs text-zinc-600 italic">Consolidated</div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <button
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
            className="px-3 py-1 text-xs rounded bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            Previous
          </button>
          <span className="text-xs text-zinc-500">
            Page {page + 1} of {totalPages}
          </span>
          <button
            disabled={page >= totalPages - 1}
            onClick={() => setPage(page + 1)}
            className="px-3 py-1 text-xs rounded bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
