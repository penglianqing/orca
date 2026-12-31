import { StyleSheet, View } from 'react-native'
import { Pencil, RotateCw, X } from 'lucide-react-native'
import type { Translate } from '../i18n/mobile-i18n'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import { MobileVncPane } from './MobileVncPane'
import { MobileVncUrlSheet } from './MobileVncUrlSheet'

export type CompatVncPaneLayout = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  readonly overlayBlocked: boolean
}

export function CompatVncOverlay(props: {
  readonly showVncPane: boolean
  readonly activeUrl: string | null
  readonly layout: CompatVncPaneLayout | null
  readonly reloadNonce: number
  readonly showUrlSheet: boolean
  readonly showMoreMenu: boolean
  readonly workspaceName: string
  readonly boundUrl: string | null
  readonly boundHostLabel: string | null
  readonly t: Translate
  readonly onSaveUrl: (rawUrl: string) => Promise<void>
  readonly onClearUrl: () => Promise<void>
  readonly onCloseUrlSheet: () => void
  readonly onEditUrl: () => void
  readonly onReload: () => void
  readonly onCloseVncTab: () => void
  readonly onCloseMoreMenu: () => void
}) {
  const {
    showVncPane,
    activeUrl,
    layout,
    reloadNonce,
    showUrlSheet,
    showMoreMenu,
    workspaceName,
    boundUrl,
    boundHostLabel,
    t,
    onSaveUrl,
    onClearUrl,
    onCloseUrlSheet,
    onEditUrl,
    onReload,
    onCloseVncTab,
    onCloseMoreMenu
  } = props

  return (
    <>
      {showVncPane && activeUrl && layout ? (
        <View
          pointerEvents={layout.overlayBlocked ? 'none' : 'auto'}
          style={[
            styles.paneOverlay,
            {
              left: layout.left,
              top: layout.top,
              width: layout.width,
              height: layout.height
            },
            layout.overlayBlocked && styles.paneHiddenForModal
          ]}
        >
          <MobileVncPane url={activeUrl} reloadNonce={reloadNonce} onEditUrl={onEditUrl} />
        </View>
      ) : null}
      <MobileVncUrlSheet
        visible={showUrlSheet}
        workspaceName={workspaceName}
        initialUrl={boundUrl}
        onSave={onSaveUrl}
        onClear={boundUrl ? onClearUrl : undefined}
        onClose={onCloseUrlSheet}
      />
      <ActionSheetModal
        visible={showMoreMenu}
        title={t('session.vnc.tabTitle', 'VNC')}
        message={boundHostLabel ?? undefined}
        actions={[
          {
            id: 'vncReload',
            label: t('session.vnc.reload', 'Reload'),
            icon: RotateCw,
            onPress: onReload
          },
          {
            id: 'vncEditUrl',
            label: t('session.vnc.editUrl', 'Edit VNC URL'),
            icon: Pencil,
            closeBeforePress: true,
            onPress: onEditUrl
          },
          {
            id: 'vncClose',
            label: t('session.tabMenu.closeTab', 'Close tab'),
            icon: X,
            destructive: true,
            onPress: onCloseVncTab
          }
        ]}
        onClose={onCloseMoreMenu}
      />
    </>
  )
}

const styles = StyleSheet.create({
  paneOverlay: {
    position: 'absolute',
    zIndex: 20,
    overflow: 'hidden'
  },
  paneHiddenForModal: {
    opacity: 0
  }
})
