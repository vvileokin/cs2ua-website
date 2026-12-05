import * as React from "react";
import { type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Шапка розділу: назва і дія, і більше нічого.
 *
 * Підпис під назвою звідси пішов. Він пояснював розділ тому, хто бачить
 * панель уперше, — а панель бачать двоє, і обидва знають, що тут робиться.
 * Щодня ж цей абзац коштував першого екрана: на телефоні підпис із трьох
 * рядків відсовував саму роботу за межі видимого.
 *
 * Тому й пропа немає, а не просто ніхто її не передає: інакше вона
 * повернулася б у наступному розділі, який хтось додасть.
 */
export function AdminHead({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
          {title}
        </h1>
      </div>
      {action}
    </div>
  );
}

export function StatTile({
  icon: Icon,
  label,
  value,
  tone = "ink",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: "ink" | "accent" | "success" | "warning" | "danger";
}) {
  const toneCls = {
    ink: "text-ink",
    accent: "text-accent",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  }[tone];
  return (
    <div className="rounded-lg surface-1 p-4">
      <Icon className={cn("size-4", toneCls)} />
      <p className={cn("tnum mt-2 font-mono text-2xl font-bold", toneCls)}>
        {value}
      </p>
      <p className="mt-0.5 text-xs text-ink-subtle">{label}</p>
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "surface-1 overflow-hidden rounded-xl",
        className,
      )}
    >
      {title && (
        <div className="flex items-center justify-between gap-2 shadow-[0_1px_0_0_color-mix(in_oklch,var(--ink)_7%,transparent)] px-4 py-3">
          <h2 className="text-sm font-bold text-ink">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
