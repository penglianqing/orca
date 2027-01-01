import { createElement, forwardRef, useImperativeHandle } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildInWebViewNavigationScript, MobileVncPane } from './MobileVncPane'

const webViewLifecycle = vi.hoisted(() => ({
  mounts: 0,
  unmounts: 0,
  injectJavaScript: vi.fn(),
  lastProps: null as Record<string, unknown> | null
}))

vi.mock('react-native-webview', async () => {
  const React = await import('react')
  const MockWebView = forwardRef(function MockWebView(props: Record<string, unknown>, ref) {
    webViewLifecycle.lastProps = props
    React.useEffect(() => {
      webViewLifecycle.mounts += 1
      return () => {
        webViewLifecycle.unmounts += 1
      }
    }, [])
    useImperativeHandle(ref, () => ({
      injectJavaScript: webViewLifecycle.injectJavaScript
    }))
    return React.createElement('mock-webview', props)
  })
  return { WebView: MockWebView }
})

vi.mock('lucide-react-native', () => ({
  CircleAlert: 'CircleAlert'
}))

vi.mock('../components/feedback/MobileStateView', () => ({
  MobileStateView: (props: Record<string, unknown>) => createElement('mock-state-view', props)
}))

vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string) => fallback
}))

vi.mock('../theme/themed-styles', () => ({
  themedStyleSheet: (fn: (colors: Record<string, string>) => Record<string, unknown>) =>
    fn({ chatCanvas: '#000000' }),
  useThemedStyles: (s: Record<string, unknown>) => s
}))

vi.mock('../theme/use-mobile-color-scheme', () => ({
  useMobileColors: () => ({ textSecondary: '#888888', chatCanvas: '#000000' })
}))

const appStateControl = vi.hoisted(() => {
  const listeners = new Set<(state: string) => void>()
  return {
    currentState: 'active',
    emit(next: string) {
      this.currentState = next
      for (const listener of listeners) {
        listener(next)
      }
    },
    reset() {
      this.currentState = 'active'
      listeners.clear()
    },
    addEventListener(_event: string, listener: (state: string) => void) {
      listeners.add(listener)
      return {
        remove: () => {
          listeners.delete(listener)
        }
      }
    }
  }
})

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  AppState: {
    get currentState() {
      return appStateControl.currentState
    },
    addEventListener: appStateControl.addEventListener
  },
  StyleSheet: {
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }
  },
  View: 'View'
}))

