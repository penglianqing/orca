import { requireOptionalNativeModule, type EventSubscription, type NativeModule } from 'expo-modules-core'

export type OrcaHardwareKeyboardChangeEvent = {
  readonly connected: boolean
}

export type OrcaHardwareKeyboardModifiersEvent = {
  readonly shift: boolean
  readonly alt: boolean
  readonly ctrl: boolean
  readonly meta: boolean
}

export type OrcaHardwareKeyboardState = OrcaHardwareKeyboardModifiersEvent & {
  readonly connected: boolean
  readonly isComposing: boolean
}

export type OrcaBigBangToken = {
  readonly id: string
  readonly text: string
  readonly start: number
  readonly end: number
}

export type OrcaBigBangParagraph = {
  readonly id: string
  readonly text: string
  readonly tokens: readonly OrcaBigBangToken[]
}

type OrcaIpadUxEvents = {
  onHardwareKeyboardChange: (event: OrcaHardwareKeyboardChangeEvent) => void
  onHardwareKeyboardModifiersChange: (event: OrcaHardwareKeyboardModifiersEvent) => void
  onHardwareKeyboardCmdEnter: () => void
}

declare class OrcaIpadUxNativeModule extends NativeModule<OrcaIpadUxEvents> {
  isHardwareKeyboardConnected(): boolean
  getHardwareKeyboardState(): OrcaHardwareKeyboardState
  tokenizeForBigBang(text: string): OrcaBigBangParagraph[]
}

export type OrcaIpadUxEventSubscription = EventSubscription

/**
 * Null on Android, the web, Vitest, and binaries built before the module existed.
 */
export const OrcaIpadUx =
  requireOptionalNativeModule<OrcaIpadUxNativeModule>('OrcaIpadUx')
