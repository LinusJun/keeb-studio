package com.linus.lismstudio;

import android.app.Activity;
import android.graphics.Insets;
import android.graphics.Rect;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;
import org.robolectric.util.ReflectionHelpers.ClassParameter;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class EditorSurfaceTest {
    private static void layout(View view, int width, int height) {
        view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        view.layout(0, 0, width, height);
    }

    private static WindowInsets insets(Insets bars, Insets cutout, Insets ime) {
        return new WindowInsets.Builder()
            .setInsets(WindowInsets.Type.systemBars(), bars)
            .setInsets(WindowInsets.Type.displayCutout(), cutout)
            .setInsets(WindowInsets.Type.ime(), ime)
            .setVisible(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout(), true)
            .setVisible(WindowInsets.Type.ime(), ime.bottom > 0)
            .build();
    }

    @Test public void actualContentBoundsStayOutsideStatusBarAndCutout() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            View content = new View(activity);
            EditorSurface surface = new EditorSurface(activity, content);
            activity.setContentView(surface);
            WindowInsets consumed = surface.dispatchApplyWindowInsets(insets(
                Insets.of(0, 30, 0, 24), Insets.of(0, 42, 0, 0), Insets.NONE));
            layout(surface, 810, 1280);
            assertEquals(new Rect(0, 42, 810, 1256), new Rect(content.getLeft(), content.getTop(), content.getRight(), content.getBottom()));
            assertEquals(1214, content.getHeight());
            assertEquals(0, content.getPaddingTop());
            assertTrue(consumed.isConsumed());
        }
    }

    @Test public void rotationAndUnfoldingReplaceInsetsInsteadOfAccumulatingThem() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get(); View content = new View(activity);
            EditorSurface surface = new EditorSurface(activity, content); activity.setContentView(surface);
            surface.dispatchApplyWindowInsets(insets(Insets.of(0, 30, 0, 24), Insets.NONE, Insets.NONE));
            WindowInsets landscape = insets(Insets.of(0, 24, 48, 0), Insets.of(64, 0, 0, 0), Insets.NONE);
            surface.dispatchApplyWindowInsets(landscape);
            surface.dispatchApplyWindowInsets(landscape);
            layout(surface, 1280, 810);
            assertEquals(new Rect(64, 24, 1232, 810), new Rect(content.getLeft(), content.getTop(), content.getRight(), content.getBottom()));
            surface.dispatchApplyWindowInsets(insets(Insets.of(0, 32, 0, 20), Insets.NONE, Insets.NONE));
            layout(surface, 1600, 1800);
            assertEquals(new Rect(0, 32, 1600, 1780), new Rect(content.getLeft(), content.getTop(), content.getRight(), content.getBottom()));
        }
    }

    @Test public void keyboardAndNavigationUseTheirUnionAndRestoreAfterDismissal() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get(); View content = new View(activity);
            EditorSurface surface = new EditorSurface(activity, content); activity.setContentView(surface);
            surface.dispatchApplyWindowInsets(insets(Insets.of(0, 30, 0, 48), Insets.NONE, Insets.of(0, 0, 0, 300)));
            layout(surface, 800, 1200);
            assertEquals(900, content.getBottom());
            surface.dispatchApplyWindowInsets(insets(Insets.of(0, 30, 0, 48), Insets.NONE, Insets.NONE));
            layout(surface, 800, 1200);
            assertEquals(1152, content.getBottom());
        }
    }

    @Test public void modernBarIconsFollowSurfaceBrightness() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get(); EditorSurface surface = new EditorSurface(activity, new View(activity));
            activity.setContentView(surface);
            int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            surface.setAppearance(false);
            assertEquals(mask, activity.getWindow().getInsetsController().getSystemBarsAppearance() & mask);
            surface.setAppearance(true);
            assertEquals(0, activity.getWindow().getInsetsController().getSystemBarsAppearance() & mask);
        }
    }

    @SuppressWarnings("deprecation")
    @Test @Config(sdk = {26, 29}) public void legacyWindowsKeepDecorResizeWithoutSecondImePadding() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get(); View content = new View(activity);
            EditorSurface surface = new EditorSurface(activity, content); activity.setContentView(surface);
            WindowInsets legacy = ReflectionHelpers.callConstructor(WindowInsets.class,
                ClassParameter.from(Rect.class, new Rect(0, 30, 0, 300)));
            surface.dispatchApplyWindowInsets(legacy);
            layout(surface, 800, 870); // Legacy decor has already removed status/navigation/IME space.
            assertEquals(new Rect(0, 0, 800, 870), new Rect(content.getLeft(), content.getTop(), content.getRight(), content.getBottom()));
            int layoutFlags = View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            assertEquals(0, activity.getWindow().getDecorView().getSystemUiVisibility() & layoutFlags);
            assertEquals(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE,
                activity.getWindow().getAttributes().softInputMode & WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST);
            surface.setAppearance(false);
            assertTrue((activity.getWindow().getDecorView().getSystemUiVisibility() & View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) != 0);
            surface.setAppearance(true);
            assertEquals(0, activity.getWindow().getDecorView().getSystemUiVisibility() & View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
    }
}
