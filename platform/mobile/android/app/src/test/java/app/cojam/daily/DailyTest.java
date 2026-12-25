package app.cojam.daily;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.*;

public class DailyTest {
    private JSONObject fixture() throws JSONException {
        JSONArray questions = new JSONArray();
        for (int i = 0; i < 5; i++) {
            JSONObject copy = new JSONObject();
            for (String language : new String[]{"ko","en","ja","vi"}) {
                copy.put(language, new JSONObject().put("title", language + i)
                        .put("rule","rule").put("settle","10:00"));
            }
            questions.put(new JSONObject().put("source","COJAM").put("text",copy)
                    .put("votes",new JSONArray()).put("user","unrelated"));
        }
        return new JSONObject().put("id","world-2026-12-23").put("source","MULTI")
                .put("closesAt","2026-12-23T14:59:00.000Z").put("stagingOnly",true).put("markets",questions);
    }

    @Test public void offlineQuestionsKeepTranslationsAndDropUnrelatedFields() throws Exception {
        List<Daily> original = Daily.parseRound(fixture().toString(),"ko");
        String cached = Daily.serialize(original);
        assertFalse(cached.contains("unrelated"));
        assertFalse(cached.contains("votes"));
        assertEquals("ko0", original.get(0).title);
        assertEquals("world-2026-12-23#2", original.get(2).id);
        for (String lang : new String[]{"en","ja","vi"}) {
            assertEquals(lang+"2", Daily.decode(cached,lang).items.get(2).title);
        }
        assertEquals("en3",Daily.decode(cached,"it").items.get(3).title);
        assertTrue(Daily.decode("broken","en").readOnly);
    }

    @Test public void rejectWrongOrIncompleteRound() throws Exception {
        for (JSONObject data : new JSONObject[]{fixture().put("id","world-2026-12-22"),
                fixture().put("id","replay-2026-12-23"),fixture().put("stagingOnly",false),
                fixture().put("source","OKX"),fixture().put("markets",new JSONArray())}) {
            assertThrows(JSONException.class,() -> Daily.parseRound(data.toString(),"en"));
        }
    }

    @Test public void bookmarkIdentityIsStableAcrossLanguages() throws Exception {
        List<Daily> saved = new ArrayList<>();
        List<Daily> ko = Daily.parseRound(fixture().toString(),"ko");
        List<Daily> ja = Daily.parseRound(fixture().toString(),"ja");
        assertTrue(Daily.toggle(saved,ko.get(2)));
        assertTrue(Daily.toggle(saved,ko.get(4)));
        assertTrue(Daily.toggle(saved,ja.get(2)));
        assertEquals(1, saved.size());
        assertEquals(ko.get(4).id,saved.get(0).id);
    }

    @Test public void archiveRefreshUpdatesOnlyConfirmedSavedQuestions() throws Exception {
        JSONObject round = fixture();
        List<Daily> items = Daily.parseRound(round.toString(), "ko");
        List<Daily> saved = new ArrayList<>();
        Daily.toggle(saved, items.get(1));
        Daily.toggle(saved, items.get(2));
        round.getJSONArray("markets").getJSONObject(1).put("outcome", 1).put("decision", "confirmed")
                .put("briefing", new JSONObject().put("ko", "판정 근거"));
        round.getJSONArray("markets").getJSONObject(2).put("outcome", 2).put("decision", "pending");
        Daily.updateSaved(saved, Daily.parseRound(round.toString(), "ko"));
        assertEquals(2, saved.size());
        assertEquals(0, saved.get(0).outcome);
        assertEquals(1, saved.get(1).outcome);
        assertEquals("판정 근거", saved.get(1).briefing);
    }

    @Test public void fullLibraryDoesNotEvictAndRoundTripsAcrossLanguages() throws Exception {
        List<Daily> saved = new ArrayList<>();
        for (int i = 1; i <= 20; i++) {
            String day = String.format(java.util.Locale.ROOT, "2026-12-%02d", i);
            String round = fixture().toString().replace("2026-12-23",day);
            for (Daily item : Daily.parseRound(round,"ko")) assertTrue(Daily.toggle(saved,item));
        }
        String before = Daily.serialize(saved);
        Daily newItem = Daily.parseRound(fixture().toString(),"ko").get(0);
        assertEquals(100,saved.size());
        assertFalse(Daily.toggle(saved,newItem));
        assertEquals(before, Daily.serialize(saved));
        Daily.Cache library = Daily.decode(before, "ja");
        assertFalse(library.readOnly);
        assertEquals(100,library.items.size());
        Daily.updateSaved(library.items,Daily.parseRound(fixture().toString(),"ja"));
        assertEquals(100,library.items.size());
        assertTrue(Daily.toggle(library.items,library.items.get(55)));
        assertTrue(Daily.toggle(library.items,newItem));
        assertEquals(100,library.items.size());
        assertEquals(newItem.id,library.items.get(0).id);
        Daily.Cache oversized = Daily.decode(new JSONArray(before).put(newItem.snapshot).toString(),"en");
        assertTrue(oversized.readOnly);
        assertEquals(100,oversized.items.size());
    }

    @Test public void partialCacheDoesNotDiscardReadableEntriesOrAllowOverwrite() throws Exception {
        List<Daily> items = Daily.parseRound(fixture().toString(),"en");
        String damaged = new JSONArray().put(items.get(0).snapshot).put(new JSONObject())
                .put(items.get(1).snapshot).toString();
        Daily.Cache library = Daily.decode(damaged,"vi");
        assertTrue(library.readOnly);
        assertEquals(2,library.items.size());
        assertEquals("vi1",library.items.get(1).title);
    }

    @Test public void optionalLiveResponseContract() throws Exception {
        String feed = System.getenv("COJAM_PUBLIC_TEST_FEED");
        org.junit.Assume.assumeNotNull(feed);
        String raw = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(feed)),
                java.nio.charset.StandardCharsets.UTF_8);
        for (String lang : new String[]{"ko","en","ja","vi"}) {
            List<Daily> items = Daily.parseRound(raw,lang);
            assertEquals(5,items.size());
            assertFalse(items.get(3).title.isEmpty());
            assertEquals(5,Daily.decode(Daily.serialize(items),lang).items.size());
        }
    }
}
