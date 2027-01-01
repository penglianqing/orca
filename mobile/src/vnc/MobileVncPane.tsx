import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { CircleAlert } from 'lucide-react-native'
import { WebView } from 'react-native-webview'
import type {
  ShouldStartLoadRequest,
  WebViewOpenWindowEvent
} from 'react-native-webview/lib/WebViewTypes'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import {
  getMobileVncHostLabel,
  resolveAllowedMobileVncNavigationUrl
} from './mobile-vnc-url'
import { useAppStateActive } from './use-app-state-active'

type Props = {
  /** Bound workspace VNC URL. Component mounts only while the local VNC tab is active. */
  url: string
  /** Increment to force a fresh WebView remount / reconnect. */
  reloadNonce: number
  onEditUrl: () => void
}

export function buildInWebViewNavigationScript(targetUrl: string): string {
  return `window.location.assign(${JSON.stringify(targetUrl)});true;`
}

// Route window.open() calls (e.g. Termix deep-connect shell launch) into the current WebView
// even when called asynchronously after a Promise, while keeping unsafe schemes blocked.
const IN_TAB_WINDOW_OPEN_SHIM = `(function(){
  if (window.__orcaVncOpenShim) return;
  window.__orcaVncOpenShim = true;
  var origOpen = window.open;
  window.open = function(url) {
    if (typeof url === 'string' && url.trim()) {
      try {
        var resolved = new URL(url, window.location.href);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          window.location.assign(resolved.toString());
          return window;
        }
      } catch (_) {}
      return null;
    }
    return typeof origOpen === 'function' ? origOpen.apply(window, arguments) : null;
  };
})();true;`

export function MobileVncPane({ url, reloadNonce, onEditUrl }: Props) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const isForeground = useAppStateActive()
  const webViewRef = useRef<WebView>(null)
  const currentUrlRef = useRef(url)

  const [sourceUri, setSourceUri] = useState(url)
  const [retryCount, setRetryCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!isForeground) {
      return
    }
    currentUrlRef.current = url
    setSourceUri(url)
    setLoading(true)
    setLoadError(null)
  }, [isForeground, url, reloadNonce])

  const handleRetry = useCallback(() => {
    currentUrlRef.current = url
    setSourceUri(url)
    setLoadError(null)
    setLoading(true)
    setRetryCount((count) => count + 1)
  }, [url])

  const handleOpenWindow = useCallback((event: WebViewOpenWindowEvent) => {
    const resolved = resolveAllowedMobileVncNavigationUrl(
      event.nativeEvent?.targetUrl,
      currentUrlRef.current
    )
    if (!resolved) {
      return
    }
    currentUrlRef.current = resolved
    setLoadError(null)
    if (webViewRef.current) {
      webViewRef.current.injectJavaScript(buildInWebViewNavigationScript(resolved))
    } else {
      setSourceUri(resolved)
    }
  }, [])

  const handleShouldStartLoadWithRequest = useCallback((request: ShouldStartLoadRequest) => {
    if (request.isTopFrame === false) {
      return true
    }
    const resolved = resolveAllowedMobileVncNavigationUrl(request.url, currentUrlRef.current)
    if (!resolved) {
      return false
    }
    currentUrlRef.current = resolved
    return true
  }, [])

  const hostLabel = getMobileVncHostLabel(url)

  // Unmount WKWebView immediately when the app leaves foreground-active so iPad lock/app-switch drops the VNC socket cleanly.
  if (!isForeground) {
    return <View style={styles.container} />
  }

  if (loadError) {
    return (
      <View style={styles.container}>
        <MobileStateView
          icon={CircleAlert}
          title={t('session.vnc.loadFailedTitle', "Couldn't load VNC")}
          message={
            hostLabel
              ? t('session.vnc.loadFailedHostMessage', 'Could not reach {{host}}.', {
                  host: hostLabel
                })
              : t('session.vnc.loadFailedMessage', 'Check the URL or network connection.')
          }
          details={loadError}
          action={{
            label: t('common.retry', 'Retry'),
            onPress: handleRetry
          }}
          secondaryAction={{
            label: t('session.vnc.editUrl', 'Edit VNC URL'),
            onPress: onEditUrl
          }}
        />
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <WebView
        key={`${url}:${reloadNonce}:${retryCount}`}
        ref={webViewRef}
        source={{ uri: sourceUri }}
        style={styles.webview}
        incognito={false}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        javaScriptEnabled
        javaScriptCanOpenWindowsAutomatically
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsBackForwardNavigationGestures={false}
        setSupportMultipleWindows={false}
        injectedJavaScriptBeforeContentLoaded={IN_TAB_WINDOW_OPEN_SHIM}
        // Keep all navigation decisions inside onShouldStartLoadWithRequest / onOpenWindow so OS handlers never hijack links.
        originWhitelist={['*']}
        onOpenWindow={handleOpenWindow}
        onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
        onNavigationStateChange={(navState) => {
          if (navState.url) {
            const resolved = resolveAllowedMobileVncNavigationUrl(navState.url)
            if (resolved) {
              currentUrlRef.current = resolved
            }
          }
        }}
        onLoadStart={() => {
          setLoading(true)
        }}
        onLoadEnd={() => {
          setLoading(false)
        }}
        onError={(event) => {
          setLoading(false)
          setLoadError(
            event.nativeEvent?.description ||
              t('session.vnc.networkError', 'Network connection failed')
          )
        }}
      />
      {loading ? (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  container: {
    flex: 1,
    minHeight: 0,
    backgroundColor: colors.chatCanvas,
    position: 'relative'
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent'
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center'
  }
}))
