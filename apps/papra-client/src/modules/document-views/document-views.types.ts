import type {
  DocumentSearchSortField,
  DocumentSearchSortOrder,
} from '../documents/documents.constants';

export type DocumentView = {
  id: string;
  name: string;
  query: string;
  description?: string | null;
  sortField: DocumentSearchSortField;
  sortOrder: DocumentSearchSortOrder;
  organizationId: string;
  createdAt: Date;
  updatedAt: Date;
};
