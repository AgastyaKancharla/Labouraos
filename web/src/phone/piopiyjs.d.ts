declare module 'piopiyjs' {
  export interface PiopiyOptions {
    name?: string;
    debug?: boolean;
    autoplay?: boolean;
    ringTime?: number;
  }
  export default class PIOPIY {
    constructor(options?: PiopiyOptions);
    login(userId: string, password: string, sbc: string): void;
    logout(): void;
    answer(): void;
    reject(): void;
    terminate(): void;
    mute(): void;
    unMute(): void;
    hold(): void;
    unHold(): void;
    sendDtmf(tone: string): void;
    transfer(target: string): void;
    merge(): void;
    cancel(): void;
    getCallId?(): string | false;
    on(event: string, handler: (data: { code?: number; status?: string; state?: string }) => void): void;
    removeAllListeners?(event?: string): void;
  }
}
