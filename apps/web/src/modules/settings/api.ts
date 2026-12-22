// The calls of the settings routes (`/api/v1/settings`) and the queries built on them. Every
// answer is read against the schema of packages/contracts (`readJson`).
import {
  companyBankDetailSchema,
  companyBankDetailsResponseSchema,
  companyProfileSchema,
  inviteMemberResponseSchema,
  layoutSettingsSchema,
  memberSchema,
  membersResponseSchema,
  numberSequenceSchema,
  numberSequencesResponseSchema,
  settingsChangesResponseSchema,
  taxStatusPeriodSchema,
  taxStatusResponseSchema,
  textTemplateSchema,
  textTemplatesResponseSchema,
  unitsResponseSchema,
  type NumberSequenceType,
  type TextTemplateKind,
  type WorkspaceRole,
  type createTextTemplateRequestSchema,
  type inviteMemberRequestSchema,
  type replaceUnitsRequestSchema,
  type updateLayoutSettingsRequestSchema,
  type updateTextTemplateRequestSchema,
  type SettingsArea,
  type companyBankDetailRequestSchema,
  type createTaxStatusPeriodRequestSchema,
  type updateCompanyProfileRequestSchema,
  type updateNumberSequenceRequestSchema,
} from '@billjack/contracts';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import type { z } from 'zod';
import { readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';

type CompanyInput = z.output<typeof updateCompanyProfileRequestSchema>;
type BankInput = z.output<typeof companyBankDetailRequestSchema>;
type TaxInput = z.output<typeof createTaxStatusPeriodRequestSchema>;
type SequenceInput = z.output<typeof updateNumberSequenceRequestSchema>;
type TemplateInput = z.output<typeof createTextTemplateRequestSchema>;
type TemplateUpdate = z.output<typeof updateTextTemplateRequestSchema>;
type LayoutInput = z.output<typeof updateLayoutSettingsRequestSchema>;
type UnitsInput = z.output<typeof replaceUnitsRequestSchema>;
type InviteInput = z.output<typeof inviteMemberRequestSchema>;

export const settingsKey = ['settings'] as const;

export function createSettingsApi(client: ApiClient) {
  const settings = client.api.v1.settings;
  const workspace = client.api.v1.workspace;
  return {
    company: {
      get: async () => readJson(await settings.company.$get(), companyProfileSchema),
      save: async (json: CompanyInput) =>
        readJson(await settings.company.$put({ json }), companyProfileSchema),
      uploadLogo: async (file: File) =>
        readJson(await settings.company.logo.$put({ form: { file } }), companyProfileSchema),
      removeLogo: async () => readJson(await settings.company.logo.$delete(), companyProfileSchema),
    },
    bankDetails: {
      list: async () =>
        readJson(await settings['bank-details'].$get(), companyBankDetailsResponseSchema),
      create: async (json: BankInput) =>
        readJson(await settings['bank-details'].$post({ json }), companyBankDetailSchema),
      update: async (id: string, json: BankInput) =>
        readJson(
          await settings['bank-details'][':id'].$patch({ param: { id }, json }),
          companyBankDetailSchema,
        ),
      remove: async (id: string) =>
        readEmpty(await settings['bank-details'][':id'].$delete({ param: { id } })),
    },
    taxStatus: {
      get: async () => readJson(await settings['tax-status'].$get(), taxStatusResponseSchema),
      create: async (json: TaxInput) =>
        readJson(await settings['tax-status'].$post({ json }), taxStatusPeriodSchema),
    },
    numberSequences: {
      list: async () =>
        readJson(await settings['number-sequences'].$get(), numberSequencesResponseSchema),
      change: async (type: NumberSequenceType, json: SequenceInput) =>
        readJson(
          await settings['number-sequences'][':type'].$put({ param: { type }, json }),
          numberSequenceSchema,
        ),
    },
    textTemplates: {
      list: async (kind?: TextTemplateKind) =>
        readJson(
          await settings['text-templates'].$get({ query: kind ? { kind } : {} }),
          textTemplatesResponseSchema,
        ),
      create: async (json: TemplateInput) =>
        readJson(await settings['text-templates'].$post({ json }), textTemplateSchema),
      update: async (id: string, json: TemplateUpdate) =>
        readJson(
          await settings['text-templates'][':id'].$patch({ param: { id }, json }),
          textTemplateSchema,
        ),
      remove: async (id: string) =>
        readEmpty(await settings['text-templates'][':id'].$delete({ param: { id } })),
      makeDefault: async (id: string) =>
        readJson(
          await settings['text-templates'][':id'].default.$post({ param: { id } }),
          textTemplateSchema,
        ),
    },
    layout: {
      get: async () => readJson(await settings.layout.$get(), layoutSettingsSchema),
      save: async (json: LayoutInput) =>
        readJson(await settings.layout.$put({ json }), layoutSettingsSchema),
    },
    units: {
      list: async () => readJson(await settings.units.$get(), unitsResponseSchema),
      replace: async (json: UnitsInput) =>
        readJson(await settings.units.$put({ json }), unitsResponseSchema),
    },
    members: {
      list: async () => readJson(await workspace.members.$get(), membersResponseSchema),
      invite: async (json: InviteInput) =>
        readJson(await workspace.invitations.$post({ json }), inviteMemberResponseSchema),
      revokeInvitation: async (id: string) =>
        readEmpty(await workspace.invitations[':id'].$delete({ param: { id } })),
      changeRole: async (userId: string, role: WorkspaceRole) =>
        readJson(
          await workspace.members[':userId'].$patch({ param: { userId }, json: { role } }),
          memberSchema,
        ),
      remove: async (userId: string) =>
        readEmpty(await workspace.members[':userId'].$delete({ param: { userId } })),
    },
    changes: {
      page: async (area: SettingsArea | undefined, cursor: string | undefined) =>
        readJson(
          await settings.changes.$get({
            query: {
              limit: '50',
              ...(area ? { area } : {}),
              ...(cursor ? { cursor } : {}),
            },
          }),
          settingsChangesResponseSchema,
        ),
    },
  };
}

export type SettingsApi = ReturnType<typeof createSettingsApi>;

export function useSettingsApi(): SettingsApi {
  const client = useApiClient();
  return useMemo(() => createSettingsApi(client), [client]);
}

/** A change of one area can alter the banner of the company page and the change log. */
const refresh = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: settingsKey });

