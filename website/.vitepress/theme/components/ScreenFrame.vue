<script setup lang="ts">
// A product screenshot in a browser frame. The PNG files live in public/screens/<name>.png
// (optional dark variant <name>-dark.png). As long as a file is missing, the frame shows a
// drawn stand-in of the screen type instead of a broken image.
import { computed } from 'vue';
import { useData, withBase } from 'vitepress';

const props = withDefaults(
  defineProps<{
    name: string;
    alt: string;
    kind?: 'dashboard' | 'list' | 'editor' | 'split' | 'report';
    eager?: boolean;
  }>(),
  { kind: 'dashboard', eager: false },
);

const { theme } = useData();
const screens = computed<string[]>(() => theme.value.screens ?? []);
const light = computed(() =>
  screens.value.includes(`${props.name}.png`) ? withBase(`/screens/${props.name}.png`) : null,
);
const dark = computed(() =>
  screens.value.includes(`${props.name}-dark.png`)
    ? withBase(`/screens/${props.name}-dark.png`)
    : null,
);
const rows = [72, 56, 64, 48, 60, 52];
</script>

<template>
  <figure class="bj-frame" :data-screen="name">
    <div class="bj-frame__bar" aria-hidden="true">
      <span class="bj-frame__dot" /><span class="bj-frame__dot" /><span class="bj-frame__dot" />
      <span class="bj-frame__url">billjack.example</span>
    </div>
    <div class="bj-frame__body">
      <template v-if="light">
        <img
          :class="{ 'bj-frame__img--light': dark }"
          :src="light"
          :alt="alt"
          width="1600"
          height="1000"
          :loading="eager ? 'eager' : 'lazy'"
          decoding="async"
        />
        <img
          v-if="dark"
          class="bj-frame__img--dark"
          :src="dark"
          :alt="alt"
          width="1600"
          height="1000"
          :loading="eager ? 'eager' : 'lazy'"
          decoding="async"
        />
      </template>
      <div v-else class="bj-mock" :class="`bj-mock--${kind}`" role="img" :aria-label="alt">
        <div class="bj-mock__nav">
          <span class="bj-mock__brand" />
          <span v-for="n in 7" :key="n" class="bj-mock__navitem" :class="{ active: n === 2 }" />
        </div>
        <div class="bj-mock__main">
          <div class="bj-mock__head">
            <span class="bj-mock__title" />
            <span class="bj-mock__button" />
          </div>
          <template v-if="kind === 'dashboard'">
            <div class="bj-mock__tiles">
              <span v-for="n in 3" :key="n" class="bj-mock__tile"><i /><b /></span>
            </div>
            <div class="bj-mock__chart">
              <span
                v-for="(h, i) in [40, 62, 48, 75, 58, 82, 66, 90, 70, 78, 60, 86]"
                :key="i"
                :style="{ height: `${h}%` }"
              />
            </div>
          </template>
          <template v-else-if="kind === 'editor' || kind === 'split'">
            <div class="bj-mock__split">
              <div class="bj-mock__form">
                <span
                  v-for="(w, i) in rows"
                  :key="i"
                  class="bj-mock__field"
                  :style="{ width: `${w + 20}%` }"
                />
              </div>
              <div class="bj-mock__paper">
                <span class="bj-mock__paperhead" />
                <span
                  v-for="(w, i) in rows"
                  :key="i"
                  class="bj-mock__line"
                  :style="{ width: `${w}%` }"
                />
                <span class="bj-mock__total" />
              </div>
            </div>
          </template>
          <template v-else>
            <div class="bj-mock__table">
              <div v-for="(w, i) in [...rows, ...rows]" :key="i" class="bj-mock__row">
                <span class="bj-mock__badge" :class="{ ok: i % 3 === 0 }" />
                <span class="bj-mock__cell" :style="{ width: `${w}%` }" />
                <span class="bj-mock__amount" />
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </figure>
</template>
