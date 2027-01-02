import type { RefObject } from 'react'
import type { TextInputInstance } from 'react-native'
import type { SlashCommandSuggestion } from '#shared/native-chat/input/commands/native-chat-slash-commands'
import type { NativeChatContextUsageSummary } from '#shared/native-chat/native-chat-context-usage-summary'
import type { MobileNativeChatSessionOptionsController } from '../../input/session-options/use-mobile-native-chat-session-options'
import type { MobileNativeChatContext } from './MobileNativeChatContextUsage'
import type { MobileNativeChatSendIntent } from '../delivery/mobile-native-chat-send'
import type { MobileNativeChatPlanSwitch } from '../attachments/MobileNativeChatComposerAttachButton'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { nativeChatModelPillLabel } from '#shared/native-chat/input/session-options/native-chat-session-option-labels'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { mobileNativeChatSessionOptionSay } from '../../input/session-options/native-chat-session-option-copy'
import {
  mobileModelPillName,
  mobileSessionOptionSummaryValue
} from '../../input/session-options/mobile-native-chat-session-option-labels'

function resolveContextModelDisplay(
  options: MobileNativeChatSessionOptionsController | undefined,
  t: Translate | undefined
): { modelLabel: string | null; canSwitchModel: boolean } {
  if (!options || !t) {
    return { modelLabel: null, canSwitchModel: false }
  }
  const model = options.snapshot.find((entry) => entry.category === 'model' || entry.id === 'model')
  if (!model || model.kind.type !== 'select' || model.valueSource === 'unknown') {
    return { modelLabel: null, canSwitchModel: false }
  }
  const currentId = model.fallbackModel ?? model.kind.currentValue
  const matchedChoice = currentId
    ? model.kind.choices.find((choice) => choice.value === currentId)
    : undefined
  if (!matchedChoice) {
    return { modelLabel: null, canSwitchModel: model.settable }
  }
  const say = mobileNativeChatSessionOptionSay(t)
  const rawName = mobileModelPillName(model, nativeChatModelPillLabel(model, say)).trim()
  if (!rawName) {
    return { modelLabel: null, canSwitchModel: model.settable }
  }
  const effort = options.snapshot.find((entry) => entry.id === 'effort')
  const effortText =
    effort && effort.valueSource !== 'unknown'
      ? mobileSessionOptionSummaryValue(effort, t).trim()
      : ''
  const includeEffort =
    effortText.length > 0 &&
    !rawName.toLowerCase().includes(`(${effortText.toLowerCase()})`) &&
    !rawName.toLowerCase().endsWith(` ${effortText.toLowerCase()}`)
  return {
    modelLabel: includeEffort ? `${rawName} (${effortText})` : rawName,
    canSwitchModel: model.settable
  }
}

/** The + sheet's Plan first switch and Set a goal (while goal mode is off), and the context line's /compact + model readout where the chat has them. */
export function mobileNativeChatComposerModes(args: {
  options: MobileNativeChatSessionOptionsController | undefined
  structured: boolean
  editing: boolean
  offline: boolean
  /** The goal mode hook's menu; `enter` is absent in a queued edit. */
  goalMenu: { hostSetsGoals: boolean; enter?: () => void } | undefined
  goalActive: boolean
  commands: readonly SlashCommandSuggestion[]
  contextUsage: NativeChatContextUsageSummary | null
  onSend: (text: string, intent?: MobileNativeChatSendIntent) => Promise<boolean>
  fieldRef: RefObject<TextInputInstance | null>
  t?: Translate
  onOpenModelPicker?: () => void
}): { plan?: MobileNativeChatPlanSwitch; onGoal?: () => void; context: MobileNativeChatContext } {
  const { options, goalMenu, fieldRef, t, onOpenModelPicker } = args
  const mode = options?.snapshot.find((entry) => entry.id === 'interactionMode')
  const planOn = mode?.kind.type === 'select' && mode.kind.currentValue === 'plan'
  const offersPlan =
    !args.editing &&
    options !== undefined &&
    mode?.kind.type === 'select' &&
    (planOn || options.optionSurface?.admits?.('interactionMode', 'plan') === true)
  // As picking /goal would: the agent's own /goal only where the host sets goals.
  const goalCommand = args.commands.find((command) => command.name === 'goal')
  const enterGoal =
    !args.goalActive &&
    goalMenu?.enter &&
    goalCommand &&
    (goalMenu.hostSetsGoals || goalCommand.builtin === true)
      ? goalMenu.enter
      : undefined
  // Context is read only from a structured chat, whose host runs /compact as a command.
  const compacts =
    args.structured &&
    !args.editing &&
    !args.offline &&
    options?.conversationCommands?.includes('compact') === true
  const { modelLabel, canSwitchModel } = resolveContextModelDisplay(options, t)
  const onPressModel =
    !args.editing && !args.offline && canSwitchModel && onOpenModelPicker
      ? onOpenModelPicker
      : undefined
  return {
    ...(offersPlan
      ? {
          plan: {
            on: planOn,
            disabled: !mode.settable,
            set: (on) => options.setOption('interactionMode', on ? 'plan' : 'default')
          }
        }
      : {}),
    ...(enterGoal
      ? {
          onGoal: () => {
            enterGoal()
            fieldRef.current?.focus()
          }
        }
      : {}),
    context: {
      usage: args.contextUsage,
      modelLabel,
      ...(onPressModel ? { onPressModel } : {}),
      ...(compacts
        ? {
            // Sent as a queued message is: its own text and no chips, never cleared from or returned to the draft.
            onCompact: () =>
              void args.onSend('/compact', {
                queued: {
                  id: createNonSecureContextUuid(),
                  images: [],
                  files: [],
                  skills: [],
                  skillOrigin: null
                }
              })
          }
        : {})
    }
  }
}
