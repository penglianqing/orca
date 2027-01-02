import { useGlobalSearchParams } from 'expo-router'
import { useHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import type { Worktree } from '../worktree/workspace-list/workspace-list-types'

/** Cycle workspaces in the left sidebar with Cmd+Option+Up / Cmd+Option+Down. */
export function useWorkspaceListKeyboardNav(args: {
  readonly sections: readonly { readonly data: readonly { readonly row: Worktree }[] }[]
  readonly openRow: (row: Worktree) => void
  readonly enabled: boolean
}): void {
  const { worktreeId: activeWorktreeId } = useGlobalSearchParams<{ worktreeId?: string }>()
  useHardwareKeyboardShortcut(
    ['prevWorkspace', 'nextWorkspace'],
    (action) => {
      const flatRows = args.sections.flatMap((section) => section.data.map((entry) => entry.row))
      if (flatRows.length < 2) {
        return
      }
      const currentIndex = flatRows.findIndex((row) => row.worktreeId === activeWorktreeId)
      const base = Math.max(currentIndex, 0)
      const delta = action === 'nextWorkspace' ? 1 : -1
      const target = flatRows[(base + delta + flatRows.length) % flatRows.length]
      if (target) {
        args.openRow(target)
      }
    },
    args.enabled
  )
}
