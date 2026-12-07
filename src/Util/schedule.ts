import {
 armSchedule,
 claimSchedule,
 disarmSchedule,
 isScheduleArmed,
 scanScheduleDataKeys,
 scheduleDataKey,
 setScheduleData,
 stripScheduleDataPrefix,
 stripScheduleMarkerPrefix,
} from '@ayako/utility';

import type Client from '../Classes/Client.js';

export const dataKey = scheduleDataKey;
export const stripMarkerPrefix = stripScheduleMarkerPrefix;
export const stripDataPrefix = stripScheduleDataPrefix;

export const arm = async function (this: Client, key: string, value: string, seconds: number) {
 if (this.cache.scheduleDb) await armSchedule.call(this.cache.scheduleDb, key, value, seconds);
};

export const disarm = async function (this: Client, key: string) {
 if (this.cache.scheduleDb) await disarmSchedule.call(this.cache.scheduleDb, key);
};

export const isArmed = async function (this: Client, key: string) {
 return this.cache.scheduleDb ? isScheduleArmed.call(this.cache.scheduleDb, key) : false;
};

export const scanDataKeys = async function (this: Client, match: string): Promise<string[]> {
 return this.cache.scheduleDb ? scanScheduleDataKeys.call(this.cache.scheduleDb, match) : [];
};

export const setData = async function (this: Client, key: string, value: string) {
 if (this.cache.scheduleDb) await setScheduleData.call(this.cache.scheduleDb, key, value);
};

export const claim = async function (this: Client, key: string): Promise<string | null> {
 return this.cache.scheduleDb ? claimSchedule.call(this.cache.scheduleDb, key) : null;
};
