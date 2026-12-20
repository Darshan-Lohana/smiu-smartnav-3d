import { computed, createApp, reactive } from 'vue/dist/vue.esm-bundler.js';
import { ALGORITHMS, ALGORITHM_ORDER } from './searchAlgorithms.js';

const algorithms = ALGORITHM_ORDER.map((key) => ({ key, label: ALGORITHMS[key].short }));
const scenarios = [
  { id: 'lab', label: 'Main Gate → AI Lab', stepFree: false, outage: false },
  { id: 'stepFree', label: 'AI Lab via elevator', stepFree: true, outage: false },
  { id: 'outage', label: 'Step-free with elevator outage', stepFree: true, outage: true },
  { id: 'crossCampus', label: 'IT-201 → Jinnah Museum', start: 'IT_201', goal: 'JINNAH_MUSEUM', stepFree: false, outage: false },
];

export function mountNavigator(navigator, speeds) {
  const view = reactive({
    selectedAlgorithm: navigator.state.algo,
    searchSpeed: navigator.state.speed,
    walkSpeed: 1,
    stepFree: navigator.state.avoidStairs,
    route: { status: 'idle' },
  });
  const setStepFree = (enabled) => {
    view.stepFree = navigator.state.avoidStairs = enabled;
    navigator._applyConditions();
    navigator._replan(enabled ? 'Step-free mode on. Stair connections are closed.' : 'Stairs allowed again.');
  };

  createApp({
    setup() {
      const searchSpeedLabel = computed(() => {
        const speed = speeds[view.searchSpeed];
        return Number.isFinite(speed) ? `${speed} steps/s` : 'instant';
      });
      return {
        algorithms, scenarios, searchSpeedLabel,
        selectedAlgorithm: computed(() => view.selectedAlgorithm),
        walkSpeed: computed(() => view.walkSpeed),
        stepFree: computed(() => view.stepFree),
        setStart: (event) => navigator.setStart(event.target.value),
        setGoal: (event) => navigator.setGoal(event.target.value),
        usePosition: () => navigator.setStart(navigator.character.nearestNode(), false),
        swap() {
          const { start, goal } = navigator.state;
          navigator.setStart(goal);
          navigator.setGoal(start);
        },
        setAlgorithm: (key) => navigator.setAlgo(key),
        setSearchSpeed(event) {
          view.searchSpeed = navigator.state.speed = Number(event.target.value);
        },
        setWalkSpeed(event) {
          view.walkSpeed = navigator.character.timeScale = Number(event.target.value);
        },
        search: () => navigator.startSearch({ instant: !Number.isFinite(speeds[view.searchSpeed]) }),
        step() {
          if (!navigator.runner || navigator.runner.done) {
            navigator.startSearch();
            navigator.runner.playing = false;
          } else {
            navigator.runner.playing = false;
            navigator.stepOnce();
          }
        },
        pause: () => navigator.togglePause(),
        reset: () => navigator.reset(),
        walk: () => navigator.walk(),
        stop: () => navigator.character.stop(),
        setStepFree: (event) => setStepFree(event.target.checked),
        setAutoWalk: (event) => { navigator.state.autoWalk = event.target.checked; },
        setRun: (event) => { navigator.character.running = event.target.checked; },
        setFollow: (event) => { if (navigator.rig) navigator.rig.followAvatar = event.target.checked; },
        runScenario(scenario) {
          navigator.reset();
          navigator.setStart(scenario.start ?? 'GATE');
          navigator.setGoal(scenario.goal ?? 'IT_201');
          navigator.setAlgo('astar');
          view.stepFree = navigator.state.avoidStairs = scenario.stepFree;
          navigator.state.events.clear();
          navigator.env?.setRain(false);
          navigator._applyConditions();
          for (const id of navigator.campus.crowd?.groups.keys() || []) navigator.campus.crowd.setActive(id, false);
          if (scenario.outage) navigator.toggleEvent('elevatorOutage', true);
          document.querySelector('[data-tab="tabRoute"]').click();
          navigator._setPanelCollapsed('rightDrawer', false);
          navigator.startSearch();
        },
      };
    },
  }).mount('#vueMission');
  createApp({ setup: () => ({ route: computed(() => view.route) }) }).mount('#vueRoute');
  return view;
}
