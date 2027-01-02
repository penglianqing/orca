import { useCallback, useRef, useState } from 'react'
import { Platform, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native'
import {
  mobileNativeChatComposerSkillStylesSheet,
  type MobileNativeChatComposerFieldProps
} from './mobile-native-chat-composer-field-skill'
import { mobileNativeChatComposerFieldKeyAction } from './mobile-native-chat-composer-field-key'
import { MobileNativeChatComposerFieldCopy } from './MobileNativeChatComposerFieldCopy'
import {
  composerInputStylesSheet,
  MESSAGE_MAX_HEIGHT,
  MESSAGE_MIN_HEIGHT
} from '../../../../components/composer-input/composer-input-styles'
import {
  getHardwareKeyboardState,
  useHardwareKeyboardComposerState,
  useHardwareKeyboardShortcut
} from '../../../../platform/keyboard/hardware-keyboard'
import { useThemedStyles } from '../../../../theme/themed-styles'

export function MobileNativeChatComposerField({
  value,
  skillToken,
  dictationPreview,
  placeholder,
  ref,
  onKeyboardSubmit,
  suggestionMenuOpen = false,
  onAcceptSuggestion: _onAcceptSuggestion,
  onWebPaste: _onWebPaste,
  onFocus,
  onBlur,
  minHeight,
  maxHeight,
  mentionBots: _mentionBots,
  imageCount: _imageCount,
  roomMentions: _roomMentions,
  draftScopeKey: _draftScopeKey,
  ...props
}: MobileNativeChatComposerFieldProps) {
  const styles = useThemedStyles(mobileNativeChatComposerSkillStylesSheet)
  const composerInputStyles = useThemedStyles(composerInputStylesSheet)
  // As on the web, a cap only lowers the field's own.
  const heightCap =
    maxHeight === undefined ? MESSAGE_MAX_HEIGHT : Math.min(maxHeight, MESSAGE_MAX_HEIGHT)
  const cap = maxHeight === undefined ? null : { maxHeight: heightCap }
  const floor =
    minHeight === undefined
      ? null
      : { minHeight: Math.min(Math.max(minHeight, MESSAGE_MIN_HEIGHT), heightCap) }
  const [fieldHeight, setFieldHeight] = useState(0)
  const [focused, setFocused] = useState(false)
  const internalRef = useRef<TextInputInstance | null>(null)
  const setMergedRef = useCallback(
    (node: TextInputInstance | null) => {
      internalRef.current = node
      if (ref) {
        ref.current = node
      }
    },
    [ref]
  )
  const isEditable = props.editable !== false

  const handleCmdEnter = useCallback(() => {
    if (!onKeyboardSubmit) {
      return
    }
    const live = getHardwareKeyboardState()
    const action = mobileNativeChatComposerFieldKeyAction(
      {
        key: 'Enter',
        keyCode: 13,
        isComposing: live.isComposing,
        repeat: false,
        shiftKey: live.shift,
        altKey: live.alt,
        ctrlKey: live.ctrl,
        metaKey: true
      },
      {
        composingText: '',
        primaryModifier: 'Meta',
        canSubmit: true,
        canAcceptSuggestion: false,
        hardwareKeyboardEnterSubmits: live.connected,
        suggestionMenuOpen
      }
    )
    if (action === 'submit') {
      onKeyboardSubmit()
    }
  }, [onKeyboardSubmit, suggestionMenuOpen])

  const hwKeyboard = useHardwareKeyboardComposerState({
    enabled: Platform.OS === 'ios' && onKeyboardSubmit !== undefined,
    focused,
    onCmdEnter: handleCmdEnter
  })

  useHardwareKeyboardShortcut(
    'focusComposer',
    () => {
      if (isEditable) {
        internalRef.current?.focus()
      }
    },
    Platform.OS === 'ios' && isEditable
  )

  // Plain Enter submits ONLY when an iOS hardware keyboard is attached, no modifier key
  // (Shift/Alt/Ctrl/Cmd) is held, and no suggestion picker owns Enter. Pure touch software
  // keyboards keep submitBehavior="newline" so Return always inserts a newline.
  const hardwarePlainEnterSubmits =
    Platform.OS === 'ios' &&
    onKeyboardSubmit !== undefined &&
    hwKeyboard.connected &&
    !suggestionMenuOpen &&
    !hwKeyboard.modifiers.shift &&
    !hwKeyboard.modifiers.alt &&
    !hwKeyboard.modifiers.ctrl &&
    !hwKeyboard.modifiers.meta

  const handleSubmitEditing = useCallback(() => {
    if (!onKeyboardSubmit) {
      return
    }
    const live = getHardwareKeyboardState()
    const action = mobileNativeChatComposerFieldKeyAction(
      {
        key: 'Enter',
        keyCode: 13,
        isComposing: live.isComposing,
        repeat: false,
        shiftKey: live.shift,
        altKey: live.alt,
        ctrlKey: live.ctrl,
        metaKey: live.meta
      },
      {
        composingText: '',
        primaryModifier: 'Meta',
        canSubmit: true,
        canAcceptSuggestion: false,
        hardwareKeyboardEnterSubmits: live.connected,
        suggestionMenuOpen
      }
    )
    if (action === 'submit') {
      onKeyboardSubmit()
    }
  }, [onKeyboardSubmit, suggestionMenuOpen])

  const handleFocus = useCallback(() => {
    setFocused(true)
    onFocus?.()
  }, [onFocus])

  const handleBlur = useCallback(() => {
    setFocused(false)
    onBlur?.()
  }, [onBlur])

  const submitProps =
    Platform.OS === 'ios' && onKeyboardSubmit !== undefined
      ? {
          submitBehavior: (hardwarePlainEnterSubmits ? 'submit' : 'newline') as
            | 'submit'
            | 'newline',
          onSubmitEditing: hardwarePlainEnterSubmits ? handleSubmitEditing : undefined
        }
      : {}

  // Keep one tree so a skill or dictation coming and going cannot remount the field and drop focus.
  return (
    <View
      style={frameStyles.frame}
      onLayout={(event) => setFieldHeight(event.nativeEvent.layout.height)}
    >
      {skillToken && !dictationPreview ? (
        <TextInput
          ref={setMergedRef}
          style={[composerInputStyles.messageText, floor, cap]}
          placeholder={placeholder}
          onFocus={handleFocus}
          onBlur={handleBlur}
          {...submitProps}
          {...props}
        >
          <Text style={styles.token}>{skillToken}</Text>
          {value.slice(skillToken.length)}
        </TextInput>
      ) : (
        // Stays controlled by the draft while previewing, so typing and selection track it; only its text is hidden.
        <TextInput
          ref={setMergedRef}
          value={value}
          style={[
            composerInputStyles.messageText,
            floor,
            cap,
            dictationPreview && frameStyles.hiddenText
          ]}
          placeholder={dictationPreview ? undefined : placeholder}
          onFocus={handleFocus}
          onBlur={handleBlur}
          {...submitProps}
          {...props}
        />
      )}
      {dictationPreview ? (
        <MobileNativeChatComposerFieldCopy
          value={value}
          skillToken={skillToken}
          dictationPreview={dictationPreview}
          fieldHeight={fieldHeight}
          scrollTop={0}
        />
      ) : null}
    </View>
  )
}

const frameStyles = StyleSheet.create({
  frame: {
    width: '100%',
    overflow: 'hidden'
  },
  hiddenText: {
    color: 'transparent'
  }
})
