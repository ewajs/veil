import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import LinePlot from './LinePlot.vue';
import TimeSteps from './explorers/TimeSteps.vue';
import './learn.css';

/**
 * The default theme plus the guide's interactive explorers, available in any page as components
 * (registered here as they are added).
 */
const theme: Theme = {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('LinePlot', LinePlot);
    app.component('TimeSteps', TimeSteps);
  },
};
export default theme;
