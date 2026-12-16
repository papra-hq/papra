import type { Document } from '../documents.types';
import { skipToken, useMutation, useQuery } from '@tanstack/solid-query';
import { createSignal, onCleanup } from 'solid-js';
import { queryClient } from '@/modules/shared/query/query-client';
import { debounce } from '@/modules/shared/utils/timing';
import { updateDocument } from '../documents.services';

type Draft = { notes: string };

export function useDocumentNotes(
  props: { documentId: string; organizationId: string; notes?: string },
  onSaveError: () => void,
) {
  const { organizationId, documentId } = props;
  const queryKey = ['organizations', organizationId, 'documents', documentId];

  // Keep unsaved text separate from refetches, even if the editor reopens during a save.
  const draftKey = [...queryKey, 'notes-draft'];
  const draft = useQuery<Draft | null>(
    () => ({ queryKey: draftKey, queryFn: skipToken, initialData: null }),
    () => queryClient,
  );
  const isCurrent = (value: Draft) => queryClient.getQueryData(draftKey) === value;
  const [getStatus, setStatus] = createSignal<'idle' | 'pending' | 'saved'>('idle');
  const [getIsSavedVisible, setIsSavedVisible] = createSignal(false);

  let fadeTimeout: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(fadeTimeout));

  const mutation = useMutation(
    () => ({
      scope: { id: `notes:${documentId}` },
      mutationFn: async ({ notes }: Draft) => updateDocument({ organizationId, documentId, notes }),
      onSuccess: (_, saved) => {
        if (!isCurrent(saved)) {
          return;
        }

        queryClient.setQueryData<{ document: Document }>(
          queryKey,
          (data) => data && { document: { ...data.document, notes: saved.notes } },
        );
        queryClient.setQueryData(draftKey, null);
        setStatus('saved');
        setIsSavedVisible(true);
        clearTimeout(fadeTimeout);
        fadeTimeout = setTimeout(() => setIsSavedVisible(false), 2000);
        void queryClient.invalidateQueries({ queryKey, exact: true });
      },
      onError: (_, failed) => {
        if (isCurrent(failed)) {
          setStatus('idle');
          onSaveError();
        }
      },
    }),
    () => queryClient,
  );

  const save = debounce((value: Draft) => {
    if (isCurrent(value)) {
      mutation.mutate(value);
    }
  }, 500);

  function handleInput(notes: string) {
    const value = { notes };
    queryClient.setQueryData(draftKey, value);
    setStatus('pending');
    save(value);
  }

  return {
    notes: () => draft.data?.notes ?? props.notes ?? '',
    handleInput,
    getStatus,
    getIsSavedVisible,
  };
}
