// Shapes of the invented sample data. Field names follow the glossary in
// docs/conventions.md and docs/data-model.md §3. Money in cents (integer), business days as `YYYY-MM-DD`.
// Once the real Drizzle tables exist, seeders map these shapes onto them.

export interface SampleAddress {
  street: string;
  zip: string;
  city: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  isBilling: boolean;
}

export interface SampleChannel {
  kind: 'email' | 'phone' | 'web';
  value: string;
  isBillingEmail: boolean;
}

export interface SamplePerson {
  salutation: 'Herr' | 'Frau' | null;
  title: string | null;
  firstName: string;
  lastName: string;
}

export interface SampleContact {
  /** Customer number from the `contact` number sequence; suppliers have none. */
  number: string | null;
  kind: 'person' | 'organization';
  roles: ReadonlyArray<'customer' | 'supplier' | 'partner' | 'lead'>;
  organizationName: string;
  /** Becomes a person contact with `parentOrganizationId` when seeded. */
  contactPerson: SamplePerson | null;
  /** `formal` = Sie (default), `informal` = Du – for documents and mails. */
  formOfAddress: 'formal' | 'informal';
  paymentTermDays: number | null;
  addresses: readonly SampleAddress[];
  channels: readonly SampleChannel[];
  notes: string | null;
}

export interface SampleProduct {
  number: string;
  kind: 'service' | 'article';
  name: string;
  description: string;
  unit: string;
  priceCents: number;
}

export interface SampleCompany {
  name: string;
  owner: string;
  street: string;
  zip: string;
  city: string;
  country: string;
  email: string;
  taxNumber: string;
  vatId: string | null;
  defaultPaymentTermDays: number;
  bank: { bankName: string; iban: string; holder: string };
  /** First entry of the tax status time series (R-KU-03). */
  taxStatus: {
    validFrom: string;
    regime: 'small_business' | 'standard';
    incomeType: 'trade' | 'freelance';
  };
}

/** A person with an account in the sample workspace (development sign-in, see `.env.example`). */
export interface SampleMember {
  name: string;
  email: string;
  role: 'owner' | 'member' | 'readonly';
  isInstanceAdmin: boolean;
}

/** An open invitation. `token` is the invented secret of the link `/invitation#<token>`. */
export interface SampleInvitation {
  email: string;
  role: 'member' | 'readonly';
  token: string;
}

export interface SampleWorkspace {
  workspace: { name: string };
  members: readonly SampleMember[];
  invitations: readonly SampleInvitation[];
  company: SampleCompany;
  contacts: readonly SampleContact[];
  products: readonly SampleProduct[];
}
