<script setup lang="ts">
import DefaultTheme from 'vitepress/theme-without-fonts';
import { useData } from 'vitepress';
import GuideNote from './components/GuideNote.vue';

const { Layout } = DefaultTheme;
const { frontmatter } = useData();
</script>

<template>
  <Layout>
    <template #doc-before>
      <GuideNote v-if="frontmatter.guide" />
    </template>
  </Layout>
</template>
