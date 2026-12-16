import type { Tag } from '../tags.types';
import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';
import { queryClient } from '@/modules/shared/query/query-client';
import { addTagToDocument, removeTagFromDocument } from '../tags.services';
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

const second = { ...tag, id: 'second', name: 'Receipts' };

afterEach(() => vi.restoreAllMocks());

function setup() {
  const refresh = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
  const [getServerTags, setServerTags] = createSignal<Tag[]>([]);
  return createRoot((dispose) => {
    onTestFinished(dispose);
    const editor = useDocumentTags({
      documentId: 'doc',
      organizationId: 'org',
      get tags() {
        return getServerTags();
      },
    });
    editor.onOpenChange(true);
    return { ...editor, refresh, setServerTags, dispose };
  });
}

test('a background refresh updates an open picker without overwriting a pending edit', async () => {
  const editor = setup();
  editor.setServerTags([tag]);
  expect(editor.getTags()).toEqual([tag]);
  expect(editor.isOpen()).toBe(true);

  await editor.updateTag(tag, false);
  editor.setServerTags([tag]);
  expect(editor.getTags()).toEqual([]);
  expect(editor.refresh).not.toHaveBeenCalled();

  editor.onOpenChange(false);
  expect(editor.refresh).toHaveBeenCalledTimes(2);
  editor.setServerTags([tag]);
  expect(editor.getTags()).toEqual([tag]);
});

test('leaving during a save refreshes the original document and list, not the file', async () => {
  const editor = setup();
  const save = Promise.withResolvers<void>();
  vi.mocked(addTagToDocument).mockReturnValueOnce(save.promise);
  const first = editor.updateTag(tag, true);
  await editor.updateTag(second, true);
  editor.setServerTags([]);
  expect(editor.getTags()).toEqual([tag, second]);
  editor.dispose();
  expect(editor.refresh).not.toHaveBeenCalled();

  save.resolve();
  await first;
  expect(editor.refresh).toHaveBeenCalledTimes(2);
  expect(editor.refresh).toHaveBeenCalledWith({
    queryKey: ['organizations', 'org', 'documents', 'list'],
  });
  expect(editor.refresh).toHaveBeenCalledWith({
    queryKey: ['organizations', 'org', 'documents', 'doc'],
    exact: true,
  });
});

test('two failed additions leave neither tag selected and allow retry', async () => {
  const editor = setup();
  const save = Promise.withResolvers<void>();
  vi.mocked(addTagToDocument)
    .mockRejectedValueOnce(new Error('First failed'))
    .mockReturnValueOnce(save.promise);
  const first = editor.updateTag(tag, true);
  const next = editor.updateTag(second, true);
  await expect(first).rejects.toThrow('First failed');
  expect(editor.getTags()).toEqual([second]);
  save.reject(new Error('Second failed'));
  await expect(next).rejects.toThrow('Second failed');
  expect(editor.getTags()).toEqual([]);
  expect(editor.isOpen()).toBe(true);

  await editor.updateTag(tag, true);
  expect(editor.getTags()).toEqual([tag]);
});

test('a failed removal restores only that tag, keeping a later successful addition', async () => {
  const editor = setup();
  editor.setServerTags([tag]);
  const save = Promise.withResolvers<void>();
  vi.mocked(removeTagFromDocument).mockReturnValueOnce(save.promise);
  const removal = editor.updateTag(tag, false);
  await editor.updateTag(second, true);
  save.reject(new Error('Removal failed'));
  await expect(removal).rejects.toThrow('Removal failed');
  expect(editor.getTags()).toEqual([tag, second]);
});

test('unchecking a tag waits for its addition to finish before removing it', async () => {
  const editor = setup();
  const save = Promise.withResolvers<void>();
  const writes: string[] = [];
  vi.mocked(addTagToDocument).mockImplementationOnce(async () => {
    await save.promise;
    writes.push('added');
  });
  vi.mocked(removeTagFromDocument).mockImplementationOnce(async () => {
    writes.push('removed');
  });

  const addition = editor.updateTag(tag, true);
  const removal = editor.updateTag(tag, false);
  expect(editor.getTags()).toEqual([]);
  editor.onOpenChange(false);
  save.resolve();
  await Promise.all([addition, removal]);
  expect(writes).toEqual(['added', 'removed']);
  expect(editor.getTags()).toEqual([]);
  expect(editor.refresh).toHaveBeenCalledTimes(2);
});
