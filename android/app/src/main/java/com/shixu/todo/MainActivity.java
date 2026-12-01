package com.shixu.todo;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;

public final class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private static final ExecutorService MODEL_EXECUTOR = Executors.newSingleThreadExecutor();
    private WebView webView;
    private LocalModelBridge localModelBridge;
    private com.shixu.todo.TaskBridge taskBridge;
    private ValueCallback<Uri[]> filePathCallback;

    private static boolean isBundledPage(Uri uri) {
        return "file".equalsIgnoreCase(uri.getScheme())
                && uri.getPath() != null
                && uri.getPath().startsWith("/android_asset/www/");
    }

    public static final class ModelRequestBridge {
        private final WebView target;

        ModelRequestBridge(WebView webView) {
            target = webView;
        }

        @JavascriptInterface
        public void request(String endpoint, String authorization, String requestBody, String requestId) {
            if (endpoint == null || !endpoint.startsWith("https://") || requestBody == null
                    || requestBody.length() > 1_000_000 || requestId == null
                    || requestId.length() > 100 || authorization == null
                    || authorization.contains("\r") || authorization.contains("\n")) {
                deliver(requestId, 0, "Invalid HTTPS model request");
                return;
            }
            MODEL_EXECUTOR.execute(() -> performRequest(endpoint, authorization, requestBody, requestId));
        }

        private void performRequest(String endpoint, String authorization, String requestBody, String requestId) {
            HttpsURLConnection connection = null;
            int status = 0;
            String responseBody = "";
            try {
                URL url = new URL(endpoint);
                if (!"https".equalsIgnoreCase(url.getProtocol()) || url.getHost().isEmpty() || url.getUserInfo() != null) {
                    throw new IOException("Only HTTPS model endpoints are allowed");
                }
                connection = (HttpsURLConnection) url.openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(25000);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setRequestProperty("Authorization", authorization);
                byte[] payload = requestBody.getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(payload.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(payload);
                }
                status = connection.getResponseCode();
                InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                if (input != null) {
                    try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[8192];
                        int count;
                        int total = 0;
                        while ((count = stream.read(buffer)) != -1) {
                            total += count;
                            if (total > 1_000_000) throw new IOException("Model response is too large");
                            output.write(buffer, 0, count);
                        }
                        responseBody = output.toString(StandardCharsets.UTF_8.name());
                    }
                }
            } catch (Exception exception) {
                if (responseBody.isEmpty()) responseBody = exception.getMessage() == null ? "Model request failed" : exception.getMessage();
            } finally {
                if (connection != null) connection.disconnect();
            }
            deliver(requestId, status, responseBody);
        }

        private void deliver(String requestId, int status, String responseBody) {
            if (requestId == null || target == null) return;
            final String safeId = JSONObject.quote(requestId);
            final String safeBody = JSONObject.quote(responseBody == null ? "" : responseBody);
            target.post(() -> target.evaluateJavascript(
                    "window.__shixuModelResponse&&window.__shixuModelResponse(" + safeId + "," + status + "," + safeBody + ")",
                    null));
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.rgb(247, 247, 242));
        getWindow().setNavigationBarColor(Color.rgb(247, 248, 244));
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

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

        webView.addJavascriptInterface(new ModelRequestBridge(webView), "ShixuModelBridge");
        localModelBridge = new LocalModelBridge(this, webView);
        webView.addJavascriptInterface(localModelBridge, "ShixuLocalModelBridge");
        taskBridge = new com.shixu.todo.TaskBridge(this);
        taskBridge.attachWebView(webView);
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
        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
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
        if (localModelBridge != null) {
            localModelBridge.close();
            localModelBridge = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
