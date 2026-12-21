export const crmViews=['buy_replies','matches_unsent','followups_due'] as const;
export type CrmView=(typeof crmViews)[number];
export type CrmCoverage={view:CrmView;state:'verified'|'partial'|'unavailable';detail:string;total?:number};
export type CrmRow={
 id:string;view:CrmView;title:string;party?:string;status:string;summary:string;
 evidenceUrl:string;observedAt:string;dueAt?:string;
};
export type CrmContact=Omit<CrmRow,'view'|'dueAt'|'party'>;
export type CrmContacts={coverage:Omit<CrmCoverage,'view'|'total'>&{candidateCount?:number};rows:CrmContact[]};
export type CrmSnapshot={state:'ready';checkedAt:string;coverage:CrmCoverage[];rows:CrmRow[];contacts?:CrmContacts};
