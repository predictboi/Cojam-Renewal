import {resolvedPick} from '../insights/report';
import { call } from '../api/client';
import type { ResultRow } from '../api/types';
import { CONFIG } from '../config';

export type Reason = 'rule' | 'source' | 'other';
export interface Ticket {
  reason: Reason; detail: string; status: 'received' | 'reviewing' | 'closed';
  createdAt: string; updatedAt: string; reply?: string;
}
type Source = {url: string; name?: string; quote?: string; observedAt?: string; hash?: string};
export interface Report {
  text: ResultRow['text']; choice: number; status: string; outcome: number | null;
  predictedAt?: string; closesAt?: string; expectedAt?: string; resolvedAt?: string; settlesAt?: string;
  sources: Source[]; evidence: Source[]; via?: string; summary?: string; briefing?: ResultRow['briefing']; appeal: Ticket | null;
}

export const path = (id: string) => '/v1/oracle/' + encodeURIComponent(id);
const mockSource: Record<string, string> = {
  p1: 'https://www.binance.com/en/trade/ETH_USDT',
  p2: 'https://data.krx.co.kr/',
};
export async function report(id: string, key: string, row?: ResultRow): Promise<Report> {
  if (!CONFIG.mockApi) return call('GET', path(id));
  if (!row?.choice) throw new Error('No prediction');
  const [resolved] = resolvedPick(row);
  const outcome = row.outcome === 'void' ? 3 : !resolved ? null : resolved.answer === 'l' ? 1 : 2;
  const pending = outcome === null;
  return {
    text: row.text, choice: row.choice === 'l' ? 1 : 2, outcome,
    status: pending ? 'published' : row.outcome === 'corr' ? 'corrected' : 'resolved',
    briefing: resolved ? row.briefing : undefined,
    resolvedAt: !pending && row.setAt ? new Date(row.setAt).toISOString() : undefined,
    expectedAt: row.expectedAt ? new Date(row.expectedAt).toISOString() : undefined,
    settlesAt: row.landsAt ? new Date(row.landsAt).toISOString() : undefined,
    sources: mockSource[id] ? [{url:mockSource[id]}] : [],
    evidence: row.evidenceUrl && !pending ? [{url:row.evidenceUrl}] : [],
    appeal: JSON.parse(localStorage.getItem(key) || 'null'),
  };
}

export async function appeal(id: string, key: string, reason: Reason, detail: string): Promise<Ticket> {
  if (!CONFIG.mockApi) return call('POST', path(id) + '/appeals', { reason, detail });
  const prior = localStorage.getItem(key);
  if (prior) return JSON.parse(prior);
  const now = new Date().toISOString();
  const ticket: Ticket = { status:'received', reason, detail, createdAt:now, updatedAt:now };
  localStorage.setItem(key, JSON.stringify(ticket));
  return ticket;
}

export function safeLink(source: Source) {
  try {
    const u = new URL(source.url);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return { ...source, url: u.href, host: u.host.replace(/^www\./,'') };
  } catch { return null; }
}
