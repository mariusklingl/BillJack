// Texts of the system mails: German, plain text, informal address like the interface.
// Names typed by users are inserted as text only – there is no template engine and no HTML.
import type { WorkspaceRole } from '@billjack/contracts';
import type { SystemMail } from './mailer.ts';

const SIGNATURE = '\n\n-- \nBillJack\nDiese Nachricht wurde automatisch verschickt.';

const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Inhaber',
  member: 'Mitglied',
  readonly: 'Nur lesen',
};

/** One line, without control characters – for names inserted into a mail text. */
function oneLine(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

export function invitationMail(input: {
  to: string;
  workspaceName: string;
  invitedByName: string;
  role: WorkspaceRole;
  acceptUrl: string;
  expiresAt: Date;
}): SystemMail {
  const until = input.expiresAt.toLocaleString('de-DE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'long',
    timeStyle: 'short',
  });
  return {
    to: input.to,
    subject: 'Einladung zu BillJack',
    text:
      [
        'Hallo,',
        '',
        `${oneLine(input.invitedByName)} lädt dich in den Arbeitsbereich „${oneLine(input.workspaceName)}“ ein (Rolle: ${ROLE_LABELS[input.role]}).`,
        '',
        'Über diesen Link nimmst du die Einladung an:',
        input.acceptUrl,
        '',
        `Der Link gilt bis ${until} Uhr und nur für diese E-Mail-Adresse.`,
        'Wenn du mit dieser Einladung nichts anfangen kannst, ignoriere diese Nachricht einfach.',
      ].join('\n') + SIGNATURE,
  };
}

export function passwordResetMail(input: { to: string; resetUrl: string }): SystemMail {
  return {
    to: input.to,
    subject: 'Passwort zurücksetzen',
    text:
      [
        'Hallo,',
        '',
        'für dein BillJack-Konto wurde ein neues Passwort angefordert.',
        'Über diesen Link legst du es fest:',
        input.resetUrl,
        '',
        'Der Link gilt 30 Minuten und nur ein einziges Mal. Danach wirst du auf allen Geräten abgemeldet.',
        'Wenn du das nicht warst, ignoriere diese Nachricht – dein Passwort bleibt unverändert.',
      ].join('\n') + SIGNATURE,
  };
}

export function newDeviceMail(input: {
  to: string;
  signedInAt: Date;
  userAgent: string | undefined;
  ipAddress: string;
}): SystemMail {
  const at = input.signedInAt.toLocaleString('de-DE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'long',
    timeStyle: 'short',
  });
  return {
    to: input.to,
    subject: 'Neue Anmeldung von einem unbekannten Gerät',
    text:
      [
        'Hallo,',
        '',
        `am ${at} Uhr hat sich jemand mit deinem Passwort und deinem zweiten Faktor bei BillJack angemeldet – von einem Gerät, das wir noch nicht kannten.`,
        '',
        `Gerät: ${oneLine(input.userAgent ?? 'unbekannt').slice(0, 200)}`,
        `IP-Adresse: ${oneLine(input.ipAddress)}`,
        '',
        'Warst du das, ist alles in Ordnung.',
        'Wenn nicht: Ändere sofort dein Passwort und melde dich unter Einstellungen › Sicherheit auf allen Geräten ab.',
      ].join('\n') + SIGNATURE,
  };
}

/**
 * Password right, code wrong: the password has very likely leaked. Deliberately without the
 * device or address of the attempt – both are chosen by whoever tried, and a mail is no place
 * for text a stranger can shape.
 */
export function secondFactorFailedMail(input: { to: string; attemptedAt: Date }): SystemMail {
  const at = input.attemptedAt.toLocaleString('de-DE', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'long',
    timeStyle: 'short',
  });
  return {
    to: input.to,
    subject: 'Anmeldeversuch mit deinem Passwort',
    text:
      [
        'Hallo,',
        '',
        `am ${at} Uhr hat sich jemand mit deinem Passwort bei BillJack angemeldet, aber den Code aus deiner Authenticator-App nicht gewusst. Ohne den Code kommt niemand in dein Konto.`,
        '',
        'Warst du das, ist alles in Ordnung.',
        'Wenn nicht, kennt jemand dein Passwort: Ändere es sofort unter Einstellungen › Sicherheit oder über „Passwort vergessen“ auf der Anmeldeseite, und ändere es auch überall dort, wo du dasselbe Passwort verwendest.',
        '',
        'Weitere Fehlversuche innerhalb von 24 Stunden melden wir nicht noch einmal.',
      ].join('\n') + SIGNATURE,
  };
}
