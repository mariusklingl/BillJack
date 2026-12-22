// What other web modules may use from the allocation: the card with the allocations of a bank
// line, an invoice or a receipt (their pages show it).
export { allocationModule } from './module.ts';
export { AllocationCard, type AllocationCardProps } from './components/AllocationCard.tsx';
export type { AllocationOwner } from './components/AllocationList.tsx';
