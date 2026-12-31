/* Design-system primitives in the shadcn/ui style (cva variants + tailwind-merge). */
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { Info, Loader2, type LucideIcon } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { twMerge } from "tailwind-merge";

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

const button = cva(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 select-none",
  {
    variants: {
      variant: {
        primary: "bg-accent text-on-accent shadow-sm hover:bg-accent-strong",
        secondary: "border border-line bg-panel-solid text-ink hover:bg-hover",
        ghost: "text-mute hover:bg-hover hover:text-ink",
        danger: "bg-danger text-white hover:opacity-90",
        success: "bg-emerald text-on-emerald hover:opacity-90",
      },
      size: { sm: "min-h-9 px-3 text-xs", md: "", lg: "min-h-13 px-6 text-base", icon: "w-11 px-0" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {
  loading?: boolean;
  icon?: LucideIcon;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, loading, icon: Icon, children, disabled, type = "button", ...props }, ref) => (
    <button ref={ref} type={type} className={cn(button({ variant, size }), className)} disabled={disabled || loading} {...props}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" aria-hidden /> : null}
      {children}
    </button>
  ),
);
Button.displayName = "Button";

export function Card({ className, children, title, actions, icon: Icon }: { className?: string; children?: ReactNode; title?: ReactNode; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    // "card": see index.css — cards that share a grid row end up the same height.
    <section className={cn("card rounded-2xl border border-line bg-panel p-5 shadow-card", className)}>
      {(title || actions) && (
        <header className="mb-3 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            {Icon && <Icon className="size-4 text-accent" aria-hidden />}
            {title}
          </h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      {children}
    </section>
  );
}

const badge = cva("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "border-line bg-bg-2 text-mute",
      accent: "border-accent/30 bg-accent/8 text-accent",
      success: "border-emerald/30 bg-emerald/8 text-emerald",
      warn: "border-warn/30 bg-warn/8 text-warn",
      danger: "border-danger/30 bg-danger/8 text-danger",
      sim: "border-sim/40 bg-sim/8 text-sim",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ tone, children, className, title }: VariantProps<typeof badge> & { children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cn(badge({ tone }), className)} title={title}>
      {children}
    </span>
  );
}

const field = "min-h-11 w-full rounded-xl border border-line bg-panel-solid px-3 text-sm text-ink placeholder:text-mute/70 focus:border-accent focus:ring-2 focus:ring-accent/15 focus:outline-none";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(field, className)} {...p} />
));
Input.displayName = "Input";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn(field, "min-h-24 py-2", className)} {...p} />
));
Textarea.displayName = "Textarea";

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => (
  <select ref={ref} className={cn(field, "pr-8", className)} {...p} />
));
Select.displayName = "Select";

export function Label({ children, hint, error, className }: { children: ReactNode; hint?: string; error?: string; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-1.5 text-xs font-medium text-mute", className)}>
      {children}
      {hint && !error && <span className="font-normal text-mute/80">{hint}</span>}
      {error && <span className="font-normal text-danger">{error}</span>}
    </label>
  );
}

export function PageHeader({ title, subtitle, actions, icon: Icon }: { title: string; subtitle?: string; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-ink">
          {Icon && <Icon className="size-6 text-accent" aria-hidden />}
          {title}
        </h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm text-mute">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon: Icon = Info, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line px-4 py-10 text-center">
      <Icon className="size-8 text-mute" aria-hidden />
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-md text-sm text-mute">{children}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-bg-2", className)} />;
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-14" />
      ))}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">{error instanceof Error ? error.message : String(error)}</p>;
}

export function Note({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "sim" }) {
  const styles = {
    info: "border-accent/20 bg-accent/5 text-ink",
    warn: "border-warn/30 bg-warn/8 text-ink",
    sim: "border-sim/30 bg-sim/8 text-ink",
  };
  return <div className={cn("rounded-xl border px-3 py-2 text-sm", styles[tone])}>{children}</div>;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 rounded-xl border border-line bg-bg-2 p-1">
      {items.map((i) => (
        <button
          key={i.value}
          role="tab"
          aria-selected={value === i.value}
          onClick={() => onChange(i.value)}
          className={cn("min-h-10 rounded-lg px-3 text-sm transition-colors", value === i.value ? "bg-panel-solid font-medium text-accent shadow-sm" : "text-mute hover:text-ink")}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 items-center gap-3 text-sm text-ink disabled:opacity-50"
    >
      <span className={cn("relative h-6 w-11 rounded-full transition-colors", checked ? "bg-accent" : "bg-line")}>
        <span className={cn("absolute top-1 size-4 rounded-full bg-white shadow-sm transition-all", checked ? "left-6" : "left-1")} />
      </span>
      {label}
    </button>
  );
}

export function Slider({ label, value, min, max, step = 1, unit, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label className="block text-xs text-mute">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="font-mono text-ink">
          {value}
          {unit ? ` ${unit}` : ""}
        </span>
      </span>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-x-auto rounded-xl border border-line", className)}>
      <table className="w-full text-left text-sm">
        <thead className="bg-bg-2 text-xs uppercase tracking-wide text-mute">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-3 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b1f3a]/45 p-3" role="dialog" aria-modal aria-label={title} onClick={onClose}>
      <div className={cn("max-h-[94vh] w-full overflow-auto rounded-2xl border border-line bg-panel-solid p-5 shadow-xl", wide ? "max-w-6xl" : "max-w-lg")} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}
