package app.cojam.daily;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.recyclerview.widget.RecyclerView;
import androidx.viewpager2.widget.ViewPager2;

import java.util.List;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

public final class DailyActivity extends Screen {
    private SharedPreferences cache;
    private String locale;
    private List<Daily> today;
    private List<Daily> saved;
    private boolean bookmarks;
    private boolean readOnly;
    private boolean loading;
    private boolean offline;
    private TextView status, counter;
    private Button recent, library;
    private View next, previous;
    private ViewPager2 pager;
    private int index;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        setup();
        cache = getSharedPreferences("public_questions", MODE_PRIVATE);
        locale = getResources().getConfiguration().getLocales().get(0).getLanguage();
        today = Daily.decode(cache.getString("latest", "[]"), locale).items;
        Daily.Cache stored = Daily.decode(cache.getString("saved", "[]"), locale);
        saved = stored.items;
        readOnly = stored.readOnly;
        if (state != null) {
            bookmarks = state.getBoolean("bookmarks");
            index = state.getInt("index");
        }

        toolbar.addView(label(getString(R.string.daily), 20, WHITE, true), flexible());
        toolbar.addView(icon(R.drawable.refresh, R.string.refresh, v -> refresh()));
        toolbar.addView(icon(R.drawable.close, R.string.close, v -> finish()));
        LinearLayout tabs = stack(LinearLayout.HORIZONTAL);
        tabs.setPadding(dp(16), dp(12), dp(16), 0);
        recent = action(R.string.today, WHITE, v -> select(false));
        library = action(R.string.saved, WHITE, v -> select(true));
        tabs.addView(recent, flexible());
        tabs.addView(new View(this), dp(8), 1);
        tabs.addView(library, flexible());
        body.addView(tabs, MATCH_PARENT, WRAP_CONTENT);
        status = label("", 14, SLATE, false);
        status.setGravity(Gravity.CENTER);
        status.setPadding(dp(16), dp(8), dp(16), 0);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        body.addView(status, MATCH_PARENT, WRAP_CONTENT);
        pager = new ViewPager2(this);
        pager.registerOnPageChangeCallback(new ViewPager2.OnPageChangeCallback() {
            @Override public void onPageSelected(int position) {
                index = position;
                updateCounter();
            }
        });
        body.addView(pager, fill());

