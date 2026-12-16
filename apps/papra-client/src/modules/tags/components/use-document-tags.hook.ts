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
  const pendingTagIds = new Set<string>();
  let refreshOrganizationId: string | undefined;

  // A refetch from another row may not include our edits yet.
  createEffect(() => {
    const tags = props.tags;
    if (!pendingTagIds.size && !refreshOrganizationId) {
      setTags(tags);
    }
  });

  function refreshList() {
    if (refreshOrganizationId && !pendingTagIds.size && !isOpen()) {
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

  async function updateTag(tag: Tag, selected: boolean) {
    const isSelected = () => getTags().some((t) => t.id === tag.id);
    const setSelected = (value: boolean) =>
      setTags((tags) =>
        value
          ? [...tags, tag].sort((a, b) => a.name.localeCompare(b.name))
          : tags.filter((t) => t.id !== tag.id),
      );

    let saved = isSelected();
    if (saved === selected) {
      return;
    }
    setSelected(selected);

    // The active save for this tag will pick up the latest selection.
    if (pendingTagIds.has(tag.id)) {
      return;
    }
    const { organizationId, documentId } = props;
    pendingTagIds.add(tag.id);
    try {
      while (saved !== isSelected()) {
        const save = saved ? removeTagFromDocument : addTagToDocument;
        await save({ organizationId, documentId, tagId: tag.id });
        saved = !saved;
      }
    } catch (error) {
      if (saved !== isSelected()) {
        setSelected(saved);
      }
      throw error;
    } finally {
      pendingTagIds.delete(tag.id);
      refreshOrganizationId = organizationId;
      refreshList();
    }
  }

  return { getTags, updateTag, isOpen, onOpenChange };
}
