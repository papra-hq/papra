import type { Component } from 'solid-js';
import type { DocumentColumnLayout } from '../document-columns.models';
import { For, Show } from 'solid-js';
import { useI18n } from '@/modules/i18n/i18n.provider';
import { Button } from '@/modules/ui/components/button';
import { Checkbox, CheckboxControl, CheckboxLabel } from '@/modules/ui/components/checkbox';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/modules/ui/components/popover';

export const DocumentColumnsPicker: Component<{
  layout: DocumentColumnLayout;
  onSelectedColumnIdsChange: (selectedColumnIds: string[]) => void;
  isLoading: boolean;
  hasError: boolean;
  isRetrying: boolean;
  onRetry: () => void;
}> = (props) => {
  const { t } = useI18n();
  let options: HTMLDivElement;

  const retry = () => {
    // Retry can disappear or become disabled as soon as the request starts.
    options.querySelector<HTMLInputElement>('input[type="checkbox"]')?.focus();
    props.onRetry();
  };

  const updateColumns = (ids: string[] | undefined, focusTarget = document.activeElement) => {
    if (!ids) {
      return;
    }

    props.onSelectedColumnIdsChange(ids);
    // Moving a row can temporarily detach its focused control.
    if (focusTarget instanceof HTMLElement) {
      focusTarget.focus();
    }
  };

  return (
    <Popover placement="bottom-end" flip>
      <PopoverTrigger
        as={Button}
        variant="outline"
        aria-label={t('documents.list.columns.button')}
        aria-busy={props.isLoading}
        isLoading={props.isLoading}
      >
        <Show when={!props.isLoading}>
          <div class="i-tabler-columns-3 size-4 sm:mr-2" />
        </Show>
        <span class="hidden sm:inline">{t('documents.list.columns.button')}</span>
        <Show when={props.layout.visibleCount > 0}>
          <span class="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">
            {props.layout.visibleCount}
          </span>
        </Show>
      </PopoverTrigger>

      <PopoverContent
        class="flex w-80 flex-col overflow-y-auto p-0"
        style={{
          'max-width': 'var(--kb-popper-content-available-width)',
          'max-height': 'var(--kb-popper-content-available-height)',
        }}
      >
        <div class="border-b p-4">
          <PopoverTitle class="font-semibold">{t('documents.list.columns.title')}</PopoverTitle>
          <p class="mt-1 text-xs text-muted-foreground">
            {t('documents.list.columns.description')}
          </p>
        </div>

        <Show when={props.hasError}>
          <div class="border-b p-4 text-sm" role="status">
            <p class="text-muted-foreground">{t('documents.list.columns.load-error')}</p>
            <Button
              variant="link"
              size="sm"
              class="h-auto p-0 mt-2"
              isLoading={props.isRetrying}
              onClick={retry}
            >
              {t('documents.list.columns.retry')}
            </Button>
          </div>
        </Show>

        <div
          ref={(element) => {
            options = element;
          }}
          class="relative min-h-16 max-h-80 overflow-y-auto p-2"
        >
          <For each={props.layout.orderedIds}>
            {(columnId, index) => {
              const isSelected = () => props.layout.tableState.columnVisibility[columnId];

              return (
                <Show when={props.layout.labels.get(columnId)}>
                  {(label) => (
                    <div class="flex items-center gap-1 rounded-md px-2 py-1.5 hover:bg-accent/50">
                      <Checkbox
                        class="flex min-w-0 flex-1 items-center gap-2"
                        checked={isSelected()}
                        onChange={(checked) =>
                          updateColumns(props.layout.toggle(columnId, checked))
                        }
                      >
                        <CheckboxControl />
                        <CheckboxLabel class="truncate text-sm" title={label()}>
                          {label()}
                        </CheckboxLabel>
                      </Checkbox>

                      <Show when={isSelected()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          class="size-7 aria-disabled:opacity-50"
                          aria-disabled={index() === 0}
                          aria-label={t('documents.list.columns.move-earlier', {
                            name: label(),
                          })}
                          onClick={(event) =>
                            updateColumns(
                              props.layout.move(columnId, 'earlier'),
                              event.currentTarget,
                            )
                          }
                        >
                          <div class="i-tabler-chevron-up size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          class="size-7 aria-disabled:opacity-50"
                          aria-disabled={index() === props.layout.visibleCount - 1}
                          aria-label={t('documents.list.columns.move-later', {
                            name: label(),
                          })}
                          onClick={(event) =>
                            updateColumns(props.layout.move(columnId, 'later'), event.currentTarget)
                          }
                        >
                          <div class="i-tabler-chevron-down size-4" />
                        </Button>
                      </Show>
                    </div>
                  )}
                </Show>
              );
            }}
          </For>
        </div>
      </PopoverContent>
    </Popover>
  );
};
