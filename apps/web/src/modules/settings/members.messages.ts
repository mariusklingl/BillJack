// Texts of the members page (SCR-78). German, Du-form.
import type { WorkspaceRole } from '@billjack/contracts';
import { createTranslator, defineMessages } from '../../i18n/index.ts';

export const membersMessages = defineMessages({
  title: 'Mitglieder',
  lead: 'Wer in diesem Arbeitsbereich arbeitet. Jede Person hat ein eigenes Konto mit Zwei-Faktor-Anmeldung.',
  loading: 'Mitglieder werden geladen',
  invite: 'Mitglied einladen',
  membersTitle: 'Mitglieder',
  colPerson: 'Person',
  colRole: 'Rolle',
  colSince: 'Dabei seit',
  colAddress: 'Adresse',
  colInvitedBy: 'Eingeladen von',
  colValidUntil: 'Gültig bis',
  colNote: 'Hinweis',
  you: 'du',
  lastOwner: 'Letzter Inhaber – nicht entfernbar',
  changeRole: 'Rolle ändern',
  changeRoleLabel: 'Rolle ändern: {name}',
  remove: 'Entfernen',
  removeLabel: '{name} entfernen',
  invitationsTitle: 'Offene Einladungen',
  invitationsText:
    'Eine Einladung gilt 7 Tage, nur einmal und nur für die E-Mail-Adresse, an die sie ging.',
  invitationsEmpty: 'Keine offenen Einladungen.',
  revoke: 'Zurückziehen',
  revokeLabel: 'Einladung an {email} zurückziehen',

  roleOwner: 'Inhaber',
  roleMember: 'Mitarbeit',
  roleReadonly: 'Lesen',
  rolesTitle: 'Was die Rollen dürfen',
  rolesOwner: 'Alles – auch Steuerstatus, Mitglieder und Export. Mindestens eine Person.',
  rolesMember:
    'Rechnungen, Belege, Bank und Kontakte bearbeiten. Keine Steuer-, Mitglieder- oder Firmeneinstellungen.',
  rolesReadonly: 'Alles ansehen und exportieren, nichts ändern – etwa für eine Prüfung.',

  inviteTitle: 'Mitglied einladen',
  fieldEmail: 'E-Mail-Adresse',
  fieldEmailInvalid: 'Gib eine gültige E-Mail-Adresse ein.',
  fieldEmailHint: 'Nur diese Adresse kann die Einladung annehmen.',
  fieldRole: 'Rolle',
  ownerNote: 'Inhaber wird man nur durch Übergabe nach der Annahme – unter „Rolle ändern“.',
  send: 'Einladung anlegen',
  cancel: 'Abbrechen',
  invited: 'Einladung angelegt',
  linkTitle: 'Link zur Einladung',
  linkText: 'Gib diesen Link an {email} weiter. Er gilt 7 Tage und wird nur jetzt angezeigt.',
  linkField: 'Einladungslink',
  done: 'Fertig',
  alreadyMember: 'Diese Person ist schon Mitglied.',

  roleDialogTitle: 'Rolle ändern',
  roleDialogText: 'Neue Rolle für {name}.',
  roleSave: 'Rolle speichern',
  roleSaved: 'Rolle geändert',
  removeTitle: 'Mitglied entfernen?',
  removeText: '{name} verliert den Zugang zu diesem Arbeitsbereich. Die Daten bleiben bestehen.',
  removed: 'Mitglied entfernt',
  revokeTitle: 'Einladung zurückziehen?',
  revokeText: 'Die Einladung an {email} lässt sich dann nicht mehr annehmen.',
  revoked: 'Einladung zurückgezogen',
  lastOwnerError:
    'Ein Arbeitsbereich braucht mindestens einen Inhaber. Übergib die Inhaberschaft zuerst an eine andere Person.',
  cancelDialog: 'Abbrechen',
});

export type MembersMessageKey = keyof typeof membersMessages;
export const membersText = createTranslator(membersMessages);

export const roleText = (role: WorkspaceRole): string =>
  membersText(role === 'owner' ? 'roleOwner' : role === 'member' ? 'roleMember' : 'roleReadonly');
