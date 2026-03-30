import { StatusNotice } from '../components/StatusNotice';
import { getErrorMessage } from '../utils/errors';
import {
  EmptyState,
  MemoryBrowserHeader,
  MemoryEpisodeList,
  MemoryFilters,
  MemoryLoadingShell,
  MemoryPagination,
  MemorySearchBar,
  SummaryCards,
} from './memory-browser/sections';
import { useMemoryBrowserData } from './memory-browser/state';

export function MemoryBrowser({ taskId }: { taskId?: string | null }) {
  const {
    agentFilter,
    projectFilter,
    outcomeFilter,
    searchQuery,
    debouncedSearch,
    page,
    expanded,
    viewMode,
    agents,
    agentPool,
    episodes,
    total,
    totalPages,
    isSearchMode,
    isLoading,
    error,
    hasFilters,
    setSearchQuery,
    clearSearch,
    setAgentFilterValue,
    setProjectFilterValue,
    setOutcomeFilterValue,
    setPage,
    setViewMode,
    handleToggle,
    resetFilters,
  } = useMemoryBrowserData(taskId);

  return (
    <div className="p-4 overflow-auto h-full">
      <MemoryBrowserHeader
        taskId={taskId}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
      />

      <MemorySearchBar
        searchQuery={searchQuery}
        debouncedSearch={debouncedSearch}
        isSearchMode={isSearchMode}
        total={total}
        isLoading={isLoading}
        onSearchChange={setSearchQuery}
        onClearSearch={clearSearch}
      />

      <MemoryFilters
        isSearchMode={isSearchMode}
        agentFilter={agentFilter}
        projectFilter={projectFilter}
        outcomeFilter={outcomeFilter}
        hasFilters={hasFilters}
        total={total}
        agents={agents}
        onAgentFilterChange={setAgentFilterValue}
        onProjectFilterChange={setProjectFilterValue}
        onOutcomeFilterChange={setOutcomeFilterValue}
        onResetFilters={resetFilters}
      />

      {error && (
        <div className="mb-4">
          <StatusNotice
            tone="error"
            message={`Failed to load memory episodes: ${getErrorMessage(error, 'Unknown error')}`}
            size="sm"
          />
        </div>
      )}

      {!isLoading && !error && episodes.length > 0 && (
        <SummaryCards episodes={episodes} total={total} agentPool={agentPool} />
      )}

      {isLoading && <MemoryLoadingShell />}

      {!isLoading && !error && episodes.length === 0 && (
        <EmptyState hasFilters={hasFilters} />
      )}

      {!isLoading && !error && episodes.length > 0 && (
        <>
          <MemoryEpisodeList
            viewMode={viewMode}
            episodes={episodes}
            agentPool={agentPool}
            expanded={expanded}
            onToggle={handleToggle}
          />
          <MemoryPagination
            isSearchMode={isSearchMode}
            totalPages={totalPages}
            page={page}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
