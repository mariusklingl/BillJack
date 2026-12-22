import type { CompanyRequirement } from '@billjack/contracts';
import { Link } from '@tanstack/react-router';
import { useCan } from '../../../api/index.ts';
import { Banner, Button } from '../../../ui/index.ts';
import { useCompanyQuery } from '../api.ts';
import { BankDetailsSection } from '../components/BankDetailsSection.tsx';
import { CompanyForm } from '../components/CompanyForm.tsx';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { settingsText } from '../settings.messages.ts';

const MISSING_TEXT = {
  name: 'missingName',
  address: 'missingAddress',
  tax_id: 'missingTaxId',
  tax_status: 'missingTaxStatus',
} as const satisfies Record<CompanyRequirement, string>;

/** Unternehmen (SCR-70): profile, logo, bank details and private accounts. */
export function CompanyPage() {
  const company = useCompanyQuery();
  const canManage = useCan('manage');
  return (
    <SettingsFrame title={settingsText('companyTitle')} lead={settingsText('companyLead')}>
      <QueryBoundary query={company}>
        {(profile) => (
          <>
            {!canManage ? (
              <Banner tone="info" title={settingsText('readOnlyTitle')}>
                {settingsText('readOnlyText')}
              </Banner>
            ) : null}
            {profile.missing.length > 0 ? (
              <Banner
                tone="warning"
                title={settingsText('missingTitle')}
                action={
                  profile.missing.includes('tax_status') ? (
                    <Button variant="secondary" size="sm" asChild>
                      <Link to="/settings/tax-status">{settingsText('missingGoToTaxStatus')}</Link>
                    </Button>
                  ) : undefined
                }
              >
                {settingsText('missingText', {
                  items: profile.missing.map((item) => settingsText(MISSING_TEXT[item])).join(', '),
                })}
              </Banner>
            ) : null}
            <CompanyForm profile={profile} canManage={canManage} />
            <BankDetailsSection canManage={canManage} />
          </>
        )}
      </QueryBoundary>
    </SettingsFrame>
  );
}
