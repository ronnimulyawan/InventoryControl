package com.bangor.inventory;

import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Tampilan aplikasi (bukan website): render selebar perangkat (bukan
        // layout desktop 980px yang mengecil), dan tandai user-agent agar web
        // UI menerapkan mode aplikasi native (.native-app).
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().getSettings().setUseWideViewPort(false);
            getBridge().getWebView().getSettings().setLoadWithOverviewMode(false);
            String ua = getBridge().getWebView().getSettings().getUserAgentString();
            getBridge().getWebView().getSettings().setUserAgentString(ua + " BangorInventory/1.6.2");
        }

        // Tombol back HP Android: tutup menu/dialog yang terbuka, kembali ke
        // halaman sebelumnya, atau keluar aplikasi jika sudah di halaman utama.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                String js = "(function(){try{return (typeof window.__handleAndroidBack === 'function' && window.__handleAndroidBack()) ? '1' : '0';}catch(e){return '0';}})()";
                webView.evaluateJavascript(js, new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        boolean handled = "\"1\"".equals(value) || "1".equals(value);
                        if (!handled) {
                            finish();
                        }
                    }
                });
            }
        });
    }
}
