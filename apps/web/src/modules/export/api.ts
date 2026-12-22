// The calls of the export: the jobs, starting one, and the download. The
// archive is fetched in two steps – a short-lived address for this session, then the file with a
// POST that works once – and handed to the browser as a download; nothing is kept.
import {
  createFullExportRequestSchema,
  exportDownloadTicketSchema,
  exportJobListResponseSchema,
  exportJobSchema,
  type ExportJob,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const EXPORT_KEY = ['export'] as const;
/** While a job is queued or running the list is asked again. */
export const POLL_MS = 2000;

export function jobsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...EXPORT_KEY, 'jobs'] as const,
    queryFn: async () =>
      readJson(await client.api.v1.export.jobs.$get({}), exportJobListResponseSchema),
    refetchInterval: (query) =>
      query.state.data?.items.some((job) => job.status === 'queued' || job.status === 'running')
        ? POLL_MS
        : false,
  });
}

export function useStartFull() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<ExportJob> =>
      readJson(
        await client.api.v1.export.full.$post({ json: createFullExportRequestSchema.parse({}) }),
        exportJobSchema,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: EXPORT_KEY }),
  });
}

export function useStartTaxYear() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (year: number): Promise<ExportJob> =>
      readJson(await client.api.v1.export['tax-year'].$post({ json: { year } }), exportJobSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: EXPORT_KEY }),
  });
}

/** Gives the browser the bytes as a file; the object address lives only for this click. */
function saveAs(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function useDownload() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (job: ExportJob): Promise<void> => {
      const ticket = await readJson(
        await client.api.v1.export.jobs[':id'].ticket.$post({ param: { id: job.id } }),
        exportDownloadTicketSchema,
      );
      const response = await client.api.v1.export.download[':ticket'].$post({
        param: { ticket: ticket.url.slice(ticket.url.lastIndexOf('/') + 1) },
      });
      if (!response.ok)
        throw new ApiError({ code: 'EXPORT_TICKET_INVALID', status: response.status });
      saveAs(
        await response.blob(),
        job.kind === 'full' ? 'billjack-export.zip' : `billjack-${String(job.year)}.zip`,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: EXPORT_KEY }),
  });
}
