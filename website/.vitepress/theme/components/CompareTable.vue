<script setup lang="ts">
// Criteria comparison: self-hosted BillJack vs. a typical cloud bookkeeping subscription.
// No prices and no statements about individual providers – only general criteria.
import { computed } from 'vue';
import { useData } from 'vitepress';

type Mark = 'good' | 'neutral' | 'limited';
interface Row {
  label: string;
  ours: [Mark, string];
  theirs: [Mark, string];
}

const de = {
  caption: 'Selbst gehostete Buchhaltung und Cloud-Abo im Vergleich',
  criterion: 'Kriterium',
  ours: 'BillJack (selbst gehostet)',
  theirs: 'Cloud-Buchhaltung im Abo (typisch)',
  note: 'Die rechte Spalte beschreibt typische Eigenschaften; einzelne Anbieter weichen davon ab.',
  marks: { good: 'Vorteil', neutral: 'neutral', limited: 'Einschränkung' },
  rows: [
    {
      label: 'Wo liegen deine Daten?',
      ours: ['good', 'Auf deinem Server, an einem Ort deiner Wahl'],
      theirs: ['neutral', 'Auf den Servern des Anbieters'],
    },
    {
      label: 'Kosten',
      ours: ['good', 'Software kostenlos; du zahlst Server und deine Zeit'],
      theirs: ['neutral', 'Laufende Abo-Gebühr, Betrieb inklusive'],
    },
    {
      label: 'Betrieb, Updates, Backups',
      ours: ['limited', 'Machst du selbst – Compose-Datei und Backup-Skripte sind dabei'],
      theirs: ['good', 'Übernimmt der Anbieter'],
    },
    {
      label: 'Quellcode',
      ours: ['good', 'Offen (AGPL-3.0), prüfbar und anpassbar'],
      theirs: ['limited', 'In der Regel nicht einsehbar'],
    },
    {
      label: 'Datenexport',
      ours: ['good', 'Vollständig, in offenen Formaten, jederzeit'],
      theirs: ['neutral', 'Umfang je nach Anbieter'],
    },
    {
      label: 'KI',
      ours: ['good', 'Optional, eigener Schlüssel, ausgeschaltet verlässt nichts das System'],
      theirs: ['neutral', 'Umfang und Datenfluss bestimmt der Anbieter'],
    },
    {
      label: 'Schnittstellen',
      ours: ['good', 'API mit Token-Rechten, MCP-Server, Webhooks'],
      theirs: ['neutral', 'Je nach Anbieter und Tarif'],
    },
    {
      label: 'Steuerlicher Umfang',
      ours: ['limited', 'EÜR und Kleinunternehmerregelung; Regelbesteuerung geplant'],
      theirs: ['good', 'Meist auch Umsatzsteuer, oft Bilanz oder Lohn'],
    },
    {
      label: 'Bankanbindung',
      ours: ['neutral', 'CSV- und CAMT.053-Import; direkter Abruf geplant'],
      theirs: ['good', 'Häufig direkte Anbindung'],
    },
    {
      label: 'Hilfe',
      ours: ['neutral', 'Dokumentation und Community auf GitHub'],
      theirs: ['good', 'Support des Anbieters'],
    },
  ] as Row[],
};

const en: typeof de = {
  caption: 'Self-hosted bookkeeping compared with a cloud subscription',
  criterion: 'Criterion',
  ours: 'BillJack (self-hosted)',
  theirs: 'Cloud bookkeeping subscription (typical)',
  note: 'The right-hand column describes typical properties; individual providers differ.',
  marks: { good: 'advantage', neutral: 'neutral', limited: 'limitation' },
  rows: [
    {
      label: 'Where is your data?',
      ours: ['good', 'On your server, wherever you choose'],
      theirs: ['neutral', 'On the provider’s servers'],
    },
    {
      label: 'Cost',
      ours: ['good', 'Free software; you pay for the server and your time'],
      theirs: ['neutral', 'Ongoing subscription fee, operations included'],
    },
    {
      label: 'Operations, updates, backups',
      ours: ['limited', 'Your job – compose file and backup scripts are included'],
      theirs: ['good', 'Handled by the provider'],
    },
    {
      label: 'Source code',
      ours: ['good', 'Open (AGPL-3.0), auditable and adaptable'],
      theirs: ['limited', 'Usually not available'],
    },
    {
      label: 'Data export',
      ours: ['good', 'Complete, in open formats, at any time'],
      theirs: ['neutral', 'Scope depends on the provider'],
    },
    {
      label: 'AI',
      ours: ['good', 'Optional, your own key, nothing leaves the system when off'],
      theirs: ['neutral', 'Scope and data flow set by the provider'],
    },
    {
      label: 'Interfaces',
      ours: ['good', 'API with token scopes, MCP server, webhooks'],
      theirs: ['neutral', 'Depends on provider and plan'],
    },
    {
      label: 'Tax scope',
      ours: ['limited', 'EÜR and small-business scheme; standard VAT planned'],
      theirs: ['good', 'Usually VAT too, often balance sheet or payroll'],
    },
    {
      label: 'Bank connection',
      ours: ['neutral', 'CSV and CAMT.053 import; direct retrieval planned'],
      theirs: ['good', 'Often connected directly'],
    },
    {
      label: 'Help',
      ours: ['neutral', 'Documentation and community on GitHub'],
      theirs: ['good', 'Vendor support'],
    },
  ],
};

const { lang } = useData();
const t = computed(() => (lang.value.startsWith('en') ? en : de));
</script>

<template>
  <div class="bj-compare">
    <table>
      <caption class="bj-sr-only">
        {{
          t.caption
        }}
      </caption>
      <thead>
        <tr>
          <th scope="col">{{ t.criterion }}</th>
          <th scope="col" class="bj-compare__ours">{{ t.ours }}</th>
          <th scope="col">{{ t.theirs }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in t.rows" :key="row.label">
          <th scope="row">{{ row.label }}</th>
          <td class="bj-compare__ours">
            <span class="bj-compare__cell">
              <span
                class="bj-mark"
                :class="`bj-mark--${row.ours[0]}`"
                :title="t.marks[row.ours[0]]"
              >
                <span class="bj-sr-only">{{ t.marks[row.ours[0]] }}:</span>
              </span>
              <span>{{ row.ours[1] }}</span>
            </span>
          </td>
          <td>
            <span class="bj-compare__cell">
              <span
                class="bj-mark"
                :class="`bj-mark--${row.theirs[0]}`"
                :title="t.marks[row.theirs[0]]"
              >
                <span class="bj-sr-only">{{ t.marks[row.theirs[0]] }}:</span>
              </span>
              <span>{{ row.theirs[1] }}</span>
            </span>
          </td>
        </tr>
      </tbody>
    </table>
    <p class="bj-compare__note">{{ t.note }}</p>
  </div>
</template>
