<script setup lang="ts">
// The feature tiles of the landing page, reused on the feature overview.
import { computed } from 'vue';
import { useData, withBase } from 'vitepress';
import { homeDe, homeEn } from '../content/home';
import Icon from './Icon.vue';

const { lang } = useData();
const items = computed(() => (lang.value.startsWith('en') ? homeEn : homeDe).grid.items);
</script>

<template>
  <ul class="bj-grid bj-grid--doc">
    <li v-for="item in items" :key="item.title">
      <a class="bj-tile" :href="withBase(item.href)">
        <span class="bj-tile__icon"><Icon :name="item.icon" /></span>
        <span class="bj-tile__title">{{ item.title }}</span>
        <span class="bj-tile__text">{{ item.text }}</span>
      </a>
    </li>
  </ul>
</template>