describe('MobileVncPane', () => {
  beforeEach(() => {
    appStateControl.reset()
    webViewLifecycle.mounts = 0
    webViewLifecycle.unmounts = 0
    webViewLifecycle.injectJavaScript.mockReset()
    webViewLifecycle.lastProps = null
  })

  it('configures persistent WKWebView settings and unmounts/remounts cleanly on active toggles', () => {
    const url = 'https://vnc.example.com:33000/?view=deep-connect&connect=abc&type=vnc'
    function Host({ active }: { active: boolean }) {
      return active ? <MobileVncPane url={url} reloadNonce={0} onEditUrl={vi.fn()} /> : null
    }

    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Host active />)
    })

    expect(webViewLifecycle.mounts).toBe(1)
    expect(webViewLifecycle.unmounts).toBe(0)
    expect(webViewLifecycle.lastProps?.incognito).toBe(false)
    expect(webViewLifecycle.lastProps?.sharedCookiesEnabled).toBe(true)
    expect(webViewLifecycle.lastProps?.javaScriptEnabled).toBe(true)
    expect(webViewLifecycle.lastProps?.javaScriptCanOpenWindowsAutomatically).toBe(true)
    expect(webViewLifecycle.lastProps?.domStorageEnabled).toBe(true)
    expect(webViewLifecycle.lastProps?.allowsInlineMediaPlayback).toBe(true)
    expect(webViewLifecycle.lastProps?.mediaPlaybackRequiresUserAction).toBe(false)
    expect(webViewLifecycle.lastProps?.allowsBackForwardNavigationGestures).toBe(false)
    expect(webViewLifecycle.lastProps?.setSupportMultipleWindows).toBe(false)
    expect(webViewLifecycle.lastProps?.source).toEqual({ uri: url })

    // Switching away MUST unmount the WebView immediately.
    act(() => {
      renderer.update(<Host active={false} />)
    })
    expect(webViewLifecycle.unmounts).toBe(1)

    // Switching back remounts fresh to reconnect with persisted cookies.
    act(() => {
      renderer.update(<Host active />)
    })
    expect(webViewLifecycle.mounts).toBe(2)
    expect(webViewLifecycle.unmounts).toBe(1)
    act(() => {
      renderer.unmount()
    })
  })

  it('routes window.open http/https targets into the same WebView and blocks unsafe schemes', () => {
    const url = 'https://vnc.example.com:33000/?view=deep-connect'
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<MobileVncPane url={url} reloadNonce={0} onEditUrl={vi.fn()} />)
    })

    const onOpenWindow = webViewLifecycle.lastProps?.onOpenWindow as (event: {
      nativeEvent: { targetUrl: string }
    }) => void
    const onShouldStart = webViewLifecycle.lastProps?.onShouldStartLoadWithRequest as (req: {
      url: string
      isTopFrame?: boolean
    }) => boolean

    act(() => {
      onOpenWindow({ nativeEvent: { targetUrl: 'https://vnc.example.com:33000/shell?id=9' } })
    })
    expect(webViewLifecycle.injectJavaScript).toHaveBeenCalledWith(
      buildInWebViewNavigationScript('https://vnc.example.com:33000/shell?id=9')
    )

    webViewLifecycle.injectJavaScript.mockClear()
    act(() => {
      onOpenWindow({ nativeEvent: { targetUrl: 'javascript:alert(1)' } })
      onOpenWindow({ nativeEvent: { targetUrl: 'file:///etc/passwd' } })
    })
    expect(webViewLifecycle.injectJavaScript).not.toHaveBeenCalled()

    expect(onShouldStart({ url: 'https://vnc.example.com:33000/vnc', isTopFrame: true })).toBe(true)
    expect(onShouldStart({ url: 'javascript:alert(1)', isTopFrame: true })).toBe(false)
    expect(onShouldStart({ url: 'file:///etc/passwd', isTopFrame: true })).toBe(false)
    expect(onShouldStart({ url: 'about:blank', isTopFrame: false })).toBe(true)
    act(() => {
      renderer.unmount()
    })
  })

  it('renders an actionable error view with Retry and Edit VNC URL on network errors', () => {
    const onEditUrl = vi.fn()
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        <MobileVncPane
          url="https://vnc.example.com:33000/vnc"
          reloadNonce={0}
          onEditUrl={onEditUrl}
        />
      )
    })

    const onError = webViewLifecycle.lastProps?.onError as (event: {
      nativeEvent: { description: string }
    }) => void
    act(() => {
      onError({ nativeEvent: { description: 'Could not connect to server' } })
    })

    const stateView = renderer.root.findByType('mock-state-view' as never)
    expect(stateView.props.details).toBe('Could not connect to server')
    ;(stateView.props.secondaryAction as { onPress: () => void }).onPress()
    expect(onEditUrl).toHaveBeenCalledTimes(1)

    act(() => {
      ;(stateView.props.action as { onPress: () => void }).onPress()
    })
    // Retry remounts the WebView fresh.
    expect(renderer.root.findAllByType('mock-webview' as never)).toHaveLength(1)
    act(() => {
      renderer.unmount()
    })
  })

  it('unmounts WebView on AppState inactive/background and remounts cleanly on foreground return', () => {
    const url = 'https://vnc.example.com:33000/?view=deep-connect'
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<MobileVncPane url={url} reloadNonce={0} onEditUrl={vi.fn()} />)
    })
    expect(webViewLifecycle.mounts).toBe(1)
    expect(webViewLifecycle.unmounts).toBe(0)
    expect(renderer.root.findAllByType('mock-webview' as never)).toHaveLength(1)

    // Locking iPad or pulling app switcher triggers inactive -> background.
    act(() => {
      appStateControl.emit('inactive')
    })
    expect(webViewLifecycle.unmounts).toBe(1)
    expect(renderer.root.findAllByType('mock-webview' as never)).toHaveLength(0)

    act(() => {
      appStateControl.emit('background')
    })
    expect(webViewLifecycle.unmounts).toBe(1)
    expect(renderer.root.findAllByType('mock-webview' as never)).toHaveLength(0)

    // Returning to active remounts WebView fresh to reconnect with persisted cookies.
    act(() => {
      appStateControl.emit('active')
    })
    expect(webViewLifecycle.mounts).toBe(2)
    expect(webViewLifecycle.unmounts).toBe(1)
    expect(renderer.root.findAllByType('mock-webview' as never)).toHaveLength(1)

    act(() => {
      renderer.unmount()
    })
  })
})
