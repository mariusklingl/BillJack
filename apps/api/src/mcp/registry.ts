// All MCP tools, one line per module. A module that brings tools adds its list here.
import { allocationTools, reportTools, searchTools } from './tools/bookkeeping.ts';
import { contactTools } from './tools/contacts.ts';
import { dashboardTools } from './tools/dashboard.ts';
import { invoiceTools } from './tools/invoices.ts';
import { bankTools, openItemTools, receiptTools } from './tools/receipts.ts';
import type { McpTool } from './tool.ts';

export const MCP_TOOLS: readonly McpTool[] = [
  ...contactTools,
  ...invoiceTools,
  ...receiptTools,
  ...bankTools,
  ...openItemTools,
  ...searchTools,
  ...allocationTools,
  ...reportTools,
  ...dashboardTools,
];

const names = new Set<string>();
for (const tool of MCP_TOOLS) {
  if (!/^[a-z][a-z0-9_]{2,63}$/.test(tool.name)) throw new Error(`Invalid tool name ${tool.name}`);
  if (names.has(tool.name)) throw new Error(`Tool ${tool.name} is registered twice`);
  names.add(tool.name);
}
