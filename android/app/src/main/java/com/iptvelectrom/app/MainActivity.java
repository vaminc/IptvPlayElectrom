package com.iptvelectrom.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.security.SecureRandom;

/**
 * App Android autossuficiente: WebView + servidor HTTP local (loopback) com o
 * WebPlayer empacotado e o backend VeloTv/Xtream/proxy em Java.
 */
public class MainActivity extends Activity {
    private static final String TAG = "IPTVElectrom";
    private static final int PREFERRED_PORT = 39080;
    private static final String TV_SUPPORT_BOOTSTRAP =
        "(function(){if(document.getElementById('iptv-tv-support'))return;"
            + "var s=document.createElement('script');s.id='iptv-tv-support';s.src='/iptv-tv.js?v=6';"
            + "s.async=false;document.head.appendChild(s);})()";
    private static final String COMPACT_UI_BOOTSTRAP =
        "(function(){if(document.getElementById('iptv-compact-style'))return;"
            + "var l=document.createElement('link');l.id='iptv-compact-style';l.rel='stylesheet';"
            + "l.href='/iptv-compact.css?v=2';"
            + "l.onload=function(){window.dispatchEvent(new Event('resize'));};"
            + "(document.head||document.documentElement).appendChild(l);})()";
    private static final int BACKGROUND = Color.rgb(10, 14, 19);
    private static final int ACCENT = Color.rgb(34, 211, 238);
    private static final int TEXT = Color.rgb(226, 232, 240);
    private static final int MUTED = Color.rgb(148, 163, 184);

