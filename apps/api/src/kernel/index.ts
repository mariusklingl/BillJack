// What modules use from the kernel. Import from here, not from the files behind it:
//   import { access, defineModule, files, validate } from '../../kernel/index.ts';
// Internals (pipeline, dispatcher, runtime, system scope) are not part of this surface.
export type {
  Actor,
  AppEnv,
  AuditMeta,
  Clock,
  Ctx,
  EnqueueOptions,
  EventHandler,
  ExportDocument,
  ExportSource,
  ExportTable,
  ExportYearRule,
  FilesService,
  JobDefinition,
  ModuleManifest,
  NumberingService,
  NumberSequenceType,
  ResealCount,
  ResealScope,
  RouteAccess,
  SealedSecret,
  SecretHolder,
  SecretsService,
  SessionCtx,
  StoreFileInput,
  SystemCtx,
  SystemJob,
  TokenPrincipal,
  WorkItemSource,
  WorkspaceJob,
  WorkspaceSteps,
  WorkspaceStepsJob,
} from './contract.ts';
export {
  AppError,
  conflict,
  forbidden,
  immutable,
  notFound,
  ruleViolation,
  type AppErrorDetails,
} from './errors.ts';
export { SQLSTATE_IMMUTABLE, sqlStateOf } from './http/error-response.ts';
export { isAllowedPublicPort, portOfUrl } from './net/address.ts';
export {
  contactOfRecord,
  listActivities,
  recordActivity,
  type ActivityInput,
} from './activities/index.ts';
export { access } from './http/access.ts';
export { issueApiToken, type IssuedToken } from './auth/tokens/token-format.ts';
export { forwardAsToken, tokenLogger, type ForwardedCall } from './auth/tokens/forward.ts';
export { validate } from './http/validate.ts';
export { requestLogger } from './http/request-logger.ts';
export type { Logger } from './logger.ts';
export {
  defineExportSource,
  defineModule,
  defineWorkItems,
  exportSourcesOf,
  secretHoldersOf,
  workItemSources,
  type DefinedModule,
} from './registry/registry.ts';
export {
  csvCell,
  csvDocument,
  csvNumber,
  decimal,
  type CsvOptions,
  type CsvValue,
} from './csv/index.ts';
export {
  exportColumnNames,
  readExportPage,
  toExportValue,
  type ExportPage,
  type ExportRow,
  type ExportValue,
} from './export/index.ts';
export { files } from './files/files-service.ts';
export { contentDisposition, fileResponse, fileResponseHeaders } from './files/delivery.ts';
export {
  numbering,
  type NumberingAdministration,
  type SequenceChange,
} from './numbering/numbering.ts';
export { secrets } from './crypto/secrets-service.ts';
export { defineSealedColumn, type SealedColumnDeclaration } from './crypto/sealed-column.ts';
export {
  listAuditEntries,
  verifyChain,
  type AuditPage,
  type ChainVerification,
} from './audit/audit-log.ts';
export {
  composeMessage,
  createMailInbox,
  createMailTransport,
  domainOf,
  isInternalAddress,
  mailPolicyFromEnv,
  MailTransportError,
  oneLine,
  STRICT_MAIL_POLICY,
  type FolderCursor,
  type FolderResult,
  type ImapClient,
  type ImapReader,
  type InboundAttachment,
  type InboundMail,
  type Lookup,
  type MailInbox,
  type MailInboxOptions,
  type MailPolicy,
  type MailServer,
  type MailTransport,
  type MailTransportOptions,
} from './mail/index.ts';
export {
  aiCapabilityRegister,
  aiPolicyFromEnv,
  AiProviderError,
  createClaudeProvider,
  runCapability,
  STRICT_AI_POLICY,
  type AiCapabilityDefinition,
  type AiPolicy,
  type AiProvider,
  type AiProviderConfig,
  type AiProviderFactory,
  type AiRunResult,
  type AiSuggestionDraft,
  type BankLineForAi,
  type CategorizationInput,
  type MatchAssistInput,
  type MatchCandidateForAi,
  type ReceiptExtractionInput,
  type ReceiptFileMime,
  type TextDraftInput,
} from './ai/index.ts';
export {
  NetTargetError,
  resolveHost,
  type NetTargetFailure,
  type ResolvedHost,
} from './net/address.ts';
export { systemLookup } from './mail/target.ts';
export { readingAs } from './ctx/unit-of-work.ts';
export {
  deliverToMember,
  enqueueToMember,
  findMailableMember,
  instanceUrl,
  MemberMailError,
  systemMailConfigured,
  type MailableMember,
  type MemberMailFailure,
} from './mailer/member-mail.ts';
