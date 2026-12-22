<script setup lang="ts">
import { ICONS, type IconName } from '../icons';

defineProps<{ name: IconName; size?: number }>();
</script>

<template>
  <svg
    class="bj-icon"
    :width="size ?? 24"
    :height="size ?? 24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="ICONS[name]" />
  </svg>
</template>
