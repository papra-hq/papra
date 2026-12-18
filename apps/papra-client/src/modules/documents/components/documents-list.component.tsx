import type { ColumnDef, RowSelectionState, SortingState, TableState } from '@tanstack/solid-table';
import type { Accessor, Component, Setter } from 'solid-js';
import type {
  CustomPropertyDefinition,
  CustomPropertyType,
} from '@/modules/custom-properties/custom-properties.types';
import type { Document } from '../documents.types';
import type { TranslationKeys } from '@/modules/i18n/locales.types';
import type { Pagination } from '@/modules/shared/pagination/pagination.types';
import type { Tag } from '@/modules/tags/tags.types';
import { formatBytes } from '@corentinth/chisels';
import { A } from '@solidjs/router';
import {
  createSolidTable,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
} from '@tanstack/solid-table';
import { createMemo, For, Match, Show, Switch } from 'solid-js';
import { indexCustomPropertyValues } from '@/modules/custom-properties/custom-properties.models';
import { RelativeTime } from '@/modules/i18n/components/RelativeTime';
import { useI18n } from '@/modules/i18n/i18n.provider';
import { cn } from '@/modules/shared/style/cn';
import { DocumentTagsList } from '@/modules/tags/components/tag-list.component';
import { Button } from '@/modules/ui/components/button';
import { Checkbox, CheckboxControl } from '@/modules/ui/components/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/modules/ui/components/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/modules/ui/components/table';
import {
  getDocumentIcon,
  getDocumentNameExtension,
  getDocumentNameWithoutExtension,
} from '../document.models';
import {
  formatDocumentCustomPropertyValue,
  getCustomColumnLabels,
  getCustomPropertyDocumentColumnId,
} from '../document-columns.models';
import { DocumentManagementDropdown } from './document-management-dropdown.component';

const selectionColumn: ColumnDef<Document> = {
  id: 'select',
  header: (props) => {
    const { t } = useI18n();

    return (
      <Checkbox
        checked={props.table.getIsAllPageRowsSelected()}
        indeterminate={
          props.table.getIsSomePageRowsSelected() && !props.table.getIsAllPageRowsSelected()
        }
        onChange={(value) => props.table.toggleAllPageRowsSelected(value)}
        aria-label={t('documents.list.select.all')}
      >
        <CheckboxControl />
      </Checkbox>
    );
  },
  cell: (props) => {
    const { t } = useI18n();

    return (
      <Checkbox
        checked={props.row.getIsSelected()}
        onChange={(value) => props.row.toggleSelected(value)}
        aria-label={t('documents.list.select.row')}
      >
        <CheckboxControl />
      </Checkbox>
    );
  },
  enableSorting: false,
  enableHiding: false,
};

function columnHeader(labelKey: TranslationKeys, className: string) {
  return {
    meta: { labelKey },
    header: () => {
      const { t } = useI18n();
      return <span class={className}>{t(labelKey)}</span>;
    },
  };
}

function createDocumentMetadataColumns(visibilityClass: string) {
  return {
    documentDateColumn: {
      ...columnHeader('documents.list.table.headers.document-date', visibilityClass),
      accessorKey: 'documentDate',
      enableSorting: true,
      cell: (data) => {
        const { t } = useI18n();
        return (
          <span class={cn('text-muted-foreground', visibilityClass)}>
            <Show
              when={data.getValue<Date | null | undefined>()}
              fallback={<span class="text-muted-foreground/50">{t('documents.info.no-date')}</span>}
            >
              {(date) => <RelativeTime date={date()} />}
            </Show>
          </span>
        );
      },
    },
    createdAtColumn: {
      ...columnHeader('documents.list.table.headers.created', visibilityClass),
      accessorKey: 'createdAt',
      enableSorting: true,
      cell: (data) => (
        <RelativeTime
          class={cn('text-muted-foreground', visibilityClass)}
          date={data.getValue<Date>()}
        />
      ),
    },
    tagsColumn: {
      ...columnHeader('documents.list.table.headers.tags', visibilityClass),
      accessorKey: 'tags',
      enableSorting: false,
      cell: (data) => (
        <DocumentTagsList
          tags={data.getValue<Tag[]>()}
          tagClass="text-xs text-muted-foreground"
          triggerClass="size-6"
          documentId={data.row.original.id}
          organizationId={data.row.original.organizationId}
          asLink
        />
      ),
    },
  } satisfies Record<string, ColumnDef<Document>>;
}

export const { documentDateColumn, createdAtColumn, tagsColumn } =
  createDocumentMetadataColumns('hidden sm:block');
const overviewColumns = createDocumentMetadataColumns('block');

export const deletedAtColumn: ColumnDef<Document> = {
  ...columnHeader('documents.list.table.headers.deleted', 'hidden sm:block'),
  accessorKey: 'deletedAt',
  cell: (data) => (
    <RelativeTime class="text-muted-foreground hidden sm:block" date={data.getValue<Date>()} />
  ),
};

