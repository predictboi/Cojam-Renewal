package app.cojam.daily;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;

import java.security.MessageDigest;
import java.util.Locale;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

public final class MainActivity extends Screen {
    private WebView app;
    private ProgressBar progress;
    private LinearLayout error;
    private boolean started;
    private boolean passkeys;
    private PermissionRequest cameraRequest;
    private ValueCallback<Uri[]> imageRequest;
    private final ActivityResultLauncher<String> selectImage = registerForActivityResult(
            new ActivityResultContracts.GetContent(), uri -> {
                ValueCallback<Uri[]> request = imageRequest;
                imageRequest = null;
                if (request == null) return;
                boolean valid = uri != null && "content".equals(uri.getScheme())
                        && Cojam.destination(app.getUrl()) == Cojam.Destination.COJAM;
                String type = null;
                if (valid) {
                    try { type = getContentResolver().getType(uri); }
                    catch (SecurityException denied) { valid = false; }
                }
                request.onReceiveValue(valid && type != null && type.startsWith("image/") ? new Uri[]{uri} : null);
            });
    private final ActivityResultLauncher<String> requestCamera = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(), granted -> {
                PermissionRequest request = cameraRequest;
                cameraRequest = null;
                if (request == null) return;
                if (granted && trustedCameraRequest(request)) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else request.deny();
            });

    private boolean trustedCameraRequest(PermissionRequest request) {
        return app != null && app.isShown()
                && Cojam.destination(app.getUrl()) == Cojam.Destination.COJAM
                && Cojam.destination(request.getOrigin().toString()) == Cojam.Destination.COJAM
                && request.getResources().length == 1
                && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(request.getResources()[0]);
    }

    @Override protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        setup();
        ImageView mark = new ImageView(this);
        mark.setImageResource(R.drawable.mark);
        toolbar.addView(mark, dp(32), dp(32));
        Button daily = action(R.string.daily, WHITE,
                v -> startActivity(new Intent(this, DailyActivity.class)));
        LinearLayout.LayoutParams space = flexible();
        space.setMargins(dp(8), dp(4), dp(4), dp(4));
        toolbar.addView(daily, space);
        toolbar.addView(icon(R.drawable.refresh, R.string.refresh, v -> refresh()));
        toolbar.addView(icon(R.drawable.globe, R.string.browser, v -> {
            if (passkeys) openBrowser(Cojam.LOGIN);
            else new AlertDialog.Builder(this).setTitle(R.string.passkey)
                    .setMessage(R.string.separate_session).setNegativeButton(android.R.string.cancel, null)
                    .setPositiveButton(R.string.browser, (dialog, which) -> openBrowser(Cojam.LOGIN)).show();
        }));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        body.addView(progress, MATCH_PARENT, dp(3));
        error = stack(LinearLayout.VERTICAL);
        error.setGravity(Gravity.CENTER);
        error.setPadding(dp(24), dp(16), dp(24), dp(16));
        TextView message = label(getString(R.string.unavailable), 18, INK, true);
        message.setGravity(Gravity.CENTER);
        error.addView(message);
        error.addView(action(R.string.try_again, LIME, v -> refresh()), MATCH_PARENT, WRAP_CONTENT);
        error.addView(action(R.string.passkey, WHITE, v -> openBrowser(Cojam.LOGIN)), MATCH_PARENT, WRAP_CONTENT);
        error.setVisibility(View.GONE);
        body.addView(error, fill());
        if (WebView.getCurrentWebViewPackage() == null) {
            showError();
            return;
        }
        app = new WebView(this);
        body.addView(app, fill());
        configureWebView();
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (app.canGoBack() && app.isShown()) app.goBack();
                else finish();
            }
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            // Fail closed if the association service is unreachable; never stall ordinary login.
            body.postDelayed(() -> launch(false), 2300);
            io.execute(() -> {
                boolean linked = passkeysLinked();
                runOnUiThread(() -> launch(linked));
            });
        } else launch(false);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = app.getSettings();
        settings.setJavaScriptEnabled(true); // Existing React and Privy clients, no JS-to-native bridge.
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(app, false);
        app.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                String[] types = params.getAcceptTypes();
                if (imageRequest != null || !view.isShown() || params.getMode() != FileChooserParams.MODE_OPEN
                        || types.length != 1 || !"image/*".equals(types[0])
                        || Cojam.destination(view.getUrl()) != Cojam.Destination.COJAM) return false;
                imageRequest = callback;
                try { selectImage.launch("image/*"); }
                catch (ActivityNotFoundException unavailable) {
                    imageRequest = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (cameraRequest != null || !trustedCameraRequest(request)) {
                    request.deny();
                    return;
                }
                cameraRequest = request;
                requestCamera.launch(Manifest.permission.CAMERA);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (cameraRequest == request) cameraRequest = null;
            }
            @Override public void onProgressChanged(WebView view, int percent) {
                if (!view.isShown()) return;
                progress.setIndeterminate(false);
                progress.setProgress(percent);
                progress.setVisibility(percent < 100 ? View.VISIBLE : View.GONE);
            }
        });
        app.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Privy uses HTTPS subframes. Never send frame redirects to an external app.
                Uri uri = request.getUrl();
                if (!request.isForMainFrame()) return !"https".equalsIgnoreCase(uri.getScheme());
                Cojam.Destination destination = Cojam.destination(uri.toString());
                if (destination == Cojam.Destination.COJAM) return false;
                if (destination == Cojam.Destination.BROWSER && request.hasGesture()) {
                    new AlertDialog.Builder(MainActivity.this).setTitle(R.string.external)
                            .setMessage(uri.getHost()).setNegativeButton(android.R.string.cancel, null)
                            .setPositiveButton(R.string.browser, (d, which) -> openBrowser(uri.toString())).show();
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (Cojam.destination(url) != Cojam.Destination.COJAM) {
                    view.stopLoading();
                    showError();
                }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError reason) {
                if (request.isForMainFrame()) showError();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) showError();
            }
        });
    }

    private boolean passkeysLinked() {
        try {
            Signature[] certs = getPackageManager().getPackageInfo(getPackageName(),
                    PackageManager.GET_SIGNING_CERTIFICATES).signingInfo.getApkContentsSigners();
            if (certs.length != 1) return false;
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(certs[0].toByteArray());
            StringBuilder value = new StringBuilder();
            for (byte b : hash) {
                if (value.length() != 0) value.append(':');
                value.append(String.format(Locale.ROOT, "%02X", b & 0xff));
            }
            return Cojam.associated(Cojam.fetch(Cojam.LINKS), getPackageName(), value.toString());
        } catch (Exception unavailable) {
            return false;
        }
    }

    private void launch(boolean linked) {
        if (started || isFinishing() || isDestroyed()) return;
        started = true;
        WebSettings settings = app.getSettings();
        boolean enabled = false;
        if (linked && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            try {
                WebSettingsCompat.setWebAuthenticationSupport(settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);
                enabled = WebSettingsCompat.getWebAuthenticationSupport(settings)
                        == WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP;
            } catch (UnsupportedOperationException ignored) { /* Older providers can use the browser. */ }
        }
        passkeys = enabled;
        settings.setUserAgentString(settings.getUserAgentString() + " CojamAndroid/1" + (enabled ? " CojamPasskeys/1" : ""));
        app.loadUrl(Cojam.LOGIN);
    }

    private void showError() {
        progress.setVisibility(View.GONE);
        if (app != null) app.setVisibility(View.GONE);
        error.setVisibility(View.VISIBLE);
    }

    private void refresh() {
        if (app == null) {
            recreate();
            return;
        }
        if (!started) return;
        if (error.isShown()) {
            error.setVisibility(View.GONE);
            app.setVisibility(View.VISIBLE);
            app.loadUrl(Cojam.LOGIN);
        } else app.reload();
    }

    private void openBrowser(String raw) {
        if (Cojam.destination(raw) == Cojam.Destination.BLOCKED) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(raw)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException unavailable) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_SHORT).show();
        }
    }

    @Override protected void onStop() {
        super.onStop();
        if (app != null) CookieManager.getInstance().flush();
    }

    @Override protected void onDestroy() {
        if (imageRequest != null) imageRequest.onReceiveValue(null);
        if (cameraRequest != null) cameraRequest.deny();
        if (app != null) {
            body.removeView(app);
            app.destroy();
        }
        super.onDestroy();
    }
}
