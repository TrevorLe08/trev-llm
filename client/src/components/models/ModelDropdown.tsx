import { useState, type ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { Check, ChevronDown, Eye, Pencil, RefreshCw, Search, Star } from 'lucide-react';
import ModelErrorBadge from '@/components/models/ModelErrorBadge.tsx';
import ModelIcon from '@/components/models/ModelIcon.tsx';
import { Spinner } from '@/components/loaders/Spinner.tsx';
import { modelRoute } from '@/lib/model-name.ts';
import { filterModelOptions, optionLabel, type ModelOption } from '@/lib/model-options.ts';
import { cn } from '@/lib/utils';

export interface SpecialOption {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  selected?: boolean;
  onPick?: () => void;
}

export interface ModelDropdownProps {
  options: ModelOption[];
  value: string;
  onChange: (id: string) => void;
  variant?: 'pill' | 'field';
  side?: 'top' | 'bottom';
  placeholder?: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  loading?: boolean;
  error?: string | null;
  className?: string;
  special?: SpecialOption;
  allowCustom?: boolean;
  onTypeCustom?: () => void;
  onReload?: () => void; // a button beside the search that fetches the provider's list again
}

// Searchable model popover shared between the chat bar (pill) and Models page tabs (field).
export default function ModelDropdown({
  options,
  value,
  onChange,
  variant = 'field',
  side = variant === 'pill' ? 'top' : 'bottom',
  placeholder = 'Model',
  ariaLabel = 'Model',
  title,
  disabled,
  loading,
  error,
  className,
  special,
  allowCustom,
  onTypeCustom,
  onReload,
}: ModelDropdownProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const found = filterModelOptions(options, q);
  const showSpecial = !!special && (!query || `${special.label} ${special.description ?? ''}`.toLowerCase().includes(query));

  const isSpecial = !!special && (special.selected ?? value === special.value);
  const selectedOption = isSpecial ? undefined : options.find((m) => m.id === value);
  const triggerLabel = isSpecial
    ? special.label
    : selectedOption
      ? optionLabel(selectedOption)
      : value
        ? optionLabel({ id: value })
        : loading
          ? 'Loading models…'
          : placeholder;

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };

  const pickSpecial = () => {
    if (special?.onPick) special.onPick();
    else if (special) onChange(special.value);
    setOpen(false);
  };

  const customName = q.trim();
  const showUseTyped = !!allowCustom && !!customName && !options.some((m) => m.id === customName);
  const triggerIcon =
    loading && !selectedOption && !isSpecial ? (
      <Spinner kind="busy" className="size-4 shrink-0" />
    ) : isSpecial ? (
      special.icon
    ) : value ? (
      <ModelIcon model={value} icon={selectedOption?.icon} className="size-4 shrink-0" />
    ) : null;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ('');
      }}
    >
      <Popover.Trigger
        disabled={disabled}
        aria-label={ariaLabel}
        title={title ?? (value || undefined)}
        className={cn(
          variant === 'pill'
            ? 'group flex h-8 max-w-64 min-w-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-sm outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-60 data-[state=open]:bg-muted'
            : 'group flex h-9 w-80 max-w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-ring data-[state=open]:ring-[3px] data-[state=open]:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50',
          className,
        )}
      >
        {variant === 'pill' ? (
          <>
            {triggerIcon}
            <span className="truncate font-medium">{triggerLabel}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" />
          </>
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-2">
              {triggerIcon}
              <span className={cn('truncate', !isSpecial && !value && 'text-muted-foreground')}>{triggerLabel}</span>
            </span>
            <ChevronDown className="size-4 shrink-0 opacity-50 transition-transform duration-200 group-data-[state=open]:rotate-180" />
          </>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          align="start"
          sideOffset={variant === 'pill' ? 8 : 6}
          collisionPadding={8}
          className="z-50 flex max-h-(--radix-popover-content-available-height) w-88 max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <div className="flex shrink-0 items-center border-b pr-1.5">
          <label className="flex min-w-0 flex-1 items-center gap-2 px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                if (showSpecial) pickSpecial();
                else if (found[0]?.id) pick(found[0].id);
                else if (allowCustom && customName) pick(customName);
              }}
              placeholder={loading ? 'Loading models…' : `Search ${options.length} models`}
              aria-label="Search the models"
              className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
          {onReload && (
            <button
              type="button"
              onClick={onReload}
              disabled={loading}
              aria-label="Reload model list"
              title="Reload the provider's model list"
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-default"
            >
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
            </button>
          )}
          </div>
          <div role="listbox" aria-label={ariaLabel} className="max-h-72 min-h-16 flex-1 overflow-y-auto p-1">
            {showSpecial && special && (
              <Row selected={isSpecial} onPick={pickSpecial}>
                {special.icon}
                <span className="truncate">{special.label}</span>
                {special.description && <span className="truncate text-xs text-muted-foreground">{special.description}</span>}
              </Row>
            )}
            {found.map((m) => (
              <Row key={m.id} selected={!isSpecial && m.id === value} onPick={() => pick(m.id)} title={m.id}>
                {m.loaded && <span className="size-2 shrink-0 rounded-full bg-emerald-500" title="Loaded" />}
                <ModelIcon model={m.id} icon={m.icon} className="size-4 shrink-0" />
                <span className="truncate">{optionLabel(m)}</span>
                {modelRoute(m.id) && <span className="min-w-0 truncate text-xs text-muted-foreground">{modelRoute(m.id)}</span>}
                {m.starred && <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label="Starred" />}
                {(m.params || m.quant) && <span className="shrink-0 text-xs text-muted-foreground">{[m.params, m.quant].filter(Boolean).join(' · ')}</span>}
                {m.vision && <Eye className="size-3.5 shrink-0 text-emerald-600" aria-label="Sees images" />}
                <ModelErrorBadge error={m.error} />
              </Row>
            ))}
            {!found.length && !showSpecial && (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                {error ? `Could not load models: ${error}` : loading ? 'Loading models…' : 'No model matches'}
              </p>
            )}
          </div>
          {(showUseTyped || onTypeCustom) && (
            <div className="shrink-0 border-t p-1">
              {showUseTyped ? (
                <button
                  type="button"
                  onClick={() => pick(customName)}
                  className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
                >
                  <Pencil className="size-3.5 shrink-0" />
                  <span className="truncate">Use &ldquo;{customName}&rdquo;</span>
                </button>
              ) : (
                onTypeCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onTypeCustom();
                    }}
                    className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent"
                  >
                    <Pencil className="size-3.5 shrink-0" />
                    <span className="truncate">Another model (type its name)…</span>
                  </button>
                )
              )}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const Row = ({ selected, onPick, title, children }: { selected: boolean; onPick: () => void; title?: string; children: ReactNode }) => (
  <button
    type="button"
    role="option"
    aria-selected={selected}
    title={title}
    onClick={onPick}
    className={cn(
      'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] outline-none hover:bg-accent focus-visible:bg-accent',
      selected && 'font-medium',
    )}
  >
    {children}
    <span className="flex-1" />
    {selected && <Check className="size-4 shrink-0 text-primary" />}
  </button>
);
