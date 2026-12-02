import type {
  DialogContentProps,
  DialogDescriptionProps,
  DialogTitleProps,
} from '@kobalte/core/dialog';
import type { PolymorphicProps } from '@kobalte/core/polymorphic';
import type { VariantProps } from 'class-variance-authority';
import type { ComponentProps, ParentProps, ValidComponent } from 'solid-js';
import { Dialog as DialogPrimitive } from '@kobalte/core/dialog';
import { cva } from 'class-variance-authority';
import { mergeProps, splitProps } from 'solid-js';
import { cn } from '@/modules/shared/style/cn';

export const Sheet = DialogPrimitive;
export const SheetTrigger = DialogPrimitive.Trigger;

export const sheetVariants = cva(
  'fixed z-50 gap-4 bg-background p-6 shadow-lg transition ease-in-out duration-200 data-[expanded]:(animate-in duration-200) data-[closed]:(animate-out duration-200)',
  {
    variants: {
      side: {
        top: 'inset-x-0 top-0 border-b data-[closed]:slide-out-to-top data-[expanded]:slide-in-from-top',
        bottom:
          'inset-x-0 bottom-0 border-t data-[closed]:slide-out-to-bottom data-[expanded]:slide-in-from-bottom',
        left: 'inset-y-0 start-0 h-full w-3/4 border-e data-[closed]:slide-out-to-left data-[expanded]:slide-in-from-left rtl:data-[closed]:slide-out-to-right rtl:data-[expanded]:slide-in-from-right sm:max-w-sm',
        right:
          'inset-y-0 end-0 h-full w-3/4 border-s data-[closed]:slide-out-to-right data-[expanded]:slide-in-from-right rtl:data-[closed]:slide-out-to-left rtl:data-[expanded]:slide-in-from-left sm:max-w-sm',
      },
    },
    defaultVariants: {
      side: 'right',
    },
  },
);

type sheetContentProps<T extends ValidComponent = 'div'> = ParentProps<
  DialogContentProps<T> &
    VariantProps<typeof sheetVariants> & {
      class?: string;
    }
>;

export function SheetContent<T extends ValidComponent = 'div'>(
  props: PolymorphicProps<T, sheetContentProps<T>>,
) {
  const merge = mergeProps<sheetContentProps<T>[]>({ side: 'right' }, props);
  const [local, rest] = splitProps(merge as sheetContentProps, ['class', 'children', 'side']);

  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        class={cn(
          'fixed inset-0 z-50 bg-background/80 data-[expanded]:(animate-in fade-in-0) data-[closed]:(animate-out fade-out-0)',
        )}
        {...rest}
      />
      <DialogPrimitive.Content
        class={sheetVariants({ side: local.side, class: local.class })}
        {...rest}
      >
        {local.children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

type sheetTitleProps<T extends ValidComponent = 'h2'> = DialogTitleProps<T> & {
  class?: string;
};

export function SheetTitle<T extends ValidComponent = 'h2'>(
  props: PolymorphicProps<T, sheetTitleProps<T>>,
) {
  const [local, rest] = splitProps(props as sheetTitleProps, ['class']);

  return (
    <DialogPrimitive.Title
      class={cn('text-lg font-semibold text-foreground', local.class)}
      {...rest}
    />
  );
}

type sheetDescriptionProps<T extends ValidComponent = 'p'> = DialogDescriptionProps<T> & {
  class?: string;
};

export function SheetDescription<T extends ValidComponent = 'p'>(
  props: PolymorphicProps<T, sheetDescriptionProps<T>>,
) {
  const [local, rest] = splitProps(props as sheetDescriptionProps, ['class']);

  return (
    <DialogPrimitive.Description
      class={cn('text-sm text-muted-foreground', local.class)}
      {...rest}
    />
  );
}

export function SheetHeader(props: ComponentProps<'div'>) {
  const [local, rest] = splitProps(props, ['class']);

  return (
    <div class={cn('flex flex-col space-y-2 text-center sm:text-start', local.class)} {...rest} />
  );
}

export function SheetFooter(props: ComponentProps<'div'>) {
  const [local, rest] = splitProps(props, ['class']);

  return (
    <div
      class={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', local.class)}
      {...rest}
    />
  );
}
