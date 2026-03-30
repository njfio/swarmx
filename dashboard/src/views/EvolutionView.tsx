import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api/client';
import { useDashboardInvalidation } from '../hooks/useDashboardInvalidation';
import { PanelPlaceholder } from '../components/PanelPlaceholder';
import { StatusNotice } from '../components/StatusNotice';
import { getErrorMessage } from '../utils/errors';
import {
  EvolutionFilterTabs,
  EvolutionHeader,
  EvolutionInitialEmptyState,
  EvolutionFilteredEmptyState,
  EvolutionList,
} from './evolution-view/sections';
import { type StatusFilter, useEvolutionViewData } from './evolution-view/state';

export function EvolutionView() {
  const { invalidateEvolutions } = useDashboardInvalidation();
  const [activeFilter, setActiveFilter] = useState<StatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const {
    evolutions,
    counts,
    sorted,
    isLoading,
    isError,
    error,
  } = useEvolutionViewData(activeFilter);

  const approveMutation = useMutation({
    mutationFn: (id: string) => api.approveEvolution(id),
    onSuccess: () => {
      void invalidateEvolutions();
    },
  });

  return (
    <div className="p-4 overflow-auto">
      <EvolutionHeader />
      <EvolutionFilterTabs
        activeFilter={activeFilter}
        counts={counts}
        onSelect={setActiveFilter}
      />

      {isLoading && (
        <PanelPlaceholder
          message="Loading evolutions..."
          centered
          animated
          className="py-12"
        />
      )}

      {!isLoading && isError && (
        <div className="mb-4">
          <StatusNotice
            tone="error"
            message={`Failed to load evolutions: ${getErrorMessage(error, 'Unknown error')}`}
          />
        </div>
      )}

      {!isLoading && !isError && evolutions.length === 0 && <EvolutionInitialEmptyState />}

      {!isLoading && !isError && evolutions.length > 0 && sorted.length === 0 && (
        <EvolutionFilteredEmptyState activeFilter={activeFilter} />
      )}

      {!isLoading && !isError && sorted.length > 0 && (
        <EvolutionList
          evolutions={sorted}
          expandedId={expandedId}
          onToggle={(id) => setExpandedId(expandedId === id ? null : id)}
          onApprove={(id) => approveMutation.mutate(id)}
          approvingId={approveMutation.isPending ? approveMutation.variables : undefined}
        />
      )}
    </div>
  );
}
