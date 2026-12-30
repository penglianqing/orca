import { useState } from 'react'
import { Trash2 } from 'lucide-react-native'
import { BottomDrawer } from '../components/bottom-drawer/BottomDrawer'
import { TextField } from '../components/composer-input/TextField'
import { groupFieldStylesSheet } from '../components/composer-input/composer-input-styles'
import { LIST_LEADING_INSET, ListGroup, ListRow } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsNote } from '../settings/settings-screen-frame'
import { spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { normalizeMobileVncUrl, type MobileVncUrlValidationFailureReason } from './mobile-vnc-url'

type Props = {
  visible: boolean
  workspaceName: string
  initialUrl: string | null
  onSave: (normalizedUrl: string) => Promise<void> | void
  onClear?: () => Promise<void> | void
  onClose: () => void
}

function validationErrorMessage(
  reason: MobileVncUrlValidationFailureReason,
  t: ReturnType<typeof useMobileTranslation>
): string {
  switch (reason) {
    case 'empty':
      return t('session.vnc.urlRequired', 'Enter a VNC URL')
    case 'unsafe_scheme':
      return t('session.vnc.unsafeSchemeError', 'Only http:// and https:// URLs are allowed')
    case 'invalid':
      return t('session.vnc.invalidUrlError', 'Enter a valid http:// or https:// URL')
  }
}

export function MobileVncUrlSheet({
  visible,
  workspaceName,
  initialUrl,
  onSave,
  onClear,
  onClose
}: Props) {
  const styles = useThemedStyles(stylesSheet)
  const groupFieldStyles = useThemedStyles(groupFieldStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()

  const [value, setValue] = useState(initialUrl ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [previousVisible, setPreviousVisible] = useState(visible)
  const [previousInitialUrl, setPreviousInitialUrl] = useState(initialUrl)

  const shouldReset = visible && (!previousVisible || initialUrl !== previousInitialUrl)
  if (visible !== previousVisible || shouldReset) {
    setPreviousVisible(visible)
    if (shouldReset) {
      setPreviousInitialUrl(initialUrl)
      setValue(initialUrl ?? '')
      setError(null)
      setBusy(false)
    }
  }

  const isEditing = initialUrl !== null
  const canSubmit = !busy && value.trim().length > 0

  const handleSubmit = async () => {
    if (!canSubmit) {
      return
    }
    const normalized = normalizeMobileVncUrl(value)
    if (!normalized.ok) {
      setError(validationErrorMessage(normalized.reason, t))
      return
    }
    setError(null)
    setBusy(true)
    try {
      await onSave(normalized.url)
    } catch {
      setError(t('session.vnc.saveFailed', "Couldn't save the VNC URL. Try again."))
    } finally {
      setBusy(false)
    }
  }

  const handleClear = async () => {
    if (busy || !onClear) {
      return
    }
    setError(null)
    setBusy(true)
    try {
      await onClear()
    } catch {
      setError(t('session.vnc.clearFailed', "Couldn't clear the VNC URL. Try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomDrawer visible={visible} onClose={onClose}>
      <SheetHeader
        title={
          isEditing
            ? t('session.vnc.editUrlTitle', 'Edit VNC URL')
            : t('session.vnc.bindUrlTitle', 'VNC URL')
        }
        {...(workspaceName ? { subtitle: workspaceName } : {})}
        leading={{ label: t('common.cancel', 'Cancel'), onPress: onClose }}
        trailing={{
          label: t('session.vnc.saveAndOpen', 'Save & Open'),
          onPress: () => void handleSubmit(),
          disabled: !canSubmit,
          busy
        }}
      />
      <TextField
        value={value}
        onChangeText={(next) => {
          setValue(next)
          if (error) {
            setError(null)
          }
        }}
        placeholder={t('session.vnc.urlPlaceholder', 'https://host:port/?view=...')}
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="done"
        onSubmitEditing={() => void handleSubmit()}
        style={groupFieldStyles.underHeader}
        testID="vnc-url-input"
      />
      {error ? (
        <SettingsNote error>{error}</SettingsNote>
      ) : (
        <SettingsNote>
          {t(
            'session.vnc.localStorageNote',
            'Saved only on this device for this workspace.'
          )}
        </SettingsNote>
      )}
      {isEditing && onClear ? (
        <ListGroup separatorInset={LIST_LEADING_INSET} style={styles.clearGroup}>
          <ListRow
            title={t('session.vnc.clearUrl', 'Clear URL')}
            leading={<Trash2 size={16} color={colors.statusRed} />}
            destructive
            disabled={busy}
            onPress={() => void handleClear()}
            testID="vnc-url-clear"
          />
        </ListGroup>
      ) : null}
    </BottomDrawer>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  clearGroup: {
    marginTop: spacing.lg
  }
}))
