package com.linus.lismstudio;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.FrameLayout;

/** Owns system-bar/IME avoidance, so the complete WebView viewport (including fixed UI) stays safe. */
final class EditorSurface extends FrameLayout {
    private final Window window;
    private boolean dark;

    EditorSurface(Activity activity, View content) {
        super(activity);
        window = activity.getWindow();
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            window.setAttributes(attributes);
            setOnApplyWindowInsetsListener((view, insets) -> {
                // Combined types take the maximum per edge, never nav height + keyboard height.
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                if (getPaddingLeft() != safe.left || getPaddingTop() != safe.top
                    || getPaddingRight() != safe.right || getPaddingBottom() != safe.bottom) {
                    setPadding(safe.left, safe.top, safe.right, safe.bottom);
                }
                // The root has already handled them. Do not also apply WebView/CSS safe-area padding.
                return WindowInsets.CONSUMED;
            });
        }
        // API 26–29 retain decor fitting + adjustResize. Padding their IME again would double-shrink.
        addView(content, new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        setAppearance(false);
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        setAppearance(dark);
        requestApplyInsets();
    }

    @SuppressWarnings("deprecation")
    void setAppearance(boolean dark) {
        this.dark = dark;
        int surface = dark ? Color.rgb(34, 34, 34) : Color.rgb(250, 250, 250);
        setBackgroundColor(surface);
        if (Build.VERSION.SDK_INT >= 30) {
            // Android 15 ignores statusBarColor; the root paints the reserved area itself.
            if (Build.VERSION.SDK_INT < 35) {
                window.setStatusBarColor(Color.TRANSPARENT);
                window.setNavigationBarColor(Color.TRANSPARENT);
            }
            // This constructor may run before setContentView installs the decor.
            // onAttachedToWindow applies the saved appearance once it exists.
            if (window.peekDecorView() == null) return;
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(dark ? 0 : mask, mask);
            }
        } else {
            window.setStatusBarColor(surface);
            window.setNavigationBarColor(surface);
            View decor = window.getDecorView();
            int mask = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            decor.setSystemUiVisibility((decor.getSystemUiVisibility() & ~mask) | (dark ? 0 : mask));
        }
        if (Build.VERSION.SDK_INT >= 29) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
    }
}
