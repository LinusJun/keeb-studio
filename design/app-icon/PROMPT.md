# LisM Android 图标 · 实物布局卡通版

使用内置 image_gen，参考用户实物布局重新绘制成卡通插画；没有将实物照片裁切成图标。
最终透明图稿是 `lism-cartoon-foreground.png`。旧概念稿仅为历史参考，App 不使用。

保留三排五列键区、内侧长面板、左手摇杆、右手银色轨迹球、橙色和青色键帽。
两半错位排布，避免小图标过扁。启动器使用独立浅灰蓝背景，与深色键盘保持对比。

`scripts/GenerateLauncherIcons.java` 只做尺寸适配、留白、背景及预览遮罩合成，可重建 Android 图标资源。
采用 108 dp 前景坐标，主要图稿位于中央 66 dp 安全区；圆形和圆角方形预览均已检查。
参考：[Android adaptive icons](https://developer.android.com/develop/ui/compose/system/icon_design_adaptive)。

## 生成提示词

Use case: logo-brand
Asset type: Original Android app icon foreground illustration for LisM Studio.
Input image: a physical LisM keyboard photograph, used ONLY as a structural reference. Redraw everything as a deliberately stylized cartoon icon. Do not crop, trace a photograph, or use any photographic pixels or desk surroundings.

Primary request: Create an attractive polished cartoon LisM split keyboard emblem, recognizably this specific keyboard.
Essential design and arrangement: Two compact, nearly rectangular black keyboard halves side by side with a small gap. Both halves have exactly three rows of five small square keycaps in the main typing area. On the INNER edge of each half there is a slim tall blank gunmetal panel spanning those three rows: right edge of left half and left edge of right half. The bottom thumb row is straight across rather than a curved ergonomic wing.
Left bottom row, left to right: dark rounded key, orange key, dark rounded key, short BLACK joystick with rounded tip, dark rounded key, dark rounded key.
Right bottom row, left to right: two dark rounded keys, one prominent SILVER GREY trackball in a small black base occupying the middle, CYAN blue key toward the right, dark rounded key at the far right.
No large ivory keys or red ball. Use charcoal and slate grey keys with simplified soft highlights, a clean orange accent on the left and cyan accent on the right. The left joystick and silver ball must be especially recognizable even at a small size.
Style: friendly contemporary cartoon product icon with simplified bold shapes, soft bevels, gently exaggerated round controls, crisp illustrative outlines, clean matte surfaces, no grain or photographic detail. Near top-down view with a little front depth, as a designed 3D cartoon, not photorealistic. Keep the two rectangular halves mostly aligned like the reference, very subtle inward angle is okay. The emblem should be compact and have a confident readable silhouette.
Composition: one centered icon emblem on a square transparent canvas with generous equal margins; no surrounding app tile. No text, keycap legends, letters, logos, labels, cables, mouse, desk, watermarks, or other objects. Genuine transparent alpha background. Deliver only the final cartoon emblem, no mockup or presentation sheet.

## 最终构图编辑提示词

Edit the supplied cartoon LisM keyboard illustration into a compact SQUARE 1:1 app-icon foreground. Preserve the exact keyboard identities and components already drawn: rectangular black halves, each three rows of five dark keycaps, their inside-edge tall grey panels, straight thumb rows, left black joystick and one orange key, right silver trackball and one cyan key. Keep the friendly glossy cartoon illustration style, never photorealistic.
Change only the composition and transparency for a small launcher icon: arrange the left half in the UPPER LEFT and the right half in the LOWER RIGHT, as a balanced diagonal pair. Each keyboard half remains fully visible, with no overlap or occlusion of either thumb row or its joystick/trackball. Use a compact arrangement that fills about 70–76% of the square width AND square height instead of one very wide horizontal strip. Rounded softened cartoon edges, readable controls.
Remove the entire smoky/glowing background and all wide outside shadows. Outside the two keyboard silhouettes must be completely transparent, including between the halves. No tile, no background color, no floor, no cast shadow, no text or new elements. Keep smooth anti-aliased edges. Output one finished SQUARE transparent icon asset, not a preview sheet.
