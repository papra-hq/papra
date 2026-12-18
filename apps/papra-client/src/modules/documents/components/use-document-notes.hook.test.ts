import { createRoot } from 'solid-js';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { queryClient } from '@/modules/shared/query/query-client';
import { updateDocument } from '../documents.services';
import { useDocumentNotes } from './use-document-notes.hook';

vi.mock('../documents.services', () => ({ updateDocument: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  for (const id of ['a', 'b']) {
    queryClient.setQueryData(['organizations', 'org', 'documents', id], {
      document: { id, notes: `original ${id}` },
    });
  }
});

afterEach(() => {
  queryClient.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});

function open(documentId: string) {
  return createRoot((dispose) => {
    onTestFinished(dispose);
    const onError = vi.fn();
    const editor = useDocumentNotes(
      {
        documentId,
        organizationId: 'org',
        get notes() {
          return queryClient.getQueryData<{ document: { notes: string } }>([
            'organizations',
            'org',
            'documents',
            documentId,
          ])?.document.notes;
        },
      },
      onError,
    );
    return { ...editor, dispose, onError };
  });
}

test('leaving before autosave saves only the edited document and reopening shows the saved note', async () => {
  const refresh = Promise.withResolvers<{ document: { notes: string } }>();
  const pending = queryClient.prefetchQuery({
    queryKey: ['organizations', 'org', 'documents', 'b'],
    queryFn: async () => refresh.promise,
  });
  const b = open('b');
  b.handleInput('new note');
  b.dispose();
  const a = open('a');
  await vi.advanceTimersByTimeAsync(500);
  refresh.resolve({ document: { notes: 'original b' } });
  await pending;

  expect(updateDocument).toHaveBeenCalledExactlyOnceWith({
    organizationId: 'org',
    documentId: 'b',
    notes: 'new note',
  });
  expect(a.notes()).toBe('original a');
  expect(open('b').notes()).toBe('new note');
});

test('returning before autosave keeps the draft, including an intentional empty note', async () => {
  const b = open('b');
  b.handleInput('');
  b.dispose();
  const reopened = open('b');
  expect(reopened.notes()).toBe('');
  expect(reopened.getStatus()).toBe('pending');
  await vi.advanceTimersByTimeAsync(500);
  expect(reopened.getStatus()).toBe('saved');
  expect(reopened.notes()).toBe('');
  expect(updateDocument).toHaveBeenCalledExactlyOnceWith({
    organizationId: 'org',
    documentId: 'b',
    notes: '',
  });
});

test('editing again after returning skips the old pending save', async () => {
  const b = open('b');
  b.handleInput('first');
  b.dispose();
  const reopened = open('b');
  reopened.handleInput('replacement');
  await vi.advanceTimersByTimeAsync(500);

  expect(updateDocument).toHaveBeenCalledExactlyOnceWith({
    organizationId: 'org',
    documentId: 'b',
    notes: 'replacement',
  });
  expect(reopened.notes()).toBe('replacement');
  expect(open('b').notes()).toBe('replacement');
});

test('a failed save keeps the draft available after navigation and reports the error', async () => {
  vi.mocked(updateDocument).mockRejectedValueOnce(new Error('Save failed'));
  const b = open('b');
  b.handleInput('unsaved');
  b.dispose();
  await vi.advanceTimersByTimeAsync(500);

  expect(b.onError).toHaveBeenCalledOnce();
  expect(open('b').notes()).toBe('unsaved');
  expect(open('a').notes()).toBe('original a');
});
