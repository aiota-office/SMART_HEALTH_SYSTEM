import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, Download } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Loading, Note, PageHeader, Table } from "../components/ui";
import { api } from "../services/api";
import type { ComplianceItem } from "../types";
import { saveBlob, toCsv } from "../utils/measure";

const STATUS: Record<ComplianceItem["status"], { label: string; tone: "success" | "warn" | "danger" | "accent" | "neutral" | "sim" }> = {
  meets: { label: "Meets specification", tone: "success" },
  partial: { label: "Partially meets", tone: "warn" },
  does_not_meet: { label: "Does not meet", tone: "danger" },
  pending: { label: "Pending verification", tone: "accent" },
  clarification: { label: "Client clarification required", tone: "sim" },
  upgrade: { label: "Hardware upgrade required", tone: "neutral" },
};

export function StatusBadge({ status }: { status: ComplianceItem["status"] }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}

export default function Compliance() {
  const { data, isLoading } = useQuery({ queryKey: ["compliance"], queryFn: () => api<ComplianceItem[]>("/compliance") });
  const [filter, setFilter] = useState<string>("all");
  const rows = (data ?? []).filter((r) => filter === "all" || r.status === filter);
  const counts = Object.fromEntries(Object.keys(STATUS).map((s) => [s, (data ?? []).filter((r) => r.status === s).length]));

  return (
    <>
      <PageHeader
        title="Sensor Specification Compliance"
        subtitle="How the procured hardware compares with the client's technical specification. No resolution is claimed that the hardware does not have."
        icon={ClipboardCheck}
        actions={<Button size="sm" icon={Download} disabled={!data} onClick={() => saveBlob(new Blob([toCsv([["Requirement", "Status", "Provided", "Action"], ...(data ?? []).map((r) => [r.requirement, STATUS[r.status].label, r.provided, r.action])])], { type: "text/csv" }), "aiota-compliance.csv")}>Export CSV</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <button className={`min-h-10 rounded-xl border px-3 text-sm ${filter === "all" ? "border-accent text-accent" : "border-line text-mute"}`} onClick={() => setFilter("all")}>All ({data?.length ?? 0})</button>
        {Object.entries(STATUS).map(([k, v]) => (
          <button key={k} className={`min-h-10 rounded-xl border px-3 text-sm ${filter === k ? "border-accent text-accent" : "border-line text-mute"}`} onClick={() => setFilter(k)}>
            {v.label} ({counts[k] ?? 0})
          </button>
        ))}
      </div>
      {isLoading ? <Loading rows={8} /> : (
        <Table head={["Requirement", "Status", "What the planned hardware provides", "Limitation or required action"]}>
          {rows.map((r) => (
            <tr key={r.requirement} className="align-top">
              <td className="px-3 py-2.5 font-medium">{r.requirement}</td>
              <td className="px-3 py-2.5"><StatusBadge status={r.status} /></td>
              <td className="px-3 py-2.5 text-mute">{r.provided}</td>
              <td className="px-3 py-2.5">{r.action}</td>
            </tr>
          ))}
        </Table>
      )}
      <div className="mt-4">
        <Note tone="warn">
          Statuses reflect the procurement list and datasheets. Items marked “Pending verification” need bench testing on the delivered hardware before they can be marked as met.
        </Note>
      </div>
    </>
  );
}
