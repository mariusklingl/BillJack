<script setup lang="ts">
// Renders the questions from the page's frontmatter `faq` – the same list feeds the FAQPage
// structured data in config.ts, so page and search engines never disagree.
import { computed } from 'vue';
import { useData, withBase } from 'vitepress';

interface Entry {
  q: string;
  a: string;
  more?: string;
}
const { frontmatter, lang } = useData();
const entries = computed<Entry[]>(() => frontmatter.value.faq ?? []);
const moreLabel = computed(() => (lang.value.startsWith('en') ? 'Read more' : 'Mehr dazu'));
const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
</script>

<template>
  <div class="bj-faq">
    <details v-for="entry in entries" :key="entry.q" class="bj-faq__item">
      <summary>
        <h2 :id="slug(entry.q)" class="bj-faq__q">{{ entry.q }}</h2>
      </summary>
      <div class="bj-faq__a">
        <p>{{ entry.a }}</p>
        <p v-if="entry.more">
          <a :href="withBase(entry.more)">{{ moreLabel }} →</a>
        </p>
      </div>
    </details>
  </div>
</template>
