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
    on(event: string, handler: (data: { code?: number; status?: string }) => void): void;
    removeAllListeners?(event?: string): void;
  }
}
