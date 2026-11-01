package com.shixu.todo;

import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.google.ai.edge.litertlm.Contents;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import com.google.ai.edge.litertlm.LogSeverity;
import com.google.ai.edge.litertlm.Message;
import com.google.ai.edge.litertlm.SamplerConfig;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.HttpsURLConnection;

/** Native bridge for the optional, privately stored MiniCPM5-1B model. */
public final class LocalModelBridge {
    private static final String MODEL_FILE_NAME = "minicpm_wi4b32_wi8_afp32.litertlm";
    private static final long MODEL_SIZE_BYTES = 792_619_648L;
    private static final String MODEL_SHA256 = "ee1b70697ef583c46d26df5772055946d4ca2a9a80b059149bb51f4ab9646863";
    private static final String MODEL_URL = "https://huggingface.co/litert-community/MiniCPM5-1B/resolve/4f39a7a6864dd0cc1ed9361b4ae51e7acd46d86c/minicpm_wi4b32_wi8_afp32.litertlm?download=true";
    private static final int MAX_PROMPT_CHARS = 40_000;

    private final Context context;
    private final WebView webView;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private volatile HttpsURLConnection activeConnection;
    private volatile boolean downloading;
    private volatile long bytesDownloaded;
    private volatile long lastProgressEvent;
    private volatile boolean closed;
    private Engine engine;

    public LocalModelBridge(Context context, WebView webView) {
        this.context = context.getApplicationContext();
        this.webView = webView;
    }

    @JavascriptInterface
    public String status() {
        JSONObject result = new JSONObject();
        try {
            File model = getModelFile();
            boolean downloaded = model.isFile() && model.length() == MODEL_SIZE_BYTES;
            result.put("supported", isRuntimeSupported());
            result.put("downloaded", downloaded);
            result.put("downloading", downloading);
            result.put("progress", downloading ? Math.min(100, (int) (bytesDownloaded * 100 / MODEL_SIZE_BYTES)) : (downloaded ? 100 : 0));
            result.put("bytesDownloaded", downloaded ? MODEL_SIZE_BYTES : bytesDownloaded);
            result.put("sizeBytes", MODEL_SIZE_BYTES);
        } catch (Exception ignored) {
            try {
                result.put("supported", isRuntimeSupported());
                result.put("downloaded", false);
                result.put("downloading", downloading);
                result.put("progress", 0);
                result.put("bytesDownloaded", bytesDownloaded);
                result.put("sizeBytes", MODEL_SIZE_BYTES);
            } catch (Exception ignoredAgain) {
                return "{\"supported\":false,\"downloaded\":false,\"downloading\":false,\"progress\":0,\"sizeBytes\":792619648}";
            }
        }
        return result.toString();
    }

    @JavascriptInterface
    public void download() {
        if (closed) return;
        if (!isRuntimeSupported()) {
            emitEvent("download-failed", "此设备暂不支持 LiteRT-LM 本机推理。可继续使用普通离线助理。", 0, false);
            return;
        }
        if (downloading) return;
        File model = getModelFile();
        if (model.isFile() && model.length() == MODEL_SIZE_BYTES) {
            emitEvent("download-complete", "MiniCPM5-1B 已在本机就绪。", MODEL_SIZE_BYTES, false);
            return;
        }
        cancelRequested.set(false);
        bytesDownloaded = 0;
        downloading = true;
        emitEvent("download-started", "已开始下载 MiniCPM5-1B。", 0, true);
        try {
            worker.execute(this::downloadModel);
        } catch (RejectedExecutionException exception) {
            downloading = false;
            emitEvent("download-failed", "下载任务无法启动，请重新打开应用后再试。", 0, false);
        }
    }

    @JavascriptInterface
    public void cancelDownload() {
        if (!downloading) return;
        cancelRequested.set(true);
        HttpsURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
    }

    @JavascriptInterface
    public void deleteModel() {
        if (closed || downloading) {
            emitEvent("delete-failed", downloading ? "请先取消正在进行的下载。" : "应用正在关闭。", 0, downloading);
            return;
        }
        try {
            worker.execute(() -> {
                closeEngineQuietly();
                File model = getModelFile();
                File partial = getPartialFile();
                boolean ok = (!model.exists() || model.delete()) && (!partial.exists() || partial.delete());
                emitEvent(ok ? "model-deleted" : "delete-failed", ok ? "已删除本机模型文件。" : "模型文件未能删除，请重试。", 0, false);
            });
        } catch (RejectedExecutionException exception) {
            emitEvent("delete-failed", "模型文件暂时无法删除，请重新打开应用后再试。", 0, false);
        }
    }

    @JavascriptInterface
    public void unload() {
        if (closed) return;
        try {
            worker.execute(this::closeEngineQuietly);
        } catch (RejectedExecutionException ignored) {
        }
    }

