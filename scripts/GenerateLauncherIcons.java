import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.nio.file.*;
import javax.imageio.ImageIO;

/** Mechanical launcher packaging of the original image_gen artwork. Run from the app root:
 * java -Djava.awt.headless=true scripts/GenerateLauncherIcons.java
 * https://developer.android.com/develop/ui/compose/system/icon_design_adaptive
 */
class GenerateLauncherIcons {
    static final Path DESIGN = Path.of("design/app-icon");
    static final Path RES = Path.of("android/app/src/main/res");
    static final int SIDE = 432; // 108 dp @ 4x; the launcher crops the outer 18 dp.
    static final Color TOP = new Color(0x47505D), BOTTOM = new Color(0x19202B);

    static Graphics2D graphics(BufferedImage image) {
        var g = image.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        return g;
    }

    static void png(BufferedImage image, Path file) throws Exception {
        Files.createDirectories(file.getParent());
        if (!ImageIO.write(image, "png", file.toFile())) throw new IllegalStateException("PNG encoder unavailable");
    }

    static void xml(String value, String file) throws Exception {
        Path path = RES.resolve(file);
        Files.createDirectories(path.getParent());
        Files.writeString(path, value);
    }

    static BufferedImage foreground() throws Exception {
        BufferedImage art = ImageIO.read(DESIGN.resolve("lism-r11-foreground.png").toFile());
        if (!art.getColorModel().hasAlpha()) throw new IllegalStateException("Transparent artwork required");
        int minX = art.getWidth(), minY = art.getHeight(), maxX = -1, maxY = -1;
        for (int y = 0; y < art.getHeight(); y++) for (int x = 0; x < art.getWidth(); x++) {
            if ((art.getRGB(x, y) >>> 24) > 8) {
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            }
        }
        if (maxX < minX) throw new IllegalStateException("Empty artwork");
        double cx = (minX + maxX + 1) / 2.0, cy = (minY + maxY + 1) / 2.0, radius = 0;
        for (int y = minY; y <= maxY; y++) for (int x = minX; x <= maxX; x++) {
            if ((art.getRGB(x, y) >>> 24) > 8) radius = Math.max(radius, Math.hypot(x + .5 - cx, y + .5 - cy));
        }
        // Visible foreground fits a 64 dp diameter. Ignore barely visible alpha noise when fitting.
        double scale = 32 * 4 / radius;
        var output = new BufferedImage(SIDE, SIDE, BufferedImage.TYPE_INT_ARGB);
        var g = graphics(output);
        var transform = new AffineTransform();
        transform.translate(SIDE / 2.0 - cx * scale, SIDE / 2.0 - cy * scale);
        transform.scale(scale, scale);
        g.drawImage(art, transform, null); g.dispose();
        for (int y = 0; y < SIDE; y++) for (int x = 0; x < SIDE; x++) {
            if ((output.getRGB(x, y) >>> 24) > 8 && Math.hypot(x + .5 - SIDE / 2.0, y + .5 - SIDE / 2.0) > 33 * 4)
                throw new IllegalStateException("Artwork exceeds adaptive safe zone");
        }
        return output;
    }

    static BufferedImage launcher(BufferedImage fg, int size, boolean round) {
        // Compose at 4x resolution before downsampling for small launcher icons.
        int high = size * 4;
        var full = new BufferedImage(high, high, BufferedImage.TYPE_INT_ARGB);
        var g = graphics(full);
        g.setPaint(new GradientPaint(0, 0, TOP, 0, high, BOTTOM));
        g.fillRect(0, 0, high, high);
        g.drawImage(fg, 0, 0, high, high, 72, 72, 360, 360, null);
        g.dispose();
        var mask = new BufferedImage(high, high, BufferedImage.TYPE_INT_ARGB);
        g = graphics(mask); g.setColor(Color.WHITE);
        Shape shape = round ? new Ellipse2D.Double(0, 0, high, high)
            : new RoundRectangle2D.Double(0, 0, high, high, high * .43, high * .43);
        g.fill(shape); g.dispose();
        g = graphics(full); g.setComposite(AlphaComposite.DstIn); g.drawImage(mask, 0, 0, null); g.dispose();
        var output = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        g = graphics(output); g.drawImage(full, 0, 0, size, size, null); g.dispose();
        return output;
    }

    public static void main(String[] args) throws Exception {
        BufferedImage fg = foreground();
        png(fg, RES.resolve("drawable-nodpi/ic_launcher_foreground.png"));
        xml("""
            <?xml version="1.0" encoding="utf-8"?>
            <shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
                <gradient android:startColor="#19202B" android:endColor="#47505D" android:angle="90" />
            </shape>
            """, "drawable/ic_launcher_background.xml");
        String adaptive = """
            <?xml version="1.0" encoding="utf-8"?>
            <adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
                <background android:drawable="@drawable/ic_launcher_background" />
                <foreground android:drawable="@drawable/ic_launcher_foreground" />
            </adaptive-icon>
            """;
        xml(adaptive, "mipmap-anydpi-v26/ic_launcher.xml");
        xml(adaptive, "mipmap-anydpi-v26/ic_launcher_round.xml");
        String[] densities = {"mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"};
        int[] sizes = {48, 72, 96, 144, 192};
        for (int i = 0; i < sizes.length; i++) {
            png(launcher(fg, sizes[i], false), RES.resolve("mipmap-" + densities[i] + "/ic_launcher.png"));
            png(launcher(fg, sizes[i], true), RES.resolve("mipmap-" + densities[i] + "/ic_launcher_round.png"));
        }
        png(launcher(fg, 512, false), DESIGN.resolve("icon-rounded.png"));
        png(launcher(fg, 512, true), DESIGN.resolve("icon-circle.png"));
        var preview = new BufferedImage(1100, 660, BufferedImage.TYPE_INT_RGB);
        var g = graphics(preview);
        g.setColor(new Color(0xF5F2EE)); g.fillRect(0, 0, 1100, 660);
        g.setColor(new Color(0x22232A)); g.setFont(new Font("SansSerif", Font.BOLD, 34));
        g.drawString("LisM Studio", 55, 70);
        g.setColor(new Color(0x737078)); g.setFont(new Font("SansSerif", Font.PLAIN, 16));
        g.drawString("R11   /   Android launcher icon", 55, 100);
        g.drawImage(launcher(fg, 350, false), 100, 150, null);
        g.drawImage(launcher(fg, 350, true), 650, 150, null);
        for (int i = 0; i < 3; i++) {
            int size = new int[]{48, 72, 96}[i], x = 340 + i * 150;
            g.drawImage(launcher(fg, size, i == 1), x, 555 + (96 - size) / 2, null);
        }
        g.dispose(); png(preview, DESIGN.resolve("launcher-preview.png"));
        System.out.println("Generated adaptive layers, five legacy densities, circle and rounded previews; 66 dp safe zone verified.");
    }
}
