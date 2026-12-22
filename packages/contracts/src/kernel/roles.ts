import { z } from 'zod';

/** Roles of a member in a workspace (docs/security.md §4). */
export const WORKSPACE_ROLES = ['owner', 'member', 'readonly'] as const;
export const workspaceRoleSchema = z.enum(WORKSPACE_ROLES);
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

/**
 * What a route or action needs inside a workspace.
 * - `read`: see data
 * - `export_year`: create the yearly export (also for auditors with `readonly`)
 * - `write`: daily work – invoices, receipts, bank, contacts
 * - `manage`: members, mailbox and other secrets, full export, year closing, number ranges,
 *   tax status
 */
export const PERMISSIONS = ['read', 'export_year', 'write', 'manage'] as const;
export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

/** The single source for "which role may what" – used by API and interface alike. */
export const ROLE_PERMISSIONS: Readonly<Record<WorkspaceRole, readonly Permission[]>> = {
  owner: ['read', 'export_year', 'write', 'manage'],
  member: ['read', 'export_year', 'write'],
  readonly: ['read', 'export_year'],
};

export function roleAllows(role: WorkspaceRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * What an API token may do. A token never exceeds the role of its user:
 * a call needs the route's scope on the token AND the route's permission in the user's role.
 * - `read`: see data
 * - `draft`: create and change drafts, contacts and products, upload receipts
 * - `finalize`: finalize and cancel documents (cannot be undone)
 * - `send`: send documents by mail
 * - `bank`: payment accounts, bank imports, transactions and their allocation
 */
export const TOKEN_SCOPES = ['read', 'draft', 'finalize', 'send', 'bank'] as const;
export const tokenScopeSchema = z.enum(TOKEN_SCOPES);
export type TokenScope = z.infer<typeof tokenScopeSchema>;
