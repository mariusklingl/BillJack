// Einstellungen → API und Integrationen (7.2): API tokens for everybody (their own), webhooks for
// owners, and how to connect an MCP client. The address of this instance comes from the browser,
// never from the build.
import { useCan } from '../../../api/index.ts';
import { Card, CodeActions, CodeBox, toast } from '../../../ui/index.ts';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { apiAccessText } from './api-access.messages.ts';
import { TokensCard } from './TokensCard.tsx';
import { WebhooksCard } from './WebhooksCard.tsx';

export function ApiAccessPage() {
  const manage = useCan('manage');
  return (
    <SettingsFrame title={apiAccessText('title')} lead={apiAccessText('lead')}>
      <TokensCard />
      {manage ? <WebhooksCard /> : null}
      <McpCard />
    </SettingsFrame>
  );
}

/** The MCP client configuration for this instance; the token is a placeholder, never filled in. */
export function mcpConfig(origin: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        billjack: {
          type: 'http',
          url: `${origin}/api/v1/mcp`,
          headers: { Authorization: `Bearer ${apiAccessText('mcpPlaceholder')}` },
        },
      },
    },
    null,
    2,
  );
}

function McpCard() {
  const origin = window.location.origin;
  const config = mcpConfig(origin);
  return (
    <Card title={apiAccessText('mcpTitle')}>
      <Card.Section>
        <p className="m-0 text-muted">{apiAccessText('mcpText')}</p>
        <ol className="m-0 flex flex-col gap-2 pl-5">
          <li>{apiAccessText('mcpStep1')}</li>
          <li>{apiAccessText('mcpStep2')}</li>
          <li>{apiAccessText('mcpStep3')}</li>
        </ol>
        <CodeBox title={apiAccessText('mcpConfig')} headingLevel={3}>
          <pre className="text-code m-0 overflow-x-auto whitespace-pre">{config}</pre>
          <CodeActions
            copyText={config}
            copyLabel={apiAccessText('copy')}
            copiedLabel={apiAccessText('copied')}
            onCopyFailed={() => {
              toast({ tone: 'critical', title: apiAccessText('copyFailed') });
            }}
          />
        </CodeBox>
        <p className="m-0 text-muted">
          {apiAccessText('apiText')}{' '}
          <a href={`${origin}/api/v1/openapi.json`} target="_blank" rel="noreferrer">
            {`${origin}/api/v1/openapi.json`}
          </a>
        </p>
      </Card.Section>
    </Card>
  );
}
