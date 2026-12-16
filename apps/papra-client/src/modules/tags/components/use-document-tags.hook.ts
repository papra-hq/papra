import type { Tag } from '../tags.types';
import { createEffect, createSignal, onCleanup } from 'solid-js';
import { queryClient } from '@/modules/shared/query/query-client';
import { addTagToDocument, removeTagFromDocument } from '../tags.services';

export function useDocumentTags(props: {
  tags: Tag[];
  documentId: string;
  organizationId: string;
}) {
  const [getTags, setTags] = createSignal(props.tags);
  const [isOpen, setIsOpen] = createSignal(false);
  let pendingSaves = 0;
  let refreshOrganizationId: string | undefined;

  // A refetch from another row may not include our edits yet.
  createEffect(() => {
    const tags = props.tags;
    if (!pendingSaves && !refreshOrganizationId) {
      setTags(tags);
    }
  });

  function refreshList() {
    if (refreshOrganizationId && !pendingSaves && !isOpen()) {
      void queryClient.invalidateQueries({
        queryKey: ['organizations', refreshOrganizationId, 'documents', 'list'],
      });
      refreshOrganizationId = undefined;
    }
  }

  function onOpenChange(open: boolean) {
    setIsOpen(open);
    refreshList();
  }
  onCleanup(() => onOpenChange(false));

  async function updateTags(tags: Tag[]) {
    const { organizationId, documentId } = props;
    const current = getTags();
    const added = tags.filter((tag) => !current.some((t) => t.id === tag.id));
    const removed = current.filter((tag) => !tags.some((t) => t.id === tag.id));

    pendingSaves++;
    setTags(tags);
    try {
      await Promise.all(
        added.map(async ({ id: tagId }) => addTagToDocument({ organizationId, documentId, tagId })),
      );
      await Promise.all(
        removed.map(async ({ id: tagId }) =>
          removeTagFromDocument({ organizationId, documentId, tagId }),
        ),
      );
    } catch (error) {
      if (getTags() === tags) {
        setTags(current);
      }
      throw error;
    } finally {
      pendingSaves--;
      refreshOrganizationId = organizationId;
      refreshList();
    }
  }

  return { getTags, updateTags, isOpen, onOpenChange };
}
