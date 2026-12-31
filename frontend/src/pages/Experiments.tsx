import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, FlaskConical } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Empty, Input, Loading, PageHeader, Tabs } from "../components/ui";
import { api } from "../services/api";
import type { ExperimentSummary } from "../types";

export function AvailabilityBadge({ value }: { value: string }) {
  return value === "available" ? (
    <Badge tone="success" title="A sensor in the kit acquires this signal; bench validation is still required">Kit sensor available</Badge>
  ) : (
    <Badge title="The kit has no sensor for this yet; the guide explains the method and it can be practised in the Simulation Lab">No kit sensor yet</Badge>
  );
}

export default function Experiments() {
  const [filter, setFilter] = useState<"all" | "available" | "pending">("all");
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["experiments"], queryFn: () => api<ExperimentSummary[]>("/experiments") });
  const done = useQuery({
    queryKey: ["progress"],
    queryFn: () => api<{ activities: { activity: string; ref: string }[] }>("/learning/progress"),
  });
  const completed = new Set(done.data?.activities.filter((a) => a.activity === "experiment").map((a) => a.ref));
  const items = (list.data ?? []).filter((e) => (filter === "all" || e.availability === filter) && `${e.title} ${e.objective}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader title="Biomedical Experiments" subtitle="Fourteen measurement modules. Each guide explains how the signal is acquired with the sensor kit; modules without a kit sensor yet can be practised in the Simulation Lab." icon={FlaskConical} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Tabs value={filter} onChange={setFilter} items={[{ value: "all", label: "All" }, { value: "available", label: "Kit sensor available" }, { value: "pending", label: "No kit sensor yet" }]} />
        <Input className="max-w-xs" placeholder="Search experiments" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search experiments" />
      </div>
      {list.isLoading ? (
        <Loading rows={6} />
      ) : items.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((e) => (
            <Link key={e.code} to={`/experiments/${e.code}`} className="glass group flex flex-col gap-2 rounded-2xl border border-line p-4 transition-colors hover:border-accent/60">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold group-hover:text-accent">{e.title}</h2>
                {completed.has(e.code) && <CheckCircle2 className="size-5 shrink-0 text-emerald" aria-label="Completed" />}
              </div>
              <p className="line-clamp-2 text-sm text-mute">{e.objective}</p>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                <Badge>{e.channel}</Badge>
                <AvailabilityBadge value={e.availability} />
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Empty title="No experiments match" />
      )}
    </>
  );
}
