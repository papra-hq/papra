import type { SortingState } from '@tanstack/solid-table';
import type { Setter } from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import { resolveSetterValue } from '@/modules/shared/signals/setters';
import { asSingleParam } from '@/modules/shared/utils/query-params';
import {
  DEFAULT_DOCUMENT_SEARCH_SORT_FIELD,
  DEFAULT_DOCUMENT_SEARCH_SORT_ORDER,
  DOCUMENT_SEARCH_SORT_FIELDS,
  DOCUMENT_SEARCH_SORT_ORDERS,
} from './documents.constants';

function resolveSortField(value: string | undefined) {
  return (
    DOCUMENT_SEARCH_SORT_FIELDS.find((field) => field === value) ??
    DEFAULT_DOCUMENT_SEARCH_SORT_FIELD
  );
}

export function createParamSynchronizedDocumentSorting() {
  const [searchParams, setSearchParams] = useSearchParams();

  const getDocumentSorting = () => {
    const sortOrder = asSingleParam(searchParams.sortOrder);

    return {
      sortField: resolveSortField(asSingleParam(searchParams.sortField)),
      sortOrder:
        DOCUMENT_SEARCH_SORT_ORDERS.find((order) => order === sortOrder) ??
        DEFAULT_DOCUMENT_SEARCH_SORT_ORDER,
    };
  };

  const getSorting = (): SortingState => {
    const { sortField, sortOrder } = getDocumentSorting();
    return [{ id: sortField, desc: sortOrder === 'desc' }];
  };

  const setSorting: Setter<SortingState> = (valueOrUpdater) => {
    const next = resolveSetterValue(valueOrUpdater, getSorting());
    const first = next[0];
    const sortField = resolveSortField(first?.id);
    const sortOrder = first ? (first.desc ? 'desc' : 'asc') : DEFAULT_DOCUMENT_SEARCH_SORT_ORDER;

    setSearchParams(
      {
        sortField: sortField === DEFAULT_DOCUMENT_SEARCH_SORT_FIELD ? undefined : sortField,
        sortOrder: sortOrder === DEFAULT_DOCUMENT_SEARCH_SORT_ORDER ? undefined : sortOrder,
      },
      { replace: true },
    );
    return next;
  };

  return { getDocumentSorting, getSorting, setSorting };
}
