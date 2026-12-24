package com.isalvan.flowt;

import android.content.res.Configuration;
import android.graphics.Color;
import android.view.View;
import android.view.Window;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Pinta el fondo de las barras del sistema con el color del tema elegido en la app, no con el del móvil. */
@CapacitorPlugin(name = "Bars")
public class BarsPlugin extends Plugin {

    private Integer last;

    @PluginMethod
    public void setColor(PluginCall call) {
        final int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException e) {
            call.reject("Color no válido");
            return;
        }
        last = color;
        getActivity().runOnUiThread(() -> {
            paint();
            call.resolve();
        });
    }

    /** El móvil puede cambiar de tema con la app abierta: se repinta después de que Android ponga el suyo. */
    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        if (last != null) getBridge().getWebView().post(this::paint);
    }

    @SuppressWarnings("deprecation")
    private void paint() {
        Window window = getActivity().getWindow();
        window.getDecorView().setBackgroundColor(last);
        ((View) getBridge().getWebView().getParent()).setBackgroundColor(last);
        // Antes de Android 15 las barras tienen color propio.
        window.setStatusBarColor(last);
        window.setNavigationBarColor(last);
    }
}
