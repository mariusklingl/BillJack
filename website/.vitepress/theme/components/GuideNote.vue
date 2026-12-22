<script setup lang="ts">
// Shown above every guide page (frontmatter `guide: true`): not tax advice, date of the content.
import { computed } from 'vue';
import { useData } from 'vitepress';

const { frontmatter, lang } = useData();
const english = computed(() => lang.value.startsWith('en'));
// YAML turns `stand: 2026-12-21` into a date; on the client it arrives as an ISO string.
const isoDate = computed(() => {
  const value = frontmatter.value.stand as Date | string | undefined;
  if (!value) return '';
  return (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10);
});
const stand = computed(() => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate.value)) return '';
  const date = new Date(`${isoDate.value}T00:00:00Z`);
  return new Intl.DateTimeFormat(english.value ? 'en-GB' : 'de-DE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
});
</script>

<template>
  <aside class="bj-guide-note" :aria-label="english ? 'Note' : 'Hinweis'">
    <p v-if="english">
      <strong>No tax advice.</strong> This guide explains the rules in general terms, as of
      <time :datetime="isoDate">{{ stand }}</time>. For your individual situation, ask a tax adviser
      or your tax office.
    </p>
    <p v-else>
      <strong>Keine Steuerberatung.</strong> Dieser Ratgeber erklärt die Regeln allgemein, Stand
      <time :datetime="isoDate">{{ stand }}</time>. Für deinen Einzelfall frag eine Steuerberaterin,
      einen Steuerberater oder dein Finanzamt.
    </p>
  </aside>
</template>
