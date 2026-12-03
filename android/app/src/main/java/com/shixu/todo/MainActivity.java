package com.shixu.todo;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    private static boolean isBundledPage(Uri uri) {
        return "file".equalsIgnoreCase(uri.getScheme())
                && uri.getPath() != null
                && uri.getPath().startsWith("/android_asset/www/");
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(247, 247, 242));
        getWindow().setNavigationBarColor(Color.rgb(247, 248, 244));
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        getWindow().setDecorFitsSystemWindows(false);

        // 调试包开启 WebView 远程调试（chrome://inspect）：真机布局问题需要直接测量 DOM 几何，
        // 截图只能看到现象。release 包不开，避免调试端口暴露。
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(247, 248, 244));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setBlockNetworkLoads(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.addJavascriptInterface(new CourseImportBridge(this), "ShixuCourseNative");
        webView.addJavascriptInterface(new WidgetBridge(this), "ShixuWidgetNative");
        webView.addJavascriptInterface(new DebugLogBridge(), "ShixuDebugNative");
        com.shixu.todo.TaskBridge.INSTANCE.attachWebView(webView);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isBundledPage(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !isBundledPage(Uri.parse(url));
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams fileChooserParams) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(fileChooserParams.createIntent(), FILE_CHOOSER_REQUEST_CODE);
                    return true;
                } catch (ActivityNotFoundException exception) {
                    filePathCallback.onReceiveValue(null);
                    filePathCallback = null;
                    return false;
                }
            }
        });
        // targetSdk 36 强制 edge-to-edge：WebView 会画到状态栏/导航栏下面，页面顶部被系统时钟压住。
        // WebView 自己会消费 insets，监听器放在外层容器上才拿得到真实值，再把高度以 padding 让给 WebView。
        FrameLayout container = new FrameLayout(this);
        container.setBackgroundColor(Color.rgb(247, 248, 244));
        container.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        // WebView 自身 padding 会被内容绘制忽略，必须让外层容器收缩布局。
        container.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return insets;
        });
        setContentView(container);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    /** 课表导入回传：CourseImportActivity 提取的 HTML 在此注入 Web 层解析。 */
    @Override
    protected void onResume() {
        super.onResume();
        String html = CourseImportResultHolder.consume();
        android.util.Log.println(android.util.Log.INFO, "ShixuDebug",
                "MainActivity.onResume: pendingHtml=" + (html == null ? "null" : html.length() + " chars"));
        if (html != null && webView != null) {
            String quoted = org.json.JSONObject.quote(html);
            webView.evaluateJavascript(
                    "window.ShixuCourseImport && window.ShixuCourseImport.receiveHtml(" + quoted + ")",
                    value -> android.util.Log.println(android.util.Log.INFO, "ShixuDebug",
                            "MainActivity.onResume: evaluateJavascript returned=" + value));
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST_CODE) {
            if (filePathCallback != null) {
                Uri[] result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                filePathCallback.onReceiveValue(result);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /** Web → 原生：调试日志桥（JS 层关键节点写入 logcat，tag=ShixuDebug）。 */
    public static final class DebugLogBridge {
        @JavascriptInterface
        public void log(String message) {
            if (message != null && message.length() < 2000) {
                android.util.Log.println(android.util.Log.INFO, "ShixuDebug", String.valueOf(message));
            }
        }
    }

    /**
     * Web → 原生：桌面组件快照桥。
     *
     * 组件进程读不到 WebView 的 localStorage，所以由 Web 层算好快照后推过来落盘，
     * 再由组件读取渲染。JS 桥在 WebView 的 IO 线程回调，写文件本身是 IO 操作，
     * 只有刷新组件（AppWidgetManager）需要切回主线程。
     */
    public static final class WidgetBridge {
        private final MainActivity activity;

        WidgetBridge(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void update(String json) {
            boolean accepted = WidgetSnapshotStore.INSTANCE.write(activity, json);
            if (!accepted) return;
            activity.runOnUiThread(() -> {
                try {
                    ShixuWidgetProvider.Companion.requestUpdate(activity);
                } catch (Exception exception) {
                    android.util.Log.w("ShixuWidget", "widget refresh failed", exception);
                }
            });
        }
    }

    /** Web → 原生：打开课表抓取页（教务系统登录与提取在独立 Activity 完成）。 */
    public static final class CourseImportBridge {
        private final MainActivity activity;

        CourseImportBridge(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void openCourseImport() {
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(new android.content.Intent(activity, CourseImportActivity.class));
                } catch (Exception exception) {
                    activity.runOnUiThread(() ->
                            Toast.makeText(activity, "无法打开课表导入页", Toast.LENGTH_SHORT).show());
                }
            });
        }
    }
}
