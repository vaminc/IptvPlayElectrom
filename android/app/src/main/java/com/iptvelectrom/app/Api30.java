package com.iptvelectrom.app;

import android.annotation.TargetApi;
import android.app.Activity;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;

/** Chamadas de Android 11+ isoladas para não afetar aparelhos com API 26–29. */
@TargetApi(Build.VERSION_CODES.R)
final class Api30 {
    private Api30() {}

    static void applyEdgeToEdge(Activity activity, View root) {
        activity.getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(0, 0, 0, ime.bottom);
            return insets;
        });
    }

    static void applyImmersive(Window window) {
        WindowInsetsController controller = window.getInsetsController();
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
        }
    }
}