    private FrameLayout root;
    private WebView webView;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private TextView errorText;
    private LocalServer server;
    private volatile boolean serverStarting;
    private volatile boolean destroyed;
    private int serverPort;
    private boolean tvMode;
    private boolean backCheckPending;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.BLACK);
        setVolumeControlStream(android.media.AudioManager.STREAM_MUSIC);
        tvMode = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            || !getPackageManager().hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);

        try {
            buildInterface();
        } catch (Throwable error) {
            Log.e(TAG, "Falha ao criar a interface WebView", error);
            showFatal(error);
            return;
        }
        startServerAndLoad();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void buildInterface() {
        root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);

        webView = new WebView(this);
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.setBackgroundColor(BACKGROUND);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        }
        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppChromeClient());

        root.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleLarge);
        progress.setIndeterminate(true);
        progress.setIndeterminateTintList(ColorStateList.valueOf(ACCENT));
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        root.addView(progress, progressParams);

        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setPadding(dp(32), dp(24), dp(32), dp(24));
        errorPanel.setVisibility(View.GONE);

        errorText = new TextView(this);
        errorText.setTextColor(TEXT);
        errorText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        errorText.setGravity(Gravity.CENTER);
        errorText.setLineSpacing(dp(3), 1f);
        errorPanel.addView(errorText, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        Button retry = new Button(this);
        retry.setText("Tentar novamente");
        retry.setAllCaps(false);
        retry.setTextColor(Color.rgb(6, 16, 23));
        retry.setBackgroundTintList(ColorStateList.valueOf(ACCENT));
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        retryParams.topMargin = dp(20);
        retryParams.gravity = Gravity.CENTER_HORIZONTAL;
        retry.setOnClickListener(view -> startServerAndLoad());
        errorPanel.addView(retry, retryParams);

        root.addView(errorPanel, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api30.applyEdgeToEdge(this, root);
        }
        applyImmersive();
        if (root != null) {
            root.requestApplyInsets();
        }
    }

    private void showFatal(Throwable error) {
        TextView fallback = new TextView(this);
        fallback.setBackgroundColor(BACKGROUND);
        fallback.setTextColor(TEXT);
        fallback.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        fallback.setGravity(Gravity.CENTER);
        fallback.setPadding(dp(32), dp(32), dp(32), dp(32));
        String detail = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
        fallback.setText("Não foi possível abrir o player.\n\n" + detail);
        setContentView(fallback);
    }

    private void startServerAndLoad() {
        if (serverStarting || destroyed || webView == null) {
            return;
        }
        serverStarting = true;
        webView.stopLoading();
        webView.setVisibility(View.INVISIBLE);
        progress.setVisibility(View.VISIBLE);
        errorPanel.setVisibility(View.GONE);

        LocalServer previous = server;
        server = null;
        if (previous != null) {
            previous.stop();
        }

        new Thread(() -> {
            LocalServer created = null;
            try {
                byte[] tokenBytes = new byte[16];
                new SecureRandom().nextBytes(tokenBytes);
                String sessionToken = hex(tokenBytes);
                VeloService velo = new VeloService(getCacheDir());
                created = new LocalServer(new AndroidAssetSource(getAssets()), velo, sessionToken, tvMode);
                int port = created.start(PREFERRED_PORT);
                created.warmVodCdn(true);
                final int actualPort = port;
                final LocalServer startedServer = created;
                final String cookieToken = sessionToken;
                runOnUiThread(() -> {
                    if (destroyed || isFinishing()) {
                        startedServer.stop();
                        serverStarting = false;
                        return;
                    }
                    server = startedServer;
                    serverPort = actualPort;
                    installSessionCookie(cookieToken, actualPort);
                    Log.i(TAG, "Servidor local em http://127.0.0.1:" + actualPort + "/");
                    webView.loadUrl("http://127.0.0.1:" + actualPort + "/");
                    serverStarting = false;
                });
            } catch (Throwable error) {
                Log.e(TAG, "Falha ao iniciar o servidor local", error);
                if (created != null) {
                    created.stop();
                }
                runOnUiThread(() -> {
                    serverStarting = false;
                    showError("Não foi possível iniciar o servidor local.\n\n" + safeMessage(error));
                });
            }
        }, "iptv-server-start").start();
    }

    private static String hex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            builder.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
        }
        return builder.toString();
    }

    private void installSessionCookie(String token, int port) {
        try {
            CookieManager cookies = CookieManager.getInstance();
            cookies.setAcceptCookie(true);
            String url = "http://127.0.0.1:" + port + "/";
            cookies.setCookie(url, LocalServer.SESSION_COOKIE + "=" + token
                + "; Path=/; HttpOnly; SameSite=Strict");
            cookies.flush();
        } catch (Throwable error) {
            Log.e(TAG, "Falha ao instalar cookie de sessão", error);
        }
    }

    private void showError(String message) {
        if (webView != null) {
            hideCustomView();
            webView.setVisibility(View.GONE);
        }
        if (progress != null) {
            progress.setVisibility(View.GONE);
        }
        if (errorText != null) {
            errorText.setText(message);
        }
        if (errorPanel != null) {
            errorPanel.setVisibility(View.VISIBLE);
        }
    }

    private static String safeMessage(Throwable error) {
        String message = error.getMessage();
        return message == null || message.trim().isEmpty() ? error.getClass().getSimpleName() : message;
    }

    private void applyImmersive() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api30.applyImmersive(getWindow());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    private void hideCustomView() {
        if (customView == null) {
            return;
        }
        View view = customView;
        customView = null;
        if (view.getParent() instanceof ViewGroup) {
            ((ViewGroup) view.getParent()).removeView(view);
        }
        if (webView != null) {
            webView.setVisibility(View.VISIBLE);
            focusWebViewForTv();
        }
        WebChromeClient.CustomViewCallback callback = customViewCallback;
        customViewCallback = null;
        if (callback != null) {
            callback.onCustomViewHidden();
        }
        applyImmersive();
    }

    private boolean isLocalUrl(Uri uri) {
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        boolean localHost = "127.0.0.1".equals(host) || "localhost".equals(host);
        if (!localHost) {
            return false;
        }
        int port = uri.getPort();
        return port == -1 || port == serverPort;
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
        } catch (Exception error) {
            Log.w(TAG, "Não foi possível abrir o link externo", error);
        }
    }

    private final class AppWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if (scheme == null) {
                return true;
            }
            if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                if (isLocalUrl(uri)) {
                    return false;
                }
                openExternal(uri);
                return true;
            }
            if ("about".equalsIgnoreCase(scheme)
                || "javascript".equalsIgnoreCase(scheme)
                || "blob".equalsIgnoreCase(scheme)
                || "data".equalsIgnoreCase(scheme)) {
                return false;
            }
            openExternal(uri);
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (destroyed) {
                return;
            }
            if (progress != null) {
                progress.setVisibility(View.GONE);
            }
            if (errorPanel != null && errorPanel.getVisibility() != View.VISIBLE) {
                view.setVisibility(View.VISIBLE);
            }
            if (tvMode) {
                focusWebViewForTv();
                view.evaluateJavascript(TV_SUPPORT_BOOTSTRAP, null);
            } else {
                injectCompactUi(view);
            }
        }

        @Override
        public void onPageCommitVisible(WebView view, String url) {
            super.onPageCommitVisible(view, url);
            if (!destroyed && !tvMode) {
                injectCompactUi(view);
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            super.onReceivedError(view, request, error);
            if (request.isForMainFrame()) {
                String detail = error.getDescription() == null ? "" : error.getDescription().toString();
                Log.e(TAG, "Erro ao carregar a página principal: " + detail);
                showError("Não foi possível carregar a interface do player.\n\n" + detail);
            }
        }
    }

    private void injectCompactUi(WebView view) {
        if (view != null && !destroyed && !tvMode) {
            view.evaluateJavascript(COMPACT_UI_BOOTSTRAP, null);
        }
    }

    private final class AppChromeClient extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (customView != null) {
                callback.onCustomViewHidden();
                return;
            }
            customView = view;
            customViewCallback = callback;
            if (view.getParent() instanceof ViewGroup) {
                ((ViewGroup) view.getParent()).removeView(view);
            }
            int index = root.indexOfChild(webView);
            root.addView(view, index + 1, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            webView.setVisibility(View.INVISIBLE);
            applyImmersive();
        }

        @Override
        public void onHideCustomView() {
            hideCustomView();
        }
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            hideCustomView();
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        if (backCheckPending) {
            return;
        }
        backCheckPending = true;
        webView.evaluateJavascript(
            "(function(){"
                + "var pseudo=document.querySelector('.player.is-pseudo-fullscreen');"
                + "if(pseudo){"
                + "var fsBtn=pseudo.querySelector('button[aria-label=\"Sair da tela cheia\"]');"
                + "if(fsBtn){fsBtn.click();return 'handled';}}"
                + "var close=document.querySelector('.full-player .player-close');"
                + "if(close){close.click();return 'handled';}"
                + "if(document.querySelector('.user-popover')){"
                + "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));"
                + "return 'handled';}"
                + "var detailBack=document.querySelector('.library-detail .detail-back');"
                + "if(detailBack){detailBack.click();return 'handled';}"
                + "return 'exit';"
                + "})()",
            value -> {
                backCheckPending = false;
                if (destroyed) {
                    return;
                }
                if (value != null && value.contains("handled")) {
                    return;
                }
                if (!isFinishing()) {
                    finish();
                }
            });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersive();
            focusWebViewForTv();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
        applyImmersive();
        focusWebViewForTv();
    }

    private void focusWebViewForTv() {
        if (!tvMode || destroyed || webView == null || customView != null) {
            return;
        }
        if (webView.getVisibility() != View.VISIBLE) {
            return;
        }
        webView.requestFocus();
    }

    private static boolean isTvNavigationKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_DPAD_UP
            || keyCode == KeyEvent.KEYCODE_DPAD_DOWN
            || keyCode == KeyEvent.KEYCODE_DPAD_LEFT
            || keyCode == KeyEvent.KEYCODE_DPAD_RIGHT
            || keyCode == KeyEvent.KEYCODE_DPAD_CENTER
            || keyCode == KeyEvent.KEYCODE_ENTER
            || keyCode == KeyEvent.KEYCODE_TAB;
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (tvMode && webView != null) {
            int keyCode = event.getKeyCode();
            if (keyCode == KeyEvent.KEYCODE_MENU
                || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY
                || keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                    handleRemotePlayback(keyCode);
                }
                return true;
            }
            if (event.getAction() == KeyEvent.ACTION_DOWN
                && customView == null
                && webView.getVisibility() == View.VISIBLE
                && !webView.hasFocus()
                && isTvNavigationKey(keyCode)) {
                webView.requestFocus();
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void handleRemotePlayback(int keyCode) {
        final String action;
        if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY) {
            action = "play";
        } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
            action = "pause";
        } else {
            action = "toggle";
        }
        final boolean feedback = keyCode == KeyEvent.KEYCODE_MENU;
        String script = "(function(){var v=document.querySelector('video');if(!v)return 'none';"
            + "var a='" + action + "';if(a==='play'){if(v.paused)v.play();}"
            + "else if(a==='pause'){if(!v.paused)v.pause();}"
            + "else{if(v.paused)v.play();else v.pause();}"
            + "return v.paused?'paused':'playing';})()";
        webView.evaluateJavascript(script, value -> {
            if (!feedback) {
                return;
            }
            String state = value == null ? "" : value;
            String message;
            if (state.contains("paused")) {
                message = "Vídeo pausado";
            } else if (state.contains("playing")) {
                message = "Vídeo retomado";
            } else {
                message = "Nenhum vídeo em reprodução";
            }
            Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
        });
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            // A WebView pode continuar o áudio em segundo plano; pausar aqui evita
            // reprodução ao sair do app e disputa de foco de áudio com outro player.
            webView.evaluateJavascript(
                "(function(){var v=document.querySelectorAll('video');"
                    + "for(var i=0;i<v.length;i++){try{v[i].pause();}catch(e){}}})()",
                null);
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        destroyed = true;
        hideCustomView();
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(new WebViewClient());
            webView.destroy();
            webView = null;
        }
        LocalServer current = server;
        server = null;
        if (current != null) {
            current.stop();
        }
        super.onDestroy();
    }
}
