import type { Component, ComponentProps } from 'solid-js';
import { A } from '@solidjs/router';
import { splitProps } from 'solid-js';
import { makeDocumentSearchPermalink } from '@/modules/documents/document.models';
import { cn } from '@/modules/shared/style/cn';

type TagProps = {
  id?: string;
  name?: string;
  description?: string | null;
  color?: string;
  closable?: boolean;
  onClose?: () => void;
};

export const Tag: Component<TagProps & ComponentProps<'span'>> = (props) => {
  const [local, rest] = splitProps(props, ['id', 'name', 'description', 'color', 'class']);

  return (
    <span
      class={cn(
        'inline-flex gap-2 px-2.5 py-1 leading-none rounded-lg text-sm items-center bg-muted group',
        { 'cursor-pointer': props.closable },
        local.class,
      )}
      {...rest}
      {...(props.closable && {
        onClick: (e) => {
          e.preventDefault();
          props.onClose?.();
        },
      })}
    >
      <span class="size-1.5 rounded-full" style={{ 'background-color': props.color }} />
      <bdi>{props.name}</bdi>
      {props.closable && (
        <div class="i-tabler-x text-muted-foreground group-hover:text-foreground transition" />
      )}
    </span>
  );
};

type TagLinkProps = {
  id?: string;
  name: string;
  description?: string | null;
  color?: string;
  organizationId: string;
};

export const TagLink: Component<
  TagLinkProps & Omit<ComponentProps<typeof A>, 'href'> & { href?: string }
> = (props) => {
  const [local, rest] = splitProps(props, ['id', 'name', 'description', 'color', 'class', 'href']);

  return (
    <A
      href={
        props.href ??
        makeDocumentSearchPermalink({
          organizationId: props.organizationId,
          search: { tags: [props] },
        })
      }
      class={cn(
        'inline-flex gap-2 px-2.5 py-1 leading-none rounded-lg text-sm items-center bg-muted group hover:underline',
        local.class,
      )}
      {...rest}
    >
      <span class="size-1.5 rounded-full" style={{ 'background-color': props.color }} />
      <bdi>{props.name}</bdi>
    </A>
  );
};
