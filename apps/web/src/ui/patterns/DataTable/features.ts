import { rowSelectionFeature, rowSortingFeature, tableFeatures } from '@tanstack/react-table';

// Table 9 is the engine: row model, sorting state, selection state. The markup is ours.
export const features = tableFeatures({ rowSortingFeature, rowSelectionFeature });
export type Features = typeof features;
