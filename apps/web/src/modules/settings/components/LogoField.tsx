import type { CompanyProfile } from '@billjack/contracts';
import { MAX_LOGO_BYTES } from '@billjack/contracts';
import { useState } from 'react';
import {
  Banner,
  Button,
  FormField,
  UploadZone,
  toast,
  type RejectedFile,
  type UploadFile,
} from '../../../ui/index.ts';
import { isApiError } from '../../../api/index.ts';
import { useSettingsMutation } from '../api.ts';
import { settingsText } from '../settings.messages.ts';

const LOGO_ACCEPT = { 'image/png': ['.png'], 'image/jpeg': ['.jpg', '.jpeg'] };

// The rejection texts of UploadZone speak of receipts; the field shows its own error text.

/** The logo: current image with a remove action, and a drop zone for a new one (SET-01). */
export function LogoField({ profile, canManage }: { profile: CompanyProfile; canManage: boolean }) {
  const [problem, setProblem] = useState<string | null>(null);
  const upload = useSettingsMutation((api, file: File) => api.company.uploadLogo(file));
  const remove = useSettingsMutation((api, _: void) => api.company.removeLogo());
  const uploading: UploadFile[] = upload.isPending
    ? [
        {
          id: 'logo',
          name: upload.variables?.name ?? '',
          size: upload.variables?.size ?? 0,
          state: 'uploading',
        },
      ]
    : [];

  const onFiles = (accepted: File[], rejected: RejectedFile[]) => {
    setProblem(null);
    const [file] = accepted;
    if (rejected.length > 0 || !file) {
      setProblem(
        rejected.some((item) => item.file.size > MAX_LOGO_BYTES)
          ? settingsText('logoTooLarge')
          : settingsText('logoWrongType'),
      );
      return;
    }
    upload.mutate(file, {
      onSuccess: () => {
        toast({ tone: 'positive', title: settingsText('logoUploaded') });
      },
      onError: (error) => {
        setProblem(
          settingsText(
            isApiError(error) && error.code === 'PAYLOAD_TOO_LARGE'
              ? 'logoTooManyPixels'
              : 'logoFailed',
          ),
        );
      },
    });
  };

  return (
    <FormField label={settingsText('logo')} className="col-span-full">
      <div className="flex flex-col gap-3">
        {problem ? <Banner variant="inline" tone="critical" title={problem} /> : null}
        {profile.logo ? (
          <div className="flex items-center gap-4">
            <img
              src={`/api/v1/settings/company/logo?v=${profile.logo.id}`}
              alt={settingsText('logoAlt', { name: profile.name ?? '' })}
              className="max-h-16 max-w-field-min rounded-control border-hairline border-line"
            />
            <span className="text-meta text-muted">{profile.logo.name}</span>
            {canManage ? (
              <Button
                variant="secondary"
                size="sm"
                loading={remove.isPending}
                onClick={() => {
                  remove.mutate(undefined, {
                    onSuccess: () => {
                      toast({ tone: 'positive', title: settingsText('logoRemoved') });
                    },
                  });
                }}
              >
                {settingsText('logoRemove')}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="text-body m-0 text-muted">{settingsText('logoNone')}</p>
        )}
        {canManage ? (
          <UploadZone
            variant="compact"
            accept={LOGO_ACCEPT}
            maxSize={MAX_LOGO_BYTES}
            hint={settingsText('logoHint')}
            files={uploading}
            onFiles={onFiles}
          />
        ) : null}
      </div>
    </FormField>
  );
}
