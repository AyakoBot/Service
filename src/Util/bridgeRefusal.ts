import { BridgeError } from '../Plugins/settings/Util/bridgeGuard.js';

export const refusal = (status: number, message: string, say?: string) => (error: unknown) =>
 error instanceof BridgeError &&
 error.status === status &&
 error.message === message &&
 error.say === say;
