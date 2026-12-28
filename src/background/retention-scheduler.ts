import type { BackgroundServices } from './BackgroundServices';

const ALARM_NAME = 'cognis-retention-alarm';
const DAY_MINUTES = 24 * 60;

/** Runs retention once a day. Call during the worker's first turn, or a waking alarm is missed. */
export function initializeRetentionScheduler(services: Promise<BackgroundServices>): void {
  chrome.alarms.get(ALARM_NAME, (existing) => {
    if (!existing) chrome.alarms.create(ALARM_NAME, { delayInMinutes: 1, periodInMinutes: DAY_MINUTES });
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM_NAME) return;
    services.then((s) => s.applyRetention()).catch((error) => console.error('[Cognis] Retention did not run:', error));
  });
}
