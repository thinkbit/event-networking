import type { ReactNode } from "react";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
    <Table label={label} minWidth={720}>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Job title</TableHead>
          <TableHead>Company</TableHead>
          <TableHead>How met</TableHead>
          <TableHead>Shared note</TableHead>
          {noteColumn && <TableHead>{noteColumn.header}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((lead) => (
          <TableRow key={lead.id} className="align-top">
            <TableCell className="font-medium">{lead.name}</TableCell>
            <TableCell>{lead.jobTitle || <span className="text-muted-foreground">Not given</span>}</TableCell>
            <TableCell>{lead.company || <span className="text-muted-foreground">Not given</span>}</TableCell>
            <TableCell>{LEAD_MET_VIA_LABEL[lead.metVia]}</TableCell>
            <TableCell className="max-w-xs break-words whitespace-pre-wrap">
              {lead.sharedNote ?? <span className="text-muted-foreground">No note shared</span>}
            </TableCell>
            {noteColumn && <TableCell className="max-w-xs">{noteColumn.cell(lead)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
