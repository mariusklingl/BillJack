// All imports with their original files (BNK-03), newest first.
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { Button, PageHeader, PageHeaderAside } from '../../ui/index.ts';
import { bankText } from './bank.messages.ts';
import { ImportsTable } from './components/ImportsTable.tsx';
import { CoverageSection } from './components/CoverageSection.tsx';
import { readCoverageYear, readListSearch } from './search-params.ts';

export function ImportHistoryPage() {
  const navigate = useNavigate();
  const raw: Record<string, unknown> = useSearch({ strict: false });
  const search = readListSearch(raw);
  const year = readCoverageYear(raw);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={bankText('historyTitle')}
        subtitle={bankText('historySubtitle')}
        aside={
          <PageHeaderAside
            actions={
              <Button
                variant="secondary"
                icon={ArrowLeft}
                onClick={() => {
                  void navigate({ to: '/bank' });
                }}
              >
                {bankText('historyBack')}
              </Button>
            }
          />
        }
      />
      <CoverageSection
        accountId={search.account}
        year={year}
        onYear={(next) => {
          void navigate({
            to: '/bank/imports',
            search: { ...(search.account ? { account: search.account } : {}), year: next },
            replace: true,
          });
        }}
        onImport={(accountId) => {
          void navigate({ to: '/bank/import', search: { account: accountId } });
        }}
      />
      <ImportsTable
        accountId={search.account}
        limit={50}
        emptyTitle={bankText('historyEmptyTitle')}
        emptyText={bankText('historyEmptyText')}
      />
    </div>
  );
}
