// The host-environment globals core uses. Both the Electron renderer and React Native (Hermes) provide them.
declare function setTimeout(callback: (...args: never[]) => void, ms?: number): number
declare function clearTimeout(id: number | undefined): void
declare function queueMicrotask(callback: () => void): void
declare function atob(data: string): string
declare function btoa(data: string): string
declare function encodeURIComponent(text: string): string
declare const console: { error(...data: unknown[]): void; warn(...data: unknown[]): void }
// Hermes has no crypto.randomUUID: the Android app must set it before it creates a store.
declare const crypto: { randomUUID(): string }
