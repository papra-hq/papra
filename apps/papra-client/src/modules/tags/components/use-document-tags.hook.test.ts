import type { Tag } from '../tags.types';
import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { queryClient } from '@/modules/shared/query/query-client';
import { addTagToDocument } from '../tags.services';
import { useDocumentTags } from './use-document-tags.hook';

vi.mock('../tags.services', () => ({ addTagToDocument: vi.fn(), removeTagFromDocument: vi.fn() }));

const tag: Tag = {
  id: 'tag',
  name: 'Paid',
  organizationId: 'org',
  color: '#123456',
  description: null,
  documentsCount: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
};

afterEach(() => vi.restoreAllMocks());

function setup() {
  const refresh = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
  const [getServerTags, setServerTags] = createSignal<Tag[]>([]);
  const editor = createRoot((dispose) => {
    onTestFinished(dispose);
    return useDocumentTags({
      documentId: 'doc',
      organizationId: 'org',
      get tags() {
        return getServerTags();
      },
    });
  });
  editor.onOpenChange(true);
  return { ...editor, refresh, setServerTags };
}

test('a background refresh updates an open picker without overwriting a pending edit', async () => {
  const editor = setup();
  editor.setServerTags([tag]);
  expect(editor.getTags()).toEqual([tag]);
  expect(editor.isOpen()).toBe(true);

  await editor.updateTags([]);
  editor.setServerTags([tag]);
  expect(editor.getTags()).toEqual([]);
  expect(editor.refresh).not.toHaveBeenCalled();

  editor.onOpenChange(false);
  expect(editor.refresh).toHaveBeenCalledOnce();
  editor.setServerTags([tag]);
  expect(editor.getTags()).toEqual([tag]);
});

test('closing before the last save finishes refreshes once after both saves', async () => {
  const editor = setup();
  const save = Promise.withResolvers<void>();
  vi.mocked(addTagToDocument).mockReturnValueOnce(save.promise);
  const first = editor.updateTags([tag]);
  const second = { ...tag, id: 'second' };
  await editor.updateTags([tag, second]);
  editor.onOpenChange(false);
  editor.setServerTags([]);
  expect(editor.getTags()).toEqual([tag, second]);
  expect(editor.refresh).not.toHaveBeenCalled();

  save.resolve();
  await first;
  expect(editor.refresh).toHaveBeenCalledExactlyOnceWith({
    queryKey: ['organizations', 'org', 'documents', 'list'],
  });
});

test('a failed save restores the previous selection and lets the user retry', async () => {
  const editor = setup();
  vi.mocked(addTagToDocument).mockRejectedValueOnce(new Error('Save failed'));
  await expect(editor.updateTags([tag])).rejects.toThrow('Save failed');
  expect(editor.getTags()).toEqual([]);
  expect(editor.isOpen()).toBe(true);

  await editor.updateTags([tag]);
  expect(editor.getTags()).toEqual([tag]);
});