export function useCompanyQuery() {
  const api = useSettingsApi();
  return useQuery({ queryKey: [...settingsKey, 'company'], queryFn: api.company.get });
}

export function useBankDetailsQuery() {
  const api = useSettingsApi();
  return useQuery({ queryKey: [...settingsKey, 'bank-details'], queryFn: api.bankDetails.list });
}

export function useTaxStatusQuery() {
  const api = useSettingsApi();
  return useQuery({ queryKey: [...settingsKey, 'tax-status'], queryFn: api.taxStatus.get });
}

export function useNumberSequencesQuery() {
  const api = useSettingsApi();
  return useQuery({
    queryKey: [...settingsKey, 'number-sequences'],
    queryFn: api.numberSequences.list,
  });
}

export function useTextTemplatesQuery() {
  const api = useSettingsApi();
  return useQuery({
    queryKey: [...settingsKey, 'text-templates'],
    queryFn: () => api.textTemplates.list(),
  });
}

export function useLayoutQuery() {
  const api = useSettingsApi();
  return useQuery({ queryKey: [...settingsKey, 'layout'], queryFn: api.layout.get });
}

export function useUnitsQuery() {
  const api = useSettingsApi();
  return useQuery({ queryKey: [...settingsKey, 'units'], queryFn: api.units.list });
}

export function useMembersQuery() {
  const api = useSettingsApi();
  return useQuery({ queryKey: [...settingsKey, 'members'], queryFn: api.members.list });
}

export function useChangesQuery(area: SettingsArea | undefined) {
  const api = useSettingsApi();
  return useInfiniteQuery({
    queryKey: [...settingsKey, 'changes', area ?? 'all'],
    queryFn: ({ pageParam }) => api.changes.page(area, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** One hook per change: runs the call, then refreshes every settings query. */
export function useSettingsMutation<Variables, Result>(
  run: (api: SettingsApi, variables: Variables) => Promise<Result>,
) {
  const api = useSettingsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: Variables) => run(api, variables),
    onSuccess: () => refresh(queryClient),
  });
}
