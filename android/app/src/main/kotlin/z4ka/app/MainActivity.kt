package z4ka.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.window.OnBackInvokedDispatcher
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature

/**
 * Thin shell: one WebView showing the web bundle from the APK's assets at
 * https://appassets.androidplatform.net/. Code ships in the APK and the page's
 * storage lives in the app's own data directory, not in a browser's.
 * Native bridges are added one by one, only for what the WebView lacks.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this)
        // Until the page paints, the window behind shows, dark in a dark theme:
        // the WebView's own white would flash there.
        web.setBackgroundColor(Color.TRANSPARENT)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }
        // The page picks its theme itself (light, dark or the device's): no
        // darkening of the light one by the WebView or the system on top of it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) web.isForceDarkAllowed = false
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(web.settings, false)
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                // Our own origin stays in the WebView; anything else goes to the system.
                if (request.url.host == ASSET_HOST) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }
        }
        setContentView(web)
        // System Back walks the page's own history (screens are #hash entries)
        // and leaves the app only from the first screen. Apps targeting
        // Android 16+ never get onBackPressed, so newer systems take a callback.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        }
        if (savedInstanceState == null) web.loadUrl("https://$ASSET_HOST/index.html") else web.restoreState(savedInstanceState)
    }

    @Deprecated("Android 12 and older; newer systems use the callback in onCreate")
    override fun onBackPressed() = back()

    private fun back() {
        if (web.canGoBack()) web.goBack() else finish()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    private companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
    }
}
