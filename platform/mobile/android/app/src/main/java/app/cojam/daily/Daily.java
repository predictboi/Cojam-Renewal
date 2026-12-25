package app.cojam.daily;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

/** Only public, localizable text is retained. No personal account or pick data. */
final class Daily {
    static final int SAVE_LIMIT = 100;
    final String id;
    final String date;
    final String title;
    final String rule;
    final String settle;
    final String source;
    final String briefing;
    final int outcome;
    final JSONObject snapshot;

    private Daily(JSONObject snapshot, String language) throws JSONException {
        this.snapshot = snapshot;
        id = snapshot.getString("id");
        if (!id.matches("world-[0-9]{4}-[0-9]{2}-[0-9]{2}#[0-4]")) throw new JSONException("Invalid id");
        date = id.substring(6, 16);
        source = snapshot.getString("source");
        JSONObject copy = snapshot.getJSONObject("text");
        JSONObject message = copy.optJSONObject(language);
        if (message == null) message = copy.getJSONObject("en");
        title = message.getString("title");
        rule = message.getString("rule");
        settle = message.optString("settle", "");
        outcome = snapshot.optInt("outcome");
        JSONObject briefings = snapshot.optJSONObject("briefing");
        briefing = briefings == null ? "" : briefings.optString(language, "");
    }

    static List<Daily> parseRound(String raw, String language) throws JSONException {
        JSONObject round = new JSONObject(raw);
        String day = Instant.parse(round.getString("closesAt")).atZone(ZoneId.of("Asia/Seoul")).toLocalDate().toString();
        String roundId = round.getString("id");
        JSONArray markets = round.getJSONArray("markets");
        if (!round.getBoolean("stagingOnly") || !roundId.equals("world-" + day)
                || !"MULTI".equals(round.getString("source")) || markets.length() != 5) {
            throw new JSONException("Invalid daily round");
        }
        List<Daily> items = new ArrayList<>();
        for (int i = 0; i < markets.length(); i++) {
            JSONObject market = markets.getJSONObject(i);
            JSONObject localized = market.getJSONObject("text");
            JSONObject text = new JSONObject();
            for (String locale : new String[]{"en", "ko", "ja", "vi"}) {
                JSONObject copy = localized.optJSONObject(locale);
                if (copy == null || copy.optString("title").trim().isEmpty()
                        || copy.optString("rule").trim().isEmpty()) continue;
                text.put(locale, new JSONObject().put("title", copy.getString("title"))
                        .put("rule", copy.getString("rule")).put("settle", copy.optString("settle")));
            }
            if (!text.has("en")) throw new JSONException("Missing default translation");
            int outcome = "confirmed".equals(market.optString("decision")) ? market.optInt("outcome") : 0;
            JSONObject snapshot = new JSONObject().put("id", roundId + "#" + i)
                    .put("source", market.getString("source")).put("text", text)
                    .put("outcome", outcome);
            if (outcome == 1 || outcome == 2) snapshot.put("briefing", market.optJSONObject("briefing"));
            items.add(new Daily(snapshot, language));
        }
        return items;
    }

    static String serialize(List<Daily> items) {
        JSONArray values = new JSONArray();
        for (Daily item : items) values.put(item.snapshot);
        return values.toString();
    }

    static final class Cache {
        final List<Daily> items = new ArrayList<>();
        boolean readOnly;
    }

    // Preserve the original JSON on disk if any entry is unreadable. An older client
    // must never overwrite a larger or newer library with a partial decode.
    static Cache decode(String raw, String language) {
        Cache cache = new Cache();
        try {
            JSONArray values = new JSONArray(raw);
            java.util.HashSet<String> ids = new java.util.HashSet<>();
            for (int i = 0; i < values.length(); i++) {
                if (cache.items.size() == SAVE_LIMIT) {
                    cache.readOnly = true;
                    break;
                }
                try {
                    Daily item = new Daily(values.getJSONObject(i), language);
                    if (ids.add(item.id)) cache.items.add(item);
                    else cache.readOnly = true;
                } catch (Exception invalidEntry) {
                    cache.readOnly = true;
                }
            }
        } catch (JSONException corruptCache) {
            cache.readOnly = true;
        }
        return cache;
    }

    static void updateSaved(List<Daily> saved, List<Daily> refreshed) {
        for (int i = 0; i < saved.size(); i++) {
            Daily previous = saved.get(i);
            for (Daily current : refreshed) {
                if (previous.id.equals(current.id) && (previous.outcome == 0 || current.outcome != 0)) {
                    saved.set(i, current);
                    break;
                }
            }
        }
    }

    static boolean toggle(List<Daily> saved, Daily item) {
        if (saved.removeIf(other -> other.id.equals(item.id))) return true;
        if (saved.size() >= SAVE_LIMIT) return false;
        saved.add(0, item);
        return true;
    }
}
