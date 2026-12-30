package com.linus.lismstudio;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import java.io.DataInputStream;
import java.util.Collections;
import java.util.Map;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.util.ReflectionHelpers;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class ReceiverPreviewTest {
    private static WebResourceResponse request(WebView web, String url) {
        return web.getWebViewClient().shouldInterceptRequest(web, new WebResourceRequest() {
            @Override public Uri getUrl() {return Uri.parse(url);}
            @Override public boolean isForMainFrame() {return false;}
            @Override public boolean isRedirect() {return false;}
            @Override public boolean hasGesture() {return false;}
            @Override public String getMethod() {return "GET";}
            @Override public Map<String,String> getRequestHeaders() {return Collections.emptyMap();}
        });
    }
    @Test public void offlineArtworkIsServedWithItsActualTypeAndDimensions() throws Exception {
        try (var activity=Robolectric.buildActivity(MainActivity.class).setup()) {
            WebView web=ReflectionHelpers.getField(activity.get(),"web");
            for (String role:new String[]{"work","home"}) for (String theme:new String[]{"r20","r21","r22","r23"}) {
                String base="https://lism.local/prospector/"+role+"-"+theme+".";
                WebResourceResponse animation=request(web,base+"gif?play=2");
                assertEquals("image/gif",animation.getMimeType());
                assertNull(animation.getEncoding());
                try (DataInputStream in=new DataInputStream(animation.getData())) {
                    byte[] signature=new byte[6]; in.readFully(signature);
                    assertArrayEquals(new byte[]{'G','I','F','8','9','a'},signature);
                    assertEquals(280,Short.reverseBytes(in.readShort()));
                    assertEquals(240,Short.reverseBytes(in.readShort()));
                }
                WebResourceResponse poster=request(web,base+"png");
                assertEquals("image/png",poster.getMimeType());
                try (DataInputStream in=new DataInputStream(poster.getData())) {
                    assertEquals(0x89504e470d0a1a0aL,in.readLong());
                    in.readInt(); in.readInt();
                    assertEquals(280,in.readInt()); assertEquals(240,in.readInt());
                }
            }
            assertEquals(403,request(web,"https://example.com/prospector/home-r23.gif").getStatusCode());
            assertEquals(404,request(web,"https://lism.local/prospector/other.gif").getStatusCode());
        }
    }

    @Test @Config(sdk={29,35})
    public void backClosesOnlyThePreviewAndReleasesItsCallback() {
        try (var activity=Robolectric.buildActivity(MainActivity.class).setup()) {
            MainActivity a=activity.get();
            for(int i=0;i<3;i++) {
                a.setPreviewVisible(true);
                assertEquals(Boolean.TRUE,ReflectionHelpers.getField(a,"previewOpen"));
                a.onBackPressed();
                assertFalse(a.isFinishing());
                assertEquals(Boolean.FALSE,ReflectionHelpers.getField(a,"previewOpen"));
                assertNull(ReflectionHelpers.getField(a,"removePreviewBack"));
            }
        }
    }
}
