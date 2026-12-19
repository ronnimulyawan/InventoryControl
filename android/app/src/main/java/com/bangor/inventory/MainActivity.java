package com.bangor.inventory;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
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
            getBridge().getWebView().getSettings().setUserAgentString(ua + " BangorInventory/1.6.1");
        }
    }
}
