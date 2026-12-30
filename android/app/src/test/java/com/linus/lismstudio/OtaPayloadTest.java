package com.linus.lismstudio;
import org.junit.Test;
import static org.junit.Assert.assertEquals;
public class OtaPayloadTest {
    @Test public void fallbackOnFailureOrSmallMtu() {
        assertEquals(20, MainActivity.otaPayload(65, false));
        assertEquals(20, MainActivity.otaPayload(0, true));
        assertEquals(20, MainActivity.otaPayload(23, true));
    }
    @Test public void neverExceedPeerOrLocalLimit() {
        assertEquals(44, MainActivity.otaPayload(47, true));
        assertEquals(62, MainActivity.otaPayload(65, true));
        assertEquals(62, MainActivity.otaPayload(517, true));
    }
}
