import { useCallback, useState } from 'react';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { getErrorMessage } from '../utils/errors';
import {
  FALLBACK_POOL_META,
  POOL_META,
  type FilterMode,
  type SortMode,
  type ViewTab,
  useAgentViewData,
} from './agent-view/state';
import {
  AgentCard,
  AgentViewHeader,
  AgentViewLoadingShell,
  AgentViewQueryErrors,
  CommunicationGraph,
  PoolHeatmap,
  PoolSummary,
  Toolbar,
} from './agent-view/sections';

export function AgentView({ taskId }: { taskId?: string | null }) {
  const [expandedAgent, setExpandedAgent] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [sort, setSort] = useState<SortMode>('name');
  const [viewTab, setViewTab] = useState<ViewTab>('grid');

  const {
    agents,
    eventHistory,
    isAgentsLoading,
    agentsError,
    tasksError,
    eventHistoryError,
    recoverySummary,
    recoverySummaryError,
    metricsMap,
    agentTaskMap,
    agentHistoryMap,
    agentEventsMap,
    lastActiveMap,
    busyAgents,
    grouped,
    filteredGrouped,
    selectedTaskAgent,
    totalAgents,
    totalBusy,
  } = useAgentViewData({
    taskId,
    filter,
    sort,
  });

  const recoveryVerdict = recoverySummary?.verdict ?? null;

  const toggleAgent = useCallback((agentId: string) => {
    setExpandedAgent((prev) => (prev === agentId ? null : agentId));
  }, []);

  if (isAgentsLoading) {
    return <AgentViewLoadingShell />;
  }

  if (agentsError) {
    return (
      <div className="p-4 space-y-4 overflow-y-auto">
        <h2 className="text-lg font-semibold text-zinc-100">Agents</h2>
        <StatusNotice
          tone="error"
          message={`Failed to load agents: ${getErrorMessage(agentsError, 'Unknown error')}`}
          size="sm"
        />
      </div>
    );
  }

  return (
    <div className="p-4 space-y-4 overflow-y-auto">
      <AgentViewHeader
        totalBusy={totalBusy}
        totalAgents={totalAgents}
        selectedTaskAgent={selectedTaskAgent}
      />

      <Toolbar
        filter={filter}
        setFilter={setFilter}
        sort={sort}
        setSort={setSort}
        viewTab={viewTab}
        setViewTab={setViewTab}
        busyCount={totalBusy}
        totalCount={totalAgents}
      />

      <AgentViewQueryErrors
        tasksError={tasksError}
        eventHistoryError={eventHistoryError}
      />

      {Boolean(recoverySummaryError) && (
        <StatusNotice
          tone="error"
          message={`Failed to load recovery summary: ${getErrorMessage(recoverySummaryError, 'Unknown error')}`}
          size="sm"
        />
      )}

      {recoverySummary && recoveryVerdict && (
        <div className="space-y-2">
          <div
            className={`rounded-lg border p-3 ${
              recoveryVerdict.tone === 'healthy'
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : recoveryVerdict.tone === 'recovering'
                  ? 'border-amber-500/30 bg-amber-500/5'
                  : 'border-rose-500/30 bg-rose-500/5'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wide text-zinc-400">Autonomy summary</div>
                <div className="mt-1 text-lg font-semibold text-zinc-100">{recoveryVerdict.label}</div>
              </div>
              <div className="text-xs text-zinc-500">events: {recoverySummary.window_events}</div>
            </div>
            <p className="mt-2 text-sm text-zinc-300">{recoveryVerdict.summary}</p>
            <div className="mt-3 grid gap-1 text-xs text-zinc-500 sm:grid-cols-2 xl:grid-cols-4">
              <div>healthy max retrying: {recoverySummary.policy.max_healthy_retrying_tasks}</div>
              <div>healthy max blocked: {recoverySummary.policy.max_healthy_blocked_tasks}</div>
              <div>
                healthy max manual intervention: {recoverySummary.policy.max_healthy_manual_intervention_tasks}
              </div>
              <div>
                healthy max budget exhausted: {recoverySummary.policy.max_healthy_budget_exhausted_tasks}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="text-[11px] uppercase tracking-wide text-emerald-400">Retry resumed</div>
            <div className="mt-1 text-xl font-semibold text-zinc-100">{recoverySummary.retry_resumed_count}</div>
            <div className="text-xs text-zinc-500">current retrying: {recoverySummary.current_retrying_tasks}</div>
          </div>
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
            <div className="text-[11px] uppercase tracking-wide text-amber-400">Budget exhausted</div>
            <div className="mt-1 text-xl font-semibold text-zinc-100">{recoverySummary.budget_exhausted_count}</div>
            <div className="text-xs text-zinc-500">current budget blocked: {recoverySummary.current_budget_exhausted_tasks}</div>
          </div>
          <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 p-3">
            <div className="text-[11px] uppercase tracking-wide text-blue-400">Retry outcomes</div>
            <div className="mt-1 text-sm text-zinc-200">Gate3 failed: {recoverySummary.gate3_failed_count}</div>
            <div className="text-sm text-zinc-200">Gate6 failed: {recoverySummary.gate6_failed_count}</div>
            <div className="text-sm text-zinc-200">Unblocked: {recoverySummary.unblocked_count}</div>
          </div>
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3">
              <div className="text-[11px] uppercase tracking-wide text-rose-400">Manual pressure</div>
              <div className="mt-1 text-sm text-zinc-200">Arbiter/escalated: {recoverySummary.current_manual_intervention_tasks}</div>
              <div className="text-sm text-zinc-200">Blocked: {recoverySummary.current_blocked_tasks}</div>
              <div className="text-sm text-zinc-200">Replanning: {recoverySummary.replanning_count}</div>
            </div>
          </div>
        </div>
      )}

      {viewTab === 'heatmap' && (
        <PoolHeatmap
          grouped={grouped}
          metricsMap={metricsMap}
          busyAgents={busyAgents}
          agentTaskMap={agentTaskMap}
          agentEventsMap={agentEventsMap}
        />
      )}

      {viewTab === 'comms' && (
        <CommunicationGraph
          agents={agents ?? []}
          eventHistory={eventHistory ?? []}
        />
      )}

      {filteredGrouped.map(({ pool, agents: poolAgents }) => {
        const meta = POOL_META[pool] ?? FALLBACK_POOL_META;

        return (
          <div key={pool}>
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className={`text-xs font-semibold uppercase tracking-wider ${meta.text}`}>
                  {meta.label}
                </h3>
                <p className="text-xs text-zinc-600 mt-0.5">{meta.description}</p>
              </div>
              <PoolSummary
                agents={poolAgents}
                metricsMap={metricsMap}
                busyAgents={busyAgents}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2">
              {poolAgents.map((agent) => (
                <AgentCard
                  key={agent.agent_id}
                  agent={agent}
                  metrics={metricsMap.get(agent.agent_id)}
                  currentTask={agentTaskMap.get(agent.agent_id)}
                  recentTasks={agentHistoryMap.get(agent.agent_id) ?? []}
                  recentEvents={agentEventsMap.get(agent.agent_id) ?? []}
                  lastActive={lastActiveMap.get(agent.agent_id) ?? null}
                  isExpanded={expandedAgent === agent.agent_id}
                  onToggle={() => toggleAgent(agent.agent_id)}
                  isHighlighted={selectedTaskAgent === agent.agent_id}
                />
              ))}
            </div>
          </div>
        );
      })}

      {totalAgents === 0 && (
        <div className="py-12 text-center space-y-1">
          <PanelPlaceholder message="No agents registered." size="sm" />
          <PanelPlaceholder
            message="Agents will appear here once the swarm daemon is running."
            size="xs"
          />
        </div>
      )}

      {totalAgents > 0 && filteredGrouped.length === 0 && (
        <div className="py-8 text-center">
          <PanelPlaceholder
            message={`No agents match filter "${filter}".`}
            size="sm"
          />
        </div>
      )}
    </div>
  );
}