export const standardActionsColumn = {
  ...columnHeader('documents.list.table.headers.actions', 'block text-right'),
  id: 'actions',
  enableSorting: false,
  cell: (data) => (
    <div class="flex items-center justify-end">
      <DocumentManagementDropdown document={data.row.original} />
    </div>
  ),
} satisfies ColumnDef<Document>;

type DocumentColumnOption = {
  id: string;
  label: string;
  column: ColumnDef<Document>;
};

const DocumentCustomPropertyValue: Component<{
  type: CustomPropertyType;
  value: unknown;
}> = (props) => {
  const { formatDate, t } = useI18n();
  const displayValue = () =>
    formatDocumentCustomPropertyValue({
      type: props.type,
      value: props.value,
      formatDate,
      booleanLabels: {
        true: t('documents.list.columns.boolean.true'),
        false: t('documents.list.columns.boolean.false'),
      },
    });

  return (
    <Show
      when={displayValue()}
      keyed
      fallback={
        <>
          <span aria-hidden="true" class="text-muted-foreground/50">
            -
          </span>
          <span class="sr-only">{t('documents.custom-properties.no-value')}</span>
        </>
      }
    >
      {(value) => (
        <span class="block max-w-48 truncate text-muted-foreground" title={value}>
          {value}
        </span>
      )}
    </Show>
  );
};

const fileNameLabelKey = 'documents.list.table.headers.file-name';

export function createDocumentColumnOptions(
  propertyDefinitions: CustomPropertyDefinition[],
): DocumentColumnOption[] {
  const { t } = useI18n();
  const builtIn = [
    overviewColumns.tagsColumn,
    overviewColumns.documentDateColumn,
    overviewColumns.createdAtColumn,
  ].map((column) => ({
    id: column.accessorKey,
    label: t(column.meta.labelKey),
    column,
  }));
  const labels = getCustomColumnLabels({
    builtInLabels: [
      t(fileNameLabelKey),
      ...builtIn.map(({ label }) => label),
      t(standardActionsColumn.meta.labelKey),
    ],
    names: propertyDefinitions.map(({ name }) => name),
    formatCustom: (name) => t('documents.list.columns.custom', { name }),
  });

  // Share one lazy index across visible property cells for each result row.
  const valuesByRow = new WeakMap<Document, Map<string, unknown>>();

  const custom = propertyDefinitions
    .toSorted((a, b) => a.displayOrder - b.displayOrder)
    .map<DocumentColumnOption>((definition) => {
      const id = getCustomPropertyDocumentColumnId({
        propertyDefinitionId: definition.id,
      });
      const label = labels.get(definition.name) ?? definition.name;

      return {
        id,
        label,
        column: {
          id,
          accessorFn: (document) => {
            let values = valuesByRow.get(document);
            if (!values) {
              values = indexCustomPropertyValues(document.customProperties);
              valuesByRow.set(document, values);
            }
            return values.get(definition.id);
          },
          header: () => (
            <span class="block max-w-48 truncate" title={label}>
              {label}
            </span>
          ),
          enableSorting: false,
          cell: (data) => (
            <DocumentCustomPropertyValue type={definition.type} value={data.getValue()} />
          ),
        },
      };
    });

  return [...builtIn, ...custom];
}

