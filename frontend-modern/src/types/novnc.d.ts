declare module '@novnc/novnc/core/rfb.js' {
  export default class RFB {
    constructor(
      target: HTMLElement,
      url: string,
      options?: { credentials?: { password?: string }; wsProtocols?: string[]; shared?: boolean },
    );
    scaleViewport: boolean;
    resizeSession: boolean;
    viewOnly: boolean;
    background: string;
    focus(): void;
    blur(): void;
    disconnect(): void;
    sendCtrlAltDel(): void;
    sendKey(keysym: number, code?: string | null, down?: boolean): void;
    sendCredentials(credentials: { password: string }): void;
    addEventListener(type: string, listener: (event: CustomEvent) => void): void;
  }
}
