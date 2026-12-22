// What other web modules and the shell may use from the search: the hits for the command
// palette, the timeline of a record and the document list of a contact.
export { searchModule } from './module.ts';
export { SearchResultGroups, type SearchResultGroupsProps } from './SearchResultGroups.tsx';
export { ActivityTimeline, type ActivityTimelineProps } from './ActivityTimeline.tsx';
export { ContactDocuments, type ContactDocumentsProps } from './ContactDocuments.tsx';
export type { Target as SearchTarget } from './hits.ts';
