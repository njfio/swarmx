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
