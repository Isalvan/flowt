package com.isalvan.flowt;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge starts.
        registerPlugin(ShareTargetPlugin.class);
        registerPlugin(BarsPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onStart() {
        super.onStart();
        AutoUpdate.onStart(this);
    }

    @Override
    public void onStop() {
        AutoUpdate.onStop();
        super.onStop();
    }
}
