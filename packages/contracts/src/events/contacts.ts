import { z } from 'zod';
import { idSchema } from '../common.ts';
import { contactKindSchema, contactRoleSchema } from '../contacts.ts';
import { defineEvent } from './define.ts';

// Events of the contacts module (later consumers: search, timeline, CRM).

export const ContactCreated = defineEvent(
  'contact.created',
  1,
  z.object({ contactId: idSchema, kind: contactKindSchema, roles: z.array(contactRoleSchema) }),
);

export const ContactUpdated = defineEvent(
  'contact.updated',
  1,
  z.object({ contactId: idSchema, fields: z.array(z.string()) }),
);

export const ContactArchived = defineEvent(
  'contact.archived',
  1,
  z.object({ contactId: idSchema }),
);

export const ContactUnarchived = defineEvent(
  'contact.unarchived',
  1,
  z.object({ contactId: idSchema }),
);
