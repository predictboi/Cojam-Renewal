// World daily IDs use the KST calendar date of publication. Settlement and
// recovery can happen days later and must never select a policy by payout time.
export const firstReducedDay = '2026-12-23';
export const legacyRewards = { completionPoints: 100, hitPoints: 50, flashMission: 10 } as const;
export const reducedRewards = { completionPoints: 75, hitPoints: 40, flashMission: 5 } as const;

export function roundRewards(id: string) {
  return /^world-\d{4}-\d{2}-\d{2}$/.test(id) && id.slice(6) >= firstReducedDay
    ? reducedRewards : legacyRewards;
}

// Mission day numbers are KST calendar dates encoded as whole days from epoch.
const firstReducedDayNumber = Date.parse(firstReducedDay) / 86400000;
export function flashMissionReward(day: number) {
  return (day >= firstReducedDayNumber ? reducedRewards : legacyRewards).flashMission;
}
