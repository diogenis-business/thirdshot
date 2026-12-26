import { Search } from "lucide-react";
import { cn } from "@/lib/format";

export type FilterField =
  | { type: "search"; name: string; id: string; label: string; defaultValue?: string; placeholder?: string }
  | {
      type: "select";
      name: string;
      id: string;
      label: string;
      defaultValue?: string;
      /** Full option list, including the "All ..." option (value ""). */
      options: Array<{ value: string; label: string }>;
    };

type Props = {
  action: string;
  fields: FilterField[];
  /** Column layout: "two" (2 fields), "four" (3 fields), "six" (5 fields). Defaults from the field count. */
  layout?: "two" | "four" | "six";
  role?: "search";
  submitLabel?: string;
};

const layoutFor = (count: number): Props["layout"] => (count === 2 ? "two" : count === 3 ? "four" : count === 5 ? "six" : undefined);

/** Shared filter bar for list pages. Plain GET form: the Filter button (or Enter) reloads the page with the chosen filters. */
export function FilterBar({ action, fields, layout = layoutFor(fields.length), role = "search", submitLabel = "Filter" }: Props) {
  return (
    <div className="filter-panel">
      <form method="get" action={action} className={cn("search-bar", layout)} role={role}>
        {fields.map((f) => (
          <div className="search-cell" key={f.name}>
            <label htmlFor={f.id}>{f.label}</label>
            {f.type === "search" ? (
              <input id={f.id} name={f.name} type="search" defaultValue={f.defaultValue} placeholder={f.placeholder} />
            ) : (
              <select id={f.id} name={f.name} defaultValue={f.defaultValue}>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
        <div className="search-submit">
          <button type="submit" className="btn btn-primary">
            <Search size={16} /> {submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