    @JavascriptInterface
    public void generate(String systemPrompt, String prompt, String requestId) {
        if (closed) {
            deliverResponse(requestId, "", "应用正在关闭，请稍后重试。");
            return;
        }
        if (!isRuntimeSupported()) {
            deliverResponse(requestId, "", "此设备暂不支持本机模型运行；普通离线助理仍可使用。");
            return;
        }
        if (systemPrompt == null || prompt == null || requestId == null
                || requestId.length() > 100 || systemPrompt.length() > MAX_PROMPT_CHARS
                || prompt.length() > MAX_PROMPT_CHARS) {
            deliverResponse(requestId, "", "本地模型输入超出允许范围，请缩短消息后重试。");
            return;
        }
        if (downloading) {
            deliverResponse(requestId, "", "本机模型仍在下载，请下载完成后再试。");
            return;
        }
        try {
            worker.execute(() -> runGeneration(systemPrompt, prompt, requestId));
        } catch (RejectedExecutionException exception) {
            deliverResponse(requestId, "", "本机模型当前无法启动，请重试。");
        }
    }

    private void downloadModel() {
        File partial = getPartialFile();
        File model = getModelFile();
        HttpsURLConnection connection = null;
        try {
            File directory = model.getParentFile();
            if (directory == null || (!directory.isDirectory() && !directory.mkdirs())) {
                throw new IOException("无法创建模型存储目录");
            }
            if (partial.exists() && !partial.delete()) throw new IOException("无法清理未完成的下载文件");

            connection = openHttpsWithRedirects(new URL(MODEL_URL));
            activeConnection = connection;
            int status = connection.getResponseCode();
            if (status != HttpURLConnection.HTTP_OK) throw new IOException("模型服务器返回 HTTP " + status);
            String declaredLength = connection.getHeaderField("Content-Length");
            if (declaredLength != null) {
                try {
                    long contentLength = Long.parseLong(declaredLength);
                    if (contentLength > 0 && contentLength != MODEL_SIZE_BYTES) {
                        throw new IOException("下载文件大小与已发布模型不一致");
                    }
                } catch (NumberFormatException ignored) {
                }
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[64 * 1024];
            long count;
            long total = 0;
            long lastEventBytes = 0;
            long lastEventTime = SystemClock.elapsedRealtime();
            try (InputStream input = new BufferedInputStream(connection.getInputStream());
                 FileOutputStream output = new FileOutputStream(partial)) {
                while ((count = input.read(buffer)) != -1) {
                    if (cancelRequested.get()) throw new DownloadCancelledException();
                    total += count;
                    if (total > MODEL_SIZE_BYTES) throw new IOException("下载文件超过预期大小");
                    output.write(buffer, 0, (int) count);
                    digest.update(buffer, 0, (int) count);
                    bytesDownloaded = total;
                    long now = SystemClock.elapsedRealtime();
                    if (total - lastEventBytes >= 4L * 1024 * 1024 || now - lastEventTime >= 700) {
                        emitEvent("download-progress", "", total, true);
                        lastEventBytes = total;
                        lastEventTime = now;
                    }
                }
                output.flush();
                output.getFD().sync();
            }
            if (cancelRequested.get()) throw new DownloadCancelledException();
            if (total != MODEL_SIZE_BYTES) throw new IOException("下载未完成或文件大小不匹配");
            if (!MODEL_SHA256.equals(toHex(digest.digest()))) throw new IOException("模型文件校验失败，已丢弃下载内容");
            if (model.exists() && !model.delete()) throw new IOException("无法替换旧模型文件");
            if (!partial.renameTo(model)) throw new IOException("无法保存已校验的模型文件");
            bytesDownloaded = MODEL_SIZE_BYTES;
            emitEvent("download-complete", "MiniCPM5-1B 已下载并完成完整性校验。", MODEL_SIZE_BYTES, false);
        } catch (DownloadCancelledException exception) {
            if (partial.exists()) partial.delete();
            bytesDownloaded = 0;
            emitEvent("download-cancelled", "已取消下载，未完成的临时文件已清理。", 0, false);
        } catch (Throwable exception) {
            if (partial.exists()) partial.delete();
            bytesDownloaded = 0;
            String message = exception.getMessage();
            if (message == null || message.trim().isEmpty()) message = "请检查网络和设备存储空间后重试。";
            emitEvent("download-failed", message, 0, false);
        } finally {
            activeConnection = null;
            if (connection != null) connection.disconnect();
            downloading = false;
            cancelRequested.set(false);
            emitStatus();
        }
    }

    private HttpsURLConnection openHttpsWithRedirects(URL initialUrl) throws IOException {
        URL url = initialUrl;
        for (int redirects = 0; redirects <= 5; redirects++) {
            if (!"https".equalsIgnoreCase(url.getProtocol()) || url.getHost().isEmpty() || url.getUserInfo() != null) {
                throw new IOException("模型下载只允许 HTTPS 地址");
            }
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(45_000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("User-Agent", "Shixu-Android/1.6.1");
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null || location.trim().isEmpty()) throw new IOException("模型服务器重定向无效");
                url = new URL(url, location);
                continue;
            }
            return connection;
        }
        throw new IOException("模型服务器重定向次数过多");
    }

