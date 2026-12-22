// What other modules may use from the dashboard: the worklist as data (for the MCP tool and
// tests). The entries themselves come from the manifests of the modules (`workItems`).
export { collectWorkItems, compareWorkItems } from './work-items.ts';
export { overview } from './service.ts';
