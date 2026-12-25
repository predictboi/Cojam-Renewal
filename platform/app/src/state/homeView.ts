export type HomeView = 'card' | 'term';
const key = 'cjp.view';
let memory: HomeView = 'card';

export function getHomeView(): HomeView {
  try { return localStorage.getItem(key) === 'term' ? 'term' : 'card'; }
  catch { return memory; }
}

export function saveHomeView(view: HomeView) {
  memory = view;
  try { localStorage.setItem(key, view); } catch { /* Retain the choice for this tab. */ }
}

export const homePath = () => getHomeView() === 'term' ? '/list' : '/';