        LinearLayout footer = stack(LinearLayout.HORIZONTAL);
        footer.setPadding(dp(8), 0, dp(8), dp(8));
        previous = icon(R.drawable.previous, R.string.previous, v -> pager.setCurrentItem(index - 1));
        next = icon(R.drawable.next, R.string.next, v -> pager.setCurrentItem(index + 1));
        counter = label("", 14, SLATE, true);
        counter.setGravity(Gravity.CENTER);
        footer.addView(previous);
        footer.addView(counter, flexible());
        footer.addView(next);
        LinearLayout.LayoutParams back = flexible();
        back.weight = 1.8f;
        footer.addView(action(R.string.back_to_app, LIME, v -> finish()), back);
        body.addView(footer, MATCH_PARENT, WRAP_CONTENT);
        render();
        refresh();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("bookmarks", bookmarks);
        state.putInt("index", index);
        super.onSaveInstanceState(state);
    }

    private void refresh() {
        if (loading) return;
        loading = true;
        updateStatus();
        String archive = bookmarks && !saved.isEmpty() ? saved.get(index).date : null;
        io.execute(() -> {
            try {
                String endpoint = archive == null ? Cojam.DAILY : Cojam.ORIGIN + "/topics/round/world-" + archive + ".json";
                List<Daily> items = Daily.parseRound(Cojam.fetch(endpoint), locale);
                if (archive != null && !items.get(0).date.equals(archive)) throw new IllegalArgumentException("Wrong date");
                if (archive == null) cache.edit().putString("latest", Daily.serialize(items)).apply();
                runOnUiThread(() -> received(items, archive != null));
            } catch (Exception unavailable) {
                runOnUiThread(() -> received(null, archive != null));
            }
        });
    }

    private void received(List<Daily> items, boolean archive) {
        if (isFinishing() || isDestroyed()) return;
        loading = false;
        offline = items == null;
        if (!offline && !readOnly && !saved.isEmpty()) {
            Daily.updateSaved(saved, items);
            cache.edit().putString("saved", Daily.serialize(saved)).apply();
        }
        if (!offline && !archive) {
            if (!bookmarks && !today.isEmpty() && !today.get(0).date.equals(items.get(0).date)) index = 0;
            today = items;
        }
        if ((!archive || bookmarks) && !offline) render();
        else updateStatus();
    }

    private void select(boolean showSaved) {
        if (bookmarks == showSaved) return;
        bookmarks = showSaved;
        index = 0;
        render();
    }

    private List<Daily> current() { return bookmarks ? saved : today; }

    private void render() {
        paint(recent, bookmarks ? WHITE : LIME);
        paint(library, bookmarks ? LIME : WHITE);
        recent.setSelected(!bookmarks);
        library.setSelected(bookmarks);
        int page = Math.max(0, Math.min(index, current().size() - 1));
        pager.setAdapter(new Cards());
        pager.setCurrentItem(page, false);
        index = page;
        updateStatus();
        updateCounter();
    }

    private void updateStatus() {
        int title = 0;
        if (bookmarks && saved.isEmpty()) title = R.string.empty_saved;
        if (loading) title = R.string.loading;
        if (!bookmarks && !loading && today.isEmpty()) title = R.string.empty_daily;
        if (offline && !loading && !current().isEmpty()) title = R.string.offline;
        if (bookmarks && readOnly) title = R.string.saved_unreadable;
        status.setVisibility(title == 0 ? View.GONE : View.VISIBLE);
        if (title != 0) status.setText(title);
    }

    private void updateCounter() {
        int count = current().size();
        counter.setText(count == 0 ? "" : getString(R.string.page, index + 1, count));
        previous.setVisibility(index > 0 ? View.VISIBLE : View.INVISIBLE);
        next.setVisibility(index + 1 < count ? View.VISIBLE : View.INVISIBLE);
    }

    private final class Cards extends RecyclerView.Adapter<Card> {
        @Override public int getItemCount() { return current().size(); }
        @Override public Card onCreateViewHolder(ViewGroup parent, int viewType) { return new Card(); }
        @Override public void onBindViewHolder(Card holder, int position) { holder.bind(current().get(position)); }
    }

    private final class Card extends RecyclerView.ViewHolder {
        private final LinearLayout card = stack(LinearLayout.VERTICAL);

        Card() {
            super(new ScrollView(DailyActivity.this));
            ScrollView page = (ScrollView) itemView;
            page.setLayoutParams(new RecyclerView.LayoutParams(MATCH_PARENT, MATCH_PARENT));
            page.setPadding(dp(16), dp(12), dp(16), dp(12));
            page.setFillViewport(true);
            card.setBackground(surface(WHITE, 22, 2));
            card.setPadding(dp(18), dp(18), dp(18), dp(18));
            page.addView(card, MATCH_PARENT, WRAP_CONTENT);
        }

        void bind(Daily item) {
            itemView.scrollTo(0, 0);
            card.removeAllViews();
            add(item.date + "   ·   " + item.source, 14, BLUE, true);
            add(item.title, 23, INK, true);
            if (item.outcome == 1 || item.outcome == 2) {
                add(getString(item.outcome == 2 ? R.string.yes : R.string.no), 16, BLUE, true);
            }
            if (!item.briefing.isEmpty()) section(R.string.briefing, item.briefing);
            section(R.string.source, item.rule);
            if (item.outcome == 0 && !item.settle.isEmpty()) section(R.string.settle, item.settle);
            card.addView(new View(DailyActivity.this), new LinearLayout.LayoutParams(1, dp(16), 1));
            LinearLayout actions = stack(LinearLayout.HORIZONTAL);
            boolean marked = saved.stream().anyMatch(entry -> entry.id.equals(item.id));
            Button bookmark = action(marked ? R.string.unsave : R.string.save, marked ? LIME : WHITE, v -> {
                if (readOnly || !Daily.toggle(saved, item)) {
                    new AlertDialog.Builder(DailyActivity.this)
                            .setMessage(readOnly ? R.string.saved_unreadable : R.string.saved_limit)
                            .setPositiveButton(android.R.string.ok, null).show();
                    return;
                }
                boolean active = saved.stream().anyMatch(entry -> entry.id.equals(item.id));
                cache.edit().putString("saved", Daily.serialize(saved)).apply();
                if (bookmarks) render();
                else {
                    ((Button) v).setText(active ? R.string.unsave : R.string.save);
                    paint((Button) v, active ? LIME : WHITE);
                }
            });
            actions.addView(bookmark, flexible());
            actions.addView(new View(DailyActivity.this), dp(8), 1);
            actions.addView(action(R.string.share, WHITE, v -> {
                String link = Cojam.ORIGIN + "/?round=world-" + item.date;
                Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_TEXT, item.title + "\n" + item.rule + "\nCOJAM QA · " + link);
                startActivity(Intent.createChooser(share, getText(R.string.share)));
            }), flexible());
            card.addView(actions, MATCH_PARENT, WRAP_CONTENT);
        }

        private void add(String text, int size, int color, boolean bold) {
            card.addView(label(text, size, color, bold), MATCH_PARENT, WRAP_CONTENT);
        }

        private void section(int heading, String text) {
            card.addView(new View(DailyActivity.this), 1, dp(12));
            add(getString(heading), 14, BLUE, true);
            add(text, 16, INK, false);
        }
    }
}
