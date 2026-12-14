import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import LinePlot from './LinePlot.vue';
import BendingExplorer from './explorers/BendingExplorer.vue';
import ChainExplorer from './explorers/ChainExplorer.vue';
import ColoringExplorer from './explorers/ColoringExplorer.vue';
import EnergyExplorer from './explorers/EnergyExplorer.vue';
import FrictionExplorer from './explorers/FrictionExplorer.vue';
import GrainExplorer from './explorers/GrainExplorer.vue';
import HoldExplorer from './explorers/HoldExplorer.vue';
import LayersExplorer from './explorers/LayersExplorer.vue';
import PinchExplorer from './explorers/PinchExplorer.vue';
import ShelterExplorer from './explorers/ShelterExplorer.vue';
import TangleExplorer from './explorers/TangleExplorer.vue';
import TimeSteps from './explorers/TimeSteps.vue';
import WindExplorer from './explorers/WindExplorer.vue';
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
    app.component('ChainExplorer', ChainExplorer);
    app.component('GrainExplorer', GrainExplorer);
    app.component('BendingExplorer', BendingExplorer);
    app.component('EnergyExplorer', EnergyExplorer);
    app.component('WindExplorer', WindExplorer);
    app.component('ColoringExplorer', ColoringExplorer);
    app.component('FrictionExplorer', FrictionExplorer);
    app.component('HoldExplorer', HoldExplorer);
    app.component('LayersExplorer', LayersExplorer);
    app.component('TangleExplorer', TangleExplorer);
    app.component('PinchExplorer', PinchExplorer);
    app.component('ShelterExplorer', ShelterExplorer);
  },
};
export default theme;
