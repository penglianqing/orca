import { Platform } from 'react-native'
import type { Translate } from '../i18n/mobile-i18n'

export type CompatIpadUxConfig = {
  readonly enabled: '1' | '0'
  readonly sendMessageLabel: string
  readonly copyMessageLabel: string
  readonly commonCopyLabel: string
  readonly selectTextLabel: string
  readonly dismissDrawerLabel: string
  readonly bigBangLabel: string
}

export function resolveCompatIpadUxConfig(t: Translate): CompatIpadUxConfig | null {
  if (Platform.OS !== 'ios') {
    return null
  }
  return {
    enabled: '1',
    sendMessageLabel: t('chat.composer.sendMessage', 'Send message'),
    copyMessageLabel: t('chat.message.copyMessage', 'Copy message'),
    commonCopyLabel: t('common.copy', 'Copy'),
    selectTextLabel: t('chat.messageActionsSheet.selectText', 'Select text'),
    dismissDrawerLabel: t('components.mountedBottomDrawer.dismissDrawer', 'Dismiss drawer'),
    bigBangLabel: t('chat.bigBang.action', 'Big Bang')
  }
}
