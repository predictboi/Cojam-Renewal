package app.cojam.daily;

import org.json.JSONException;
import org.junit.Test;

import static org.junit.Assert.*;

public class CojamTest {
    @Test public void routesAreLockedToTheQaHttpsOrigin() {
        assertEquals(Cojam.Destination.COJAM, Cojam.destination(Cojam.LOGIN));
        assertEquals(Cojam.Destination.COJAM, Cojam.destination(Cojam.ORIGIN + "/?topics=1"));
        assertEquals(Cojam.Destination.COJAM, Cojam.destination(Cojam.ORIGIN + "/wallet"));
        assertEquals(Cojam.Destination.COJAM, Cojam.destination(Cojam.ORIGIN + ":443/?topics=1"));
        assertEquals(Cojam.Destination.BROWSER, Cojam.destination(Cojam.ORIGIN + ".example.org/"));
        assertEquals(Cojam.Destination.BROWSER, Cojam.destination("https://example.org"));
        for (String raw : new String[]{null, "about:blank", "file:///tmp", "javascript:alert(1)", "intent://cojam",
                "http://" + Cojam.HOST, Cojam.ORIGIN + ":444", Cojam.ORIGIN + "@example.org",
                Cojam.ORIGIN + "\\@example.org", "//" + Cojam.HOST, "/login"}) {
            assertEquals(raw, Cojam.Destination.BLOCKED, Cojam.destination(raw));
        }
    }

    @Test public void passkeysRequireAnExactAssociation() throws JSONException {
        String links = "[{\"relation\":[\"delegate_permission/common.get_login_creds\"],"
                + "\"target\":{\"namespace\":\"android_app\",\"package_name\":\"app.cojam.daily.qa\","
                + "\"sha256_cert_fingerprints\":[\"AA:BB\",\"CC:DD\"]}}]";
        String app = "app.cojam.daily.qa";
        assertTrue(Cojam.associated(links, app, "CC:DD"));
        assertFalse(Cojam.associated(links, "app.cojam.daily", "CC:DD"));
        assertFalse(Cojam.associated(links, app, "AA:CC"));
        assertFalse(Cojam.associated(links.replace("get_login_creds", "handle_all_urls"), app, "CC:DD"));
        assertFalse(Cojam.associated(links.replace("android_app", "web"), app, "CC:DD"));
        assertFalse(Cojam.associated("[]", app, "CC:DD"));
    }
}
