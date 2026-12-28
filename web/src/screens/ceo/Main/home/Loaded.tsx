import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { ErrorState } from '../../../../components/ErrorState';
import { SkeletonCard } from '../../../../components/Skeleton';

/** The answer once it is in; a placeholder while it loads and the usual error box when it fails. */
export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data) return <>{children(query.data)}</>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} compact />;
  return <SkeletonCard />;
}
