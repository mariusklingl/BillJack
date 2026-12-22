<script setup lang="ts">
import { computed, ref } from 'vue';
import { useData, withBase } from 'vitepress';
import { homeDe, homeEn } from '../content/home';
import CompareTable from './CompareTable.vue';
import Icon from './Icon.vue';
import ScreenFrame from './ScreenFrame.vue';

const { lang, theme } = useData();
const t = computed(() => (lang.value.startsWith('en') ? homeEn : homeDe));
const repoUrl = computed<string>(() => theme.value.repoUrl);
const repo = computed(() => repoUrl.value.replace('https://github.com/', ''));
const commands = computed(() => t.value.quickstart.commands.replaceAll('__REPO__', repo.value));

const copied = ref(false);
async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(commands.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    // Clipboard not available (e.g. insecure context) – the commands stay selectable.
  }
}
</script>

<template>
  <div class="bj-home">
    <!-- Hero -->
    <section class="bj-hero">
      <div class="bj-container bj-hero__inner">
        <div class="bj-hero__text">
          <p class="bj-eyebrow">{{ t.hero.eyebrow }}</p>
          <h1 class="bj-hero__title">
            {{ t.hero.title }} <span class="bj-hero__accent">{{ t.hero.titleAccent }}</span>
          </h1>
          <p class="bj-hero__lead">{{ t.hero.lead }}</p>
          <div class="bj-actions">
            <a class="bj-button bj-button--primary" :href="withBase(t.hero.primary.link)">
              {{ t.hero.primary.text }}
              <Icon name="arrowRight" :size="18" />
            </a>
            <a class="bj-button bj-button--secondary" :href="repoUrl" rel="noopener">
              <Icon name="star" :size="18" />
              {{ t.hero.secondary }}
            </a>
          </div>
          <ul class="bj-facts">
            <li v-for="fact in t.hero.facts" :key="fact">
              <Icon name="check" :size="16" />{{ fact }}
            </li>
          </ul>
        </div>
        <div class="bj-hero__screen">
          <ScreenFrame name="dashboard" :alt="t.hero.screenAlt" kind="dashboard" eager />
        </div>
      </div>
    </section>

    <!-- Benefits -->
    <section class="bj-section">
      <div class="bj-container">
        <header class="bj-section__head">
          <h2>{{ t.benefits.title }}</h2>
          <p>{{ t.benefits.intro }}</p>
        </header>
        <ul class="bj-benefits">
          <li v-for="item in t.benefits.items" :key="item.title" class="bj-benefit">
            <span class="bj-benefit__icon"><Icon :name="item.icon" /></span>
            <h3>{{ item.title }}</h3>
            <p>{{ item.text }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Flow -->
    <section class="bj-section bj-section--alt">
      <div class="bj-container">
        <header class="bj-section__head">
          <h2>{{ t.flow.title }}</h2>
          <p>{{ t.flow.intro }}</p>
        </header>
        <div class="bj-flow">
          <article
            v-for="(step, index) in t.flow.steps"
            :key="step.title"
            class="bj-flow__step"
            :class="{ 'bj-flow__step--reverse': index % 2 === 1 }"
          >
            <div class="bj-flow__text">
              <p class="bj-kicker">
                <span class="bj-kicker__num">{{ index + 1 }}</span>{{ step.kicker }}
              </p>
              <h3>{{ step.title }}</h3>
              <p>{{ step.text }}</p>
              <ul class="bj-checklist">
                <li v-for="point in step.points" :key="point">
                  <Icon name="check" :size="18" />{{ point }}
                </li>
              </ul>
              <a class="bj-link" :href="withBase(step.link.href)">
                {{ step.link.text }} <Icon name="arrowRight" :size="16" />
              </a>
            </div>
            <div class="bj-flow__screen">
              <ScreenFrame
                :name="step.screen.name"
                :alt="step.screen.alt"
                :kind="step.screen.kind"
              />
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- Feature grid -->
    <section class="bj-section">
      <div class="bj-container">
        <header class="bj-section__head">
          <h2>{{ t.grid.title }}</h2>
          <p>{{ t.grid.intro }}</p>
        </header>
        <ul class="bj-grid">
          <li v-for="item in t.grid.items" :key="item.title">
            <a class="bj-tile" :href="withBase(item.href)">
              <span class="bj-tile__icon"><Icon :name="item.icon" /></span>
              <span class="bj-tile__title">{{ item.title }}</span>
              <span class="bj-tile__text">{{ item.text }}</span>
            </a>
          </li>
        </ul>
        <p class="bj-center">
          <a class="bj-link" :href="withBase(t.grid.more.href)">
            {{ t.grid.more.text }} <Icon name="arrowRight" :size="16" />
          </a>
        </p>
      </div>
    </section>

    <!-- Quickstart -->
    <section class="bj-section bj-section--alt" id="start">
      <div class="bj-container bj-quick">
        <div class="bj-quick__text">
          <h2>{{ t.quickstart.title }}</h2>
          <p>{{ t.quickstart.intro }}</p>
          <p class="bj-muted">{{ t.quickstart.note }}</p>
          <a class="bj-button bj-button--primary" :href="withBase(t.quickstart.link.href)">
            {{ t.quickstart.link.text }} <Icon name="arrowRight" :size="18" />
          </a>
        </div>
        <div class="bj-terminal">
          <div class="bj-terminal__bar">
            <span class="bj-frame__dot" /><span class="bj-frame__dot" /><span
              class="bj-frame__dot"
            />
            <button type="button" class="bj-terminal__copy" @click="copy">
              {{ copied ? t.quickstart.copied : t.quickstart.copy }}
            </button>
          </div>
          <pre class="bj-terminal__code" tabindex="0"><code>{{ commands }}</code></pre>
          <span class="bj-sr-only" aria-live="polite">{{ copied ? t.quickstart.copied : '' }}</span>
        </div>
      </div>
    </section>

    <!-- Fit -->
    <section class="bj-section">
      <div class="bj-container">
        <header class="bj-section__head">
          <h2>{{ t.fit.title }}</h2>
        </header>
        <div class="bj-fit">
          <div class="bj-fit__col bj-fit__col--yes">
            <h3>{{ t.fit.yesTitle }}</h3>
            <ul class="bj-checklist">
              <li v-for="item in t.fit.yes" :key="item">
                <Icon name="check" :size="18" />{{ item }}
              </li>
            </ul>
          </div>
          <div class="bj-fit__col bj-fit__col--no">
            <h3>{{ t.fit.noTitle }}</h3>
            <ul class="bj-checklist bj-checklist--minus">
              <li v-for="item in t.fit.no" :key="item">
                <Icon name="minus" :size="18" />{{ item }}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- Security -->
    <section class="bj-section bj-section--dark">
      <div class="bj-container">
        <header class="bj-section__head">
          <h2>{{ t.security.title }}</h2>
          <p>{{ t.security.intro }}</p>
        </header>
        <ul class="bj-security">
          <li v-for="item in t.security.items" :key="item.title">
            <span class="bj-security__icon"><Icon :name="item.icon" /></span>
            <div>
              <h3>{{ item.title }}</h3>
              <p>{{ item.text }}</p>
            </div>
          </li>
        </ul>
        <p class="bj-center">
          <a class="bj-link bj-link--light" :href="withBase(t.security.link.href)">
            {{ t.security.link.text }} <Icon name="arrowRight" :size="16" />
          </a>
        </p>
      </div>
    </section>

    <!-- AI and MCP -->
    <section class="bj-section">
      <div class="bj-container bj-ai">
        <div class="bj-ai__text">
          <h2>{{ t.ai.title }}</h2>
          <p class="bj-lead">{{ t.ai.intro }}</p>
          <dl class="bj-ai__points">
            <div v-for="point in t.ai.points" :key="point.title">
              <dt><Icon name="sparkle" :size="18" />{{ point.title }}</dt>
              <dd>{{ point.text }}</dd>
            </div>
          </dl>
          <p class="bj-inline-links">
            <a
              v-for="link in t.ai.links"
              :key="link.href"
              class="bj-link"
              :href="withBase(link.href)"
            >
              {{ link.text }} <Icon name="arrowRight" :size="16" />
            </a>
          </p>
        </div>
        <figure class="bj-chat" :aria-label="t.ai.chat.note">
          <div class="bj-chat__msg bj-chat__msg--user">{{ t.ai.chat.user }}</div>
          <div class="bj-chat__tool"><Icon name="plug" :size="16" />{{ t.ai.chat.tool }}</div>
          <div class="bj-chat__msg bj-chat__msg--bot">{{ t.ai.chat.result }}</div>
          <figcaption>{{ t.ai.chat.note }}</figcaption>
        </figure>
      </div>
    </section>

    <!-- Compare -->
    <section class="bj-section bj-section--alt">
      <div class="bj-container">
        <header class="bj-section__head">
          <h2>{{ t.compare.title }}</h2>
          <p>{{ t.compare.intro }}</p>
        </header>
        <CompareTable />
        <p class="bj-center">
          <a class="bj-link" :href="withBase(t.compare.link.href)">
            {{ t.compare.link.text }} <Icon name="arrowRight" :size="16" />
          </a>
        </p>
      </div>
    </section>

    <!-- Open source -->
    <section class="bj-section">
      <div class="bj-container bj-open">
        <h2>{{ t.open.title }}</h2>
        <p>{{ t.open.text }}</p>
        <div class="bj-actions bj-actions--center">
          <a class="bj-button bj-button--primary" :href="repoUrl" rel="noopener">
            <Icon name="star" :size="18" />{{ t.open.star }}
          </a>
          <a class="bj-button bj-button--secondary" :href="withBase(t.open.contribute.href)">
            {{ t.open.contribute.text }}
          </a>
        </div>
        <p class="bj-muted">{{ t.open.license }}</p>
      </div>
    </section>
  </div>
</template>
