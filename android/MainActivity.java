package io.github.exhilarating0411.neatnotes;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintManager;
import android.util.Base64;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final String HOME = ORIGIN + "/index.html";
    private static final int IMAGE = 1, SAVE = 2;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView editor;
    private WebMessagePort port;
    private ValueCallback<Uri[]> images;
    private boolean saving;
    private OutputStream output; // accessed only on io

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        PackageInfo provider = WebView.getCurrentWebViewPackage();
        if (provider == null || provider.versionName == null
                || provider.versionName.matches("(\\d{1,2}|10[0-7])\\..*")) {
            TextView notice = new TextView(this);
            notice.setGravity(android.view.Gravity.CENTER);
            notice.setPadding(48, 48, 48, 48);
            notice.setText("Please update Android System WebView or Chrome, then reopen NeatNotes.\n\n"
                + "请更新 Android 系统 WebView 或 Chrome，然后重新打开 NeatNotes。");
            setContentView(notice);
            return;
        }
        FrameLayout root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        editor = new WebView(this);
        root.addView(editor, -1, -1);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(light, light);
        }
        WebSettings settings = editor.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setTextZoom(100);
        editor.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        editor.setWebViewClient(new LocalPages());
        editor.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (images != null) images.onReceiveValue(null);
                images = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(intent, IMAGE);
                } catch (ActivityNotFoundException e) {
                    images.onReceiveValue(null);
                    images = null;
                    toast("No image picker available");
                }
                return true;
            }
        });
        editor.loadUrl(HOME);
    }

    private class LocalPages extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (HOME.equals(uri.toString())) return false;
            if (req.isForMainFrame() && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
                    && uri.getHost() != null && !HOST.equals(uri.getHost())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException e) {
                    toast("No browser available");
                }
            }
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (!HOST.equals(uri.getHost()) && !req.isForMainFrame()) return null;
            String path = uri.getPath();
            if ("GET".equals(req.getMethod()) && uri.toString().startsWith(ORIGIN + "/")
                    && (!req.isForMainFrame() || HOME.equals(uri.toString()))
                    && path != null && path.matches("/(index\\.html|(assets|icons)/[a-zA-Z0-9_.-]+)")) {
                String ext = MimeTypeMap.getFileExtensionFromUrl(path);
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if ("js".equals(ext)) type = "text/javascript";
                if ("woff2".equals(ext)) type = "font/woff2";
                if (type == null) type = "application/octet-stream";
                try {
                    WebResourceResponse res = new WebResourceResponse(type, "UTF-8", getAssets().open(path.substring(1)));
                    res.setResponseHeaders(Collections.singletonMap("Content-Security-Policy",
                        "default-src 'self'; script-src 'self' 'unsafe-inline'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; "
                        + "img-src 'self' blob: data: https:; font-src 'self' data:; connect-src 'self' blob: data: https://api.github.com; "
                        + "frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"));
                    return res;
                } catch (IOException ignored) {}
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", null, null);
        }

        @Override public void onPageFinished(WebView view, String url) {
            // Only the bundled top-level document receives a port. No global Java interface.
            if (!HOME.equals(url) || port != null) return;
            WebMessagePort[] pair = view.createWebMessageChannel();
            port = pair[0];
            port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort channel, WebMessage msg) {
                    receive(msg.getData());
                }
            });
            view.postWebMessage(new WebMessage("neatnotes", new WebMessagePort[]{pair[1]}), Uri.parse(ORIGIN));
        }
    }

    @Override public void onBackPressed() { back(); }

    private void back() {
        if (editor == null) { finish(); return; }
        editor.evaluateJavascript("window.dispatchEvent(new Event('neatnotes-back',{cancelable:true}))",
            result -> { if (!"false".equals(result)) moveTaskToBack(true); });
    }

    private void toast(String text) {
        Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    private void receive(String msg) {
        if (msg == null) return;
        if ("print".equals(msg)) {
            PrintManager printer = getSystemService(PrintManager.class);
            if (printer != null) printer.print("NeatNotes", editor.createPrintDocumentAdapter("NeatNotes"), null);
            else toast("Printing is unavailable");
        } else if (!saving && msg.startsWith("save:") && (msg.endsWith(".md") || msg.endsWith(".pdf"))) {
            saving = true;
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(msg.endsWith(".pdf") ? "application/pdf" : "text/markdown")
                .putExtra(Intent.EXTRA_TITLE, msg.substring(5));
            try {
                startActivityForResult(intent, SAVE);
            } catch (ActivityNotFoundException e) {
                finishSave("error");
            }
        } else if (saving) {
            io.execute(() -> write(msg));
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == IMAGE && images != null) {
            Uri[] files = WebChromeClient.FileChooserParams.parseResult(result, data);
            if (result == RESULT_OK && data != null && data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            }
            if (files != null) for (Uri file : files) {
                if (file == null || !"content".equals(file.getScheme())) { files = null; break; }
            }
            images.onReceiveValue(files);
            images = null;
        } else if (code == SAVE && saving) {
            Uri uri = data == null ? null : data.getData();
            if (result != RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
                finishSave("cancel");
                return;
            }
            io.execute(() -> {
                try {
                    output = getContentResolver().openOutputStream(uri, "wt");
                    if (output == null) throw new IOException();
                    next();
                } catch (IOException | RuntimeException e) {
                    runOnUiThread(() -> finishSave("error"));
                }
            });
        }
    }

    // Pull one chunk at a time. Large PDFs never cross the bridge in one message.
    private void next() {
        runOnUiThread(() -> { if (port != null) port.postMessage(new WebMessage("next")); });
    }

    private void write(String msg) {
        try {
            if (output == null) return;
            if (msg.startsWith("data:")) {
                output.write(Base64.decode(msg.substring(5), Base64.DEFAULT));
                next();
                return;
            }
            output.close();
            output = null;
            runOnUiThread(() -> finishSave("end".equals(msg) ? "saved" : "error"));
        } catch (IOException | RuntimeException e) {
            closeOutput();
            runOnUiThread(() -> finishSave("error"));
        }
    }

    private void finishSave(String status) {
        saving = false;
        if (port != null) port.postMessage(new WebMessage(status));
        if ("saved".equals(status)) toast("File saved");
        if ("error".equals(status)) toast("Could not save the file. Please try again.");
    }

    private void closeOutput() {
        try { if (output != null) output.close(); } catch (IOException ignored) {}
        output = null;
    }

    @Override protected void onDestroy() {
        if (images != null) images.onReceiveValue(null);
        if (port != null) port.close();
        port = null;
        io.execute(this::closeOutput);
        io.shutdown();
        if (editor != null) {
            ((FrameLayout)editor.getParent()).removeView(editor);
            editor.destroy();
        }
        super.onDestroy();
    }
}