export const DocumentsPaginatedList: Component<{
  documents: Document[];
  documentsCount: number;
  getPagination?: Accessor<Pagination>;
  setPagination?: Setter<Pagination>;
  extraColumns?: ColumnDef<Document>[];
  columnState?: Pick<TableState, 'columnOrder' | 'columnVisibility'>;
  showPagination?: boolean;
  enableBatchSelection?: boolean;
  getRowSelection?: Accessor<RowSelectionState>;
  setRowSelection?: Setter<RowSelectionState>;
  getSorting?: Accessor<SortingState>;
  setSorting?: Setter<SortingState>;
}> = (props) => {
  const { t } = useI18n();
  const getColumns = createMemo<ColumnDef<Document>[]>(() => [
    ...(props.enableBatchSelection ? [selectionColumn] : []),
    {
      header: () => t(fileNameLabelKey),
      id: 'name',
      accessorFn: (row) => row.name,
      enableSorting: true,
      cell: (data) => (
        <div class="overflow-hidden flex gap-4 items-center max-w-500px">
          <div class="bg-muted flex items-center justify-center p-2 rounded-lg">
            <div
              class={cn(getDocumentIcon({ document: data.row.original }), 'size-6 text-primary')}
            />
          </div>

          <div class="flex-1 flex flex-col gap-1 truncate">
            <A
              href={`/organizations/${data.row.original.organizationId}/documents/${data.row.original.id}`}
              class="font-bold truncate block hover:underline"
              title={data.row.original.name}
            >
              {getDocumentNameWithoutExtension({
                name: data.row.original.name,
              })}
            </A>

            <div class="text-xs text-muted-foreground lh-tight">
              {[
                formatBytes({ bytes: data.row.original.originalSize, base: 1000 }),
                getDocumentNameExtension({ name: data.row.original.name }),
              ]
                .filter(Boolean)
                .join(' - ')}{' '}
              - <RelativeTime date={data.row.original.createdAt} />
            </div>
          </div>
        </div>
      ),
    },
    ...(props.extraColumns ?? []),
  ]);
  const table = createSolidTable({
    get data() {
      return props.documents ?? [];
    },
    getRowId: (row) => row.id,
    get columns() {
      return getColumns();
    },
    get rowCount() {
      return props.documentsCount;
    },
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    onPaginationChange: props.setPagination,
    onRowSelectionChange: props.setRowSelection,
    onSortingChange: props.setSorting,
    enableRowSelection: props.enableBatchSelection ?? false,
    enableSorting: Boolean(props.setSorting),
    state: {
      get columnOrder() {
        return props.columnState?.columnOrder;
      },
      get columnVisibility() {
        return props.columnState?.columnVisibility;
      },
      get pagination() {
        return props.getPagination?.();
      },
      get rowSelection() {
        return props.getRowSelection?.() ?? {};
      },
      get sorting() {
        return props.getSorting?.() ?? [];
      },
    },
    manualPagination: true,
    manualSorting: true,
  });

  return (
    <div>
      <Switch>
        <Match when={props.documentsCount > 0}>
          <Table>
            <TableHeader>
              <For each={table.getHeaderGroups()}>
                {(headerGroup) => (
                  <TableRow>
                    <For each={headerGroup.headers}>
                      {(header) => {
                        return (
                          <TableHead>
                            <Show when={!header.isPlaceholder}>
                              <Show
                                when={header.column.getCanSort()}
                                fallback={flexRender(
                                  header.column.columnDef.header,
                                  header.getContext(),
                                )}
                              >
                                <button
                                  type="button"
                                  class="flex items-center gap-1 cursor-pointer select-none"
                                  onClick={header.column.getToggleSortingHandler()}
                                >
                                  {flexRender(header.column.columnDef.header, header.getContext())}
                                  <Show when={header.column.getIsSorted() === 'asc'}>
                                    <div class="i-tabler-arrow-up size-3.5" />
                                  </Show>
                                  <Show when={header.column.getIsSorted() === 'desc'}>
                                    <div class="i-tabler-arrow-down size-3.5" />
                                  </Show>
                                  <Show when={!header.column.getIsSorted()}>
                                    <div class="i-tabler-arrows-sort size-3.5 opacity-40" />
                                  </Show>
                                </button>
                              </Show>
                            </Show>
                          </TableHead>
                        );
                      }}
                    </For>
                  </TableRow>
                )}
              </For>
            </TableHeader>

            <TableBody>
              <Show when={table.getRowModel().rows?.length}>
                <For each={table.getRowModel().rows}>
                  {(row) => (
                    <TableRow data-state={row.getIsSelected() && 'selected'}>
                      <For each={row.getVisibleCells()}>
                        {(cell) => (
                          <TableCell>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        )}
                      </For>
                    </TableRow>
                  )}
                </For>
              </Show>
            </TableBody>
          </Table>

          <Show when={props.showPagination ?? true}>
            <div class="flex flex-col-reverse items-center gap-4 sm:flex-row sm:justify-end mt-4">
              <div class="flex items-center space-x-2">
                <p class="whitespace-nowrap text-sm font-medium">
                  {t('common.tables.rows-per-page')}
                </p>
                <Select
                  value={table.getState().pagination.pageSize}
                  onChange={(value) => value && table.setPageSize(value)}
                  options={[15, 50, 100]}
                  itemComponent={(props) => (
                    <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>
                  )}
                >
                  <SelectTrigger class="h-8 w-[4.5rem]">
                    <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                  </SelectTrigger>
                  <SelectContent />
                </Select>
              </div>
              <div class="flex items-center justify-center whitespace-nowrap text-sm font-medium">
                {t('common.tables.pagination-info', {
                  currentPage: table.getState().pagination.pageIndex + 1,
                  totalPages: table.getPageCount(),
                })}
              </div>
              <div class="flex items-center space-x-2">
                <Button
                  aria-label={t('common.tables.first-page')}
                  variant="outline"
                  class="flex size-8 p-0"
                  onClick={() => table.setPageIndex(0)}
                  disabled={!table.getCanPreviousPage()}
                >
                  <div class="size-4 i-tabler-chevrons-left" />
                </Button>
                <Button
                  aria-label={t('common.tables.previous-page')}
                  variant="outline"
                  size="icon"
                  class="size-8"
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                >
                  <div class="size-4 i-tabler-chevron-left" />
                </Button>
                <Button
                  aria-label={t('common.tables.next-page')}
                  variant="outline"
                  size="icon"
                  class="size-8"
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                >
                  <div class="size-4 i-tabler-chevron-right" />
                </Button>
                <Button
                  aria-label={t('common.tables.last-page')}
                  variant="outline"
                  size="icon"
                  class="flex size-8"
                  onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                  disabled={!table.getCanNextPage()}
                >
                  <div class="size-4 i-tabler-chevrons-right" />
                </Button>
              </div>
            </div>
          </Show>
        </Match>
      </Switch>
    </div>
  );
};
