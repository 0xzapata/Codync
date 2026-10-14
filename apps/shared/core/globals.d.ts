// The host-environment globals core uses. Both the Electron renderer and React Native (Hermes) provide them.
declare function setTimeout(callback: (...args: never[]) => void, ms?: number): number
declare function clearTimeout(id: number | undefined): void
declare function queueMicrotask(callback: () => void): void
declare function atob(data: string): string
declare function btoa(data: string): string
declare function encodeURIComponent(text: string): string
declare const console: { error(...data: unknown[]): void; warn(...data: unknown[]): void }
// Hermes has neither crypto.randomUUID nor crypto.getRandomValues: the Android app must set both (src/polyfills.ts) before it creates a store or opens a channel.
declare const crypto: { randomUUID(): string; getRandomValues<T extends Uint8Array>(array: T): T }
declare class TextEncoder {
  encode(text?: string): Uint8Array
}
declare class TextDecoder {
  decode(bytes?: Uint8Array): string
}
