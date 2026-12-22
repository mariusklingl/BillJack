import DefaultTheme from 'vitepress/theme-without-fonts';
import type { Theme } from 'vitepress';
import CompareTable from './components/CompareTable.vue';
import FaqList from './components/FaqList.vue';
import FeatureCards from './components/FeatureCards.vue';
import HomePage from './components/HomePage.vue';
import ScreenFrame from './components/ScreenFrame.vue';
import Layout from './Layout.vue';
import './fonts.css';
import './style.css';

// eslint-disable-next-line no-restricted-syntax -- VitePress loads the theme from the default export
export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('HomePage', HomePage);
    app.component('ScreenFrame', ScreenFrame);
    app.component('CompareTable', CompareTable);
    app.component('FaqList', FaqList);
    app.component('FeatureCards', FeatureCards);
  },
} satisfies Theme;
