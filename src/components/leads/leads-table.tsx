import type { ReactNode } from "react";

import { ScrollRegion } from "@/components/scroll-region";
import { LEAD_MET_VIA_LABEL, type Lead } from "@/lib/domain/leads";

type LeadsTableProps = {
  rows: readonly Lead[];
  /** Names the table for screen readers ("Leads of Sample Cloud Sponsor"). */
  label: string;
  /** Extra column for the sponsor's own page: their note and the sharing switch for that lead. */
  noteColumn?: { header: string; cell: (lead: Lead) => ReactNode };
};

/**
 * One row per lead: name, job title, company, how they met, and the note the sponsor chose to share.
 * There is no email column on purpose: neither this page nor the CSV carries one.
 */
export function LeadsTable({ rows, label, noteColumn }: LeadsTableProps) {
  return (
    <ScrollRegion label={label}>
      <table className="w-full min-w-[720px] text-sm">
        <caption className="sr-only">{label}</caption>
        <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">Name</th>
            <th scope="col" className="px-4 py-3 font-medium">Job title</th>
            <th scope="col" className="px-4 py-3 font-medium">Company</th>
            <th scope="col" className="px-4 py-3 font-medium">How met</th>
            <th scope="col" className="px-4 py-3 font-medium">Shared note</th>
            {noteColumn && <th scope="col" className="px-4 py-3 font-medium">{noteColumn.header}</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((lead) => (
            <tr key={lead.id} className="align-top">
              <th scope="row" className="px-4 py-3 text-left font-medium">{lead.name}</th>
              <td className="px-4 py-3">{lead.jobTitle || <span className="text-muted-foreground">Not given</span>}</td>
              <td className="px-4 py-3">{lead.company || <span className="text-muted-foreground">Not given</span>}</td>
              <td className="px-4 py-3">{LEAD_MET_VIA_LABEL[lead.metVia]}</td>
              <td className="max-w-xs px-4 py-3 break-words whitespace-pre-wrap">
                {lead.sharedNote ?? <span className="text-muted-foreground">No note shared</span>}
              </td>
              {noteColumn && <td className="max-w-xs px-4 py-3">{noteColumn.cell(lead)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
