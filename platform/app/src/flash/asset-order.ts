import { create } from 'zustand';

type Order = { enabled: boolean; ids: string[] };
const key = 'cjp.flash.assetOrder';
const defaults: Order = { enabled: false, ids: [] };

function read(): Order {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (Array.isArray(value?.ids) && value.ids.every((id: unknown) => typeof id === 'string')) {
      return { enabled: value.enabled === true, ids: value.ids };
    }
  } catch { /* Storage may be unavailable. */ }
  return defaults;
}

export const useAssetOrder = create<Order>(read);
export function saveAssetOrder(change: Partial<Order>) {
  useAssetOrder.setState(change);
  try { localStorage.setItem(key, JSON.stringify(useAssetOrder.getState())); }
  catch { /* Keep the order for this session. */ }
}

// Quotes change every second. Sort fresh objects by ID and append new listings in feed order.
export function orderedAssets<T extends { id: string }>(assets: T[], { enabled, ids }: Order): T[] {
  if (!enabled || !ids.length) return assets;
  const rest = new Map(assets.map(asset => [asset.id, asset]));
  const result: T[] = [];
  for (const id of ids) {
    const asset = rest.get(id);
    if (asset) {
      result.push(asset);
      rest.delete(id);
    }
  }
  return result.concat([...rest.values()]);
}