    private void runGeneration(String systemPrompt, String prompt, String requestId) {
        try {
            File model = getModelFile();
            if (!model.isFile() || model.length() != MODEL_SIZE_BYTES) {
                deliverResponse(requestId, "", "本机模型尚未下载或文件不完整，请先在 Agent 设置中下载。");
                return;
            }
            Engine activeEngine = getOrCreateEngine(model);
            SamplerConfig sampler = new SamplerConfig(20, 0.95, 0.6, 0);
            ConversationConfig config = new ConversationConfig(Contents.Companion.of(systemPrompt),
                    Collections.emptyList(), Collections.emptyList(), sampler);
            try (Conversation conversation = activeEngine.createConversation(config)) {
                Message answer = conversation.sendMessage(prompt, Collections.emptyMap(), null, null, null, Integer.valueOf(256));
                String text = answer == null ? "" : answer.toString().trim();
                if (text.isEmpty()) throw new IllegalStateException("本机模型没有生成可显示的回复。");
                deliverResponse(requestId, text, "");
            }
        } catch (Throwable exception) {
            String message = exception.getMessage();
            if (message == null || message.trim().isEmpty()) message = "请检查模型文件或设备可用内存。";
            String lowerMessage = message.toLowerCase(Locale.ROOT);
            if (lowerMessage.contains("input token ids are too long")
                    || lowerMessage.contains("maximum number of tokens allowed")
                    || (lowerMessage.contains("context") && lowerMessage.contains("token"))) {
                message = "上下文长度超限";
            }
            deliverResponse(requestId, "", message);
        }
    }

    private Engine getOrCreateEngine(File model) {
        if (engine != null && engine.isInitialized()) return engine;
        Engine.Companion.setNativeMinLogSeverity(LogSeverity.ERROR);
        Engine candidate = new Engine(new EngineConfig(model.getAbsolutePath()));
        candidate.initialize();
        engine = candidate;
        return candidate;
    }

    private void closeEngineQuietly() {
        Engine active = engine;
        engine = null;
        if (active != null) {
            try {
                if (active.isInitialized()) active.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private File getModelFile() {
        return new File(new File(context.getFilesDir(), "minicpm5"), MODEL_FILE_NAME);
    }

    private File getPartialFile() {
        return new File(getModelFile().getParentFile(), MODEL_FILE_NAME + ".part");
    }

    private static boolean isRuntimeSupported() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        if (Build.SUPPORTED_ABIS == null) return false;
        for (String abi : Build.SUPPORTED_ABIS) {
            if ("arm64-v8a".equals(abi) || "x86_64".equals(abi)) return true;
        }
        return false;
    }

    private void emitStatus() {
        emitEvent("status", "", bytesDownloaded, downloading);
    }

    private void emitEvent(String event, String message, long bytes, boolean active) {
        JSONObject data = new JSONObject();
        try {
            data.put("supported", isRuntimeSupported());
            File model = getModelFile();
            data.put("downloaded", model.isFile() && model.length() == MODEL_SIZE_BYTES);
            data.put("downloading", active);
            data.put("bytesDownloaded", bytes);
            data.put("sizeBytes", MODEL_SIZE_BYTES);
            data.put("progress", active ? Math.min(100, (int) (bytes * 100 / MODEL_SIZE_BYTES)) : (bytes >= MODEL_SIZE_BYTES ? 100 : 0));
            data.put("message", message == null ? "" : message);
        } catch (Exception ignored) {
        }
        String script = "window.__shixuLocalModelEvent&&window.__shixuLocalModelEvent("
                + JSONObject.quote(event) + "," + data.toString() + ")";
        WebView target = webView;
        if (target == null) return;
        target.post(() -> {
            try {
                target.evaluateJavascript(script, null);
            } catch (Throwable ignored) {
            }
        });
    }

    private void deliverResponse(String requestId, String text, String error) {
        if (requestId == null || requestId.length() > 100) return;
        String script = "window.__shixuLocalModelResponse&&window.__shixuLocalModelResponse("
                + JSONObject.quote(requestId) + "," + JSONObject.quote(text == null ? "" : text)
                + "," + JSONObject.quote(error == null ? "" : error) + ")";
        WebView target = webView;
        if (target == null) return;
        target.post(() -> {
            try {
                target.evaluateJavascript(script, null);
            } catch (Throwable ignored) {
            }
        });
    }

    private static String toHex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(String.format(Locale.US, "%02x", value & 0xff));
        return result.toString();
    }

    public void close() {
        if (closed) return;
        closed = true;
        cancelRequested.set(true);
        HttpsURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
        try {
            worker.execute(this::closeEngineQuietly);
        } catch (RejectedExecutionException ignored) {
        }
        worker.shutdown();
    }

    private static final class DownloadCancelledException extends IOException {
        private DownloadCancelledException() {
            super("Download cancelled");
        }
    }
}
